import type { Reference, ReferenceType } from './types';

export type ReferenceDraft = Pick<Reference, 'type' | 'title' | 'authors' | 'year' | 'venue' | 'volume' | 'issue' | 'pages' | 'doi' | 'url' | 'abstract' | 'tags'>;
export type CitationStyle = 'apa' | 'ieee';

/** Accepts "Family, Given" or "Given Family". */
function nameParts(author: string): { family: string; initials: string } {
  const [a, b] = author.split(',').map((x) => x.trim());
  const words = author.trim().split(/\s+/);
  const family = b !== undefined ? a : words.at(-1) ?? '';
  const given = b !== undefined ? b : words.slice(0, -1).join(' ');
  const initials = given.split(/[\s.]+/).filter(Boolean).map((w) => w.split('-').map((p) => `${p[0]}.`).join('-')).join(' ');
  return { family, initials };
}

function joinNames(names: string[], and: string, serial: boolean): string {
  if (names.length < 2) return names[0] ?? '';
  if (names.length === 2) return `${names[0]}${serial ? ',' : ''} ${and} ${names[1]}`;
  return `${names.slice(0, -1).join(', ')}, ${and} ${names.at(-1)}`;
}

const link = (r: ReferenceDraft) => (r.doi ? `https://doi.org/${r.doi}` : r.url);
const sentence = (s: string) => (/[.?!]$/.test(s) ? s : `${s}.`);

export function formatCitation(r: ReferenceDraft, style: CitationStyle): string {
  if (style === 'apa') {
    const names = r.authors.map((a) => { const n = nameParts(a); return n.initials ? `${n.family}, ${n.initials}` : n.family; });
    const who = joinNames(names, '&', true);
    const year = `(${r.year ?? 'n.d.'}).`;
    const lead = who ? `${sentence(who)} ${year} ${sentence(r.title)}` : `${sentence(r.title)} ${year}`;
    const volume = r.volume ? `${r.volume}${r.issue ? `(${r.issue})` : ''}` : '';
    const source = [r.venue, volume, r.pages].filter(Boolean).join(', ');
    return [lead, source && sentence(source), link(r)].filter(Boolean).join(' ');
  }
  const names = r.authors.map((a) => { const n = nameParts(a); return `${n.initials} ${n.family}`.trim(); });
  const who = joinNames(names, 'and', names.length > 2);
  const title = r.type === 'book' ? r.title : `"${r.title},"`;
  const rest = [r.venue, r.volume && `vol. ${r.volume}`, r.issue && `no. ${r.issue}`, r.pages && `pp. ${r.pages}`, r.year && String(r.year), r.doi && `doi: ${r.doi}`].filter(Boolean).join(', ');
  const head = [who && `${who},`, title].filter(Boolean).join(' ');
  const body = rest ? `${head}${r.type === 'book' ? ',' : ''} ${rest}.` : `${head.replace(/,"$/, '."')}`;
  return !r.doi && r.url ? `${body} [Online]. Available: ${r.url}` : body;
}

const bibType: Record<ReferenceType, string> = { article: 'article', book: 'book', conference: 'inproceedings', report: 'techreport', web: 'misc' };

export function toBibTeX(refs: ReferenceDraft[]): string {
  const used = new Map<string, number>();
  return refs.map((r) => {
    const base = `${r.authors[0] ? nameParts(r.authors[0]).family : 'ref'}${r.year ?? ''}`.replace(/[^A-Za-z0-9]/g, '') || 'ref';
    const seen = used.get(base) ?? 0;
    used.set(base, seen + 1);
    const venueField = { article: 'journal', conference: 'booktitle', book: 'publisher', report: 'institution', web: 'howpublished' }[r.type];
    const fields: [string, string][] = [
      ['title', r.title], ['author', r.authors.join(' and ')], ['year', r.year ? String(r.year) : ''], [venueField, r.venue],
      ['volume', r.volume], ['number', r.issue], ['pages', r.pages.replace(/[–-]+/, '--')], ['doi', r.doi], ['url', r.url],
      ['abstract', r.abstract], ['keywords', r.tags.join(', ')],
    ];
    const body = fields.filter(([, v]) => v).map(([k, v]) => `  ${k} = {${v.replace(/[{}]/g, '')}}`).join(',\n');
    return `@${bibType[r.type]}{${base}${seen ? String.fromCharCode(96 + seen) : ''},\n${body}\n}`;
  }).join('\n\n');
}

/** Small BibTeX reader: braced, quoted and bare values with nested braces. */
export function parseBibTeX(source: string): ReferenceDraft[] {
  const out: ReferenceDraft[] = [];
  const head = /@(\w+)\s*\{\s*[^,{}]*,/g;
  let match: RegExpExecArray | null;
  while ((match = head.exec(source))) {
    const kind = match[1].toLowerCase();
    const fields: Record<string, string> = {};
    let i = head.lastIndex;
    while (i < source.length) {
      const field = /^[\s,]*([\w-]+)\s*=\s*/.exec(source.slice(i));
      if (!field) break;
      i += field[0].length;
      const open = source[i];
      let value = '';
      if (open === '{' || open === '"') {
        let depth = 0;
        for (i += 1; i < source.length; i += 1) {
          const c = source[i];
          if (depth === 0 && c === (open === '{' ? '}' : '"')) { i += 1; break; }
          if (c === '{') depth += 1;
          if (c === '}') depth -= 1;
          value += c;
        }
      } else {
        value = /^[^,}\s]*/.exec(source.slice(i))![0];
        i += value.length;
      }
      fields[field[1].toLowerCase()] = value.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
    }
    head.lastIndex = i;
    if (!fields.title) continue;
    const type = (Object.keys(bibType) as ReferenceType[]).find((t) => bibType[t] === kind) ?? 'web';
    out.push({
      type, title: fields.title,
      authors: fields.author ? fields.author.split(/\s+and\s+/).map((a) => a.trim()).filter(Boolean) : [],
      year: Number.parseInt(fields.year ?? '', 10) || null,
      venue: fields.journal ?? fields.booktitle ?? fields.publisher ?? fields.institution ?? fields.howpublished ?? '',
      volume: fields.volume ?? '', issue: fields.number ?? '', pages: (fields.pages ?? '').replace(/--/g, '-'),
      doi: (fields.doi ?? '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, ''), url: fields.url ?? '', abstract: fields.abstract ?? '',
      tags: fields.keywords ? fields.keywords.split(/[,;]/).map((t) => t.trim()).filter(Boolean) : [],
    });
  }
  return out;
}

/** Only web links may be rendered as hyperlinks. */
export const safeUrl = (url: string) => (/^https?:\/\//i.test(url.trim()) ? url.trim() : null);
