/**
 * 日期工具
 * 约定：时间点存 UTC ISO，日期存本地 YYYY-MM-DD，所有「今日 / 本周」归类都先转本地时区
 */

const pad = (n: number): string => (n < 10 ? `0${n}` : String(n));

/** 把 Date 转成本地时区的 YYYY-MM-DD */
export function localDateOf(date: Date): string {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 今天（本地） */
export function todayLocal(): string {
    return localDateOf(new Date());
}

/** UTC ISO 时间点 → 本地日期，非法输入返回空字符串 */
export function isoToLocalDate(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
        return '';
    }
    return localDateOf(date);
}

/** 本地日期加减天数，非法输入原样返回 */
export function addDays(dateStr: string, offset: number): string {
    const parts = dateStr.split('-').map(Number);
    if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
        return dateStr;
    }
    const [year, month, day] = parts;
    const date = new Date(year, month - 1, day);
    date.setDate(date.getDate() + offset);
    return localDateOf(date);
}

/** 取该日期所在周的周一（周一为一周起点） */
export function mondayOf(dateStr: string): string {
    const parts = dateStr.split('-').map(Number);
    if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
        return dateStr;
    }
    const [year, month, day] = parts;
    const date = new Date(year, month - 1, day);
    const weekDay = date.getDay(); // 0 = 周日
    const diff = weekDay === 0 ? -6 : 1 - weekDay;
    date.setDate(date.getDate() + diff);
    return localDateOf(date);
}

/** 最近 n 天（含今天），按时间升序 */
export function recentDays(n: number): string[] {
    const today = todayLocal();
    const result: string[] = [];
    for (let i = n - 1; i >= 0; i--) {
        result.push(addDays(today, -i));
    }
    return result;
}

/** 时间点 → 本地 MM-DD HH:mm，非法输入返回占位符 */
export function formatDateTime(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
        return '--';
    }
    return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 时间点 → 本地 HH:mm，非法输入返回占位符 */
export function formatTime(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
        return '--';
    }
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 毫秒 → mm:ss（不小于 0） */
export function formatMs(ms: number): string {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${pad(minutes)}:${pad(seconds)}`;
}

/** 判断字符串是否是合法的 YYYY-MM-DD */
export function isValidDateStr(value: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return false;
    }
    const parts = value.split('-').map(Number);
    const [year, month, day] = parts;
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}
