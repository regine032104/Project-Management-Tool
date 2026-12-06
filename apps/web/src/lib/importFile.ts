import { emptyReference, findDoi, fromHtml, fromPdfBytes, fromText, mergeReference, parseReferenceList, type ReferenceDraft } from "@cohivra/shared";

import { supabase } from "./supabase";

export const ACCEPTED =".pdf,.docx,.bib,.ris,.txt,.md,.html,.htm";

/** Asks the app's own server to read a web page or DOI, which a browser cannot do for other sites. */
export async function lookUp(input: string): Promise<{ reference: ReferenceDraft; pdf?: Uint8Array<ArrayBuffer> }> {
  // Online, the server checks that a signed-in person is asking.
  const token = (await supabase?.auth.getSession())?.data.session?.access_token;
  const response = await fetch("/api/lookup", { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ input }) });
  const body = (await response.json().catch(() => ({}))) as { reference?: ReferenceDraft; pdf?: string; error?: string };
  if (!response.ok || !body.reference) throw new Error(body.error ?? "That link could not be read.");
  const pdf = body.pdf ? Uint8Array.from(atob(body.pdf), (c) => c.charCodeAt(0)) : undefined;
  return { reference: pdf ? mergeReference(await readPdf(pdf, body.reference.title), body.reference.doi ? body.reference : { ...emptyReference(), url: body.reference.url, type: body.reference.type }) : body.reference, pdf };
}

/** One reference from a document, or many from a BibTeX or RIS list. */
export async function readReferenceFile(file: File): Promise<ReferenceDraft[]> {
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  if (ext === "pdf") return [await withRegistry(await readPdf(new Uint8Array(await file.arrayBuffer()), file.name))];
  if (ext === "docx") return [await withRegistry(await readDocx(file))];
  if (ext === "html" || ext === "htm") return [await withRegistry(fromHtml(await file.text(), ""))];
  if (["bib", "ris", "txt", "md"].includes(ext)) {
    const text = await file.text();
    const list = parseReferenceList(text);
    if (list.length) return list;
    if (ext === "txt" || ext === "md") return [await withRegistry(fromText(text, file.name))];
    throw new Error("No references were found in this file.");
  }
  throw new Error("This kind of file cannot be read. Fill in the details by hand.");
}

/** A DOI leads to the official record. Without a connection, what the file said is kept. */
async function withRegistry(found: ReferenceDraft): Promise<ReferenceDraft> {
  if (!found.doi) return found;
  return lookUp(found.doi).then((r) => ({ ...mergeReference(found, r.reference), url: found.url || r.reference.url }), () => found);
}

async function readPdf(bytes: Uint8Array, filename: string): Promise<ReferenceDraft> {
  const embedded = fromPdfBytes(bytes, filename);
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const task = pdfjs.getDocument({ data: bytes.slice() });
  try {
    const doc = await task.promise;
    const info = (await doc.getMetadata()).info as { Title?: string; Author?: string; CreationDate?: string };
    let text = "";
    let heading = "";
    for (let n = 1; n <= Math.min(2, doc.numPages); n += 1) {
      const items = (await (await doc.getPage(n)).getTextContent()).items.flatMap((i) => ("str" in i ? [i] : []));
      if (n === 1) {
        // The title is usually the largest text on the first page.
        const largest = Math.max(0, ...items.filter((i) => i.str.trim().length > 2).map((i) => i.height));
        heading = items.filter((i) => i.height >= largest * 0.96).map((i) => i.str).join(" ").replace(/\s+/g, " ").trim().slice(0, 300);
      }
      text += items.map((i) => i.str + (i.hasEOL ? "\n" : " ")).join("");
    }
    const useful = (s?: string) => (s && s.trim().length > 4 && !/^(untitled|microsoft word|document\d*)|\.(docx?|pdf|tex)$/i.test(s.trim()) ? s.trim() : "");
    const doi = embedded.doi || findDoi(text);
    const abstract = /\babstract\b[\s.:—-]*([\s\S]{40,2500}?)(?=\n\s*(?:1\.?\s+)?(?:introduction|keywords|index terms)\b|$)/i.exec(text)?.[1].replace(/\s+/g, " ").trim() ?? "";
    return {
      ...embedded,
      type: doi ? "article" : "report",
      title: useful(info.Title) || (heading.length > 6 ? heading : fromText(text, filename).title),
      authors: embedded.authors.length ? embedded.authors : (useful(info.Author) ? info.Author!.split(/\s*(?:;|\band\b|&)\s*/).filter(Boolean) : []),
      year: embedded.year ?? (Number(/(?:19|20)\d\d/.exec(info.CreationDate ?? "")?.[0]) || null),
      doi, abstract,
    };
  } catch {
    return embedded;
  } finally {
    await task.destroy();
  }
}

/** A .docx is a zip; its title, author and text are small XML files inside it. */
async function readDocx(file: File): Promise<ReferenceDraft> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error("This Word file could not be opened.");
  const entries = new Map<string, { method: number; size: number; offset: number }>();
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n -= 1) {
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + view.getUint16(at + 28, true)));
    entries.set(name, { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), offset: view.getUint32(at + 42, true) });
    at += 46 + view.getUint16(at + 28, true) + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  async function xml(name: string): Promise<Document | null> {
    const entry = entries.get(name);
    if (!entry) return null;
    const start = entry.offset + 30 + view.getUint16(entry.offset + 26, true) + view.getUint16(entry.offset + 28, true);
    const packed = new Blob([bytes.slice(start, start + entry.size)]);
    const text = await new Response(entry.method === 8 ? packed.stream().pipeThrough(new DecompressionStream("deflate-raw")) : packed.stream()).text();
    return new DOMParser().parseFromString(text, "application/xml");
  }
  const core = await xml("docProps/core.xml");
  const field = (tag: string) => core?.getElementsByTagName(tag)[0]?.textContent?.trim() ?? "";
  const body = Array.from((await xml("word/document.xml"))?.getElementsByTagName("w:p") ?? []).map((p) => p.textContent ?? "").join("\n");
  const found = fromText(body, file.name);
  return {
    ...found,
    title: field("dc:title") || found.title,
    authors: field("dc:creator").split(/\s*;\s*/).filter(Boolean),
    year: Number(field("dcterms:created").slice(0, 4)) || found.year,
  };
}
