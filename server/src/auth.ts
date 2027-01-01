/**
 * 账号与会话
 * - 密码用 bcrypt 哈希后存 users.json（不存明文）
 * - 会话令牌存 sessions.json，客户端用 Authorization: Bearer <token> 带上
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { compareSync, hashSync } from 'bcryptjs';
import { config } from './config.js';
import { checkInvite, consumeInvite } from './invites.js';
import { readJson, writeJson } from './storage.js';

export interface User {
    id: string;
    username: string;
    passwordHash: string;
    createdAt: string;
}

interface Session {
    token: string;
    userId: string;
    expiresAt: number;
    createdAt: string;
}

const USERNAME_MIN = 3;
const USERNAME_MAX = 32;
const PASSWORD_MIN = 8;
/** 用户名允许：字母、数字、下划线、短横线、中文 */
const USERNAME_PATTERN = /^[A-Za-z0-9_\-\u4e00-\u9fa5]+$/;

export type AuthResult =
    | { ok: true; token: string; user: { id: string; username: string } }
    | { ok: false; error: string; status: number };

function usersFile(): string {
    return resolve(config.dataDir, 'users.json');
}

function sessionsFile(): string {
    return resolve(config.dataDir, 'sessions.json');
}

function loadUsers(): User[] {
    return readJson<User[]>(usersFile(), []);
}

function saveUsers(users: User[]): void {
    writeJson(usersFile(), users);
}

function loadSessions(): Session[] {
    return readJson<Session[]>(sessionsFile(), []);
}

function saveSessions(sessions: Session[]): void {
    writeJson(sessionsFile(), sessions);
}

/** 创建会话并返回令牌，顺便清理掉已过期的会话 */
function createSession(userId: string): string {
    const now = Date.now();
    const sessions = loadSessions().filter((item) => item.expiresAt > now);
    const token = randomBytes(32).toString('hex');
    sessions.push({
        token,
        userId,
        expiresAt: now + config.sessionDays * 24 * 60 * 60 * 1000,
        createdAt: new Date(now).toISOString(),
    });
    saveSessions(sessions);
    return token;
}

/** 注册新账号，成功后直接返回登录令牌 */
export function register(username: string, password: string, inviteCode: string): AuthResult {
    const name = username.trim();

    if (name.length < USERNAME_MIN || name.length > USERNAME_MAX) {
        return { ok: false, error: `用户名长度需在 ${USERNAME_MIN}~${USERNAME_MAX} 之间`, status: 400 };
    }
    if (!USERNAME_PATTERN.test(name)) {
        return { ok: false, error: '用户名只能包含字母、数字、下划线、短横线和中文', status: 400 };
    }
    if (password.length < PASSWORD_MIN) {
        return { ok: false, error: `密码至少 ${PASSWORD_MIN} 位`, status: 400 };
    }
    // 邀请码校验：可以是全局固定邀请码（REGISTER_CODE），也可以是已登录用户生成的 7 天有效个人邀请码
    const invite = checkInvite(inviteCode);
    if (!invite.ok) {
        return { ok: false, error: invite.error, status: invite.status };
    }

    const users = loadUsers();
    if (users.some((user) => user.username.toLowerCase() === name.toLowerCase())) {
        return { ok: false, error: '这个用户名已经被占用', status: 409 };
    }

    const user: User = {
        id: randomUUID(),
        username: name,
        passwordHash: hashSync(password, 10),
        createdAt: new Date().toISOString(),
    };
    users.push(user);
    saveUsers(users);

    // 命中的是用户邀请码时标记为已使用（一次性，注册成功后立即失效）
    if (invite.record) {
        consumeInvite(invite.record.code, user.username);
    }

    return { ok: true, token: createSession(user.id), user: { id: user.id, username: user.username } };
}

/** 登录：账号不存在与密码错误返回同一句文案，避免被用来探测用户名 */
export function login(username: string, password: string): AuthResult {
    const name = username.trim();
    const user = loadUsers().find((item) => item.username.toLowerCase() === name.toLowerCase());

    if (!user || !compareSync(password, user.passwordHash)) {
        return { ok: false, error: '用户名或密码不正确', status: 401 };
    }

    return { ok: true, token: createSession(user.id), user: { id: user.id, username: user.username } };
}

/** 校验令牌，返回对应用户；无效或过期返回 null */
export function verifyToken(token: string): User | null {
    if (!token) {
        return null;
    }
    const session = loadSessions().find((item) => item.token === token);
    if (!session || session.expiresAt < Date.now()) {
        return null;
    }
    return loadUsers().find((user) => user.id === session.userId) ?? null;
}

/** 退出登录：删除该会话 */
export function logout(token: string): void {
    if (!token) {
        return;
    }
    saveSessions(loadSessions().filter((item) => item.token !== token));
}
