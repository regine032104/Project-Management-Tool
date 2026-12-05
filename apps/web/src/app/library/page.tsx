"use client";
import { useDeferredValue, useState, type ChangeEvent, type FormEvent } from "react";
import { formatCitation, safeUrl, toBibTeX, type CitationStyle, type Reference, type ReferenceDraft, type ReferenceType } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { Icon } from "@/components/icons";
import { CopyButton, Empty, Field, Filter, FilterBar, Glide, Modal, PageHeader, PageTransition, SearchField, Segmented } from "@/components/ui";
import { downloadText } from "@/lib/download";
import { ACCEPTED, lookUp, readReferenceFile } from "@/lib/importFile";

const TYPES: { id: ReferenceType; label: string }[] = [{ id: "article", label: "Journal article" }, { id: "book", label: "Book" }, { id: "conference", label: "Conference paper" }, { id: "report", label: "Report" }, { id: "web", label: "Website" }];
const typeLabel = (t: ReferenceType) => TYPES.find((x) => x.id === t)?.label ?? t;

export default function References() {
  const { data, canEdit } = useWorkspace();
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState("");
  const [type, setType] = useState("");
  const [read, setRead] = useState("");
  const [style, setStyle] = useState<CitationStyle>("apa");
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const tags = [...new Set(data.library_references.flatMap((r) => r.tags))].sort();
  const references = useDeferredValue(data.library_references);
  const shown = references
    .filter((r) => (!tag || r.tags.includes(tag)) && (!type || r.type === type) && (!read || r.is_read === (read === "read"))
      && `${r.title} ${r.authors.join(" ")} ${r.venue} ${r.year ?? ""} ${r.notes} ${r.abstract}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => a.title.localeCompare(b.title));
  const current = data.library_references.find((r) => r.id === selected);
  const filtering = !!(query || tag || type || read);

  return (
    <PageTransition>
      <PageHeader title="References" note="Sources you have collected, ready to cite.">
        <button className="btn-quiet" disabled={!shown.length} title="Download this list as a BibTeX file" onClick={() => downloadText("references.bib", toBibTeX(shown))}><Icon name="download" className="size-4" />Export</button>
        {canEdit && <button className="btn-primary" onClick={() => setAdding(true)}><Icon name="plus" className="size-4" />Add reference</button>}
      </PageHeader>
      <FilterBar active={filtering} onClear={() => { setQuery(""); setTag(""); setType(""); setRead(""); }}>
        <SearchField label="Search references" placeholder="Search title, author, notes" className="max-w-64" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Filter label="Type" value={type} onChange={setType} options={[{ id: "", label: "All types" }, ...TYPES]} />
        <Filter label="Read or not" value={read} onChange={setRead} options={[{ id: "", label: "Read and unread" }, { id: "unread", label: "Unread" }, { id: "read", label: "Read" }]} />
        {!!tags.length && <Filter label="Tag" value={tag} onChange={setTag} options={[{ id: "", label: "All tags" }, ...tags.map((t) => ({ id: t, label: t }))]} />}
      </FilterBar>
      <div className="mb-4 flex"><Segmented label="Citation style" value={style} onChange={setStyle} options={[{ id: "apa", label: "APA 7" }, { id: "ieee", label: "IEEE" }]} /></div>
      {shown.length ? (
        <ul className="group-list">
          {shown.map((r) => (
            <Glide key={r.id} id={`reference-${r.id}`} still={!!current || adding}>
              <li>
                <button onClick={() => setSelected(r.id)} className="row">
                  <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${r.is_read ? "bg-transparent" : "bg-accent"}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-[1.0625rem] font-semibold leading-snug">{r.title}</span>
                    <span className="text-[0.8125rem] text-muted">{[r.authors.join("; ") || "Unknown author", r.year ?? "No year", r.venue, typeLabel(r.type), r.is_read ? "Read" : "Unread"].filter(Boolean).join(" · ")}</span>
                  </span>
                  <Icon name="forward" className="size-4 text-muted" />
                </button>
              </li>
            </Glide>
          ))}
        </ul>
      ) : <Empty icon="references">{filtering ? "No references match these filters." : "No references yet. Add one from a file or a web link."}</Empty>}
      {current && <Detail key={`${current.id}-${style}`} item={current} style={style} onClose={() => setSelected(null)} />}
      {adding && <AddReference onClose={() => setAdding(false)} />}
    </PageTransition>
  );
}

function Detail({ item, style, onClose }: { item: Reference; style: CitationStyle; onClose: () => void }) {
  const { update, remove, fail, canEdit } = useWorkspace();
  const [notes, setNotes] = useState<string | null>(null);
  const citation = formatCitation(item, style);
  const href = safeUrl(item.doi ? `https://doi.org/${item.doi}` : item.url);
  return (
    <Modal title="Reference" onClose={onClose}>
      {(close) => (
      <div className="space-y-4">
        <h3 className="break-words text-[1.375rem] font-bold leading-snug tracking-[-0.015em]">{item.title}</h3>
        <blockquote className="break-words rounded-2xl bg-sunken p-4 text-[0.9375rem]">{citation}</blockquote>
        <div className="flex flex-wrap gap-2">
          <CopyButton label="Copy citation" text={() => citation} onError={fail} />
          {href && <a className="btn-quiet" href={href} target="_blank" rel="noopener noreferrer"><Icon name="link" className="size-4" />Open source</a>}
          {canEdit && <button className="btn-quiet" onClick={() => void update("library_references", item.id, { is_read: !item.is_read })}><Icon name="done" className="size-4" />Mark as {item.is_read ? "unread" : "read"}</button>}
        </div>
        {item.abstract && <p className="break-words text-sm text-muted">{item.abstract}</p>}
        <Field label="Notes"><textarea className="field min-h-24" readOnly={!canEdit} value={notes ?? item.notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        {canEdit && (
          <div className="flex justify-between">
            <button className="btn-danger" onClick={async () => { if (window.confirm("Remove this reference?") && (await remove("library_references", item.id))) close(); }}><Icon name="trash" className="size-4" />Remove</button>
            <button className="btn-primary" disabled={notes === null} onClick={async () => { if (notes !== null && (await update("library_references", item.id, { notes }))) setNotes(null); }}>Save notes</button>
          </div>
        )}
      </div>
      )}
    </Modal>
  );
}

const BLANK = { type: "article" as ReferenceType, title: "", authors: "", year: "", venue: "", volume: "", issue: "", pages: "", doi: "", url: "", abstract: "", tags: "" };
const toForm = (r: ReferenceDraft): typeof BLANK => ({ ...r, authors: r.authors.join("; "), tags: r.tags.join(", "), year: r.year ? String(r.year) : "" });
const split = (s: string, separator: string) => s.split(separator).map((x) => x.trim()).filter(Boolean);

function AddReference({ onClose }: { onClose: () => void }) {
  const { data, store, insert, error, fail } = useWorkspace();
  const [f, setF] = useState(BLANK);
  const [link, setLink] = useState("");
  const [many, setMany] = useState<ReferenceDraft[]>([]);
  const [attachment, setAttachment] = useState<File | null>(null);
  const [keep, setKeep] = useState(true);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");

  async function fill(label: string, work: () => Promise<void>) {
    setBusy(label);
    setNote("");
    try { await work(); } catch (e) { setNote(e instanceof Error ? e.message : "That could not be read."); }
    setBusy("");
  }
  function use(list: ReferenceDraft[], file: File | null) {
    setAttachment(file);
    if (list.length > 1) { setMany(list); setNote(`${list.length} references found in this file.`); return; }
    setMany([]);
    setF(toForm(list[0]));
    setNote("Filled in. Please check the details before saving.");
  }
  function pick(e: ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    input.value = "";
    if (file) void fill("Reading the file…", async () => use(await readReferenceFile(file), /\.(pdf|docx)$/i.test(file.name) ? file : null));
  }
  const fromLink = () => {
    if (link.trim()) void fill("Reading the link…", async () => {
      const { reference, pdf } = await lookUp(link);
      use([reference], pdf ? new File([pdf], `${reference.title.replace(/[^\p{L}\p{N} ]+/gu, "").slice(0, 60).trim() || "reference"}.pdf`, { type: "application/pdf" }) : null);
    });
  };

  async function addAll(close: () => void) {
    setBusy("Adding…");
    const titles = new Set(data.library_references.map((r) => r.title.toLowerCase()));
    for (const entry of many) {
      if (titles.has(entry.title.toLowerCase())) continue;
      if (!(await insert("library_references", { ...entry, added_by: data.userId }))) { setBusy(""); return; }
      titles.add(entry.title.toLowerCase());
    }
    close();
  }
  async function submit(e: FormEvent, close: () => void) {
    e.preventDefault();
    setBusy("Saving…");
    const ok = await insert("library_references", {
      ...f, title: f.title.trim(), authors: split(f.authors, ";"), tags: split(f.tags, ","), year: Number.parseInt(f.year, 10) || null,
      doi: f.doi.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, ""), added_by: data.userId,
    });
    if (ok && attachment && keep) {
      try {
        const mime = attachment.type || "application/octet-stream";
        const version = 1 + Math.max(0, ...data.documents.filter((d) => d.name === attachment.name && !d.project_id).map((d) => d.version));
        const path = await store.upload("documents", attachment.name, attachment, mime);
        await insert("documents", { name: attachment.name, path, mime, size_bytes: attachment.size, version, uploaded_by: data.userId });
      } catch (x) { fail(x); }
    }
    setBusy("");
    if (ok) close();
  }

  const input = (key: keyof typeof f, label: string, props: object = {}) => (
    <Field label={label}><input className="field" value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} {...props} /></Field>
  );
  return (
    <Modal title="Add reference" onClose={onClose}>
      {(close) => (
      <div className="space-y-4">
        <section className="space-y-3 rounded-2xl bg-sunken/60 p-3.5">
          <h3 className="text-[0.9375rem] font-bold">Fill in automatically</h3>
          <label className="btn-primary w-full focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent has-disabled:opacity-50"><Icon name="upload" className="size-4" />Choose a file from this computer<input type="file" accept={ACCEPTED} className="sr-only" disabled={!!busy} onChange={pick} /></label>
          <p className="px-1 text-[0.8125rem] text-muted">PDF, Word (.docx), BibTeX (.bib), RIS (.ris), text or saved web page.</p>
          <div className="flex gap-2">
            <input className="field" aria-label="Web link or DOI" placeholder="Or paste a web link or DOI" value={link} onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); fromLink(); } }} />
            <button type="button" className="btn-quiet" disabled={!!busy || !link.trim()} onClick={fromLink}><Icon name="link" className="size-4" />Fill</button>
          </div>
          <p role="status" className="px-1 text-sm font-medium empty:hidden">{busy || note}</p>
          {many.length > 1 && <button type="button" className="btn-primary w-full" disabled={!!busy} onClick={() => void addAll(close)}>Add all {many.length}</button>}
        </section>
        {many.length <= 1 && (
          <form onSubmit={(e) => void submit(e, close)} className="space-y-4">
            <Field label="Type"><select className="field" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as ReferenceType })}>{TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></Field>
            {input("title", "Title", { required: true, pattern: ".*\\S.*" })}
            {input("authors", "Authors (separate with ;)", { placeholder: "Family, Given; Family, Given" })}
            <div className="grid grid-cols-2 gap-3">
              {input("year", "Year", { inputMode: "numeric" })}
              {input("venue", "Journal, publisher or site")}
              {input("volume", "Volume")}
              {input("issue", "Issue")}
              {input("pages", "Pages")}
              {input("doi", "DOI")}
            </div>
            {input("url", "Web address")}
            <Field label="Summary"><textarea className="field min-h-20" value={f.abstract} onChange={(e) => setF({ ...f, abstract: e.target.value })} /></Field>
            {input("tags", "Tags (separate with ,)")}
            {attachment && (
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[0.9375rem]"><input type="checkbox" className="check" checked={keep} onChange={(e) => setKeep(e.target.checked)} /><span className="min-w-0 truncate">Also keep {attachment.name} in Files</span></label>
            )}
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
            <button className="btn-primary w-full" disabled={!!busy}>Save reference</button>
          </form>
        )}
      </div>
      )}
    </Modal>
  );
}
