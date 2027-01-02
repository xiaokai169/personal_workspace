/**
 * 数据层
 * 策略：远程优先 + 本地缓存 + 离线降级
 *   1. 在线时从服务器拉取，写入 localStorage 缓存
 *   2. 保存时先落缓存再推服务器；推不上去就标记 dirty，等下次联网补传
 *   3. 版本冲突按「更新时间更新的那份为准」，并把结果回传给界面
 */
import { invoke } from '@tauri-apps/api/core';
import type { ShortcutType, StoreKind } from '../types';
import { ApiFailure, apiFetchDocs, apiPutDoc, getToken, isTauri, type RemoteDoc } from './remote';

const CACHE_PREFIX = 'wb.cache.';
const TOKEN_KEY_PREFIX = 'wb.token.';

/** 全部数据种类，与服务器白名单一致 */
export const ALL_KINDS: StoreKind[] = [
    'tasks',
    'notes',
    'focus',
    'shortcuts',
    'settings',
    'schedules',
    'goals',
];

/** 云端数据比本地新：上层需要用 data 覆盖内存状态 */
export class RemoteNewerError extends Error {
    kind: StoreKind;
    data: unknown;

    constructor(kind: StoreKind, data: unknown) {
        super('云端数据比本地更新');
        this.name = 'RemoteNewerError';
        this.kind = kind;
        this.data = data;
    }
}

/** 离线：改动已写入本地缓存，联网后会补传 */
export class OfflineError extends Error {
    constructor() {
        super('无法连接服务器');
        this.name = 'OfflineError';
    }
}

/** 登录失效：上层需要回到登录页 */
export class UnauthorizedError extends Error {
    constructor() {
        super('登录已失效，请重新登录');
        this.name = 'UnauthorizedError';
    }
}

interface CachedDoc {
    version: number;
    updatedAt: string;
    data: unknown;
}

interface CacheState {
    docs: Record<string, CachedDoc>;
    /** 有未上传改动的 kind */
    dirty: string[];
}

let cacheUserId = '';

/** 当前缓存归属的用户（不同账号各存一份缓存，避免串数据） */
export function setCacheUser(userId: string): void {
    cacheUserId = userId;
}

export function currentCacheUser(): string {
    return cacheUserId;
}

function cacheKey(userId = cacheUserId): string {
    return `${CACHE_PREFIX}${userId}`;
}

function readCache(userId = cacheUserId): CacheState {
    if (!userId) {
        return { docs: {}, dirty: [] };
    }
    try {
        const raw = localStorage.getItem(cacheKey(userId));
        if (!raw) {
            return { docs: {}, dirty: [] };
        }
        const parsed = JSON.parse(raw) as Partial<CacheState>;
        return {
            docs: parsed.docs ?? {},
            dirty: Array.isArray(parsed.dirty) ? parsed.dirty : [],
        };
    } catch {
        return { docs: {}, dirty: [] };
    }
}

function writeCache(state: CacheState, userId = cacheUserId): void {
    if (!userId) {
        return;
    }
    try {
        localStorage.setItem(cacheKey(userId), JSON.stringify(state));
    } catch {
        // 超出 localStorage 容量时忽略，服务器仍是主数据源
    }
}

/** 清掉某个用户的本地缓存与令牌（登出时调用） */
export function clearUserLocalData(userId: string): void {
    localStorage.removeItem(cacheKey(userId));
    localStorage.removeItem(`${TOKEN_KEY_PREFIX}${userId}`);
}

/**
 * 拉取全部数据
 * @returns docs 为「kind → data」；offline 表示用的是本地缓存
 */
export async function loadAll(): Promise<{ docs: Record<string, unknown>; offline: boolean }> {
    const cache = readCache();

    let remoteDocs: RemoteDoc[];
    try {
        remoteDocs = await apiFetchDocs();
    } catch (error) {
        if (error instanceof ApiFailure && error.status === 401) {
            throw new UnauthorizedError();
        }
        // 服务器不可达：退回本地缓存
        const docs: Record<string, unknown> = {};
        for (const [kind, doc] of Object.entries(cache.docs)) {
            docs[kind] = doc.data;
        }
        return { docs, offline: true };
    }

    const merged: Record<string, unknown> = {};
    for (const doc of remoteDocs) {
        const kind = doc.kind as StoreKind;
        const local = cache.docs[doc.kind];
        const isDirty = cache.dirty.includes(doc.kind);

        if (isDirty && local && local.updatedAt > doc.updatedAt) {
            // 本地有更新的、还没上传成功的改动 → 先推上去
            try {
                const pushed = await apiPutDoc(doc.kind, {
                    baseVersion: doc.version,
                    updatedAt: local.updatedAt,
                    data: local.data,
                    force: true,
                });
                cache.docs[doc.kind] = {
                    version: pushed.version,
                    updatedAt: local.updatedAt,
                    data: local.data,
                };
            } catch {
                // 推不上去也没关系，保留 dirty 下次再试
                cache.docs[doc.kind] = local;
            }
            merged[kind] = local.data;
        } else {
            cache.docs[doc.kind] = {
                version: doc.version,
                updatedAt: doc.updatedAt,
                data: doc.data,
            };
            merged[kind] = doc.data;
        }
        cache.dirty = cache.dirty.filter((item) => item !== doc.kind);
    }

    writeCache(cache);
    return { docs: merged, offline: false };
}

/** 轮询同步时拉到的、比本地缓存更新的数据 */
export interface PulledUpdate {
    kind: StoreKind;
    data: unknown;
}

/**
 * 轮询用：拉一次云端，把版本比本地缓存新的部分回传
 * - 本地有未上传改动的 kind 跳过（交给 saveDoc 走冲突流程，不在这里直接覆盖）
 * - 断网返回 offline: true，不抛错
 * - 登录失效抛 UnauthorizedError
 */
export async function pullRemoteUpdates(): Promise<{ changed: PulledUpdate[]; offline: boolean }> {
    const cache = readCache();

    let remoteDocs: RemoteDoc[];
    try {
        remoteDocs = await apiFetchDocs();
    } catch (error) {
        if (error instanceof ApiFailure && error.status === 401) {
            throw new UnauthorizedError();
        }
        return { changed: [], offline: true };
    }

    const changed: PulledUpdate[] = [];
    for (const doc of remoteDocs) {
        const kind = doc.kind as StoreKind;
        if (cache.dirty.includes(kind)) {
            continue;
        }
        const local = cache.docs[doc.kind];
        if (!local || doc.version > local.version) {
            cache.docs[doc.kind] = {
                version: doc.version,
                updatedAt: doc.updatedAt,
                data: doc.data,
            };
            changed.push({ kind, data: doc.data });
        }
    }
    if (changed.length > 0) {
        writeCache(cache);
    }
    return { changed, offline: false };
}

/**
 * 保存某一类数据
 * - 成功：返回新版本号
 * - 冲突且云端更新：抛 RemoteNewerError（上层用 data 覆盖界面）
 * - 断网：抛 OfflineError（改动已落本地缓存）
 * - 登录失效：抛 UnauthorizedError
 */
export async function saveDoc(kind: StoreKind, data: unknown): Promise<void> {
    const cache = readCache();
    const now = new Date().toISOString();
    const cached = cache.docs[kind] ?? { version: 0, updatedAt: now, data };
    const next: CachedDoc = { version: cached.version, updatedAt: now, data };

    // 先写本地缓存并标记 dirty，保证断网也不丢
    cache.docs[kind] = next;
    if (!cache.dirty.includes(kind)) {
        cache.dirty.push(kind);
    }
    writeCache(cache);

    try {
        const result = await apiPutDoc(kind, {
            baseVersion: next.version,
            updatedAt: now,
            data,
        });
        next.version = result.version;
        cache.dirty = cache.dirty.filter((item) => item !== kind);
        writeCache(cache);
    } catch (error) {
        if (error instanceof ApiFailure) {
            if (error.status === 401) {
                throw new UnauthorizedError();
            }
            if (error.status === 409 && error.remote) {
                const remote = error.remote;
                if (now > remote.updatedAt) {
                    // 本地这次改动更新 → 强行覆盖云端
                    try {
                        const forced = await apiPutDoc(kind, {
                            baseVersion: 0,
                            updatedAt: now,
                            data,
                            force: true,
                        });
                        next.version = forced.version;
                        cache.dirty = cache.dirty.filter((item) => item !== kind);
                        writeCache(cache);
                        return;
                    } catch {
                        throw new OfflineError();
                    }
                }
                // 云端更新 → 采用云端，通知上层刷新
                cache.docs[kind] = {
                    version: remote.version,
                    updatedAt: remote.updatedAt,
                    data: remote.data,
                };
                cache.dirty = cache.dirty.filter((item) => item !== kind);
                writeCache(cache);
                throw new RemoteNewerError(kind, remote.data);
            }
            throw new OfflineError();
        }
        throw new OfflineError();
    }
}

/* --------------------------- 系统能力 --------------------------- */

/**
 * 打开网址 / 文件夹 / 文件 / 程序
 * 桌面端走 Rust 命令（带路径校验），网页版只能打开网址
 */
export async function openTarget(kind: ShortcutType, target: string): Promise<void> {
    if (isTauri()) {
        return invoke<void>('open_target', { kind, target });
    }
    if (kind !== 'url') {
        throw new Error('网页版无法打开本机路径，请使用桌面客户端');
    }
    window.open(target, '_blank', 'noopener,noreferrer');
}

/** 判断绝对路径是否存在；网页版拿不到本机文件系统，直接放行 */
export async function pathExists(path: string): Promise<boolean> {
    if (!isTauri()) {
        return true;
    }
    return invoke<boolean>('path_exists', { path });
}

/** 当前是否带登录令牌（用于初始化判断） */
export function hasToken(): boolean {
    return getToken().length > 0;
}
