import { createCloudStore, createWorkspace, listWorkspaces, space, type CohivraStore, type Workspace } from '@cohivra/shared';
import { useWorkspace, WorkspaceProvider } from '@cohivra/shared/react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, AppState, ScrollView } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { createPhoneStore } from '../lib/local';
import { supabase } from '../lib/supabase';
import { Button, ENTER, EXIT, Input, T, useColors } from './ui';

export function Gate({ children }: { children: ReactNode }) {
  return supabase ? <CloudGate>{children}</CloudGate> : <PersonalGate>{children}</PersonalGate>;
}

/** The personal app opens straight to your work, with no sign-in. */
function PersonalGate({ children }: { children: ReactNode }) {
  const store = useMemo(() => createPhoneStore(), []);
  return <Workspaced store={store}>{children}</Workspaced>;
}

function Workspaced({ store, children }: { store: CohivraStore; children: ReactNode }) {
  return (
    <WorkspaceProvider store={store} fallback={(error, retry) => (
      <Centered>{error ? <><T tone="danger">{error}</T><Button label="Try again" onPress={retry} /></> : <ActivityIndicator />}</Centered>
    )}>
      <RefreshOnResume />
      {children}
    </WorkspaceProvider>
  );
}

/** Live updates can be missed while the app is in the background. */
function RefreshOnResume() {
  const { refresh } = useWorkspace();
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') void refresh(); });
    return () => sub.remove();
  }, [refresh]);
  return null;
}

function Centered({ children }: { children: ReactNode }) {
  const c = useColors();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.canvas }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: space.xl, gap: space.md }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>{children}</ScrollView>
    </SafeAreaView>
  );
}

function CloudGate({ children }: { children: ReactNode }) {
  const [userId, setUserId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    const { data } = supabase!.auth.onAuthStateChange((_event, session) => setUserId(session?.user.id ?? null));
    return () => data.subscription.unsubscribe();
  }, []);
  if (userId === undefined) return <Centered><ActivityIndicator /></Centered>;
  if (userId === null) return <SignIn />;
  return <WorkspaceGate key={userId} userId={userId}>{children}</WorkspaceGate>;
}

function WorkspaceGate({ userId, children }: { userId: string; children: ReactNode }) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>();
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => listWorkspaces(supabase!).then((list) => { setError(''); setWorkspaces(list); }, (e: Error) => setError(e.message)), []);
  useEffect(() => { void load(); }, [load]);
  const workspace = workspaces?.[0];
  const store = useMemo(() => (workspace ? createCloudStore(supabase!, workspace, userId) : null), [workspace, userId]);

  if (store) return <Workspaced store={store}>{children}</Workspaced>;
  if (!workspaces) return <Centered>{error ? <><T tone="danger">{error}</T><Button label="Try again" onPress={() => void load()} /></> : <ActivityIndicator />}</Centered>;
  return (
    <Centered>
      <T size="display" style={{ fontWeight: '700', letterSpacing: -0.6 }}>Name your workspace</T>
      <Input label="Workspace name" value={name} onChangeText={setName} maxLength={80} />
      {!!error && <T tone="danger">{error}</T>}
      <Button label="Create workspace" disabled={!name.trim()} onPress={() => void createWorkspace(supabase!, name).then(load, (e: Error) => setError(e.message))} />
      <Button label="Sign out" kind="quiet" onPress={() => void supabase!.auth.signOut()} />
    </Centered>
  );
}

function SignIn() {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    setMessage('');
    const { data, error } = creating
      ? await supabase!.auth.signUp({ email: email.trim(), password, options: { data: { full_name: name.trim() } } })
      : await supabase!.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) setMessage(error.message);
    else if (creating && !data.session) {
      setCreating(false);
      setPassword('');
      setMessage('Check your email to confirm your account, then sign in.');
    }
  }
  return (
    <Centered>
      <T serif size="display" tone="accent" style={{ fontSize: 44, textAlign: 'center' }}>Cohivra</T>
      <T tone="muted" size="lead" style={{ textAlign: 'center' }}>{creating ? 'Create your account' : 'Sign in to your workspace'}</T>
      {creating && (
        <Animated.View entering={ENTER} exiting={EXIT}>
          <Input label="Full name" value={name} onChangeText={setName} autoComplete="name" />
        </Animated.View>
      )}
      <Input label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
      <Input label="Password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" />
      {!!message && <T tone="signal">{message}</T>}
      <Button label={creating ? 'Create account' : 'Sign in'} disabled={busy || !email || password.length < 8 || (creating && !name.trim())} onPress={() => void submit()} />
      <Button label={creating ? 'I already have an account' : 'Create an account'} kind="quiet" onPress={() => { setCreating(!creating); setMessage(''); }} />
    </Centered>
  );
}
