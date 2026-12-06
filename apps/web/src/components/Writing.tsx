"use client";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { formatDateTime, loadBody, parseBody, savePage, toHtml, type Draft, type Page, type PageBody, type PageVersion, type RichNode } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { exportFormatFromName, pickExportFile } from "@/lib/download";
import { DownloadDialog } from "./DownloadDialog";
import { Icon } from "./icons";
import { Modal } from "./ui";

const RichEditor = dynamic(() => import("@cohivra/editor").then((m) => m.RichEditor), { ssr: false, loading: () => <p className="p-6 text-sm text-muted">Opening the editor…</p> });

export interface WritingHandle {
  /** What is on screen now, saved or not. */
  body(): PageBody;
  /** Saves now. Resolves to the saved document, or null if nothing exists yet. */
  save(): Promise<Page | null>;
  /** Forget unsaved changes, before deleting the document. */
  discard(): void;
  /** Puts other contents on screen; what was there is kept as a version. */
  replace(body: PageBody): Promise<void>;
  /** Adds blocks while leaving the current editor selection in place. */
  append(content: RichNode[]): boolean;
  /** Starts a download, for a Download button placed elsewhere on the page. */
  download(): Promise<void>;
}

interface Props {
  /** The saved document, if one exists. */
  page?: Page;
  /** Starting contents when there is no document yet. */
  seed: () => PageBody;
  /** How to file a new document. It is only created once something is typed. */
  create: () => Draft<"pages">;
  /** Names the unsaved copy kept in case the browser closes. */
  draftKey: string;
  title: string;
  placeholder?: string;
  locked?: boolean;
  onSaved?: (body: PageBody, created: boolean) => void;
  handle?: Ref<WritingHandle>;
  heading?: ReactNode;
  /** Extra buttons beside Download. */
  actions?: ReactNode;
  beforeEditor?: ReactNode;
  isTicket?: boolean;
  /** The page puts its own Download button elsewhere, using the handle. */
  noDownloadButton?: boolean;
  /** What Download and Print produce, when it is more than the text on screen. */
  whole?: (body: PageBody) => PageBody;
  /** When set, Download and Print are switched off and this says why. */
  exportBlocked?: string;
  /** What the bar says while the document cannot be changed. */
  lockedLabel?: string;
  /** Lets the reader select words and comment on them, even while the text is locked. */
  commenter?: { id: string; name: string };
  /** Leaves out the Versions button. */
  noVersions?: boolean;
}

const draftName = (key: string) => `cohivra.draft.${key}`;
function readDraft(key: string): { at: string; body: string } | null {
  try { return JSON.parse(localStorage.getItem(draftName(key)) ?? "null"); } catch { return null; }
}
const keepDraft = (key: string, body: string | null) => {
  try {
    if (body === null) localStorage.removeItem(draftName(key));
    else localStorage.setItem(draftName(key), JSON.stringify({ at: new Date().toISOString(), body }));
  } catch { /* Large pictures can outgrow this spare copy; normal saving still happens. */ }
};

export function printBody(body: PageBody, title: string) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;";
  frame.onload = () => { frame.contentWindow?.focus(); frame.contentWindow?.print(); setTimeout(() => frame.remove(), 60_000); };
  frame.srcdoc = toHtml(body, title);
  document.body.append(frame);
}

/** A document that saves itself, keeps earlier versions and can be downloaded or printed. */
export function Writing({ page, seed, create, draftKey, title, placeholder, locked, onSaved, handle, heading, actions, beforeEditor, isTicket, noDownloadButton, whole = (body) => body, exportBlocked, lockedLabel = "Locked", commenter, noVersions }: Props) {
  const { data, store, insert, update, fail, canEdit } = useWorkspace();
  const [opened, setOpened] = useState<{ key: number; body: PageBody } | null>(null);
  const [recoverable, setRecoverable] = useState<PageBody | null>(null);
  const [status, setStatus] = useState<"saved" | "typing" | "saving" | "failed">("saved");
  const [dialog, setDialog] = useState<"download" | "versions" | null>(null);
  const [exporting, setExporting] = useState(false);
  const editable = canEdit && !locked;
  const appendToEditor = useRef<(content: RichNode[]) => boolean>(null);

  const live = useRef({ body: null as PageBody | null, saved: "", page, dirty: false, gone: false });
  const shownAt = useRef<string | undefined>(undefined);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef({ create, insert, update, fail, onSaved, store, key: draftKey });
  useEffect(() => {
    latest.current = { create, insert, update, fail, onSaved, store, key: draftKey };
    if (page && (!live.current.page || page.updated_at >= live.current.page.updated_at)) live.current.page = page;
  });

  const save = useCallback((keepVersion = false): Promise<Page | null> => {
    const job = queue.current.then(async () => {
      const now = live.current;
      clearTimeout(timer.current);
      if (now.gone || !now.body || (!now.dirty && !keepVersion)) return now.page ?? null;
      const body = now.body;
      const text = JSON.stringify(body);
      now.dirty = false;
      setStatus("saving");
      try {
        const { store: at, insert: add, update: change, create: filing, key, onSaved: done } = latest.current;
        let target = now.page;
        const created = !target;
        if (!target) {
          target = (await add("pages", filing())) ?? undefined;
          if (!target) throw new Error("The document could not be created.");
          now.page = target;
        }
        const patch = await savePage(at, target, body, keepVersion);
        if (!(await change("pages", target.id, patch))) throw new Error("The document could not be saved.");
        now.page = { ...target, ...patch } as Page;
        now.saved = text;
        // Our own save is already on screen; only someone else's change should reload it.
        shownAt.current = patch.updated_at;
        if (!now.dirty) { keepDraft(key, null); setStatus("saved"); }
        done?.(body, created);
      } catch (e) {
        now.dirty = true;
        setStatus("failed");
        latest.current.fail(e);
      }
      return now.page ?? null;
    });
    queue.current = job;
    return job;
  }, []);

  useEffect(() => {
    let current = true;
    const start = live.current.page;
    (start ? loadBody(latest.current.store, start.id) : Promise.resolve(seed())).then((body) => {
      if (!current) return;
      live.current.body = body;
      live.current.saved = JSON.stringify(body);
      shownAt.current = start?.updated_at;
      const draft = readDraft(latest.current.key);
      if (draft && draft.body !== live.current.saved && (!start || draft.at > start.updated_at)) setRecoverable(parseBody(draft.body));
      setOpened({ key: 0, body });
    }, (e) => latest.current.fail(e));
    return () => { current = false; };
    // Opened once; the screen gives this component a new key for a different document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Someone who can only read follows the work: when the writer saves, the new text appears here.
  const updatedAt = page?.updated_at;
  const pageId = page?.id;
  const reading = !!opened && !editable;
  useEffect(() => {
    if (!reading || !pageId || !updatedAt || updatedAt === shownAt.current) return;
    shownAt.current = updatedAt;
    loadBody(latest.current.store, pageId).then((body) => {
      live.current.body = body;
      live.current.saved = JSON.stringify(body);
      setOpened((o) => ({ key: (o?.key ?? 0) + 1, body }));
    }, (e) => latest.current.fail(e));
  }, [reading, pageId, updatedAt]);

  useEffect(() => {
    const now = live.current;
    now.gone = false;
    const flush = () => void save();
    const warn = (e: BeforeUnloadEvent) => { if (now.dirty) { e.preventDefault(); flush(); } };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("beforeunload", warn);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("beforeunload", warn);
      // Leaving the page saves whatever is waiting.
      flush();
    };
  }, [save]);

  const changed = useCallback((body: PageBody) => {
    const now = live.current;
    const text = JSON.stringify(body);
    now.body = body;
    if (text === now.saved && !now.dirty) return;
    now.dirty = true;
    setStatus("typing");
    keepDraft(latest.current.key, text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 1200);
  }, [save]);

  /** Puts other contents on screen and saves them, keeping what was there as a version. */
  const replace = useCallback(async (body: PageBody) => {
    await save();
    live.current.body = body;
    live.current.dirty = true;
    setOpened((o) => ({ key: (o?.key ?? 0) + 1, body }));
    await save(true);
  }, [save]);

  useImperativeHandle(handle, () => ({
    body: () => live.current.body ?? seed(),
    save: () => save(),
    discard: () => { live.current.gone = true; clearTimeout(timer.current); keepDraft(latest.current.key, null); },
    replace,
    download: () => download(),
    append: (content) => {
      const current = live.current.body;
      if (!editable || live.current.gone || !current) return false;
      if (appendToEditor.current) return appendToEditor.current(content);
      const body = { ...current, doc: { ...current.doc, content: [...(current.doc.content ?? []), ...content] } };
      changed(body);
      setOpened((previous) => ({ key: (previous?.key ?? 0) + 1, body }));
      return true;
    },
  }));

  if (!opened) return <div className="space-y-2">{heading}<p className="p-6 text-sm text-muted">Opening the document…</p></div>;
  const saved = data.pages.find((p) => p.id === page?.id);
  const saveLabel = locked ? lockedLabel : status === "saving" ? "Saving…" : status === "typing" ? "Unsaved changes" : status === "failed" ? "Not saved"
    : isTicket ? "" : saved ? `Saved ${formatDateTime(saved.updated_at)}` : "Saves as you type";

  async function download() {
    if (!live.current.body || exportBlocked) return;
    try {
      const picking = isTicket ? pickExportFile(title) : undefined;
      if (!picking) {
        setDialog("download");
        return;
      }
      setExporting(true);
      const target = await picking;
      // The picker returns a file handle. Its name tells us which format to generate.
      const format = exportFormatFromName(target.name);
      if (!format) throw new Error("Choose a file type in Save As and keep its filename extension.");
      const { exportBody } = await import("@cohivra/editor");
      const { blob } = await exportBody(whole(live.current.body!), title, format);
      await blob.stream().pipeTo(await target.createWritable());
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) fail(e);
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-2">
      {beforeEditor}
      {/* With nothing to show, the bar is kept only so that a failed save is still announced. */}
      <div className={heading || actions || !noDownloadButton || !isTicket || status === "failed" ? "flex flex-wrap items-center gap-2" : "sr-only"}>
        {heading &&<div className="min-w-44 flex-1">{heading}</div>}
        <p aria-live="polite" className={`text-[0.8125rem] ${heading ? "" : "mr-auto"} ${status === "failed" ? "font-semibold text-danger" : "text-muted"} ${isTicket && status !== "failed" ? "sr-only" : ""}`}>
          {saveLabel}
          {status === "failed" && <button type="button" className="ml-2 underline" onClick={() => void save()}>Try again</button>}
        </p>
        {actions}
        {!noDownloadButton && <button type="button" className="btn-quiet" disabled={exporting || !!exportBlocked} title={exportBlocked} onClick={() => void download()}><Icon name="download" className="size-4" />{exporting ? "Preparing…" : "Download"}</button>}
        {!isTicket && <button type="button" className="btn-quiet" disabled={!!exportBlocked} title={exportBlocked} onClick={() => printBody(whole(live.current.body!), title)}><Icon name="print" className="size-4" />Print</button>}
        {!isTicket && !noVersions && saved && <button type="button" className="btn-quiet" onClick={() => void save().then(() => setDialog("versions"))}><Icon name="history" className="size-4" />Versions</button>}
      </div>
      {recoverable && (
        <div role="status" className="rise flex flex-wrap items-center gap-2 rounded-2xl bg-signal-soft px-4 py-3 text-sm text-signal">
          <span className="mr-auto">Changes from last time were not saved.</span>
          <button type="button" className="btn-primary" onClick={() => { const body = recoverable; setRecoverable(null); void replace(body); }}>Recover them</button>
          <button type="button" className="btn-quiet" onClick={() => { setRecoverable(null); keepDraft(draftKey, null); }}>Discard</button>
        </div>
      )}
      <RichEditor key={opened.key} initial={opened.body} editable={editable} placeholder={placeholder} onChange={changed} showWordCount={!isTicket} appendRef={appendToEditor} commenter={commenter} />
      {dialog === "download" && <DownloadDialog title={title} body={() => whole(live.current.body!)} onClose={() => setDialog(null)} />}
      {dialog === "versions" && saved && <Versions page={saved} title={title} canRestore={editable} onRestore={replace} onClose={() => setDialog(null)} />}
    </div>
  );
}

function Versions({ page, title, canRestore, onRestore, onClose }: { page: Page; title: string; canRestore: boolean; onRestore: (body: PageBody) => Promise<void>; onClose: () => void }) {
  const { store, fail } = useWorkspace();
  const [shown, setShown] = useState<{ version: PageVersion; body: PageBody } | null>(null);
  const open = (version: PageVersion) => loadBody(store, version.id).then((body) => setShown({ version, body }), fail);
  return (
    <Modal title="Versions" onClose={onClose}>
      {(close) => (
        <div className="space-y-3">
          <p className="text-sm text-muted">Earlier copies are kept about every 10 minutes while you write, up to 30.</p>
          <ul className="group-list">
            {(page.versions ?? []).map((v) => (
              <li key={v.id}>
                <button type="button" className="row" aria-pressed={shown?.version.id === v.id} onClick={() => void open(v)}>
                  <span className="flex-1 text-[0.9375rem] font-medium">{formatDateTime(v.saved_at)}</span>
                  <span className="tabular text-[0.8125rem] text-muted">{v.words} words</span>
                </button>
              </li>
            ))}
            {!page.versions?.length && <li className="px-4 py-4 text-[0.9375rem] text-muted">No earlier versions yet.</li>}
          </ul>
          {shown && (
            <>
              <iframe title="Earlier version" sandbox="" srcDoc={toHtml(shown.body, title)} className="h-72 w-full rounded-xl border border-line bg-white" />
              {canRestore && <button type="button" className="btn-primary w-full" onClick={() => void onRestore(shown.body).then(close, fail)}>Restore this version</button>}
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
