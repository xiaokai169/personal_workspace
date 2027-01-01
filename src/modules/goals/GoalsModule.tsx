/**
 * 工作计划（周目标）
 * 每条目标归属到创建当周，按周分组展示；仪表盘「本周目标」取本周那组
 */
import { useMemo, useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useWorkbench } from '../../store/useWorkbench';
import type { Goal } from '../../types';
import { mondayOf, todayLocal } from '../../utils/date';

export function GoalsModule() {
    const goals = useWorkbench((state) => state.goals);
    const addGoal = useWorkbench((state) => state.addGoal);
    const toggleGoal = useWorkbench((state) => state.toggleGoal);
    const removeGoal = useWorkbench((state) => state.removeGoal);

    const [title, setTitle] = useState('');
    const [pendingDelete, setPendingDelete] = useState<Goal | null>(null);

    const weekStart = mondayOf(todayLocal());

    /** 按周分组，本周在前，历史周按时间倒序 */
    const groups = useMemo(() => {
        const map = new Map<string, Goal[]>();
        for (const goal of goals) {
            const list = map.get(goal.weekStart) ?? [];
            list.push(goal);
            map.set(goal.weekStart, list);
        }
        return Array.from(map.entries())
            .map(([week, list]) => ({
                week,
                isCurrent: week === weekStart,
                list: [...list].sort((a, b) => {
                    if (a.done !== b.done) {
                        return a.done ? 1 : -1;
                    }
                    return a.createdAt < b.createdAt ? -1 : 1;
                }),
            }))
            .sort((a, b) => (a.week < b.week ? 1 : -1));
    }, [goals, weekStart]);

    const currentWeek = groups.find((group) => group.isCurrent);
    const total = currentWeek?.list.length ?? 0;
    const done = currentWeek?.list.filter((goal) => goal.done).length ?? 0;
    const rate = total === 0 ? 0 : Math.round((done / total) * 100);

    /** 提交新建 */
    const handleAdd = () => {
        const ok = addGoal({ title });
        if (ok) {
            setTitle('');
        }
    };

    return (
        <div className="module-page">
            <div className="page-head">
                <h1 className="page-title">工作计划</h1>
                <div className="tagline">
                    本周 {done} / {total} 项 · 完成率 {rate}%
                </div>
            </div>

            <div className="form-card">
                <input
                    className="input grow"
                    placeholder="本周要达成什么？例如：完成项目方案"
                    value={title}
                    maxLength={100}
                    onChange={(event) => setTitle(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                            handleAdd();
                        }
                    }}
                />
                <button className="btn primary" onClick={handleAdd}>
                    添加目标
                </button>
            </div>

            {groups.length === 0 ? (
                <div className="panel">
                    <div className="empty-state">还没有目标，上面立一个试试</div>
                </div>
            ) : (
                groups.map((group) => {
                    const groupDone = group.list.filter((goal) => goal.done).length;
                    return (
                        <div key={group.week} className="panel">
                            <div className="panel-head">
                                <div className="panel-title">
                                    <span className="emoji">{group.isCurrent ? '⭐' : '📁'}</span>
                                    {group.isCurrent ? '本周目标' : `${group.week} 那一周`}
                                </div>
                                <span className="panel-sub">
                                    {groupDone} / {group.list.length} 已完成
                                </span>
                            </div>
                            {group.list.map((goal) => (
                                <div key={goal.id} className="goal-line">
                                    <button
                                        className={`goal-check ${goal.done ? 'done' : ''}`}
                                        aria-label="切换目标完成状态"
                                        onClick={() => toggleGoal(goal.id)}
                                    >
                                        {goal.done ? '✓' : ''}
                                    </button>
                                    <span className={`line-title ${goal.done ? 'done' : ''}`}>
                                        {goal.title}
                                    </span>
                                    <button
                                        className="btn ghost sm"
                                        onClick={() => setPendingDelete(goal)}
                                    >
                                        删除
                                    </button>
                                </div>
                            ))}
                        </div>
                    );
                })
            )}

            <ConfirmDialog
                open={pendingDelete !== null}
                title="删除这个目标？"
                text={pendingDelete?.title}
                onCancel={() => setPendingDelete(null)}
                onConfirm={() => {
                    if (pendingDelete) {
                        removeGoal(pendingDelete.id);
                    }
                    setPendingDelete(null);
                }}
            />
        </div>
    );
}
