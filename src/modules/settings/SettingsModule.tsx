/**
 * 系统设置
 * 番茄钟默认时长、本地数据概览、数据存放位置说明
 */
import { useEffect, useState } from 'react';
import { useWorkbench } from '../../store/useWorkbench';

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

    const totalFocusMinutes = focus.sessions.reduce((sum, session) => sum + session.durationMin, 0);

    return (
        <div className="module-page">
            <div className="page-head">
                <h1 className="page-title">系统设置</h1>
                <span className="panel-sub">所有数据只保存在本机，不会上传</span>
            </div>

            <div className="settings-grid">
                {/* 番茄钟 */}
                <div className="panel">
                    <div className="panel-head">
                        <div className="panel-title">
                            <span className="emoji">⏱️</span>
                            专注设置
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

                {/* 数据概览 */}
                <div className="panel">
                    <div className="panel-head">
                        <div className="panel-title">
                            <span className="emoji">📦</span>
                            本地数据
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
                        <div className="setting-label">笔记</div>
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

                {/* 数据存放位置 */}
                <div className="panel">
                    <div className="panel-head">
                        <div className="panel-title">
                            <span className="emoji">💾</span>
                            数据存放位置
                        </div>
                    </div>
                    <p className="setting-hint" style={{ marginTop: 0 }}>
                        所有数据以明文 JSON 保存在下面的目录里，可直接复制备份或整体迁移到新电脑。
                    </p>
                    <div className="path-box">%APPDATA%\com.pxk.workbench\data\</div>
                </div>

                {/* 关于 */}
                <div className="panel">
                    <div className="panel-head">
                        <div className="panel-title">
                            <span className="emoji">ℹ️</span>
                            关于
                        </div>
                    </div>
                    <div className="setting-row">
                        <div className="setting-label">应用</div>
                        <div className="setting-control">
                            <span className="tag">个人工作台 v0.1.0</span>
                        </div>
                    </div>
                    <div className="setting-row">
                        <div className="setting-label">运行方式</div>
                        <div className="setting-control">
                            <span className="tag">本地离线运行</span>
                        </div>
                    </div>
                    <div className="setting-row">
                        <div className="setting-label">网络请求</div>
                        <div className="setting-control">
                            <span className="tag ok">无</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
