/// <reference path="./modules.d.ts" />
import { escapeHtml, imageInfo, imageSize, safeLink, toHtml, toMarkdown, toRtf, bodyText, type PageBody, type RichNode } from '@cohivra/shared';
import JSZip from 'jszip';
import { fileSlug, FORMAT_MIME, type Format } from './formats';

export { fileSlug, FORMATS, FORMAT_NOTES, type Format } from './formats';

export interface Exported { name: string; mime: string; blob: Blob }

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const kids = (n: RichNode) => n.content ?? [];

/** Word processors take PNG and JPEG only, so other pictures are redrawn as PNG. */
async function usablePictures(node: RichNode): Promise<RichNode> {
  if (node.type === 'image') {
    const src = str(node.attrs?.src);
    if (!/^data:image\/(gif|webp)/i.test(src) || typeof document === 'undefined') return node;
    const image = new Image();
    await new Promise<void>((done) => { image.onload = image.onerror = () => done(); image.src = src; });
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth || 1; canvas.height = image.naturalHeight || 1;
    canvas.getContext('2d')!.drawImage(image, 0, 0);
    return { ...node, attrs: { ...node.attrs, src: canvas.toDataURL('image/png') } };
  }
  return node.content ? { ...node, content: await Promise.all(node.content.map(usablePictures)) } : node;
}

const hex = (value: unknown): string | undefined => {
  const v = str(value).trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v.slice(1);
  const rgb = /^rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(v);
  return rgb ? rgb.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, '0')).join('') : undefined;
};
const points = (size: unknown) => { const m = /^([\d.]+)(px|pt)$/.exec(str(size)); return m ? Number(m[1]) * (m[2] === 'px' ? 0.75 : 1) : undefined; };
const marksOf = (n: RichNode) => Object.fromEntries((n.marks ?? []).map((m) => [m.type, m.attrs ?? {}])) as Record<string, Record<string, unknown> | undefined>;

async function toDocx(body: PageBody, title: string): Promise<Blob> {
  const d = await import('docx');
  let lists = 0;
  const align = (v: unknown) => ({ center: d.AlignmentType.CENTER, right: d.AlignmentType.RIGHT, justify: d.AlignmentType.JUSTIFIED } as const)[str(v) as 'center'];
  const run = (n: RichNode, bold = false) => {
    if (n.type === 'hardBreak') return new d.TextRun({ break: 1 });
    const m = marksOf(n);
    const style = m.textStyle ?? {};
    const size = points(style.fontSize);
    const options = {
      text: n.text ?? '', bold: bold || !!m.bold, italics: !!m.italic, underline: m.underline ? {} : undefined, strike: !!m.strike,
      color: hex(style.color), font: str(style.fontFamily) || (m.code ? 'Consolas' : undefined), size: size ? Math.round(size * 2) : undefined,
      shading: m.highlight ? { type: d.ShadingType.CLEAR, fill: hex(m.highlight.color) ?? 'FFF2A8', color: 'auto' } : undefined,
    };
    const href = safeLink(str(m.link?.href));
    return href ? new d.ExternalHyperlink({ link: href, children: [new d.TextRun({ ...options, style: 'Hyperlink' })] }) : new d.TextRun(options);
  };
  const layout = (a: Record<string, unknown> = {}) => ({
    alignment: align(a.textAlign),
    indent: Number(a.indent) ? { left: Number(a.indent) * 720 } : undefined,
    spacing: { after: a.spaceAfter == null ? 120 : Number(a.spaceAfter) * 15, line: Number(a.lineHeight) ? Math.round(Number(a.lineHeight) * 240) : undefined },
  });
  type Block = InstanceType<typeof d.Paragraph> | InstanceType<typeof d.Table>;

  function blocks(n: RichNode, bold = false): Block[] {
    switch (n.type) {
      case 'paragraph': return [new d.Paragraph({ ...layout(n.attrs), children: kids(n).map((c) => run(c, bold)) })];
      case 'heading': {
        const level = [d.HeadingLevel.HEADING_1, d.HeadingLevel.HEADING_2, d.HeadingLevel.HEADING_3][Math.min(3, Number(n.attrs?.level) || 1) - 1];
        return [new d.Paragraph({ ...layout(n.attrs), heading: level, children: kids(n).map((c) => run(c)) })];
      }
      case 'bulletList': case 'orderedList': case 'taskList': return list(n, 0);
      case 'blockquote': return kids(n).flatMap((c) => (c.type === 'paragraph' ? [new d.Paragraph({ indent: { left: 720 }, children: kids(c).map((x) => run(x)) })] : blocks(c)));
      case 'codeBlock': return kids(n).map((c) => c.text ?? '').join('').split('\n').map((line) => new d.Paragraph({ children: [new d.TextRun({ text: line, font: 'Consolas' })] }));
      case 'horizontalRule': return [new d.Paragraph({ border: { bottom: { style: d.BorderStyle.SINGLE, size: 6, color: '999999', space: 1 } } })];
      case 'pageBreak': return [new d.Paragraph({ children: [new d.PageBreak()] })];
      case 'table': return [new d.Table({
        width: { size: 100, type: d.WidthType.PERCENTAGE },
        rows: kids(n).map((r) => new d.TableRow({ children: kids(r).map((c) => {
          const head = c.type === 'tableHeader';
          const content = kids(c).flatMap((x) => blocks(x, head));
          return new d.TableCell({ columnSpan: Number(c.attrs?.colspan) || 1, rowSpan: Number(c.attrs?.rowspan) || 1, shading: head ? { type: d.ShadingType.CLEAR, fill: 'EEF0F6', color: 'auto' } : undefined, margins: { top: 60, bottom: 60, left: 100, right: 100 }, children: content.length ? content : [new d.Paragraph({})] });
        }) })),
      }), new d.Paragraph({})];
      case 'image': {
        const info = imageInfo(n);
        const size = imageSize(info.src);
        if (!size) return [new d.Paragraph({ children: [new d.TextRun({ text: `[Picture: ${info.alt}]`, italics: true })] })];
        const width = Math.round((600 * info.width) / 100);
        const data = Uint8Array.from(atob(size.base64), (ch) => ch.charCodeAt(0));
        return [
          new d.Paragraph({ alignment: align(info.align), children: [new d.ImageRun({ type: size.type, data, transformation: { width, height: Math.max(1, Math.round((width * size.height) / size.width)) }, altText: { name: info.alt, title: info.alt, description: info.alt } })] }),
          ...info.notes.map((note, i) => new d.Paragraph({ indent: { left: 360 }, children: [new d.TextRun(`${i + 1}. ${note}`)] })),
        ];
      }
      default: return kids(n).flatMap((c) => blocks(c, bold));
    }
  }
  function list(n: RichNode, level: number): Block[] {
    const instance = ++lists;
    return kids(n).flatMap((item, i) => kids(item).flatMap((child, k) => {
      if (['bulletList', 'orderedList', 'taskList'].includes(child.type)) return list(child, Math.min(8, level + 1));
      if (child.type !== 'paragraph') return blocks(child);
      const runs = kids(child).map((c) => run(c));
      if (n.type === 'taskList') return [new d.Paragraph({ indent: { left: 360 * (level + 1), hanging: 360 }, children: [new d.TextRun(k ? '' : `${item.attrs?.checked ? '☒' : '☐'}  `), ...runs] })];
      if (k) return [new d.Paragraph({ indent: { left: 720 * (level + 1) }, children: runs })];
      void i;
      return [new d.Paragraph(n.type === 'orderedList' ? { numbering: { reference: 'numbers', level, instance }, children: runs } : { bullet: { level }, children: runs })];
    }));
  }

  const centered = (children: InstanceType<typeof d.TextRun>[]) => new d.Paragraph({ alignment: d.AlignmentType.CENTER, children });
  const footer = [...(body.footer ? [new d.TextRun(body.footer)] : []), ...(body.pageNumbers ? [new d.TextRun({ children: [body.footer ? '  ·  ' : '', d.PageNumber.CURRENT] })] : [])];
  const file = new d.Document({
    title,
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    numbering: { config: [{ reference: 'numbers', levels: Array.from({ length: 9 }, (_, level) => ({ level, format: d.LevelFormat.DECIMAL, text: `%${level + 1}.`, alignment: d.AlignmentType.START, style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } } })) }] },
    sections: [{
      headers: body.header ? { default: new d.Header({ children: [centered([new d.TextRun(body.header)])] }) } : undefined,
      footers: footer.length ? { default: new d.Footer({ children: [centered(footer)] }) } : undefined,
      children: kids(body.doc).flatMap((n) => blocks(n)),
    }],
  });
  return d.Packer.toBlob(file);
}

type PdfContent = Record<string, unknown> | string;

async function toPdf(body: PageBody, title: string): Promise<Blob> {
  const [{ default: pdfMake }, fonts] = await Promise.all([import('pdfmake/build/pdfmake'), import('pdfmake/build/vfs_fonts')]);
  const maker = pdfMake as unknown as { addVirtualFileSystem(v: unknown): void; createPdf(d: unknown): { getBlob(): Promise<Blob> } };
  maker.addVirtualFileSystem((fonts as unknown as { default?: unknown }).default ?? fonts);
  const run = (n: RichNode): PdfContent => {
    if (n.type === 'hardBreak') return { text: '\n' };
    const m = marksOf(n);
    const style = m.textStyle ?? {};
    const href = safeLink(str(m.link?.href));
    const color = hex(style.color);
    return {
      text: n.text ?? '', bold: !!m.bold || undefined, italics: !!m.italic || undefined,
      decoration: [m.underline && 'underline', m.strike && 'lineThrough'].filter(Boolean),
      color: href ? '#0757c2' : color ? `#${color}` : undefined, link: href || undefined,
      background: m.highlight ? `#${hex(m.highlight.color) ?? 'fff2a8'}` : undefined, fontSize: points(style.fontSize),
    };
  };
  const inline = (n: RichNode) => (kids(n).length ? kids(n).map(run) : ' ');
  function block(n: RichNode): PdfContent[] {
    const a = n.attrs ?? {};
    switch (n.type) {
      case 'paragraph': return [{ text: inline(n), alignment: str(a.textAlign) || undefined, margin: [Number(a.indent || 0) * 24, 0, 0, a.spaceAfter == null ? 6 : Number(a.spaceAfter) * 0.75], lineHeight: Number(a.lineHeight) || 1.15 }];
      case 'heading': return [{ text: inline(n), alignment: str(a.textAlign) || undefined, bold: true, fontSize: [20, 15, 12.5][Math.min(3, Number(a.level) || 1) - 1], margin: [Number(a.indent || 0) * 24, 8, 0, 6] }];
      case 'bulletList': return [{ ul: kids(n).map((i) => ({ stack: kids(i).flatMap(block) })), margin: [0, 0, 0, 6] }];
      case 'orderedList': return [{ ol: kids(n).map((i) => ({ stack: kids(i).flatMap(block) })), margin: [0, 0, 0, 6] }];
      case 'taskList': return kids(n).map((i) => ({ columns: [{ width: 22, text: i.attrs?.checked ? '[x]' : '[  ]' }, { width: '*', stack: kids(i).flatMap(block) }], columnGap: 4 }));
      case 'blockquote': return [{ stack: kids(n).flatMap(block), margin: [18, 0, 0, 0], color: '#555555' }];
      case 'codeBlock': return [{ text: kids(n).map((c) => c.text ?? '').join(''), preserveLeadingSpaces: true, background: '#f2f3f8', margin: [0, 0, 0, 8] }];
      case 'horizontalRule': return [{ canvas: [{ type: 'line', x1: 0, y1: 4, x2: 515, y2: 4, lineWidth: 0.5, lineColor: '#999999' }], margin: [0, 4, 0, 8] }];
      case 'pageBreak': return [{ text: '', pageBreak: 'after' }];
      case 'table': {
        // Rows are padded to the same length; merged cells are written as ordinary cells.
        const rows = kids(n).map((r) => kids(r).flatMap((c) => [{ stack: kids(c).flatMap(block), bold: c.type === 'tableHeader' || undefined, fillColor: c.type === 'tableHeader' ? '#eef0f6' : undefined }, ...Array.from({ length: (Number(c.attrs?.colspan) || 1) - 1 }, () => ({ text: '' }))] as PdfContent[]));
        const columns = Math.max(1, ...rows.map((r) => r.length));
        if (!rows.length) return [];
        return [{ table: { headerRows: 1, widths: Array(columns).fill('*'), body: rows.map((r) => [...r, ...Array.from({ length: columns - r.length }, () => ({ text: '' }))]) }, margin: [0, 2, 0, 8] }];
      }
      case 'image': {
        const info = imageInfo(n);
        if (!imageSize(info.src)) return [{ text: `[Picture: ${info.alt}]`, italics: true }];
        const width = (515 * info.width) / 100;
        return [{ image: info.src, fit: [width, 700], alignment: info.align, margin: [0, 4, 0, 6] }, ...(info.notes.length ? [{ ol: info.notes, margin: [0, 0, 0, 8] }] : [])];
      }
      default: return kids(n).flatMap(block);
    }
  }
  return maker.createPdf({
    info: { title }, pageSize: 'A4', pageMargins: [40, 50, 40, 50], defaultStyle: { fontSize: 11 },
    header: body.header ? { text: body.header, alignment: 'center', color: '#666666', fontSize: 9, margin: [40, 22, 40, 0] } : undefined,
    footer: body.footer || body.pageNumbers ? (page: number, pages: number) => ({ text: [body.footer, body.pageNumbers ? `Page ${page} of ${pages}` : ''].filter(Boolean).join('  ·  '), alignment: 'center', color: '#666666', fontSize: 9, margin: [40, 18, 40, 0] }) : undefined,
    content: kids(body.doc).flatMap(block),
  }).getBlob();
}

const xml = (v: string) => escapeHtml(v).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');

async function toOdt(body: PageBody): Promise<Blob> {
  const zip = new JSZip();
  // The format requires this entry to come first, uncompressed.
  zip.file('mimetype', 'application/vnd.oasis.opendocument.text', { compression: 'STORE' });
  const styles = new Map<string, string>();
  const style = (family: 'text' | 'paragraph', text: string, paragraph = '', parent = '') => {
    if (!text && !paragraph && !parent) return '';
    const key = `${family}|${parent}|${paragraph}|${text}`;
    let name = styles.get(key);
    if (!name) styles.set(key, (name = `S${styles.size + 1}`));
    return name;
  };
  const pictures: string[] = [];
  const inline = (n: RichNode) => {
    if (n.type === 'hardBreak') return '<text:line-break/>';
    const m = marksOf(n);
    const s = m.textStyle ?? {};
    const props = [
      m.bold && 'fo:font-weight="bold"', m.italic && 'fo:font-style="italic"', m.underline && 'style:text-underline-style="solid"', m.strike && 'style:text-line-through-style="solid"',
      hex(s.color) && `fo:color="#${hex(s.color)}"`, points(s.fontSize) && `fo:font-size="${points(s.fontSize)}pt"`, m.highlight && `fo:background-color="#${hex(m.highlight.color) ?? 'fff2a8'}"`,
    ].filter(Boolean).join(' ');
    const name = style('text', props);
    let out = xml(n.text ?? '').replace(/ {2,}/g, (x) => ` <text:s text:c="${x.length - 1}"/>`).replace(/\t/g, '<text:tab/>').replace(/\n/g, '<text:line-break/>');
    if (name) out = `<text:span text:style-name="${name}">${out}</text:span>`;
    const href = safeLink(str(m.link?.href));
    return href ? `<text:a xlink:type="simple" xlink:href="${xml(href)}">${out}</text:a>` : out;
  };
  const paragraph = (n: RichNode, parent = '', prefix = '') => {
    const a = n.attrs ?? {};
    const props = [['center', 'right', 'justify'].includes(str(a.textAlign)) && `fo:text-align="${str(a.textAlign)}"`, Number(a.indent) && `fo:margin-left="${Number(a.indent) * 1.25}cm"`, Number(a.lineHeight) && `fo:line-height="${Number(a.lineHeight) * 100}%"`].filter(Boolean).join(' ');
    const name = style('paragraph', '', props, parent) || 'Standard';
    return `<text:p text:style-name="${name}">${prefix}${kids(n).map(inline).join('')}</text:p>`;
  };
  function block(n: RichNode): string {
    switch (n.type) {
      case 'paragraph': return paragraph(n);
      case 'heading': { const level = Math.min(3, Number(n.attrs?.level) || 1); return `<text:h text:style-name="H${level}" text:outline-level="${level}">${kids(n).map(inline).join('')}</text:h>`; }
      case 'bulletList': case 'orderedList': return `<text:list text:style-name="${n.type === 'orderedList' ? 'Numbers' : 'Bullets'}">${kids(n).map((i) => `<text:list-item>${kids(i).map(block).join('')}</text:list-item>`).join('')}</text:list>`;
      case 'taskList': return kids(n).map((i) => kids(i).map((c, k) => (c.type === 'paragraph' ? paragraph(c, '', k ? '' : `${i.attrs?.checked ? '☒' : '☐'} `) : block(c))).join('')).join('');
      case 'table': {
        const rows = kids(n);
        const columns = Math.max(1, ...rows.map((r) => kids(r).reduce((sum, c) => sum + (Number(c.attrs?.colspan) || 1), 0)));
        return `<table:table><table:table-column table:number-columns-repeated="${columns}"/>${rows.map((r) => `<table:table-row>${kids(r).map((c) => {
          const span = Number(c.attrs?.colspan) || 1;
          return `<table:table-cell table:style-name="${c.type === 'tableHeader' ? 'HeadCell' : 'Cell'}" office:value-type="string"${span > 1 ? ` table:number-columns-spanned="${span}"` : ''}>${kids(c).map(block).join('') || '<text:p/>'}</table:table-cell>${'<table:covered-table-cell/>'.repeat(span - 1)}`;
        }).join('')}</table:table-row>`).join('')}</table:table><text:p/>`;
      }
      case 'image': {
        const info = imageInfo(n);
        const size = imageSize(info.src);
        if (!size) return `<text:p>[Picture: ${xml(info.alt)}]</text:p>`;
        const path = `Pictures/image${pictures.length + 1}.${size.type}`;
        pictures.push(path);
        zip.file(path, size.base64, { base64: true });
        const width = (17 * info.width) / 100;
        return `<text:p><draw:frame draw:name="${xml(info.alt)} ${pictures.length}" text:anchor-type="as-char" svg:width="${width.toFixed(2)}cm" svg:height="${((width * size.height) / size.width).toFixed(2)}cm"><draw:image xlink:href="${path}" xlink:type="simple"/></draw:frame></text:p>${info.notes.map((x, i) => `<text:p>${i + 1}. ${xml(x)}</text:p>`).join('')}`;
      }
      case 'pageBreak': return '<text:p text:style-name="Break"/>';
      case 'horizontalRule': return '<text:p text:style-name="Rule"/>';
      case 'codeBlock': return `<text:p>${xml(kids(n).map((c) => c.text ?? '').join('')).replace(/\n/g, '<text:line-break/>')}</text:p>`;
      default: return kids(n).map(block).join('');
    }
  }
  const content = kids(body.doc).map(block).join('');
  const ns = ['office', 'style', 'text', 'table', 'draw'].map((p) => `xmlns:${p}="urn:oasis:names:tc:opendocument:xmlns:${p === 'draw' ? 'drawing' : p}:1.0"`).join(' ')
    + ' xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" office:version="1.2"';
  const automatic = [...styles].map(([key, name]) => {
    const [family, parent, para, text] = key.split('|');
    return `<style:style style:name="${name}" style:family="${family}"${family === 'paragraph' ? ` style:parent-style-name="${parent || 'Standard'}"` : ''}>${para ? `<style:paragraph-properties ${para}/>` : ''}${text ? `<style:text-properties ${text}/>` : ''}</style:style>`;
  }).join('');
  const listStyle = (name: string, numbered: boolean) => `<text:list-style style:name="${name}">${[1, 2, 3, 4, 5].map((l) => (numbered
    ? `<text:list-level-style-number text:level="${l}" style:num-format="1" style:num-suffix="."><style:list-level-properties text:space-before="${(l - 1) * 0.75}cm" text:min-label-width="0.65cm"/></text:list-level-style-number>`
    : `<text:list-level-style-bullet text:level="${l}" text:bullet-char="•"><style:list-level-properties text:space-before="${(l - 1) * 0.75}cm" text:min-label-width="0.65cm"/></text:list-level-style-bullet>`)).join('')}</text:list-style>`;
  const cell = (name: string, extra = '') => `<style:style style:name="${name}" style:family="table-cell"><style:table-cell-properties fo:border="0.5pt solid #999999" fo:padding="0.12cm"${extra}/></style:style>`;
  zip.file('content.xml', `<?xml version="1.0" encoding="UTF-8"?><office:document-content ${ns}><office:automatic-styles>${automatic}${listStyle('Bullets', false)}${listStyle('Numbers', true)}${cell('Cell')}${cell('HeadCell', ' fo:background-color="#eef0f6"')}<style:style style:name="Break" style:family="paragraph"><style:paragraph-properties fo:break-after="page"/></style:style><style:style style:name="Rule" style:family="paragraph"><style:paragraph-properties fo:border-bottom="0.5pt solid #999999"/></style:style></office:automatic-styles><office:body><office:text>${content}</office:text></office:body></office:document-content>`);
  const head = (n: number, size: number) => `<style:style style:name="H${n}" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:margin-top="0.3cm" fo:margin-bottom="0.15cm"/><style:text-properties fo:font-size="${size}pt" fo:font-weight="bold"/></style:style>`;
  const footer = body.footer || body.pageNumbers ? `<style:footer><text:p>${xml(body.footer)}${body.pageNumbers ? ' <text:page-number text:select-page="current"/>' : ''}</text:p></style:footer>` : '';
  zip.file('styles.xml', `<?xml version="1.0" encoding="UTF-8"?><office:document-styles ${ns}><office:styles><style:style style:name="Standard" style:family="paragraph"><style:paragraph-properties fo:margin-bottom="0.2cm"/><style:text-properties fo:font-size="11pt"/></style:style>${head(1, 20)}${head(2, 15)}${head(3, 12.5)}</office:styles><office:automatic-styles><style:page-layout style:name="A4"><style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin="2cm"/><style:header-style/><style:footer-style/></style:page-layout></office:automatic-styles><office:master-styles><style:master-page style:name="Standard" style:page-layout-name="A4">${body.header ? `<style:header><text:p>${xml(body.header)}</text:p></style:header>` : ''}${footer}</style:master-page></office:master-styles></office:document-styles>`);
  zip.file('META-INF/manifest.xml', `<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>${pictures.map((p) => `<manifest:file-entry manifest:full-path="${p}" manifest:media-type="image/${p.endsWith('png') ? 'png' : 'jpeg'}"/>`).join('')}</manifest:manifest>`);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.oasis.opendocument.text', compression: 'DEFLATE' });
}

export async function exportBody(body: PageBody, title: string, format: Format): Promise<Exported> {
  const mime = FORMAT_MIME[format];
  const plain = (value: string): Blob => new Blob([value], { type: mime.startsWith('text/') ? `${mime};charset=utf-8` : mime });
  const usable = format === 'docx' || format === 'pdf' || format === 'odt' || format === 'rtf' ? { ...body, doc: await usablePictures(body.doc) } : body;
  const out: Record<Format, () => Blob | Promise<Blob>> = {
    docx: () => toDocx(usable, title),
    pdf: () => toPdf(usable, title),
    odt: () => toOdt(usable),
    rtf: () => plain(toRtf(usable)),
    html: () => plain(toHtml(body, title)),
    md: () => plain(toMarkdown(body.doc)),
    txt: () => plain(`${[body.header, bodyText(body), body.footer].filter(Boolean).join('\n\n')}\n`),
    json: () => plain(JSON.stringify({ title, ...body }, null, 2)),
  };
  return { name: `${fileSlug(title)}.${format}`, mime, blob: await out[format]() };
}
