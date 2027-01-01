/**
 * 运行时配置
 * 取值顺序：环境变量 > server/.env > 默认值
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDir = dirname(fileURLToPath(import.meta.url));
/** server 根目录（dist 或 src 的上一级） */
export const serverRoot = resolve(currentDir, '..');

/** 极简 .env 解析，避免额外引依赖 */
function loadEnvFile(): Record<string, string> {
    const envPath = resolve(serverRoot, '.env');
    if (!existsSync(envPath)) {
        return {};
    }
    const result: Record<string, string> = {};
    for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) {
            continue;
        }
        const eq = trimmed.indexOf('=');
        if (eq < 0) {
            continue;
        }
        result[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
    }
    return result;
}

const fileEnv = loadEnvFile();

function env(key: string, fallback = ''): string {
    return process.env[key] ?? fileEnv[key] ?? fallback;
}

export const config = {
    /** 监听地址：默认只监听本机，由 Nginx 反代对外 */
    host: env('HOST', '127.0.0.1'),
    port: Number(env('PORT', '8787')),
    /** 数据目录：users.json / sessions.json / users/<id>/<kind>.json */
    dataDir: resolve(serverRoot, env('DATA_DIR', 'data')),
    /** 注册邀请码：留空表示任何人都能注册（公网部署建议一定要设） */
    registerCode: env('REGISTER_CODE', ''),
    /** 前端静态文件目录 */
    webDist: resolve(serverRoot, env('WEB_DIST', '../dist')),
    /** 桌面端安装包目录，网页版下载链接指向这里 */
    downloadsDir: resolve(serverRoot, env('DOWNLOADS_DIR', '../downloads')),
    /** 登录态有效期（天） */
    sessionDays: Number(env('SESSION_DAYS', '30')),
};
