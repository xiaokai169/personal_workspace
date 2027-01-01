/**
 * 全局提示（toast）状态
 * 用于保存失败、校验不通过、数据恢复等情况，3 秒自动消失，可手动关闭
 */
import { create } from 'zustand';
import { newId } from '../utils/id';

export type ToastType = 'info' | 'success' | 'error';

export interface ToastItem {
    id: string;
    message: string;
    type: ToastType;
    /** 可选的行动按钮文案，例如「重试」 */
    actionLabel?: string;
    onAction?: () => void;
}

interface ToastState {
    items: ToastItem[];
    push: (
        message: string,
        type?: ToastType,
        extra?: { actionLabel?: string; onAction?: () => void },
    ) => void;
    remove: (id: string) => void;
}

export const useToastStore = create<ToastState>((set, get) => ({
    items: [],
    push: (message, type = 'info', extra) => {
        const id = newId();
        set({ items: [...get().items, { id, message, type, ...extra }] });
        // 带操作按钮的多留一会儿，方便用户点
        const ttl = extra?.actionLabel ? 8000 : 3000;
        window.setTimeout(() => {
            get().remove(id);
        }, ttl);
    },
    remove: (id) => {
        set({ items: get().items.filter((item) => item.id !== id) });
    },
}));

/** 便捷调用：任意模块直接 toast('文案', 'error') */
export function toast(
    message: string,
    type: ToastType = 'info',
    extra?: { actionLabel?: string; onAction?: () => void },
): void {
    useToastStore.getState().push(message, type, extra);
}
