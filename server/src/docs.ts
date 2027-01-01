/**
 * 数据集合读写
 * 每类数据（kind）存成用户目录下的一份 JSON：data/users/<userId>/<kind>.json
 * 内容形如 { version, updatedAt, data }，version 用于乐观锁，防止后写覆盖别处的改动
 */
import { resolve } from 'node:path';
import { config } from './config.js';
import { readJson, writeJson } from './storage.js';

/** 允许的数据类型白名单，与桌面端的 7 个 JSON 对应 */
export const STORE_KINDS = [
    'tasks',
    'notes',
    'focus',
    'shortcuts',
    'settings',
    'schedules',
    'goals',
] as const;

export type StoreKind = (typeof STORE_KINDS)[number];

export interface DocRecord {
    version: number;
    updatedAt: string;
    data: unknown;
}

export function isStoreKind(value: string): value is StoreKind {
    return (STORE_KINDS as readonly string[]).includes(value);
}

function docFile(userId: string, kind: StoreKind): string {
    return resolve(config.dataDir, 'users', userId, `${kind}.json`);
}

/** 新建用户的默认数据，与前端 types.ts 的默认值保持一致 */
function defaultData(kind: StoreKind): unknown {
    if (kind === 'settings') {
        return { pomodoroFocusMin: 25, pomodoroBreakMin: 5 };
    }
    if (kind === 'focus') {
        return { sessions: [], active: null };
    }
    return [];
}

/** 读某一类数据；文件不存在时返回默认结构（version 0） */
export function getDoc(userId: string, kind: StoreKind): DocRecord {
    const record = readJson<DocRecord | null>(docFile(userId, kind), null);
    if (record && typeof record.version === 'number') {
        return record;
    }
    return { version: 0, updatedAt: new Date().toISOString(), data: defaultData(kind) };
}

/** 一次取回该用户的全部 7 类数据，供客户端首次登录后初始化 */
export function listDocs(userId: string): Array<{ kind: StoreKind } & DocRecord> {
    return STORE_KINDS.map((kind) => ({ kind, ...getDoc(userId, kind) }));
}

export interface PutPayload {
    baseVersion: number;
    updatedAt: string;
    data: unknown;
    /** 强制覆盖（客户端判定本地更新时使用） */
    force?: boolean;
}

export type PutResult =
    | { ok: true; version: number; updatedAt: string }
    | { ok: false; conflict: true; remote: DocRecord };

/**
 * 保存某一类数据
 * baseVersion 与服务器当前版本不一致且未 force 时返回冲突，让客户端决定用哪边
 */
export function putDoc(userId: string, kind: StoreKind, payload: PutPayload): PutResult {
    const current = getDoc(userId, kind);

    if (!payload.force && payload.baseVersion !== current.version) {
        return { ok: false, conflict: true, remote: current };
    }

    const next: DocRecord = {
        version: current.version + 1,
        updatedAt: payload.updatedAt || new Date().toISOString(),
        data: payload.data,
    };
    writeJson(docFile(userId, kind), next);

    return { ok: true, version: next.version, updatedAt: next.updatedAt };
}
