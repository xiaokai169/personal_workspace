/**
 * 今日提醒弹窗
 * 打开应用当天首次进入时弹出：逾期任务 / 今天任务 / 今天日程 / 本周目标，按紧急程度排序
 * 点条目跳到对应页面；点「知道了」或点了条目后，当天不再自动弹
 */
import { useEffect, useMemo, useState } from 'react';
import { formatTodayCn, type PageKey } from '../navigation';
import { toast } from '../store/useToast';
import { useWorkbench } from '../store/useWorkbench';
import { todayLocal } from '../utils/date';
import { getNotifyPermission, requestNotifyPermission, type NotifyPermission } from '../utils/notify';
import { buildTodayItems, type TodaySection } from '../utils/reminders';

interface TodayReminderProps {
    userId: string;
    onNavigate: (page: PageKey) => void;
}

/** 分组顺序与标题：越紧急越靠前 */
const SECTIONS: Array<{ key: TodaySection; label: string }> = [
    { key: 'overdue', label: '已逾期' },
    { key: 'task', label: '今天要做的任务' },
    { key: 'schedule', label: '今天的日程' },
    { key: 'goal', label: '本周目标' },
];

function markKey(userId: string): string {
    return `wb.todayReminder.${userId}`;
}

export function TodayReminder({ userId, onNavigate }: TodayReminderProps) {
    const ready = useWorkbench((state) => state.ready);
    const tasks = useWorkbench((state) => state.tasks);
    const schedules = useWorkbench((state) => state.schedules);
    const goals = useWorkbench((state) => state.goals);

    const [today, setToday] = useState(() => todayLocal());
    const [visible, setVisible] = useState(false);
    const [permission, setPermission] = useState<NotifyPermission>('default');

    // 每分钟刷新一次日期：应用跨零点常驻时，第二天还能正常提醒
    useEffect(() => {
        const timer = window.setInterval(() => {
            setToday(todayLocal());
        }, 60000);
        return () => {
            window.clearInterval(timer);
        };
    }, []);

    const items = useMemo(
        () => buildTodayItems(tasks, schedules, goals, today),
        [tasks, schedules, goals, today],
    );

    // 条件：数据就绪 + 今天有事 + 当天还没弹过
    useEffect(() => {
        if (!ready || !userId || items.length === 0) {
            return;
        }
        try {
            if (localStorage.getItem(markKey(userId)) === today) {
                return;
            }
        } catch {
            // localStorage 不可用时按未弹过处理
        }
        setVisible(true);
    }, [ready, userId, today, items.length]);

    // 弹窗出现时查一下系统通知权限，没开就在底部给个开启按钮
    useEffect(() => {
        if (!visible) {
            return;
        }
        void getNotifyPermission()
            .then(setPermission)
            .catch(() => undefined);
    }, [visible]);

    const close = () => {
        setVisible(false);
        try {
            localStorage.setItem(markKey(userId), today);
        } catch {
            // 记不下就下次再弹，不影响功能
        }
    };

    const handleNavigate = (page: PageKey) => {
        onNavigate(page);
        close();
    };

    const handleRequestPermission = async () => {
        const result = await requestNotifyPermission();
        setPermission(result);
        if (result === 'granted') {
            toast('已开启系统通知', 'info');
        } else {
            toast('没有拿到通知权限，可在系统 / 浏览器设置里手动允许通知', 'error');
        }
    };

    if (!visible) {
        return null;
    }

    return (
        <div className="reminder-mask" role="dialog" aria-modal="true" aria-label="今日提醒">
            <div className="reminder-card">
                <div className="reminder-head">
                    <div className="panel-title">
                        <span className="emoji">🔔</span>
                        今日提醒
                    </div>
                    <button className="btn ghost sm" onClick={close}>
                        知道了
                    </button>
                </div>
                <div className="reminder-date">{formatTodayCn(new Date())}</div>

                <div className="reminder-body">
                    {SECTIONS.map((section) => {
                        const list = items.filter((item) => item.section === section.key);
                        if (list.length === 0) {
                            return null;
                        }
                        return (
                            <div className="reminder-section" key={section.key}>
                                <div className="reminder-section-title">
                                    {section.label}
                                    <span>{list.length}</span>
                                </div>
                                {list.map((item) => (
                                    <button
                                        key={item.key}
                                        className={`reminder-item ${item.urgent ? 'urgent' : ''}`}
                                        onClick={() => handleNavigate(item.target)}
                                    >
                                        <span className="reminder-item-title">{item.title}</span>
                                        <span className="reminder-item-meta">{item.meta}</span>
                                    </button>
                                ))}
                            </div>
                        );
                    })}
                </div>

                <div className="reminder-foot">
                    {permission === 'granted' ? (
                        <span className="reminder-foot-hint">
                            系统通知已开启：日程到点前会在桌面右下角提醒你
                        </span>
                    ) : (
                        <>
                            <span className="reminder-foot-hint">
                                系统通知未开启，到点提醒收不到；开启后应用保持打开即可收到
                            </span>
                            <button
                                className="btn ghost sm"
                                onClick={() => void handleRequestPermission()}
                            >
                                开启系统通知
                            </button>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}
