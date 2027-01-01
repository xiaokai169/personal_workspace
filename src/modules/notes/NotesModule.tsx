/**
 * 知识库
 * 左栏：目录筛选 + 搜索 + 文档列表
 * 右栏：编辑器（Markdown 预览）/ AI 问答
 * 预览走 marked + DOMPurify
 */
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { useEffect, useMemo, useState } from 'react';
import { ApiFailure, apiAiChat, type ChatMessage } from '../../api/remote';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useWorkbench } from '../../store/useWorkbench';
import { toast } from '../../store/useToast';
import type { Note } from '../../types';
import { formatDateTime } from '../../utils/date';
import { buildContext, pickRelevantNotes, type KbSnippet } from '../../utils/kbSearch';

const MAX_TAGS = 10;
const MAX_TAG_LENGTH = 20;
const UNTITLED = '未命名笔记';

/** AI 问答的系统提示词：限定只依据检索到的知识库资料作答 */
const KB_SYSTEM_PROMPT = `你是用户个人知识库的问答助手，请遵守以下规则：
1. 只依据「资料」里的内容回答，不要使用资料之外的知识编造。
2. 资料里没有相关内容时，直接回答「知识库里没有找到相关内容」，并说明可以补充哪类资料。
3. 用中文回答，条理清晰，必要时分点说明。
4. 引用了某份资料时，在句末标注编号，例如【资料 1】。`;

/** 解析标签输入：支持逗号、中文逗号、空格分隔，自动去重与截断 */
function parseTags(input: string): { tags: string[]; overflow: boolean } {
    const parts = input
        .split(/[,，\s]+/)
        .map((item) => item.trim())
        .filter(Boolean);
    const seen = new Set<string>();
    const tags: string[] = [];
    let overflow = false;
    for (const part of parts) {
        const tag = part.slice(0, MAX_TAG_LENGTH);
        if (seen.has(tag)) {
            continue;
        }
        if (tags.length >= MAX_TAGS) {
            overflow = true;
            break;
        }
        seen.add(tag);
        tags.push(tag);
    }
    return { tags, overflow };
}

export function NotesModule() {
    const notes = useWorkbench((state) => state.notes);
    const settings = useWorkbench((state) => state.settings);
    const addNote = useWorkbench((state) => state.addNote);
    const updateNote = useWorkbench((state) => state.updateNote);
    const removeNote = useWorkbench((state) => state.removeNote);

    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [previewMode, setPreviewMode] = useState(false);
    const [keyword, setKeyword] = useState('');
    /** null = 全部；空串 = 未归类；其余为具体目录名 */
    const [folderFilter, setFolderFilter] = useState<string | null>(null);
    const [titleInput, setTitleInput] = useState('');
    const [tagsInput, setTagsInput] = useState('');
    const [folderInput, setFolderInput] = useState('');
    const [pendingDelete, setPendingDelete] = useState<Note | null>(null);

    /* AI 问答 */
    const [aiOpen, setAiOpen] = useState(false);
    const [question, setQuestion] = useState('');
    const [asking, setAsking] = useState(false);
    const [answer, setAnswer] = useState('');
    const [sources, setSources] = useState<KbSnippet[]>([]);

    const aiReady = settings.ai.apiKey.trim().length > 0;

    /** 已使用过的目录（去重排序） */
    const folders = useMemo(() => {
        const set = new Set<string>();
        for (const note of notes) {
            if (note.folder) {
                set.add(note.folder);
            }
        }
        return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
    }, [notes]);

    /** 过滤 + 排序：置顶优先 → 最近更新在前 */
    const visibleNotes = useMemo(() => {
        const kw = keyword.trim().toLowerCase();
        const filtered = notes.filter((note) => {
            if (folderFilter !== null && note.folder !== folderFilter) {
                return false;
            }
            if (!kw) {
                return true;
            }
            return (
                note.title.toLowerCase().includes(kw) ||
                note.content.toLowerCase().includes(kw) ||
                note.tags.some((tag) => tag.toLowerCase().includes(kw)) ||
                note.folder.toLowerCase().includes(kw)
            );
        });
        return [...filtered].sort((a, b) => {
            if (a.pinned !== b.pinned) {
                return a.pinned ? -1 : 1;
            }
            return a.updatedAt < b.updatedAt ? 1 : -1;
        });
    }, [notes, keyword, folderFilter]);

    const selectedNote = useMemo(
        () => notes.find((note) => note.id === selectedId) ?? null,
        [notes, selectedId],
    );

    // 选中项失效（被删除 / 首次进入）时自动选列表第一项
    useEffect(() => {
        if (selectedId !== null && notes.some((note) => note.id === selectedId)) {
            return;
        }
        setSelectedId(visibleNotes.length > 0 ? visibleNotes[0].id : null);
    }, [notes, visibleNotes, selectedId]);

    // 切换笔记时把标题、标签、目录同步到本地输入框
    const selectedNoteId = selectedNote?.id ?? null;
    useEffect(() => {
        if (!selectedNote) {
            setTitleInput('');
            setTagsInput('');
            setFolderInput('');
            return;
        }
        setTitleInput(selectedNote.title === UNTITLED ? '' : selectedNote.title);
        setTagsInput(selectedNote.tags.join(', '));
        setFolderInput(selectedNote.folder);
        // 只在切换笔记时同步，避免输入过程中被回写
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedNoteId]);

    /** 预览 HTML：先解析再净化 */
    const previewHtml = useMemo(() => {
        const source = selectedNote?.content ?? '';
        if (!source.trim()) {
            return '';
        }
        const raw = marked.parse(source, { async: false }) as string;
        return DOMPurify.sanitize(raw, {
            FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe', 'script'],
            FORBID_ATTR: ['style', 'onerror', 'onload', 'onclick'],
        });
    }, [selectedNote?.content]);

    /** 新建并选中；当前正筛选某个目录时，新文档直接归到该目录 */
    const handleAdd = () => {
        const id = addNote();
        if (folderFilter) {
            updateNote(id, { folder: folderFilter });
        }
        setSelectedId(id);
        setPreviewMode(false);
        setAiOpen(false);
        setKeyword('');
    };

    /** 提交标题（失焦 / 回车时） */
    const commitTitle = () => {
        if (!selectedNote) {
            return;
        }
        const next = titleInput.trim().slice(0, 100);
        const current = selectedNote.title;
        if ((next === '' && current === UNTITLED) || next === current) {
            return;
        }
        updateNote(selectedNote.id, { title: next });
    };

    /** 提交标签（失焦时） */
    const commitTags = () => {
        if (!selectedNote) {
            return;
        }
        const { tags, overflow } = parseTags(tagsInput);
        if (overflow) {
            toast(`标签最多 ${MAX_TAGS} 个，多余的已忽略`, 'info');
        }
        const same =
            tags.length === selectedNote.tags.length &&
            tags.every((tag, index) => tag === selectedNote.tags[index]);
        if (!same) {
            updateNote(selectedNote.id, { tags });
        }
    };

    /** 提交目录（失焦时） */
    const commitFolder = () => {
        if (!selectedNote) {
            return;
        }
        const next = folderInput.trim().slice(0, 60);
        if (next !== selectedNote.folder) {
            updateNote(selectedNote.id, { folder: next });
        }
    };

    /** 向 AI 提问：先检索相关文档，再把资料和问题一起发给模型 */
    const handleAsk = async () => {
        const text = question.trim();
        if (!text || asking) {
            return;
        }
        setAnswer('');
        setSources([]);
        setAsking(true);
        try {
            const snippets = pickRelevantNotes(notes, text, 4);
            setSources(snippets);

            const messages: ChatMessage[] = [
                { role: 'system', content: KB_SYSTEM_PROMPT },
                {
                    role: 'user',
                    content:
                        snippets.length > 0
                            ? `以下是我的知识库资料：\n\n${buildContext(snippets)}\n\n我的问题：${text}`
                            : `我的知识库里没有检索到与这个问题相关的资料。\n\n我的问题：${text}`,
                },
            ];
            const result = await apiAiChat(messages);
            setAnswer(result.content.trim());
        } catch (error) {
            const message = error instanceof ApiFailure ? error.message : '请求失败，请稍后重试';
            setAnswer(`⚠️ ${message}`);
        } finally {
            setAsking(false);
        }
    };

    return (
        <div className="module-page">
            <div className="page-head">
                <h1 className="page-title">知识库</h1>
                <span className="panel-sub">共 {notes.length} 篇文档</span>
            </div>

            <div className="notes-wrap">
                {/* 左侧列表 */}
                <div className="notes-side">
                    <div className="notes-side-top">
                        <input
                            className="input"
                            placeholder="搜索标题、内容、标签、目录"
                            value={keyword}
                            onChange={(event) => setKeyword(event.target.value)}
                        />
                        <button className="btn primary" onClick={handleAdd}>
                            新建
                        </button>
                    </div>

                    {/* 目录筛选 */}
                    <div className="kb-folders">
                        <button
                            className={`filter-chip ${folderFilter === null ? 'active' : ''}`}
                            onClick={() => setFolderFilter(null)}
                        >
                            全部
                        </button>
                        {folders.map((folder) => (
                            <button
                                key={folder}
                                className={`filter-chip ${folderFilter === folder ? 'active' : ''}`}
                                onClick={() =>
                                    setFolderFilter(folderFilter === folder ? null : folder)
                                }
                            >
                                {folder}
                            </button>
                        ))}
                        <button
                            className={`filter-chip ${folderFilter === '' ? 'active' : ''}`}
                            onClick={() => setFolderFilter(folderFilter === '' ? null : '')}
                        >
                            未归类
                        </button>
                    </div>

                    <div className="note-list">
                        {visibleNotes.length === 0 ? (
                            <div className="panel">
                                <div className="empty-state">
                                    {notes.length === 0
                                        ? '还没有文档，点新建写一篇'
                                        : '没有匹配的文档'}
                                </div>
                            </div>
                        ) : (
                            visibleNotes.map((note) => (
                                <div
                                    key={note.id}
                                    className={`note-card ${note.id === selectedId ? 'active' : ''}`}
                                    onClick={() => {
                                        setSelectedId(note.id);
                                        setAiOpen(false);
                                    }}
                                >
                                    <div className="note-card-title">
                                        {note.pinned ? '★ ' : ''}
                                        {note.title}
                                    </div>
                                    <div className="note-card-meta">
                                        {note.folder ? `${note.folder} · ` : ''}
                                        {formatDateTime(note.updatedAt)}
                                    </div>
                                    {note.tags.length > 0 ? (
                                        <div className="note-card-tags">
                                            {note.tags.map((tag) => (
                                                <span key={tag} className="tag">
                                                    {tag}
                                                </span>
                                            ))}
                                        </div>
                                    ) : null}
                                </div>
                            ))
                        )}
                    </div>
                </div>

                {/* 右侧：AI 问答面板 */}
                {aiOpen ? (
                    <div className="notes-main kb-ai-panel">
                        <div className="note-head">
                            <div className="panel-title">
                                <span className="emoji">🤖</span>
                                AI 问答
                            </div>
                            <button className="btn ghost sm" onClick={() => setAiOpen(false)}>
                                返回文档
                            </button>
                        </div>

                        <div className="kb-ai-body">
                            <textarea
                                className="kb-ai-input"
                                placeholder="问点什么，例如：我之前记过哪些关于部署的笔记？"
                                value={question}
                                onChange={(event) => setQuestion(event.target.value)}
                                onKeyDown={(event) => {
                                    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                                        event.preventDefault();
                                        void handleAsk();
                                    }
                                }}
                            />
                            <div className="kb-ai-actions">
                                <button
                                    className="btn primary"
                                    disabled={asking || !question.trim()}
                                    onClick={() => void handleAsk()}
                                >
                                    {asking ? '思考中…' : '提问'}
                                </button>
                                <span className="setting-hint">
                                    {aiReady
                                        ? `模型 ${settings.ai.model} · 会先检索知识库再回答`
                                        : '还没配置 AI，请到「系统设置 → AI 助手」填 API Key'}
                                </span>
                            </div>

                            {answer ? <div className="kb-ai-answer">{answer}</div> : null}

                            {sources.length > 0 ? (
                                <div className="kb-ai-sources">
                                    <div className="setting-label">参考资料</div>
                                    {sources.map((snippet) => (
                                        <button
                                            key={snippet.noteId}
                                            className="kb-ai-source"
                                            onClick={() => {
                                                setSelectedId(snippet.noteId);
                                                setAiOpen(false);
                                            }}
                                        >
                                            📄 {snippet.title}
                                        </button>
                                    ))}
                                </div>
                            ) : null}
                        </div>
                    </div>
                ) : selectedNote ? (
                    /* 右侧：编辑器 */
                    <div className="notes-main">
                        <div className="note-head">
                            <input
                                className="input title"
                                placeholder={UNTITLED}
                                value={titleInput}
                                maxLength={100}
                                onChange={(event) => setTitleInput(event.target.value)}
                                onBlur={commitTitle}
                                onKeyDown={(event) => {
                                    if (event.key === 'Enter') {
                                        event.currentTarget.blur();
                                    }
                                }}
                            />
                            <button className="btn ghost sm" onClick={() => setAiOpen(true)}>
                                🤖 AI 问答
                            </button>
                            <button
                                className="btn ghost sm"
                                onClick={() =>
                                    updateNote(selectedNote.id, { pinned: !selectedNote.pinned })
                                }
                            >
                                {selectedNote.pinned ? '取消置顶' : '置顶'}
                            </button>
                            <button
                                className="btn ghost sm"
                                onClick={() => setPendingDelete(selectedNote)}
                            >
                                删除
                            </button>
                        </div>

                        <div className="note-toolbar">
                            <input
                                className="input folder"
                                placeholder="目录，如 技术/前端"
                                value={folderInput}
                                onChange={(event) => setFolderInput(event.target.value)}
                                onBlur={commitFolder}
                            />
                            <input
                                className="input tags"
                                placeholder="标签，用逗号或空格分隔，最多 10 个"
                                value={tagsInput}
                                onChange={(event) => setTagsInput(event.target.value)}
                                onBlur={commitTags}
                            />
                            <button
                                className={`filter-chip ${previewMode ? '' : 'active'}`}
                                onClick={() => setPreviewMode(false)}
                            >
                                编辑
                            </button>
                            <button
                                className={`filter-chip ${previewMode ? 'active' : ''}`}
                                onClick={() => {
                                    commitTitle();
                                    commitTags();
                                    commitFolder();
                                    setPreviewMode(true);
                                }}
                            >
                                预览
                            </button>
                        </div>

                        <div className="note-body">
                            {previewMode ? (
                                previewHtml ? (
                                    <div
                                        className="markdown-body"
                                        dangerouslySetInnerHTML={{ __html: previewHtml }}
                                    />
                                ) : (
                                    <div className="empty-state">这篇文档还没有内容</div>
                                )
                            ) : (
                                <textarea
                                    className="note-textarea"
                                    placeholder="支持 Markdown：# 标题、**加粗**、- 列表、`代码块`"
                                    value={selectedNote.content}
                                    onChange={(event) =>
                                        updateNote(selectedNote.id, { content: event.target.value })
                                    }
                                />
                            )}
                        </div>
                    </div>
                ) : (
                    <div className="notes-main">
                        <div className="empty-state">左侧选一篇文档，或新建一篇</div>
                    </div>
                )}
            </div>

            <ConfirmDialog
                open={pendingDelete !== null}
                title="删除这篇文档？"
                text={pendingDelete?.title}
                onCancel={() => setPendingDelete(null)}
                onConfirm={() => {
                    if (pendingDelete) {
                        removeNote(pendingDelete.id);
                    }
                    setPendingDelete(null);
                }}
            />
        </div>
    );
}
