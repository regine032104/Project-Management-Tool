"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { acceptInvite, createCloudStore, createWorkspace, listWorkspaces, myInvites, type CohivraStore, type WaitingInvite, type Workspace } from "@cohivra/shared";
import { useWorkspace, WorkspaceProvider } from "@cohivra/shared/react";
import { createWebStore } from "@/lib/local";
import { supabase } from "@/lib/supabase";
import { AccountMenu } from "./AccountMenu";
import { AuthProvider, LoginScreen, NEXT_KEY, safePath, useAuth, Welcome, type Account } from "./auth";
import { Icon, type IconName } from "./icons";
import { NotificationBell, NotificationsProvider, useNotifications } from "./Notifications";
import { SpacesContext, spaceKey, type Spaces } from "./spaces";
import { Field } from "./ui";

const NAV = [
  ["/", "Home", "home"], ["/projects", "Projects", "projects"], ["/tickets", "Tickets", "tickets"], ["/meetings", "Workspace", "meetings"],
  ["/library", "References", "references"], ["/settings", "Settings", "settings"],
] as const;

/** The phone's everyday screens. Detailed planning stays on the computer, and is still reachable from Me. */
const PHONE_NAV: readonly (readonly [string, string, IconName])[] = [
  ["/", "Home", "home"], ["/tasks", "Tasks", "tasks"], ["/meetings", "Meetings", "meetings"], ["/notifications", "Alerts", "bell"], ["/me", "Me", "user"],
];

/** Pages that work without a workspace and for people who are not signed in: the login page and invitation links. */
const bare = (path: string) => path === "/login" || path.startsWith("/invite/");

const noSubscribe = () => () => {};

export function Shell({ children }: { children: ReactNode }) {
  // Whether this device is in personal or online mode is only known in the browser.
  const ready = useSyncExternalStore(noSubscribe, () => true, () => false);
  if (!ready) return <Centered><p className="text-sm text-muted">Opening Cohivra…</p></Centered>;
  return <AuthProvider>{supabase ? <CloudGate>{children}</CloudGate> : <PersonalGate>{children}</PersonalGate>}</AuthProvider>;
}

/** No account: the work is saved on this computer and opens straight away. */
function PersonalGate({ children }: { children: ReactNode }) {
  const store = useMemo(() => createWebStore(), []);
  const path = usePathname();
  if (bare(path)) return <>{children}</>;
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
      <NotificationsProvider><Frame>{children}</Frame></NotificationsProvider>
    </WorkspaceProvider>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const path = usePathname();
  const { data, error, dismissError, canEdit } = useWorkspace();
  const { online, signOut } = useAuth();
  const { unread } = useNotifications();
  const ticketDetail = path.startsWith("/tickets/");
  const matches = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`) || (href === "/meetings" && path.startsWith("/documents/")));
  const current = NAV.findIndex(([href]) => matches(href));
  const phoneCurrent = PHONE_NAV.findIndex(([href]) => matches(href));
  const highlight = { opacity: current < 0 ? 0 : 1 };
  const side = NAV.map(([href, label, icon], i) => (
    <Link key={href} href={href} aria-current={i === current ? "page" : undefined}
      className={`pressable relative flex h-11 items-center gap-3 rounded-xl px-3 text-[0.9375rem] ${i === current ? "font-semibold text-accent" : "font-medium text-ink hover:bg-sunken/70"}`}>
      <Icon name={icon} className="size-5" />
      <span className="min-w-0 max-w-full truncate">{label}</span>
    </Link>
  ));
  const tabs = PHONE_NAV.map(([href, label, icon], i) => (
    <Link key={href} href={href} aria-current={i === phoneCurrent ? "page" : undefined}
      className={`pressable relative flex h-[var(--tabbar-height)] min-w-0 flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${i === phoneCurrent ? "text-accent" : "text-muted"}`}>
      <span className="relative">
        <Icon name={icon} className="size-6" />
        {href === "/notifications" && unread > 0 && <span aria-hidden="true" className="tabular absolute -right-2 -top-1 grid min-w-4 place-items-center rounded-full bg-danger px-1 text-[0.625rem] font-bold leading-4 text-white">{unread > 99 ? "99+" : unread}</span>}
      </span>
      <span className="min-w-0 max-w-full truncate">{label}{href === "/notifications" && unread > 0 && <span className="sr-only">, {unread} unread</span>}</span>
    </Link>
  ));
  return (
    <div className="md:grid md:min-h-dvh md:grid-cols-[var(--nav-width)_minmax(0,1fr)]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:bg-surface focus:p-2">Skip to content</a>

      <aside style={{ viewTransitionName: "app-nav" }} className="material sticky top-0 hidden h-dvh flex-col border-r border-line md:flex">
        <div className="px-6 pb-5 pt-6">
          <Link href="/" className="font-serif text-[1.75rem] tracking-tight text-accent">Cohivra</Link>
          <p className="mt-0.5 truncate text-[0.8125rem] text-muted">{online ? data.workspace.name : "Saved on this computer"}</p>
        </div>
        <nav aria-label="Main" className="relative mx-3 flex flex-col gap-1">
          <span aria-hidden="true" className="slider inset-x-0 top-0 h-11 rounded-xl bg-accent-soft" style={{ ...highlight, translate: `0 ${Math.max(0, current) * 3}rem` }} />
          {side}
        </nav>
        {online && <button className="pressable mx-3 mb-4 mt-auto flex h-11 items-center gap-3 rounded-xl px-3 text-[0.9375rem] font-medium text-muted hover:bg-sunken/70 hover:text-ink" onClick={() => void signOut()}><Icon name="signOut" />Sign out</button>}
      </aside>

      <main id="main" className={`mx-auto w-full min-w-0 px-4 pb-[calc(var(--tabbar-height)+env(safe-area-inset-bottom)+1.5rem)] pt-5 md:pb-12 ${ticketDetail ? "md:px-5" : "md:px-10 md:pt-6"}`}>
        {/* On a computer: the bell and the account menu, or Log in. On a phone these live in the tab bar and on the Me screen. */}
        <div className="relative z-30 mb-2 hidden items-center justify-end gap-1 md:flex"><NotificationBell /><AccountMenu /></div>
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
          <span aria-hidden="true" className="slider left-0 top-1 h-[calc(var(--tabbar-height)-0.5rem)] w-1/5 px-1" style={{ opacity: phoneCurrent < 0 ? 0 : 1, translate: `${Math.max(0, phoneCurrent) * 100}% 0` }}>
            <span className="block h-full rounded-xl bg-accent-soft" />
          </span>
          {tabs}
        </div>
      </nav>
    </div>
  );
}

export function Centered({ children }: { children: ReactNode }) {
  return <div className="flex min-h-dvh items-center justify-center p-5"><div className="rise w-full max-w-sm text-center">{children}</div></div>;
}

// ---- Online mode ------------------------------------------------------------------------------------------------

function CloudGate({ children }: { children: ReactNode }) {
  const { account } = useAuth();
  const path = usePathname();
  if (account === undefined) return <Centered><p role="status" className="text-sm text-muted">Checking your session…</p></Centered>;
  if (!account) {
    // Private pages are not shown to signed-out people: they are sent to log in and come back to the page they asked for.
    if (bare(path)) return <>{children}</>;
    if (path === "/") return <Welcome />;
    return <SendToLogin />;
  }
  return <SignedIn account={account}>{children}</SignedIn>;
}

function SendToLogin() {
  const router = useRouter();
  useEffect(() => {
    const here = `${window.location.pathname}${window.location.search}`;
    router.replace(`/login?next=${encodeURIComponent(here)}`);
  }, [router]);
  return <Centered><p role="status" className="text-sm text-muted">Taking you to log in…</p></Centered>;
}

function SignedIn({ account, children }: { account: Account; children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  // A person who logged in from an invitation or a private link goes back to it.
  useEffect(() => {
    const next = window.sessionStorage.getItem(NEXT_KEY);
    if (next) { window.sessionStorage.removeItem(NEXT_KEY); router.replace(safePath(next)); }
  }, [router]);
  if (bare(path)) return <>{children}</>;
  return <WorkspaceGate key={account.userId} account={account}>{children}</WorkspaceGate>;
}

/** A person can own one workspace and belong to others. They pick one; the choice is remembered on this device. */
function WorkspaceGate({ account, children }: { account: Account; children: ReactNode }) {
  const [spaces, setSpaces] = useState<Workspace[]>();
  const [invites, setInvites] = useState<WaitingInvite[]>([]);
  // This only draws in the browser (see Shell), so the remembered choice can be read straight away.
  const [chosen, setChosen] = useState<string | null>(() => window.localStorage.getItem(spaceKey(account.userId)));
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const [list, waiting] = await Promise.all([listWorkspaces(supabase!), myInvites(supabase!)]);
      setSpaces(list);
      setInvites(waiting);
    } catch (e) { setError((e as Error).message); }
  }, []);
  useEffect(() => {
    let gone = false;
    void Promise.all([listWorkspaces(supabase!), myInvites(supabase!)]).then(
      ([list, waiting]) => { if (!gone) { setSpaces(list); setInvites(waiting); } },
      (e: Error) => { if (!gone) setError(e.message); },
    );
    return () => { gone = true; };
  }, []);

  const current = spaces?.find((w) => w.id === chosen) ?? spaces?.[0];
  const choose = useCallback((id: string) => { window.localStorage.setItem(spaceKey(account.userId), id); setChosen(id); }, [account.userId]);
  const create = useCallback(async (name: string) => { const id = await createWorkspace(supabase!, name); await load(); choose(id); }, [load, choose]);
  const accept = useCallback(async (token: string) => { const joined = await acceptInvite(supabase!, token); await load(); choose(joined.workspace_id); }, [load, choose]);
  const store = useMemo(() => (current ? createCloudStore(supabase!, current, account.userId) : null), [current, account.userId]);
  const value = useMemo<Spaces | null>(() => (current && spaces ? { spaces, current, invites, choose, create, accept } : null), [spaces, current, invites, choose, create, accept]);

  if (store && value) {
    // Keyed by workspace, so switching starts a clean view of the other workspace.
    return <SpacesContext.Provider value={value}><Workspaced key={current!.id} store={store}>{children}</Workspaced></SpacesContext.Provider>;
  }
  if (!spaces) return <Centered><p role={error ? "alert" : "status"} className={`text-sm ${error ? "text-danger" : "text-muted"}`}>{error || "Loading your workspaces…"}</p>{error && <button className="btn-primary mt-3" onClick={() => { setError(""); void load(); }}>Try again</button>}</Centered>;
  return <Onboarding account={account} invites={invites} create={create} accept={accept} />;
}

/** The first screen for someone with no workspace yet: start their own, or join one they were invited to. */
function Onboarding({ account, invites, create, accept }: { account: Account; invites: WaitingInvite[]; create(name: string): Promise<void>; accept(token: string): Promise<void> }) {
  const { signOut } = useAuth();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(work: () => Promise<void>) {
    setBusy(true); setError("");
    try { await work(); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-5 py-10">
      <div className="rise space-y-8">
        <div>
          <h1 className="text-[1.75rem] font-bold leading-tight tracking-[-0.02em]">Welcome, {account.name.split(" ")[0]}</h1>
          <p className="mt-1 text-[0.9375rem] text-muted">Signed in as {account.email}. How would you like to start?</p>
        </div>
        {invites.length > 0 && (
          <section aria-label="Invitations">
            <h2 className="mb-1 text-lg font-bold tracking-[-0.015em]">Join a project</h2>
            <ul className="group-list">
              {invites.map((i) => (
                <li key={i.token} className="flex min-h-14 items-center gap-3 px-4 py-2">
                  <span className="min-w-0 flex-1"><span className="block truncate text-[0.9375rem] font-semibold">{i.workspace_name}</span><span className="block text-[0.8125rem] text-muted">You were invited as {i.role === "viewer" ? "a viewer" : i.role}</span></span>
                  <button className="btn-primary" disabled={busy} onClick={() => void run(() => accept(i.token))}>Accept</button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <form onSubmit={(e: FormEvent) => { e.preventDefault(); void run(() => create(name)); }} className="space-y-3">
          <h2 className="text-lg font-bold tracking-[-0.015em]">Manage your own workspace</h2>
          <p className="text-[0.9375rem] text-muted">You become its owner. Add projects, tasks and meetings, then invite your team.</p>
          <Field label="Workspace name"><input className="field" required maxLength={80} placeholder="For example, Field study team" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <button className="btn-primary w-full" disabled={busy || !name.trim()}>Create workspace</button>
        </form>
        {invites.length === 0 && <p className="text-sm text-muted">Were you invited by someone? Open the invitation link they sent you, and you will come back here to accept it.</p>}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <button type="button" className="btn-quiet w-full" onClick={() => void signOut()}>Sign out</button>
      </div>
    </div>
  );
}

export { LoginScreen };
