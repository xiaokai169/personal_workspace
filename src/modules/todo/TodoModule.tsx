/**
 * 任务管理
 * 规则：未完成在前 → 截止日升序 → 优先级 → 创建时间倒序
 */
import { useEffect, useMemo, useState } from 'react';
import { ApiFailure, apiAiChat } from '../../api/remote';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { toast } from '../../store/useToast';
import { useWorkbench } from '../../store/useWorkbench';
import { DEFAULT_CATEGORY, type Priority, type Task } from '../../types';
import { addDays, todayLocal } from '../../utils/date';
import {
    MAX_INPUT_LENGTH,
    buildBreakdownMessages,
    parseBreakdown,
    type TaskSuggestion,
} from '../../utils/taskAi';

type FilterKey = 'all' | 'today' | 'open' | 'done';

const FILTER_LIST: Array<{ key: FilterKey; label: string }> = [
    { key: 'all', label: '全部' },
    { key: 'today', label: '今天' },
    { key: 'open', label: '未完成' },
    { key: 'done', label: '已完成' },
];

const PRIORITY_WEIGHT: Record<Priority, number> = { high: 0, medium: 1, low: 2 };
const PRIORITY_LABEL: Record<Priority, string> = { high: '高', medium: '中', low: '低' };
const PRIORITY_CLASS: Record<Priority, string> = { high: '', medium: 'mid', low: 'low' };

/** AI 拆解预览里的一条草稿：带本地 key 与勾选状态 */
interface AiDraft extends TaskSuggestion {
    key: string;
    selected: boolean;
}

/** 排序：未完成在前 → 截止日升序（无截止日排后）→ 优先级 → 创建时间倒序 */
function sortTasks(tasks: Task[]): Task[] {
    return [...tasks].sort((a, b) => {
        if (a.done !== b.done) {
            return a.done ? 1 : -1;
        }
        if (a.dueDate !== b.dueDate) {
            if (a.dueDate === null) {
                return 1;
            }
            if (b.dueDate === null) {
                return -1;
            }
            return a.dueDate < b.dueDate ? -1 : 1;
        }
        if (a.priority !== b.priority) {
            return PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
        }
        return a.createdAt < b.createdAt ? 1 : -1;
    });
}

/** 按筛选条件过滤 */
function filterTasks(tasks: Task[], filter: FilterKey, keyword: string, today: string): Task[] {
    const kw = keyword.trim().toLowerCase();
    return tasks.filter((task) => {
        if (filter === 'today') {
            // 今天 = 未完成且截止日在今天或更早（包含逾期）
            if (task.done || task.dueDate === null || task.dueDate > today) {
                return false;
            }
        } else if (filter === 'open' && task.done) {
            return false;
        } else if (filter === 'done' && !task.done) {
            return false;
        }
        if (
            kw &&
            !task.title.toLowerCase().includes(kw) &&
            !task.note.toLowerCase().includes(kw) &&
            !task.category.toLowerCase().includes(kw)
        ) {
            return false;
        }
        return true;
    });
}

export function TodoModule() {
    const tasks = useWorkbench((state) => state.tasks);
    const addTask = useWorkbench((state) => state.addTask);
    const updateTask = useWorkbench((state) => state.updateTask);
    const toggleTask = useWorkbench((state) => state.toggleTask);
    const removeTask = useWorkbench((state) => state.removeTask);

    const [title, setTitle] = useState('');
    const [note, setNote] = useState('');
    const [priority, setPriority] = useState<Priority>('medium');
    const [category, setCategory] = useState('');
    const [dueDate, setDueDate] = useState('');
    /** 详情区（分类 / 优先级 / 截止日期 / 备注）默认收起，只记一句话时不用展开 */
    const [detailOpen, setDetailOpen] = useState(false);
    const [filter, setFilter] = useState<FilterKey>('all');
    const [keyword, setKeyword] = useState('');
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editTitle, setEditTitle] = useState('');
    const [editNote, setEditNote] = useState('');
    const [editPriority, setEditPriority] = useState<Priority>('medium');
    const [editCategory, setEditCategory] = useState('');
    const [editDueDate, setEditDueDate] = useState('');
    const [pendingDelete, setPendingDelete] = useState<Task | null>(null);

    /* AI 拆解 */
    const aiReady = useWorkbench((state) => state.settings.ai.apiKey.trim().length > 0);
    const [aiOpen, setAiOpen] = useState(false);
    const [aiInput, setAiInput] = useState('');
    const [aiLoading, setAiLoading] = useState(false);
    const [aiError, setAiError] = useState('');
    const [aiDrafts, setAiDrafts] = useState<AiDraft[]>([]);

    // 每分钟刷新「今天」，跨零点也能正确切换逾期状态
    const [today, setToday] = useState(todayLocal());
    useEffect(() => {
        const timer = window.setInterval(() => {
            setToday(todayLocal());
        }, 60000);
        return () => {
            window.clearInterval(timer);
        };
    }, []);

    const visibleTasks = useMemo(
        () => sortTasks(filterTasks(tasks, filter, keyword, today)),
        [tasks, filter, keyword, today],
    );

    /** 已用过的分类，作为分类输入的候选项 */
    const categories = useMemo(() => {
        const set = new Set<string>();
        for (const task of tasks) {
            if (task.category) {
                set.add(task.category);
            }
        }
        return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
    }, [tasks]);

    /** 下周一（今天就是周一时取 7 天后） */
    const nextMonday = (() => {
        const weekday = new Date(today + 'T00:00:00').getDay(); // 0 = 周日
        const offset = weekday === 0 ? 1 : 8 - weekday;
        return addDays(today, offset);
    })();

    /** 提交新建：只要求标题，详情没填就用默认值 */
    const handleAdd = () => {
        const ok = addTask({
            title,
            note,
            priority,
            category,
            dueDate: dueDate ? dueDate : null,
        });
        if (ok) {
            // 清掉标题与备注；分类 / 优先级 / 日期保留，方便连续录同一类任务
            setTitle('');
            setNote('');
        }
    };

    /** 进入编辑态 */
    const startEdit = (task: Task) => {
        setEditingId(task.id);
        setEditTitle(task.title);
        setEditNote(task.note);
        setEditPriority(task.priority);
        setEditCategory(task.category);
        setEditDueDate(task.dueDate ?? '');
    };

    /** 保存编辑 */
    const saveEdit = () => {
        if (editingId === null) {
            return;
        }
        updateTask(editingId, {
            title: editTitle,
            note: editNote,
            priority: editPriority,
            category: editCategory.trim() || DEFAULT_CATEGORY,
            dueDate: editDueDate ? editDueDate : null,
        });
        setEditingId(null);
    };

    /* ---------------------------- AI 拆解 ---------------------------- */

    /** 让 AI 把输入拆成任务草稿（只生成预览，不直接入库） */
    const handleAiBreakdown = async () => {
        if (aiLoading) {
            return;
        }
        const text = aiInput.trim();
        if (!text) {
            setAiError('先写点要做的事，再让 AI 拆解');
            return;
        }
        if (text.length > MAX_INPUT_LENGTH) {
            setAiError(`内容太长了，控制在 ${MAX_INPUT_LENGTH} 字以内`);
            return;
        }
        setAiError('');
        setAiDrafts([]);
        setAiLoading(true);
        try {
            const messages = buildBreakdownMessages(text, today);
            const result = await apiAiChat(messages);
            const items = parseBreakdown(result.content);
            if (items.length === 0) {
                setAiError('AI 返回的内容没能解析成任务，换个说法再试一次');
                return;
            }
            const stamp = Date.now();
            setAiDrafts(
                items.map((item, index) => ({
                    ...item,
                    key: `${stamp}-${index}`,
                    selected: true,
                })),
            );
        } catch (error) {
            setAiError(error instanceof ApiFailure ? error.message : 'AI 请求失败，请稍后重试');
        } finally {
            setAiLoading(false);
        }
    };

    /** 修改某条草稿的字段 */
    const patchDraft = (key: string, patch: Partial<AiDraft>) => {
        setAiDrafts((list) => list.map((item) => (item.key === key ? { ...item, ...patch } : item)));
    };

    /** 移除某条草稿 */
    const removeDraft = (key: string) => {
        setAiDrafts((list) => list.filter((item) => item.key !== key));
    };

    /** 把勾选的草稿全部写入任务列表 */
    const handleAiConfirm = () => {
        const picked = aiDrafts.filter((item) => item.selected && item.title.trim());
        if (picked.length === 0) {
            toast('至少勾选一条任务', 'error');
            return;
        }
        let added = 0;
        for (const item of picked) {
            const ok = addTask({
                title: item.title,
                note: item.note,
                priority: item.priority,
                category: item.category,
                dueDate: item.dueDate ?? null,
            });
            if (ok) {
                added += 1;
            }
        }
        if (added > 0) {
            toast(`已添加 ${added} 条任务`, 'info');
            setAiDrafts([]);
            setAiInput('');
            setAiOpen(false);
        }
    };

    return (
        <div className="module-page">
            <div className="page-head">
                <h1 className="page-title">任务管理</h1>
                <div className="filter-row">
                    {FILTER_LIST.map((item) => (
                        <button
                            key={item.key}
                            className={`filter-chip ${filter === item.key ? 'active' : ''}`}
                            onClick={() => setFilter(item.key)}
                        >
                            {item.label}
                        </button>
                    ))}
                    <input
                        className="input search"
                        placeholder="搜索标题 / 备注 / 分类"
                        value={keyword}
                        onChange={(event) => setKeyword(event.target.value)}
                    />
                </div>
            </div>

            {/* 新建区：第一行只填标题，详情按需展开 */}
            <div className="task-composer">
                <div className="task-composer-head">
                    <input
                        className="input task-title-input"
                        placeholder="要做什么？回车即可添加"
                        value={title}
                        maxLength={200}
                        onChange={(event) => setTitle(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                                handleAdd();
                            }
                        }}
                    />
                    <button className="btn primary" onClick={handleAdd}>
                        添加任务
                    </button>
                    <button
                        className={`btn ai-toggle ${aiOpen ? 'active' : ''}`}
                        onClick={() => setAiOpen((open) => !open)}
                    >
                        🤖 AI 拆解
                    </button>
                </div>

                <button
                    className="task-detail-toggle"
                    aria-expanded={detailOpen}
                    onClick={() => setDetailOpen((open) => !open)}
                >
                    {detailOpen
                        ? '收起详情 ▴'
                        : '＋ 添加详情：分类 / 优先级 / 截止日期 / 备注 ▾'}
                </button>

                {detailOpen ? (
                    <div className="task-composer-detail">
                        <div className="field">
                            <label className="field-label" htmlFor="task-category">
                                分类
                            </label>
                            <input
                                id="task-category"
                                className="input"
                                placeholder="未分类，可直接输入新分类"
                                list="task-category-options"
                                value={category}
                                maxLength={20}
                                onChange={(event) => setCategory(event.target.value)}
                                onKeyDown={(event) => {
                                    if (event.key === 'Enter') {
                                        handleAdd();
                                    }
                                }}
                            />
                            <datalist id="task-category-options">
                                {categories.map((item) => (
                                    <option key={item} value={item} />
                                ))}
                            </datalist>
                        </div>

                        <div className="field">
                            <span className="field-label">优先级</span>
                            <div className="seg">
                                {(['high', 'medium', 'low'] as Priority[]).map((item) => (
                                    <button
                                        key={item}
                                        type="button"
                                        className={`seg-btn ${priority === item ? 'active' : ''}`}
                                        onClick={() => setPriority(item)}
                                    >
                                        {PRIORITY_LABEL[item]}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="field full">
                            <label className="field-label" htmlFor="task-due">
                                截止日期
                            </label>
                            <div className="date-row">
                                <input
                                    id="task-due"
                                    className="input date"
                                    type="date"
                                    value={dueDate}
                                    onChange={(event) => setDueDate(event.target.value)}
                                />
                                <button
                                    type="button"
                                    className={`chip-btn ${dueDate === today ? 'active' : ''}`}
                                    onClick={() => setDueDate(today)}
                                >
                                    今天
                                </button>
                                <button
                                    type="button"
                                    className={`chip-btn ${
                                        dueDate === addDays(today, 1) ? 'active' : ''
                                    }`}
                                    onClick={() => setDueDate(addDays(today, 1))}
                                >
                                    明天
                                </button>
                                <button
                                    type="button"
                                    className={`chip-btn ${dueDate === nextMonday ? 'active' : ''}`}
                                    onClick={() => setDueDate(nextMonday)}
                                >
                                    下周一
                                </button>
                                {dueDate ? (
                                    <button
                                        type="button"
                                        className="chip-btn"
                                        onClick={() => setDueDate('')}
                                    >
                                        清除
                                    </button>
                                ) : null}
                            </div>
                        </div>

                        <div className="field full">
                            <label className="field-label" htmlFor="task-note">
                                备注
                            </label>
                            <textarea
                                id="task-note"
                                className="textarea"
                                rows={2}
                                placeholder="补充说明，可留空"
                                value={note}
                                maxLength={2000}
                                onChange={(event) => setNote(event.target.value)}
                            />
                        </div>
                    </div>
                ) : null}
            </div>

            {/* AI 拆解：一段话 → 多条任务草稿 → 预览确认后入库 */}
            {aiOpen ? (
                <div className="task-composer ai-composer">
                    <div className="ai-composer-head">
                        <div className="field-label">🤖 让 AI 把要做的事拆成任务</div>
                        <button className="btn ghost sm" onClick={() => setAiOpen(false)}>
                            收起
                        </button>
                    </div>

                    {aiReady ? (
                        <>
                            <textarea
                                className="textarea ai-input"
                                rows={3}
                                placeholder="把要做的事一股脑写下来，比如：这周要把国外官网改一下，视频换掉，关于我们加下载文件，联合会成员国里 1、2 项样式合并，周五前把周报写了"
                                value={aiInput}
                                maxLength={MAX_INPUT_LENGTH}
                                onChange={(event) => setAiInput(event.target.value)}
                            />
                            <div className="ai-actions">
                                <button
                                    className="btn primary"
                                    disabled={aiLoading}
                                    onClick={() => void handleAiBreakdown()}
                                >
                                    {aiLoading ? 'AI 正在拆解…' : '让 AI 拆解'}
                                </button>
                                <span className="ai-foot-hint">
                                    拆出来的任务会先列在下面，确认后再添加
                                </span>
                            </div>
                            {aiError ? <div className="ai-error">{aiError}</div> : null}
                        </>
                    ) : (
                        <p className="ai-hint">
                            还没配置 AI 助手：到「系统设置 → AI 助手」里选好服务商、填入 API Key
                            并测试通过，就可以用了。
                        </p>
                    )}

                    {aiDrafts.length > 0 ? (
                        <div className="ai-drafts">
                            <div className="ai-draft-list">
                                {aiDrafts.map((draft) => (
                                    <div className="ai-draft" key={draft.key}>
                                        <input
                                            type="checkbox"
                                            className="ai-draft-check"
                                            aria-label="是否添加这条任务"
                                            checked={draft.selected}
                                            onChange={(event) =>
                                                patchDraft(draft.key, {
                                                    selected: event.target.checked,
                                                })
                                            }
                                        />
                                        <input
                                            className="input ai-draft-title"
                                            value={draft.title}
                                            maxLength={200}
                                            onChange={(event) =>
                                                patchDraft(draft.key, { title: event.target.value })
                                            }
                                        />
                                        <select
                                            className="select ai-draft-priority"
                                            value={draft.priority}
                                            onChange={(event) =>
                                                patchDraft(draft.key, {
                                                    priority: event.target.value as Priority,
                                                })
                                            }
                                        >
                                            <option value="high">高</option>
                                            <option value="medium">中</option>
                                            <option value="low">低</option>
                                        </select>
                                        <input
                                            className="input date ai-draft-date"
                                            type="date"
                                            value={draft.dueDate ?? ''}
                                            onChange={(event) =>
                                                patchDraft(draft.key, {
                                                    dueDate: event.target.value || null,
                                                })
                                            }
                                        />
                                        <button
                                            className="btn ghost sm"
                                            onClick={() => removeDraft(draft.key)}
                                        >
                                            移除
                                        </button>
                                        <div className="ai-draft-extra">
                                            <input
                                                className="input"
                                                placeholder="分类"
                                                value={draft.category}
                                                maxLength={20}
                                                onChange={(event) =>
                                                    patchDraft(draft.key, {
                                                        category: event.target.value,
                                                    })
                                                }
                                            />
                                            <input
                                                className="input"
                                                placeholder="备注（可留空）"
                                                value={draft.note}
                                                maxLength={2000}
                                                onChange={(event) =>
                                                    patchDraft(draft.key, { note: event.target.value })
                                                }
                                            />
                                        </div>
                                    </div>
                                ))}
                            </div>
                            <div className="ai-draft-foot">
                                <button className="btn primary" onClick={handleAiConfirm}>
                                    添加勾选的 {aiDrafts.filter((item) => item.selected).length} 条
                                </button>
                                <button className="btn ghost" onClick={() => setAiDrafts([])}>
                                    清空草稿
                                </button>
                            </div>
                        </div>
                    ) : null}
                </div>
            ) : null}

            {/* 列表 */}
            {visibleTasks.length === 0 ? (
                <div className="panel">
                    <div className="empty-state">
                        {tasks.length === 0
                            ? '还没有任务，上面记一条试试'
                            : '当前筛选条件下没有任务'}
                    </div>
                </div>
            ) : (
                <div className="list-card">
                    {visibleTasks.map((task) => {
                        const isOverdue = !task.done && task.dueDate !== null && task.dueDate < today;
                        const isToday = !task.done && task.dueDate === today;
                        return (
                            <div key={task.id} className="list-row">
                                <button
                                    className={`todo-circle ${task.done ? 'done' : ''}`}
                                    aria-label="切换完成状态"
                                    style={{ marginTop: 3 }}
                                    onClick={() => toggleTask(task.id)}
                                >
                                    {task.done ? '✓' : ''}
                                </button>

                                <div className="row-main">
                                    {editingId === task.id ? (
                                        <div className="row-edit">
                                            <input
                                                className="input"
                                                style={{ flex: '1 1 220px' }}
                                                value={editTitle}
                                                maxLength={200}
                                                onChange={(event) => setEditTitle(event.target.value)}
                                                onKeyDown={(event) => {
                                                    if (event.key === 'Enter') {
                                                        saveEdit();
                                                    }
                                                    if (event.key === 'Escape') {
                                                        setEditingId(null);
                                                    }
                                                }}
                                            />
                                            <input
                                                className="input small"
                                                placeholder="分类"
                                                value={editCategory}
                                                maxLength={20}
                                                onChange={(event) => setEditCategory(event.target.value)}
                                            />
                                            <select
                                                className="select"
                                                value={editPriority}
                                                onChange={(event) =>
                                                    setEditPriority(event.target.value as Priority)
                                                }
                                            >
                                                <option value="high">高</option>
                                                <option value="medium">中</option>
                                                <option value="low">低</option>
                                            </select>
                                            <input
                                                className="input date"
                                                type="date"
                                                value={editDueDate}
                                                onChange={(event) => setEditDueDate(event.target.value)}
                                            />
                                            <button className="btn primary sm" onClick={saveEdit}>
                                                保存
                                            </button>
                                            <button
                                                className="btn ghost sm"
                                                onClick={() => setEditingId(null)}
                                            >
                                                取消
                                            </button>
                                            <textarea
                                                className="textarea row-edit-note"
                                                rows={2}
                                                placeholder="备注（可留空）"
                                                value={editNote}
                                                maxLength={2000}
                                                onChange={(event) => setEditNote(event.target.value)}
                                            />
                                        </div>
                                    ) : (
                                        <>
                                            <div
                                                className={`row-title ${task.done ? 'done' : ''}`}
                                            >
                                                {task.title}
                                            </div>
                                            <div className="row-meta">
                                                <span className={`pill ${PRIORITY_CLASS[task.priority]}`}>
                                                    {PRIORITY_LABEL[task.priority]}
                                                </span>
                                                <span className="tag">
                                                    {task.category || DEFAULT_CATEGORY}
                                                </span>
                                                {task.dueDate ? (
                                                    <span
                                                        className={`tag ${
                                                            isOverdue ? 'warn' : isToday ? 'ok' : ''
                                                        }`}
                                                    >
                                                        {isOverdue
                                                            ? `逾期 ${task.dueDate.slice(5)}`
                                                            : isToday
                                                              ? '今天'
                                                              : task.dueDate.slice(5)}
                                                    </span>
                                                ) : null}
                                                {task.done ? <span className="tag ok">已完成</span> : null}
                                            </div>
                                            {task.note ? (
                                                <div className="row-note">{task.note}</div>
                                            ) : null}
                                        </>
                                    )}
                                </div>

                                {editingId === task.id ? null : (
                                    <div className="row-actions">
                                        <button
                                            className="btn ghost sm"
                                            onClick={() => startEdit(task)}
                                        >
                                            编辑
                                        </button>
                                        <button
                                            className="btn ghost sm"
                                            onClick={() => setPendingDelete(task)}
                                        >
                                            删除
                                        </button>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}

            <ConfirmDialog
                open={pendingDelete !== null}
                title="删除这条任务？"
                text={pendingDelete?.title}
                onCancel={() => setPendingDelete(null)}
                onConfirm={() => {
                    if (pendingDelete) {
                        removeTask(pendingDelete.id);
                    }
                    setPendingDelete(null);
                }}
            />
        </div>
    );
}
