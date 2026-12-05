import { bodyKey, createLocalStore, localDate, LOCAL_KEY, type CohivraStore, type KeyValue, type LocalFiles, type Snapshot } from '@cohivra/shared';
import { Directory, File, Paths } from 'expo-file-system';

/** Everything is kept in the app's own folder on this phone, so only free space limits it. */
const home = () => new Directory(Paths.document, 'cohivra');
const shelf = () => new Directory(home(), 'files');
const fileFor = (path: string) => new File(shelf(), path.replace(/^local\//, ''));

function prepare() {
  const folder = shelf();
  if (!folder.exists) folder.create({ intermediates: true });
}

const storage: KeyValue = {
  async getItem(key) {
    // A half-finished save leaves the new copy beside the old one, or alone.
    for (const name of [`${key}.json`, `${key}.next.json`]) {
      const file = new File(home(), name);
      if (file.exists) return file.text();
    }
    return null;
  },
  async setItem(key, value) {
    prepare();
    const next = new File(home(), `${key}.next.json`);
    next.create({ overwrite: true });
    await next.write(value);
    await next.move(new File(home(), `${key}.json`), { overwrite: true });
  },
  async removeItem(key) {
    for (const name of [`${key}.json`, `${key}.next.json`]) {
      const file = new File(home(), name);
      if (file.exists) file.delete();
    }
  },
};

const files: LocalFiles = {
  async save(path, data, localUri) {
    prepare();
    const target = fileFor(path);
    if (localUri) return new File(localUri).copy(target, { overwrite: true });
    if (!(data instanceof ArrayBuffer)) throw new Error('This file could not be saved.');
    target.create({ overwrite: true });
    await target.write(new Uint8Array(data));
  },
  async url(path) {
    const file = fileFor(path);
    return file.exists ? file.uri : null;
  },
  async delete(path) {
    const file = fileFor(path);
    if (file.exists) file.delete();
  },
};

export const createPhoneStore = (): CohivraStore => createLocalStore({ storage, files });

/** The text of every document and of every earlier version, which is kept apart from the rest. */
const bodyIds = (data: Snapshot) => (data.pages ?? []).flatMap((p) => [p.id, ...(p.versions ?? []).map((v) => v.id)]);

/** The whole workspace, files and recordings included, as one file. The computer version reads it too. */
export async function makeBackup(data: Snapshot): Promise<File> {
  const out = new File(Paths.cache, `cohivra-backup-${localDate()}.json`);
  out.create({ overwrite: true });
  // Written a file at a time, so long recordings are not all held in memory together.
  await out.write(`{"app":"cohivra","version":1,"data":${JSON.stringify(data)},"files":{`);
  let separator = '';
  for (const item of [...data.documents, ...data.recordings]) {
    const file = fileFor(item.path);
    if (!item.path.startsWith('local/') || !file.exists) continue;
    await out.write(`${separator}${JSON.stringify(item.path)}:"data:${item.mime.replace(/["\\,]/g, '')};base64,`, { append: true });
    await out.write(await file.base64(), { append: true });
    await out.write('"', { append: true });
    separator = ',';
  }
  await out.write('},"bodies":{', { append: true });
  separator = '';
  for (const id of bodyIds(data)) {
    const body = await storage.getItem(bodyKey(id));
    if (!body) continue;
    await out.write(`${separator}${JSON.stringify(id)}:${JSON.stringify(body)}`, { append: true });
    separator = ',';
  }
  await out.write('}}', { append: true });
  return out;
}

export async function restoreBackup(uri: string): Promise<void> {
  const invalid = new Error('This is not a Cohivra backup file.');
  let parsed: { app?: string; data?: Snapshot; files?: Record<string, string>; bodies?: Record<string, string> };
  try { parsed = JSON.parse(await new File(uri).text()) as typeof parsed; } catch { throw invalid; }
  const data = parsed.data;
  const lists = ['members', 'projects', 'sprints', 'tasks', 'comments', 'meetings', 'recordings', 'documents', 'library_references'] as const;
  if (parsed.app !== 'cohivra' || !data?.workspace || !lists.every((k) => Array.isArray(data[k]))) throw invalid;
  prepare();
  for (const [path, url] of Object.entries(parsed.files ?? {})) {
    // Only names inside the app's own file folder are accepted.
    if (!/^local\/[^/\\]+$/.test(path) || path.endsWith('..') || !url.startsWith('data:')) continue;
    const target = fileFor(path);
    target.create({ overwrite: true });
    await target.write(url.slice(url.indexOf(',') + 1), { encoding: 'base64' });
  }
  // Backups made before documents existed have neither.
  data.pages = Array.isArray(data.pages) ? data.pages : [];
  for (const id of bodyIds(data)) {
    const body = parsed.bodies?.[id];
    if (typeof body === 'string' && /^[\w-]+$/.test(id)) await storage.setItem(bodyKey(id), body);
  }
  await storage.setItem(LOCAL_KEY, JSON.stringify(data));
}
