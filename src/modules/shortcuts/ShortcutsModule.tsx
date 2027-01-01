/**
 * 快捷工具
 * 网址 / 文件夹 / 文件 / 程序 一键打开；校验在 Rust 侧（scheme 白名单 + 路径存在性）
 */
import { useMemo, useState } from 'react';
import { openTarget, pathExists } from '../../api/store';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useWorkbench } from '../../store/useWorkbench';
import { toast } from '../../store/useToast';
import type { Shortcut, ShortcutType } from '../../types';

const TYPE_LABELS: Record<ShortcutType, string> = {
    url: '网址',
    folder: '文件夹',
    file: '文件',
    app: '程序',
};

const TYPE_EMOJI: Record<ShortcutType, string> = {
    url: '🔗',
    folder: '📁',
    file: '📄',
    app: '🚀',
};

const TYPE_PLACEHOLDERS: Record<ShortcutType, string> = {
    url: '例如 example.com 或 https://example.com',
    folder: '例如 D:\\资料\\项目',
    file: '例如 D:\\文档\\说明.md',
    app: '例如 D:\\Tools\\app.exe',
};

/** 判断是否是 Windows 盘符绝对路径，且不含上跳片段 */
function isAbsoluteWindowsPath(value: string): boolean {
    if (!/^[A-Za-z]:[\\/]/.test(value)) {
        return false;
    }
    return !value.split(/[\\/]/).includes('..');
}

/** 规范化网址：缺协议补 https://，协议只允许 http / https */
function normalizeUrl(input: string): string | null {
    const trimmed = input.trim();
    if (!trimmed) {
        return null;
    }
    const hasProtocol = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed);
    const candidate = hasProtocol ? trimmed : `https://${trimmed}`;
    let parsed: URL;
    try {
        parsed = new URL(candidate);
    } catch {
        return null;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return null;
    }
    if (!parsed.hostname) {
        return null;
    }
    return parsed.toString();
}

export function ShortcutsModule() {
    const shortcuts = useWorkbench((state) => state.shortcuts);
    const addShortcut = useWorkbench((state) => state.addShortcut);
    const removeShortcut = useWorkbench((state) => state.removeShortcut);

    const [nameInput, setNameInput] = useState('');
    const [type, setType] = useState<ShortcutType>('url');
    const [targetInput, setTargetInput] = useState('');
    const [groupInput, setGroupInput] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [pendingDelete, setPendingDelete] = useState<Shortcut | null>(null);

    /** 按分组归拢，未分组的排最后 */
    const groups = useMemo(() => {
        const map = new Map<string, Shortcut[]>();
        for (const item of shortcuts) {
            const key = item.group || '未分组';
            const list = map.get(key) ?? [];
            list.push(item);
            map.set(key, list);
        }
        return Array.from(map.entries()).sort((a, b) => {
            if (a[0] === '未分组') {
                return 1;
            }
            if (b[0] === '未分组') {
                return -1;
            }
            return a[0].localeCompare(b[0], 'zh-CN');
        });
    }, [shortcuts]);

    /** 添加入口：先校验再入库 */
    const handleAdd = async () => {
        if (submitting) {
            return;
        }
        const name = nameInput.trim();
        if (!name) {
            toast('入口名称不能为空', 'error');
            return;
        }
        if (!targetInput.trim()) {
            toast('目标不能为空', 'error');
            return;
        }

        let target = targetInput.trim();
        if (type === 'url') {
            const normalized = normalizeUrl(target);
            if (normalized === null) {
                toast('网址格式不对，请检查后重试', 'error');
                return;
            }
            target = normalized;
        } else {
            if (!isAbsoluteWindowsPath(target)) {
                toast('请填写完整的绝对路径，例如 D:\\资料\\项目', 'error');
                return;
            }
            setSubmitting(true);
            try {
                const exists = await pathExists(target);
                if (!exists) {
                    toast('这个路径在本机不存在，请检查后再添加', 'error');
                    return;
                }
            } catch (error) {
                toast(`校验路径失败：${String(error)}`, 'error');
                return;
            } finally {
                setSubmitting(false);
            }
        }

        const ok = addShortcut({ name, type, target, group: groupInput });
        if (ok) {
            setNameInput('');
            setTargetInput('');
            setGroupInput('');
        }
    };

    /** 打开入口 */
    const handleOpen = async (item: Shortcut) => {
        try {
            await openTarget(item.type, item.target);
        } catch (error) {
            toast(`打开失败：${String(error)}`, 'error');
        }
    };

    return (
        <div className="module-page">
            <div className="page-head">
                <h1 className="page-title">快捷工具</h1>
                <span className="panel-sub">常用网址、文件夹、文件、程序一键打开</span>
            </div>

            <div className="form-card">
                <input
                    className="input small"
                    placeholder="名称"
                    value={nameInput}
                    maxLength={50}
                    onChange={(event) => setNameInput(event.target.value)}
                />
                <select
                    className="select"
                    value={type}
                    onChange={(event) => setType(event.target.value as ShortcutType)}
                >
                    {(Object.keys(TYPE_LABELS) as ShortcutType[]).map((key) => (
                        <option key={key} value={key}>
                            {TYPE_LABELS[key]}
                        </option>
                    ))}
                </select>
                <input
                    className="input grow"
                    placeholder={TYPE_PLACEHOLDERS[type]}
                    value={targetInput}
                    onChange={(event) => setTargetInput(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                            void handleAdd();
                        }
                    }}
                />
                <input
                    className="input small"
                    placeholder="分组（可选）"
                    value={groupInput}
                    maxLength={30}
                    onChange={(event) => setGroupInput(event.target.value)}
                />
                <button className="btn primary" disabled={submitting} onClick={() => void handleAdd()}>
                    添加入口
                </button>
            </div>

            {shortcuts.length === 0 ? (
                <div className="panel">
                    <div className="empty-state">
                        还没有快捷入口，上面添加一个常用网址或文件夹试试
                    </div>
                </div>
            ) : (
                groups.map(([groupName, items]) => (
                    <div key={groupName} className="shortcut-group">
                        <div className="section-label">{groupName}</div>
                        <div className="shortcut-grid">
                            {items.map((item) => (
                                <div
                                    key={item.id}
                                    className="shortcut-tile"
                                    role="button"
                                    tabIndex={0}
                                    title={item.target}
                                    onClick={() => void handleOpen(item)}
                                    onKeyDown={(event) => {
                                        if (event.key === 'Enter') {
                                            void handleOpen(item);
                                        }
                                    }}
                                >
                                    <div className="shortcut-tile-icon">
                                        {TYPE_EMOJI[item.type]}
                                    </div>
                                    <div className="shortcut-tile-info">
                                        <div className="shortcut-tile-name">{item.name}</div>
                                        <div className="shortcut-tile-target">{item.target}</div>
                                    </div>
                                    <button
                                        className="shortcut-tile-del"
                                        aria-label="删除入口"
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            setPendingDelete(item);
                                        }}
                                    >
                                        ×
                                    </button>
                                </div>
                            ))}
                        </div>
                    </div>
                ))
            )}

            <ConfirmDialog
                open={pendingDelete !== null}
                title="删除这个快捷入口？"
                text={pendingDelete ? `${pendingDelete.name} · ${pendingDelete.target}` : undefined}
                onCancel={() => setPendingDelete(null)}
                onConfirm={() => {
                    if (pendingDelete) {
                        removeShortcut(pendingDelete.id);
                    }
                    setPendingDelete(null);
                }}
            />
        </div>
    );
}
