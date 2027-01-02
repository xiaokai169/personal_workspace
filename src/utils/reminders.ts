/**
 * 提醒逻辑
 * 1. buildTodayItems：打开应用时「今日提醒」列表（逾期任务 → 今日任务 → 今日日程 → 本周目标）
 * 2. collectDueNotices：运行中的通知（日程提前 X 分钟 / 到点 / 每日汇总）
 * 3. runReminderTick：每 30 秒由 App 调一次，把到点的通知发出去并记录已发
 * 纯计算函数与副作用分开，方便测边界
 */
import type { PageKey } from '../navigation';
import { useWorkbench } from '../store/useWorkbench';
import type { Goal, ReminderSettings, Schedule, Task } from '../types';
import { mondayOf, todayLocal } from './date';
import { sendSystemNotification } from './notify';

/* ---------------------------- 今日提醒列表 ---------------------------- */

export type TodaySection = 'overdue' | 'task' | 'schedule' | 'goal';

export interface TodayItem {
    key: string;
    section: TodaySection;
    title: string;
    /** 右侧小字：逾期天数 / 优先级 / 时间等 */
    meta: string;
    /** 点击后跳转的页面 */
    target: PageKey;
    urgent: boolean;
}

const PRIORITY_WEIGHT: Record<Task['priority'], number> = { high: 0, medium: 1, low: 2 };
const PRIORITY_LABEL: Record<Task['priority'], string> = { high: '高', medium: '中', low: '低' };

/** 两个 YYYY-MM-DD 之间相差的天数（b - a），非法输入返回 0 */
function daysBetween(a: string, b: string): number {
    const left = new Date(`${a}T00:00:00`).getTime();
    const right = new Date(`${b}T00:00:00`).getTime();
    if (Number.isNaN(left) || Number.isNaN(right)) {
        return 0;
    }
    return Math.round((right - left) / 86400000);
}

/**
 * 汇总「今天要做的事」，顺序即紧急程度：
 * 逾期任务（最早越期在前）→ 今天到期任务（高→中→低）→ 今天日程（按时间）→ 本周未完成目标
 */
export function buildTodayItems(
    tasks: Task[],
    schedules: Schedule[],
    goals: Goal[],
    today: string,
): TodayItem[] {
    const items: TodayItem[] = [];

    tasks
        .filter((task) => !task.done && task.dueDate !== null && task.dueDate < today)
        .sort((a, b) => {
            const dueA = a.dueDate as string;
            const dueB = b.dueDate as string;
            if (dueA !== dueB) {
                return dueA < dueB ? -1 : 1;
            }
            return PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
        })
        .forEach((task) => {
            const days = Math.max(1, daysBetween(task.dueDate as string, today));
            items.push({
                key: `overdue:${task.id}`,
                section: 'overdue',
                title: task.title,
                meta: `逾期 ${days} 天 · ${PRIORITY_LABEL[task.priority]}`,
                target: 'tasks',
                urgent: true,
            });
        });

    tasks
        .filter((task) => !task.done && task.dueDate === today)
        .sort(
            (a, b) =>
                PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority] ||
                (a.createdAt < b.createdAt ? 1 : -1),
        )
        .forEach((task) => {
            items.push({
                key: `task:${task.id}`,
                section: 'task',
                title: task.title,
                meta: `${PRIORITY_LABEL[task.priority]}优先级${task.category ? ` · ${task.category}` : ''}`,
                target: 'tasks',
                urgent: task.priority === 'high',
            });
        });

    schedules
        .filter((schedule) => schedule.date === today && !schedule.done)
        .sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0))
        .forEach((schedule) => {
            items.push({
                key: `sched:${schedule.id}`,
                section: 'schedule',
                title: schedule.title,
                meta: schedule.time,
                target: 'schedules',
                urgent: false,
            });
        });

    const weekStart = mondayOf(today);
    goals
        .filter((goal) => goal.weekStart === weekStart && !goal.done)
        .forEach((goal) => {
            items.push({
                key: `goal:${goal.id}`,
                section: 'goal',
                title: goal.title,
                meta: '本周目标',
                target: 'goals',
                urgent: false,
            });
        });

    return items;
}

/* ---------------------------- 运行中的到点通知 ---------------------------- */

export interface ReminderNotice {
    key: string;
    title: string;
    body: string;
}

export interface DueNoticeInput {
    tasks: Task[];
    schedules: Schedule[];
    goals: Goal[];
    settings: ReminderSettings;
    now: Date;
    today: string;
    /** 已经发过的提醒 key，防重复 */
    sent: Set<string>;
}

/** 到点提醒只在开始后 10 分钟内补发，避免打开应用时把几小时前的旧日程全弹一遍 */
const START_NOTICE_WINDOW_MS = 10 * 60 * 1000;

/** 计算此刻应该发出的通知（纯函数，不发送） */
export function collectDueNotices(input: DueNoticeInput): ReminderNotice[] {
    const { tasks, schedules, goals, settings, now, today, sent } = input;
    const notices: ReminderNotice[] = [];
    const nowTs = now.getTime();

    // 1. 日程：提前 X 分钟 + 到点各一次
    if (settings.scheduleEnabled) {
        for (const schedule of schedules) {
            if (schedule.done || schedule.date !== today) {
                continue;
            }
            const startTs = new Date(`${schedule.date}T${schedule.time}:00`).getTime();
            if (Number.isNaN(startTs)) {
                continue;
            }
            const lead = settings.leadMinutes;
            if (lead > 0) {
                const leadKey = `sched:${schedule.id}:${schedule.date}T${schedule.time}:lead`;
                if (!sent.has(leadKey) && nowTs >= startTs - lead * 60000 && nowTs < startTs) {
                    const remain = Math.max(1, Math.round((startTs - nowTs) / 60000));
                    notices.push({
                        key: leadKey,
                        title: `日程提醒：${schedule.title}`,
                        body: `${schedule.time} 开始，还有 ${remain} 分钟`,
                    });
                }
            }
            const startKey = `sched:${schedule.id}:${schedule.date}T${schedule.time}:start`;
            if (!sent.has(startKey) && nowTs >= startTs && nowTs < startTs + START_NOTICE_WINDOW_MS) {
                notices.push({
                    key: startKey,
                    title: `日程开始：${schedule.title}`,
                    body: `现在是 ${schedule.time}，别错过`,
                });
            }
        }
    }

    // 2. 每日汇总：到点后（当天首次）发一次，今天没任何事项就不发
    if (settings.dailyDigest) {
        const digestKey = `digest:${today}`;
        const [hour, minute] = settings.dailyDigestTime.split(':').map(Number);
        const digestTs = new Date(`${today}T00:00:00`).getTime() + (hour * 60 + minute) * 60000;
        if (!sent.has(digestKey) && nowTs >= digestTs) {
            const items = buildTodayItems(tasks, schedules, goals, today);
            if (items.length > 0) {
                const overdue = items.filter((item) => item.section === 'overdue').length;
                const taskCount = items.filter((item) => item.section === 'task').length;
                const scheduleCount = items.filter((item) => item.section === 'schedule').length;
                const goalCount = items.filter((item) => item.section === 'goal').length;
                const parts: string[] = [];
                if (overdue > 0) {
                    parts.push(`逾期 ${overdue} 条`);
                }
                if (taskCount > 0) {
                    parts.push(`待办 ${taskCount} 条`);
                }
                if (scheduleCount > 0) {
                    parts.push(`日程 ${scheduleCount} 条`);
                }
                if (goalCount > 0) {
                    parts.push(`目标 ${goalCount} 条`);
                }
                notices.push({
                    key: digestKey,
                    title: '今日提醒',
                    body: `今天要做的事：${parts.join(' · ')}`,
                });
            }
        }
    }

    return notices;
}

/* ---------------------------- 已提醒记录 ---------------------------- */

const SENT_PREFIX = 'wb.reminded.';
/** 每个用户最多保留的已提醒记录条数，避免越积越多 */
const MAX_SENT = 200;

function sentStorageKey(userId: string): string {
    return `${SENT_PREFIX}${userId}`;
}

export function loadSentKeys(userId: string): Set<string> {
    try {
        const raw = localStorage.getItem(sentStorageKey(userId));
        if (!raw) {
            return new Set();
        }
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) {
            return new Set();
        }
        return new Set(parsed.filter((item): item is string => typeof item === 'string'));
    } catch {
        return new Set();
    }
}

function saveSentKeys(userId: string, sent: Set<string>): void {
    try {
        const list = Array.from(sent).slice(-MAX_SENT);
        localStorage.setItem(sentStorageKey(userId), JSON.stringify(list));
    } catch {
        // 写不进去也不影响本次运行（只是下次启动可能重复提醒）
    }
}

/** 每 30 秒调一次：把到点通知发出去；无论是否成功拿到权限都记为已提醒，避免授权后补弹一堆旧提醒 */
export async function runReminderTick(userId: string): Promise<void> {
    const state = useWorkbench.getState();
    if (!state.ready) {
        return;
    }
    const sent = loadSentKeys(userId);
    const notices = collectDueNotices({
        tasks: state.tasks,
        schedules: state.schedules,
        goals: state.goals,
        settings: state.settings.reminder,
        now: new Date(),
        today: todayLocal(),
        sent,
    });
    if (notices.length === 0) {
        return;
    }
    for (const notice of notices) {
        await sendSystemNotification(notice.title, notice.body);
        sent.add(notice.key);
    }
    saveSentKeys(userId, sent);
}
