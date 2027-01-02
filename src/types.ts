/**
 * 全局数据模型定义
 * 与设计文档 7.3 节一一对应，改动字段需同步修改 Rust 侧默认数据结构
 */

/** 待办优先级 */
export type Priority = 'high' | 'medium' | 'low';

/** 待办任务 */
export interface Task {
    id: string;
    title: string;
    /** 补充说明，可为空 */
    note: string;
    priority: Priority;
    /** 分类名称，用于仪表盘的分类进度，空字符串表示未分类 */
    category: string;
    /** 本地日期 YYYY-MM-DD，无截止日为 null */
    dueDate: string | null;
    done: boolean;
    /** UTC ISO 时间点 */
    createdAt: string;
    /** 完成时间点，未完成时为 null */
    completedAt: string | null;
}

/** 日程（今日日程 / 日程安排） */
export interface Schedule {
    id: string;
    title: string;
    /** 本地日期 YYYY-MM-DD */
    date: string;
    /** 本地时间 HH:mm */
    time: string;
    done: boolean;
    createdAt: string;
}

/** 目标（本周目标 / 工作计划） */
export interface Goal {
    id: string;
    title: string;
    done: boolean;
    /** 所属周的周一日期 YYYY-MM-DD，用于按周归档 */
    weekStart: string;
    createdAt: string;
}

/** 笔记（知识库文档） */
export interface Note {
    id: string;
    title: string;
    /** Markdown 原文 */
    content: string;
    tags: string[];
    pinned: boolean;
    /** 所属目录，空字符串表示未归类 */
    folder: string;
    createdAt: string;
    updatedAt: string;
}

/** 一条已完成的专注记录 */
export interface FocusSession {
    id: string;
    startedAt: string;
    endedAt: string;
    durationMin: number;
    label: string;
}

/** 专注 / 休息阶段 */
export type FocusPhase = 'focus' | 'break';

/**
 * 进行中的轮次，随 focus.json 落盘，应用重启后可恢复
 * running 时用 endAt 算剩余，paused 时用 remainingMs
 */
export interface ActiveRound {
    phase: FocusPhase;
    startedAt: string;
    /** 运行中有效：应结束时间点（UTC ISO） */
    endAt: string | null;
    /** 暂停时有效：剩余毫秒 */
    remainingMs: number;
    /** 本轮设定时长（分钟） */
    durationMin: number;
    label: string;
}

/** focus.json 的 data 结构 */
export interface FocusData {
    sessions: FocusSession[];
    active: ActiveRound | null;
}

/** 快捷入口类型 */
export type ShortcutType = 'url' | 'folder' | 'file' | 'app';

/** 快捷入口 */
export interface Shortcut {
    id: string;
    name: string;
    type: ShortcutType;
    /** url 为规范化链接；其余为 Windows 绝对路径 */
    target: string;
    /** 分组名，空字符串表示未分组 */
    group: string;
}

/** AI 服务商预设（均为 OpenAI 兼容接口） */
export interface AiProviderPreset {
    id: string;
    name: string;
    baseUrl: string;
    defaultModel: string;
}

/** 常见服务商预设，仅用于填充默认地址，不影响调用逻辑 */
export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
    {
        id: 'deepseek',
        name: 'DeepSeek',
        baseUrl: 'https://api.deepseek.com/v1',
        defaultModel: 'deepseek-flash',
    },
    {
        id: 'qwen',
        name: '通义千问',
        baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        defaultModel: 'qwen-plus',
    },
    {
        id: 'siliconflow',
        name: '硅基流动',
        baseUrl: 'https://api.siliconflow.cn/v1',
        defaultModel: 'Qwen/Qwen2.5-7B-Instruct',
    },
    {
        id: 'openai',
        name: 'OpenAI',
        baseUrl: 'https://api.openai.com/v1',
        defaultModel: 'gpt-4o-mini',
    },
    { id: 'custom', name: '自定义', baseUrl: '', defaultModel: '' },
];

/** AI 助手配置：密钥保存在用户数据里，由服务端代为请求，浏览器不直连 */
export interface AiConfig {
    /** 服务商预设 id */
    provider: string;
    /** OpenAI 兼容接口地址 */
    baseUrl: string;
    /** API Key */
    apiKey: string;
    /** 模型名 */
    model: string;
    /** 采样温度 0..2 */
    temperature: number;
}

export const DEFAULT_AI_CONFIG: AiConfig = {
    provider: 'deepseek',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: '',
    model: 'deepseek-flash',
    temperature: 0.3,
};

/** 设置 */
/** 主题：浅色 / 暗色 / 跟随系统 */
export type ThemeMode = 'light' | 'dark' | 'system';

export const THEME_OPTIONS: Array<{ value: ThemeMode; label: string }> = [
    { value: 'light', label: '浅色' },
    { value: 'dark', label: '暗色' },
    { value: 'system', label: '跟随系统' },
];

/** 提醒配置 */
export interface ReminderSettings {
    /** 日程到点提醒开关 */
    scheduleEnabled: boolean;
    /** 提前多少分钟提醒（0 = 只在开始时提醒） */
    leadMinutes: number;
    /** 每日汇总提醒开关 */
    dailyDigest: boolean;
    /** 每日汇总时间 HH:mm */
    dailyDigestTime: string;
}

export interface Settings {
    /** 专注时长 1..180，默认 25 */
    pomodoroFocusMin: number;
    /** 休息时长 1..60，默认 5 */
    pomodoroBreakMin: number;
    /** 界面主题，默认浅色 */
    theme: ThemeMode;
    /** 提醒配置 */
    reminder: ReminderSettings;
    /** 知识库 AI 问答配置 */
    ai: AiConfig;
}

/** 数据文件种类（同时是 Rust 侧白名单 key） */
export type StoreKind =
    | 'tasks'
    | 'notes'
    | 'focus'
    | 'shortcuts'
    | 'settings'
    | 'schedules'
    | 'goals';

/** 所有数据文件统一的顶层信封 */
export interface StoreEnvelope<T> {
    version: number;
    updatedAt: string;
    data: T;
}

/** 各 kind 对应的数据类型 */
export interface StoreDataMap {
    tasks: Task[];
    notes: Note[];
    focus: FocusData;
    shortcuts: Shortcut[];
    settings: Settings;
    schedules: Schedule[];
    goals: Goal[];
}

/** 默认设置 */
export const DEFAULT_SETTINGS: Settings = {
    pomodoroFocusMin: 25,
    pomodoroBreakMin: 5,
    theme: 'light',
    reminder: {
        scheduleEnabled: true,
        leadMinutes: 10,
        dailyDigest: true,
        dailyDigestTime: '09:30',
    },
    ai: { ...DEFAULT_AI_CONFIG },
};

/** 任务未填分类时的默认值 */
export const DEFAULT_CATEGORY = '未分类';

/** 数据文件当前版本 */
export const STORE_VERSION = 1;
