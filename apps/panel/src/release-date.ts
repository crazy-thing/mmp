import { compareReleaseNamesDesc } from '@mmp/schema';

/** Reads the date typed for a version: "September 28th, 2026", "December 13, 2025", "2026-09-28". */
export function parseReleaseDate(text: string): number | null {
  // Without a year the browser would guess one.
  if (!/\b\d{4}\b/.test(text)) return null;
  const time = Date.parse(text.replace(/(\d)(?:st|nd|rd|th)\b/gi, '$1'));
  return Number.isNaN(time) ? null : new Date(time).setHours(0, 0, 0, 0);
}

/**
 * Newest release date first, and the higher version first when two share a day. A version whose date is
 * empty or can't be read goes by the day it was added.
 */
export function sortByDateDesc<T extends { name: string; displayDate: string; createdAt: string }>(releases: readonly T[]): T[] {
  const day = new Map(releases.map((r) => [r, parseReleaseDate(r.displayDate) ?? new Date(r.createdAt).setHours(0, 0, 0, 0)]));
  return [...releases].sort(
    (a, b) => day.get(b)! - day.get(a)! || compareReleaseNamesDesc(a.name, b.name) || b.createdAt.localeCompare(a.createdAt),
  );
}
