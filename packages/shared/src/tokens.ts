/** Cohivra design tokens: the single source of truth for web and mobile. */
export const palette = {
  light: {
    canvas: '#F3F5FA', surface: '#FFFFFF', sunken: '#E8EBF3', raised: '#FFFFFF', ink: '#14172A', muted: '#535870', line: '#D8DCE8',
    accent: '#14584A', accentInk: '#FFFFFF', accentSoft: '#DCEDE7', signal: '#834C06', signalSoft: '#FBEFD9',
    danger: '#B3261E', dangerSoft: '#FBE7E5',
  },
  dark: {
    canvas: '#10121F', surface: '#1B1E30', sunken: '#282C42', raised: '#4A5070', ink: '#EEF0FA', muted: '#AEB3CB', line: '#353A55',
    accent: '#6FCBB0', accentInk: '#06231B', accentSoft: '#173B3A', signal: '#EDB765', signalSoft: '#3C3020',
    danger: '#FF9C95', dangerSoft: '#45232C',
  },
} as const;

export type Scheme = keyof typeof palette;
export type ThemeMode = 'system' | Scheme;
interface Accent { accent: string; accentInk: string; accentSoft: string }
const accent = (label: string, light: [string, string], dark: [string, string, string]) =>
  ({ label, light: { accent: light[0], accentInk: '#FFFFFF', accentSoft: light[1] } as Accent, dark: { accent: dark[0], accentInk: dark[1], accentSoft: dark[2] } as Accent });
export const ACCENTS = {
  green: accent('Green', ['#14584A', '#DCEDE7'], ['#6FCBB0', '#06231B', '#173B3A']),
  blue: accent('Blue', ['#0757C2', '#DFEAFC'], ['#8AB8FF', '#06214A', '#1E3263']),
  purple: accent('Purple', ['#6334BE', '#ECE4FB'], ['#C3A8FF', '#23104D', '#362B66']),
  pink: accent('Pink', ['#A81C59', '#FBE1EC'], ['#FF9AC4', '#4A0824', '#4D2547']),
  orange: accent('Orange', ['#9A4500', '#FCE9D9'], ['#FFB576', '#3D1C00', '#483226']),
  graphite: accent('Graphite', ['#343A48', '#E1E4EC'], ['#CBD1E2', '#171B26', '#363C55']),
} as const;
export type AccentName = keyof typeof ACCENTS;
export const themeColors = (scheme: Scheme, name: AccentName): Colors => ({ ...palette[scheme], ...ACCENTS[name][scheme] });

/** Solid label colors for board cells. Each pair keeps text at 4.5:1 or better, in light and dark. */
export const statusColors = {
  backlog: { bg: '#676879', ink: '#FFFFFF' },
  todo: { bg: '#1565C0', ink: '#FFFFFF' },
  in_progress: { bg: '#FDAB3D', ink: '#2B1A00' },
  in_review: { bg: '#7E3FBF', ink: '#FFFFFF' },
  done: { bg: '#00C875', ink: '#032B1A' },
} as const;
export const priorityColors = {
  low: { bg: '#BBDDFF', ink: '#0B2E57' },
  medium: { bg: '#4A50C4', ink: '#FFFFFF' },
  high: { bg: '#401694', ink: '#FFFFFF' },
  urgent: { bg: '#B8263F', ink: '#FFFFFF' },
} as const;
export const momColors = { missing: statusColors.backlog, draft: statusColors.in_progress, done: statusColors.done } as const;
/** Group title and edge colors, readable as large bold text on either canvas. */
export const groupColors = { blue: '#1976D2', purple: '#8E4EC6', green: '#008F57', gray: '#7A7B8A' } as const;
export type GroupColor = keyof typeof groupColors;

export type ColorName = keyof typeof palette.light;
export type Colors = Record<ColorName, string>;
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 12, lg: 18, pill: 999 } as const;
export const type = { caption: 13, body: 15, lead: 17, title: 22, display: 34 } as const;

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * CSS custom properties for the web, generated so the two apps cannot drift. The page follows the device unless
 * `data-theme` forces light or dark; `data-accent` picks the color.
 */
export function cssVariables(): string {
  const block = (colors: object) => Object.entries(colors).map(([k, v]) => `--c-${kebab(k)}:${v}`).join(';');
  const rules = (root: string, scheme: Scheme) => [
    `${root}{${block(palette[scheme])}}`,
    ...Object.entries(ACCENTS).map(([name, a]) => `${root}[data-accent=${name}]{${block(a[scheme])}}`),
  ].join('');
  return [
    rules(':root', 'light'),
    `@media (prefers-color-scheme:dark){${rules(':root:not([data-theme=light])', 'dark')}}`,
    rules(':root[data-theme=dark]', 'dark'),
    ':root[data-theme=dark]{color-scheme:dark}:root[data-theme=light]{color-scheme:light}',
  ].join('');
}
