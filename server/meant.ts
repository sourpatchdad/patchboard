// When each container was stopped on purpose, so a day spent ignored or
// switched off isn't shown as an outage later (server/uptime.ts).

import { isMeant, type Purposes, standing } from '../shared/stopped.ts';
import type { Container } from '../shared/types.ts';
import { kvGet, kvSet } from './db.ts';

/** From when, and until when; no end while it lasts. */
export type Span = [from: number, to?: number];

const KEY = 'meant-spans';
/** The strips show 30 days. */
const KEEP_MS = 40 * 24 * 60 * 60_000;

export const meantSpans = (): Record<string, Span[]> => kvGet<Record<string, Span[]>>(KEY) ?? {};

/** The names ignored now, for good or until they run again. */
export const ignoredNow = (): string[] => [...new Set([...(kvGet<string[]>('ignored') ?? []), ...(kvGet<string[]>('ignored-always') ?? [])])];

/** Note which containers are stopped on purpose now. Writes only when that changed. */
export function noteMeant(containers: Container[], p: Purposes, now = Date.now()): void {
  const all = meantSpans();
  let changed = false;
  for (const c of containers) {
    const s = standing(c, p);
    const last = all[c.name]?.at(-1);
    const open = !!last && last[1] === undefined;
    // A scheduled job has no down days at all, so it needs no note.
    if ((isMeant(s) && s !== 'scheduled') === open) continue;
    changed = true;
    if (open) last[1] = now;
    else all[c.name] = [...(all[c.name] ?? []).filter(([, to]) => (to ?? now) > now - KEEP_MS), [now]];
  }
  if (changed) kvSet(KEY, all);
}
