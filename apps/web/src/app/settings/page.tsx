"use client";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { ACCENTS, themeColors, type AccentName, type Role, type ThemeMode } from "@cohivra/shared";
import { useWorkspace } from "@cohivra/shared/react";
import { AddPerson } from "@/components/AddPerson";
import { Icon } from "@/components/icons";
import { Avatar, Field, PageHeader, PageTransition, Segmented, SectionTitle } from "@/components/ui";
import { downloadBlob } from "@/lib/download";
import { makeBackup, restoreBackup } from "@/lib/local";
import { downloadSharePage } from "@/lib/share";
import { supabase } from "@/lib/supabase";
import { useTheme } from "@/lib/theme";

export default function Settings() {
  return (
    <PageTransition>
      <PageHeader title="Settings" note="Appearance, sharing, backup and people." />
      <div className="max-w-2xl space-y-8">
        <Appearance />
        <Share />
        {!supabase && <Backup />}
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
      <div className="card space-y-4 p-4">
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
      <div className="card space-y-3 p-4">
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
      <div className="card space-y-3 p-4">
        <p className="text-sm text-muted">Your work is saved in this browser on this computer. Clearing browser data removes it, so download a backup now and then.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" disabled={busy} onClick={() => void save()}><Icon name="download" className="size-4" />Download backup</button>
          <label className="btn-quiet focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent has-disabled:opacity-50"><Icon name="upload" className="size-4" />Restore backup<input type="file" accept=".json,application/json" className="sr-only" disabled={busy} onChange={(e) => void restore(e)} /></label>
        </div>
      </div>
    </section>
  );
}

function People() {
  const { data, store, addMember } = useWorkspace();
  const [form, setForm] = useState({ email: "", role: "member" as Role });
  const myRole = data.members.find((m) => m.user_id === data.userId)?.role;
  const canInvite = store.mode === "cloud" && (myRole === "owner" || myRole === "admin");
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (await addMember(form.email, form.role, "")) setForm({ ...form, email: "" });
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
        <form onSubmit={submit} className="card space-y-3 p-4">
          <Field label="Email of someone with a Cohivra account"><input className="field" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Segmented label="Role" value={form.role} onChange={(role) => setForm({ ...form, role })} options={[{ id: "member", label: "Can edit" }, { id: "viewer", label: "Can view" }]} />
          <button className="btn-primary">Add person</button>
        </form>
      )}
      {supabase && <button type="button" className="btn-quiet mt-3" onClick={() => void supabase?.auth.signOut()}><Icon name="signOut" className="size-4" />Sign out</button>}
    </section>
  );
}
