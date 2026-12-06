/** The shape of a Cohivra document, and the text-based formats it can be saved as. */

export interface Mark { type: string; attrs?: Record<string, unknown> }
export interface RichNode { type: string; attrs?: Record<string, unknown>; content?: RichNode[]; text?: string; marks?: Mark[] }
/** A note someone attached to a highlighted piece of a document. The highlight itself is a `comment` mark in the text. */
export interface DocReply { author: string; body: string; at: string }
export interface DocComment { id: string; author_id: string; author: string; body: string; at: string; quote: string; resolved?: boolean; replies?: DocReply[] }
export interface PageBody { v: 1; doc: RichNode; header: string; footer: string; pageNumbers: boolean; comments?: DocComment[] }

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const kids = (n: RichNode) => n.content ?? [];

export const text = (value: string, marks?: Mark[]): RichNode => ({ type: 'text', text: value, ...(marks && { marks }) });
export const para = (value = ''): RichNode => (value ? { type: 'paragraph', content: [text(value)] } : { type: 'paragraph' });
export const heading = (level: number, value: string): RichNode => ({ type: 'heading', attrs: { level }, content: [text(value)] });
export const paragraphs = (value: string): RichNode[] => value.trim().split(/\n/).map(para);
export const bullets = (items: string[], type = 'bulletList'): RichNode => ({ type, content: (items.length ? items : ['']).map((i) => ({ type: 'listItem', content: [para(i)] })) });
export const checklist = (items: { text: string; done?: boolean }[]): RichNode =>
  ({ type: 'taskList', content: (items.length ? items : [{ text: '' }]).map((i) => ({ type: 'taskItem', attrs: { checked: !!i.done }, content: [para(i.text)] })) });
export function table(head: string[], rows: string[][]): RichNode {
  const row = (cells: string[], type: string): RichNode => ({ type: 'tableRow', content: cells.map((c) => ({ type, content: [para(c)] })) });
  return { type: 'table', content: [row(head, 'tableHeader'), ...rows.map((r) => row(r, 'tableCell'))] };
}
export const newBody = (content: RichNode[] = [para()]): PageBody => ({ v: 1, doc: { type: 'doc', content }, header: '', footer: '', pageNumbers: false });

export function parseBody(saved: string | null | undefined): PageBody {
  if (!saved) return newBody();
  const value = JSON.parse(saved) as PageBody;
  if (value?.doc?.type !== 'doc') throw new Error('This document could not be read.');
  return { ...newBody(), ...value };
}

/** Only web addresses, mail links and embedded pictures are ever written out as links. */
export const safeLink = (href: string) => (/^(https?:|mailto:)/i.test(href.trim()) ? href.trim() : '');
export const safeImage = (src: string) => (/^(data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=\s]+|https:\/\/\S+)$/i.test(src) ? src : '');

export interface ImageInfo { src: string; alt: string; width: number; align: string; notes: string[]; original: string }
export function imageInfo(n: RichNode): ImageInfo {
  const a = n.attrs ?? {};
  return {
    src: safeImage(str(a.src)), alt: str(a.alt) || 'Screenshot', width: Math.min(100, Math.max(10, Number(a.width) || 100)), align: str(a.align) || 'left',
    notes: Array.isArray(a.notes) ? a.notes.map(String).filter(Boolean) : [], original: safeImage(str(a.original)),
  };
}

export function images(doc: RichNode): ImageInfo[] {
  return doc.type === 'image' ? [imageInfo(doc)] : kids(doc).flatMap(images);
}

const BLOCKS = new Set(['paragraph', 'heading', 'codeBlock', 'tableRow']);
/** Plain words, one line per paragraph. */
export function plainText(n: RichNode): string {
  if (n.type === 'text') return n.text ?? '';
  if (n.type === 'hardBreak') return '\n';
  if (n.type === 'image') { const i = imageInfo(n); return [`[Picture: ${i.alt}]`, ...i.notes.map((x, k) => `  ${k + 1}. ${x}`)].join('\n') + '\n'; }
  if (n.type === 'horizontalRule' || n.type === 'pageBreak') return '----------\n';
  if (n.type === 'tableRow') return kids(n).map((c) => plainText(c).trim().replace(/\n+/g, ' ')).join(' | ') + '\n';
  if (n.type === 'bulletList' || n.type === 'orderedList' || n.type === 'taskList') {
    return kids(n).map((item, i) => {
      const mark = n.type === 'orderedList' ? `${i + 1}. ` : n.type === 'taskList' ? (item.attrs?.checked ? '[x] ' : '[ ] ') : '- ';
      return mark + plainText(item).replace(/\n+$/, '').replace(/\n/g, '\n  ') + '\n';
    }).join('');
  }
  const inner = kids(n).map(plainText).join('');
  return BLOCKS.has(n.type) ? `${inner}\n` : inner;
}

export const countWords = (value: string) => value.match(/[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
export const bodyText = (body: PageBody) => plainText(body.doc).replace(/\n{3,}/g, '\n\n').trim();

export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const color = (v: unknown) => (/^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]+)$/i.test(str(v)) ? str(v) : '');
const fontValue = (v: unknown) => str(v).replace(/[^\w\s,'-]/g, '');

function inlineHtml(n: RichNode): string {
  if (n.type === 'hardBreak') return '<br>';
  if (n.type !== 'text') return htmlOf(n);
  let out = escapeHtml(n.text ?? '');
  for (const m of n.marks ?? []) {
    const a = m.attrs ?? {};
    const tag = ({ bold: 'strong', italic: 'em', underline: 'u', strike: 's', code: 'code' } as Record<string, string>)[m.type];
    if (tag) out = `<${tag}>${out}</${tag}>`;
    if (m.type === 'link' && safeLink(str(a.href))) out = `<a href="${escapeHtml(safeLink(str(a.href)))}">${out}</a>`;
    if (m.type === 'highlight') out = `<mark style="background:${color(a.color) || '#fff2a8'};color:#111">${out}</mark>`;
    if (m.type === 'textStyle') {
      const css = [color(a.color) && `color:${color(a.color)}`, fontValue(a.fontFamily) && `font-family:${fontValue(a.fontFamily)}`, /^\d+(\.\d+)?(px|pt)$/.test(str(a.fontSize)) && `font-size:${str(a.fontSize)}`].filter(Boolean).join(';');
      if (css) out = `<span style="${escapeHtml(css)}">${out}</span>`;
    }
  }
  return out;
}

function blockStyle(a: Record<string, unknown> = {}): string {
  const css = [
    ['center', 'right', 'justify'].includes(str(a.textAlign)) && `text-align:${str(a.textAlign)}`,
    Number(a.indent) > 0 && `margin-left:${Math.min(8, Number(a.indent)) * 2}em`,
    Number(a.lineHeight) > 0 && `line-height:${Number(a.lineHeight)}`,
    a.spaceAfter != null && a.spaceAfter !== '' && `margin-bottom:${Math.max(0, Number(a.spaceAfter) || 0)}px`,
  ].filter(Boolean).join(';');
  return css ? ` style="${css}"` : '';
}

export function htmlOf(n: RichNode): string {
  const inner = () => kids(n).map(inlineHtml).join('');
  const wrap = (tag: string, extra = '') => `<${tag}${extra}>${inner()}</${tag}>`;
  switch (n.type) {
    case 'doc': return inner();
    case 'text': case 'hardBreak': return inlineHtml(n);
    case 'paragraph': return `<p${blockStyle(n.attrs)}>${inner() || '<br>'}</p>`;
    case 'heading': return wrap(`h${Math.min(6, Math.max(1, Number(n.attrs?.level) || 1))}`, blockStyle(n.attrs));
    case 'bulletList': return wrap('ul');
    case 'orderedList': return wrap('ol', Number(n.attrs?.start) > 1 ? ` start="${Number(n.attrs?.start)}"` : '');
    case 'listItem': return wrap('li');
    case 'taskList': return wrap('ul', ' class="checks"');
    case 'taskItem': return `<li><span class="box">${n.attrs?.checked ? '☑' : '☐'}</span><div>${inner()}</div></li>`;
    case 'blockquote': return wrap('blockquote');
    case 'codeBlock': return `<pre><code>${inner()}</code></pre>`;
    case 'horizontalRule': return '<hr>';
    case 'pageBreak': return '<div class="page-break" style="page-break-after:always"></div>';
    case 'table': return `<div class="scroll"><table>${inner()}</table></div>`;
    case 'tableRow': return wrap('tr');
    case 'tableHeader': case 'tableCell': {
      const span = ['colspan', 'rowspan'].map((k) => (Number(n.attrs?.[k]) > 1 ? ` ${k}="${Number(n.attrs?.[k])}"` : '')).join('');
      return wrap(n.type === 'tableHeader' ? 'th' : 'td', span);
    }
    case 'image': {
      const i = imageInfo(n);
      if (!i.src) return '';
      const margin = i.align === 'center' ? 'margin:.5em auto' : i.align === 'right' ? 'margin:.5em 0 .5em auto' : 'margin:.5em 0';
      const notes = i.notes.length ? `<ol class="notes">${i.notes.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ol>` : '';
      return `<img src="${escapeHtml(i.src)}" alt="${escapeHtml(i.alt)}" style="display:block;width:${i.width}%;height:auto;${margin}">${notes}`;
    }
    default: return inner();
  }
}

export const DOCUMENT_CSS = `body{margin:0;font:11pt/1.5 Calibri,'Segoe UI',system-ui,sans-serif;color:#111;background:#fff}main{max-width:48rem;margin:auto;padding:2rem 1.25rem}
h1{font-size:20pt}h2{font-size:15pt}h3{font-size:12.5pt}h1,h2,h3{line-height:1.25;margin:1.1em 0 .4em}p{margin:0 0 .5em}img{max-width:100%}
table{border-collapse:collapse;width:100%;margin:.5em 0}td,th{border:1px solid #999;padding:.35em .6em;vertical-align:top;text-align:left}th{background:#eef0f6}td p,th p{margin:0}
ul.checks{list-style:none;padding-left:.25em}ul.checks li{display:flex;gap:.5em}.notes{margin-top:0}blockquote{border-left:3px solid #bbb;margin:.5em 0;padding-left:1em}
pre{background:#f4f4f7;padding:.75em;white-space:pre-wrap}.scroll{overflow-x:auto}header,footer{color:#666;font-size:9pt;text-align:center;margin:0 0 1.5em}footer{margin:2em 0 0}@media print{main{max-width:none;padding:0}}`;

export function toHtml(body: PageBody, title: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>${DOCUMENT_CSS}</style></head><body><main>${body.header ? `<header>${escapeHtml(body.header)}</header>` : ''}${htmlOf(body.doc)}${body.footer ? `<footer>${escapeHtml(body.footer)}</footer>` : ''}</main></body></html>`;
}

const mdEscape = (value: string) => value.replace(/([\\`*_[\]<>])/g, '\\$1');
function mdInline(n: RichNode): string {
  if (n.type === 'hardBreak') return '  \n';
  if (n.type !== 'text') return '';
  const marks = n.marks ?? [];
  if (marks.some((m) => m.type === 'code')) return `\`${n.text}\``;
  const raw = n.text ?? '';
  const [, lead, core, tail] = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw)!;
  if (!core) return raw;
  let out = mdEscape(core);
  for (const m of marks) {
    if (m.type === 'bold') out = `**${out}**`;
    if (m.type === 'italic') out = `*${out}*`;
    if (m.type === 'strike') out = `~~${out}~~`;
    if (m.type === 'underline') out = `<u>${out}</u>`;
    if (m.type === 'highlight') out = `<mark>${out}</mark>`;
    if (m.type === 'link' && safeLink(str(m.attrs?.href))) out = `[${out}](${safeLink(str(m.attrs?.href))})`;
  }
  return lead + out + tail;
}

/** `source` decides what each picture points at, for example a file name beside the text. */
export function toMarkdown(doc: RichNode, source: (image: ImageInfo, index: number) => string = (i) => i.src): string {
  let count = 0;
  const walk = (n: RichNode, depth = 0): string => {
    switch (n.type) {
      case 'paragraph': return `${kids(n).map(mdInline).join('')}\n\n`;
      case 'heading': return `${'#'.repeat(Number(n.attrs?.level) || 1)} ${kids(n).map(mdInline).join('')}\n\n`;
      case 'bulletList': case 'orderedList': case 'taskList':
        return kids(n).map((item, i) => {
          const mark = n.type === 'orderedList' ? `${i + 1}. ` : n.type === 'taskList' ? `- [${item.attrs?.checked ? 'x' : ' '}] ` : '- ';
          const body = kids(item).map((c) => walk(c, depth + 1)).join('').replace(/\n{2,}/g, '\n').replace(/\n+$/, '');
          return mark + body.replace(/\n/g, '\n  ') + '\n';
        }).join('') + (depth ? '' : '\n');
      case 'blockquote': return kids(n).map((c) => walk(c, depth)).join('').trim().replace(/^/gm, '> ') + '\n\n';
      case 'codeBlock': return `\`\`\`\n${plainText(n).replace(/\n$/, '')}\n\`\`\`\n\n`;
      case 'horizontalRule': case 'pageBreak': return '---\n\n';
      case 'image': {
        const info = imageInfo(n);
        const index = count++;
        return `![${mdEscape(info.alt)}](${source(info, index)})\n\n${info.notes.length ? `${info.notes.map((x, k) => `${k + 1}. ${mdEscape(x)}`).join('\n')}\n\n` : ''}`;
      }
      case 'table': {
        const rows = kids(n).map((r) => kids(r).map((c) => kids(c).map((p) => kids(p).map(mdInline).join('')).join(' ').replace(/\|/g, '\\|').replace(/\n/g, ' ')));
        if (!rows.length) return '';
        const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
        return [line(rows[0]), line(rows[0].map(() => '---')), ...rows.slice(1).map(line)].join('\n') + '\n\n';
      }
      default: return kids(n).map((c) => walk(c, depth)).join('');
    }
  };
  return walk(doc).replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

const rtfText = (value: string) => value.replace(/[\\{}]/g, '\\$&').replace(/\n/g, '\\line ').replace(/\t/g, '\\tab ')
  .replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0) > 32767 ? c.charCodeAt(0) - 65536 : c.charCodeAt(0)}?`);

/** Pixel size read from a PNG or JPEG data URL, needed to place pictures in word processor files. */
export function imageSize(src: string): { width: number; height: number; type: 'png' | 'jpg'; base64: string } | null {
  const match = /^data:image\/(png|jpe?g);base64,([\s\S]+)$/i.exec(src);
  if (!match) return null;
  const base64 = match[2].replace(/\s/g, '');
  const bytes = fromBase64(base64);
  if (match[1].toLowerCase() === 'png') {
    const at = (o: number) => ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
    return bytes.length > 24 ? { width: at(16), height: at(20), type: 'png', base64 } : null;
  }
  for (let o = 2; o + 8 < bytes.length;) {
    const marker = bytes[o + 1];
    const length = (bytes[o + 2] << 8) | bytes[o + 3];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: (bytes[o + 5] << 8) | bytes[o + 6], width: (bytes[o + 7] << 8) | bytes[o + 8], type: 'jpg', base64 };
    o += 2 + length;
  }
  return null;
}

export function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export function toRtf(body: PageBody): string {
  const inline = (n: RichNode): string => {
    if (n.type === 'hardBreak') return '\\line ';
    if (n.type !== 'text') return '';
    let out = rtfText(n.text ?? '');
    for (const m of n.marks ?? []) {
      const code = ({ bold: 'b', italic: 'i', underline: 'ul', strike: 'strike', highlight: 'highlight1' } as Record<string, string>)[m.type];
      if (code) out = `{\\${code} ${out}}`;
      if (m.type === 'link' && safeLink(str(m.attrs?.href))) out = `{\\field{\\*\\fldinst HYPERLINK "${rtfText(safeLink(str(m.attrs?.href)))}"}{\\fldrslt ${out}}}`;
    }
    return out;
  };
  const align = (n: RichNode) => ({ center: '\\qc', right: '\\qr', justify: '\\qj' } as Record<string, string>)[str(n.attrs?.textAlign)] ?? '\\ql';
  const block = (n: RichNode, prefix = '', indent = 0): string => {
    switch (n.type) {
      case 'paragraph': return `\\pard${align(n)}\\li${indent + (Number(n.attrs?.indent) || 0) * 480}\\sa120 ${prefix}${kids(n).map(inline).join('')}\\par\n`;
      case 'heading': return `\\pard${align(n)}\\sb200\\sa120{\\b\\fs${[40, 30, 26, 24, 22, 22][(Number(n.attrs?.level) || 1) - 1]} ${kids(n).map(inline).join('')}}\\par\n`;
      case 'bulletList': case 'orderedList': case 'taskList':
        return kids(n).map((item, i) => {
          const mark = n.type === 'orderedList' ? `${i + 1}.\\tab ` : n.type === 'taskList' ? `${rtfText(item.attrs?.checked ? '☑' : '☐')}\\tab ` : '\\bullet\\tab ';
          return kids(item).map((c, k) => block(c, k ? '' : mark, indent + 480)).join('');
        }).join('');
      case 'table': return kids(n).map((r) => {
        const cells = kids(r);
        const width = Math.floor(9000 / Math.max(1, cells.length));
        return `\\trowd${cells.map((_, i) => `\\clbrdrt\\brdrs\\clbrdrl\\brdrs\\clbrdrb\\brdrs\\clbrdrr\\brdrs\\cellx${width * (i + 1)}`).join('')}${cells.map((c) => `\\pard\\intbl ${c.type === 'tableHeader' ? '\\b ' : ''}${kids(c).map((p) => kids(p).map(inline).join('')).join('\\line ')}${c.type === 'tableHeader' ? '\\b0 ' : ''}\\cell`).join('')}\\row\n`;
      }).join('') + '\\pard\\sa120\\par\n';
      case 'image': {
        const info = imageInfo(n);
        const size = imageSize(info.src);
        const notes = info.notes.map((x, i) => `\\pard\\li480 ${i + 1}.\\tab ${rtfText(x)}\\par\n`).join('');
        if (!size) return `\\pard [Picture: ${rtfText(info.alt)}]\\par\n${notes}`;
        const width = Math.round((9000 * info.width) / 100);
        const bytes = fromBase64(size.base64);
        let hex = '';
        for (let i = 0; i < bytes.length; i += 1) hex += bytes[i].toString(16).padStart(2, '0') + (i % 64 === 63 ? '\n' : '');
        return `\\pard{\\pict\\${size.type === 'png' ? 'pngblip' : 'jpegblip'}\\picw${size.width}\\pich${size.height}\\picwgoal${width}\\pichgoal${Math.round((width * size.height) / size.width)}\n${hex}}\\par\n${notes}`;
      }
      case 'pageBreak': return '\\page\n';
      case 'horizontalRule': return '\\pard\\brdrb\\brdrs\\par\n';
      default: return kids(n).map((c) => block(c, prefix, indent)).join('');
    }
  };
  const header = body.header ? `{\\header\\pard\\qc ${rtfText(body.header)}\\par}` : '';
  const footer = body.footer || body.pageNumbers ? `{\\footer\\pard\\qc ${rtfText(body.footer)}${body.pageNumbers ? ' \\chpgn' : ''}\\par}` : '';
  return `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Calibri;}}{\\colortbl;\\red255\\green242\\blue168;}\\fs22\n${header}${footer}${block(body.doc)}}`;
}

/** Spreadsheet-safe: cells that look like formulas are kept as text. */
export const toCsv = (rows: string[][]) => '﻿' + rows.map((r) => r.map((c) => `"${(/^[=+\-@\t\r]/.test(c) ? `'${c}` : c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
