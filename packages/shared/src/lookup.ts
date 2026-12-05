import { parseBibTeX, type ReferenceDraft } from './citations';
import type { ReferenceType } from './types';

/** Reads reference details out of files and web pages, so the form can be filled in for the user. */

export const emptyReference = (): ReferenceDraft => ({ type: 'web', title: '', authors: [], year: null, venue: '', volume: '', issue: '', pages: '', doi: '', url: '', abstract: '', tags: [] });

/** The first DOI in a piece of text, without trailing punctuation. */
export function findDoi(text: string): string {
  const match = /\b10\.\d{4,9}\/[^\s"'<>\\{}|^`]+/.exec(text);
  if (!match) return '';
  let doi = match[0].replace(/[.,;:\]]+$/, '');
  // A closing bracket belongs to the DOI only when it was opened inside it.
  while (doi.endsWith(')') && doi.split('(').length < doi.split(')').length) doi = doi.slice(0, -1);
  return doi;
}

const yearIn = (text: string) => Number(/\b(1[5-9]\d\d|20\d\d)\b/.exec(text)?.[1]) || null;
const clean = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Later values win only where they actually say something. */
export function mergeReference(base: ReferenceDraft, better: ReferenceDraft): ReferenceDraft {
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(better)) {
    if (value !== null && value !== '' && !(Array.isArray(value) && !value.length)) out[key] = value;
  }
  return out as unknown as ReferenceDraft;
}

export function parseRIS(source: string): ReferenceDraft[] {
  const kinds: Record<string, ReferenceType> = { JOUR: 'article', BOOK: 'book', CHAP: 'book', CONF: 'conference', CPAPER: 'conference', RPRT: 'report' };
  const out: ReferenceDraft[] = [];
  let ref = emptyReference();
  let start = '';
  let end = '';
  for (const line of source.split(/\r?\n/)) {
    const match = /^([A-Z][A-Z0-9]) {2}-(?: (.*))?$/.exec(line);
    if (!match) continue;
    const [, tag, raw = ''] = match;
    const value = raw.trim();
    if (tag === 'TY') { ref = { ...emptyReference(), type: kinds[value] ?? 'web' }; start = end = ''; }
    else if (tag === 'TI' || tag === 'T1') ref.title = value;
    else if (tag === 'AU' || tag === 'A1') ref.authors = [...ref.authors, value];
    else if (tag === 'PY' || tag === 'Y1') ref.year = yearIn(value);
    else if (['JO', 'JF', 'T2', 'PB'].includes(tag)) ref.venue ||= value;
    else if (tag === 'VL') ref.volume = value;
    else if (tag === 'IS') ref.issue = value;
    else if (tag === 'SP') start = value;
    else if (tag === 'EP') end = value;
    else if (tag === 'DO') ref.doi = findDoi(value) || value;
    else if (tag === 'UR') ref.url ||= value;
    else if (tag === 'AB' || tag === 'N2') ref.abstract = value;
    else if (tag === 'KW') ref.tags = [...ref.tags, value];
    else if (tag === 'ER') {
      ref.pages = [start, end].filter(Boolean).join('-');
      if (ref.title) out.push(ref);
      ref = emptyReference();
    }
  }
  return out;
}

/** BibTeX or RIS, whichever the text is. */
export const parseReferenceList = (text: string): ReferenceDraft[] => (/^TY {2}- /m.test(text) ? parseRIS(text) : parseBibTeX(text));

interface CrossrefWork {
  type?: string; title?: string[]; author?: { given?: string; family?: string; name?: string }[]; issued?: { 'date-parts'?: number[][] };
  'container-title'?: string[]; publisher?: string; volume?: string; issue?: string; page?: string; DOI?: string; abstract?: string;
}

export function fromCrossref(work: CrossrefWork): ReferenceDraft {
  const kinds: Record<string, ReferenceType> = { 'journal-article': 'article', book: 'book', monograph: 'book', 'edited-book': 'book', 'book-chapter': 'book', 'proceedings-article': 'conference', report: 'report' };
  return {
    ...emptyReference(),
    type: kinds[work.type ?? ''] ?? 'web',
    title: clean(decodeEntities(work.title?.[0] ?? '')),
    authors: (work.author ?? []).map((a) => (a.family ? [a.family, a.given].filter(Boolean).join(', ') : a.name ?? '')).filter(Boolean),
    year: work.issued?.['date-parts']?.[0]?.[0] ?? null,
    venue: decodeEntities(work['container-title']?.[0] ?? work.publisher ?? ''),
    volume: work.volume ?? '', issue: work.issue ?? '', pages: work.page ?? '', doi: work.DOI ?? '',
    abstract: clean(decodeEntities((work.abstract ?? '').replace(/<[^>]+>/g, ' '))),
  };
}

function decodeEntities(text: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };
  return text.replace(/&(#x?[0-9a-f]+|\w+);/gi, (whole, code: string) => {
    if (code[0] !== '#') return named[code.toLowerCase()] ?? whole;
    const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
  });
}

/** Reads the citation tags publishers put in a page, then the ordinary title and sharing tags. */
export function fromHtml(html: string, url: string): ReferenceDraft {
  const meta = new Map<string, string[]>();
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attributes: Record<string, string> = {};
    for (const [, name, double, single] of tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attributes[name.toLowerCase()] = double ?? single ?? '';
    const key = (attributes.name || attributes.property || attributes.itemprop || '').toLowerCase();
    const value = clean(decodeEntities(attributes.content ?? ''));
    if (key && value) meta.set(key, [...(meta.get(key) ?? []), value]);
  }
  const first = (...keys: string[]) => keys.map((k) => meta.get(k)?.[0]).find(Boolean) ?? '';
  const all = (...keys: string[]) => keys.map((k) => meta.get(k)).find((v) => v?.length) ?? [];
  const pageTitle = clean(decodeEntities(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? ''));
  const published = /"datePublished"\s*:\s*"([^"]+)"/.exec(html)?.[1] ?? '';
  const host = /^https?:\/\/(?:www\.)?([^/?#:]+)/i.exec(url)?.[1] ?? '';
  const type: ReferenceType = first('citation_journal_title') ? 'article'
    : first('citation_conference_title') ? 'conference'
    : first('citation_isbn') ? 'book'
    : first('citation_technical_report_institution') ? 'report' : 'web';
  return {
    ...emptyReference(),
    type,
    title: first('citation_title', 'og:title', 'dc.title', 'twitter:title') || pageTitle,
    authors: all('citation_author', 'dc.creator', 'author', 'article:author').filter((a) => !/^https?:/i.test(a)),
    year: yearIn(first('citation_publication_date', 'citation_date', 'citation_online_date', 'dc.date', 'article:published_time', 'datepublished', 'date') || published),
    venue: first('citation_journal_title', 'citation_conference_title', 'citation_technical_report_institution', 'citation_publisher', 'og:site_name') || host,
    volume: first('citation_volume'), issue: first('citation_issue'),
    pages: [first('citation_firstpage'), first('citation_lastpage')].filter(Boolean).join('-'),
    doi: findDoi(first('citation_doi', 'dc.identifier', 'prism.doi', 'doi')),
    url,
    abstract: first('citation_abstract', 'dc.description', 'og:description', 'description'),
  };
}

const nameFromFile = (filename: string) => clean(filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));

/** A best guess from the words of a document: its first real line, a year and a DOI. */
export function fromText(text: string, filename: string): ReferenceDraft {
  const title = text.split(/\r?\n/).map(clean).find((line) => line.length >= 8 && /\p{L}{3}/u.test(line)) ?? nameFromFile(filename);
  const doi = findDoi(text);
  return { ...emptyReference(), type: doi ? 'article' : 'report', title: title.slice(0, 300), year: yearIn(text.slice(0, 3000)), doi };
}

/** Reads the uncompressed details most PDFs carry. Used where a full PDF reader is not available. */
export function fromPdfBytes(bytes: Uint8Array, filename: string): ReferenceDraft {
  let raw = '';
  for (let i = 0; i < bytes.length; i += 32768) raw += String.fromCharCode(...bytes.subarray(i, i + 32768));
  const utf8 = (s: string) => { try { return decodeURIComponent(escape(s)); } catch { return s; } };
  const element = (name: string) => new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(raw)?.[1] ?? '';
  const items = (block: string) => [...block.matchAll(/<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/g)].map((m) => clean(decodeEntities(utf8(m[1])))).filter(Boolean);
  const info = /\/Title\s*\(((?:\\.|[^\\)]){4,400})\)/.exec(raw)?.[1].replace(/\\(.)/g, '$1') ?? '';
  const doi = findDoi(element('prism:doi') || element('pdfx:doi') || raw);
  const title = items(element('dc:title'))[0] || (/^[\x20-\x7e]+$/.test(info) ? clean(info) : '') || nameFromFile(filename);
  return { ...emptyReference(), type: doi ? 'article' : 'report', title, authors: items(element('dc:creator')), year: yearIn(element('prism:coverDate') || element('xmp:CreateDate')), doi };
}

export interface FetchedPage { url: string; contentType: string; text(): Promise<string>; bytes(): Promise<Uint8Array> }
export type PageFetcher = (url: string) => Promise<FetchedPage>;

export async function lookupDoi(doi: string, fetchPage: PageFetcher): Promise<ReferenceDraft> {
  const page = await fetchPage(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
  return fromCrossref((JSON.parse(await page.text()) as { message: CrossrefWork }).message);
}

/** Accepts a web address or a DOI. A PDF is also handed back so it can be kept or read more closely. */
export async function lookupLink(input: string, fetchPage: PageFetcher): Promise<{ reference: ReferenceDraft; pdf?: Uint8Array }> {
  const value = input.trim();
  if (/^(doi:\s*|https?:\/\/(dx\.)?doi\.org\/)?10\.\d{4,9}\//i.test(value)) {
    const doi = findDoi(value);
    return { reference: { ...(await lookupDoi(doi, fetchPage)), doi, url: `https://doi.org/${doi}` } };
  }
  const address = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  const page = await fetchPage(address);
  const isPdf = page.contentType.includes('pdf');
  const pdf = isPdf ? await page.bytes() : undefined;
  const found = pdf ? { ...fromPdfBytes(pdf, page.url.split(/[?#]/)[0].split('/').pop() ?? 'document'), url: page.url } : fromHtml(await page.text(), page.url);
  if (!found.doi) return { reference: found, pdf };
  // The DOI registry has the most reliable record; the page still stands if it cannot be reached.
  const registered = await lookupDoi(found.doi, fetchPage).catch(() => null);
  return { reference: registered ? { ...mergeReference(found, registered), url: found.url } : found, pdf };
}
