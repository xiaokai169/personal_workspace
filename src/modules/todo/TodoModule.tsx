/**
 * 任务管理
 * 规则：未完成在前 → 截止日升序 → 优先级 → 创建时间倒序
 */
import { useEffect, useMemo, useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useWorkbench } from '../../store/useWorkbench';
import { DEFAULT_CATEGORY, type Priority, type Task } from '../../types';
import { addDays, todayLocal } from '../../utils/date';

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
