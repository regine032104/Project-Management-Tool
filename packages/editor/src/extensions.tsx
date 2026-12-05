import { Extension } from '@tiptap/core';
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
  const { src, alt, width, align, notes } = node.attrs as { src: string; alt: string | null; width: number; align: string; notes: string[] };
  const figure = useRef<HTMLDivElement>(null);
  const resize = useRef<{ pointer: number; startX: number; width: number; percentPerPixel: number } | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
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

  return (
    <NodeViewWrapper ref={figure} className="ce-figure" data-align={align} data-selected={selected || undefined}>
      <div style={{ width: `${preview ?? width}%` }}>
        <div className="ce-picture">
          <img src={src} alt={alt ?? 'Screenshot'} data-drag-handle={editable ? '' : undefined} draggable={editable} />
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
      notes: { default: [], parseHTML: (el) => json(el.getAttribute('data-notes')), renderHTML: (a) => (a.notes?.length ? { 'data-notes': JSON.stringify(a.notes) } : {}) },
      original: { default: null, parseHTML: (el) => el.getAttribute('data-original'), renderHTML: (a) => (a.original ? { 'data-original': a.original } : {}) },
    };
  },
  addNodeView() {
    return ReactNodeViewRenderer(Picture);
  },
});

export const extensions = (placeholder = 'Start writing, or paste a screenshot…') => [
  StarterKit.configure({ link: { openOnClick: false, autolink: true, protocols: ['mailto'] } }),
  TextStyleKit.configure({ lineHeight: false, backgroundColor: false }),
  Highlight.configure({ multicolor: true }),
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
