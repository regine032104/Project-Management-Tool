# Setup

## Personal mode (default)

No accounts or keys are needed. `npm install`, then `npm run web` or `npm run mobile`.

- Record on the web in Chrome or Edge at `http://localhost:3000`. Browsers allow the microphone only on `localhost` or
  `https`, and the preview browser inside coding tools may block it.
- Web data belongs to one browser at one address. `localhost:3000` and `localhost:3001` keep separate data, and clearing
  browser data deletes it. Use Settings > Backup.
- Keep the phone app open on the meeting screen while recording.

## Online mode (optional)

Sign-in and sync through Supabase. Every file in `supabase/migrations` has been applied to the live project (checked 2026-12-06). For a new project, apply them in order. Then set the flag
and the keys, and restart:

| App | File | Variables |
| --- | --- | --- |
| Web | `apps/web/.env.local` | `NEXT_PUBLIC_COHIVRA_CLOUD=1`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` |
| Mobile | `apps/mobile/.env.local` | `EXPO_PUBLIC_COHIVRA_CLOUD=1`, `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` |

To try online mode on this computer without touching the flag, run `npm run web:online` (port 3000). `npm run web` stays in personal mode.

Git ignores `.env.local`. Only the **publishable** key belongs in an app. Online mode shows the data in Supabase, not
the data saved on the device, and nothing is moved between them. Online files are limited to 50 MB.

## Document downloads

| Format | What to expect |
| --- | --- |
| Word (.docx) | Keeps text, tables, pictures and most formatting. |
| PDF | One font. Some symbols and non-Latin alphabets may be missing; use Print for those. |
| OpenDocument (.odt) | Keeps text, tables and pictures; some spacing is simplified. |
| Rich Text (.rtf) | Keeps text, tables and pictures; fonts and colors are simplified. |
| Web page (.html) | Keeps almost everything in one file. |
| Markdown (.md) | Text structure only. Not every reader shows the embedded pictures. |
| Text (.txt) | Words only. |
| Data (.json) | The exact document structure, for software. |

Import reads .docx, .html, .md, .txt and .json. Complex Word layouts are simplified.

## Accounts (checked 2026-12-05)

| Service | State |
| --- | --- |
| GitHub | CLI signed in as `regine032104` (active). Nothing pushed. |
| Supabase | Project `cohivra` (ref `fphmricxkydhlxntrimk`, Singapore, free) in "regineregine's Org". Holds the data entered before personal mode. |
| Figma | Connector signed in as `reana`; seats are "View" on Starter plans. |
| Penpot | Connector present, but no Penpot file was connected through its MCP plugin. |
| Vercel | No connector or CLI available. |
| Expo / EAS | No connector or CLI sign-in available. |

Re-check the signed-in identity before creating or deploying anything.

### Inviting people

Settings > People > Invite by email. If the person already has an account they are added at once; if not, the invitation waits
and they join automatically when they sign up (or continue with a social account) using **that same email address**, once
the address is confirmed. "Email them" opens your own email program with a ready message. The link in it is the address the
app runs at, so it only works for others once Cohivra is on the internet.

### Social sign-in (Google, GitHub and others)

A button appears only for providers listed in `NEXT_PUBLIC_SOCIAL_LOGINS` (for example `google,github`). For each one:

1. Create the sign-in keys with the provider, in your own account (Google: Cloud console > APIs & Services > Credentials > OAuth client, type Web).
2. In Supabase: Authentication > Providers, switch the provider on and paste its client ID and secret. Copy the callback URL shown there into the provider.
3. In Supabase: Authentication > URL Configuration, set the Site URL and add the address the app runs at to the redirect list.
4. Add the provider name to `NEXT_PUBLIC_SOCIAL_LOGINS` and restart.

The phone app does not have social sign-in yet.

### First online sign-in

Email confirmation is on. Supabase's built-in email sender only delivers to members of the Supabase organization,
and only a few messages per hour. Either sign up with your organization email, or add users in the dashboard under
Authentication, Users, with auto-confirm. Set up custom SMTP before inviting other people.

Confirmation links return to the project's Site URL (`http://localhost:3000` by default). Change it in
Authentication, URL Configuration, after the web app is deployed.

## Sync checklist (online mode, needs two signed-in accounts)

- Sign up, confirm, create a workspace.
- Add the second account as member, then as viewer in another workspace.
- Change a task on the web and watch it update on a phone, then the reverse.
- Upload a file on each platform and open it on the other.
- Record on each platform and play it on the other. Browsers record WebM or MP4 depending on the browser, and iOS cannot play every WebM file.
- Delete an item and confirm it disappears on the other device (check Realtime delete events).
