import { findDoi, fromHtml, fromPdfBytes, fromText, lookupLink, mergeReference, parseReferenceList, type PageFetcher, type ReferenceDraft } from '@cohivra/shared';
import { File } from 'expo-file-system';

const fetchPage: PageFetcher = async (url) => {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 20000);
  try {
    const response = await fetch(url, { signal: stop.signal, headers: { accept: 'text/html,application/xhtml+xml,application/pdf,application/json;q=0.9,*/*;q=0.8' } });
    if (!response.ok) throw new Error(`That site answered with an error (${response.status}).`);
    // The body is read before the time limit is lifted.
    const body = await response.arrayBuffer();
    return {
      url: response.url || url,
      contentType: response.headers.get('content-type') ?? '',
      text: async () => new TextDecoder().decode(body),
      bytes: async () => new Uint8Array(body),
    };
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('That site')) throw e;
    throw new Error('That link could not be reached. Check the address and your connection.');
  } finally {
    clearTimeout(timer);
  }
};

export const lookUp = (input: string) => lookupLink(input, fetchPage);

/** A DOI leads to the official record. Without a connection, what the file said is kept. */
async function withRegistry(found: ReferenceDraft): Promise<ReferenceDraft> {
  if (!found.doi) return found;
  return lookUp(found.doi).then((r) => ({ ...mergeReference(found, r.reference), url: found.url || r.reference.url }), () => found);
}

/** One reference from a document, or many from a BibTeX or RIS list. */
export async function readReferenceFile(uri: string, name: string): Promise<{ list: ReferenceDraft[]; note: string }> {
  const file = new File(uri);
  const ext = name.toLowerCase().split('.').pop() ?? '';
  const one = async (found: ReferenceDraft, note = '') => ({ list: [await withRegistry(found)], note });
  if (ext === 'pdf') return one(fromPdfBytes(new Uint8Array(await file.arrayBuffer()), name), 'The phone reads only the basic details of a PDF, so check them.');
  if (ext === 'html' || ext === 'htm') return one(fromHtml(await file.text(), ''));
  if (['bib', 'ris', 'txt', 'md'].includes(ext)) {
    const text = await file.text();
    const list = parseReferenceList(text);
    if (list.length) return { list, note: '' };
    if (ext === 'txt' || ext === 'md') return one(fromText(text, name));
    throw new Error('No references were found in this file.');
  }
  const named = { ...fromText('', name), doi: findDoi(name) };
  return one(named, 'The phone can only take the title from this kind of file. The computer version also reads Word files.');
}
