/**
 * 页面导航定义
 * 侧边栏与页面跳转共用，避免 App 与页面互相引用
 */

/** 页面标识（同时作为 URL hash） */
export type PageKey =
    | 'dashboard'
    | 'tasks'
    | 'schedules'
    | 'goals'
    | 'notes'
    | 'focus'
    | 'shortcuts'
    | 'settings';

export interface NavItem {
    key: PageKey;
    emoji: string;
    label: string;
}

/** 侧边栏导航项，顺序与参考图一致 */
export const NAV_ITEMS: NavItem[] = [
    { key: 'dashboard', emoji: '📝', label: '日常工作站' },
    { key: 'tasks', emoji: '📋', label: '任务管理' },
    { key: 'schedules', emoji: '📅', label: '日程安排' },
    { key: 'goals', emoji: '🎯', label: '工作计划' },
    { key: 'notes', emoji: '📁', label: '文档资料' },
    { key: 'focus', emoji: '⏱️', label: '专注计时' },
    { key: 'shortcuts', emoji: '⚡', label: '快捷工具' },
    { key: 'settings', emoji: '⚙️', label: '系统设置' },
];

/** 从 URL hash 读取当前页面 */
export function readPageFromHash(): PageKey {
    const raw = window.location.hash.replace(/^#/, '');
    const matched = NAV_ITEMS.find((item) => item.key === raw);
    return matched ? matched.key : 'dashboard';
}

/** 中文日期：2027年1月1日 星期五 */
export function formatTodayCn(date: Date): string {
    const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
    return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${weekdays[date.getDay()]}`;
}
