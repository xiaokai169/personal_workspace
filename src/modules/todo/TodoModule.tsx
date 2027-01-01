/**
 * 任务管理
 * 规则：未完成在前 → 截止日升序 → 优先级 → 创建时间倒序
 */
import { useEffect, useMemo, useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useWorkbench } from '../../store/useWorkbench';
import { DEFAULT_CATEGORY, type Priority, type Task } from '../../types';
import { todayLocal } from '../../utils/date';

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
    const [priority, setPriority] = useState<Priority>('medium');
    const [category, setCategory] = useState('');
    const [dueDate, setDueDate] = useState('');
    const [filter, setFilter] = useState<FilterKey>('all');
    const [keyword, setKeyword] = useState('');
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editTitle, setEditTitle] = useState('');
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

    /** 提交新建 */
    const handleAdd = () => {
        const ok = addTask({
            title,
            priority,
            category,
            dueDate: dueDate ? dueDate : null,
        });
        if (ok) {
            setTitle('');
            setCategory('');
            setDueDate('');
            setPriority('medium');
        }
    };

    /** 进入编辑态 */
    const startEdit = (task: Task) => {
        setEditingId(task.id);
        setEditTitle(task.title);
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
                </div>
            </div>

            {/* 新建区 */}
            <div className="form-card">
                <input
                    className="input grow"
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
                <input
                    className="input small"
                    placeholder="分类"
                    value={category}
                    maxLength={20}
                    onChange={(event) => setCategory(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                            handleAdd();
                        }
                    }}
                />
                <select
                    className="select"
                    value={priority}
                    onChange={(event) => setPriority(event.target.value as Priority)}
                >
                    <option value="high">高优先级</option>
                    <option value="medium">中优先级</option>
                    <option value="low">低优先级</option>
                </select>
                <input
                    className="input date"
                    type="date"
                    value={dueDate}
                    onChange={(event) => setDueDate(event.target.value)}
                />
                <button className="btn primary" onClick={handleAdd}>
                    添加任务
                </button>
                <input
                    className="input search"
                    style={{ width: 200 }}
                    placeholder="搜索标题 / 说明 / 分类"
                    value={keyword}
                    onChange={(event) => setKeyword(event.target.value)}
                />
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
