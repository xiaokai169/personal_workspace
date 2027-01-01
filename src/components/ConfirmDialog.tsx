/**
 * 二次确认弹窗
 * 所有删除动作都先过这里，防止误删
 */
import { useEffect } from 'react';

interface ConfirmDialogProps {
    open: boolean;
    title: string;
    text?: string;
    confirmLabel?: string;
    onConfirm: () => void;
    onCancel: () => void;
}

export function ConfirmDialog({
    open,
    title,
    text,
    confirmLabel = '确认删除',
    onConfirm,
    onCancel,
}: ConfirmDialogProps) {
    // 打开时监听 Esc 关闭
    useEffect(() => {
        if (!open) {
            return;
        }
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onCancel();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [open, onCancel]);

    if (!open) {
        return null;
    }

    return (
        <div className="modal-mask" onClick={onCancel}>
            <div className="modal" onClick={(event) => event.stopPropagation()}>
                <div className="modal-title">{title}</div>
                {text ? <div className="modal-text">{text}</div> : null}
                <div className="modal-actions">
                    <button className="btn ghost" onClick={onCancel}>
                        取消
                    </button>
                    <button className="btn danger" onClick={onConfirm}>
                        {confirmLabel}
                    </button>
                </div>
            </div>
        </div>
    );
}
