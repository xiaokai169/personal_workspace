/**
 * 文档资料（笔记）
 * 左列表 + 右编辑器，Markdown 预览走 marked + DOMPurify
 */
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { useEffect, useMemo, useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useWorkbench } from '../../store/useWorkbench';
import { toast } from '../../store/useToast';
import type { Note } from '../../types';
import { formatDateTime } from '../../utils/date';

const MAX_TAGS = 10;
const MAX_TAG_LENGTH = 20;
const UNTITLED = '未命名笔记';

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
    const addNote = useWorkbench((state) => state.addNote);
    const updateNote = useWorkbench((state) => state.updateNote);
    const removeNote = useWorkbench((state) => state.removeNote);

    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [previewMode, setPreviewMode] = useState(false);
    const [keyword, setKeyword] = useState('');
    const [titleInput, setTitleInput] = useState('');
    const [tagsInput, setTagsInput] = useState('');
    const [pendingDelete, setPendingDelete] = useState<Note | null>(null);

    /** 过滤 + 排序：置顶优先 → 最近更新在前 */
    const visibleNotes = useMemo(() => {
        const kw = keyword.trim().toLowerCase();
        const filtered = notes.filter((note) => {
            if (!kw) {
                return true;
            }
            return (
                note.title.toLowerCase().includes(kw) ||
                note.content.toLowerCase().includes(kw) ||
                note.tags.some((tag) => tag.toLowerCase().includes(kw))
            );
        });
        return [...filtered].sort((a, b) => {
            if (a.pinned !== b.pinned) {
                return a.pinned ? -1 : 1;
            }
            return a.updatedAt < b.updatedAt ? 1 : -1;
        });
    }, [notes, keyword]);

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

    // 切换笔记时把标题、标签同步到本地输入框
    const selectedNoteId = selectedNote?.id ?? null;
    useEffect(() => {
        if (!selectedNote) {
            setTitleInput('');
            setTagsInput('');
            return;
        }
        setTitleInput(selectedNote.title === UNTITLED ? '' : selectedNote.title);
        setTagsInput(selectedNote.tags.join(', '));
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

    /** 新建并选中 */
    const handleAdd = () => {
        const id = addNote();
        setSelectedId(id);
        setPreviewMode(false);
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

    return (
        <div className="module-page">
            <div className="page-head">
                <h1 className="page-title">文档资料</h1>
                <span className="panel-sub">共 {notes.length} 篇笔记</span>
            </div>

            <div className="notes-wrap">
                {/* 左侧列表 */}
                <div className="notes-side">
                    <div className="notes-side-top">
                        <input
                            className="input"
                            placeholder="搜索标题、内容、标签"
                            value={keyword}
                            onChange={(event) => setKeyword(event.target.value)}
                        />
                        <button className="btn primary" onClick={handleAdd}>
                            新建
                        </button>
                    </div>
                    <div className="note-list">
                        {visibleNotes.length === 0 ? (
                            <div className="panel">
                                <div className="empty-state">
                                    {notes.length === 0 ? '还没有笔记，点新建记一条' : '没有匹配的笔记'}
                                </div>
                            </div>
                        ) : (
                            visibleNotes.map((note) => (
                                <div
                                    key={note.id}
                                    className={`note-card ${note.id === selectedId ? 'active' : ''}`}
                                    onClick={() => setSelectedId(note.id)}
                                >
                                    <div className="note-card-title">
                                        {note.pinned ? '★ ' : ''}
                                        {note.title}
                                    </div>
                                    <div className="note-card-meta">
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

                {/* 右侧编辑器 */}
                {selectedNote ? (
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
                                    <div className="empty-state">这条笔记还没有内容</div>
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
                        <div className="empty-state">左侧选一条笔记，或新建一条</div>
                    </div>
                )}
            </div>

            <ConfirmDialog
                open={pendingDelete !== null}
                title="删除这条笔记？"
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
