/**
 * 系统设置
 * 番茄钟默认时长、AI 助手配置、数据概览
 */
import { useEffect, useState } from 'react';
import {
    ApiFailure,
    apiAiChat,
    apiCreateInvite,
    apiGetInvite,
    currentVersion,
    isTauri,
    type InviteStatus,
} from '../../api/remote';
import { flushPending, useWorkbench } from '../../store/useWorkbench';
import { checkForUpdate, installUpdate } from '../../utils/updater';
import { toast } from '../../store/useToast';
import {
    AI_PROVIDER_PRESETS,
    THEME_OPTIONS,
    type AiConfig,
    type ReminderSettings,
} from '../../types';
import { formatDateTime } from '../../utils/date';

export function SettingsModule() {
    const settings = useWorkbench((state) => state.settings);
    const updateSettings = useWorkbench((state) => state.updateSettings);

    const tasks = useWorkbench((state) => state.tasks);
    const notes = useWorkbench((state) => state.notes);
    const schedules = useWorkbench((state) => state.schedules);
    const goals = useWorkbench((state) => state.goals);
    const shortcuts = useWorkbench((state) => state.shortcuts);
    const focus = useWorkbench((state) => state.focus);

    const [focusMinInput, setFocusMinInput] = useState(String(settings.pomodoroFocusMin));
    const [breakMinInput, setBreakMinInput] = useState(String(settings.pomodoroBreakMin));

    // 设置被规范化后同步回输入框
    useEffect(() => {
        setFocusMinInput(String(settings.pomodoroFocusMin));
    }, [settings.pomodoroFocusMin]);
    useEffect(() => {
        setBreakMinInput(String(settings.pomodoroBreakMin));
    }, [settings.pomodoroBreakMin]);

    /* ------------------------------ 提醒设置 ------------------------------ */

    const reminder = settings.reminder;
    const [leadInput, setLeadInput] = useState(String(reminder.leadMinutes));

    useEffect(() => {
        setLeadInput(String(reminder.leadMinutes));
    }, [reminder.leadMinutes]);

    /** 合并更新提醒配置（reminder 是嵌套对象，需要整块传） */
    const commitReminder = (patch: Partial<ReminderSettings>) => {
        updateSettings({ reminder: { ...reminder, ...patch } });
    };

    /* ------------------------------ AI 助手 ------------------------------ */

    const ai = settings.ai;
    const [baseUrlInput, setBaseUrlInput] = useState(ai.baseUrl);
    const [apiKeyInput, setApiKeyInput] = useState(ai.apiKey);
    const [modelInput, setModelInput] = useState(ai.model);
    const [tempInput, setTempInput] = useState(String(ai.temperature));
    const [testing, setTesting] = useState(false);

    useEffect(() => {
        setBaseUrlInput(ai.baseUrl);
    }, [ai.baseUrl]);
    useEffect(() => {
        setApiKeyInput(ai.apiKey);
    }, [ai.apiKey]);
    useEffect(() => {
        setModelInput(ai.model);
    }, [ai.model]);
    useEffect(() => {
        setTempInput(String(ai.temperature));
    }, [ai.temperature]);

    /** 合并更新 AI 配置（ai 是嵌套对象，需要整块传） */
    const commitAi = (patch: Partial<AiConfig>) => {
        updateSettings({ ai: { ...ai, ...patch } });
    };

    /** 切换服务商：自动填好该服务商的接口地址与默认模型 */
    const handleProviderChange = (providerId: string) => {
        const preset = AI_PROVIDER_PRESETS.find((item) => item.id === providerId);
        if (!preset) {
            return;
        }
        commitAi({
            provider: providerId,
            // 自定义时保留用户已经填好的地址和模型
            baseUrl: providerId === 'custom' ? ai.baseUrl : preset.baseUrl,
            model: providerId === 'custom' ? ai.model : preset.defaultModel,
        });
    };

    /** 测试连接：先把配置推到服务端，再让 AI 回一句 */
    const handleTest = async () => {
        if (testing) {
            return;
        }
        setTesting(true);
        try {
            // 设置是防抖保存的，这里强制落盘，保证服务端读到的是最新配置
            await flushPending();
            const result = await apiAiChat([
                { role: 'user', content: '只回复「连接成功」四个字，不要有别的输出。' },
            ]);
            toast(`AI 连接成功：${result.content.trim().slice(0, 40)}`, 'info');
        } catch (error) {
            toast(error instanceof ApiFailure ? error.message : '测试失败，请检查配置', 'error');
        } finally {
            setTesting(false);
        }
    };

    /* ------------------------------ 版本更新 ------------------------------ */

    const [checkingUpdate, setCheckingUpdate] = useState(false);
    /** 下载 / 安装更新时的进度，null 表示没在更新 */
    const [updateStage, setUpdateStage] = useState<{
        phase: 'downloading' | 'installing';
        percent: number;
    } | null>(null);

    /** 手动检查更新：有新版本直接下载并安装，没有就提示已是最新 */
    const handleCheckUpdate = async () => {
        if (checkingUpdate || updateStage) {
            return;
        }
        setCheckingUpdate(true);
        try {
            const found = await checkForUpdate();
            if (!found) {
                toast(`当前已是最新版本 v${currentVersion()}`, 'info');
                return;
            }
            toast(`发现新版本 v${found.version}，开始下载安装`, 'info');
            setUpdateStage({ phase: 'downloading', percent: 0 });
            await installUpdate({
                onProgress: (percent) => setUpdateStage({ phase: 'downloading', percent }),
                onInstalling: () => setUpdateStage({ phase: 'installing', percent: 100 }),
            });
            // 安装器正常情况下会接管并重启应用，走到这里说明需要手动重启
            toast('更新已安装，请手动重启应用', 'info');
        } catch (error) {
            toast(
                error instanceof Error ? `检查更新失败：${error.message}` : '检查更新失败，请检查网络后重试',
                'error',
            );
        } finally {
            setCheckingUpdate(false);
            setUpdateStage(null);
        }
    };

    /* ------------------------------ 邀请码 ------------------------------ */

    const [invite, setInvite] = useState<InviteStatus | null>(null);
    const [inviteLoading, setInviteLoading] = useState(false);

    // 进入设置页时取一次当前邀请码状态；失败静默，不影响其它设置项
    useEffect(() => {
        let cancelled = false;
        void apiGetInvite()
            .then((result) => {
                if (!cancelled) {
                    setInvite(result.invite);
                }
            })
            .catch(() => {
                // 拉取失败保持空状态，用户点「生成邀请码」时还会再请求一次并提示错误
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const inviteValid = invite !== null && invite.code !== null && !invite.used && !invite.expired;
    const inviteDaysLeft =
        invite && inviteValid ? Math.max(1, Math.ceil(invite.remainingMs / (24 * 60 * 60 * 1000))) : 0;

    /** 生成 / 重新生成邀请码（旧的有效码会作废） */
    const handleCreateInvite = async () => {
        if (inviteLoading) {
            return;
        }
        setInviteLoading(true);
        try {
            const result = await apiCreateInvite();
            setInvite(result.invite);
            toast('已生成邀请码，7 天内有效', 'info');
        } catch (error) {
            toast(
                error instanceof ApiFailure ? error.message : '生成邀请码失败，请稍后重试',
                'error',
            );
        } finally {
            setInviteLoading(false);
        }
    };

    /** 复制邀请码到剪贴板 */
    const handleCopyInvite = async () => {
        if (!invite?.code) {
            return;
        }
        try {
            await navigator.clipboard.writeText(invite.code);
            toast('已复制邀请码', 'info');
        } catch {
            toast('复制失败，请手动选中复制', 'error');
        }
    };

    const totalFocusMinutes = focus.sessions.reduce((sum, session) => sum + session.durationMin, 0);

    return (
        <div className="module-page">
            <div className="page-head">
                <h1 className="page-title">系统设置</h1>
                <span className="panel-sub">数据保存在你自己的服务器上，三端同步</span>
            </div>

            <div className="settings-grid">
                {/* 通用：番茄钟 + 外观主题 */}
                <div className="panel">
                    <div className="panel-head">
                        <div className="panel-title">
                            <span className="emoji">🎛️</span>
                            通用设置
                        </div>
                    </div>
                    <div className="setting-row">
                        <div>
                            <div className="setting-label">外观主题</div>
                            <div className="setting-hint">晚上用暗色不刺眼；「跟随系统」随系统明暗切换</div>
                        </div>
                        <div className="setting-control">
                            <div className="seg theme-seg" role="group" aria-label="外观主题">
                                {THEME_OPTIONS.map((item) => (
                                    <button
                                        key={item.value}
                                        type="button"
                                        className={`seg-btn ${
                                            settings.theme === item.value ? 'active' : ''
                                        }`}
                                        onClick={() => updateSettings({ theme: item.value })}
                                    >
                                        {item.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                    <div className="setting-row">
                        <div>
                            <div className="setting-label">日程到点提醒</div>
                            <div className="setting-hint">
                                日程开始前用系统通知提醒你（应用需保持打开）
                            </div>
                        </div>
                        <div className="setting-control">
                            <label className="check-label">
                                <input
                                    type="checkbox"
                                    className="checkbox"
                                    checked={reminder.scheduleEnabled}
                                    onChange={(event) =>
                                        commitReminder({ scheduleEnabled: event.target.checked })
                                    }
                                />
                                开启
                            </label>
                            {reminder.scheduleEnabled ? (
                                <>
                                    <span className="setting-hint">提前</span>
                                    <input
                                        className="input"
                                        type="number"
                                        min={0}
                                        max={120}
                                        value={leadInput}
                                        onChange={(event) => setLeadInput(event.target.value)}
                                        onBlur={() =>
                                            commitReminder({ leadMinutes: Number(leadInput) })
                                        }
                                    />
                                    <span className="setting-hint">分钟</span>
                                </>
                            ) : null}
                        </div>
                    </div>
                    <div className="setting-row">
                        <div>
                            <div className="setting-label">每日汇总提醒</div>
                            <div className="setting-hint">
                                每天这个时间把今天要做的事汇总通知一次（今天没事就不发）
                            </div>
                        </div>
                        <div className="setting-control">
                            <label className="check-label">
                                <input
                                    type="checkbox"
                                    className="checkbox"
                                    checked={reminder.dailyDigest}
                                    onChange={(event) =>
                                        commitReminder({ dailyDigest: event.target.checked })
                                    }
                                />
                                开启
                            </label>
                            {reminder.dailyDigest ? (
                                <input
                                    className="input time-input"
                                    type="time"
                                    value={reminder.dailyDigestTime}
                                    onChange={(event) =>
                                        commitReminder({
                                            dailyDigestTime:
                                                event.target.value || reminder.dailyDigestTime,
                                        })
                                    }
                                />
                            ) : null}
                        </div>
                    </div>
                    <div className="setting-row">
                        <div>
                            <div className="setting-label">专注时长</div>
                            <div className="setting-hint">单轮专注分钟数，范围 1 ~ 180</div>
                        </div>
                        <div className="setting-control">
                            <input
                                className="input"
                                type="number"
                                min={1}
                                max={180}
                                value={focusMinInput}
                                onChange={(event) => setFocusMinInput(event.target.value)}
                                onBlur={() =>
                                    updateSettings({ pomodoroFocusMin: Number(focusMinInput) })
                                }
                            />
                            <span className="setting-hint">分钟</span>
                        </div>
                    </div>
                    <div className="setting-row">
                        <div>
                            <div className="setting-label">休息时长</div>
                            <div className="setting-hint">单轮休息分钟数，范围 1 ~ 60</div>
                        </div>
                        <div className="setting-control">
                            <input
                                className="input"
                                type="number"
                                min={1}
                                max={60}
                                value={breakMinInput}
                                onChange={(event) => setBreakMinInput(event.target.value)}
                                onBlur={() =>
                                    updateSettings({ pomodoroBreakMin: Number(breakMinInput) })
                                }
                            />
                            <span className="setting-hint">分钟</span>
                        </div>
                    </div>
                </div>

                {/* AI 助手 */}
                <div className="panel panel-ai">
                    <div className="panel-head">
                        <div className="panel-title">
                            <span className="emoji">🤖</span>
                            AI 助手
                        </div>
                        <span className={ai.apiKey ? 'tag ok' : 'tag'}>
                            {ai.apiKey ? '已配置' : '未配置'}
                        </span>
                    </div>
                    <p className="setting-hint" style={{ marginTop: 0 }}>
                        用于「知识库」里的 AI 问答。接口按 OpenAI 兼容格式调用，
                        密钥存在你自己的账号数据里，由服务端代为请求，浏览器不直接持有。
                    </p>

                    <div className="setting-row">
                        <div>
                            <div className="setting-label">服务商</div>
                            <div className="setting-hint">选一个会自动填好地址和默认模型</div>
                        </div>
                        <div className="setting-control">
                            <select
                                className="input"
                                value={ai.provider}
                                onChange={(event) => handleProviderChange(event.target.value)}
                            >
                                {AI_PROVIDER_PRESETS.map((preset) => (
                                    <option key={preset.id} value={preset.id}>
                                        {preset.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>

                    <div className="setting-row">
                        <div>
                            <div className="setting-label">接口地址</div>
                            <div className="setting-hint">OpenAI 兼容的 base url，一般以 /v1 结尾</div>
                        </div>
                        <div className="setting-control">
                            <input
                                className="input wide"
                                placeholder="https://api.deepseek.com/v1"
                                value={baseUrlInput}
                                onChange={(event) => setBaseUrlInput(event.target.value)}
                                onBlur={() => commitAi({ baseUrl: baseUrlInput.trim() })}
                            />
                        </div>
                    </div>

                    <div className="setting-row">
                        <div>
                            <div className="setting-label">API Key</div>
                            <div className="setting-hint">在服务商控制台申请，只保存在你的账号数据里</div>
                        </div>
                        <div className="setting-control">
                            <input
                                className="input wide"
                                type="password"
                                placeholder="sk-..."
                                autoComplete="off"
                                value={apiKeyInput}
                                onChange={(event) => setApiKeyInput(event.target.value)}
                                onBlur={() => commitAi({ apiKey: apiKeyInput.trim() })}
                            />
                        </div>
                    </div>

                    <div className="setting-row">
                        <div>
                            <div className="setting-label">模型</div>
                            <div className="setting-hint">比如 deepseek-flash、qwen-plus、gpt-4o-mini</div>
                        </div>
                        <div className="setting-control">
                            <input
                                className="input"
                                placeholder="deepseek-flash"
                                value={modelInput}
                                onChange={(event) => setModelInput(event.target.value)}
                                onBlur={() => commitAi({ model: modelInput.trim() })}
                            />
                        </div>
                    </div>

                    <div className="setting-row">
                        <div>
                            <div className="setting-label">温度</div>
                            <div className="setting-hint">0 ~ 2，越小回答越稳定，问答类建议 0.2 ~ 0.5</div>
                        </div>
                        <div className="setting-control">
                            <input
                                className="input"
                                type="number"
                                min={0}
                                max={2}
                                step={0.1}
                                value={tempInput}
                                onChange={(event) => setTempInput(event.target.value)}
                                onBlur={() => commitAi({ temperature: Number(tempInput) })}
                            />
                        </div>
                    </div>

                    <div className="setting-row">
                        <div>
                            <div className="setting-label">测试连接</div>
                            <div className="setting-hint">先用一条消息试一次，能回来说明配置可用</div>
                        </div>
                        <div className="setting-control">
                            <button className="btn ghost sm" disabled={testing} onClick={() => void handleTest()}>
                                {testing ? '测试中…' : '测试连接'}
                            </button>
                        </div>
                    </div>
                </div>

                {/* 数据概览 */}
                <div className="panel">
                    <div className="panel-head">
                        <div className="panel-title">
                            <span className="emoji">📦</span>
                            数据概览
                        </div>
                    </div>
                    <div className="setting-row">
                        <div className="setting-label">任务</div>
                        <div className="setting-control">
                            <span className="tag">{tasks.length} 条</span>
                        </div>
                    </div>
                    <div className="setting-row">
                        <div className="setting-label">日程</div>
                        <div className="setting-control">
                            <span className="tag">{schedules.length} 条</span>
                        </div>
                    </div>
                    <div className="setting-row">
                        <div className="setting-label">目标</div>
                        <div className="setting-control">
                            <span className="tag">{goals.length} 条</span>
                        </div>
                    </div>
                    <div className="setting-row">
                        <div className="setting-label">知识库文档</div>
                        <div className="setting-control">
                            <span className="tag">{notes.length} 篇</span>
                        </div>
                    </div>
                    <div className="setting-row">
                        <div className="setting-label">快捷入口</div>
                        <div className="setting-control">
                            <span className="tag">{shortcuts.length} 个</span>
                        </div>
                    </div>
                    <div className="setting-row">
                        <div className="setting-label">专注记录</div>
                        <div className="setting-control">
                            <span className="tag">
                                {focus.sessions.length} 条 · 共 {totalFocusMinutes} 分钟
                            </span>
                        </div>
                    </div>
                </div>

                {/* 邀请注册 */}
                <div className="panel panel-invite">
                    <div className="panel-head">
                        <div className="panel-title">
                            <span className="emoji">🎟️</span>
                            邀请注册
                        </div>
                        {invite === null ? null : inviteValid ? (
                            <span className="tag ok">有效</span>
                        ) : invite.used ? (
                            <span className="tag">已使用</span>
                        ) : invite.expired ? (
                            <span className="tag warn">已过期</span>
                        ) : null}
                    </div>

                    {invite && invite.code ? (
                        <>
                            <div className="invite-code-row">
                                <div className={`invite-code ${inviteValid ? '' : 'dim'}`}>
                                    {invite.code}
                                </div>
                                {inviteValid ? (
                                    <button
                                        className="btn ghost sm"
                                        onClick={() => void handleCopyInvite()}
                                    >
                                        复制
                                    </button>
                                ) : null}
                            </div>
                            <p className="setting-hint" style={{ marginTop: 0 }}>
                                {invite.used
                                    ? `已被「${invite.usedBy}」用于注册，还想邀请别人请重新生成。`
                                    : invite.expired
                                      ? `已于 ${formatDateTime(invite.expiresAt ?? '')} 过期，重新生成一个即可。`
                                      : `有效期至 ${formatDateTime(invite.expiresAt ?? '')}，还剩约 ${inviteDaysLeft} 天；被使用一次后立即失效。`}
                            </p>
                        </>
                    ) : (
                        <p className="setting-hint" style={{ marginTop: 0 }}>
                            把邀请码发给朋友，对方注册时填上即可。每个邀请码 7 天内有效，用过一次就失效。
                        </p>
                    )}

                    <div className="invite-actions">
                        <button
                            className="btn primary"
                            disabled={inviteLoading}
                            onClick={() => void handleCreateInvite()}
                        >
                            {inviteLoading
                                ? '生成中…'
                                : invite && invite.code && !inviteValid
                                  ? '重新生成邀请码'
                                  : invite && invite.code
                                    ? '重新生成'
                                    : '生成邀请码'}
                        </button>
                        <span className="setting-hint">重新生成会让上一个未使用的邀请码立即失效</span>
                    </div>
                </div>

                {/* 关于 */}
                <div className="panel panel-about">
                    <div className="panel-head">
                        <div className="panel-title">
                            <span className="emoji">ℹ️</span>
                            关于
                        </div>
                    </div>
                    <div className="setting-row">
                        <div className="setting-label">应用</div>
                        <div className="setting-control">
                            <span className="tag">个人工作台 v{currentVersion()}</span>
                        </div>
                    </div>
                    {isTauri() ? (
                        <div className="setting-row">
                            <div>
                                <div className="setting-label">版本更新</div>
                                <div className="setting-hint">
                                    启动时会自动检查；点这里可直接下载安装新版本
                                </div>
                            </div>
                            <div className="setting-control">
                                <button
                                    className="btn ghost sm"
                                    disabled={checkingUpdate || updateStage !== null}
                                    onClick={() => void handleCheckUpdate()}
                                >
                                    {updateStage
                                        ? updateStage.phase === 'installing'
                                            ? '正在安装…'
                                            : `下载中 ${updateStage.percent}%`
                                        : checkingUpdate
                                          ? '检查中…'
                                          : '检查更新'}
                                </button>
                            </div>
                        </div>
                    ) : null}
                    <div className="setting-row">
                        <div className="setting-label">使用方式</div>
                        <div className="setting-control">
                            <span className="tag">桌面端 / 网页版 / 手机</span>
                        </div>
                    </div>
                    <div className="setting-row">
                        <div className="setting-label">数据同步</div>
                        <div className="setting-control">
                            <span className="tag ok">已连接你的服务器</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
