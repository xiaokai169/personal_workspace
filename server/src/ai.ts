/**
 * AI 代理
 * 读取用户 settings.json 里的 AI 配置，转发到 OpenAI 兼容的 chat/completions 接口
 * 这样做的好处：API Key 只在服务器侧使用，浏览器不直接持有，也不受各家接口的跨域限制
 */
import { getDoc } from './docs.js';

export interface ChatMessage {
    role: 'system' | 'user' | 'assistant';
    content: string;
}

export type ChatResult =
    | { ok: true; content: string; model: string }
    | { ok: false; status: number; error: string };

const MAX_MESSAGES = 20;
const MAX_CONTENT_LENGTH = 40000;
/** 上游等待上限（毫秒），超时直接返回，避免请求一直挂着 */
const UPSTREAM_TIMEOUT_MS = 60000;

interface ChatCompletionResponse {
    model?: string;
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
    message?: string;
}

/** 取出用户配置的 AI 参数，缺省回落到空值 */
function readAiConfig(userId: string): {
    baseUrl: string;
    apiKey: string;
    model: string;
    temperature: number;
} {
    const doc = getDoc(userId, 'settings');
    const data = (doc.data ?? {}) as Record<string, unknown>;
    const ai = (data.ai ?? {}) as Record<string, unknown>;
    return {
        baseUrl: typeof ai.baseUrl === 'string' ? ai.baseUrl.trim() : '',
        apiKey: typeof ai.apiKey === 'string' ? ai.apiKey.trim() : '',
        model: typeof ai.model === 'string' ? ai.model.trim() : '',
        temperature: typeof ai.temperature === 'number' ? ai.temperature : 0.3,
    };
}

/** 校验消息数组，返回错误文案或 null */
function validateMessages(messages: unknown): string | null {
    if (!Array.isArray(messages) || messages.length === 0) {
        return '缺少对话内容';
    }
    if (messages.length > MAX_MESSAGES) {
        return `单次对话最多 ${MAX_MESSAGES} 条消息`;
    }
    for (const item of messages) {
        const message = item as Partial<ChatMessage>;
        if (
            !message ||
            typeof message.content !== 'string' ||
            !['system', 'user', 'assistant'].includes(String(message.role))
        ) {
            return '消息格式不正确';
        }
        if (message.content.length > MAX_CONTENT_LENGTH) {
            return '单条消息内容过长';
        }
    }
    return null;
}

export async function chat(userId: string, messages: ChatMessage[]): Promise<ChatResult> {
    const config = readAiConfig(userId);

    if (!config.apiKey) {
        return { ok: false, status: 400, error: '还没有配置 AI，请先到「系统设置 → AI 助手」填写 API Key' };
    }
    if (!config.baseUrl) {
        return { ok: false, status: 400, error: 'AI 接口地址为空，请到系统设置里补全' };
    }
    if (!/^https?:\/\//i.test(config.baseUrl)) {
        return { ok: false, status: 400, error: 'AI 接口地址要以 http:// 或 https:// 开头' };
    }
    if (!config.model) {
        return { ok: false, status: 400, error: 'AI 模型名为空，请到系统设置里补全' };
    }

    const messageError = validateMessages(messages);
    if (messageError) {
        return { ok: false, status: 400, error: messageError };
    }

    const endpoint = `${config.baseUrl.replace(/\/+$/, '')}/chat/completions`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

    try {
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${config.apiKey}`,
            },
            body: JSON.stringify({
                model: config.model,
                messages,
                temperature: config.temperature,
                stream: false,
            }),
            signal: controller.signal,
        });

        const text = await response.text();
        let payload: ChatCompletionResponse | null = null;
        try {
            payload = JSON.parse(text) as ChatCompletionResponse;
        } catch {
            payload = null;
        }

        if (!response.ok) {
            // 上游 401 不能原样透传：前端把 401 当作「登录失效」，这里统一转成 502
            if (response.status === 401 || response.status === 403) {
                return { ok: false, status: 502, error: 'AI 拒绝了请求，API Key 可能无效或余额不足' };
            }
            const detail =
                payload?.error?.message ?? payload?.message ?? text.slice(0, 200) ?? '未知错误';
            return { ok: false, status: 502, error: `AI 接口返回 ${response.status}：${detail}` };
        }

        const content = payload?.choices?.[0]?.message?.content;
        if (typeof content !== 'string' || !content.trim()) {
            return { ok: false, status: 502, error: 'AI 没有返回内容' };
        }

        return { ok: true, content, model: payload?.model ?? config.model };
    } catch (error) {
        const aborted = error instanceof Error && error.name === 'AbortError';
        return {
            ok: false,
            status: aborted ? 504 : 502,
            error: aborted
                ? 'AI 响应超时（60 秒），请稍后重试'
                : '无法连接 AI 接口，请检查地址是否正确、服务器能否访问外网',
        };
    } finally {
        clearTimeout(timer);
    }
}
