/**
 * 知识库检索（轻量版）
 * 个人知识库文档量不大，这里用关键词打分挑出最相关的几篇塞进提示词，
 * 不引入向量检索；等文档量上千再换向量方案
 */
import type { Note } from '../types';

export interface KbSnippet {
    noteId: string;
    title: string;
    content: string;
    score: number;
}

/** 单篇文档塞进提示词的最大字符数，避免把上下文撑爆 */
const MAX_SNIPPET_CHARS = 1500;

/**
 * 从问题里提取关键词
 * 英文/数字按单词切，中文按二元组切（整句匹配基本匹配不上，二元组更稳）
 */
function extractTerms(question: string): string[] {
    const terms = new Set<string>();
    const text = question.toLowerCase();

    for (const word of text.match(/[a-z0-9_]{2,}/g) ?? []) {
        terms.add(word);
    }

    for (const chunk of text.match(/[\u4e00-\u9fa5]+/g) ?? []) {
        if (chunk.length === 1) {
            terms.add(chunk);
            continue;
        }
        for (let index = 0; index < chunk.length - 1; index += 1) {
            terms.add(chunk.slice(index, index + 2));
        }
    }

    return Array.from(terms);
}

/** 按关键词给文档打分，返回最相关的若干篇 */
export function pickRelevantNotes(notes: Note[], question: string, limit = 4): KbSnippet[] {
    const terms = extractTerms(question);
    if (terms.length === 0) {
        return [];
    }

    const scored: KbSnippet[] = [];
    for (const note of notes) {
        const title = note.title.toLowerCase();
        const content = note.content.toLowerCase();
        const tags = note.tags.join(' ').toLowerCase();

        let score = 0;
        for (const term of terms) {
            if (title.includes(term)) {
                score += 5;
            }
            if (tags.includes(term)) {
                score += 3;
            }
            if (content.includes(term)) {
                score += 1;
            }
        }
        if (score === 0) {
            continue;
        }
        scored.push({
            noteId: note.id,
            title: note.title,
            content: note.content.slice(0, MAX_SNIPPET_CHARS),
            score,
        });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit);
}

/** 把选中的文档拼成提示词里的资料段落 */
export function buildContext(snippets: KbSnippet[]): string {
    return snippets
        .map((snippet, index) => `【资料 ${index + 1}】${snippet.title}\n${snippet.content}`)
        .join('\n\n---\n\n');
}
