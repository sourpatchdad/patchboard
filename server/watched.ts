// When nobody was looking. A container's history is only as good as the
// watching: while Patchboard was off, or couldn't reach Docker, nobody knows
// how anything ran, and a day like that isn't a healthy one (server/uptime.ts).

import type { DockerData } from '../shared/types.ts';
import { kvGet, kvSet } from './db.ts';
import type { Span } from './meant.ts';

/** kv: when each Docker host was last read, and the times it wasn't. An older version leaves it alone. */
const KEY = 'watched';
/** A look away this short is Patchboard restarting or updating itself. */
export const BLINK_MS = 3 * 60_000;
/** How stale the saved time may get. */
const SAVE_MS = 60_000;
const KEEP_MS = 40 * 24 * 60 * 60_000;

/** Patchboard's own Docker is ''. */
type Watched = Record<string, { at: number; gaps: Span[] }>;

const read = () => kvGet<Watched>(KEY) ?? {};

/** Docker answered: note which hosts were read, and any time before this when they weren't. */
export function noteWatched(docker: Pick<DockerData, 'hosts'>, now = Date.now()): void {
  const all = read();
  let changed = false;
  for (const host of ['', ...(docker.hosts ?? []).filter((h) => h.ok).map((h) => h.name)]) {
    const w = all[host];
    // A clock set back starts from here.
    if (w && now >= w.at && now - w.at < SAVE_MS) continue;
    const away = w && now - w.at >= BLINK_MS;
    all[host] = { at: now, gaps: [...(w?.gaps ?? []).filter(([, to]) => (to ?? now) > now - KEEP_MS), ...(away ? [[w.at, now] as Span] : [])] };
    changed = true;
  }
  if (changed) kvSet(KEY, all);
}

/** The times nobody watched this host's containers, the one going on included. */
export function unwatched(host = '', now = Date.now(), all = read()): Span[] {
  const w = all[host];
  if (!w) return [];
  return now - w.at >= BLINK_MS ? [...w.gaps, [w.at, now]] : w.gaps;
}
