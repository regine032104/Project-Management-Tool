"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useState, type FormEvent } from "react";
import { archivedProjects, bodyText, documentProject, formatDateTime, isTicket, kindLabel, loadBody, savePage, TEMPLATES, type Page, type PageBody, type PageKind } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { Icon } from "@/components/icons";
import { Empty, Field, Filter, Glide, Modal, SearchField } from "@/components/ui";

const DOCUMENT_TYPES: { id: string; label: string; kinds: PageKind[] }[] = [
  { id: "doc", label: "Document", kinds: ["doc"] },
  { id: "note", label: "Notes", kinds: ["note", "meeting_notes"] },
  { id: "proposal", label: "Proposal", kinds: ["proposal"] },
  { id: "report", label: "Report", kinds: ["report"] },
  { id: "documentation", label: "Project or task documentation", kinds: ["project", "task"] },
  { id: "agenda", label: "Agenda", kinds: ["agenda"] },
];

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

export function DocumentsPanel({ project, onProjectChange }: { project: string; onProjectChange: (id: string) => void }) {
  const { data, canEdit } = useWorkspace();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [creating, setCreating] = useState(false);
  const filtering = !!(query || project || kind);
  const archived = archivedProjects(data);
  return (
    <section aria-label="Documents">
      <div className="mb-4 flex flex-wrap items-center gap-2.5" role="search" aria-label="Filter documents">
        <div className="w-full sm:min-w-48 sm:flex-1 sm:basis-48">
          <SearchField label="Search documents" placeholder="Search titles and text" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <Filter label="Type" value={kind === "mom" ? "" : kind} onChange={setKind} options={[{ id: "", label: "All types" }, ...DOCUMENT_TYPES]} />
        <button type="button" title="Minutes of meeting" className={`btn-quiet ${kind === "mom" ? "bg-accent-soft!" : ""}`} aria-pressed={kind === "mom"}
          onClick={() => setKind(kind === "mom" ? "" : "mom")}>MOM</button>
        <Filter label="Project" value={project} onChange={onProjectChange}
          options={[{ id: "", label: "All projects" }, ...data.projects.filter((p) => !archived.has(p.id)).map((p) => ({ id: p.id, label: p.name }))]} />
        {(query || kind || project) && <button type="button" className="btn-quiet" onClick={() => {
          setQuery("");
          setKind("");
          onProjectChange("");
        }}><Icon name="close" className="size-3.5" />Clear filters</button>}
        {canEdit && <div className="ml-auto shrink-0">
          <button type="button" className="btn-primary" onClick={() => setCreating(true)}><Icon name="plus" className="size-4" />New document</button>
        </div>}
      </div>
      <div className="rise">
        <Written query={query} project={project} kind={kind} filtering={filtering} />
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
  // Documents of a finished project are in the archive.
  const archived = archivedProjects(data);
  const kinds = kind === "mom" ? ["mom"] : DOCUMENT_TYPES.find((type) => type.id === kind)?.kinds;
  const shown = pages
    .filter((p) => !(p.task_id && hidden.has(p.task_id)) && (project ? documentProject(p, data.meetings) === project : !archived.has(documentProject(p, data.meetings) ?? "")) && (!kinds || kinds.includes(p.kind))
      && (!needle || `${p.title} ${p.excerpt}`.toLowerCase().includes(needle) || words[p.id]?.includes(needle)))
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));

  const copy = async (p: Page) => { await newPage(`${p.title} (copy)`, p.kind === "mom" || p.kind === "agenda" || p.kind === "meeting_notes" ? "doc" : p.kind, p.project_id, await loadBody(store, p.id), false); };
  const withMinutes = new Set(pages.filter((page) => page.kind === "mom").map((page) => page.meeting_id));
  const missing = canEdit && (!kind || kind === "mom") ? data.meetings.filter((meeting) => !withMinutes.has(meeting.id)
    && (!project || meeting.project_id === project) && `minutes ${meeting.title}`.toLowerCase().includes(needle))
    .sort((a, b) => b.starts_at.localeCompare(a.starts_at)) : [];

  if (!shown.length && !missing.length) return <Empty icon="documents">{filtering ? "No documents match." : "No documents yet."}</Empty>;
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
