"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { syncGoogleIdentity } from "@cohivra/shared";
import { chooseMode, cloudAvailable, onlineByFlag, supabase } from "@/lib/supabase";
import { Field } from "./ui";

export interface Account { userId: string; email: string; name: string; picture?: string }
interface Auth {
  /** Online mode: people have accounts and the work is kept on the server. */
  online: boolean;
  /** The sign-in service is set up, so Log in can work. */
  available: boolean;
  /** undefined while the saved session is being checked. */
  account: Account | null | undefined;
  /** Why the last sign-in or session ended, in words a person can act on. */
  notice: string;
  clearNotice(): void;
  signInWithGoogle(next?: string): Promise<void>;
  signOut(): Promise<void>;
  /** Switches this device to online mode (and back). Reloads. */
  goOnline(): void;
  goPersonal(): void;
}

const Context = createContext<Auth | null>(null);
export const useAuth = () => {
  const value = useContext(Context);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
};

export const NEXT_KEY = "cohivra.next";
const AUTO_KEY = "cohivra.autogoogle";
const PASSWORD_LOGIN = process.env.NEXT_PUBLIC_PASSWORD_LOGIN === "1";
const GMAIL = /^[^@\s]+@gmail\.com$/i;

/** Only paths inside this app are followed after signing in, never another website. */
export const safePath = (value: string | null | undefined) => (value && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\") ? value : "/");

function readableError(code: string | null, description: string | null): string {
  const text = `${code ?? ""} ${description ?? ""}`.toLowerCase();
  if (text.includes("access_denied") || text.includes("cancel")) return "Sign-in was cancelled. You can try again when you are ready.";
  if (text.includes("database error saving new user") || text.includes("gmail")) return "That Google account cannot be used. Cohivra accepts verified Gmail accounts only.";
  if (text.includes("expired")) return "That sign-in link has expired. Please log in again.";
  if (text.includes("provider is not enabled") || text.includes("unsupported provider")) return "Google sign-in is not switched on yet. The owner needs to finish the Google setup in Supabase.";
  return "Sign-in did not finish. Please try again.";
}

/** Google sends a person back with an error in the address when sign-in is cancelled or refused. */
function urlNotice(): string {
  if (typeof window === "undefined") return "";
  const found = new URLSearchParams(`${window.location.search}&${window.location.hash.replace(/^#/, "")}`);
  return found.get("error") || found.get("error_description") ? readableError(found.get("error"), found.get("error_description")) : "";
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account | null | undefined>(supabase ? undefined : null);
  const [notice, setNotice] = useState(urlNotice);
  const leaving = useRef(false);
  const hadSession = useRef(false);

  const signInWithGoogle = useCallback(async (next?: string) => {
    if (!supabase) return;
    setNotice("");
    if (next) window.sessionStorage.setItem(NEXT_KEY, safePath(next));
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      // The whole app address must be in Supabase's list of redirect URLs. See docs/SETUP.md.
      options: { redirectTo: window.location.origin, queryParams: { prompt: "select_account" } },
    });
    if (error) setNotice(readableError(error.name, error.message));
  }, []);

  useEffect(() => {
    if (!supabase) return;
    // The message for an error Google sent back is already showing (see urlNotice); take the error out of the address.
    if (urlNotice()) window.history.replaceState(null, "", window.location.pathname);
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (!session) {
        setAccount(null);
        // Someone pressed Log in while on personal mode: this device just switched, so carry on to Google.
        if (event === "INITIAL_SESSION" && window.sessionStorage.getItem(AUTO_KEY)) {
          window.sessionStorage.removeItem(AUTO_KEY);
          setTimeout(() => void signInWithGoogle(), 0);
        }
        // A session that ends by itself (it expired, or was revoked elsewhere) is explained; signing out on purpose is not.
        if (hadSession.current && !leaving.current) setNotice("Your session ended, so you were signed out. Please log in again.");
        hadSession.current = false;
        leaving.current = false;
        return;
      }
      const email = (session.user.email ?? "").toLowerCase();
      const verified = !!session.user.email_confirmed_at || session.user.user_metadata?.email_verified === true;
      // Cohivra accepts verified Gmail accounts only. The database enforces it for new Google accounts too; this covers the rest.
      if (!PASSWORD_LOGIN && !(GMAIL.test(email) && verified)) {
        setNotice("Cohivra accepts verified Gmail accounts only. Please sign in with a Gmail account.");
        leaving.current = true;
        setTimeout(() => void supabase!.auth.signOut(), 0);
        setAccount(null);
        return;
      }
      hadSession.current = true;
      const meta = session.user.user_metadata ?? {};
      setAccount({ userId: session.user.id, email, name: (meta.full_name as string) || (meta.name as string) || email.split("@")[0]!, picture: (meta.avatar_url as string) || (meta.picture as string) || undefined });
      // Not awaited here: calling Supabase inside this callback can wait on itself.
      if (event === "SIGNED_IN") setTimeout(() => void syncGoogleIdentity(supabase!), 0);
    });
    return () => data.subscription.unsubscribe();
  }, [signInWithGoogle]);

  const signOut = useCallback(async () => {
    leaving.current = true;
    window.sessionStorage.removeItem(NEXT_KEY);
    await supabase?.auth.signOut();
  }, []);

  const value = useMemo<Auth>(() => ({
    online: !!supabase, available: cloudAvailable, account, notice, clearNotice: () => setNotice(""),
    signInWithGoogle, signOut, goOnline: () => chooseMode(true), goPersonal: () => chooseMode(false),
  }), [account, notice, signInWithGoogle, signOut]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** Google's own mark, in its own colors, as its brand guidelines ask. */
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className="size-5 shrink-0">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

export function GoogleButton({ next, label = "Continue with Google" }: { next?: string; label?: string }) {
  const { signInWithGoogle, online, available, goOnline } = useAuth();
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" disabled={busy || (!online && !available)}
      className="pressable flex min-h-12 w-full items-center justify-center gap-3 rounded-xl border border-[#dadce0] bg-white px-4 text-[0.9375rem] font-medium text-[#3c4043] shadow-sm transition hover:bg-[#f8f9fa] disabled:opacity-60"
      onClick={() => { setBusy(true); if (online) void signInWithGoogle(next).finally(() => setBusy(false)); else { if (next) window.sessionStorage.setItem(NEXT_KEY, safePath(next)); window.sessionStorage.setItem(AUTO_KEY, "1"); goOnline(); } }}>
      <GoogleMark />{label}
    </button>
  );
}

/** The login page. Google is the way in; email and password only appears when the owner switches it on. */
export function LoginScreen({ next }: { next?: string }) {
  const { online, available, notice, clearNotice, goPersonal } = useAuth();
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-5 py-10">
      <div className="rise space-y-6">
        <div className="text-center">
          <Link href="/" className="font-serif text-4xl text-accent">Cohivra</Link>
          <h1 className="mt-4 text-2xl font-bold tracking-[-0.02em]">Log in</h1>
          <p className="mt-1 text-[0.9375rem] text-muted">Use your Gmail account. If you are new, this also creates your account.</p>
        </div>
        {notice && (
          <div role="alert" className="rise rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger">
            {notice} <button type="button" className="font-semibold underline" onClick={clearNotice}>Dismiss</button>
          </div>
        )}
        {available ? <GoogleButton next={next} /> : (
          <p role="alert" className="rounded-2xl bg-sunken px-4 py-3 text-sm">Online sign-in is not set up on this computer yet. The owner needs to fill in the Supabase address and key in <code>apps/web/.env.local</code>. See docs/SETUP.md.</p>
        )}
        {PASSWORD_LOGIN && online && <PasswordForm />}
        <p className="text-center text-[0.8125rem] text-muted">Only verified @gmail.com accounts can sign in. Cohivra never sees your Google password.</p>
        {!online && <p className="text-center text-sm text-muted">Without logging in, Cohivra keeps your work on this computer only.</p>}
        {online && !onlineByFlag && (
          <button type="button" className="pressable min-h-11 w-full text-sm font-semibold text-accent" onClick={goPersonal}>Use Cohivra without an account</button>
        )}
      </div>
    </div>
  );
}

function PasswordForm() {
  const [form, setForm] = useState({ email: "", password: "" });
  const [message, setMessage] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase!.auth.signInWithPassword(form);
    if (error) setMessage(error.message);
  }
  return (
    <form onSubmit={submit} className="space-y-3 border-t border-line pt-4">
      <Field label="Email"><input className="field" type="email" required autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
      <Field label="Password"><input className="field" type="password" required autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
      {message && <p role="alert" className="text-sm text-danger">{message}</p>}
      <button className="btn-primary w-full">Sign in</button>
    </form>
  );
}

/** What a signed-out visitor sees first: what Cohivra is, and a visible way in. */
export function Welcome() {
  const router = useRouter();
  const { notice } = useAuth();
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col px-5 py-5 md:px-8">
      <header className="flex items-center justify-between">
        <span className="font-serif text-[1.75rem] text-accent">Cohivra</span>
        <button type="button" className="btn-primary" onClick={() => router.push("/login")}>Log in</button>
      </header>
      <main className="my-auto py-16">
        <h1 className="max-w-xl text-[2.25rem] font-bold leading-[1.1] tracking-[-0.03em] md:text-5xl">Your projects, tasks and meetings, kept together.</h1>
        <p className="mt-4 max-w-lg text-lg text-muted">Plan work on a computer. Check what is due, update a task and join a meeting from your phone. Reminders find you before a deadline does.</p>
        {notice && <p role="alert" className="mt-6 max-w-lg rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger">{notice}</p>}
        <div className="mt-8 max-w-xs"><GoogleButton next="/" /></div>
      </main>
    </div>
  );
}
