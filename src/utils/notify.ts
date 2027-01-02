/**
 * 系统通知封装
 * - 桌面端（Tauri）：调用 tauri-plugin-notification，弹 Windows 右下角原生通知
 * - 网页端：用浏览器 Notification API（页面开着才有效，首次需用户授权）
 * 任何异常都吞掉返回 false，提醒失败不能影响主流程
 */
import {
    isPermissionGranted,
    requestPermission,
    sendNotification,
} from '@tauri-apps/plugin-notification';
import { isTauri } from '../api/remote';

export type NotifyPermission = 'granted' | 'denied' | 'default';

/** 查询当前通知权限状态 */
export async function getNotifyPermission(): Promise<NotifyPermission> {
    try {
        if (isTauri()) {
            return (await isPermissionGranted()) ? 'granted' : 'default';
        }
        if (typeof Notification === 'undefined') {
            return 'denied';
        }
        return Notification.permission;
    } catch {
        return 'denied';
    }
}

/** 申请通知权限（需要由用户点击等手势触发，浏览器要求） */
export async function requestNotifyPermission(): Promise<NotifyPermission> {
    try {
        if (isTauri()) {
            if (await isPermissionGranted()) {
                return 'granted';
            }
            const result = await requestPermission();
            return result === 'granted' ? 'granted' : 'denied';
        }
        if (typeof Notification === 'undefined') {
            return 'denied';
        }
        if (Notification.permission === 'granted') {
            return 'granted';
        }
        const result = await Notification.requestPermission();
        return result === 'granted' ? 'granted' : result === 'denied' ? 'denied' : 'default';
    } catch {
        return 'denied';
    }
}

/** 发一条系统通知；没有权限或发送失败返回 false */
export async function sendSystemNotification(title: string, body: string): Promise<boolean> {
    try {
        const permission = await getNotifyPermission();
        if (permission !== 'granted') {
            return false;
        }
        if (isTauri()) {
            sendNotification({ title, body });
            return true;
        }
        new Notification(title, { body });
        return true;
    } catch {
        return false;
    }
}
