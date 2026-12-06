"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import type { Provider } from "@supabase/supabase-js";
import { claimInvites, createCloudStore, createWorkspace, listWorkspaces, type CohivraStore, type Workspace } from "@cohivra/shared";
import { useWorkspace, WorkspaceProvider } from "@cohivra/shared/react";
import { createWebStore } from "@/lib/local";
import { supabase } from "@/lib/supabase";
import { Icon } from "./icons";
import { Field } from "./ui";

const NAV = [
  ["/", "Home", "home"], ["/projects", "Projects", "projects"], ["/tickets", "Tickets", "tickets"], ["/meetings", "Workspace", "meetings"],
  ["/library", "References", "references"], ["/settings", "Settings", "settings"],
] as const;

export function Shell({ children }: { children: ReactNode }) {
  return supabase ? <CloudGate>{children}</CloudGate> : <PersonalGate>{children}</PersonalGate>;
}

/** No account: the work is saved on this computer and opens straight away. */
function PersonalGate({ children }: { children: ReactNode }) {
  const store = useMemo(() => createWebStore(), []);
  return <Workspaced store={store}>{children}</Workspaced>;
}

function Workspaced({ store, children }: { store: CohivraStore; children: ReactNode }) {
  return (
    <WorkspaceProvider store={store} fallback={(error, retry) => (
      <Centered>
        {error ? (
          <>
            <p role="alert" className="mb-3 text-sm text-danger">{error}</p>
            <button className="btn-primary" onClick={retry}>Try again</button>
          </>
        ) : <p className="text-sm text-muted">Opening your work…</p>}
      </Centered>
    )}>
      <Frame>{children}</Frame>
    </WorkspaceProvider>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { data, error, dismissError, canEdit } = useWorkspace();
  const ticketDetail = path.startsWith("/tickets/");
  const current = NAV.findIndex(([href]) => href === "/"
    ? path === "/"
    : path === href || path.startsWith(`${href}/`) || (href === "/meetings" && path.startsWith("/documents/")));
  const highlight = { opacity: current < 0 ? 0 : 1 };
  // Settings is the gear on Home in the compact layout.
  const bar = NAV.filter(([href]) => href !== "/settings");
  const links = (compact: boolean) => (compact ? bar : NAV).map(([href, label, icon], i) => (
    <Link key={href} href={href} aria-current={i === current ? "page" : undefined}
      className={`pressable relative flex items-center ${compact
        ? `h-[var(--tabbar-height)] min-w-0 flex-col justify-center gap-0.5 text-[10px] font-medium ${i === current ? "text-accent" : "text-muted"}`
        : `h-11 gap-3 rounded-xl px-3 text-[0.9375rem] ${i === current ? "font-semibold text-accent" : "font-medium text-ink hover:bg-sunken/70"}`}`}>
      <Icon name={icon} className={compact ? "size-6" : "size-5"} />
      <span className="min-w-0 max-w-full truncate">{label}</span>
    </Link>
  ));
  return (
    <div className="md:grid md:min-h-dvh md:grid-cols-[var(--nav-width)_minmax(0,1fr)]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:bg-surface focus:p-2">Skip to content</a>

      <aside style={{ viewTransitionName: "app-nav" }} className="material sticky top-0 hidden h-dvh flex-col border-r border-line md:flex">
        <div className="px-6 pb-5 pt-6">
          <Link href="/" className="font-serif text-[1.75rem] tracking-tight text-accent">Cohivra</Link>
          <p className="mt-0.5 truncate text-[0.8125rem] text-muted">{supabase ? data.workspace.name : "Saved on this computer"}</p>
        </div>
        <nav aria-label="Main" className="relative mx-3 flex flex-col gap-1">
          <span aria-hidden="true" className="slider inset-x-0 top-0 h-11 rounded-xl bg-accent-soft" style={{ ...highlight, translate: `0 ${Math.max(0, current) * 3}rem` }} />
          {links(false)}
        </nav>
        {supabase && <button className="pressable mx-3 mb-4 mt-auto flex h-11 items-center gap-3 rounded-xl px-3 text-[0.9375rem] font-medium text-muted hover:bg-sunken/70 hover:text-ink" onClick={() => void supabase?.auth.signOut()}><Icon name="signOut" />Sign out</button>}
      </aside>

      <main id="main" className={`mx-auto w-full min-w-0 px-4 pb-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+1.5rem)] pt-5 md:pb-12 ${ticketDetail ? "md:px-5" : "md:px-10 md:pt-10"}`}>
        {!canEdit && <p className="mb-4 rounded-2xl bg-sunken px-4 py-3 text-sm">You can look at this work but not change it.</p>}
        {error && (
          <div role="alert" className="rise mb-4 flex items-center justify-between gap-3 rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger">
            <span>{error}</span>
            <button className="pressable min-h-8 font-semibold underline" onClick={dismissError}>Dismiss</button>
          </div>
        )}
        {children}
      </main>

      <nav aria-label="Main" style={{ viewTransitionName: "app-tabs" }} className="material fixed inset-x-0 bottom-0 z-30 border-t border-line pb-[env(safe-area-inset-bottom)] md:hidden">
        <div className="relative grid grid-cols-5">
          <span aria-hidden="true" className="slider left-0 top-1 h-[calc(var(--tabbar-height)-0.5rem)] w-1/5 px-1" style={{ opacity: current < 0 || current >= bar.length ? 0 : 1, translate: `${Math.max(0, Math.min(current, bar.length - 1)) * 100}% 0` }}>
            <span className="block h-full rounded-xl bg-accent-soft" />
          </span>
          {links(true)}
        </div>
      </nav>
    </div>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="flex min-h-dvh items-center justify-center p-5"><div className="rise w-full max-w-sm text-center">{children}</div></div>;
}

type Session = { userId: string } | null | undefined;

function CloudGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>(undefined);
  useEffect(() => {
    const { data } = supabase!.auth.onAuthStateChange((_event, s) => setSession(s ? { userId: s.user.id } : null));
    return () => data.subscription.unsubscribe();
  }, []);
  if (session === undefined) return <Centered><p className="text-sm text-muted">Checking your session…</p></Centered>;
  if (!session) return <SignIn />;
  return <WorkspaceGate key={session.userId} userId={session.userId}>{children}</WorkspaceGate>;
}

function WorkspaceGate({ userId, children }: { userId: string; children: ReactNode }) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  // Anyone who was invited by email joins first, so their workspace is already there when the list loads.
  const load = useCallback(() => claimInvites(supabase!).then(() => listWorkspaces(supabase!)).then(setWorkspaces, (e: Error) => setError(e.message)), []);
  useEffect(() => { void load(); }, [load]);
  const workspace = workspaces?.[0];
  const store = useMemo(() => (workspace ? createCloudStore(supabase!, workspace, userId) : null), [workspace, userId]);

  if (store) return <Workspaced store={store}>{children}</Workspaced>;
  if (!workspaces) return <Centered><p className="text-sm text-muted">{error || "Loading workspaces…"}</p></Centered>;
  async function create(e: FormEvent) {
    e.preventDefault();
    try {
      await createWorkspace(supabase!, name);
      await load();
    } catch (x) {
      setError((x as Error).message);
    }
  }
  return (
    <Centered>
      <form onSubmit={create} className="space-y-4 text-left">
        <h1 className="text-2xl font-bold tracking-[-0.02em]">Name your workspace</h1>
        <Field label="Workspace name"><input className="field" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <button className="btn-primary w-full">Create workspace</button>
        <button type="button" className="btn-quiet w-full" onClick={() => void supabase?.auth.signOut()}>Sign out</button>
      </form>
    </Centered>
  );
}

const SOCIAL_NAMES: Record<string, string> = { google: "Google", github: "GitHub", apple: "Apple", azure: "Microsoft", facebook: "Facebook", discord: "Discord", linkedin_oidc: "LinkedIn" };
/** The social accounts switched on in Supabase, listed in NEXT_PUBLIC_SOCIAL_LOGINS (for example "google,github"). Nothing shows until one is. */
const SOCIAL = (process.env.NEXT_PUBLIC_SOCIAL_LOGINS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

function SignIn() {
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    const { email, password, name } = form;
    const { data, error } = creating
      ? await supabase!.auth.signUp({ email, password, options: { data: { full_name: name } } })
      : await supabase!.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) setMessage(error.message);
    else if (creating && !data.session) {
      setCreating(false);
      setForm((f) => ({ ...f, password: "" }));
      setMessage("Check your email to confirm your account, then sign in.");
    }
  }
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  return (
    <Centered>
      <form onSubmit={submit} className="space-y-4 text-left">
        <div className="pb-1 text-center">
          <h1 className="font-serif text-4xl text-accent">Cohivra</h1>
          <p className="mt-1 text-[0.9375rem] text-muted">{creating ? "Create your account" : "Sign in to your workspace"}</p>
        </div>
        {creating && <div className="rise"><Field label="Full name"><input className="field" required autoComplete="name" value={form.name} onChange={set("name")} /></Field></div>}
        <Field label="Email"><input className="field" type="email" required autoComplete="email" value={form.email} onChange={set("email")} /></Field>
        <Field label="Password"><input className="field" type="password" required minLength={8} autoComplete={creating ? "new-password" : "current-password"} value={form.password} onChange={set("password")} /></Field>
        {message && <p role="status" className="rise text-sm text-signal">{message}</p>}
        <button className="btn-primary w-full" disabled={busy}>{creating ? "Create account" : "Sign in"}</button>
        <button type="button" className="pressable min-h-11 w-full text-sm font-semibold text-accent" onClick={() => { setCreating(!creating); setMessage(""); }}>{creating ? "I already have an account" : "Create an account"}</button>
        {SOCIAL.length > 0 && (
          <div className="space-y-2 border-t border-line pt-4">
            <p className="text-center text-[0.8125rem] text-muted">or use an account you already have</p>
            {SOCIAL.map((provider) => (
              <button key={provider} type="button" className="btn-quiet w-full" onClick={async () => {
                const { error } = await supabase!.auth.signInWithOAuth({ provider: provider as Provider, options: { redirectTo: window.location.origin } });
                if (error) setMessage(error.message);
              }}>Continue with {SOCIAL_NAMES[provider] ?? provider}</button>
            ))}
          </div>
        )}
      </form>
    </Centered>
  );
}
