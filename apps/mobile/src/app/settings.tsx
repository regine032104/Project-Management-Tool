import { ACCENTS, initials, radius, space, themeColors, type AccentName, type Role, type ThemeMode } from '@cohivra/shared';
import { useWorkspace } from '@cohivra/shared/react';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, useColorScheme, View } from 'react-native';
import { AddPerson } from '../components/People';
import { Button, CheckRow, Group, Heading, Input, Row, Screen, Segmented, selectionHaptic, T, useColors } from '../components/ui';
import { makeBackup, restoreBackup } from '../lib/local';
import { shareWork } from '../lib/share';
import { supabase } from '../lib/supabase';
import { setTheme, useTheme } from '../lib/theme';

export default function Settings() {
  return (
    <Screen>
      <Appearance />
      <ShareMyWork />
      {!supabase && <Backup />}
      <People />
    </Screen>
  );
}

const MODES: { id: ThemeMode; label: string }[] = [{ id: 'system', label: 'Match phone' }, { id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }];

function Appearance() {
  const c = useColors();
  const theme = useTheme();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return (
    <>
      <Heading>Appearance</Heading>
      <Segmented label="Mode" value={theme.mode} onChange={(mode) => setTheme({ mode })} options={MODES} />
      <T tone="muted" size="caption">Color</T>
      <View style={styles.swatches}>
        {(Object.keys(ACCENTS) as AccentName[]).map((name) => {
          const chosen = theme.accent === name;
          return (
            <Pressable key={name} accessibilityRole="button" accessibilityState={{ selected: chosen }} onPress={() => { selectionHaptic(); setTheme({ accent: name }); }}
              style={({ pressed }) => [styles.swatch, { backgroundColor: c.surface, borderColor: chosen ? c.accent : c.surface, opacity: pressed ? 0.7 : 1 }]}>
              <View style={[styles.dot, { backgroundColor: themeColors(scheme, name).accent }]} />
              <T bold={chosen}>{ACCENTS[name].label}</T>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

function ShareMyWork() {
  const { data, store, fail } = useWorkspace();
  // Everything is chosen unless it was unticked, so new work is included.
  const [skipped, setSkipped] = useState<string[]>([]);
  const [references, setReferences] = useState(false);
  const [recordings, setRecordings] = useState(false);
  const [busy, setBusy] = useState(false);
  const chosen = (list: { id: string }[]) => list.map((x) => x.id).filter((id) => !skipped.includes(id));
  const choice = { projects: chosen(data.projects), meetings: chosen(data.meetings), references };
  const items = [...data.projects.map((p) => ({ id: p.id, label: p.name, kind: 'Project' })), ...data.meetings.map((m) => ({ id: m.id, label: m.title, kind: 'Meeting' }))];
  async function make() {
    setBusy(true);
    await shareWork(data, store, choice, recordings).catch(fail);
    setBusy(false);
  }
  return (
    <>
      <Heading>Share my work</Heading>
      <T tone="muted">Makes a view-only page you can send to someone. They open it in any browser without an account, and cannot change your work. It does not update by itself.</T>
      <Group>
        {items.map((x) => <CheckRow key={x.id} title={x.label} subtitle={x.kind} checked={!skipped.includes(x.id)} onChange={(on) => setSkipped(on ? skipped.filter((id) => id !== x.id) : [...skipped, x.id])} />)}
        <CheckRow key="references" title="Include references" checked={references} onChange={setReferences} />
        <CheckRow key="recordings" title="Include meeting recordings" subtitle="Makes a bigger file" checked={recordings} onChange={setRecordings} />
      </Group>
      <Button label={busy ? 'Preparing…' : 'Send view-only page'} disabled={busy || (!choice.projects.length && !choice.meetings.length && !references)} onPress={() => void make()} />
    </>
  );
}

function Backup() {
  const { data, refresh, fail } = useWorkspace();
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { await Sharing.shareAsync((await makeBackup(data)).uri, { mimeType: 'application/json' }); } catch (e) { fail(e); }
    setBusy(false);
  }
  async function restore(uri: string) {
    setBusy(true);
    try { await restoreBackup(uri); await refresh(); } catch (e) { fail(e); }
    setBusy(false);
  }
  async function pick() {
    try {
      const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (result.canceled) return;
      Alert.alert('Replace everything on this phone?', 'Your work here is replaced with the contents of the backup.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Replace', style: 'destructive', onPress: () => void restore(result.assets[0].uri) },
      ]);
    } catch (e) { fail(e); }
  }
  return (
    <>
      <Heading>Backup</Heading>
      <T tone="muted">Your work is saved on this phone only. Save a backup now and then. A backup also moves your work between your computer and your phone.</T>
      <Button label={busy ? 'Please wait…' : 'Save a backup'} disabled={busy} onPress={() => void save()} />
      <Button label="Restore a backup" kind="quiet" disabled={busy} onPress={() => void pick()} />
    </>
  );
}

function People() {
  const c = useColors();
  const { data, store, addMember } = useWorkspace();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('member');
  const mine = data.members.find((m) => m.user_id === data.userId)?.role;
  const canInvite = store.mode === 'cloud' && (mine === 'owner' || mine === 'admin');
  return (
    <>
      <Heading>People</Heading>
      <Group>
        {data.members.map((m) => (
          <Row key={m.id} title={m.full_name} subtitle={store.mode === 'cloud' ? `${m.email} · ${m.role}` : undefined}
            leading={<View style={[styles.avatar, { backgroundColor: c.accentSoft }]}><T tone="accent" bold>{initials(m.full_name)}</T></View>} />
        ))}
        {store.mode === 'local' && <AddPerson key="add" />}
      </Group>
      {canInvite && (
        <>
          <Input label="Invite by email (they join when they sign up)" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
          <Segmented label="Role" value={role} onChange={setRole} options={[{ id: 'member', label: 'Can edit' }, { id: 'viewer', label: 'Can view' }]} />
          <Button label="Invite" disabled={!/^\S+@\S+\.\S+$/.test(email.trim())} onPress={() => void addMember(email.trim(), role, '').then((ok) => { if (ok) setEmail(''); })} />
        </>
      )}
      {supabase && <Button label="Sign out" kind="quiet" onPress={() => void supabase?.auth.signOut()} />}
    </>
  );
}

const styles = StyleSheet.create({
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  swatch: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44, borderRadius: radius.pill, borderWidth: 2, paddingLeft: space.sm, paddingRight: space.lg },
  dot: { width: 24, height: 24, borderRadius: radius.pill },
  avatar: { width: 40, height: 40, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
