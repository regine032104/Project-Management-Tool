"use client";
import Link from "next/link";
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { ACCENTS, addSampleData, removeSampleData, SAMPLE_KEY, themeColors, type AccentName, type Invite, type Role, type SampleManifest, type ThemeMode } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { AddPerson } from "@/components/AddPerson";
import { Icon } from "@/components/icons";
import { NotificationSettings, WorkspaceZone } from "@/components/NotificationSettings";
import { Avatar, CopyButton, Field, PageHeader, PageTransition, Segmented, SectionTitle } from "@/components/ui";
import { downloadBlob } from "@/lib/download";
import { makeBackup, restoreBackup } from "@/lib/local";
import { downloadSharePage } from "@/lib/share";
import { cloudAvailable, supabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme";

export default function Settings() {
  return (
    <PageTransition>
      <PageHeader title="Settings" note="Appearance, notifications, sharing, backup and people." />
      <div className="max-w-4xl space-y-10">
        <Appearance />
        <NotificationSettings />
        <WorkspaceZone />
        <Share />
        {!supabase && <Backup />}
        {!supabase && <SampleData />}
        <People />
      </div>
    </PageTransition>
  );
}

function Appearance() {
  const [theme, setTheme] = useTheme();
  const modes: { id: ThemeMode; label: string }[] = [{ id: "system", label: "Match device" }, { id: "light", label: "Light" }, { id: "dark", label: "Dark" }];
  return (
    <section>
      <SectionTitle>Appearance</SectionTitle>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[0.9375rem] font-medium">Mode</span>
          <Segmented label="Mode" value={theme.mode} onChange={(mode) => setTheme({ mode })} options={modes} />
        </div>
        <fieldset>
          <legend className="mb-2 text-[0.9375rem] font-medium">Color</legend>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(ACCENTS) as AccentName[]).map((name) => (
              <button key={name} type="button" aria-pressed={theme.accent === name} onClick={() => setTheme({ accent: name })}
                className="pressable flex min-h-11 items-center gap-2 rounded-full bg-sunken py-1.5 pl-2 pr-4 text-[0.9375rem] font-medium aria-pressed:bg-accent-soft aria-pressed:ring-2 aria-pressed:ring-accent">
                {/* Each swatch previews the color as it looks in light and in dark. */}
                <span aria-hidden="true" className="size-6 rounded-full" style={{ background: `linear-gradient(135deg, ${themeColors("light", name).accent} 50%, ${themeColors("dark", name).accent} 50%)` }} />
                {ACCENTS[name].label}
              </button>
            ))}
          </div>
        </fieldset>
      </div>
    </section>
  );
}

function Share() {
  const { data, store, fail } = useWorkspace();
  // Everything is chosen unless it was unticked, so new work is included.
  const [skipped, setSkipped] = useState<string[]>([]);
  const [references, setReferences] = useState(false);
  const [recordings, setRecordings] = useState(false);
  const [busy, setBusy] = useState(false);
  const chosen = (list: { id: string }[]) => list.map((x) => x.id).filter((id) => !skipped.includes(id));
  // Documents that belong to a task or meeting travel with it; these stand on their own.
  const written = data.pages.filter((p) => !p.task_id && !p.meeting_id);
  const choice = { projects: chosen(data.projects), meetings: chosen(data.meetings), references, pages: chosen(written) };
  const items = [...data.projects.map((p) => ({ id: p.id, label: p.name, kind: "Project" })), ...data.meetings.map((m) => ({ id: m.id, label: m.title, kind: "Meeting" })), ...written.map((p) => ({ id: p.id, label: p.title, kind: "Document" }))];
  async function make() {
    setBusy(true);
    await downloadSharePage(data, store, choice, recordings).catch(fail);
    setBusy(false);
  }
  const tick = (label: string, checked: boolean, onChange: (v: boolean) => void, note?: string) => (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[0.9375rem]">
      <input type="checkbox" className="check" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {note && <span className="text-[0.8125rem] text-muted">{note}</span>}
    </label>
  );
  return (
    <section id="share">
      <SectionTitle>Share my work</SectionTitle>
      <div className="space-y-3">
        <p className="text-sm text-muted">Makes a view-only page you can send to someone. They open it in any browser without an account, and cannot change your work. It does not update by itself.</p>
        {items.length ? <div className="max-h-64 overflow-y-auto">{items.map((x) => <div key={x.id}>{tick(x.label, !skipped.includes(x.id), (on) => setSkipped(on ? skipped.filter((id) => id !== x.id) : [...skipped, x.id]), x.kind)}</div>)}</div> : <p className="text-sm">Create a project, meeting or document first.</p>}
        <div className="border-t border-line pt-2">
          {tick("Include references", references, setReferences)}
          {tick("Include meeting recordings", recordings, setRecordings, "Makes a bigger file")}
        </div>
        <button type="button" className="btn-primary" disabled={busy || (!choice.projects.length && !choice.meetings.length && !choice.pages.length && !references)} onClick={() => void make()}><Icon name="share" className="size-4" />{busy ? "Preparing…" : "Download view-only page"}</button>
      </div>
    </section>
  );
}

function Backup() {
  const { data, fail } = useWorkspace();
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { downloadBlob(`cohivra-backup-${new Date().toISOString().slice(0, 10)}.json`, await makeBackup(data)); } catch (e) { fail(e); }
    setBusy(false);
  }
  async function restore(e: ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    input.value = "";
    if (!file || !window.confirm("Replace everything here with the contents of this backup?")) return;
    setBusy(true);
    try { await restoreBackup(file); window.location.reload(); } catch (x) { fail(x); setBusy(false); }
  }
  return (
    <section>
      <SectionTitle>Backup</SectionTitle>
      <div className="space-y-3">
        <p className="text-sm text-muted">Your work is saved in this browser on this computer. Clearing browser data removes it, so download a backup now and then.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}><Icon name="download" className="size-4" />Download backup</button>
          <label className="btn-quiet focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent has-disabled:opacity-50"><Icon name="upload" className="size-4" />Restore backup<input type="file" accept=".json,application/json" className="sr-only" disabled={busy} onChange={(e) => void restore(e)} /></label>
        </div>
      </div>
    </section>
  );
}

/** The address an invited person opens. It works on a phone and a computer alike. */
const inviteLink = (token: string) => `${window.location.origin}/invite/${token}`;

/** A message for the invited person, opened in the user's own email program. */
const inviteMail = (email: string, workspace: string, token: string) => {
  const body = `I invited you to "${workspace}" on Cohivra.\n\nOpen this link and log in with ${email} (your Gmail account) to accept:\n${inviteLink(token)}\n\nThe link works until it expires or I cancel it.`;
  return `mailto:${email}?subject=${encodeURIComponent("Join me on Cohivra")}&body=${encodeURIComponent(body)}`;
};

/** Made-up projects, meetings and documents of every kind, for trying the app out. Only in the personal mode. */
function SampleData() {
  const { store, refresh, fail } = useWorkspace();
  // The settings page only draws once the workspace has loaded in the browser, so reading the saved list here is safe.
  const [made, setMade] = useState<SampleManifest | null>(() => {
    try { return typeof localStorage === "undefined" ? null : JSON.parse(localStorage.getItem(SAMPLE_KEY) ?? "null"); } catch { return null; }
  });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  if (store.mode !== "local") return null;
  async function add() {
    setBusy(true);
    setNote("");
    try {
      const list = await addSampleData(store);
      localStorage.setItem(SAMPLE_KEY, JSON.stringify(list));
      setMade(list);
      await refresh();
      setNote("Added. Look in Projects, Tickets and Workspace.");
    } catch (e) { fail(e); }
    setBusy(false);
  }
  async function remove() {
    if (!made || !window.confirm("Remove the sample projects, meetings, documents and files? Your own work is not touched.")) return;
    setBusy(true);
    try {
      await removeSampleData(store, made);
      localStorage.removeItem(SAMPLE_KEY);
      setMade(null);
      await refresh();
      setNote("The sample data is gone.");
    } catch (e) { fail(e); }
    setBusy(false);
  }
  return (
    <section>
      <SectionTitle>Sample data</SectionTitle>
      <div className="space-y-3">
        <p className="text-sm text-muted">Fill this workspace with made-up work to look around: two projects, people, tasks and tickets with screenshots, meetings with agendas, notes and minutes, documents of every kind, files, a recording and references. Your own work is kept apart and can stay.</p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-primary" disabled={busy || !!made} onClick={() => void add()}>{busy && !made ? "Adding…" : "Add sample data"}</button>
          {made && <button type="button" className="btn-quiet" disabled={busy} onClick={() => void remove()}>Remove sample data</button>}
          {note && <span role="status" className="text-sm text-signal">{note}</span>}
        </div>
      </div>
    </section>
  );
}

function People() {
  const { data, store, fail } = useWorkspace();
  const [form, setForm] = useState({ email: "", role: "member" as Role });
  const [waiting, setWaiting] = useState<Invite[]>([]);
  const [note, setNote] = useState("");
  const myRole = data.members.find((m) => m.user_id === data.userId)?.role;
  const canInvite = store.mode === "cloud" && (myRole === "owner" || myRole === "admin");
  useEffect(() => {
    if (canInvite) void store.invites?.().then(setWaiting, () => setWaiting([]));
  }, [canInvite, store]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const email = form.email.trim();
    try {
      await store.invite!(email, form.role);
      setWaiting((await store.invites?.().catch(() => [])) ?? []);
      setNote(`Invitation made for ${email}. Send them the link below. It only works for that Gmail address.`);
      setForm({ ...form, email: "" });
    } catch (err) { fail(err); }
  }
  async function cancel(email: string) {
    try {
      await store.cancelInvite?.(email);
      setWaiting((list) => list.filter((i) => i.email !== email));
    } catch (err) { fail(err); }
  }
  return (
    <section>
      <SectionTitle>People</SectionTitle>
      <ul className="group-list mb-3">
        {data.members.map((m) => (
          <li key={m.id} className="flex min-h-14 items-center gap-3 px-4 py-2">
            <Avatar name={m.full_name} large />
            <span className="min-w-0 flex-1"><span className="block text-[0.9375rem] font-semibold">{m.full_name}</span>{m.email && <span className="block truncate text-[0.8125rem] text-muted">{m.email}</span>}</span>
            {store.mode === "cloud" && <span className="text-[0.8125rem] font-medium capitalize text-muted">{m.role}</span>}
          </li>
        ))}
      </ul>
      <AddPerson />
      {canInvite && (
        <>
          <form onSubmit={submit} className="space-y-3">
            <Field label="Invite by Gmail address"><input className="field" type="email" required autoComplete="off" value={form.email} onChange={(e) => { setForm({ ...form, email: e.target.value }); setNote(""); }} /></Field>
            <Segmented label="Role" value={form.role} onChange={(role) => setForm({ ...form, role })} options={[{ id: "member", label: "Can edit" }, { id: "viewer", label: "Can view" }]} />
            <button className="btn-primary">Invite</button>
            {note && <p role="status" className="text-sm text-signal">{note}</p>}
          </form>
          {waiting.length > 0 && (
            <div className="mt-6">
              <h3 className="mb-1 text-[0.9375rem] font-semibold">Waiting to join</h3>
              <ul className="group-list">
                {waiting.map((i) => (
                  <li key={i.email} className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
                    <span className="min-w-0 flex-1 truncate text-[0.9375rem]">{i.email}<span className="ml-2 text-[0.8125rem] text-muted">{i.role === "viewer" ? "Can view" : "Can edit"}</span></span>
                    {i.token && <CopyButton label="Copy link" text={() => inviteLink(i.token!)} onError={fail} />}
                    {i.token && <a className="btn-quiet" href={inviteMail(i.email, data.workspace.name, i.token)}><Icon name="mail" className="size-4" />Email them</a>}
                    <button type="button" className="btn-quiet" onClick={() => void cancel(i.email)}>Cancel</button>
                  </li>
                ))}
              </ul>
              {typeof window !== "undefined" && /^(localhost|127\.|\[::1\])/.test(window.location.hostname) && (
                <p className="mt-2 text-sm text-muted">This address only works on your computer. Put Cohivra on the internet before sending the link to someone else.</p>
              )}
            </div>
          )}
        </>
      )}
      {supabase && <button type="button" className="btn-quiet mt-3" onClick={() => void supabase?.auth.signOut()}><Icon name="signOut" className="size-4" />Sign out</button>}
      {!supabase && cloudAvailable && <p className="mt-3 text-sm text-muted">Want a team? <Link className="font-semibold text-accent underline" href="/login">Log in with Gmail</Link> to create an online workspace and invite people.</p>}
    </section>
  );
}
