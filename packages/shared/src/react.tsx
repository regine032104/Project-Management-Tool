import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CohivraStore, Draft } from './store';
import type { Role, Snapshot, TableName, Tables } from './types';

interface Actions {
  insert<K extends TableName>(table: K, row: Draft<K>): Promise<Tables[K] | null>;
  update<K extends TableName>(table: K, id: string, patch: Draft<K>): Promise<boolean>;
  remove(table: TableName, id: string): Promise<boolean>;
  addMember(email: string, role: Role, name: string): Promise<boolean>;
  refresh(): Promise<void>;
  fail(error: unknown): void;
  dismissError(): void;
}
export type WorkspaceState = Actions & { store: CohivraStore; data: Snapshot; error: string | null; canEdit: boolean };

const Context = createContext<WorkspaceState | null>(null);

export function useWorkspace(): WorkspaceState {
  const value = useContext(Context);
  if (!value) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return value;
}

export function WorkspaceProvider({ store, fallback, children }: { store: CohivraStore; fallback: (error: string | null, retry: () => void) => ReactNode; children: ReactNode }) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const fail = useCallback((e: unknown) => setError(e instanceof Error ? e.message : 'Something went wrong.'), []);
  const refresh = useCallback(async () => {
    const request = ++latest.current;
    try {
      const next = await store.load();
      if (request === latest.current) setData(next);
    } catch (e) {
      if (request === latest.current) fail(e);
    }
  }, [store, fail]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const first = setTimeout(() => void refresh(), 0);
    const unsubscribe = store.subscribe(() => { clearTimeout(timer); timer = setTimeout(() => void refresh(), 250); });
    return () => { clearTimeout(first); clearTimeout(timer); unsubscribe(); };
  }, [store, refresh]);

  const actions = useMemo(() => {
    async function run<T>(work: () => Promise<T>): Promise<{ value: T } | null> {
      try {
        const value = await work();
        setError(null);
        await refresh();
        return { value };
      } catch (e) {
        fail(e);
        return null;
      }
    }
    return {
      insert: async <K extends TableName>(table: K, row: Draft<K>) => (await run(() => store.insert(table, row)))?.value ?? null,
      update: async <K extends TableName>(table: K, id: string, patch: Draft<K>) => !!(await run(() => store.update(table, id, patch))),
      remove: async (table: TableName, id: string) => !!(await run(() => store.remove(table, id))),
      addMember: async (email: string, role: Role, name: string) => !!(await run(() => store.addMember(email, role, name))),
      refresh, fail, dismissError: () => setError(null),
    };
  }, [store, refresh, fail]);

  if (!data) return <>{fallback(error, () => { setError(null); void refresh(); })}</>;
  const role = data.members.find((m) => m.user_id === data.userId)?.role;
  return <Context.Provider value={{ ...actions, store, data, error, canEdit: !!role && role !== 'viewer' }}>{children}</Context.Provider>;
}
