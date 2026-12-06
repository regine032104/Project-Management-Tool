import { Extension, Mark } from '@tiptap/core';
import Highlight from '@tiptap/extension-highlight';
import Image from '@tiptap/extension-image';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { TableKit } from '@tiptap/extension-table';
import TextAlign from '@tiptap/extension-text-align';
import { TextStyleKit } from '@tiptap/extension-text-style';
import { CharacterCount, Placeholder } from '@tiptap/extensions';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { useRef, useState, type PointerEvent } from 'react';
import { PageBreak } from './pages';

/** Indent, line spacing and space after, for paragraphs and headings. */
const BlockLayout = Extension.create({
  name: 'blockLayout',
  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading'],
      attributes: {
        indent: { default: 0, parseHTML: (el) => Math.round(parseFloat(el.style.marginLeft) / 2) || 0, renderHTML: (a) => (a.indent ? { style: `margin-left:${a.indent * 2}em` } : {}) },
        lineHeight: { default: null, parseHTML: (el) => parseFloat(el.style.lineHeight) || null, renderHTML: (a) => (a.lineHeight ? { style: `line-height:${a.lineHeight}` } : {}) },
        spaceAfter: { default: null, parseHTML: (el) => (el.style.marginBottom ? parseFloat(el.style.marginBottom) : null), renderHTML: (a) => (a.spaceAfter == null ? {} : { style: `margin-bottom:${a.spaceAfter}px` }) },
      },
    }];
  },
});

function Picture({ node, selected, editor, getPos }: NodeViewProps) {
  const { src, alt, width, align, notes, x = 0, y = 0 } = node.attrs as { src: string; alt: string | null; width: number; align: string; notes: string[]; x?: number; y?: number };
  const figure = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const resize = useRef<{ pointer: number; startX: number; width: number; percentPerPixel: number } | null>(null);
  const move = useRef<{ pointer: number; startX: number; startY: number; x: number; y: number; scale: number; across: number; bounds: [number, number, number, number]; moved: boolean } | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [shift, setShift] = useState<{ x: number; y: number } | null>(null);
  const editable = editor.isEditable;
  const resizeSides = align === 'center' ? ['left', 'right'] : align === 'right' ? ['left'] : ['right'];
  const widthAt = (x: number, drag: NonNullable<typeof resize.current>) =>
    Math.min(100, Math.max(10, Math.round(drag.width + (x - drag.startX) * drag.percentPerPixel)));

  function startResize(event: PointerEvent<HTMLSpanElement>, direction: number) {
    const available = figure.current?.getBoundingClientRect().width;
    if (!editor.isEditable || event.button !== 0 || resize.current || !available) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    resize.current = {
      pointer: event.pointerId,
      startX: event.clientX,
      width,
      percentPerPixel: direction * (align === 'center' ? 200 : 100) / available,
    };
  }

  function finishResize(event: PointerEvent<HTMLSpanElement>, commit: boolean) {
    const drag = resize.current;
    if (!drag || event.pointerId !== drag.pointer) return;
    resize.current = null;
    setPreview(null);
    if (!commit || !editor.isEditable) return;

    const next = widthAt(event.clientX, drag);
    const pos = getPos();
    if (next !== width && typeof pos === 'number') {
      editor.commands.command(({ tr }) => { tr.setNodeAttribute(pos, 'width', next); return true; });
    }
  }

  /** Dragging the picture itself puts it anywhere on the page: sideways in percent of the page width, down or up in pixels. */
  const spot = (drag: NonNullable<typeof move.current>, clientX: number, clientY: number) => {
    const [minX, maxX, minY, maxY] = drag.bounds;
    const dx = Math.min(maxX, Math.max(minX, clientX - drag.startX));
    const dy = Math.min(maxY, Math.max(minY, clientY - drag.startY));
    return { x: Math.round((drag.x + (dx / drag.scale / drag.across) * 100) * 10) / 10, y: Math.round(drag.y + dy / drag.scale) };
  };

  function startMove(event: PointerEvent<HTMLImageElement>) {
    const area = figure.current?.closest('.ce-page')?.getBoundingClientRect();
    const box = inner.current?.getBoundingClientRect();
    if (!editor.isEditable || event.button !== 0 || move.current || !figure.current || !inner.current || !area || !box) return;
    // On a touch screen the first tap selects the picture, so the page can still be scrolled with a finger.
    if (event.pointerType !== 'mouse' && !selected) return;
    const scale = box.width / inner.current.offsetWidth || 1;
    const across = figure.current.offsetWidth || 1;
    event.currentTarget.setPointerCapture(event.pointerId);
    move.current = {
      pointer: event.pointerId, startX: event.clientX, startY: event.clientY, x, y, scale, across, moved: false,
      // How far it can still go each way before leaving the page, measured from where it is now.
      bounds: [area.left - box.left, area.right - box.right, area.top - box.top, area.bottom - box.bottom],
    };
  }

  function carryOn(event: PointerEvent<HTMLImageElement>) {
    const drag = move.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 4) return;
    if (!drag.moved) {
      drag.moved = true;
      const pos = getPos();
      if (!selected && typeof pos === 'number') editor.commands.setNodeSelection(pos);
    }
    setShift(spot(drag, event.clientX, event.clientY));
  }

  function drop(event: PointerEvent<HTMLImageElement>, commit: boolean) {
    const drag = move.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    move.current = null;
    setShift(null);
    if (!commit || !drag.moved || !editor.isEditable) return;
    const next = spot(drag, event.clientX, event.clientY);
    const pos = getPos();
    if ((next.x !== x || next.y !== y) && typeof pos === 'number') {
      editor.commands.command(({ tr }) => { tr.setNodeAttribute(pos, 'x', next.x).setNodeAttribute(pos, 'y', next.y); return true; });
    }
  }

  function markUp() {
    const pos = getPos();
    if (editor.isEditable && typeof pos === 'number') editor.view.dom.dispatchEvent(new CustomEvent('cohivra-markup', { detail: pos }));
  }

  const at = shift ?? { x, y };
  return (
    <NodeViewWrapper ref={figure} className="ce-figure" data-align={align} data-selected={selected || undefined}>
      <div ref={inner} className="ce-placed" data-moving={shift ? '' : undefined}
        style={{ width: `${preview ?? width}%`, left: at.x ? `${at.x}%` : undefined, top: at.y ? `${at.y}px` : undefined }}>
        <div className="ce-picture">
          <img src={src} alt={alt ?? 'Screenshot'} draggable={false}
            onDoubleClick={markUp} onPointerDown={startMove} onPointerMove={carryOn} onPointerUp={(event) => drop(event, true)} onPointerCancel={(event) => drop(event, false)} onLostPointerCapture={(event) => drop(event, false)} />
          {editable && selected && (
            <span className="ce-tools" contentEditable={false}>
              <span className="ce-grip" role="img" aria-label="Drag here to move the picture between lines" title="Drag here to move the picture between lines" data-drag-handle="" draggable>⠿</span>
              <button type="button" className="ce-chip" onPointerDown={(e) => e.stopPropagation()} onClick={() => markUp()}>Mark up</button>
              <button type="button" className="ce-chip" aria-label="Remove picture" title="Remove picture (Delete)" onPointerDown={(e) => e.stopPropagation()} onClick={() => editor.chain().focus().deleteSelection().run()}>✕</button>
            </span>
          )}
          {editable && selected && resizeSides.flatMap((side) => ['top', 'bottom'].map((edge) => (
            <span key={side + edge} aria-hidden="true" className="ce-resize" data-side={side} data-edge={edge} draggable={false}
              onPointerDown={(event) => startResize(event, side === 'left' ? -1 : 1)}
              onPointerMove={(event) => { const drag = resize.current; if (drag?.pointer === event.pointerId) setPreview(widthAt(event.clientX, drag)); }}
              onPointerUp={(event) => finishResize(event, true)}
              onLostPointerCapture={(event) => finishResize(event, false)} />
          )))}
        </div>
        {!!notes?.length && <ol className="ce-notes">{notes.map((n, i) => <li key={i}>{n}</li>)}</ol>}
      </div>
    </NodeViewWrapper>
  );
}

const json = (value: string | null): string[] => { try { const list = JSON.parse(value ?? '[]'); return Array.isArray(list) ? list.map(String) : []; } catch { return []; } };

/** A picture with a width, a side, numbered notes and, once drawn on, the untouched original. */
const Screenshot = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: { default: 100, parseHTML: (el) => Number(el.getAttribute('data-width')) || 100, renderHTML: (a) => ({ 'data-width': a.width }) },
      align: { default: 'left', parseHTML: (el) => el.getAttribute('data-align') || 'left', renderHTML: (a) => ({ 'data-align': a.align }) },
      x: { default: 0, parseHTML: (el) => Number(el.getAttribute('data-x')) || 0, renderHTML: (a) => (a.x ? { 'data-x': a.x } : {}) },
      y: { default: 0, parseHTML: (el) => Number(el.getAttribute('data-y')) || 0, renderHTML: (a) => (a.y ? { 'data-y': a.y } : {}) },
      notes: { default: [], parseHTML: (el) => json(el.getAttribute('data-notes')), renderHTML: (a) => (a.notes?.length ? { 'data-notes': JSON.stringify(a.notes) } : {}) },
      original: { default: null, parseHTML: (el) => el.getAttribute('data-original'), renderHTML: (a) => (a.original ? { 'data-original': a.original } : {}) },
    };
  },
  addNodeView() {
    return ReactNodeViewRenderer(Picture);
  },
});

/** The yellow highlight where a comment was made. The comment's words live beside the document, under the same id. */
const Comment = Mark.create({
  name: 'comment',
  inclusive: false,
  // Two comments may cover the same words.
  excludes: '',
  addAttributes() {
    return { id: { default: null, parseHTML: (el) => el.getAttribute('data-comment-id'), renderHTML: (a) => (a.id ? { 'data-comment-id': a.id } : {}) } };
  },
  parseHTML() { return [{ tag: 'span[data-comment-id]' }]; },
  renderHTML({ HTMLAttributes }) { return ['span', { ...HTMLAttributes, class: 'ce-comment' }, 0]; },
});

export const extensions = (placeholder = 'Start writing, or paste a screenshot…') => [
  StarterKit.configure({ link: { openOnClick: false, autolink: true, protocols: ['mailto'] } }),
  TextStyleKit.configure({ lineHeight: false, backgroundColor: false }),
  Highlight.configure({ multicolor: true }),
  Comment,
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  TableKit.configure({ table: { resizable: false } }),
  TaskList,
  TaskItem.configure({ nested: true }),
  Screenshot.configure({ allowBase64: true }),
  PageBreak,
  BlockLayout,
  CharacterCount,
  Placeholder.configure({ placeholder }),
];
