/**
 * AI 拆解任务
 * 把用户口语描述的事情交给模型，拆成「标题 + 分类 / 优先级 / 截止日期 / 备注」的原子任务
 * 模型输出不可信，解析侧全部做规范化与校验，任何字段不合法就回落默认值
 */
import type { ChatMessage } from '../api/remote';
import type { Priority } from '../types';
import { isValidDateStr } from './date';

/** 模型可拆出的最多条数，超出部分丢弃 */
export const MAX_AI_TASKS = 20;
/** 用户一次输入的最大字数 */
export const MAX_INPUT_LENGTH = 2000;
const MAX_TITLE_LENGTH = 200;
const MAX_CATEGORY_LENGTH = 20;
const MAX_NOTE_LENGTH = 2000;

/** AI 拆出的一条任务（还没入库，预览时可改） */
export interface TaskSuggestion {
    title: string;
    category: string;
    priority: Priority;
    dueDate: string | null;
    note: string;
}

/** 星期文案，用于告诉模型「今天是周几」以便推算「周五前」这类日期 */
const WEEKDAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

const SYSTEM_PROMPT = `你是任务整理助手。用户会用口语描述他接下来要做的事，请把它拆成一条条「可以打勾的原子任务」。

规则：
1. 每条任务动词开头，能让用户直接判断做完没；不要把笼统的项目名当任务（如不要写「开发官网」）。
2. 属于同一件事的任务，category 用同一个简短分类名（不超过 10 个字，如「国外官网」）；看不出分类就留空字符串。
3. priority 只能是 high / medium / low；没有明确紧急信息用 medium。
4. dueDate 用 YYYY-MM-DD；只有用户明确提到时间（今天、明天、周五前、下周一、月底等）才填，按给定的「今天」推算；没提到就 null，不要编造日期。
5. note 写执行要点或依赖（如「需要先拿到视频素材」），不超过 60 字；没有就空字符串。
6. 只输出一个 JSON 数组，不要任何解释文字、不要 markdown 代码围栏。数组元素格式：
{"title":"更换国外官网视频","category":"国外官网","priority":"medium","dueDate":null,"note":"需要先拿到新视频素材"}
7. 最多拆 15 条；用户说的事情本身就是一件小事时，只拆 1 条也可以。`;

/** 由用户输入 + 今天日期（本地 YYYY-MM-DD）拼出对话消息 */
export function buildBreakdownMessages(input: string, today: string): ChatMessage[] {
    const weekday = weekdayOf(today);
    return [
        { role: 'system', content: SYSTEM_PROMPT },
        {
            role: 'user',
            content: `今天是 ${today}（${weekday}）。\n\n用户要做的事：\n${input}`,
        },
    ];
}

/** YYYY-MM-DD → 周几；非法输入返回空串 */
function weekdayOf(dateStr: string): string {
    if (!isValidDateStr(dateStr)) {
        return '';
    }
    const [year, month, day] = dateStr.split('-').map(Number);
    return WEEKDAY_CN[new Date(year, month - 1, day).getDay()] ?? '';
}

/** 从模型输出里截取 JSON 数组文本：去掉 ```json 围栏，再退化为取第一个 [ 到最后一个 ] */
function extractArrayText(raw: string): string | null {
    let text = raw.trim();
    // 去掉 markdown 代码围栏
    text = text.replace(/^```(?:json|JSON)?\s*/i, '').replace(/\s*```$/i, '').trim();
    const start = text.indexOf('[');
    const end = text.lastIndexOf(']');
    if (start === -1 || end === -1 || end <= start) {
        return null;
    }
    return text.slice(start, end + 1);
}

/** 把单个元素规范成 TaskSuggestion，非法则返回 null（标题为空的直接丢弃） */
function normalizeItem(raw: unknown): TaskSuggestion | null {
    if (raw === null || typeof raw !== 'object') {
        return null;
    }
    const item = raw as Record<string, unknown>;
    const title = String(item.title ?? '').trim().slice(0, MAX_TITLE_LENGTH);
    if (!title) {
        return null;
    }
    const priorityRaw = String(item.priority ?? '').trim().toLowerCase();
    const priority: Priority =
        priorityRaw === 'high' || priorityRaw === 'medium' || priorityRaw === 'low'
            ? priorityRaw
            : 'medium';
    const dueDateRaw = String(item.dueDate ?? item.due_date ?? '').trim().slice(0, 10);
    const dueDate = isValidDateStr(dueDateRaw) ? dueDateRaw : null;
    return {
        title,
        category: String(item.category ?? '').trim().slice(0, MAX_CATEGORY_LENGTH),
        priority,
        dueDate,
        note: String(item.note ?? '').trim().slice(0, MAX_NOTE_LENGTH),
    };
}

/**
 * 解析模型输出
 * 兼容：纯 JSON 数组、```json 围栏、前后带解释文字、{ tasks: [...] } 包裹
 * 解析不出来返回空数组
 */
export function parseBreakdown(raw: string): TaskSuggestion[] {
    if (!raw || typeof raw !== 'string') {
        return [];
    }
    const source = raw.trim();

    const candidates: unknown[] = [];
    // 直接整体解析（可能带围栏，先剥围栏）
    const stripped = source.replace(/^```(?:json|JSON)?\s*/i, '').replace(/\s*```$/i, '').trim();
    try {
        candidates.push(JSON.parse(stripped));
    } catch {
        // 忽略，走文本截取
    }
    // 退化：从第一个 [ 截到最后一个 ]
    if (candidates.length === 0) {
        const sliced = extractArrayText(source);
        if (sliced) {
            try {
                candidates.push(JSON.parse(sliced));
            } catch {
                // 解析失败按空处理
            }
        }
    }

    const result: TaskSuggestion[] = [];
    for (const candidate of candidates) {
        let list: unknown = candidate;
        // 兼容 { tasks: [...] } 包裹
        if (list !== null && typeof list === 'object' && !Array.isArray(list)) {
            const obj = list as Record<string, unknown>;
            list = obj.tasks ?? obj.items ?? obj.data ?? null;
        }
        if (!Array.isArray(list)) {
            continue;
        }
        for (const item of list) {
            const normalized = normalizeItem(item);
            if (normalized) {
                result.push(normalized);
            }
            if (result.length >= MAX_AI_TASKS) {
                return result;
            }
        }
        break;
    }
    return result;
}
