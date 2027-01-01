/**
 * 日常工作站（仪表盘）
 * 结构：搜索框 → 标题与时间范围 → 标语 → 四张统计卡 → 双列卡片区
 * 所有数字都由本地真实数据算出来，没有写死的示例值
 */
import { useMemo, useState } from 'react';
import type { PageKey } from '../navigation';
import { useWorkbench } from '../store/useWorkbench';
import { DEFAULT_CATEGORY, type Shortcut } from '../types';
import { addDays, isoToLocalDate, mondayOf, todayLocal } from '../utils/date';

type RangeKey = 'today' | 'week' | 'month';

const RANGE_LIST: Array<{ key: RangeKey; label: string }> = [
    { key: 'today', label: '今天' },
    { key: 'week', label: '近7天' },
    { key: 'month', label: '本月' },
];

/** 环形图配色 */
const DONUT_COLORS = ['#14375f', '#2563ab', '#3f9c6d', '#d99a2b', '#7b5cd6', '#e0574b', '#5b8cc4'];

const DONUT_RADIUS = 54;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;

/** 快捷入口类型对应的 emoji */
const SHORTCUT_EMOJI: Record<Shortcut['type'], string> = {
    url: '🔗',
    folder: '📁',
    file: '📄',
    app: '🚀',
};

interface RangeBounds {
    start: string;
    end: string;
    prevStart: string;
    prevEnd: string;
    label: string;
}

/** 根据范围算出本周期与上一周期的日期区间 */
function rangeBounds(range: RangeKey, today: string): RangeBounds {
    if (range === 'today') {
        const prev = addDays(today, -1);
        return { start: today, end: today, prevStart: prev, prevEnd: prev, label: '今日' };
    }
    if (range === 'week') {
        const start = mondayOf(today);
        return {
            start,
            end: today,
            prevStart: addDays(start, -7),
            prevEnd: addDays(start, -1),
            label: '本周',
        };
    }
    const parts = today.split('-').map(Number);
    const start = `${parts[0]}-${String(parts[1]).padStart(2, '0')}-01`;
    const prevMonthDate = new Date(parts[0], parts[1] - 2, 1);
    const prevStart = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}-01`;
    return { start, end: today, prevStart, prevEnd: addDays(start, -1), label: '本月' };
}

function inRange(dateStr: string, start: string, end: string): boolean {
    return dateStr >= start && dateStr <= end;
}

/** 两个日期相差的天数（to - from） */
function daysBetween(from: string, to: string): number {
    return Math.round((new Date(to).getTime() - new Date(from).getTime()) / 86400000);
}

interface DashboardPageProps {
    onNavigate: (page: PageKey) => void;
}

export function DashboardPage({ onNavigate }: DashboardPageProps) {
    const tasks = useWorkbench((state) => state.tasks);
    const notes = useWorkbench((state) => state.notes);
    const schedules = useWorkbench((state) => state.schedules);
    const goals = useWorkbench((state) => state.goals);
    const shortcuts = useWorkbench((state) => state.shortcuts);
    const focus = useWorkbench((state) => state.focus);
    const toggleTask = useWorkbench((state) => state.toggleTask);
    const toggleGoal = useWorkbench((state) => state.toggleGoal);

    const [range, setRange] = useState<RangeKey>('week');
    const [keyword, setKeyword] = useState('');

    const today = todayLocal();
    const bounds = useMemo(() => rangeBounds(range, today), [range, today]);

    /* ---------------------------- 统计卡 ---------------------------- */

    const stats = useMemo(() => {
        const openTotal = tasks.filter((task) => !task.done).length;
        const newThisWeek = tasks.filter(
            (task) => isoToLocalDate(task.createdAt) >= mondayOf(today),
        ).length;

        const inProgress = tasks.filter(
            (task) => !task.done && (task.dueDate === null || task.dueDate >= today),
        ).length;
        const overdue = tasks.filter(
            (task) => !task.done && task.dueDate !== null && task.dueDate < today,
        ).length;

        const doneTotal = tasks.filter((task) => task.done).length;
        const doneInRange = tasks.filter(
            (task) =>
                task.done &&
                task.completedAt !== null &&
                inRange(isoToLocalDate(task.completedAt), bounds.start, bounds.end),
        ).length;
        const donePrev = tasks.filter(
            (task) =>
                task.done &&
                task.completedAt !== null &&
                inRange(isoToLocalDate(task.completedAt), bounds.prevStart, bounds.prevEnd),
        ).length;

        // 本周期完成率 = 本周期完成 /（本周期完成 + 本周期新建且仍未完成）
        const openInRange = tasks.filter(
            (task) => !task.done && inRange(isoToLocalDate(task.createdAt), bounds.start, bounds.end),
        ).length;
        const openPrev = tasks.filter(
            (task) => !task.done && inRange(isoToLocalDate(task.createdAt), bounds.prevStart, bounds.prevEnd),
        ).length;
        const rate =
            doneInRange + openInRange === 0
                ? 0
                : Math.round((doneInRange / (doneInRange + openInRange)) * 100);
        const prevRate =
            donePrev + openPrev === 0 ? 0 : Math.round((donePrev / (donePrev + openPrev)) * 100);

        return {
            openTotal,
            newThisWeek,
            inProgress,
            overdue,
            doneTotal,
            doneInRange,
            rate,
            rateDiff: rate - prevRate,
        };
    }, [tasks, today, bounds]);

    /* -------------------------- 分类进度 -------------------------- */

    const categoryStats = useMemo(() => {
        const map = new Map<string, { total: number; done: number }>();
        for (const task of tasks) {
            const key = task.category || DEFAULT_CATEGORY;
            const current = map.get(key) ?? { total: 0, done: 0 };
            current.total += 1;
            if (task.done) {
                current.done += 1;
            }
            map.set(key, current);
        }
        return Array.from(map.entries())
            .map(([name, stat]) => ({
                name,
                total: stat.total,
                done: stat.done,
                rate: Math.round((stat.done / stat.total) * 100),
            }))
            .sort((a, b) => b.total - a.total || b.rate - a.rate)
            .slice(0, 5);
    }, [tasks]);

    /* -------------------------- 时间分布 -------------------------- */

    const distribution = useMemo(() => {
        const map = new Map<string, number>();
        let totalMinutes = 0;
        for (const session of focus.sessions) {
            const day = isoToLocalDate(session.endedAt);
            if (!inRange(day, bounds.start, bounds.end)) {
                continue;
            }
            const key = session.label.trim() || '未标注';
            map.set(key, (map.get(key) ?? 0) + session.durationMin);
            totalMinutes += session.durationMin;
        }
        const items = Array.from(map.entries())
            .map(([name, minutes]) => ({ name, minutes }))
            .sort((a, b) => b.minutes - a.minutes);
        return { items, totalMinutes };
    }, [focus.sessions, bounds]);

    /** 环形图分段 */
    const donutSegments = useMemo(() => {
        if (distribution.totalMinutes === 0) {
            return [];
        }
        let offset = 0;
        return distribution.items.map((item, index) => {
            const portion = item.minutes / distribution.totalMinutes;
            const length = portion * DONUT_CIRCUMFERENCE;
            const segment = {
                color: DONUT_COLORS[index % DONUT_COLORS.length],
                dashArray: `${length} ${DONUT_CIRCUMFERENCE - length}`,
                dashOffset: -offset,
                portion,
            };
            offset += length;
            return segment;
        });
    }, [distribution]);

    /* -------------------------- 今日待办 -------------------------- */

    const todayTasks = useMemo(
        () =>
            tasks
                .filter((task) => !task.done && task.dueDate !== null && task.dueDate <= today)
                .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''))
                .slice(0, 5),
        [tasks, today],
    );

    /* -------------------------- 今日日程 -------------------------- */

    const todaySchedules = useMemo(
        () =>
            schedules
                .filter((item) => item.date === today)
                .sort((a, b) => a.time.localeCompare(b.time)),
        [schedules, today],
    );

    /* -------------------------- 本周目标 -------------------------- */

    const weekGoalStart = mondayOf(today);
    const weekGoals = useMemo(
        () => goals.filter((goal) => goal.weekStart === weekGoalStart),
        [goals, weekGoalStart],
    );
    const goalRate =
        weekGoals.length === 0
            ? 0
            : Math.round((weekGoals.filter((goal) => goal.done).length / weekGoals.length) * 100);

    /* -------------------------- 快捷工具 -------------------------- */

    const quickItems = shortcuts.slice(0, 5);

    /* -------------------------- 搜索结果 -------------------------- */

    const searchResults = useMemo(() => {
        const kw = keyword.trim().toLowerCase();
        if (!kw) {
            return null;
        }
        const hits: Array<{ key: string; type: string; title: string; sub: string; page: PageKey }> = [];
        for (const task of tasks) {
            if (task.title.toLowerCase().includes(kw) || task.note.toLowerCase().includes(kw)) {
                hits.push({
                    key: `task-${task.id}`,
                    type: '任务',
                    title: task.title,
                    sub: task.done ? '已完成' : task.dueDate ? `截止 ${task.dueDate}` : '无截止日',
                    page: 'tasks',
                });
            }
        }
        for (const note of notes) {
            if (note.title.toLowerCase().includes(kw) || note.content.toLowerCase().includes(kw)) {
                hits.push({
                    key: `note-${note.id}`,
                    type: '笔记',
                    title: note.title,
                    sub: note.tags.join(' / ') || '文档资料',
                    page: 'notes',
                });
            }
        }
        for (const item of schedules) {
            if (item.title.toLowerCase().includes(kw)) {
                hits.push({
                    key: `schedule-${item.id}`,
                    type: '日程',
                    title: item.title,
                    sub: `${item.date} ${item.time}`,
                    page: 'schedules',
                });
            }
        }
        for (const goal of goals) {
            if (goal.title.toLowerCase().includes(kw)) {
                hits.push({
                    key: `goal-${goal.id}`,
                    type: '目标',
                    title: goal.title,
                    sub: goal.done ? '已完成' : '进行中',
                    page: 'goals',
                });
            }
        }
        return hits.slice(0, 20);
    }, [keyword, tasks, notes, schedules, goals]);

    const totalHours = (distribution.totalMinutes / 60).toFixed(1);

    return (
        <>
            {/* 顶部搜索 */}
            <div className="search-bar">
                <span className="icon">🔍</span>
                <input
                    placeholder="搜索任务、文档、笔记、日程…"
                    value={keyword}
                    onChange={(event) => setKeyword(event.target.value)}
                />
                {keyword ? (
                    <button className="btn ghost sm" onClick={() => setKeyword('')}>
                        清空
                    </button>
                ) : null}
            </div>

            {searchResults ? (
                <div className="panel">
                    <div className="panel-head">
                        <div className="panel-title">
                            <span className="emoji">🔎</span>
                            搜索结果（{searchResults.length}）
                        </div>
                    </div>
                    {searchResults.length === 0 ? (
                        <div className="empty-state">没有找到匹配「{keyword}」的内容</div>
                    ) : (
                        <div className="list-card">
                            {searchResults.map((hit) => (
                                <div
                                    key={hit.key}
                                    className="list-row"
                                    style={{ cursor: 'pointer', alignItems: 'center' }}
                                    onClick={() => {
                                        onNavigate(hit.page);
                                        setKeyword('');
                                    }}
                                >
                                    <span className="tag">{hit.type}</span>
                                    <div className="row-main">
                                        <div className="row-title">{hit.title}</div>
                                    </div>
                                    <span className="line-time">{hit.sub}</span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            ) : (
                <>
                    {/* 标题与时间范围 */}
                    <div className="page-head">
                        <h1 className="page-title">个人日常工作台</h1>
                        <div className="range-switch">
                            {RANGE_LIST.map((item) => (
                                <button
                                    key={item.key}
                                    className={`range-btn ${range === item.key ? 'active' : ''}`}
                                    onClick={() => setRange(item.key)}
                                >
                                    {item.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="tagline-row">
                        <div className="tagline">
                            清楚规划 · 稳步推进 · 定期复盘 · 把每天过得有条理
                        </div>
                        <div className="tagline-note">统计范围：{bounds.label}</div>
                    </div>

                    {/* 四张统计卡 */}
                    <div className="stat-row">
                        <div className="stat-card">
                            <div className="stat-icon">📋</div>
                            <div className="stat-body">
                                <div className="stat-title">待办事项</div>
                                <div className="stat-value">{stats.openTotal}</div>
                                <div className="stat-delta">
                                    本周新增 {stats.newThisWeek} 条
                                </div>
                            </div>
                        </div>
                        <div className="stat-card">
                            <div className="stat-icon amber">📈</div>
                            <div className="stat-body">
                                <div className="stat-title">进行中</div>
                                <div className="stat-value">{stats.inProgress}</div>
                                <div className={`stat-delta ${stats.overdue > 0 ? 'down' : ''}`}>
                                    逾期 {stats.overdue} 条
                                </div>
                            </div>
                        </div>
                        <div className="stat-card">
                            <div className="stat-icon green">✅</div>
                            <div className="stat-body">
                                <div className="stat-title">已完成</div>
                                <div className="stat-value">{stats.doneInRange}</div>
                                <div className="stat-delta">累计完成 {stats.doneTotal} 条</div>
                            </div>
                        </div>
                        <div className="stat-card">
                            <div className="stat-icon">🏆</div>
                            <div className="stat-body">
                                <div className="stat-title">{bounds.label}完成率</div>
                                <div className="stat-value">{stats.rate}%</div>
                                <div
                                    className={`stat-delta ${
                                        stats.rateDiff > 0 ? 'up' : stats.rateDiff < 0 ? 'down' : ''
                                    }`}
                                >
                                    较上一周期 {stats.rateDiff > 0 ? '+' : ''}
                                    {stats.rateDiff}%
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* 双列卡片区 */}
                    <div className="dash-grid">
                        {/* 左列 */}
                        <div className="dash-col">
                            {/* 任务分类进度 */}
                            <div className="panel">
                                <div className="panel-head">
                                    <div className="panel-title">
                                        <span className="emoji">📊</span>
                                        任务分类进度
                                    </div>
                                    <span className="panel-sub">按分类统计完成率</span>
                                </div>
                                {categoryStats.length === 0 ? (
                                    <div className="empty-state">还没有任务，去「任务管理」加一条</div>
                                ) : (
                                    categoryStats.map((item) => (
                                        <div key={item.name} className="progress-row">
                                            <div className="progress-name" title={item.name}>
                                                {item.name}
                                            </div>
                                            <div className="progress-track">
                                                <div
                                                    className="progress-fill"
                                                    style={{ width: `${item.rate}%` }}
                                                />
                                            </div>
                                            <div className="progress-value">{item.rate}%</div>
                                        </div>
                                    ))
                                )}
                            </div>

                            {/* 今日待办 */}
                            <div className="panel">
                                <div className="panel-head">
                                    <div className="panel-title">
                                        <span className="emoji">📅</span>
                                        今日待办（{todayTasks.length}）
                                    </div>
                                    <button
                                        className="btn primary pill sm"
                                        onClick={() => onNavigate('tasks')}
                                    >
                                        + 新建
                                    </button>
                                </div>
                                {todayTasks.length === 0 ? (
                                    <div className="empty-state">
                                        今天没有到期的任务，轻松一下
                                    </div>
                                ) : (
                                    todayTasks.map((task) => {
                                        const overdueDays =
                                            task.dueDate === null
                                                ? 0
                                                : daysBetween(task.dueDate, today);
                                        return (
                                            <div key={task.id} className="todo-line">
                                                <button
                                                    className="todo-circle"
                                                    aria-label="完成任务"
                                                    onClick={() => toggleTask(task.id)}
                                                />
                                                <span className="line-title">{task.title}</span>
                                                <span className="line-time">
                                                    {overdueDays > 0
                                                        ? `逾期 ${overdueDays} 天`
                                                        : '今天'}
                                                </span>
                                                <span
                                                    className={`pill ${
                                                        task.priority === 'high'
                                                            ? ''
                                                            : task.priority === 'medium'
                                                              ? 'mid'
                                                              : 'low'
                                                    }`}
                                                >
                                                    {task.priority === 'high'
                                                        ? '高'
                                                        : task.priority === 'medium'
                                                          ? '中'
                                                          : '低'}
                                                </span>
                                            </div>
                                        );
                                    })
                                )}
                            </div>

                            {/* 本周目标 */}
                            <div className="panel">
                                <div className="panel-head">
                                    <div className="panel-title">
                                        <span className="emoji">⭐</span>
                                        本周目标
                                    </div>
                                    <button
                                        className="btn ghost sm"
                                        onClick={() => onNavigate('goals')}
                                    >
                                        管理
                                    </button>
                                </div>
                                {weekGoals.length === 0 ? (
                                    <div className="empty-state">
                                        本周还没有目标，去「工作计划」立一个
                                    </div>
                                ) : (
                                    <div className="donut-wrap">
                                        <div className="donut">
                                            <svg width="132" height="132" viewBox="0 0 132 132">
                                                <circle
                                                    cx="66"
                                                    cy="66"
                                                    r={DONUT_RADIUS}
                                                    fill="none"
                                                    stroke="#eef3f9"
                                                    strokeWidth="15"
                                                />
                                                <circle
                                                    cx="66"
                                                    cy="66"
                                                    r={DONUT_RADIUS}
                                                    fill="none"
                                                    stroke="#14375f"
                                                    strokeWidth="15"
                                                    strokeLinecap="round"
                                                    strokeDasharray={DONUT_CIRCUMFERENCE}
                                                    strokeDashoffset={
                                                        DONUT_CIRCUMFERENCE * (1 - goalRate / 100)
                                                    }
                                                />
                                            </svg>
                                            <div className="donut-center">
                                                <div className="donut-value">{goalRate}%</div>
                                                <div className="donut-label">本周完成</div>
                                            </div>
                                        </div>
                                        <div className="legend">
                                            {weekGoals.map((goal) => (
                                                <div key={goal.id} className="goal-line">
                                                    <button
                                                        className={`goal-check ${
                                                            goal.done ? 'done' : ''
                                                        }`}
                                                        aria-label="切换目标完成状态"
                                                        onClick={() => toggleGoal(goal.id)}
                                                    >
                                                        {goal.done ? '✓' : ''}
                                                    </button>
                                                    <span
                                                        className={`line-title ${
                                                            goal.done ? 'done' : ''
                                                        }`}
                                                    >
                                                        {goal.title}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* 右列 */}
                        <div className="dash-col">
                            {/* 时间分布 */}
                            <div className="panel">
                                <div className="panel-head">
                                    <div className="panel-title">
                                        <span className="emoji">⏰</span>
                                        时间分布
                                    </div>
                                    <span className="panel-sub">{bounds.label}</span>
                                </div>
                                {distribution.totalMinutes === 0 ? (
                                    <div className="empty-state">
                                        还没有专注记录，去「专注计时」开一轮
                                    </div>
                                ) : (
                                    <div className="donut-wrap">
                                        <div className="donut">
                                            <svg width="132" height="132" viewBox="0 0 132 132">
                                                <circle
                                                    cx="66"
                                                    cy="66"
                                                    r={DONUT_RADIUS}
                                                    fill="none"
                                                    stroke="#eef3f9"
                                                    strokeWidth="15"
                                                />
                                                {donutSegments.map((segment, index) => (
                                                    <circle
                                                        key={index}
                                                        cx="66"
                                                        cy="66"
                                                        r={DONUT_RADIUS}
                                                        fill="none"
                                                        stroke={segment.color}
                                                        strokeWidth="15"
                                                        strokeDasharray={segment.dashArray}
                                                        strokeDashoffset={segment.dashOffset}
                                                    />
                                                ))}
                                            </svg>
                                            <div className="donut-center">
                                                <div className="donut-value">{totalHours}h</div>
                                                <div className="donut-label">总时长</div>
                                            </div>
                                        </div>
                                        <div className="legend">
                                            {distribution.items.map((item, index) => (
                                                <div key={item.name} className="legend-item">
                                                    <span
                                                        className="legend-dot"
                                                        style={{
                                                            background:
                                                                DONUT_COLORS[index % DONUT_COLORS.length],
                                                        }}
                                                    />
                                                    <span className="legend-name" title={item.name}>
                                                        {item.name}
                                                    </span>
                                                    <span className="legend-value">
                                                        {Math.round(
                                                            (item.minutes /
                                                                distribution.totalMinutes) *
                                                                100,
                                                        )}
                                                        %
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* 今日日程 */}
                            <div className="panel">
                                <div className="panel-head">
                                    <div className="panel-title">
                                        <span className="emoji">🗓️</span>
                                        今日日程
                                    </div>
                                    <button
                                        className="btn ghost sm"
                                        onClick={() => onNavigate('schedules')}
                                    >
                                        管理
                                    </button>
                                </div>
                                {todaySchedules.length === 0 ? (
                                    <div className="empty-state">
                                        今天还没有安排，去「日程安排」加一条
                                    </div>
                                ) : (
                                    todaySchedules.map((item) => (
                                        <div key={item.id} className="schedule-line">
                                            <span className="schedule-dot" />
                                            <span className="schedule-time">{item.time}</span>
                                            <span
                                                className={`line-title ${item.done ? 'done' : ''}`}
                                            >
                                                {item.title}
                                            </span>
                                        </div>
                                    ))
                                )}
                            </div>

                            {/* 快捷工具 */}
                            <div className="panel">
                                <div className="panel-head">
                                    <div className="panel-title">
                                        <span className="emoji">✨</span>
                                        快捷工具
                                    </div>
                                    <button
                                        className="btn ghost sm"
                                        onClick={() => onNavigate('shortcuts')}
                                    >
                                        管理
                                    </button>
                                </div>
                                <div className="quick-grid">
                                    {quickItems.map((item) => (
                                        <button
                                            key={item.id}
                                            className="quick-item"
                                            title={item.target}
                                            onClick={() => onNavigate('shortcuts')}
                                        >
                                            <span className="quick-icon">
                                                {SHORTCUT_EMOJI[item.type]}
                                            </span>
                                            <span className="quick-name">{item.name}</span>
                                        </button>
                                    ))}
                                    <button
                                        className="quick-item quick-add"
                                        onClick={() => onNavigate('shortcuts')}
                                    >
                                        <span className="quick-icon">＋</span>
                                        <span className="quick-name">添加入口</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </>
            )}
        </>
    );
}
