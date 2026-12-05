# Design system

Source of truth for color, spacing, radius and type size: `packages/shared/src/tokens.ts`. The web turns it into CSS
variables; mobile reads it directly. Web motion timings live in `apps/web/src/app/globals.css`, mobile motion in
`apps/mobile/src/components/ui.tsx`.

## Look

monday.com-style work lists inside an iOS-style shell. Amber marks attention, red marks overdue or destructive.

- **Type:** San Francisco on Apple devices. Elsewhere the web uses Instrument Sans and mobile uses the system font.
- **Surfaces:** inset rounded lists and cards on a cool white canvas (light) or a deep navy canvas (dark).
- **Themes:** match the device, light or dark, plus an accent color: green (default), blue, purple, pink, orange or
  graphite. The choice is kept on the device.
- **Navigation:** each destination appears once. Web has Home, Projects, Tickets, Meetings, Documents, References and
  Settings in a side rail (bottom bar on phones, with Settings on Home). Mobile has native tabs for Home, Projects,
  Meetings, Documents and References; Tickets sit beside Tasks inside Projects, and Documents switches between Written
  and Files.
- **Icons:** one per destination, matching what it holds: house, board or folder, ticket, calendar, document, book,
  sliders or gear.
- **Writing:** one editor everywhere (`packages/editor`). Documents are white pages on the app canvas; saving is
  automatic and earlier versions are kept.
- **Controls:** segmented controls for a few exclusive choices, filter pills or dropdowns for longer lists, sheets for
  focused tasks.
- **Words:** plain ones. Projects hold tasks. Waiting work is "Later". Meetings are Planned, Done or Cancelled.

## Projects and filters

- **Groups:** tasks are listed in collapsible, color-edged groups: Active, Later and Done. Meetings group as Upcoming,
  Past and Cancelled.
- **Cells:** status, priority and minutes state are solid colored blocks that always carry a text label. Where a value
  can change, the block is the control. Colors live in `statusColors`, `priorityColors`, `momColors` and
  `groupColors` in the shared tokens.
- **Filters:** every list can be searched and narrowed, with one control to clear all filters. Home's counts open
  Projects already filtered.

## Meetings and minutes

Each meeting has Details, Agenda, Notes, Recordings and MOM (minutes of meeting). Agenda, notes and minutes are full
documents. Minutes start with standard sections filled only from what was recorded; every section can be edited, moved
or removed. Their state is Not written, Draft or Done (approved, or the meeting marked as done). Approving locks them.
"I attended" lists past meetings that name you. Recordings are not transcribed by the app, and recording asks for a
consent tick first.

## Motion

Motion shows what changed and where you went. It does not decorate.

| Moment | Web | Mobile |
| --- | --- | --- |
| Work moves (including a teammate's change) | Cards and rows glide to their new place | List rows slide and fade |
| Changing tabs | Short crossfade with a slight lift | Native |
| Opening a meeting | Push and pop; the title travels from list to page | Native push and pop |
| Sheets | Rise and dismiss; drag the header down on phones | Native modal |
| Selection | The highlight slides between choices | Native segmented control and tabs |
| Press | Slight scale down | Spring scale on buttons, with haptics |
| Recording | Pulsing indicator | The record disc folds into a stop square and breathes |

Web movement uses a decelerating curve. A slight overshoot is reserved for small moving parts such as the selection
highlight and switch thumbs. With Reduce Motion on, the web drops the movement; mobile relies on the system setting,
which native transitions and Reanimated follow.

## Accessibility

Visible focus rings, labelled controls, 44 pt primary touch targets, a keyboard alternative to drag and drop, and
solid bars when the device asks for reduced transparency on the web.

The running apps are the interactive prototype. No Penpot or Figma file has been created.
