# Cohivra

A personal project management tool for projects, tasks, tickets with screenshots, written documents, meetings,
recordings, minutes (MOM), files and references, on the web and on mobile.

| Folder | Contents |
| --- | --- |
| `apps/web` | Next.js web app |
| `apps/mobile` | React Native (Expo) app for Android and iOS |
| `packages/shared` | Design tokens, types, business rules, data stores |
| `packages/editor` | The Word-style editor, screenshot markup, import and download formats (used by both apps) |
| `supabase` | Database migrations and access-rule tests (optional online mode) |
| `docs` | Setup, deployment, design and feature status |

## Run it

```powershell
npm install
```

```powershell
npm run web
```

Open http://localhost:3000 in Chrome or Edge. For the phone app:

```powershell
npm run mobile
```

## Where your work is kept

There is no sign-in. The web app saves everything in the browser on your computer, and the phone app saves it on the
phone. Nothing syncs between them, and there are no count, length or word limits: only free storage space.

- **Backup:** Settings > Backup saves everything, recordings and files included, as one file. Restoring that file works
  on either app, which is also how to move work between computer and phone.
- **Sharing:** Settings > Share my work makes a view-only web page that anyone can open without an account.

An online mode with sign-in and sync still exists; see [docs/SETUP.md](docs/SETUP.md).

## Check it

```powershell
npm run check
```

See [docs/SETUP.md](docs/SETUP.md), [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), [docs/DESIGN.md](docs/DESIGN.md) and [docs/STATUS.md](docs/STATUS.md).
"# Project-Management-Tool" 
