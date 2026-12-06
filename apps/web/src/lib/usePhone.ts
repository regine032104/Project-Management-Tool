"use client";
import { useSyncExternalStore } from "react";

const QUERY = "(max-width: 767px)";

function subscribe(onChange: () => void) {
  const list = window.matchMedia(QUERY);
  list.addEventListener("change", onChange);
  return () => list.removeEventListener("change", onChange);
}

/** Whether the screen is phone-sized. The phone and the computer get different layouts of the same records. */
export const usePhone = () => useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false);
