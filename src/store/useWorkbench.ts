/**
 * 工作台主状态（zustand）
 * 职责：加载本地数据 → 提供各模块的增删改 action → 200ms 防抖落盘
 * 设计约定：界面先改内存状态再落盘；落盘失败不清空内存修改，并给出重试入口
 */
import { create } from 'zustand';
import {
    loadAll,
    OfflineError,
    pullRemoteUpdates,
    RemoteNewerError,
    saveDoc,
    UnauthorizedError,
} from '../api/store';
import {
    DEFAULT_AI_CONFIG,
    DEFAULT_CATEGORY,
    DEFAULT_SETTINGS,
    type AiConfig,
    type ActiveRound,
    type FocusData,
    type FocusSession,
    type Goal,
    type Note,
    type Priority,
    type ReminderSettings,
    type Schedule,
    type Settings,
    type Shortcut,
    type ShortcutType,
    type StoreKind,
    type Task,
} from '../types';
import { isValidDateStr, mondayOf, todayLocal } from '../utils/date';
import { newId } from '../utils/id';
import { useSession } from './useSession';
import { toast } from './useToast';

/* ------------------------------------------------------------------ */
/* 落盘调度                                                            */
/* ------------------------------------------------------------------ */

/** 等待落盘的 kind 集合 */
const pendingKinds = new Set<StoreKind>();
/** 防抖定时器 */
let flushTimer: number | null = null;

/** kind 的中文名，用于提示文案 */
const KIND_LABELS: Record<StoreKind, string> = {
    tasks: '任务',
    notes: '文档',
    focus: '专注记录',
    shortcuts: '快捷工具',
    settings: '设置',
    schedules: '日程',
    goals: '目标',
};

/** 标记某个 kind 需要落盘，200ms 内的多次改动合并成一次写入 */
function schedulePersist(kind: StoreKind): void {
    pendingKinds.add(kind);
    if (flushTimer !== null) {
        return;
    }
    flushTimer = window.setTimeout(() => {
        flushTimer = null;
        void flushPending();
    }, 200);
}

/**
 * 立即把所有待写数据推到服务器
 * 关窗前由界面调用，保证最后 200ms 内的修改不丢
 * @returns 是否全部写成功
 */
export async function flushPending(): Promise<boolean> {
    if (pendingKinds.size === 0) {
        return true;
    }
    const kinds = Array.from(pendingKinds);
    pendingKinds.clear();
    let allOk = true;
    for (const kind of kinds) {
        try {
            await saveDoc(kind, serializeData(kind));
        } catch (error) {
            if (error instanceof RemoteNewerError) {
                // 云端更新：直接刷新内存，避免界面继续显示旧数据
                applyRemoteDoc(error.kind, error.data);
                toast(`「${KIND_LABELS[kind]}」已在其他设备更新，已同步为最新`, 'info');
                continue;
            }
            if (error instanceof UnauthorizedError) {
                useSession.getState().handleUnauthorized();
                return false;
            }
            allOk = false;
            if (error instanceof OfflineError) {
                // 改动已经写进本地缓存，下次启动会自动补传，这里不反复重试
                useSession.getState().setOnline(false);
                toast('当前离线，改动已保存在本机，联网后会自动同步', 'info');
                continue;
            }
            toast(`保存失败：${String(error)}`, 'error', {
                actionLabel: '重试',
                onAction: () => {
                    void flushPending();
                },
            });
        }
    }
    return allOk;
}

/* ------------------------------------------------------------------ */
/* 数据归一化（防止被手改坏后结构不对导致界面崩溃）                        */
/* ------------------------------------------------------------------ */

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
    const num = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
    return Math.min(max, Math.max(min, num));
}

function asString(value: unknown, fallback = ''): string {
    return typeof value === 'string' ? value : fallback;
}

function normalizeTasks(value: unknown): Task[] {
    if (!Array.isArray(value)) {
        return [];
    }
    const result: Task[] = [];
    for (const item of value) {
        if (!item || typeof item !== 'object') {
            continue;
        }
        const raw = item as Record<string, unknown>;
        if (typeof raw.id !== 'string' || typeof raw.title !== 'string') {
            continue;
        }
        const priority: Priority =
            raw.priority === 'high' || raw.priority === 'low' ? raw.priority : 'medium';
        result.push({
            id: raw.id,
            title: raw.title.slice(0, 200),
            note: asString(raw.note),
            priority,
            category: asString(raw.category, DEFAULT_CATEGORY).slice(0, 20) || DEFAULT_CATEGORY,
            dueDate:
                typeof raw.dueDate === 'string' && isValidDateStr(raw.dueDate) ? raw.dueDate : null,
            done: raw.done === true,
            createdAt: asString(raw.createdAt, new Date().toISOString()),
            completedAt: typeof raw.completedAt === 'string' ? raw.completedAt : null,
        });
    }
    return result;
}

function normalizeNotes(value: unknown): Note[] {
    if (!Array.isArray(value)) {
        return [];
    }
    const result: Note[] = [];
    for (const item of value) {
        if (!item || typeof item !== 'object') {
            continue;
        }
        const raw = item as Record<string, unknown>;
        if (typeof raw.id !== 'string') {
            continue;
        }
        const now = new Date().toISOString();
        result.push({
            id: raw.id,
            title: asString(raw.title, '未命名笔记').slice(0, 100) || '未命名笔记',
            content: asString(raw.content).slice(0, 100000),
            tags: Array.isArray(raw.tags)
                ? raw.tags.filter((tag): tag is string => typeof tag === 'string').slice(0, 10)
                : [],
            pinned: raw.pinned === true,
            folder: asString(raw.folder).slice(0, 60),
            createdAt: asString(raw.createdAt, now),
            updatedAt: asString(raw.updatedAt, now),
        });
    }
    return result;
}

function normalizeFocusSessions(value: unknown): FocusSession[] {
    if (!Array.isArray(value)) {
        return [];
    }
    const result: FocusSession[] = [];
    for (const item of value) {
        if (!item || typeof item !== 'object') {
            continue;
        }
        const raw = item as Record<string, unknown>;
        if (typeof raw.id !== 'string') {
            continue;
        }
        result.push({
            id: raw.id,
            startedAt: asString(raw.startedAt),
            endedAt: asString(raw.endedAt),
            durationMin: clampNumber(raw.durationMin, 1, 1440, 1),
            label: asString(raw.label),
        });
    }
    return result;
}

function normalizeActiveRound(value: unknown): ActiveRound | null {
    if (!value || typeof value !== 'object') {
        return null;
    }
    const raw = value as Record<string, unknown>;
    if (raw.phase !== 'focus' && raw.phase !== 'break') {
        return null;
    }
    // running 必须有合法 endAt，paused 必须有 remainingMs，缺一个就当损坏丢弃
    const endAt = typeof raw.endAt === 'string' ? raw.endAt : null;
    const remainingMs = clampNumber(raw.remainingMs, 0, 24 * 60 * 60 * 1000, 0);
    if (endAt === null && remainingMs === 0) {
        return null;
    }
    if (endAt !== null && Number.isNaN(new Date(endAt).getTime())) {
        return null;
    }
    return {
        phase: raw.phase,
        startedAt: asString(raw.startedAt, new Date().toISOString()),
        endAt,
        remainingMs,
        durationMin: clampNumber(raw.durationMin, 1, 180, DEFAULT_SETTINGS.pomodoroFocusMin),
        label: asString(raw.label),
    };
}

function normalizeFocusData(value: unknown): FocusData {
    if (!value || typeof value !== 'object') {
        return { sessions: [], active: null };
    }
    const raw = value as Record<string, unknown>;
    return {
        sessions: normalizeFocusSessions(raw.sessions),
        active: normalizeActiveRound(raw.active),
    };
}

function normalizeShortcuts(value: unknown): Shortcut[] {
    if (!Array.isArray(value)) {
        return [];
    }
    const result: Shortcut[] = [];
    for (const item of value) {
        if (!item || typeof item !== 'object') {
            continue;
        }
        const raw = item as Record<string, unknown>;
        if (typeof raw.id !== 'string' || typeof raw.target !== 'string') {
            continue;
        }
        const type: ShortcutType =
            raw.type === 'folder' || raw.type === 'file' || raw.type === 'app' ? raw.type : 'url';
        result.push({
            id: raw.id,
            name: asString(raw.name, '未命名入口').slice(0, 50),
            type,
            target: raw.target,
            group: asString(raw.group).slice(0, 30),
        });
    }
    return result;
}

/** 校验 HH:mm 时间格式 */
function isValidTimeStr(value: string): boolean {
    if (!/^\d{2}:\d{2}$/.test(value)) {
        return false;
    }
    const [hour, minute] = value.split(':').map(Number);
    return hour >= 0 && hour < 24 && minute >= 0 && minute < 60;
}

function normalizeSchedules(value: unknown): Schedule[] {
    if (!Array.isArray(value)) {
        return [];
    }
    const result: Schedule[] = [];
    for (const item of value) {
        if (!item || typeof item !== 'object') {
            continue;
        }
        const raw = item as Record<string, unknown>;
        if (typeof raw.id !== 'string' || typeof raw.title !== 'string') {
            continue;
        }
        result.push({
            id: raw.id,
            title: raw.title.slice(0, 100),
            date: typeof raw.date === 'string' && isValidDateStr(raw.date) ? raw.date : todayLocal(),
            time: typeof raw.time === 'string' && isValidTimeStr(raw.time) ? raw.time : '09:00',
            done: raw.done === true,
            createdAt: asString(raw.createdAt, new Date().toISOString()),
        });
    }
    return result;
}

function normalizeGoals(value: unknown): Goal[] {
    if (!Array.isArray(value)) {
        return [];
    }
    const result: Goal[] = [];
    for (const item of value) {
        if (!item || typeof item !== 'object') {
            continue;
        }
        const raw = item as Record<string, unknown>;
        if (typeof raw.id !== 'string' || typeof raw.title !== 'string') {
            continue;
        }
        result.push({
            id: raw.id,
            title: raw.title.slice(0, 100),
            done: raw.done === true,
            weekStart:
                typeof raw.weekStart === 'string' && isValidDateStr(raw.weekStart)
                    ? raw.weekStart
                    : mondayOf(todayLocal()),
            createdAt: asString(raw.createdAt, new Date().toISOString()),
        });
    }
    return result;
}

/** 校验并规范化 AI 配置，缺字段时回落到默认值 */
function normalizeAiConfig(value: unknown): AiConfig {
    const raw = (value ?? {}) as Record<string, unknown>;
    return {
        provider: asString(raw.provider, DEFAULT_AI_CONFIG.provider),
        baseUrl: asString(raw.baseUrl, DEFAULT_AI_CONFIG.baseUrl),
        apiKey: asString(raw.apiKey),
        model: asString(raw.model, DEFAULT_AI_CONFIG.model),
        temperature: clampNumber(raw.temperature, 0, 2, DEFAULT_AI_CONFIG.temperature),
    };
}

/** 提醒配置归一化：开关缺省为开，提前分钟数限制在 0~120，时间格式校验 */
function normalizeReminder(value: unknown): ReminderSettings {
    const raw = (value ?? {}) as Record<string, unknown>;
    const timeRaw = asString(raw.dailyDigestTime, DEFAULT_SETTINGS.reminder.dailyDigestTime).trim();
    return {
        scheduleEnabled: raw.scheduleEnabled !== false,
        leadMinutes: clampNumber(raw.leadMinutes, 0, 120, DEFAULT_SETTINGS.reminder.leadMinutes),
        dailyDigest: raw.dailyDigest !== false,
        dailyDigestTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(timeRaw)
            ? timeRaw
            : DEFAULT_SETTINGS.reminder.dailyDigestTime,
    };
}

function normalizeSettings(value: unknown): Settings {
    const raw = (value ?? {}) as Record<string, unknown>;
    // 主题只认三个合法值，其余（含旧数据里没有该字段）回落浅色
    const themeRaw = String(raw.theme ?? '').trim();
    const theme: Settings['theme'] =
        themeRaw === 'light' || themeRaw === 'dark' || themeRaw === 'system'
            ? themeRaw
            : DEFAULT_SETTINGS.theme;
    return {
        pomodoroFocusMin: clampNumber(raw.pomodoroFocusMin, 1, 180, DEFAULT_SETTINGS.pomodoroFocusMin),
        pomodoroBreakMin: clampNumber(raw.pomodoroBreakMin, 1, 60, DEFAULT_SETTINGS.pomodoroBreakMin),
        theme,
        reminder: normalizeReminder(raw.reminder),
        ai: normalizeAiConfig(raw.ai),
    };
}

/* ------------------------------------------------------------------ */
/* 状态与 action                                                       */
/* ------------------------------------------------------------------ */

export interface TaskDraft {
    title: string;
    note?: string;
    priority?: Priority;
    category?: string;
    dueDate?: string | null;
}

export interface ScheduleDraft {
    title: string;
    date: string;
    time: string;
}

export interface GoalDraft {
    title: string;
}

export interface ShortcutDraft {
    name: string;
    type: ShortcutType;
    target: string;
    group?: string;
}

interface WorkbenchState {
    /** 首次加载是否完成 */
    ready: boolean;
    tasks: Task[];
    notes: Note[];
    focus: FocusData;
    shortcuts: Shortcut[];
    settings: Settings;
    schedules: Schedule[];
    goals: Goal[];

    bootstrap: () => Promise<void>;
    /** 轮询同步：推本地待写改动 + 拉云端较新的部分并刷新界面 */
    syncNow: () => Promise<void>;

    /* 待办 */
    addTask: (draft: TaskDraft) => boolean;
    updateTask: (id: string, patch: Partial<Omit<Task, 'id' | 'createdAt'>>) => void;
    toggleTask: (id: string) => void;
    removeTask: (id: string) => void;

    /* 笔记 */
    addNote: () => string;
    updateNote: (
        id: string,
        patch: Partial<Pick<Note, 'title' | 'content' | 'tags' | 'pinned' | 'folder'>>,
    ) => void;
    removeNote: (id: string) => void;

    /* 专注 */
    updateFocus: (updater: (prev: FocusData) => FocusData) => void;

    /* 快捷入口 */
    addShortcut: (draft: ShortcutDraft) => boolean;
    removeShortcut: (id: string) => void;

    /* 日程 */
    addSchedule: (draft: ScheduleDraft) => boolean;
    toggleSchedule: (id: string) => void;
    removeSchedule: (id: string) => void;

    /* 目标 */
    addGoal: (draft: GoalDraft) => boolean;
    toggleGoal: (id: string) => void;
    removeGoal: (id: string) => void;

    /* 设置 */
    updateSettings: (patch: Partial<Settings>) => void;
}

/** 防止 React 严格模式下 effect 双执行导致重复加载与重复提示 */
let bootstrapStarted = false;

/** 快捷入口去重用的 key：忽略大小写与末尾斜杠 */
function normalizeTargetKey(target: string): string {
    return target.trim().replace(/[\\/]+$/, '').toLowerCase();
}

export const useWorkbench = create<WorkbenchState>((set, get) => ({
    ready: false,
    tasks: [],
    notes: [],
    focus: { sessions: [], active: null },
    shortcuts: [],
    settings: { ...DEFAULT_SETTINGS },
    schedules: [],
    goals: [],

    /** 启动时从服务器拉取全部数据；连不上服务器则回退本地缓存 */
    bootstrap: async () => {
        if (bootstrapStarted) {
            return;
        }
        bootstrapStarted = true;
        try {
            const { docs, offline } = await loadAll();
            set({
                tasks: normalizeTasks(docs.tasks),
                notes: normalizeNotes(docs.notes),
                focus: normalizeFocusData(docs.focus),
                shortcuts: normalizeShortcuts(docs.shortcuts),
                settings: normalizeSettings(docs.settings),
                schedules: normalizeSchedules(docs.schedules),
                goals: normalizeGoals(docs.goals),
                ready: true,
            });
            useSession.getState().setOnline(!offline);
            if (offline) {
                toast('当前无法连接服务器，正在使用本机缓存数据', 'info');
            }
        } catch (error) {
            if (error instanceof UnauthorizedError) {
                // 令牌失效：回登录页
                useSession.getState().handleUnauthorized();
                return;
            }
            // 极端情况也要让界面能起来，不能白屏
            set({ ready: true });
            toast(`加载数据失败：${String(error)}`, 'error');
        }
    },

    /** 轮询同步：先推本地待写改动，再拉云端较新的部分并刷新界面（其他设备的改动靠它跟上） */
    syncNow: async () => {
        try {
            if (pendingKinds.size > 0) {
                await flushPending();
            }
            const { changed, offline } = await pullRemoteUpdates();
            useSession.getState().setOnline(!offline);
            if (offline || changed.length === 0) {
                return;
            }
            for (const item of changed) {
                applyRemoteDoc(item.kind, item.data);
            }
            toast('已同步其他设备的改动', 'info');
        } catch (error) {
            if (error instanceof UnauthorizedError) {
                useSession.getState().handleUnauthorized();
            }
        }
    },

    /* ---------------------------- 待办 ---------------------------- */

    addTask: (draft) => {
        const title = draft.title.trim().slice(0, 200);
        if (!title) {
            toast('待办标题不能为空', 'error');
            return false;
        }
        const dueDate = draft.dueDate ?? null;
        if (dueDate !== null && !isValidDateStr(dueDate)) {
            toast('截止日期格式不对，应为 YYYY-MM-DD', 'error');
            return false;
        }
        const task: Task = {
            id: newId(),
            title,
            note: (draft.note ?? '').trim().slice(0, 2000),
            priority: draft.priority ?? 'medium',
            category: (draft.category ?? '').trim().slice(0, 20) || DEFAULT_CATEGORY,
            dueDate,
            done: false,
            createdAt: new Date().toISOString(),
            completedAt: null,
        };
        set({ tasks: [task, ...get().tasks] });
        schedulePersist('tasks');
        return true;
    },

    updateTask: (id, patch) => {
        const next: Partial<Task> = { ...patch };
        if (typeof patch.title === 'string') {
            const title = patch.title.trim().slice(0, 200);
            if (!title) {
                toast('待办标题不能为空', 'error');
                return;
            }
            next.title = title;
        }
        if (typeof patch.note === 'string') {
            next.note = patch.note.trim().slice(0, 2000);
        }
        if (patch.dueDate !== undefined && patch.dueDate !== null && !isValidDateStr(patch.dueDate)) {
            toast('截止日期格式不对，应为 YYYY-MM-DD', 'error');
            return;
        }
        set({ tasks: get().tasks.map((task) => (task.id === id ? { ...task, ...next } : task)) });
        schedulePersist('tasks');
    },

    toggleTask: (id) => {
        set({
            tasks: get().tasks.map((task) => {
                if (task.id !== id) {
                    return task;
                }
                const nextDone = !task.done;
                return {
                    ...task,
                    done: nextDone,
                    completedAt: nextDone ? new Date().toISOString() : null,
                };
            }),
        });
        schedulePersist('tasks');
    },

    removeTask: (id) => {
        set({ tasks: get().tasks.filter((task) => task.id !== id) });
        schedulePersist('tasks');
    },

    /* ---------------------------- 笔记 ---------------------------- */

    addNote: () => {
        const now = new Date().toISOString();
        const note: Note = {
            id: newId(),
            title: '未命名笔记',
            content: '',
            tags: [],
            pinned: false,
            folder: '',
            createdAt: now,
            updatedAt: now,
        };
        set({ notes: [note, ...get().notes] });
        schedulePersist('notes');
        return note.id;
    },

    updateNote: (id, patch) => {
        const next: Partial<Note> = { ...patch, updatedAt: new Date().toISOString() };
        if (typeof patch.title === 'string') {
            const title = patch.title.slice(0, 100).trim();
            // 标题留空不报错，按规则落为「未命名笔记」
            next.title = title || '未命名笔记';
        }
        if (typeof patch.content === 'string') {
            next.content = patch.content.slice(0, 100000);
        }
        if (Array.isArray(patch.tags)) {
            next.tags = patch.tags.slice(0, 10);
        }
        if (typeof patch.folder === 'string') {
            next.folder = patch.folder.slice(0, 60).trim();
        }
        set({ notes: get().notes.map((note) => (note.id === id ? { ...note, ...next } : note)) });
        schedulePersist('notes');
    },

    removeNote: (id) => {
        set({ notes: get().notes.filter((note) => note.id !== id) });
        schedulePersist('notes');
    },

    /* ---------------------------- 专注 ---------------------------- */

    updateFocus: (updater) => {
        set({ focus: updater(get().focus) });
        schedulePersist('focus');
    },

    /* -------------------------- 快捷入口 -------------------------- */

    addShortcut: (draft) => {
        const name = draft.name.trim().slice(0, 50);
        const target = draft.target.trim();
        if (!name) {
            toast('入口名称不能为空', 'error');
            return false;
        }
        if (!target) {
            toast('目标地址不能为空', 'error');
            return false;
        }
        const duplicated = get().shortcuts.some(
            (item) =>
                item.type === draft.type &&
                normalizeTargetKey(item.target) === normalizeTargetKey(target),
        );
        if (duplicated) {
            toast('这个入口已经添加过了', 'error');
            return false;
        }
        const shortcut: Shortcut = {
            id: newId(),
            name,
            type: draft.type,
            target,
            group: (draft.group ?? '').trim().slice(0, 30),
        };
        set({ shortcuts: [...get().shortcuts, shortcut] });
        schedulePersist('shortcuts');
        return true;
    },

    removeShortcut: (id) => {
        set({ shortcuts: get().shortcuts.filter((item) => item.id !== id) });
        schedulePersist('shortcuts');
    },

    /* ---------------------------- 日程 ---------------------------- */

    addSchedule: (draft) => {
        const title = draft.title.trim().slice(0, 100);
        if (!title) {
            toast('日程标题不能为空', 'error');
            return false;
        }
        if (!isValidDateStr(draft.date)) {
            toast('日期格式不对，应为 YYYY-MM-DD', 'error');
            return false;
        }
        if (!isValidTimeStr(draft.time)) {
            toast('时间格式不对，应为 HH:mm', 'error');
            return false;
        }
        const schedule: Schedule = {
            id: newId(),
            title,
            date: draft.date,
            time: draft.time,
            done: false,
            createdAt: new Date().toISOString(),
        };
        set({ schedules: [...get().schedules, schedule] });
        schedulePersist('schedules');
        return true;
    },

    toggleSchedule: (id) => {
        set({
            schedules: get().schedules.map((item) =>
                item.id === id ? { ...item, done: !item.done } : item,
            ),
        });
        schedulePersist('schedules');
    },

    removeSchedule: (id) => {
        set({ schedules: get().schedules.filter((item) => item.id !== id) });
        schedulePersist('schedules');
    },

    /* ---------------------------- 目标 ---------------------------- */

    addGoal: (draft) => {
        const title = draft.title.trim().slice(0, 100);
        if (!title) {
            toast('目标内容不能为空', 'error');
            return false;
        }
        const goal: Goal = {
            id: newId(),
            title,
            done: false,
            weekStart: mondayOf(todayLocal()),
            createdAt: new Date().toISOString(),
        };
        set({ goals: [...get().goals, goal] });
        schedulePersist('goals');
        return true;
    },

    toggleGoal: (id) => {
        set({
            goals: get().goals.map((item) => (item.id === id ? { ...item, done: !item.done } : item)),
        });
        schedulePersist('goals');
    },

    removeGoal: (id) => {
        set({ goals: get().goals.filter((item) => item.id !== id) });
        schedulePersist('goals');
    },

    /* ---------------------------- 设置 ---------------------------- */

    updateSettings: (patch) => {
        const merged = normalizeSettings({ ...get().settings, ...patch });
        set({ settings: merged });
        schedulePersist('settings');
    },
}));

/** 按 kind 取当前 state 里的数据（直接传对象，交给数据层去推送） */
function serializeData(kind: StoreKind): unknown {
    const state = useWorkbench.getState();
    switch (kind) {
        case 'tasks':
            return state.tasks;
        case 'notes':
            return state.notes;
        case 'focus':
            return state.focus;
        case 'shortcuts':
            return state.shortcuts;
        case 'settings':
            return state.settings;
        case 'schedules':
            return state.schedules;
        case 'goals':
            return state.goals;
        default:
            return [];
    }
}

/** 用云端数据刷新对应模块的内存状态（冲突时以云端为准） */
function applyRemoteDoc(kind: StoreKind, data: unknown): void {
    switch (kind) {
        case 'tasks':
            useWorkbench.setState({ tasks: normalizeTasks(data) });
            break;
        case 'notes':
            useWorkbench.setState({ notes: normalizeNotes(data) });
            break;
        case 'focus':
            useWorkbench.setState({ focus: normalizeFocusData(data) });
            break;
        case 'shortcuts':
            useWorkbench.setState({ shortcuts: normalizeShortcuts(data) });
            break;
        case 'settings':
            useWorkbench.setState({ settings: normalizeSettings(data) });
            break;
        case 'schedules':
            useWorkbench.setState({ schedules: normalizeSchedules(data) });
            break;
        case 'goals':
            useWorkbench.setState({ goals: normalizeGoals(data) });
            break;
    }
}

/** 清空内存状态与初始化标记，切换账号或退出登录时调用 */
export function resetWorkbench(): void {
    bootstrapStarted = false;
    pendingKinds.clear();
    if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
        flushTimer = null;
    }
    useWorkbench.setState({
        ready: false,
        tasks: [],
        notes: [],
        focus: { sessions: [], active: null },
        shortcuts: [],
        settings: { ...DEFAULT_SETTINGS },
        schedules: [],
        goals: [],
    });
}
