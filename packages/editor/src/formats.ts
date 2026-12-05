export const FORMATS = [
  { id: 'docx', label: 'Word (.docx)' }, { id: 'pdf', label: 'PDF (.pdf)' }, { id: 'odt', label: 'OpenDocument (.odt)' }, { id: 'rtf', label: 'Rich Text (.rtf)' },
  { id: 'html', label: 'Web page (.html)' }, { id: 'md', label: 'Markdown (.md)' }, { id: 'txt', label: 'Plain text (.txt)' }, { id: 'json', label: 'Data (.json)' },
] as const;
export type Format = (typeof FORMATS)[number]['id'];

export const FORMAT_MIME: Record<Format, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
  odt: 'application/vnd.oasis.opendocument.text',
  rtf: 'application/rtf',
  html: 'text/html',
  md: 'text/markdown',
  txt: 'text/plain',
  json: 'application/json',
};

export const FORMAT_NOTES: Record<Format, string> = {
  docx: 'Keeps text, tables, pictures and most formatting.',
  pdf: 'Uses one font. Some symbols and non-Latin alphabets may be missing.',
  odt: 'Keeps text, tables and pictures. Some spacing is simplified.',
  rtf: 'Keeps text, tables and pictures. Fonts and colors are simplified.',
  html: 'Keeps almost everything in one file that opens in any browser.',
  md: 'Keeps text structure and embeds pictures. Some Markdown readers may hide the pictures.',
  txt: 'Keeps words only.',
  json: 'Keeps the full document structure for use in software.',
};

export const fileSlug = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'document';
