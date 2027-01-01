/**
 * toast 渲染层
 * 挂在 App 顶层，订阅 useToastStore
 */
import { useToastStore } from '../store/useToast';

export function ToastLayer() {
    const items = useToastStore((state) => state.items);
    const remove = useToastStore((state) => state.remove);

    if (items.length === 0) {
        return null;
    }

    return (
        <div className="toast-layer">
            {items.map((item) => (
                <div key={item.id} className={`toast ${item.type}`}>
                    <span className="toast-message">{item.message}</span>
                    {item.actionLabel ? (
                        <button
                            className="toast-action"
                            onClick={() => {
                                item.onAction?.();
                                remove(item.id);
                            }}
                        >
                            {item.actionLabel}
                        </button>
                    ) : null}
                    <button className="toast-close" onClick={() => remove(item.id)} aria-label="关闭提示">
                        ×
                    </button>
                </div>
            ))}
        </div>
    );
}
