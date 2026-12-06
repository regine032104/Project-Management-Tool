import type { NotificationSource } from './notifications';
import type { Bucket, Invite, Role, Snapshot, TableName, Tables } from './types';

export type Draft<K extends TableName> = Partial<Tables[K]>;

/** Everything the apps need from a backend. Implemented by the on-device store and the Supabase store. */
export interface CohivraStore {
  readonly mode: 'local' | 'cloud';
  load(): Promise<Snapshot>;
  insert<K extends TableName>(table: K, row: Draft<K>): Promise<Tables[K]>;
  update<K extends TableName>(table: K, id: string, patch: Draft<K>): Promise<void>;
  remove(table: TableName, id: string): Promise<void>;
  /** `localUri` lets the on-device store copy a file that already lives on the phone. */
  upload(bucket: Bucket, filename: string, data: Blob | ArrayBuffer, mime: string, localUri?: string): Promise<string>;
  fileUrl(bucket: Bucket, path: string): Promise<string | null>;
  /** Document contents, kept by the id of a page or of one of its saved versions. */
  readBody(id: string): Promise<string | null>;
  writeBody(id: string, body: string): Promise<void>;
  removeBody(id: string): Promise<void>;
  addMember(email: string, role: Role, name: string): Promise<void>;
  /** Online only: people invited by email who have not signed up yet, and a way to take an invitation back. */
  invites?(): Promise<Invite[]>;
  cancelInvite?(email: string): Promise<void>;
  /** Online only: makes an invitation link for one Gmail address. It works until it expires or is cancelled. */
  invite?(email: string, role: Role): Promise<{ token: string }>;
  /** Notifications for the signed-in person: read from the server online, worked out on this device otherwise. */
  readonly notifications: NotificationSource;
  /** Calls back when someone else changes data. Returns an unsubscribe function. */
  subscribe(onChange: () => void): () => void;
}

/** Storage object names: ASCII only, no path separators. */
export const safeFileName = (name: string) =>
  name.normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/^[-.]+/, '').slice(-80) || 'file';

export function uuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 3) | 8).toString(16);
  });
}
