import { bodyKey, createLocalStore, LOCAL_KEY, type CohivraStore, type KeyValue, type LocalFiles, type Snapshot } from "@cohivra/shared";

/**
 * Everything is kept in the browser's IndexedDB, which is limited only by free disk space.
 * localStorage would cap notes and recordings at a few megabytes.
 */
let database: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("cohivra", 1);
    request.onupgradeneeded = () => { request.result.createObjectStore("data"); request.result.createObjectStore("files"); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { database = null; reject(new Error("This browser would not open storage. Private windows can block it.")); };
  });
  return database;
}

async function run<T>(name: "data" | "files", mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    const request = work(tx.objectStore(name));
    // Resolving on completion means a successful save is really on disk.
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = tx.onerror = () => reject(new Error(tx.error?.name === "QuotaExceededError" ? "This device is out of storage space." : "Saving on this device failed."));
  });
}

const storage: KeyValue = {
  getItem: async (key) => (await run<string | undefined>("data", "readonly", (s) => s.get(key))) ?? null,
  setItem: async (key, value) => { await run("data", "readwrite", (s) => s.put(value, key)); },
  removeItem: async (key) => { await run("data", "readwrite", (s) => s.delete(key)); },
};

const urls = new Map<string, string>();
const readBlob = (path: string) => run<Blob | undefined>("files", "readonly", (s) => s.get(path));
const files: LocalFiles = {
  save: async (path, data) => { await run("files", "readwrite", (s) => s.put(data instanceof Blob ? data : new Blob([data]), path)); },
  async url(path) {
    const known = urls.get(path);
    if (known) return known;
    const blob = await readBlob(path);
    if (!blob) return null;
    const next = URL.createObjectURL(blob);
    urls.set(path, next);
    return next;
  },
  async delete(path) {
    const known = urls.get(path);
    if (known) URL.revokeObjectURL(known);
    urls.delete(path);
    await run("files", "readwrite", (s) => s.delete(path));
  },
};

export function createWebStore(): CohivraStore {
  let tabs: BroadcastChannel | null = null;
  const channel = () => (tabs ??= typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("cohivra"));
  return createLocalStore({
    storage, files,
    lock: (work) => (navigator.locks ? (navigator.locks.request("cohivra", work) as ReturnType<typeof work>) : work()),
    channel: {
      announce: () => channel()?.postMessage("changed"),
      listen(onChange) {
        // Ask the browser not to clear this data when the disk runs low.
        void navigator.storage?.persist?.();
        channel()?.addEventListener("message", onChange);
        return () => channel()?.removeEventListener("message", onChange);
      },
    },
  });
}

export const toDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result as string);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

/** Every written document and its earlier versions. */
const bodyIds = (data: Snapshot) => (data.pages ?? []).flatMap((p) => [p.id, ...(p.versions ?? []).map((v) => v.id)]);

/** The whole workspace, documents, files and recordings included, as one file. */
export async function makeBackup(data: Snapshot): Promise<Blob> {
  const parts: string[] = ['{"app":"cohivra","version":1,"data":', JSON.stringify(data), ',"files":{'];
  let first = true;
  for (const { path } of [...data.documents, ...data.recordings]) {
    const blob = await readBlob(path);
    if (!blob) continue;
    parts.push(`${first ? "" : ","}${JSON.stringify(path)}:`, JSON.stringify(await toDataUrl(blob)));
    first = false;
  }
  const bodies: Record<string, string> = {};
  for (const id of bodyIds(data)) {
    const body = await storage.getItem(bodyKey(id));
    if (body) bodies[id] = body;
  }
  parts.push('},"bodies":', JSON.stringify(bodies), "}");
  return new Blob(parts, { type: "application/json" });
}

export async function restoreBackup(file: File): Promise<void> {
  const invalid = new Error("This is not a Cohivra backup file.");
  let parsed: { app?: string; data?: Snapshot; files?: Record<string, string>; bodies?: Record<string, string> };
  try { parsed = JSON.parse(await file.text()) as typeof parsed; } catch { throw invalid; }
  const data = parsed.data;
  const lists = ["members", "projects", "sprints", "tasks", "comments", "meetings", "recordings", "documents", "library_references"] as const;
  if (parsed.app !== "cohivra" || !data?.workspace || !lists.every((k) => Array.isArray(data[k]))) throw invalid;
  for (const [path, url] of Object.entries(parsed.files ?? {})) {
    if (path.startsWith("local/") && url.startsWith("data:")) await files.save(path, await (await fetch(url)).blob());
  }
  // Backups made before documents existed have none.
  data.pages = Array.isArray(data.pages) ? data.pages : [];
  for (const id of bodyIds(data)) {
    const body = parsed.bodies?.[id];
    if (typeof body === "string") await storage.setItem(bodyKey(id), body);
  }
  await storage.setItem(LOCAL_KEY, JSON.stringify(data));
  new BroadcastChannel("cohivra").postMessage("changed");
}
