"use client";
import Link from "next/link";
import { useWorkspace } from "@cohivra/shared/react";
import { useAuth } from "@/components/auth";
import { Icon, type IconName } from "@/components/icons";
import { useSpaces } from "@/components/spaces";
import { Avatar, PageHeader, PageTransition, SectionTitle } from "@/components/ui";

const LINKS: readonly (readonly [string, string, IconName])[] = [
  ["/projects", "Projects and planning", "projects"], ["/tickets", "Tickets", "tickets"], ["/library", "References", "references"], ["/settings", "Settings", "settings"],
];

/** The phone's account screen: who is signed in, which workspace, and the places that are not in the bottom bar. */
export default function Me() {
  const { account, online, available, signOut } = useAuth();
  const { data } = useWorkspace();
  const spaces = useSpaces();
  return (
    <PageTransition>
      <PageHeader title="Me" />
      <div className="mx-auto max-w-2xl space-y-7">
        {account ? (
          <div className="flex items-center gap-4 rounded-2xl bg-sunken px-4 py-4">
            <Avatar name={account.name} large />
            <div className="min-w-0"><p className="truncate text-lg font-semibold">{account.name}</p><p className="truncate text-sm text-muted">{account.email}</p></div>
          </div>
        ) : (
          <div className="rounded-2xl bg-sunken px-4 py-4">
            <p className="text-[0.9375rem] font-semibold">{online ? "You are not logged in" : "Saved on this device only"}</p>
            <p className="mt-1 text-sm text-muted">Log in with Gmail to keep your work online, get reminders on every device and join a team.</p>
            <Link href="/login" className="btn-primary mt-3 w-full">Log in</Link>
            {!available && <p className="mt-2 text-[0.8125rem] text-muted">Online sign-in is not set up yet.</p>}
          </div>
        )}

        {spaces && (
          <section aria-label="Workspaces">
            <SectionTitle>Workspace</SectionTitle>
            <ul className="group-list">
              {spaces.spaces.map((w) => (
                <li key={w.id}>
                  <button type="button" aria-pressed={w.id === spaces.current.id} className="row w-full text-left" onClick={() => spaces.choose(w.id)}>
                    <span className="min-w-0 flex-1 truncate text-[0.9375rem] font-medium">{w.name}</span>
                    {w.id === spaces.current.id && <Icon name="check" className="size-4 text-accent" />}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-label="More">
          <SectionTitle>More</SectionTitle>
          <ul className="group-list">
            <li><Link href="/settings#notifications" className="row"><Icon name="bell" className="size-5 text-muted" /><span className="flex-1 text-[0.9375rem] font-medium">Notification settings</span><Icon name="forward" className="size-4 text-muted" /></Link></li>
            {LINKS.map(([href, label, icon]) => (
              <li key={href}><Link href={href} transitionTypes={["nav-forward"]} className="row"><Icon name={icon} className="size-5 text-muted" /><span className="flex-1 text-[0.9375rem] font-medium">{label}</span><Icon name="forward" className="size-4 text-muted" /></Link></li>
            ))}
          </ul>
        </section>

        {online && account && <button type="button" className="btn-quiet w-full" onClick={() => void signOut()}><Icon name="signOut" className="size-4" />Sign out</button>}
        <p className="text-center text-[0.8125rem] text-muted">{online ? data.workspace.name : "Cohivra"}</p>
      </div>
    </PageTransition>
  );
}
