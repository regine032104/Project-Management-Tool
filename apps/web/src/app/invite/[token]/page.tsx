"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { acceptInvite, invitePreview, type InvitePreview } from "@cohivra/shared";
import { GoogleButton, useAuth } from "@/components/auth";
import { spaceKey } from "@/components/spaces";
import { supabase } from "@/lib/supabase";

const ROLES = { owner: "an owner", admin: "an admin", member: "a member", viewer: "a viewer (read only)" } as const;

const PROBLEMS: Record<string, { title: string; body: string }> = {
  invalid: { title: "This invitation link is not valid", body: "It may have been mistyped or copied only in part. Ask the person who invited you to send it again." },
  expired: { title: "This invitation has expired", body: "Invitations last 14 days. Ask the person who invited you for a new one." },
  revoked: { title: "This invitation was cancelled", body: "The person who invited you took it back. Ask them for a new one if this is a mistake." },
  accepted: { title: "This invitation was already used", body: "If it was you, log in and your workspace will be waiting. If not, ask for a new invitation." },
};

/** Where an invitation link lands: sign in with Gmail, come back here, accept, and enter the workspace. */
export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const { account, online, available, notice, signOut } = useAuth();
  const router = useRouter();
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const here = `/invite/${token}`;
  const userId = account?.userId;

  // Looked up again after signing in, so the server can say whether this invitation is for this account.
  useEffect(() => {
    if (!supabase || account === undefined) return;
    let gone = false;
    void invitePreview(supabase, token).then((p) => { if (!gone) setPreview(p); });
    return () => { gone = true; };
  }, [token, userId, account]);

  async function accept() {
    setBusy(true); setError("");
    try {
      const joined = await acceptInvite(supabase!, token);
      if (userId) window.localStorage.setItem(spaceKey(userId), joined.workspace_id);
      router.replace("/");
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }

  const problem = preview && preview.status !== "valid" ? PROBLEMS[preview.status] : null;
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-5 py-10">
      <div className="rise space-y-6 text-center">
        <Link href="/" className="font-serif text-4xl text-accent">Cohivra</Link>
        {!supabase ? (
          // This device is in personal mode. Logging in switches it to online mode and returns here.
          <>
            <h1 className="text-2xl font-bold tracking-[-0.02em]">You were invited to a workspace</h1>
            <p className="text-[0.9375rem] text-muted">Log in with your Gmail account to see and accept the invitation.</p>
            {available ? <GoogleButton next={here} /> : <p role="alert" className="rounded-2xl bg-sunken px-4 py-3 text-sm">Online sign-in is not set up on this computer yet. See docs/SETUP.md.</p>}
          </>
        ) : account === undefined || !preview ? (
          <p role="status" className="text-sm text-muted">Checking the invitation…</p>
        ) : problem ? (
          <>
            <h1 className="text-2xl font-bold tracking-[-0.02em]">{problem.title}</h1>
            <p className="text-[0.9375rem] text-muted">{problem.body}</p>
            <Link href="/" className="btn-primary inline-flex">{account ? "Go to my workspace" : "Go to Cohivra"}</Link>
          </>
        ) : (
          <>
            <div>
              <h1 className="text-2xl font-bold tracking-[-0.02em]">Join {preview.workspace_name}</h1>
              <p className="mt-2 text-[0.9375rem] text-muted">{preview.invited_by ? `${preview.invited_by} invited you` : "You were invited"} as {ROLES[preview.role ?? "member"]}.</p>
              {preview.email_hint && <p className="mt-1 text-[0.8125rem] text-muted">This invitation was sent to {preview.email_hint}.</p>}
            </div>
            {notice && <p role="alert" className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger">{notice}</p>}
            {!account ? (
              <>
                <GoogleButton next={here} label="Continue with Google to accept" />
                <p className="text-[0.8125rem] text-muted">Use the Gmail address the invitation was sent to.</p>
              </>
            ) : preview.matches_me === false ? (
              <>
                <p role="alert" className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger">You are signed in as {account.email}, but this invitation was sent to {preview.email_hint}. Sign out and log in with that Gmail account.</p>
                <button type="button" className="btn-primary w-full" onClick={() => void signOut()}>Sign out</button>
              </>
            ) : (
              <>
                <p className="text-[0.8125rem] text-muted">Signed in as {account.email}</p>
                <button type="button" className="btn-primary w-full" disabled={busy} onClick={() => void accept()}>{busy ? "Joining…" : "Accept invitation"}</button>
              </>
            )}
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          </>
        )}
        {online && account && <Link href="/" className="block text-sm font-semibold text-accent">Skip, go to my workspace</Link>}
      </div>
    </div>
  );
}
