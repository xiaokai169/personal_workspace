/**
 * 个人工作台 服务端入口
 *
 * 提供三类能力：
 *   1. 账号：注册 / 登录 / 退出 / 当前用户
 *   2. 数据：一次性取回全部数据、按类覆盖保存（带版本校验）
 *   3. 静态资源：前端网页 + 桌面端安装包下载
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { chat, type ChatMessage } from './ai.js';
import { login, logout, register, verifyToken, type User } from './auth.js';
import { config } from './config.js';
import { isStoreKind, listDocs, putDoc } from './docs.js';
import { createInvite, getInvite, INVITE_TTL_DAYS } from './invites.js';

const app = Fastify({
    logger: { level: 'info' },
    // 笔记多的时候整份数据可能超过默认 1MB，这里放宽到 8MB
    bodyLimit: 8 * 1024 * 1024,
});

await app.register(cors, {
    // 桌面端是从 tauri://localhost 发起的跨域请求，这里放行任意来源（鉴权靠 Bearer 令牌）
    origin: true,
    methods: ['GET', 'POST', 'PUT', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
});

// 容忍「带了 application/json 但 body 为空」的请求（例如前端直接发 POST /api/logout），
// 默认解析器会把这种请求判成 400，这里把空 body 当成空对象处理
app.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => {
    const text = String(body ?? '').trim();
    if (!text) {
        done(null, {});
        return;
    }
    try {
        done(null, JSON.parse(text));
    } catch {
        // 畸形 JSON 属于客户端问题，标记 400，避免被 Fastify 当成 500
        const error = new Error('请求体不是合法的 JSON') as Error & { statusCode?: number };
        error.statusCode = 400;
        done(error, undefined);
    }
});

/** 从 Authorization 头里取令牌 */
function extractToken(request: FastifyRequest): string {
    const header = request.headers.authorization ?? '';
    if (header.toLowerCase().startsWith('bearer ')) {
        return header.slice(7).trim();
    }
    return '';
}

/** 统一鉴权：未登录直接返回 401，返回 null 时调用方应停止后续处理 */
function requireUser(request: FastifyRequest, reply: FastifyReply): User | null {
    const user = verifyToken(extractToken(request));
    if (!user) {
        reply.code(401).send({ error: '未登录或登录已失效' });
        return null;
    }
    return user;
}

/* ------------------------------- 基础 ------------------------------- */

app.get('/api/health', async () => ({ ok: true, time: new Date().toISOString() }));

/* ------------------------------- 账号 ------------------------------- */

app.post('/api/register', async (request, reply) => {
    const body = (request.body ?? {}) as {
        username?: string;
        password?: string;
        inviteCode?: string;
    };
    const result = register(body.username ?? '', body.password ?? '', body.inviteCode ?? '');
    if (!result.ok) {
        reply.code(result.status);
        return { error: result.error };
    }
    return { token: result.token, user: result.user };
});

app.post('/api/login', async (request, reply) => {
    const body = (request.body ?? {}) as { username?: string; password?: string };
    const result = login(body.username ?? '', body.password ?? '');
    if (!result.ok) {
        reply.code(result.status);
        return { error: result.error };
    }
    return { token: result.token, user: result.user };
});

app.post('/api/logout', async (request) => {
    logout(extractToken(request));
    return { ok: true };
});

app.get('/api/me', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) {
        return;
    }
    return { user: { id: user.id, username: user.username } };
});

/* ------------------------------ 邀请码 ------------------------------ */

/** 查看自己当前的邀请码（7 天有效、用过一次即失效） */
app.get('/api/invites/me', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) {
        return;
    }
    return { invite: getInvite(user.id), ttlDays: INVITE_TTL_DAYS };
});

/** 生成 / 重新生成自己的邀请码，旧的未使用邀请码随之作废 */
app.post('/api/invites', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) {
        return;
    }
    const invite = createInvite({ id: user.id, username: user.username });
    return { invite, ttlDays: INVITE_TTL_DAYS };
});

/* ------------------------------- 数据 ------------------------------- */

/** 一次取回当前用户的全部数据，客户端用它完成首次同步 */
app.get('/api/docs', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) {
        return;
    }
    return { docs: listDocs(user.id) };
});

/** 按类整份保存；baseVersion 不等于服务器当前版本时返回 409 让客户端处理冲突 */
app.put('/api/docs/:kind', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) {
        return;
    }

    const kind = (request.params as { kind: string }).kind;
    if (!isStoreKind(kind)) {
        reply.code(404);
        return { error: `未知的数据类型：${kind}` };
    }

    const body = (request.body ?? {}) as {
        baseVersion?: number;
        updatedAt?: string;
        data?: unknown;
        force?: boolean;
    };
    if (body.data === undefined) {
        reply.code(400);
        return { error: '缺少 data 字段' };
    }

    const result = putDoc(user.id, kind, {
        baseVersion: typeof body.baseVersion === 'number' ? body.baseVersion : 0,
        updatedAt: body.updatedAt ?? '',
        data: body.data,
        force: body.force === true,
    });

    if (!result.ok) {
        reply.code(409);
        return { conflict: true, remote: result.remote };
    }
    return { version: result.version, updatedAt: result.updatedAt };
});

/* ------------------------------- AI ------------------------------- */

/** 知识库 AI 问答：用当前用户自己配置的 AI 转发一次对话 */
app.post('/api/ai/chat', async (request, reply) => {
    const user = requireUser(request, reply);
    if (!user) {
        return;
    }
    const body = (request.body ?? {}) as { messages?: ChatMessage[] };
    const result = await chat(user.id, body.messages ?? []);
    if (!result.ok) {
        reply.code(result.status);
        return { error: result.error };
    }
    return { content: result.content, model: result.model };
});

/* --------------------------- 桌面端安装包 --------------------------- */

/** 列出可下载的安装包，供网页版的「下载桌面端」按钮使用（无需登录） */
app.get('/api/downloads', async () => {
    if (!existsSync(config.downloadsDir)) {
        return { files: [] };
    }
    const files = readdirSync(config.downloadsDir)
        .filter((name) => /\.(exe|msi|zip)$/i.test(name))
        .map((name) => {
            const info = statSync(resolve(config.downloadsDir, name));
            return { name, size: info.size, updatedAt: info.mtime.toISOString() };
        })
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    return { files };
});

/* ----------------------------- 静态资源 ----------------------------- */

if (existsSync(config.webDist)) {
    await app.register(fastifyStatic, {
        root: config.webDist,
        prefix: '/',
        decorateReply: false,
    });
} else {
    app.log.warn(`前端目录不存在：${config.webDist}（先把前端 pnpm build 出 dist）`);
}

if (existsSync(config.downloadsDir)) {
    await app.register(fastifyStatic, {
        root: config.downloadsDir,
        prefix: '/downloads/',
        decorateReply: false,
    });
} else {
    app.log.warn(`安装包目录不存在：${config.downloadsDir}`);
}

/* ------------------------------- 启动 ------------------------------- */

try {
    await app.listen({ host: config.host, port: config.port });
    app.log.info(`数据目录：${config.dataDir}`);
    app.log.info(
        config.registerCode
            ? '注册邀请码：已启用（REGISTER_CODE）'
            : '注册邀请码：未设置，任何人都可以注册，公网部署请务必设置 REGISTER_CODE',
    );
} catch (error) {
    app.log.error(error);
    process.exit(1);
}
