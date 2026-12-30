// When Patchboard first noticed each alert. An app says since when it has been
// wrong, or says nothing at all: a full disk, a hot drive, a camera with no
// picture. This is the time every alert has. It is kept over a restart, and
// over a source that can't be reached, and it starts again only once the alert
// has been gone for a while: trouble that comes and goes is one trouble.

import type { Alert } from '../shared/types.ts';

/** When it was first noticed, and since when it isn't listed any more. */
export interface Notice {
  at: number;
  gone?: number;
}

/** How long an alert stays gone before the next one with its id is a new one. */
export const CLEARED_MS = 5 * 60_000;

/**
 * What an alert's time is kept under. Its id, except where the id holds a
 * sentence that changes while the trouble stays: Sonarr, Radarr, Lidarr,
 * Readarr, Prowlarr and Bazarr name their health warnings by their words
 * ("Indexers unavailable due to failures: a, b"), and the list after the colon
 * and the counts in it grow and shrink. The other ids that hold text hold a
 * name (a drive, a monitor, a release), which stays.
 */
export function noticeKey(a: Pick<Alert, 'id' | 'source'>): string {
  const health = `${a.source}-h-`;
  if (!a.id.startsWith(health)) return a.id;
  return health + a.id.slice(health.length).split(': ')[0].replace(/\d+/g, '#');
}

/**
 * The alerts, each with when it was first noticed, and the times to keep.
 * `known`: the ids that were up before times were kept. Those take the time
 * their app gives, since nobody can say when they were first seen.
 */
export function notice(alerts: Alert[], was: Record<string, Notice>, now: number, known?: ReadonlySet<string>): { alerts: Alert[]; notices: Record<string, Notice>; changed: boolean } {
  const notices: Record<string, Notice> = {};
  let changed = false;
  const out = alerts.map((a) => {
    const key = noticeKey(a);
    const had = was[key];
    const old = notices[key] ?? (had && (had.gone === undefined || now - had.gone < CLEARED_MS) ? had : undefined);
    // Never later than now: a clock set back would call old trouble brand new for as long as it took to catch up.
    const at = Math.min(old?.at ?? (known?.has(a.id) ? (a.since ?? now) : now), now);
    if (!had || had.at !== at || had.gone !== undefined) changed = true;
    notices[key] = { at };
    return { ...a, seen: at };
  });
  for (const [key, n] of Object.entries(was)) {
    if (notices[key]) continue;
    const gone = Math.min(n.gone ?? now, now);
    if (now - gone >= CLEARED_MS) changed = true;
    else {
      if (gone !== n.gone) changed = true;
      notices[key] = { at: n.at, gone };
    }
  }
  return { alerts: out, notices, changed };
}
