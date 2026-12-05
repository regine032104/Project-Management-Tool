"use client";
import { useState, type ChangeEvent } from "react";
import { formatBytes, formatDateTime, type DocumentFile } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { downloadStored } from "@/lib/download";
import { Icon } from "./icons";
import { Glide, SectionTitle } from "./ui";

/** The online (Supabase) storage has its own ceiling; files kept on this computer do not. */
const CLOUD_LIMIT = 50 * 1024 * 1024;

type Home = { project_id: string | null; task_id?: string; meeting_id?: string };

export function useFileUpload(home: Home) {
  const { data, store, insert } = useWorkspace();
  return async (file: File, lastVersion = 0) => {
    if (store.mode === "cloud" && file.size > CLOUD_LIMIT) throw new Error(`${file.name} is larger than 50 MB.`);
    const mime = file.type || "application/octet-stream";
    const same = (d: DocumentFile) => d.project_id === home.project_id && (d.task_id ?? null) === (home.task_id ?? null) && (d.meeting_id ?? null) === (home.meeting_id ?? null);
    const previous = Math.max(lastVersion, ...data.documents.filter((d) => d.name === file.name && same(d)).map((d) => d.version));
    const path = await store.upload("documents", file.name, file, mime);
    return insert("documents", { name: file.name, path, mime, size_bytes: file.size, version: previous + 1, uploaded_by: data.userId, ...home });
  };
}

/** Adds files, keeping an earlier file of the same name as a previous version. */
export function AddFiles({ home, label = "Add files", className = "btn-primary" }: { home: Home; label?: string; className?: string }) {
  const { fail } = useWorkspace();
  const uploadFile = useFileUpload(home);
  const [busy, setBusy] = useState(false);
  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const files = Array.from(input.files ?? []);
    setBusy(true);
    const versions = new Map<string, number>();
    for (const file of files) {
      try {
        const saved = await uploadFile(file, versions.get(file.name));
        if (!saved) break;
        versions.set(file.name, saved.version);
      } catch (x) { fail(x); break; }
    }
    input.value = "";
    setBusy(false);
  }
  return (
    <label className={`${className} cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent has-disabled:opacity-50`}>
      {!busy && <Icon name="upload" className="size-4" />}{busy ? "Adding…" : label}
      <input type="file" multiple className="sr-only" disabled={busy} onChange={upload} />
    </label>
  );
}

export function FileList({ files }: { files: DocumentFile[] }) {
  const { store, remove, fail, canEdit } = useWorkspace();
  return (
    <ul className="group-list">
      {files.map((d) => (
        <Glide key={d.id} id={`document-${d.id}`}>
          <li className="flex flex-wrap items-center gap-3 px-4 py-3">
            <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-[0.6875rem] font-bold uppercase text-accent">{d.name.includes(".") ? d.name.split(".").pop()!.slice(0, 4) : <Icon name="documents" className="size-6" />}</span>
            <span className="min-w-0 flex-1 basis-40">
              <span className="flex items-center gap-2 text-[0.9375rem] font-semibold"><span className="truncate">{d.name}</span>{d.version > 1 && <span className="tabular shrink-0 rounded-full bg-sunken px-2 py-0.5 text-[11px] font-semibold text-muted">v{d.version}</span>}</span>
              <span className="text-[0.8125rem] text-muted">{formatBytes(d.size_bytes)} · {formatDateTime(d.created_at)}</span>
            </span>
            <span className="ml-auto flex gap-1">
              <button type="button" className="btn-quiet" onClick={() => void downloadStored(store, "documents", d.path, d.name).catch(fail)}><Icon name="download" className="size-4" />Download</button>
              {canEdit && <button type="button" aria-label={`Delete ${d.name}`} title="Delete" className="btn-danger px-3!" onClick={() => { if (window.confirm(`Delete ${d.name}?`)) void remove("documents", d.id); }}><Icon name="trash" className="size-4" /></button>}
            </span>
          </li>
        </Glide>
      ))}
    </ul>
  );
}

/** Files that belong to one ticket or meeting. */
export function Attachments({ home }: { home: Home }) {
  const { data, canEdit } = useWorkspace();
  const files = data.documents.filter((d) => (home.task_id ? d.task_id === home.task_id : d.meeting_id === home.meeting_id));
  return (
    <section>
      <div className="flex items-center justify-between gap-3">
        <SectionTitle>Attachments</SectionTitle>
        {canEdit && <span className="mb-2.5"><AddFiles home={home} label="Attach files" className="btn-quiet" /></span>}
      </div>
      {files.length ? <FileList files={files} /> : <p className="card px-4 py-4 text-[0.9375rem] text-muted">No files attached.</p>}
    </section>
  );
}
