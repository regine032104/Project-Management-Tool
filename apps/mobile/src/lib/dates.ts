import { localDate } from '@cohivra/shared';

/** Parses "YYYY-MM-DD" and "HH:MM" as local time, rejecting impossible dates. */
export function toDate(date: string, time = '00:00'): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  const t = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(time.trim());
  if (!d || !t) return null;
  const result = new Date(+d[1], +d[2] - 1, +d[3], +t[1], +t[2]);
  return localDate(result) === date.trim() ? result : null;
}
