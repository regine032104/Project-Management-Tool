import type { SupabaseClient } from '@supabase/supabase-js';
import { safeFileName, uuid, type CohivraStore } from './store';
import type { Invite, Member, Snapshot, TableName, Workspace } from './types';

const TABLES: TableName[] = ['projects', 'sprints', 'tasks', 'comments', 'meetings', 'recordings', 'documents', 'library_references', 'pages'];
const PAGE = 1000;

export async function listWorkspaces(db: SupabaseClient): Promise<Workspace[]> {
  const { data, error } = await db.from('workspaces').select('id,name,created_at').order('created_at');
  if (error) throw new Error(error.message);
  return data as Workspace[];
}

/** Joins the workspaces that invited this person's confirmed email address. Safe to call on every sign-in. */
export async function claimInvites(db: SupabaseClient): Promise<number> {
  const { data, error } = await db.rpc('claim_invites');
  return error ? 0 : Number(data) || 0;
}

export async function createWorkspace(db: SupabaseClient, name: string): Promise<void> {
  const { error } = await db.rpc('create_workspace', { workspace_name: name });
  if (error) throw new Error(error.message);
}

function check<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}

/** Supabase-backed store. Access control is enforced by row level security, not here. */
export function createCloudStore(db: SupabaseClient, workspace: Workspace, userId: string): CohivraStore {
  async function all(table: TableName): Promise<unknown[]> {
    const rows: unknown[] = [];
    for (let from = 0; ; from += PAGE) {
      const page: unknown[] = check(await db.from(table).select('*').eq('workspace_id', workspace.id).order('created_at').order('id').range(from, from + PAGE - 1)) ?? [];
      rows.push(...page);
      if (page.length < PAGE) return rows;
    }
  }

  return {
    mode: 'cloud',
    async load() {
      const [members, tables] = await Promise.all([
        db.from('workspace_members').select('id,workspace_id,user_id,role,profile:profiles(full_name,email)').eq('workspace_id', workspace.id),
        Promise.all(TABLES.map(all)),
      ]);
      const list = (check(members) ?? []) as unknown as (Omit<Member, 'full_name' | 'email'> & { profile: { full_name: string; email: string } | null })[];
      return {
        workspace, userId,
        members: list.map(({ profile, ...m }) => ({ ...m, full_name: profile?.full_name ?? 'Member', email: profile?.email ?? '' })),
        ...Object.fromEntries(TABLES.map((t, i) => [t, tables[i]])),
      } as Snapshot;
    },
    async insert(table, row) {
      return check(await db.from(table).insert({ ...row, workspace_id: workspace.id } as never).select().single()) as never;
    },
    async update(table, id, patch) {
      // Selecting the row back surfaces writes that row level security silently filtered out.
      const rows = check(await db.from(table).update(patch as never).eq('id', id).select('id'));
      if (!rows?.length) throw new Error('You do not have permission to change this, or it no longer exists.');
    },
    async remove(table, id) {
      const rows = check(await db.from(table).delete().eq('id', id).select()) as { path?: string }[] | null;
      if (!rows?.length) throw new Error('You do not have permission to delete this, or it no longer exists.');
      if ((table === 'documents' || table === 'recordings') && rows[0].path) check(await db.storage.from(table).remove([rows[0].path]));
    },
    async upload(bucket, filename, data, mime) {
      const path = `${workspace.id}/${uuid()}-${safeFileName(filename)}`;
      check(await db.storage.from(bucket).upload(path, data, { contentType: mime }));
      return path;
    },
    async fileUrl(bucket, path) {
      return check(await db.storage.from(bucket).createSignedUrl(path, 300))?.signedUrl ?? null;
    },
    async readBody(id) {
      const row = check(await db.from('page_bodies').select('body').eq('workspace_id', workspace.id).eq('id', id).maybeSingle()) as { body: string } | null;
      return row?.body ?? null;
    },
    async writeBody(id, body) {
      check(await db.from('page_bodies').upsert({ id, workspace_id: workspace.id, body } as never));
    },
    async removeBody(id) {
      check(await db.from('page_bodies').delete().eq('id', id));
    },
    async addMember(email, role) {
      check(await db.rpc('invite_by_email', { target_workspace: workspace.id, member_email: email, member_role: role }));
    },
    async invites() {
      return (check(await db.from('workspace_invites').select('email,role,created_at').eq('workspace_id', workspace.id).order('created_at')) ?? []) as Invite[];
    },
    async cancelInvite(email) {
      check(await db.from('workspace_invites').delete().eq('workspace_id', workspace.id).eq('email', email));
    },
    subscribe(onChange) {
      const channel = db.channel(`workspace:${workspace.id}:${uuid()}`);
      for (const table of [...TABLES, 'workspace_members']) {
        channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `workspace_id=eq.${workspace.id}` }, onChange);
        // Supabase cannot filter delete events, so listen for all of them; the reload stays scoped to this workspace.
        channel.on('postgres_changes', { event: 'DELETE', schema: 'public', table }, onChange);
      }
      channel.subscribe();
      return () => { void db.removeChannel(channel); };
    },
  };
}
