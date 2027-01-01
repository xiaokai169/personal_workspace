/**
 * 远程接口封装
 * 三种端共用一个实现：
 *   - 浏览器（网页版 / 手机）：与页面同源，直接请求 /api/*
 *   - 桌面端（Tauri）：请求用户在「服务器地址」里填的地址
 * 鉴权统一用 Authorization: Bearer <token>，令牌存 localStorage
 */

const TOKEN_KEY = 'wb.token';
const SERVER_KEY = 'wb.serverUrl';

/** 是否运行在 Tauri 桌面壳里 */
export function isTauri(): boolean {
    return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** 桌面端配置的服务器地址；浏览器端返回空串表示同源 */
export function getServerUrl(): string {
    if (!isTauri()) {
        return '';
    }
    return (localStorage.getItem(SERVER_KEY) ?? '').trim();
}

/** 保存服务器地址，去掉结尾多余斜杠 */
export function setServerUrl(url: string): void {
    localStorage.setItem(SERVER_KEY, url.trim().replace(/\/+$/, ''));
}

/** 清掉已保存的服务器地址，用于重新配置 */
export function clearServerUrl(): void {
    localStorage.removeItem(SERVER_KEY);
}

export function getToken(): string {
    return localStorage.getItem(TOKEN_KEY) ?? '';
}

export function setToken(token: string): void {
    localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken(): void {
    localStorage.removeItem(TOKEN_KEY);
}

/** 接口错误：带上状态码，便于上层区分「未登录 / 冲突 / 离线」 */
export class ApiFailure extends Error {
    status: number;
    /** 409 冲突时服务器返回的远端数据 */
    remote?: { version: number; updatedAt: string; data: unknown };

    constructor(message: string, status: number, remote?: { version: number; updatedAt: string; data: unknown }) {
        super(message);
        this.name = 'ApiFailure';
        this.status = status;
        this.remote = remote;
    }
}

function apiBase(): string {
    const custom = getServerUrl();
    return custom ? custom.replace(/\/+$/, '') : '';
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {};
    const token = getToken();
    if (token) {
        headers.Authorization = `Bearer ${token}`;
    }
    if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
    }

    let response: Response;
    try {
        response = await fetch(`${apiBase()}${path}`, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
        });
    } catch {
        // 网络层失败（断网 / 服务器挂掉）统一抛 0 状态码
        throw new ApiFailure('无法连接服务器', 0);
    }

    const text = await response.text();
    let payload: unknown = null;
    if (text) {
        try {
            payload = JSON.parse(text);
        } catch {
            payload = null;
        }
    }

    if (!response.ok) {
        const data = (payload ?? {}) as { error?: string; remote?: { version: number; updatedAt: string; data: unknown } };
        throw new ApiFailure(data.error ?? `请求失败（${response.status}）`, response.status, data.remote);
    }

    return payload as T;
}

/* ------------------------------- 账号 ------------------------------- */

export interface SessionUser {
    id: string;
    username: string;
}

export async function apiRegister(username: string, password: string, inviteCode: string): Promise<{ token: string; user: SessionUser }> {
    return request('POST', '/api/register', { username, password, inviteCode });
}

export async function apiLogin(username: string, password: string): Promise<{ token: string; user: SessionUser }> {
    return request('POST', '/api/login', { username, password });
}

export async function apiLogout(): Promise<void> {
    await request('POST', '/api/logout');
}

export async function apiMe(): Promise<{ user: SessionUser }> {
    return request('GET', '/api/me');
}

/* ------------------------------- 数据 ------------------------------- */

export interface RemoteDoc {
    kind: string;
    version: number;
    updatedAt: string;
    data: unknown;
}

export async function apiFetchDocs(): Promise<RemoteDoc[]> {
    const result = await request<{ docs: RemoteDoc[] }>('GET', '/api/docs');
    return result.docs ?? [];
}

export async function apiPutDoc(
    kind: string,
    payload: { baseVersion: number; updatedAt: string; data: unknown; force?: boolean },
): Promise<{ version: number; updatedAt: string }> {
    return request('PUT', `/api/docs/${kind}`, payload);
}

/* ------------------------------- AI ------------------------------- */

export interface ChatMessage {
    role: 'system' | 'user' | 'assistant';
    content: string;
}

/** 调用服务端代理的 AI 对话（用的是当前用户自己配置的模型） */
export async function apiAiChat(
    messages: ChatMessage[],
): Promise<{ content: string; model: string }> {
    return request('POST', '/api/ai/chat', { messages });
}

/* --------------------------- 桌面端安装包 --------------------------- */

/** GitHub 仓库，安装包发布在 Releases 里 */
const GITHUB_REPO = 'xiaokai169/personal_workspace';

/**
 * 桌面端安装包下载地址（GitHub Release 附件）
 * 文件名与 Tauri NSIS 打包产物保持一致，发版时按 v{版本号} 建 Release 并上传同名附件
 */
export function desktopDownloadUrl(): string {
    const version = __APP_VERSION__;
    return `https://github.com/${GITHUB_REPO}/releases/download/v${version}/PersonalWorkbench_${version}_x64-setup.exe`;
}
