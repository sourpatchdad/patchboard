// Autobrr's grabs as rows for Changes on Home, which lists the last 48 hours.

import type { AutobrrData, AutobrrPush } from '../../shared/types.ts';

const CHANGE_WINDOW = 48 * 3_600_000;
/** Autobrr's rows in Changes at most, the line that counts the rest included: a busy night never floods the list. */
export const GRAB_ROWS = 3;

export type GrabRow = { kind: 'grab'; at: number; push: AutobrrPush } | { kind: 'more'; at: number; n: number; plus: boolean; all: boolean };

/**
 * What Autobrr sent to a download client in the last 48 hours, in at most
 * `room` rows: every grab when they fit, or else the newest and one line
 * that counts the rest. Only a push a client took is a grab: Autobrr's
 * rejected and failed pushes never reach `recent`.
 */
export function grabRows(ab: AutobrrData | null, now: number, room: number): GrabRow[] {
  if (!ab || room < 1) return [];
  const seen = ab.recent.filter((p) => p.at > 0 && now - p.at < CHANGE_WINDOW);
  // recent holds only the latest few; the count covers the whole 48 hours.
  const total = Math.max(seen.length, ab.grabbedTwoDays ?? ab.grabbedToday);
  if (!total || !seen.length) return [];
  const plus = !!(ab.grabbedTwoDaysMore ?? ab.grabbedMore);
  if (total <= room && seen.length >= total && !plus) return seen.map((push) => ({ kind: 'grab', at: push.at, push }));
  const shown = seen.slice(0, room - 1);
  // The count sits right under the last grab shown, or in the newest's place when there's room for only one line.
  const last = shown.at(-1) ?? seen[0];
  return [...shown.map((push): GrabRow => ({ kind: 'grab', at: push.at, push })), { kind: 'more', at: last.at, n: total - shown.length, plus, all: !shown.length }];
}
