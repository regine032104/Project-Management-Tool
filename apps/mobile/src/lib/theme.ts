import AsyncStorage from '@react-native-async-storage/async-storage';
import { ACCENTS, type AccentName, type ThemeMode } from '@cohivra/shared';
import { useSyncExternalStore } from 'react';
import { Appearance } from 'react-native';

export interface Theme { mode: ThemeMode; accent: AccentName }

const KEY = 'cohivra.theme';
let theme: Theme = { mode: 'system', accent: 'green' };
const listeners = new Set<() => void>();

function apply(next: Theme) {
  theme = next;
  // Forcing the scheme here also recolors the system bars, keyboards and menus.
  Appearance.setColorScheme(next.mode === 'system' ? 'auto' : next.mode);
  listeners.forEach((listener) => listener());
}

void AsyncStorage.getItem(KEY).then((saved) => {
  if (!saved) return;
  const { mode, accent } = JSON.parse(saved) as Partial<Theme>;
  apply({ mode: mode === 'light' || mode === 'dark' ? mode : 'system', accent: accent && accent in ACCENTS ? accent : 'green' });
}).catch(() => {});

export function setTheme(patch: Partial<Theme>) {
  apply({ ...theme, ...patch });
  void AsyncStorage.setItem(KEY, JSON.stringify(theme)).catch(() => {});
}

export const useTheme = () => useSyncExternalStore(
  (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  () => theme,
);
