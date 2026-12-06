'use client';
import { formatDateTime, type DocComment } from '@cohivra/shared';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { useEffect, useRef, useState } from 'react';

/** Who is writing the comments. Without one, the comments can be read but not added to. */
export interface Commenter { id: string; name: string }
export interface Picked { from: number; to: number; quote: string }

const isComment = (m: { type: { name: string } }) => m.type.name === 'comment';

/** The highlighted words of one comment, from the first mark to the last. */
export function rangeOf(editor: Editor, id: string) {
  let from = -1;
  let to = -1;
  editor.state.doc.descendants((node, pos) => {
    if (node.isText && node.marks.some((m) => isComment(m) && m.attrs.id === id)) {
      if (from < 0) from = pos;
      to = pos + node.nodeSize;
    }
  });
  return from < 0 ? null : { from, to };
}

/** Marks and unmarks go straight to the page, so they work while the document is read-only. */
export function highlight(editor: Editor, from: number, to: number, id: string) {
  editor.view.dispatch(editor.state.tr.addMark(from, to, editor.schema.marks.comment.create({ id })));
}
export function unhighlight(editor: Editor, id: string) {
  const tr = editor.state.tr;
  editor.state.doc.descendants((node, pos) => {
    if (!node.isText) return;
    for (const m of node.marks) if (isComment(m) && m.attrs.id === id) tr.removeMark(pos, pos + node.nodeSize, m);
  });
  if (tr.docChanged) editor.view.dispatch(tr);
}

/** Where each comment starts in the text, and which ones the cursor is on. */
function useAnchors(editor: Editor) {
  return useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const at: Record<string, number> = {};
      e.state.doc.descendants((node, pos) => {
        if (node.isText) for (const m of node.marks) if (isComment(m) && !(String(m.attrs.id) in at)) at[String(m.attrs.id)] = pos;
      });
      const { $from } = e.state.selection;
      const active = [...$from.marks(), ...($from.nodeAfter?.marks ?? [])].filter(isComment).map((m) => String(m.attrs.id));
      return { at, active };
    },
  });
}

/** While a comment is being written, the words it is about stay tinted even though the box has the focus. */
function usePending(editor: Editor, picked: Picked | null) {
  useEffect(() => {
    const registry = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
    const Tint = (window as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
    if (!picked || !registry || !Tint) return;
    try {
      const start = editor.view.domAtPos(picked.from);
      const end = editor.view.domAtPos(picked.to);
      const range = document.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      registry.set('ce-pending', new Tint(range));
    } catch { return; }
    return () => { registry.delete('ce-pending'); };
  }, [editor, picked]);
}

/** The small "Comment" button that appears beside highlighted words. */
export function CommentButton({ editor, onPick }: { editor: Editor; onPick: (picked: Picked) => void }) {
  const [, tick] = useState(0);
  const range = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const { from, to, empty } = e.state.selection;
      return !empty && e.state.doc.textBetween(from, to, ' ').trim() ? { from, to } : null;
    },
  });
  // The button follows the words when the page scrolls or the window changes.
  useEffect(() => {
    const again = () => tick((n) => n + 1);
    const scroller = editor.view.dom.closest('.ce-scroll');
    scroller?.addEventListener('scroll', again, { passive: true });
    window.addEventListener('resize', again);
    return () => { scroller?.removeEventListener('scroll', again); window.removeEventListener('resize', again); };
  }, [editor]);
  if (!range) return null;
  let spot: { top: number; left: number };
  try {
    const end = editor.view.coordsAtPos(range.to, -1);
    const start = editor.view.coordsAtPos(range.from, 1);
    const box = editor.view.dom.closest('.ce-scroll')?.getBoundingClientRect();
    if (box && (end.bottom < box.top || start.top > box.bottom)) return null;
    // Like Google Docs, the button waits in the page margin beside the words, so it never covers them. A narrow page has no room, so it goes above.
    const page = editor.view.dom.closest('.ce-page')?.getBoundingClientRect();
    const text = editor.view.dom.getBoundingClientRect();
    const room = page ? page.right - text.right : 0;
    spot = room >= 56
      ? { top: end.top - 6, left: page!.right - room / 2 - 18 }
      : { top: Math.max(box?.top ?? 0, start.top) - 42, left: Math.min(end.right + 8, window.innerWidth - 60) };
  } catch { return null; }
  return (
    <button type="button" className="ce-btn ce-primary ce-addcomment" title="Comment on the selected words" aria-label="Comment on the selected words" style={{ top: Math.max(8, spot.top), left: Math.max(8, spot.left) }}
      // Pressing the button must not take the selection away from the words.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onPick({ ...range, quote: editor.state.doc.textBetween(range.from, range.to, ' ').trim().slice(0, 160) })}>
      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4zM8 9h8M8 12h5" /></svg>
    </button>
  );
}

interface PanelProps {
  editor: Editor;
  comments: DocComment[];
  composing: Picked | null;
  me?: Commenter;
  onAdd: (body: string) => void;
  onCancel: () => void;
  onReply: (id: string, body: string) => void;
  onResolve: (id: string) => void;
  onDelete: (id: string) => void;
}

/** The comments beside the page, in the order of the words they are about. */
export function CommentPanel({ editor, comments, composing, me, onAdd, onCancel, onReply, onResolve, onDelete }: PanelProps) {
  const { at, active } = useAnchors(editor);
  usePending(editor, composing);
  const box = useRef<HTMLElement>(null);
  const open = comments.filter((c) => !c.resolved).sort((a, b) => (at[a.id] ?? Infinity) - (at[b.id] ?? Infinity));
  const done = comments.filter((c) => c.resolved);
  const first = active.find((id) => open.some((c) => c.id === id));
  // Clicking highlighted words brings its comment into view.
  useEffect(() => {
    if (first) box.current?.querySelector(`[data-comment="${CSS.escape(first)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [first]);
  const go = (id: string) => {
    const r = rangeOf(editor, id);
    if (r) editor.chain().setTextSelection(r).scrollIntoView().run();
  };
  return (
    <aside className="ce-comments" ref={box} aria-label="Comments">
      <h2 className="ce-comments-title">Comments{open.length ? ` · ${open.length}` : ''}</h2>
      {composing && me && <Composer quote={composing.quote} onAdd={onAdd} onCancel={onCancel} />}
      {open.map((c) => (
        <Card key={c.id} c={c} me={me} active={active.includes(c.id)} lost={!(c.id in at)} onGo={() => go(c.id)} onReply={onReply} onResolve={onResolve} onDelete={onDelete} />
      ))}
      {!open.length && !composing && <p className="ce-hint">Nothing to revise right now.</p>}
      {done.length > 0 && (
        <details className="ce-resolved">
          <summary>Resolved · {done.length}</summary>
          {done.map((c) => <Card key={c.id} c={c} me={me} done />)}
        </details>
      )}
    </aside>
  );
}

function Composer({ quote, onAdd, onCancel }: { quote: string; onAdd: (body: string) => void; onCancel: () => void }) {
  const [body, setBody] = useState('');
  const send = () => { if (body.trim()) onAdd(body.trim()); };
  return (
    <form className="ce-card" data-active onSubmit={(e) => { e.preventDefault(); send(); }}>
      <p className="ce-quote">{quote}</p>
      <textarea className="ce-input" autoFocus rows={3} aria-label="Your comment" placeholder="What needs to be revised?" value={body} onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); }
          if (e.key === 'Escape') { e.stopPropagation(); onCancel(); }
        }} />
      <div className="ce-row">
        <button className="ce-btn ce-primary" disabled={!body.trim()}>Comment</button>
        <button type="button" className="ce-btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

interface CardProps {
  c: DocComment;
  me?: Commenter;
  active?: boolean;
  done?: boolean;
  lost?: boolean;
  onGo?: () => void;
  onReply?: (id: string, body: string) => void;
  onResolve?: (id: string) => void;
  onDelete?: (id: string) => void;
}

function Card({ c, me, active, done, lost, onGo, onReply, onResolve, onDelete }: CardProps) {
  const [reply, setReply] = useState('');
  const send = () => { if (reply.trim()) { onReply?.(c.id, reply.trim()); setReply(''); } };
  return (
    <section className="ce-card" data-comment={c.id} data-active={active || undefined}>
      <p className="ce-by"><b>{c.author}</b><span>{formatDateTime(c.at)}</span></p>
      {c.quote && (onGo && !lost
        ? <button type="button" className="ce-quote" title="Show this in the document" onClick={onGo}>{c.quote}</button>
        : <p className="ce-quote">{c.quote}</p>)}
      <p className="ce-said">{c.body}</p>
      {lost && !done && <p className="ce-hint">The words this was about have been changed or removed.</p>}
      {c.replies?.map((r, i) => (
        <div key={i} className="ce-reply"><p className="ce-by"><b>{r.author}</b><span>{formatDateTime(r.at)}</span></p><p className="ce-said">{r.body}</p></div>
      ))}
      {me && !done && (
        <>
          <input className="ce-input" aria-label="Reply" placeholder="Reply" value={reply} onChange={(e) => setReply(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); send(); } }} />
          <div className="ce-row">
            {reply.trim() && <button type="button" className="ce-btn ce-primary" onClick={send}>Reply</button>}
            <button type="button" className="ce-btn" title="This has been revised, so hide it" onClick={() => onResolve?.(c.id)}>Resolve</button>
            {c.author_id === me.id && <button type="button" className="ce-btn" onClick={() => { if (window.confirm('Delete this comment?')) onDelete?.(c.id); }}>Delete</button>}
          </div>
        </>
      )}
    </section>
  );
}
