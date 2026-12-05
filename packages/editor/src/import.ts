import { bullets, checklist, heading, newBody, para, parseBody, type PageBody, type RichNode } from '@cohivra/shared';
import { getSchema } from '@tiptap/core';
import { DOMParser as SchemaParser } from '@tiptap/pm/model';
import { extensions } from './extensions';

export const IMPORT_TYPES = '.docx,.html,.htm,.md,.txt,.json';

/** Anything the editor does not understand is dropped here, scripts and styles included. */
export function htmlToDoc(html: string): RichNode {
  // A parsed document is inert: nothing in it runs or loads.
  const parsed = new window.DOMParser().parseFromString(html, 'text/html');
  return SchemaParser.fromSchema(getSchema(extensions())).parse(parsed.body).toJSON() as RichNode;
}

/** Headings, lists and checklists are recognised; everything else stays as written. */
function textToDoc(text: string): RichNode {
  const content: RichNode[] = [];
  type Run = { type: 'bulletList' | 'orderedList' | 'taskList'; lines: { text: string; done: boolean }[] };
  // The assertion keeps TypeScript from assuming it stays empty, since flush() changes it.
  let items = null as Run | null;
  const flush = () => {
    if (!items) return;
    content.push(items.type === 'taskList' ? checklist(items.lines) : bullets(items.lines.map((l) => l.text), items.type));
    items = null;
  };
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const title = /^(#{1,3})\s+(.+)/.exec(line);
    const check = /^\s*[-*]\s+\[( |x)\]\s+(.*)/i.exec(line);
    const item = /^\s*([-*]|\d+\.)\s+(.*)/.exec(line);
    const type = check ? 'taskList' : item ? (/\d/.test(item[1]) ? 'orderedList' : 'bulletList') : null;
    if (type) {
      if (items?.type !== type) { flush(); items = { type, lines: [] }; }
      items!.lines.push({ text: check ? check[2] : item![2], done: !!check && check[1] !== ' ' });
      continue;
    }
    flush();
    content.push(title ? heading(title[1].length, title[2]) : para(line));
  }
  flush();
  return { type: 'doc', content: content.length ? content : [para()] };
}

export async function importDocument(file: File): Promise<{ title: string; body: PageBody; notes: string[] }> {
  const ext = file.name.toLowerCase().split('.').pop() ?? '';
  const title = file.name.replace(/\.[^.]+$/, '') || 'Imported document';
  if (ext === 'docx') {
    const mammoth = await import('mammoth');
    const library = ((mammoth as unknown as { default?: typeof mammoth }).default ?? mammoth);
    const result = await library.convertToHtml({ arrayBuffer: await file.arrayBuffer() }, { styleMap: ["br[type='page'] => br[data-page-break='1']:fresh"] });
    // Mammoth keeps void elements for empty breaks. Give the editor a block so HTML parsing ends the surrounding paragraph.
    const html = result.value.replace(/<br data-page-break="1"\s*\/?>/g, '<div data-page-break></div>');
    const notes = result.messages.length ? ['Some Word formatting is not supported and was simplified. Text, headings, lists, tables, links and pictures are kept.'] : [];
    return { title, body: newBody(htmlToDoc(html).content), notes };
  }
  if (ext === 'html' || ext === 'htm') return { title, body: newBody(htmlToDoc(await file.text()).content), notes: [] };
  if (ext === 'md' || ext === 'txt') return { title, body: newBody(textToDoc(await file.text()).content), notes: [] };
  if (ext === 'json') {
    const body = parseBody(await file.text());
    // Rebuilt through the editor's rules, so unexpected content cannot slip in.
    getSchema(extensions()).nodeFromJSON(body.doc).check();
    return { title, body, notes: [] };
  }
  throw new Error('Cohivra can open Word (.docx), web page, Markdown, text and Cohivra JSON files.');
}
