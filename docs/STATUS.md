# Feature status

The original Cohivra master prompt was not available when this was built. The scope below comes from the setup
instructions and later requests. Compare it with the master prompt and add what is missing.

| Area | Web | Mobile |
| --- | --- | --- |
| Opens without sign-in, saves on the device | Yes (browser IndexedDB) | Yes (app folder) |
| Home dashboard | Yes | Yes |
| Projects and tasks (status, priority, due date, person, comments with @mention) | Table with inline editing, board with drag and drop | Grouped list |
| Tickets: one "Issue details and requested changes" document, screenshots, markup, priority, status, person, attachments | Tickets page | Projects tab > Tickets |
| Copy ticket for AI | Rich copy with pictures, or a zip | Copy as text, or send a zip with pictures |
| Word-style editor: formatting, lists, checklists, tables, links, pictures, page breaks, header, footer, page numbers, find and replace, zoom, word count | Yes | Same editor inside the app |
| Documents: templates, import, autosave, earlier versions, project folders, search | Yes | Yes |
| Draft recovery after the page closes unexpectedly | Yes | Saves as you type and when you leave |
| Download as DOCX, PDF, ODT, RTF, HTML, Markdown, text, JSON | Yes, plus Print | Yes, through the share sheet |
| Import DOCX, HTML, Markdown, text, JSON | Yes | Yes |
| Meetings: description, time zone, organizer, attendees, absent, topics, online/in person/hybrid, video link, reminder, attachments | Yes | Yes (times are entered in the phone's time zone) |
| Calendar file (.ics) and email invitation | Yes | Yes |
| Agenda, notes and minutes as full documents | Yes | Yes |
| Minutes: standard sections, approve and lock, rebuild, copy, download, share page | Yes | Yes |
| Action items to tasks or tickets without duplicates; CSV of action items and attendance | Yes | Yes |
| Audio recording, no time limit: consent tick, pause, resume, upload, play, save | Yes | Yes |
| Transcript (typed or pasted) and "Copy AI prompt" for drafting minutes | Yes | Yes |
| Files | Add, search, filter, download | Documents tab > Files |
| References | Search and filters, APA/IEEE, export; fill from link, DOI or file | Same, with fewer file types |
| Light, dark or match-device mode, six colors | Yes | Yes |
| View-only sharing as a web page | Yes | Yes |
| Backup and restore, documents and recordings included | Yes | Yes |
| Online mode: sign-in, workspaces, sync | Optional, off by default; needs the newest migration | Same |

## Needs an account or key from the owner

- **Google Drive:** needs a Google OAuth client ID. Until then, download or send a file and save it to Drive.
- **Automatic transcription and AI-written minutes:** needs a speech or AI service key. "Copy AI prompt" works with
  any AI chat tool, and the prompt forbids inventing decisions, people or deadlines.
- **Google Meet, Teams, Zoom or calendar connections:** only pasted links, calendar files and email drafts today.

## Needs online mode with sign-in

Sharing a document with named people, roles and permissions per person, notifications, an activity log and editing
the same document together. Personal mode has no accounts, so it shares view-only copies.

## Not built

Comments on documents (tasks and tickets have comments), spreadsheet (XLSX) downloads (CSV instead), reminders other
than through the calendar file, a live view-only link, sync between devices in personal mode, recording while the phone
app is closed, renaming or deleting projects, removing people, calendar view, PDF reading and annotation, and
end-to-end tests.

## Verified (2026-12-05)

- `npm run check`: type checks, web lint, 25 shared tests, 4 editor tests (every download format and a Word round
  trip), 10 database access checks on an in-process Postgres, and the web production build.
- Mobile: type check, lint, `expo-doctor` (20/20), Android and iOS export, and an Android bundle from the running
  server. Storage, long minutes, documents, versions, backup and restore were tested against an in-memory stand-in for
  the phone's file system.
- The phone's built editor and file maker, tried in a browser with a stand-in for the phone bridge: opening, typing,
  adding a picture, Word and PDF export, and Word import.
- Web in a browser: creating a ticket, pasting a screenshot, adding an arrow and a numbered note, copying it for AI,
  producing every download format, importing a Word file, meeting topics, minutes, tasks from action items, approval,
  uploading and downloading audio, and phone-width layouts.

Not verified: anything on a real phone or emulator, a real microphone and pause (the test browser blocks it), printing,
the system share sheet, how PDF, ODT and RTF files look in other programs, and online mode with documents.
