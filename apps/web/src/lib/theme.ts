"use client";
import { useMemo, useSyncExternalStore } from "react";
import { ACCENTS, type AccentName, type ThemeMode } from "@cohivra/shared";

export interface Theme { mode: ThemeMode; accent: AccentName }
const KEY = "cohivra.theme";
const EVENT = "cohivra-theme";

function parse(raw: string): Theme {
  try {
    const saved = JSON.parse(raw || "{}") as Partial<Theme>;
    return { mode: saved.mode === "light" || saved.mode === "dark" ? saved.mode : "system", accent: saved.accent && saved.accent in ACCENTS ? saved.accent : "green" };
  } catch {
    return { mode: "system", accent: "green" };
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => { window.removeEventListener(EVENT, onChange); window.removeEventListener("storage", onChange); };
}

function apply({ mode, accent }: Theme) {
  const root = document.documentElement;
  if (mode === "system") delete root.dataset.theme;
  else root.dataset.theme = mode;
  root.dataset.accent = accent;
}

export function useTheme(): [Theme, (next: Partial<Theme>) => void] {
  const raw = useSyncExternalStore(subscribe, () => window.localStorage.getItem(KEY) ?? "", () => "");
  const theme = useMemo(() => parse(raw), [raw]);
  return [theme, (next) => {
    const value = { ...theme, ...next };
    window.localStorage.setItem(KEY, JSON.stringify(value));
    apply(value);
    window.dispatchEvent(new Event(EVENT));
  }];
}
