/**
 * 日程安排
 * 每条日程 = 标题 + 日期 + 时间，仪表盘的「今日日程」就是从这里取当天数据
 */
import { useEffect, useMemo, useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useWorkbench } from '../../store/useWorkbench';
import type { Schedule } from '../../types';
import { todayLocal } from '../../utils/date';

type FilterKey = 'all' | 'today' | 'future' | 'done';

const FILTER_LIST: Array<{ key: FilterKey; label: string }> = [
    { key: 'all', label: '全部' },
    { key: 'today', label: '今天' },
    { key: 'future', label: '未来' },
    { key: 'done', label: '已完成' },
];

/** 当前时间的 HH:mm */
function currentTimeStr(): string {
    const now = new Date();
    const pad = (value: number): string => (value < 10 ? `0${value}` : String(value));
    return `${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

export function SchedulesModule() {
    const schedules = useWorkbench((state) => state.schedules);
    const addSchedule = useWorkbench((state) => state.addSchedule);
    const toggleSchedule = useWorkbench((state) => state.toggleSchedule);
    const removeSchedule = useWorkbench((state) => state.removeSchedule);

    const [title, setTitle] = useState('');
    const [date, setDate] = useState(todayLocal());
    const [time, setTime] = useState(currentTimeStr());
    const [filter, setFilter] = useState<FilterKey>('all');
    const [pendingDelete, setPendingDelete] = useState<Schedule | null>(null);

    const [today, setToday] = useState(todayLocal());
    useEffect(() => {
        const timer = window.setInterval(() => {
            setToday(todayLocal());
        }, 60000);
        return () => {
            window.clearInterval(timer);
        };
    }, []);

    const visible = useMemo(() => {
        const list = schedules.filter((item) => {
            if (filter === 'today') {
                return item.date === today;
            }
            if (filter === 'future') {
                return !item.done && item.date > today;
            }
            if (filter === 'done') {
                return item.done;
            }
            return true;
        });
        return [...list].sort((a, b) => {
            if (a.done !== b.done) {
                return a.done ? 1 : -1;
            }
            const keyA = `${a.date} ${a.time}`;
            const keyB = `${b.date} ${b.time}`;
            return keyA < keyB ? -1 : 1;
        });
    }, [schedules, filter, today]);

    /** 提交新建 */
    const handleAdd = () => {
        const ok = addSchedule({ title, date, time });
        if (ok) {
            setTitle('');
        }
    };

    return (
        <div className="module-page">
            <div className="page-head">
                <h1 className="page-title">日程安排</h1>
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

            <div className="form-card">
                <input
                    className="input grow"
                    placeholder="这段时间要做什么？例如：客户需求沟通"
                    value={title}
                    maxLength={100}
                    onChange={(event) => setTitle(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                            handleAdd();
                        }
                    }}
                />
                <input
                    className="input date"
                    type="date"
                    value={date}
                    onChange={(event) => setDate(event.target.value)}
                />
                <input
                    className="input time"
                    type="time"
                    value={time}
                    onChange={(event) => setTime(event.target.value)}
                />
                <button className="btn primary" onClick={handleAdd}>
                    添加日程
                </button>
            </div>

            {visible.length === 0 ? (
                <div className="panel">
                    <div className="empty-state">
                        {schedules.length === 0 ? '还没有日程，上面加一条试试' : '当前筛选条件下没有日程'}
                    </div>
                </div>
            ) : (
                <div className="list-card">
                    {visible.map((item) => (
                        <div key={item.id} className="list-row">
                            <button
                                className={`todo-circle ${item.done ? 'done' : ''}`}
                                aria-label="切换完成状态"
                                style={{ marginTop: 3 }}
                                onClick={() => toggleSchedule(item.id)}
                            >
                                {item.done ? '✓' : ''}
                            </button>
                            <div className="row-main">
                                <div className={`row-title ${item.done ? 'done' : ''}`}>
                                    {item.title}
                                </div>
                                <div className="row-meta">
                                    <span className={`tag ${item.date === today ? 'ok' : ''}`}>
                                        {item.date === today ? '今天' : item.date}
                                    </span>
                                    <span className="tag">{item.time}</span>
                                </div>
                            </div>
                            <div className="row-actions">
                                <button
                                    className="btn ghost sm"
                                    onClick={() => setPendingDelete(item)}
                                >
                                    删除
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            <ConfirmDialog
                open={pendingDelete !== null}
                title="删除这条日程？"
                text={pendingDelete ? `${pendingDelete.date} ${pendingDelete.time} · ${pendingDelete.title}` : undefined}
                onCancel={() => setPendingDelete(null)}
                onConfirm={() => {
                    if (pendingDelete) {
                        removeSchedule(pendingDelete.id);
                    }
                    setPendingDelete(null);
                }}
            />
        </div>
    );
}
