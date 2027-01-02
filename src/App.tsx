/**
 * 应用外壳
 * 三种端共用：手机浏览器（网页版）、电脑浏览器（网页版）、桌面客户端
 * 流程：检查登录态 → 需要的话配服务器地址 → 登录页 → 主界面
 */
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, useState } from 'react';
import { desktopDownloadUrl, isTauri } from './api/remote';
import { LoginPage } from './components/LoginPage';
import { ServerSetupPage } from './components/ServerSetupPage';
import { ToastLayer } from './components/ToastLayer';
import { TodayReminder } from './components/TodayReminder';
import { FocusModule } from './modules/focus/FocusModule';
import { GoalsModule } from './modules/goals/GoalsModule';
import { NotesModule } from './modules/notes/NotesModule';
import { SchedulesModule } from './modules/schedules/SchedulesModule';
import { SettingsModule } from './modules/settings/SettingsModule';
import { ShortcutsModule } from './modules/shortcuts/ShortcutsModule';
import { TodoModule } from './modules/todo/TodoModule';
import { NAV_ITEMS, formatTodayCn, readPageFromHash, type PageKey } from './navigation';
import { DashboardPage } from './pages/DashboardPage';
import { flushPending, resetWorkbench, useWorkbench } from './store/useWorkbench';
import { useSession } from './store/useSession';
import { toast } from './store/useToast';
import { runReminderTick } from './utils/reminders';
import { applyTheme, readCachedTheme, resolveTheme } from './utils/theme';
import { checkForUpdate, installUpdate, type AvailableUpdate } from './utils/updater';

export default function App() {
    const sessionReady = useSession((state) => state.ready);
    const sessionUser = useSession((state) => state.user);
    const needServer = useSession((state) => state.needServer);
    const online = useSession((state) => state.online);
    const initSession = useSession((state) => state.init);
    const logout = useSession((state) => state.logout);

    const dataReady = useWorkbench((state) => state.ready);
    const bootstrap = useWorkbench((state) => state.bootstrap);
    const tasks = useWorkbench((state) => state.tasks);

    const [page, setPage] = useState<PageKey>(readPageFromHash);
    const [todayText, setTodayText] = useState(() => formatTodayCn(new Date()));
    const [updateInfo, setUpdateInfo] = useState<AvailableUpdate | null>(null);
    /* 自动更新进度：null 表示没在更新 */
    const [updateProgress, setUpdateProgress] = useState<{
        phase: 'downloading' | 'installing';
        percent: number;
    } | null>(null);

    /* 主题 */
    const themeMode = useWorkbench((state) => state.settings.theme);
    const updateSettings = useWorkbench((state) => state.updateSettings);
    const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() => readCachedTheme());

    // 检查登录态
    useEffect(() => {
        void initSession();
    }, [initSession]);

    // 登录用户变化（含切换账号、退出）：清空内存数据后重新加载
    useEffect(() => {
        resetWorkbench();
        if (sessionUser) {
            void bootstrap();
        }
        // 只在用户 id 变化时触发
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sessionUser?.id]);

    // 页面写回 hash，重启后回到上次所在页
    useEffect(() => {
        if (window.location.hash.replace(/^#/, '') !== page) {
            window.location.hash = page;
        }
    }, [page]);

    // 每分钟刷新日期文案
    useEffect(() => {
        const timer = window.setInterval(() => {
            setTodayText(formatTodayCn(new Date()));
        }, 60000);
        return () => {
            window.clearInterval(timer);
        };
    }, []);

    // 关窗前兜底同步：桌面端由 Rust 拦截关闭事件后通知这里
    useEffect(() => {
        if (!isTauri()) {
            return;
        }
        const unlisten = listen('app://close-requested', async () => {
            try {
                await flushPending();
            } finally {
                await getCurrentWindow().destroy();
            }
        });
        return () => {
            void unlisten.then((dispose) => dispose());
        };
    }, []);

    // 桌面端：启动后延迟检查一次更新（走 Tauri updater，能直接下载安装），有新版本在顶栏提醒
    useEffect(() => {
        if (!isTauri()) {
            return;
        }
        let cancelled = false;
        const timer = window.setTimeout(() => {
            checkForUpdate()
                .then((found) => {
                    if (!cancelled && found) {
                        setUpdateInfo(found);
                    }
                })
                .catch(() => {
                    // 检查失败（断网 / 更新清单不可达）静默忽略，不影响正常使用
                });
        }, 2500);
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, []);

    /** 顶栏点「新版本」：直接下载并安装更新，装完由安装器重启应用 */
    const handleStartUpdate = async () => {
        if (updateProgress) {
            return;
        }
        setUpdateProgress({ phase: 'downloading', percent: 0 });
        try {
            await installUpdate({
                onProgress: (percent) => setUpdateProgress({ phase: 'downloading', percent }),
                onInstalling: () => setUpdateProgress({ phase: 'installing', percent: 100 }),
            });
            // 走到这里说明安装器没有接管重启，提示用户手动重启
            toast('更新已安装，请手动重启应用', 'info');
        } catch (error) {
            setUpdateProgress(null);
            toast(
                error instanceof Error ? `更新失败：${error.message}` : '更新失败，请稍后重试',
                'error',
            );
        }
    };

    // 主题：数据加载完成后按设置应用；「跟随系统」时监听系统明暗变化
    useEffect(() => {
        if (!dataReady) {
            return;
        }
        const apply = () => {
            setResolvedTheme(resolveTheme(themeMode));
            applyTheme(themeMode);
        };
        apply();
        if (themeMode !== 'system') {
            return;
        }
        const media = window.matchMedia('(prefers-color-scheme: dark)');
        media.addEventListener('change', apply);
        return () => {
            media.removeEventListener('change', apply);
        };
    }, [dataReady, themeMode]);

    const activeUserId = sessionUser?.id ?? '';

    // 多端同步：页面可见时每 15 秒拉一次云端改动；切回窗口 / 重新聚焦时立即拉一次
    useEffect(() => {
        if (!activeUserId || !dataReady) {
            return;
        }
        const sync = () => {
            if (document.visibilityState === 'hidden') {
                return;
            }
            void useWorkbench.getState().syncNow();
        };
        const timer = window.setInterval(sync, 15000);
        document.addEventListener('visibilitychange', sync);
        window.addEventListener('focus', sync);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', sync);
            window.removeEventListener('focus', sync);
        };
    }, [activeUserId, dataReady]);

    // 提醒调度：数据就绪后每 30 秒检查一次，日程到点 / 每日汇总到点就发系统通知
    useEffect(() => {
        if (!activeUserId || !dataReady) {
            return;
        }
        const tick = () => {
            void runReminderTick(activeUserId);
        };
        tick();
        const timer = window.setInterval(tick, 30000);
        const onVisible = () => {
            if (document.visibilityState === 'visible') {
                tick();
            }
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [activeUserId, dataReady]);

    if (!sessionReady) {
        return <div className="app-loading">正在检查登录状态…</div>;
    }

    // 桌面端首次使用：先填服务器地址
    if (needServer) {
        return (
            <>
                <ServerSetupPage />
                <ToastLayer />
            </>
        );
    }

    // 未登录：登录 / 注册
    if (!sessionUser) {
        return (
            <>
                <LoginPage />
                <ToastLayer />
            </>
        );
    }

    if (!dataReady) {
        return <div className="app-loading">正在加载数据…</div>;
    }

    const openTaskCount = tasks.filter((task) => !task.done).length;

    return (
        <div className="app-root">
            <aside className="sidebar">
                <div className="sidebar-brand">
                    <div className="brand-logo">✨</div>
                    <div className="brand-title">个人工作台</div>
                </div>

                <nav className="sidebar-nav">
                    {NAV_ITEMS.map((item) => (
                        <button
                            key={item.key}
                            className={`nav-item ${page === item.key ? 'active' : ''}`}
                            onClick={() => setPage(item.key)}
                        >
                            <span className="nav-emoji">{item.emoji}</span>
                            <span>{item.label}</span>
                            {item.key === 'tasks' && openTaskCount > 0 ? (
                                <span className="nav-badge">{openTaskCount}</span>
                            ) : null}
                        </button>
                    ))}
                </nav>

                <div className="sidebar-footer">
                    <div className="sidebar-user" title={`当前登录：${sessionUser.username}`}>
                        👤 {sessionUser.username}
                    </div>
                    <button className="sidebar-logout" onClick={() => void logout()}>
                        退出登录
                    </button>
                </div>
            </aside>

            <div className="main-wrap">
                <header className="topbar">
                    <div className="topbar-brand">
                        <span className="topbar-bar" />
                        <span className="topbar-bar short" />
                        <span>个人工作台</span>
                    </div>
                    <div className="topbar-right">
                        {!online ? <span className="offline-badge">离线</span> : null}
                        {updateProgress ? (
                            <span className="update-badge busy">
                                {updateProgress.phase === 'installing'
                                    ? '正在安装更新…'
                                    : `正在下载更新 ${updateProgress.percent}%`}
                            </span>
                        ) : updateInfo ? (
                            <button
                                className="update-badge"
                                title={`发现新版本 v${updateInfo.version}，点击直接下载并安装`}
                                onClick={() => void handleStartUpdate()}
                            >
                                ⬆ 新版本 v{updateInfo.version}
                            </button>
                        ) : null}
                        {!isTauri() ? (
                            <a
                                className="download-btn"
                                href={desktopDownloadUrl()}
                                target="_blank"
                                rel="noreferrer"
                                title="从 GitHub 下载 Windows 桌面端安装包"
                            >
                                ⬇ 下载桌面端
                            </a>
                        ) : null}
                        <button
                            className="theme-toggle"
                            aria-label="切换主题"
                            title={resolvedTheme === 'dark' ? '切换到浅色主题' : '切换到暗色主题'}
                            onClick={() =>
                                updateSettings({ theme: resolvedTheme === 'dark' ? 'light' : 'dark' })
                            }
                        >
                            {resolvedTheme === 'dark' ? '☀️' : '🌙'}
                        </button>
                        <span className="topbar-bell">🔔</span>
                        <span className="topbar-date">{todayText}</span>
                    </div>
                </header>

                <main className="content">
                    {page === 'dashboard' ? <DashboardPage onNavigate={setPage} /> : null}
                    {page === 'tasks' ? <TodoModule /> : null}
                    {page === 'schedules' ? <SchedulesModule /> : null}
                    {page === 'goals' ? <GoalsModule /> : null}
                    {page === 'notes' ? <NotesModule /> : null}
                    {page === 'focus' ? <FocusModule /> : null}
                    {page === 'shortcuts' ? <ShortcutsModule /> : null}
                    {page === 'settings' ? <SettingsModule /> : null}
                </main>
            </div>

            <TodayReminder userId={activeUserId} onNavigate={setPage} />
            <ToastLayer />
        </div>
    );
}
