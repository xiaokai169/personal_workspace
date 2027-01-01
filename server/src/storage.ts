/**
 * 极简 JSON 文件存储
 * 面向个人 / 小规模场景：用同步读写 + 原子替换（先写 .tmp 再 rename）
 * 好处是零原生依赖、部署不需要编译，备份就是拷贝 data 目录
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** 读 JSON，文件不存在或内容损坏时返回兜底值，避免接口 500 */
export function readJson<T>(filePath: string, fallback: T): T {
    try {
        if (!existsSync(filePath)) {
            return fallback;
        }
        return JSON.parse(readFileSync(filePath, 'utf8')) as T;
    } catch {
        return fallback;
    }
}

/** 写 JSON：先写临时文件再原子替换，防止写一半断电把原文件写坏 */
export function writeJson(filePath: string, value: unknown): void {
    mkdirSync(dirname(filePath), { recursive: true });
    const tmpPath = `${filePath}.tmp`;
    writeFileSync(tmpPath, JSON.stringify(value), 'utf8');
    renameSync(tmpPath, filePath);
}

/** 确保目录存在 */
export function ensureDir(dirPath: string): void {
    mkdirSync(dirPath, { recursive: true });
}
