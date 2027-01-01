/**
 * 专注计时
 * 计时基准是「结束时间戳」，界面只做换算，切后台 / 系统休眠后不漂移
 * 进行中的轮次写进 focus.json，应用重启后按规则恢复
 */
import { useEffect, useMemo, useState } from 'react';
import { useWorkbench } from '../../store/useWorkbench';
import { toast } from '../../store/useToast';
import type { ActiveRound, FocusSession } from '../../types';
import {
    formatMs,
    formatTime,
    isoToLocalDate,
    mondayOf,
    recentDays,
    todayLocal,
} from '../../utils/date';
import { newId } from '../../utils/id';

/** 圆环半径与周长（viewBox 240x240） */
const RING_RADIUS = 110;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** 完成提示音：Web Audio 现场合成，被策略拒绝时静默跳过 */
function beep(): void {
    try {
        const audioCtx = new AudioContext();
        const oscillator = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.value = 880;
        gain.gain.setValueAtTime(0.08, audioCtx.currentTime);
        oscillator.connect(gain);
        gain.connect(audioCtx.destination);
        oscillator.start();
        oscillator.stop(audioCtx.currentTime + 0.25);
        window.setTimeout(() => {
            void audioCtx.close();
        }, 600);
    } catch {
        // 忽略：提示音不是必需功能
    }
}

/** 按阶段给出界面文案 */
function phaseLabel(active: ActiveRound | null): string {
    if (active === null) {
        return '准备开始';
    }
    if (active.phase === 'focus') {
        return active.endAt === null ? '专注已暂停' : '专注中';
    }
    return active.endAt === null ? '休息已暂停' : '休息中';
}

export function FocusModule() {
    const focus = useWorkbench((state) => state.focus);
    const settings = useWorkbench((state) => state.settings);
    const updateFocus = useWorkbench((state) => state.updateFocus);
    const updateSettings = useWorkbench((state) => state.updateSettings);

    const active = focus.active;
    const running = active !== null && active.endAt !== null;

    const [now, setNow] = useState(() => Date.now());
    const [labelInput, setLabelInput] = useState('');
    const [focusMinInput, setFocusMinInput] = useState(String(settings.pomodoroFocusMin));
    const [breakMinInput, setBreakMinInput] = useState(String(settings.pomodoroBreakMin));

    // 运行中每 250ms 刷新显示，不写盘
    useEffect(() => {
        if (!running) {
            return;
        }
        const timer = window.setInterval(() => {
            setNow(Date.now());
        }, 250);
        return () => {
            window.clearInterval(timer);
        };
    }, [running, active?.endAt]);

    // 设置被规范化后同步回输入框
    useEffect(() => {
        setFocusMinInput(String(settings.pomodoroFocusMin));
    }, [settings.pomodoroFocusMin]);
    useEffect(() => {
        setBreakMinInput(String(settings.pomodoroBreakMin));
    }, [settings.pomodoroBreakMin]);

    /** 本轮总时长 */
    const totalMs = active ? active.durationMin * 60000 : settings.pomodoroFocusMin * 60000;
    /** 剩余毫秒：运行中按结束时间戳换算，暂停时取落盘的剩余值 */
    const remainingMs =
        active === null
            ? settings.pomodoroFocusMin * 60000
            : active.endAt !== null
              ? Math.max(0, new Date(active.endAt).getTime() - now)
              : active.remainingMs;
    const progress = totalMs > 0 ? Math.min(1, Math.max(0, remainingMs / totalMs)) : 0;

    /** 到点结算：专注落一条记录，休息只清状态 */
    useEffect(() => {
        if (active === null || active.endAt === null) {
            return;
        }
        if (now < new Date(active.endAt).getTime()) {
            return;
        }
        if (active.phase === 'focus') {
            const session: FocusSession = {
                id: newId(),
                startedAt: active.startedAt,
                endedAt: new Date().toISOString(),
                durationMin: active.durationMin,
                label: active.label,
            };
            updateFocus((prev) => ({ sessions: [...prev.sessions, session], active: null }));
            toast('本轮专注完成，休息一下', 'success');
            beep();
        } else {
            updateFocus((prev) => ({ ...prev, active: null }));
            toast('休息结束，可以开始下一轮了', 'success');
            beep();
        }
    }, [now, active, updateFocus]);

    /* ---------------------------- 计时操作 ---------------------------- */

    /** 开始一轮 */
    const startRound = (phase: 'focus' | 'break') => {
        if (active !== null) {
            return;
        }
        const durationMin = phase === 'focus' ? settings.pomodoroFocusMin : settings.pomodoroBreakMin;
        const startedAt = new Date().toISOString();
        const round: ActiveRound = {
            phase,
            startedAt,
            endAt: new Date(Date.now() + durationMin * 60000).toISOString(),
            remainingMs: 0,
            durationMin,
            label: phase === 'focus' ? labelInput.trim().slice(0, 50) : '',
        };
        setNow(Date.now());
        updateFocus((prev) => ({ ...prev, active: round }));
    };

    /** 暂停 */
    const pauseRound = () => {
        if (active === null || active.endAt === null) {
            return;
        }
        const remaining = Math.max(0, new Date(active.endAt).getTime() - Date.now());
        updateFocus((prev) => ({
            ...prev,
            active: prev.active === null ? null : { ...prev.active, endAt: null, remainingMs: remaining },
        }));
    };

    /** 继续 */
    const resumeRound = () => {
        if (active === null || active.endAt !== null) {
            return;
        }
        const endAt = new Date(Date.now() + active.remainingMs).toISOString();
        setNow(Date.now());
        updateFocus((prev) => ({
            ...prev,
            active: prev.active === null ? null : { ...prev.active, endAt },
        }));
    };

    /** 放弃：不写库 */
    const abandonRound = () => {
        updateFocus((prev) => ({ ...prev, active: null }));
    };

    /** 结束并记录：实际投入不足 1 分钟则不记录 */
    const finishAndRecord = () => {
        if (active === null || active.phase !== 'focus') {
            return;
        }
        const investedMs = Math.max(0, active.durationMin * 60000 - remainingMs);
        const durationMin = Math.ceil(investedMs / 60000);
        if (durationMin < 1) {
            toast('专注时间不足 1 分钟，本次不记录', 'info');
            updateFocus((prev) => ({ ...prev, active: null }));
            return;
        }
        const session: FocusSession = {
            id: newId(),
            startedAt: active.startedAt,
            endedAt: new Date().toISOString(),
            durationMin,
            label: active.label,
        };
        updateFocus((prev) => ({ sessions: [...prev.sessions, session], active: null }));
        toast(`已记录本次专注 ${durationMin} 分钟`, 'success');
    };

    /* ---------------------------- 统计 ---------------------------- */

    const today = todayLocal();

    const stats = useMemo(() => {
        const weekStart = mondayOf(today);
        let todayCount = 0;
        let todayMinutes = 0;
        let weekMinutes = 0;
        for (const session of focus.sessions) {
            const day = isoToLocalDate(session.endedAt);
            if (day === today) {
                todayCount += 1;
                todayMinutes += session.durationMin;
            }
            if (day >= weekStart && day <= today) {
                weekMinutes += session.durationMin;
            }
        }
        return { todayCount, todayMinutes, weekMinutes };
    }, [focus.sessions, today]);

    /** 最近 7 天按本地日期聚合的分钟数 */
    const chart = useMemo(() => {
        const days = recentDays(7);
        const minutesMap = new Map<string, number>();
        for (const day of days) {
            minutesMap.set(day, 0);
        }
        for (const session of focus.sessions) {
            const day = isoToLocalDate(session.endedAt);
            if (minutesMap.has(day)) {
                minutesMap.set(day, (minutesMap.get(day) ?? 0) + session.durationMin);
            }
        }
        const values = days.map((day) => minutesMap.get(day) ?? 0);
        const maxValue = Math.max(1, ...values);
        return days.map((day, index) => ({
            day,
            minutes: values[index],
            ratio: values[index] / maxValue,
        }));
    }, [focus.sessions]);

    /** 最近 8 条记录 */
    const recentSessions = useMemo(
        () =>
            [...focus.sessions].sort((a, b) => (a.endedAt < b.endedAt ? 1 : -1)).slice(0, 8),
        [focus.sessions],
    );

    const canFinishAndRecord = active !== null && active.phase === 'focus';

    return (
        <div className="module-page">
            <div className="page-head">
                <h1 className="page-title">专注计时</h1>
                <span className="panel-sub">专注结束会自动记入时间分布</span>
            </div>

            <div className="focus-wrap">
                {/* 计时面板 */}
                <div className="focus-panel">
                    <div className="focus-ring">
                        <svg viewBox="0 0 240 240">
                            <circle
                                className="focus-ring-track"
                                cx="120"
                                cy="120"
                                r={RING_RADIUS}
                                fill="none"
                                strokeWidth={11}
                            />
                            <circle
                                className={`focus-ring-bar ${active?.phase === 'break' ? 'brk' : ''}`}
                                cx="120"
                                cy="120"
                                r={RING_RADIUS}
                                fill="none"
                                strokeWidth={11}
                                strokeLinecap="round"
                                strokeDasharray={RING_CIRCUMFERENCE}
                                strokeDashoffset={RING_CIRCUMFERENCE * (1 - progress)}
                            />
                        </svg>
                        <div className="focus-time">{formatMs(remainingMs)}</div>
                        <div className="focus-phase">{phaseLabel(active)}</div>
                    </div>

                    <div className="focus-controls">
                        {active === null ? (
                            <>
                                <button className="btn primary" onClick={() => startRound('focus')}>
                                    开始专注
                                </button>
                                <button className="btn" onClick={() => startRound('break')}>
                                    开始休息
                                </button>
                            </>
                        ) : (
                            <>
                                {active.endAt === null ? (
                                    <button className="btn primary" onClick={resumeRound}>
                                        继续
                                    </button>
                                ) : (
                                    <button className="btn" onClick={pauseRound}>
                                        暂停
                                    </button>
                                )}
                                {canFinishAndRecord ? (
                                    <button className="btn" onClick={finishAndRecord}>
                                        结束并记录
                                    </button>
                                ) : null}
                                <button className="btn danger" onClick={abandonRound}>
                                    放弃
                                </button>
                            </>
                        )}
                    </div>

                    <div className="focus-config">
                        <span>专注</span>
                        <input
                            className="input"
                            type="number"
                            min={1}
                            max={180}
                            value={focusMinInput}
                            onChange={(event) => setFocusMinInput(event.target.value)}
                            onBlur={() => updateSettings({ pomodoroFocusMin: Number(focusMinInput) })}
                        />
                        <span>分钟 · 休息</span>
                        <input
                            className="input"
                            type="number"
                            min={1}
                            max={60}
                            value={breakMinInput}
                            onChange={(event) => setBreakMinInput(event.target.value)}
                            onBlur={() => updateSettings({ pomodoroBreakMin: Number(breakMinInput) })}
                        />
                        <span>分钟</span>
                    </div>

                    <div className="focus-config">
                        <span>本轮标签</span>
                        <input
                            className="input label"
                            placeholder="例如：写周报（会用于时间分布）"
                            value={labelInput}
                            maxLength={50}
                            disabled={active !== null}
                            onChange={(event) => setLabelInput(event.target.value)}
                        />
                    </div>
                </div>

                {/* 统计面板 */}
                <div className="panel focus-stats">
                    <div className="stat-mini-grid">
                        <div className="stat-mini">
                            <div className="stat-mini-value">{stats.todayCount}</div>
                            <div className="stat-mini-label">今日轮数</div>
                        </div>
                        <div className="stat-mini">
                            <div className="stat-mini-value">{stats.todayMinutes}</div>
                            <div className="stat-mini-label">今日分钟</div>
                        </div>
                        <div className="stat-mini">
                            <div className="stat-mini-value">{stats.weekMinutes}</div>
                            <div className="stat-mini-label">本周分钟</div>
                        </div>
                    </div>

                    <div>
                        <div className="section-label">最近 7 天</div>
                        <div className="bar-chart">
                            {chart.map((item) => (
                                <div key={item.day} className="bar-col">
                                    <div className="bar-value">
                                        {item.minutes > 0 ? item.minutes : ''}
                                    </div>
                                    <div className="bar-area">
                                        <div
                                            className={`bar-fill ${
                                                item.minutes > 0 ? 'has-value' : ''
                                            }`}
                                            style={{
                                                height:
                                                    item.minutes > 0
                                                        ? `${Math.max(6, item.ratio * 100)}%`
                                                        : '2px',
                                            }}
                                        />
                                    </div>
                                    <div className="bar-label">{item.day.slice(5)}</div>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div>
                        <div className="section-label">最近记录</div>
                        {recentSessions.length === 0 ? (
                            <div className="empty-state">完成一轮专注后，这里会出现记录</div>
                        ) : (
                            <div className="recent-list">
                                {recentSessions.map((session) => (
                                    <div key={session.id} className="recent-row">
                                        <span className="recent-time">
                                            {formatTime(session.endedAt)}
                                        </span>
                                        <span className="recent-label">
                                            {session.label || '专注'}
                                        </span>
                                        <span className="recent-duration">
                                            {session.durationMin} 分钟
                                        </span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
