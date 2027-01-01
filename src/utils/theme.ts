/**
 * 主题工具
 * settings.theme 只是「用户选择」（浅色 / 暗色 / 跟随系统）
 * 实际生效的明暗写到 <html data-theme="dark|light">，CSS 用 :root[data-theme='dark'] 覆盖变量
 * 同时把生效结果缓存到 localStorage，首屏（登录页 / 加载中）先按缓存渲染，避免闪白
 */
import type { ThemeMode } from '../types';

const CACHE_KEY = 'wb.theme';

/** 系统当前是否偏好暗色 */
function systemPrefersDark(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        return false;
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/** 把用户选择解析成实际生效的明暗 */
export function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
    if (mode === 'dark') {
        return 'dark';
    }
    if (mode === 'light') {
        return 'light';
    }
    return systemPrefersDark() ? 'dark' : 'light';
}

/** 应用主题并返回实际生效值 */
export function applyTheme(mode: ThemeMode): 'light' | 'dark' {
    const resolved = resolveTheme(mode);
    document.documentElement.dataset.theme = resolved;
    try {
        localStorage.setItem(CACHE_KEY, resolved);
    } catch {
        // 隐私模式等场景写不进去也不影响使用
    }
    return resolved;
}

/** 首屏读取上次生效的明暗，没缓存时按浅色 */
export function readCachedTheme(): 'light' | 'dark' {
    try {
        return localStorage.getItem(CACHE_KEY) === 'dark' ? 'dark' : 'light';
    } catch {
        return 'light';
    }
}
