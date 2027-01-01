/**
 * 生成唯一 id
 * 优先用 crypto.randomUUID，环境不支持时退化为时间戳 + 随机数
 */
export function newId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return `id-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}
