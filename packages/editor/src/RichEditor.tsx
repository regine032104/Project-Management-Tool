'use client';
import { countWords, uuid, type DocComment, type PageBody, type RichNode } from '@cohivra/shared';
import type { Editor } from '@tiptap/core';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { useEffect, useImperativeHandle, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref } from 'react';
import { Annotator } from './Annotator';
import { extensions } from './extensions';
import { layoutPages } from './pages';
import { CommentButton, CommentPanel, highlight, unhighlight, type Commenter, type Picked } from './Remarks';

const FONTS = ['Calibri', 'Arial', 'Georgia', 'Times New Roman', 'Verdana', 'Courier New'];
const SIZES = [10, 11, 12, 14, 16, 18, 24, 32, 48];
const ZOOMS = [0.5, 0.75, 0.9, 1, 1.25, 1.5, 2];

export interface RichEditorProps {
  initial: PageBody;
  onChange: (body: PageBody) => void;
  editable?: boolean;
  placeholder?: string;
  showWordCount?: boolean;
  appendRef?: Ref<(content: RichNode[]) => boolean>;
  /** A picture handed in from outside, such as the phone's photo picker. A new `key` inserts it. */
  incoming?: { key: number; src: string } | null;
  /**
   * Who is reading. When given, they can select words and comment on them, reply and resolve, even if the text itself
   * cannot be changed.
   */
  commenter?: Commenter;
}

const readImage = (file: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result as string);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});
const pictures = (list?: FileList | null) => Array.from(list ?? []).filter((f) => /^image\/(png|jpe?g|gif|webp)$/.test(f.type));

async function insertPictures(editor: Editor, files: File[], at?: number) {
  const content = [];
  for (const file of files) content.push({ type: 'image', attrs: { src: await readImage(file), alt: file.name.replace(/\.[^.]+$/, '') || 'Screenshot' } });
  // A line follows, so the explanation can be typed straight under the picture.
  content.push({ type: 'paragraph' });
  if (at === undefined) editor.chain().focus().insertContent(content).run();
  else editor.chain().focus().insertContentAt(at, content).run();
}

/** The document without the empty line the editor keeps at the end, so merely opening it is not a change. */
const essence = (doc: RichNode) => {
  const content = [...(doc.content ?? [])];
  while (content.length > 1 && content[content.length - 1].type === 'paragraph' && !content[content.length - 1].content) content.pop();
  return JSON.stringify(content);
};

export function RichEditor({ initial, onChange, editable = true, placeholder, incoming, showWordCount = true, appendRef, commenter }: RichEditorProps) {
  // The page numbers choice is kept as saved; it has no switch on the page any more.
  const pageNumbers = initial.pageNumbers;
  const [zoom, setZoom] = useState(1);
  const [full, setFull] = useState(false);
  // Like Word's ribbon options: the toolbar can be tucked away, and Esc brings it back.
  const [toolbar, setToolbar] = useState(true);
  const [finding, setFinding] = useState(false);
  const [linking, setLinking] = useState<string | null>(null);
  const [drawing, setDrawing] = useState<{ pos: number; src: string; original: string | null; notes: string[] } | null>(null);
  const latest = useRef({ pageNumbers, onChange });
  latest.current = { pageNumbers, onChange };
  const self = useRef<Editor | null>(null);
  const paper = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const zoomNow = useRef(zoom);
  zoomNow.current = zoom;
  const opened = useRef<string | null>(null);
  const touched = useRef(false);
  // The comments are kept with the document. The ref is current the moment one changes; the state draws them.
  const note = useRef<DocComment[]>(initial.comments ?? []);
  const [comments, setComments] = useState<DocComment[]>(note.current);
  const [composing, setComposing] = useState<Picked | null>(null);
  const kept = () => (note.current.length ? note.current : undefined);

  const editor = useEditor({
    extensions: extensions(placeholder),
    content: initial.doc,
    editable,
    immediatelyRender: false,
    onUpdate: ({ editor: e }) => {
      const doc = e.getJSON() as RichNode;
      opened.current ??= essence(e.schema.nodeFromJSON(initial.doc).toJSON() as RichNode);
      if (!touched.current && essence(doc) === opened.current) return;
      touched.current = true;
      latest.current.onChange({ ...initial, doc, pageNumbers: latest.current.pageNumbers, comments: kept() });
    },
    editorProps: {
      attributes: { class: 'ce-content', spellcheck: 'true', 'aria-label': 'Document text' },
      handlePaste: (_view, event) => {
        const files = pictures(event.clipboardData?.files);
        // Text copied from a word processor also carries a picture of itself; the text wins.
        if (!files.length || event.clipboardData?.getData('text/plain').trim() || !self.current?.isEditable) return false;
        void insertPictures(self.current, files);
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        const files = pictures(event.dataTransfer?.files);
        if (moved || !files.length || !self.current?.isEditable) return false;
        void insertPictures(self.current, files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
        return true;
      },
      handleKeyDown: (_view, event) => {
        if (!(event.ctrlKey || event.metaKey)) return false;
        if (event.key === 'f') { setFinding(true); event.preventDefault(); return true; }
        if (event.key === 'k') { setLinking(self.current?.getAttributes('link').href ?? ''); event.preventDefault(); return true; }
        return false;
      },
    },
  });
  self.current = editor;

  /** Sends the document out as it is now. Used when only a comment changed and the text did not. */
  function emit(e: Editor) {
    touched.current = true;
    latest.current.onChange({ ...initial, doc: e.getJSON() as RichNode, pageNumbers: latest.current.pageNumbers, comments: kept() });
  }
  function setNotes(e: Editor, next: DocComment[], text?: () => void) {
    note.current = next;
    text?.();
    setComments(next);
    emit(e);
  }
  const addComment = (body: string) => {
    if (!editor || !commenter || !composing) return;
    const id = uuid();
    const entry: DocComment = { id, author_id: commenter.id, author: commenter.name, body, at: new Date().toISOString(), quote: composing.quote };
    setNotes(editor, [...note.current, entry], () => highlight(editor, composing.from, composing.to, id));
    // The words are marked now, so the Comment button has no more to offer.
    editor.commands.setTextSelection(composing.to);
    setComposing(null);
  };
  const replyTo = (id: string, body: string) => {
    if (!editor || !commenter) return;
    const reply = { author: commenter.name, body, at: new Date().toISOString() };
    setNotes(editor, note.current.map((c) => (c.id === id ? { ...c, replies: [...(c.replies ?? []), reply] } : c)));
  };
  // A finished comment keeps its words but no longer marks the text.
  const resolve = (id: string) => editor && setNotes(editor, note.current.map((c) => (c.id === id ? { ...c, resolved: true } : c)), () => unhighlight(editor, id));
  const discard = (id: string) => editor && setNotes(editor, note.current.filter((c) => c.id !== id), () => unhighlight(editor, id));

  useImperativeHandle(appendRef, () => (content) =>
    !!editor?.isEditable && editor.commands.insertContentAt(editor.state.doc.content.size, content, { updateSelection: false }), [editor]);
  useEffect(() => { editor?.setEditable(editable); }, [editor, editable]);
  useEffect(() => {
    if (editor && paper.current) return layoutPages(editor, paper.current);
  }, [editor]);
  useEffect(() => {
    if (editor && incoming) editor.chain().focus().insertContent([{ type: 'image', attrs: { src: incoming.src } }, { type: 'paragraph' }]).run();
  }, [editor, incoming]);
  // The small "Mark up" button on a picture, or a double click on it, opens the drawing window.
  useEffect(() => {
    if (!editor) return;
    const dom = editor.view.dom;
    const open = (e: Event) => {
      const pos = (e as CustomEvent<number>).detail;
      const node = editor.state.doc.nodeAt(pos);
      if (node?.type.name === 'image') setDrawing({ pos, src: String(node.attrs.src), original: (node.attrs.original as string | null) ?? null, notes: (node.attrs.notes as string[] | undefined) ?? [] });
    };
    dom.addEventListener('cohivra-markup', open);
    return () => dom.removeEventListener('cohivra-markup', open);
  }, [editor]);
  // Over the page, Ctrl + wheel (or a pinch on a touchpad) zooms the document, and the browser's own zoom stays off so nothing else on the screen moves. The plain wheel scrolls as usual.
  useEffect(() => {
    const area = scroller.current;
    if (!area) return;
    let spent = 0;
    let idle: ReturnType<typeof setTimeout> | undefined;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      // A touchpad sends many small movements; a step is taken for each full notch.
      spent += e.deltaMode === 0 ? e.deltaY : e.deltaY * 40;
      clearTimeout(idle);
      idle = setTimeout(() => { spent = 0; }, 250);
      if (Math.abs(spent) < 40) return;
      const at = ZOOMS.indexOf(zoomNow.current);
      const next = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, at + (spent < 0 ? 1 : -1)))];
      spent = 0;
      if (next === zoomNow.current) return;
      const ratio = next / zoomNow.current;
      const top = area.scrollTop;
      setZoom(next);
      // Stay on the same part of the document.
      requestAnimationFrame(() => requestAnimationFrame(() => { area.scrollTop = top * ratio; }));
    };
    area.addEventListener('wheel', wheel, { passive: false });
    return () => { area.removeEventListener('wheel', wheel); clearTimeout(idle); };
  }, [editor]);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      // The picture markup window uses Esc to close itself.
      if (e.key !== 'Escape' || drawing) return;
      // First, Esc lets go of a selected picture.
      if (editor?.isActive('image')) { editor.commands.focus(editor.state.selection.to); return; }
      if (!full && toolbar) return;
      if (!toolbar) setToolbar(true);
      else setFull(false);
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [editor, full, toolbar, drawing]);

  /** Clicking the grey space or the page margin lets go of a selected picture. */
  function letGo(e: ReactPointerEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement;
    if (!editor?.isActive('image') || e.button !== 0) return;
    if (target !== e.currentTarget && !target.classList.contains('ce-page')) return;
    if (target === e.currentTarget && e.nativeEvent.offsetX >= e.currentTarget.clientWidth) return; // the scroll bar
    editor.commands.focus(editor.state.selection.to);
  }

  if (!editor) return <div className="ce-root ce-loading">Opening the editor…</div>;

  return (
    <div className="ce-root" data-full={full || undefined}>
      {editable && (toolbar ? (
        <div className="ce-head">
          <Toolbar editor={editor} full={full} setFull={setFull} onFind={() => setFinding(!finding)} onLink={() => setLinking(editor.getAttributes('link').href ?? '')} />
          <ToolbarOptions onHide={() => setToolbar(false)} />
        </div>
      ) : (
        <div className="ce-head ce-head-min">
          <button type="button" className="ce-btn ce-show" title="Show toolbar (Esc)" onClick={() => setToolbar(true)}><Icon d={ICONS.chevron} />Show toolbar <span className="ce-hint">Esc</span></button>
        </div>
      ))}
      {editable && <Context editor={editor} />}
      {finding && <Find editor={editor} onClose={() => setFinding(false)} />}
      {linking !== null && (
        <form className="ce-bar ce-panel" onSubmit={(e) => {
          e.preventDefault();
          const href = linking.trim() && !/^(https?:|mailto:)/i.test(linking.trim()) ? `https://${linking.trim()}` : linking.trim();
          if (!href) editor.chain().focus().extendMarkRange('link').unsetLink().run();
          else if (editor.state.selection.empty && !editor.isActive('link')) editor.chain().focus().insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run();
          else editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
          setLinking(null);
        }}>
          <input className="ce-input" autoFocus aria-label="Web address" placeholder="Web address (empty removes the link)" value={linking} onChange={(e) => setLinking(e.target.value)} />
          <button className="ce-btn ce-primary">Apply</button>
          <button type="button" className="ce-btn" onClick={() => setLinking(null)}>Cancel</button>
        </form>
      )}
      <div className="ce-body">
        <div className="ce-scroll" ref={scroller} onPointerDown={letGo} role="region" aria-label="Document pages" tabIndex={0}>
          <div className="ce-page" ref={paper} style={{ zoom }}>
            <EditorContent editor={editor} />
          </div>
        </div>
        {(comments.length > 0 || composing) && (
          <CommentPanel editor={editor} comments={comments} composing={composing} me={commenter}
            onAdd={addComment} onCancel={() => setComposing(null)} onReply={replyTo} onResolve={resolve} onDelete={discard} />
        )}
      </div>
      {commenter && !composing && <CommentButton editor={editor} onPick={setComposing} />}
      <Status editor={editor} showWords={showWordCount} zoom={zoom} setZoom={setZoom} />
      {drawing && (
        <Annotator src={drawing.src} original={drawing.original} notes={drawing.notes} onClose={() => setDrawing(null)}
          onSave={(result) => {
            const node = editor.state.doc.nodeAt(drawing.pos);
            if (node?.type.name === 'image') editor.view.dispatch(editor.state.tr.setNodeMarkup(drawing.pos, undefined, { ...node.attrs, ...result }));
            setDrawing(null);
          }} />
      )}
    </div>
  );
}

/** Like Word's bar at the bottom: which page you are on, the word count, and the zoom. */
function Status({ editor, showWords, zoom, setZoom }: { editor: Editor; showWords: boolean; zoom: number; setZoom: (z: number) => void }) {
  const words = useEditorState({ editor, selector: ({ editor: e }) => countWords(e.getText({ blockSeparator: ' ' })) });
  const characters = useEditorState({ editor, selector: ({ editor: e }) => e.storage.characterCount.characters() as number });
  const pages = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      let total = 1;
      let before = 0;
      e.state.doc.forEach((node, offset) => {
        if (node.type.name !== 'pageBreak') return;
        total += 1;
        if (offset < e.state.selection.from) before += 1;
      });
      return `${before + 1} of ${total}`;
    },
  });
  const at = Math.max(0, ZOOMS.indexOf(zoom));
  return (
    <div className="ce-status">
      <span>Page {pages}</span>
      {showWords && <span>{words} {words === 1 ? 'word' : 'words'} · {characters} characters · No limit</span>}
      <div className="ce-zoom">
        <button type="button" className="ce-btn" aria-label="Zoom out" title="Zoom out" disabled={at === 0} onClick={() => setZoom(ZOOMS[at - 1])}>−</button>
        <input type="range" aria-label="Zoom" title="Hold Ctrl and turn the mouse wheel over the page to zoom." min={0} max={ZOOMS.length - 1} step={1} value={at} onChange={(e) => setZoom(ZOOMS[Number(e.target.value)])} />
        <button type="button" className="ce-btn" aria-label="Zoom in" title="Zoom in" disabled={at === ZOOMS.length - 1} onClick={() => setZoom(ZOOMS[at + 1])}>+</button>
        <button type="button" className="ce-btn ce-percent" aria-label="Back to 100 percent" title="Back to 100%" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
      </div>
    </div>
  );
}

function Btn({ label, onClick, active, disabled, children }: { label: string; onClick: () => void; active?: boolean; disabled?: boolean; children: ReactNode }) {
  // Keeping the selection: the press must not move focus out of the text.
  return <button type="button" className="ce-btn" title={label} aria-label={label} aria-pressed={active} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>{children}</button>;
}

const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const ICONS = {
  chevron: 'm6 9 6 6 6-6', check: 'm5 12 5 5L20 7',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', redo: 'm15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  left: 'M4 6h16M4 10h10M4 14h16M4 18h10', center: 'M4 6h16M7 10h10M4 14h16M7 18h10', right: 'M4 6h16M10 10h10M4 14h16M10 18h10', justify: 'M4 6h16M4 10h16M4 14h16M4 18h16',
  bullets: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01', numbers: 'M10 6h10M10 12h10M10 18h10M4 4h1v4M4 14h2l-2 4h2', checks: 'm3 7 2 2 3-4M3 17l2 2 3-4M12 7h9M12 17h9',
  outdent: 'M4 4h16M11 10h9M11 14h9M4 20h16M7 9l-3 3 3 3', indent: 'M4 4h16M11 10h9M11 14h9M4 20h16M4 9l3 3-3 3',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1', image: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15 9h.01',
  table: 'M4 5h16v14H4zM4 10h16M4 15h16M10 5v14', find: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14Zm5 12 4 4', full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', page: 'M6 3h12v6M6 15v6h12v-6M3 12h18',
};

/** The small arrow at the end of the toolbar, with the same two choices as Word's ribbon options. */
function ToolbarOptions({ onHide }: { onHide: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', escape); };
  }, [open]);
  return (
    <div className="ce-options" ref={box}>
      <button type="button" className="ce-btn" title="Toolbar options" aria-label="Toolbar options" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Icon d={ICONS.chevron} /></button>
      {open && (
        <div className="ce-menu" role="menu" aria-label="Toolbar options">
          <button type="button" role="menuitemradio" aria-checked="true" className="ce-item" onClick={() => setOpen(false)}><span className="ce-tick"><Icon d={ICONS.check} /></span>Always show toolbar</button>
          <button type="button" role="menuitemradio" aria-checked="false" className="ce-item" onClick={() => { setOpen(false); onHide(); }}><span className="ce-tick" />Hide toolbar<span className="ce-hint">Esc brings it back</span></button>
        </div>
      )}
    </div>
  );
}

function Toolbar({ editor, full, setFull, onFind, onLink }: { editor: Editor; full: boolean; setFull: (f: boolean) => void; onFind: () => void; onLink: () => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const block = e.getAttributes(e.isActive('heading') ? 'heading' : 'paragraph');
      const style = e.getAttributes('textStyle');
      return {
        undo: e.can().undo(), redo: e.can().redo(),
        level: e.isActive('heading') ? Number(e.getAttributes('heading').level) : 0,
        font: String(style.fontFamily ?? ''), size: String(style.fontSize ?? ''), color: String(style.color ?? '#111111'),
        bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), strike: e.isActive('strike'), highlight: e.isActive('highlight'),
        align: String(block.textAlign ?? 'left'), line: String(block.lineHeight ?? ''), after: String(block.spaceAfter ?? ''),
        bullets: e.isActive('bulletList'), numbers: e.isActive('orderedList'), checks: e.isActive('taskList'), link: e.isActive('link'),
      };
    },
  });
  const chain = () => editor.chain().focus();
  const layout = (attrs: Record<string, unknown>) => chain().updateAttributes('paragraph', attrs).updateAttributes('heading', attrs).run();
  function indent(step: 1 | -1) {
    for (const item of ['taskItem', 'listItem']) {
      if (editor.isActive(item)) return void (step > 0 ? chain().sinkListItem(item).run() : chain().liftListItem(item).run());
    }
    const current = Number(editor.getAttributes(editor.isActive('heading') ? 'heading' : 'paragraph').indent) || 0;
    layout({ indent: Math.max(0, Math.min(8, current + step)) });
  }

  return (
    <div className="ce-bar ce-toolbar" role="toolbar" aria-label="Formatting">
      <Btn label="Undo" disabled={!s.undo} onClick={() => chain().undo().run()}><Icon d={ICONS.undo} /></Btn>
      <Btn label="Redo" disabled={!s.redo} onClick={() => chain().redo().run()}><Icon d={ICONS.redo} /></Btn>
      <Btn label="Insert page" onClick={() => chain().insertPage().run()}><Icon d={ICONS.page} />Insert page</Btn>
      <span className="ce-sep" />
      <select className="ce-select" aria-label="Style" value={s.level} onChange={(e) => { const l = Number(e.target.value) as 0 | 1 | 2 | 3; if (l) chain().setHeading({ level: l }).run(); else chain().setParagraph().run(); }}>
        <option value={0}>Normal text</option><option value={1}>Heading</option><option value={2}>Subheading</option><option value={3}>Small heading</option>
      </select>
      <select className="ce-select" aria-label="Font" value={s.font} onChange={(e) => { if (e.target.value) chain().setFontFamily(e.target.value).run(); else chain().unsetFontFamily().run(); }}>
        <option value="">Font</option>{FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
      </select>
      <select className="ce-select" aria-label="Text size" value={s.size} onChange={(e) => { if (e.target.value) chain().setFontSize(e.target.value).run(); else chain().unsetFontSize().run(); }}>
        <option value="">Size</option>{SIZES.map((n) => <option key={n} value={`${n}pt`}>{n}</option>)}
      </select>
      <span className="ce-sep" />
      <Btn label="Bold" active={s.bold} onClick={() => chain().toggleBold().run()}><b>B</b></Btn>
      <Btn label="Italic" active={s.italic} onClick={() => chain().toggleItalic().run()}><i>I</i></Btn>
      <Btn label="Underline" active={s.underline} onClick={() => chain().toggleUnderline().run()}><u>U</u></Btn>
      <Btn label="Strikethrough" active={s.strike} onClick={() => chain().toggleStrike().run()}><s>S</s></Btn>
      <label className="ce-color" title="Text color">A<input type="color" aria-label="Text color" value={/^#[0-9a-f]{6}$/i.test(s.color) ? s.color : '#111111'} onChange={(e) => chain().setColor(e.target.value).run()} /></label>
      <Btn label="Highlight" active={s.highlight} onClick={() => chain().toggleHighlight({ color: '#fff2a8' }).run()}><span className="ce-mark">ab</span></Btn>
      <Btn label="Clear formatting" onClick={() => chain().unsetAllMarks().clearNodes().run()}>T×</Btn>
      <span className="ce-sep" />
      {(['left', 'center', 'right', 'justify'] as const).map((a) => <Btn key={a} label={`Align ${a}`} active={s.align === a} onClick={() => chain().setTextAlign(a).run()}><Icon d={ICONS[a]} /></Btn>)}
      <span className="ce-sep" />
      <Btn label="Bulleted list" active={s.bullets} onClick={() => chain().toggleBulletList().run()}><Icon d={ICONS.bullets} /></Btn>
      <Btn label="Numbered list" active={s.numbers} onClick={() => chain().toggleOrderedList().run()}><Icon d={ICONS.numbers} /></Btn>
      <Btn label="Checklist" active={s.checks} onClick={() => chain().toggleTaskList().run()}><Icon d={ICONS.checks} /></Btn>
      <Btn label="Decrease indent" onClick={() => indent(-1)}><Icon d={ICONS.outdent} /></Btn>
      <Btn label="Increase indent" onClick={() => indent(1)}><Icon d={ICONS.indent} /></Btn>
      <select className="ce-select" aria-label="Line spacing" value={s.line} onChange={(e) => layout({ lineHeight: Number(e.target.value) || null })}>
        <option value="">Line spacing</option>{[1, 1.15, 1.5, 2].map((n) => <option key={n} value={n}>{n} lines</option>)}
      </select>
      <select className="ce-select" aria-label="Space after paragraph" value={s.after} onChange={(e) => layout({ spaceAfter: e.target.value === '' ? null : Number(e.target.value) })}>
        <option value="">Paragraph space</option><option value="0">None</option><option value="8">Small</option><option value="16">Medium</option><option value="28">Large</option>
      </select>
      <span className="ce-sep" />
      <Btn label="Link" active={s.link} onClick={onLink}><Icon d={ICONS.link} /></Btn>
      <Btn label="Insert picture or screenshot" onClick={() => picker.current?.click()}><Icon d={ICONS.image} /></Btn>
      <input ref={picker} type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden onChange={(e) => { const files = pictures(e.target.files); e.target.value = ''; if (files.length) void insertPictures(editor, files); }} />
      <Btn label="Insert table" onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}><Icon d={ICONS.table} /></Btn>
      <Btn label="Divider line" onClick={() => chain().setHorizontalRule().run()}>—</Btn>
      <span className="ce-sep" />
      <Btn label="Find and replace" onClick={onFind}><Icon d={ICONS.find} /></Btn>
      <Btn label={full ? 'Leave full screen' : 'Full screen'} active={full} onClick={() => setFull(!full)}><Icon d={ICONS.full} /></Btn>
    </div>
  );
}

/** The top-level block holding the cursor, and the heading section around it. */
function section(editor: Editor) {
  const { doc, selection } = editor.state;
  const starts: number[] = [];
  doc.forEach((_node, offset) => starts.push(offset));
  starts.push(doc.content.size);
  const level = (i: number) => (doc.child(i).type.name === 'heading' ? Number(doc.child(i).attrs.level) : 99);
  let first = Math.min(selection.$from.index(0), doc.childCount - 1);
  while (first >= 0 && level(first) === 99) first -= 1;
  if (first < 0) return null;
  const endOf = (i: number) => { let n = i + 1; while (n < doc.childCount && level(n) > level(i)) n += 1; return n; };
  const after = endOf(first);
  let previous = first - 1;
  while (previous >= 0 && level(previous) > level(first)) previous -= 1;
  const next = after < doc.childCount && level(after) === level(first) ? endOf(after) : null;
  return {
    from: starts[first], to: starts[after],
    previous: previous >= 0 && level(previous) === level(first) ? starts[previous] : null,
    next: next === null ? null : starts[next],
  };
}

function moveSection(editor: Editor, direction: -1 | 1) {
  const s = section(editor);
  if (!s) return;
  const { tr, doc } = editor.state;
  if (direction < 0 && s.previous !== null) {
    const moving = doc.slice(s.from, s.to).content;
    tr.delete(s.from, s.to).insert(s.previous, moving);
    editor.view.dispatch(tr);
    editor.chain().focus().setTextSelection(s.previous + 1).scrollIntoView().run();
  } else if (direction > 0 && s.next !== null) {
    const other = doc.slice(s.to, s.next).content;
    tr.delete(s.to, s.next).insert(s.from, other);
    editor.view.dispatch(tr);
    editor.chain().focus().setTextSelection(s.from + other.size + 1).scrollIntoView().run();
  }
}

/** Tools for a table or a heading, shown under the toolbar. A picture has its own small buttons on the picture itself. */
function Context({ editor }: { editor: Editor }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      table: e.isActive('table'),
      heading: e.isActive('heading'),
    }),
  });
  const chain = () => editor.chain().focus();
  if (s.table) {
    return (
      <div className="ce-bar ce-panel" aria-label="Table tools">
        <Btn label="Add row below" onClick={() => chain().addRowAfter().run()}>+ Row</Btn>
        <Btn label="Add column to the right" onClick={() => chain().addColumnAfter().run()}>+ Column</Btn>
        <Btn label="Delete row" onClick={() => chain().deleteRow().run()}>− Row</Btn>
        <Btn label="Delete column" onClick={() => chain().deleteColumn().run()}>− Column</Btn>
        <Btn label="Merge or split cells" onClick={() => chain().mergeOrSplit().run()}>Merge / split</Btn>
        <Btn label="Delete table" onClick={() => chain().deleteTable().run()}>Delete table</Btn>
      </div>
    );
  }
  if (s.heading) {
    return (
      <div className="ce-bar ce-panel" aria-label="Section tools">
        <span className="ce-hint">This section:</span>
        <Btn label="Move section up" onClick={() => moveSection(editor, -1)}>Move up</Btn>
        <Btn label="Move section down" onClick={() => moveSection(editor, 1)}>Move down</Btn>
        <Btn label="Remove section" onClick={() => { const r = section(editor); if (r) chain().deleteRange({ from: r.from, to: r.to }).run(); }}>Remove</Btn>
      </div>
    );
  }
  return null;
}

function matches(editor: Editor, query: string) {
  const out: { from: number; to: number }[] = [];
  const q = query.toLowerCase();
  if (!q) return out;
  editor.state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    const words = node.textBetween(0, node.content.size, undefined, '￼').toLowerCase();
    for (let i = words.indexOf(q); i >= 0; i = words.indexOf(q, i + q.length)) out.push({ from: pos + 1 + i, to: pos + 1 + i + q.length });
  });
  return out;
}

function Find({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const count = useEditorState({ editor, selector: ({ editor: e }) => matches(e, query).length });
  function next() {
    const list = matches(editor, query);
    const found = list.find((m) => m.from >= editor.state.selection.to) ?? list[0];
    if (found) editor.chain().setTextSelection(found).scrollIntoView().run();
  }
  function replace(all: boolean) {
    const list = matches(editor, query);
    const { from, to } = editor.state.selection;
    const chosen = all ? list : list.filter((m) => m.from === from && m.to === to);
    if (chosen.length) {
      const tr = editor.state.tr;
      for (const m of [...chosen].reverse()) tr.insertText(replacement, m.from, m.to);
      editor.view.dispatch(tr);
    }
    if (!all) next();
  }
  return (
    <form className="ce-bar ce-panel" onSubmit={(e) => { e.preventDefault(); next(); }}>
      <input className="ce-input" autoFocus aria-label="Find" placeholder="Find" value={query} onChange={(e) => setQuery(e.target.value)} />
      <span className="ce-hint">{count} found</span>
      <button className="ce-btn" disabled={!count}>Next</button>
      <input className="ce-input" aria-label="Replace with" placeholder="Replace with" value={replacement} onChange={(e) => setReplacement(e.target.value)} />
      <button type="button" className="ce-btn" disabled={!count} onClick={() => replace(false)}>Replace</button>
      <button type="button" className="ce-btn" disabled={!count} onClick={() => replace(true)}>Replace all</button>
      <button type="button" className="ce-btn" onClick={onClose}>Close</button>
    </form>
  );
}
