import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { bullets, checklist, heading, newBody, para, table, text, type PageBody } from '@cohivra/shared';
import { exportBody, FORMATS } from '../src/export';

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWYEBgAAAABJRU5ErkJggg==';

const body: PageBody = {
  ...newBody([
    heading(1, 'Improve <Dashboard> & layout'),
    { type: 'paragraph', attrs: { textAlign: 'center', lineHeight: '1.5' }, content: [text('Bold words', [{ type: 'bold' }]), text(' and a link', [{ type: 'link', attrs: { href: 'https://example.com/?a=1&b=2' } }]), text(' colored', [{ type: 'textStyle', attrs: { color: '#aa0000', fontSize: '14pt' } }, { type: 'highlight', attrs: { color: '#fff2a8' } }])] },
    { type: 'image', attrs: { src: PIXEL, alt: 'Screenshot', width: 60, align: 'center', notes: ['Move this button'] } },
    para('Make the cards line up.'),
    bullets(['One', 'Two']),
    bullets(['First', 'Second'], 'orderedList'),
    checklist([{ text: 'Done thing', done: true }, { text: 'Open thing', done: false }]),
    table(['Task', 'Owner'], [['Fix header', 'Ana'], ['Write tests', 'Ben']]),
    { type: 'pageBreak' },
    { type: 'horizontalRule' },
    { type: 'codeBlock', content: [text('const a = 1;\nconst b = 2;')] },
  ]),
  header: 'Cohivra', footer: 'Private', pageNumbers: true,
};

/** Every opening tag has its matching close, in order. */
function balanced(xml: string) {
  const open: string[] = [];
  for (const [, close, name, rest] of xml.matchAll(/<(\/?)([A-Za-z][\w:.-]*)((?:"[^"]*"|[^">])*)>/g)) {
    if (close) assert.equal(open.pop(), name, `unexpected </${name}>`);
    else if (!rest.endsWith('/')) open.push(name!);
  }
  assert.deepEqual(open, []);
}

test('every format produces a file', async () => {
  for (const { id } of FORMATS) {
    const out = await exportBody(body, 'Improve Dashboard Layout', id);
    assert.equal(out.name, `improve-dashboard-layout.${id}`);
    assert.ok(out.blob.size > 100, `${id} is empty`);
  }
});

test('a Word file keeps headings, tables, lists, links, screenshots and page breaks', async () => {
  const out = await exportBody(body, 'T', 'docx');
  const buffer = Buffer.from(await out.blob.arrayBuffer());
  const { value } = await mammoth.convertToHtml({ buffer });
  for (const part of ['<h1>Improve &lt;Dashboard&gt; &amp; layout</h1>', '<strong>Bold words</strong>', 'href="https://example.com/?a=1&amp;b=2"', '<img ', 'Move this button', '<table>', 'Fix header', '<ol>', '<ul>', 'Done thing', 'const b = 2;']) assert.ok(value.includes(part), `missing ${part}`);
  const zip = await JSZip.loadAsync(buffer);
  assert.ok(Object.keys(zip.files).some((f) => f.startsWith('word/media/')));
  assert.match(await zip.file('word/document.xml')!.async('string'), /<w:br w:type="page"\s*\/>/);
});

test('an OpenDocument file is well formed and holds the picture', async () => {
  const bytes = Buffer.from(await (await exportBody(body, 'T', 'odt')).blob.arrayBuffer());
  assert.equal(bytes.subarray(30, 38).toString(), 'mimetype');
  const zip = await JSZip.loadAsync(bytes);
  assert.ok(zip.file('Pictures/image1.png'));
  for (const name of ['content.xml', 'styles.xml', 'META-INF/manifest.xml']) balanced(await zip.file(name)!.async('string'));
});

test('PDF, RTF, text and web page', async () => {
  const read = async (id: 'pdf' | 'rtf' | 'txt' | 'html' | 'md') => (await exportBody(body, 'T', id)).blob.text();
  assert.ok((await read('pdf')).startsWith('%PDF-'));
  assert.ok((await read('rtf')).startsWith('{\\rtf1'));
  assert.match(await read('txt'), /Make the cards line up\./);
  assert.ok((await read('html')).includes('Improve &#60;Dashboard&#62;') || (await read('html')).includes('Improve &lt;Dashboard&gt;'));
  assert.match(await read('md'), /\| Task \| Owner \|/);
});
