/**
 * 用户邀请码
 * - 已登录用户可以生成一个自己的邀请码，7 天内有效、用过一次即失效
 * - 重新生成会让该用户之前未使用的旧码全部作废（一人同时只有一个有效码）
 * - 全局固定邀请码 REGISTER_CODE 仍然有效，两者互不影响
 * - 数据存在 data/invites.json，与 users.json 同目录，备份 data 时一起带走
 */
import { randomInt } from 'node:crypto';
import { resolve } from 'node:path';
import { config } from './config.js';
import { readJson, writeJson } from './storage.js';

/** 邀请码有效期（天） */
export const INVITE_TTL_DAYS = 7;
const INVITE_TTL_MS = INVITE_TTL_DAYS * 24 * 60 * 60 * 1000;
/** 已过期超过 30 天且没用过的邀请码记录，生成时顺手清理，避免文件无限变大 */
const STALE_CLEANUP_MS = 30 * 24 * 60 * 60 * 1000;
/** 去掉容易看混的 0 / O / 1 / I / L */
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 8;

export interface InviteRecord {
    code: string;
    ownerId: string;
    ownerName: string;
    createdAt: string;
    /** 过期时间点（UTC ISO） */
    expiresAt: string;
    /** 被谁用了（用户名），未使用为 null */
    usedBy: string | null;
    usedAt: string | null;
}

/** 返回给前端的邀请码状态（把过期 / 已用折算成布尔值，前端不用自己算时间） */
export interface InviteStatus {
    code: string | null;
    createdAt: string | null;
    expiresAt: string | null;
    usedBy: string | null;
    usedAt: string | null;
    /** 是否已过期（已使用的不算过期） */
    expired: boolean;
    /** 是否已被使用 */
    used: boolean;
    /** 剩余有效期（毫秒）：未使用且未过期时大于 0，否则为 0 */
    remainingMs: number;
}

export type InviteCheck =
    | { ok: true; record: InviteRecord | null }
    | { ok: false; error: string; status: number };

function invitesFile(): string {
    return resolve(config.dataDir, 'invites.json');
}

function loadInvites(): InviteRecord[] {
    return readJson<InviteRecord[]>(invitesFile(), []);
}

function saveInvites(list: InviteRecord[]): void {
    writeJson(invitesFile(), list);
}

/** 生成不与现有码、全局码重复的随机码 */
function generateCode(existing: Set<string>): string {
    const globalCode = (config.registerCode ?? '').trim().toUpperCase();
    for (let attempt = 0; attempt < 20; attempt += 1) {
        let code = '';
        for (let index = 0; index < CODE_LENGTH; index += 1) {
            code += CODE_CHARS[randomInt(0, CODE_CHARS.length)];
        }
        if (!existing.has(code) && code !== globalCode) {
            return code;
        }
    }
    throw new Error('生成邀请码失败，请重试');
}

/** 把一条记录折算成前端要的状态；没有记录时返回空状态 */
function toStatus(record: InviteRecord | undefined): InviteStatus {
    if (!record) {
        return {
            code: null,
            createdAt: null,
            expiresAt: null,
            usedBy: null,
            usedAt: null,
            expired: false,
            used: false,
            remainingMs: 0,
        };
    }
    const now = Date.now();
    const used = record.usedBy !== null;
    const remainingMs = used ? 0 : Math.max(0, Date.parse(record.expiresAt) - now);
    return {
        code: record.code,
        createdAt: record.createdAt,
        expiresAt: record.expiresAt,
        usedBy: record.usedBy,
        usedAt: record.usedAt,
        used,
        expired: !used && remainingMs <= 0,
        remainingMs,
    };
}

/** 取该用户最近生成的一条邀请码记录 */
function latestOf(list: InviteRecord[], ownerId: string): InviteRecord | undefined {
    return list
        .filter((item) => item.ownerId === ownerId)
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
}

/** 查看自己当前的邀请码状态（没生成过也能调，code 为 null） */
export function getInvite(ownerId: string): InviteStatus {
    return toStatus(latestOf(loadInvites(), ownerId));
}

/** 生成（或重新生成）邀请码：旧的有效码随之作废 */
export function createInvite(owner: { id: string; username: string }): InviteStatus {
    const list = loadInvites();
    const now = Date.now();

    // 1. 该用户之前未使用的旧码作废（已使用过的保留，作为历史记录）
    // 2. 顺手清理过期很久且没人用的记录
    const kept = list.filter((item) => {
        if (item.ownerId === owner.id && !item.usedBy) {
            return false;
        }
        if (!item.usedBy && Date.parse(item.expiresAt) < now - STALE_CLEANUP_MS) {
            return false;
        }
        return true;
    });

    const code = generateCode(new Set(kept.map((item) => item.code)));
    const record: InviteRecord = {
        code,
        ownerId: owner.id,
        ownerName: owner.username,
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + INVITE_TTL_MS).toISOString(),
        usedBy: null,
        usedAt: null,
    };
    kept.push(record);
    saveInvites(kept);
    return toStatus(record);
}

/**
 * 注册时校验邀请码
 * - 命中全局固定邀请码（REGISTER_CODE）→ 通过
 * - 命中某个用户邀请码 → 还要检查未过期、未被使用
 * - 没配置全局邀请码时保持旧行为：开放注册，不强制邀请码
 */
export function checkInvite(codeRaw: string): InviteCheck {
    const code = codeRaw.trim();
    const globalCode = (config.registerCode ?? '').trim();
    if (globalCode && code === globalCode) {
        return { ok: true, record: null };
    }

    const record = code ? loadInvites().find((item) => item.code === code.toUpperCase()) : undefined;
    if (record) {
        if (record.usedBy) {
            return { ok: false, error: '这个邀请码已经被用过了', status: 403 };
        }
        if (Date.parse(record.expiresAt) <= Date.now()) {
            return { ok: false, error: '这个邀请码已过期，请让对方重新生成一个', status: 403 };
        }
        return { ok: true, record };
    }

    if (!globalCode) {
        // 服务端没设全局邀请码：保持开放注册
        return { ok: true, record: null };
    }
    return { ok: false, error: '邀请码不正确', status: 403 };
}

/** 标记邀请码已被使用（注册成功后调用） */
export function consumeInvite(code: string, usedBy: string): void {
    const list = loadInvites();
    const target = list.find((item) => item.code === code);
    if (!target) {
        return;
    }
    target.usedBy = usedBy;
    target.usedAt = new Date().toISOString();
    saveInvites(list);
}
