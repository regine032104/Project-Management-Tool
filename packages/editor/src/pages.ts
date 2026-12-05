import { Node, type Editor } from '@tiptap/core';
import { TextSelection, type Transaction } from '@tiptap/pm/state';

const INSERT_PAGE = 'cohivraInsertPage';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    pageBreak: { insertPage: () => ReturnType };
  }
}

export const PageBreak = Node.create({
  name: 'pageBreak',
  priority: 110,
  group: 'block',
  atom: true,
  selectable: true,
  parseHTML: () => [
    { tag: 'div[data-page-break], div.page-break', priority: 80 },
    { tag: 'br[data-page-break]', priority: 80 },
  ],
  renderHTML: () => ['div', { 'data-page-break': '', class: 'ce-break', role: 'separator', 'aria-label': 'Page break' }],
  addCommands() {
    return {
      insertPage: () => ({ tr, dispatch, editor }) => {
        if (!editor.isEditable) return false;
        if (!dispatch) return true;
        const { $to } = tr.selection;
        const { paragraph, pageBreak } = tr.doc.type.schema.nodes;
        const at = pageBreak.create();
        let pos = $to.depth ? $to.after(1) : $to.pos;

        if ($to.depth === 1 && $to.parent.isTextblock && $to.parentOffset === 0) {
          pos = $to.before(1);
          tr.insert(pos, at);
        } else if ($to.depth === 1 && $to.parent.isTextblock && !$to.parent.type.spec.code && $to.parentOffset < $to.parent.content.size) {
          tr.split($to.pos);
          pos = $to.pos + 1;
          tr.insert(pos, at);
        } else {
          // A list or table stays intact. Editing continues on a new page after the block.
          tr.insert(pos, [at, paragraph.create()]);
        }
        tr.setSelection(TextSelection.create(tr.doc, pos + at.nodeSize + 1));
        tr.setMeta(INSERT_PAGE, true);
        return true;
      },
    };
  },
  addKeyboardShortcuts() {
    return { 'Mod-Enter': () => this.editor.commands.insertPage() };
  },
});

/** Sizes the visible sheets while keeping a single editable document and undo history. */
export function layoutPages(editor: Editor, paper: HTMLElement) {
  const content = editor.view.dom;
  let frame = 0;
  let reveal = false;

  function layout() {
    frame = 0;
    if (!paper.clientWidth) return;
    const sheet = Math.round((paper.clientWidth * 11) / 8.5);
    const padding = parseFloat(getComputedStyle(paper).paddingBlockEnd);
    let start = 0;
    let shift = 0;
    const previousFill = (element: HTMLElement) => Number.parseFloat(element.style.getPropertyValue('--ce-fill')) || 0;
    const updates = [...content.querySelectorAll<HTMLElement>(':scope > .ce-break')].map((separator) => {
      const end = separator.offsetTop + shift;
      const before = previousFill(separator);
      const fill = Math.max(0, Math.round(start + sheet - end - padding));
      shift += fill - before;
      start = Math.round(end + separator.offsetHeight + fill - before - padding);
      return { element: separator, before, fill };
    });
    const before = previousFill(content);
    const fill = Math.max(0, start + sheet - (paper.offsetHeight + shift - before));
    updates.push({ element: content, before, fill });
    // Read the positions together before changing the spacing between sheets.
    for (const update of updates) {
      if (update.fill !== update.before) update.element.style.setProperty('--ce-fill', `${update.fill}px`);
    }
    if (reveal) {
      reveal = false;
      editor.view.dispatch(editor.state.tr.scrollIntoView());
    }
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(layout);
  }
  const changed = ({ transaction }: { transaction: Transaction }) => {
    if (transaction.getMeta(INSERT_PAGE)) reveal = true;
    if (transaction.docChanged) schedule();
  };

  const observer = new ResizeObserver(schedule);
  observer.observe(paper);
  content.addEventListener('load', schedule, true);
  editor.on('transaction', changed);
  schedule();
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    content.removeEventListener('load', schedule, true);
    editor.off('transaction', changed);
  };
}
