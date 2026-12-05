"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { bodyText, documentProject, FILE_KINDS, formatDateTime, isTicket, kindLabel, loadBody, PAGE_KINDS, savePage, TEMPLATES, type Page, type PageBody, type PageKind } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { AddFiles, useFileUpload } from "@/components/Files";
import { WorkspaceFiles } from "@/components/WorkspaceFiles";
import { Icon } from "@/components/icons";
import { Empty, Field, Filter, FilterBar, Glide, Modal, SearchField } from "@/components/ui";

const IMPORTS = ".docx,.html,.htm,.md,.txt,.json";

/** Creates a document with its first contents. */
function useNewPage() {
  const { data, store, insert, update, fail } = useWorkspace();
  const router = useRouter();
  return async (title: string, kind: PageKind, projectId: string | null, body: PageBody, open = true) => {
    try {
      const page = await insert("pages", { title, kind, project_id: projectId, created_by: data.userId });
      if (!page) return null;
      if (!(await update("pages", page.id, await savePage(store, page, body)))) return null;
      if (open) router.push(`/documents/${page.id}`, { transitionTypes: ["nav-forward"] });
      return page;
    } catch (e) { fail(e); return null; }
  };
}

export function DocumentsPanel({ project, view }: { project: string; view: "documents" | "files" }) {
  const { canEdit } = useWorkspace();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [creating, setCreating] = useState(false);
  const filtering = !!(query || project || kind);
  const written = view === "documents";
  return (
    <section aria-label={written ? "Documents" : "Files"}>
      <div className="flex flex-wrap items-start justify-between gap-x-4">
        <FilterBar active={!!(query || kind)} onClear={() => { setQuery(""); setKind(""); }}>
          <SearchField label={written ? "Search documents" : "Search files"} placeholder={written ? "Search titles and text" : "Search files"} className="max-w-64" value={query} onChange={(e) => setQuery(e.target.value)} />
          {written
            ? <Filter label="Type" value={kind} onChange={setKind} options={[{ id: "", label: "All types" }, ...PAGE_KINDS.filter((k) => k.id !== "ticket")]} />
            : <Filter label="File type" value={kind} onChange={setKind} options={[{ id: "", label: "All types" }, ...FILE_KINDS, { id: "link", label: "Links" }]} />}
        </FilterBar>
        {canEdit && <div className="mb-4 flex flex-wrap gap-2">
          {written ? (
            <>
              <Importer projectId={project || null} />
              <button className="btn-primary" onClick={() => setCreating(true)}><Icon name="plus" className="size-4" />New document</button>
            </>
          ) : <AddFiles home={{ project_id: project || null }} />}
        </div>}
      </div>
      <div className="rise">
        {written
          ? <Written query={query} project={project} kind={kind} filtering={filtering} />
          : <WorkspaceFiles query={query} project={project} kind={kind} />}
      </div>
      {creating && <NewDocument projectId={project} onClose={() => setCreating(false)} />}
    </section>
  );
}

function Written({ query, project, kind, filtering }: { query: string; project: string; kind: string; filtering: boolean }) {
  const { data, store, remove, fail, canEdit } = useWorkspace();
  const newPage = useNewPage();
  const pages = useDeferredValue(data.pages);
  const [words, setWords] = useState<Record<string, string>>({});
  const needle = query.trim().toLowerCase();
  const searching = !!needle;
  // The full text is only read once someone searches.
  useEffect(() => {
    if (!searching) return;
    let current = true;
    void Promise.all(pages.map(async (p) => [p.id, bodyText(await loadBody(store, p.id)).toLowerCase()] as const))
      .then((all) => { if (current) setWords(Object.fromEntries(all)); }, fail);
    return () => { current = false; };
  }, [searching, pages, store, fail]);

  const hidden = new Set(data.tasks.filter(isTicket).map((t) => t.id));
  const shown = pages
    .filter((p) => !(p.task_id && hidden.has(p.task_id)) && (!project || documentProject(p, data.meetings) === project) && (!kind || p.kind === kind)
      && (!needle || `${p.title} ${p.excerpt}`.toLowerCase().includes(needle) || words[p.id]?.includes(needle)))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));

  const copy = async (p: Page) => { await newPage(`${p.title} (copy)`, p.kind === "mom" || p.kind === "agenda" || p.kind === "meeting_notes" ? "doc" : p.kind, p.project_id, await loadBody(store, p.id), false); };
  const withMinutes = new Set(pages.filter((page) => page.kind === "mom").map((page) => page.meeting_id));
  const missing = canEdit && (!kind || kind === "mom") ? data.meetings.filter((meeting) => !withMinutes.has(meeting.id)
    && (!project || meeting.project_id === project) && `minutes ${meeting.title}`.toLowerCase().includes(needle))
    .sort((a, b) => b.starts_at.localeCompare(a.starts_at)) : [];

  if (!shown.length && !missing.length) return <Empty icon="documents">{filtering ? "No documents match." : "No documents yet. Start one from a template, or import a Word file."}</Empty>;
  return (
    <ul className="group-list">
      {shown.map((p) => (
        <Glide key={p.id} id={`page-${p.id}`}>
          <li className="flex items-center gap-1 pr-2">
            <Link href={`/documents/${p.id}`} transitionTypes={["nav-forward"]} className="row min-w-0 flex-1">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[0.9375rem] font-semibold">{p.title}</span>
                <span className="block truncate text-[0.8125rem] text-muted">{[kindLabel(p.kind), data.projects.find((x) => x.id === p.project_id)?.name, `${p.words} words`, formatDateTime(p.updated_at)].filter(Boolean).join(" · ")}</span>
              </span>
            </Link>
            {canEdit && (
              <>
                <button type="button" aria-label={`Duplicate ${p.title}`} title="Duplicate" className="btn-quiet px-3!" onClick={() => void copy(p).catch(fail)}><Icon name="copy" className="size-4" /></button>
                <button type="button" aria-label={`Delete ${p.title}`} title="Delete" className="btn-danger px-3!" onClick={() => { if (window.confirm(`Delete "${p.title}" and its earlier versions?`)) void remove("pages", p.id); }}><Icon name="trash" className="size-4" /></button>
              </>
            )}
          </li>
        </Glide>
      ))}
      {missing.map((meeting) => <li key={meeting.id}>
        <Link className="row" href={`/documents/minutes/${meeting.id}`}>
          <Icon name="documents" className="size-4 text-accent" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">Minutes: {meeting.title}</span>
            <span className="text-sm text-muted">Ready to create · {formatDateTime(meeting.starts_at)}</span>
          </span>
          <Icon name="plus" className="size-4 text-accent" />
        </Link>
      </li>)}
    </ul>
  );
}

function Importer({ projectId }: { projectId: string | null }) {
  const { fail } = useWorkspace();
  const newPage = useNewPage();
  const keepSource = useFileUpload({ project_id: projectId });
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function open(e: ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const { importDocument } = await import("@cohivra/editor");
      const result = await importDocument(file);
      const page = await newPage(result.title, "doc", projectId, result.body, false);
      if (page) {
        try { await keepSource(file); } catch (e) { fail(e); }
        if (result.notes.length) window.alert(result.notes.join("\n"));
        router.push(`/documents/${page.id}`, { transitionTypes: ["nav-forward"] });
      }
    } catch (x) { fail(x instanceof Error && x.message.startsWith("Cohivra") ? x : new Error(`${file.name} could not be opened. It may be damaged or password protected.`)); }
    input.value = "";
    setBusy(false);
  }
  return (
    <label className="btn-quiet cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent has-disabled:opacity-50">
      <Icon name="upload" className="size-4" />{busy ? "Opening…" : "Import"}
      <input type="file" accept={IMPORTS} className="sr-only" disabled={busy} onChange={open} />
    </label>
  );
}

function NewDocument({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const { data, error } = useWorkspace();
  const newPage = useNewPage();
  const [template, setTemplate] = useState(TEMPLATES[0].id);
  const [title, setTitle] = useState("");
  const [project, setProject] = useState(projectId);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const chosen = TEMPLATES.find((t) => t.id === template)!;
    setBusy(true);
    await newPage(title.trim() || (chosen.id === "blank" ? "Untitled document" : chosen.label), chosen.kind, project || null, chosen.body());
    setBusy(false);
  }
  return (
    <Modal title="New document" onClose={onClose}>
      {() => (
        <form onSubmit={submit} className="space-y-4">
          <fieldset>
            <legend className="eyebrow mb-1.5 px-1">Start from</legend>
            <div className="grid grid-cols-2 gap-2">
              {TEMPLATES.map((t) => (
                <label key={t.id} className={`pressable flex min-h-14 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm font-semibold has-focus-visible:outline-2 has-focus-visible:outline-accent ${template === t.id ? "border-accent bg-accent-soft text-accent" : "border-line"}`}>
                  <input type="radio" name="template" className="sr-only" checked={template === t.id} onChange={() => setTemplate(t.id)} />
                  <Icon name="documents" className="size-5" />{t.label}
                </label>
              ))}
            </div>
          </fieldset>
          <Field label="Title"><input className="field" placeholder="Untitled document" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label="Project"><select className="field" value={project} onChange={(e) => setProject(e.target.value)}><option value="">None</option>{data.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <button className="btn-primary w-full" disabled={busy}>Create document</button>
        </form>
      )}
    </Modal>
  );
}
