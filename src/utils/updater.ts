/**
 * 桌面端自动更新（Tauri updater 插件）
 * 检查：请求 Update 端点 latest.json（配置在 tauri.conf.json 的 plugins.updater）
 * 下载：带签名校验的安装包；Windows 上安装器启动后应用会自动退出并重启
 * 仅桌面端可用；网页端调用会抛错，调用方需先判断 isTauri()
 */
import { relaunch } from '@tauri-apps/plugin-process';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { isTauri } from '../api/remote';

/** 发现的新版本信息（给界面展示用） */
export interface AvailableUpdate {
    version: string;
    notes: string;
}

/** 上一次 check 得到的更新句柄，installUpdate 要用它；保存为模块级变量避免跨组件传参 */
let pendingUpdate: Update | null = null;

/** 检查是否有新版本；已是最新返回 null。仅桌面端可用 */
export async function checkForUpdate(): Promise<AvailableUpdate | null> {
    if (!isTauri()) {
        throw new Error('自动更新仅在桌面端可用');
    }
    // 释放上一次未安装的旧句柄，避免占用 Rust 侧资源
    if (pendingUpdate) {
        void pendingUpdate.close().catch(() => undefined);
        pendingUpdate = null;
    }
    const update = await check();
    if (!update) {
        return null;
    }
    pendingUpdate = update;
    return { version: update.version, notes: update.body ?? '' };
}

export interface InstallHandlers {
    /** 下载进度 0..100 */
    onProgress?: (percent: number) => void;
    /** 下载完成，交给安装器 */
    onInstalling?: () => void;
}

/**
 * 下载并安装已发现的新版本
 * Windows 上安装器启动后应用会自动退出并重启；若函数正常返回则用 relaunch 兜底
 */
export async function installUpdate(handlers: InstallHandlers = {}): Promise<void> {
    const update = pendingUpdate;
    if (!update) {
        throw new Error('还没有可安装的更新，请先检查更新');
    }
    let total = 0;
    let downloaded = 0;
    await update.downloadAndInstall((event) => {
        if (event.event === 'Started') {
            total = event.data.contentLength ?? 0;
            downloaded = 0;
            handlers.onProgress?.(0);
        } else if (event.event === 'Progress') {
            downloaded += event.data.chunkLength;
            if (total > 0) {
                handlers.onProgress?.(Math.min(100, Math.round((downloaded / total) * 100)));
            }
        } else if (event.event === 'Finished') {
            handlers.onInstalling?.();
        }
    });
    // 正常情况下 Windows 安装器已接管；走到这里说明需要自己重启
    await relaunch();
}
