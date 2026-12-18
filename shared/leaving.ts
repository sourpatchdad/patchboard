// The Leaving soon widget's list: what Maintainerr deletes next, soonest first,
// each linked to its collection in Maintainerr. The adapter already leaves out
// paused collections, ones that never delete, and items whose rules failed to
// check, because Maintainerr deletes none of those.

import { daysUntil, type LeavingItem, type MaintainerrData } from './types.ts';

export interface LeavingRow extends LeavingItem {
  /** Whole days until it goes. A day already past goes on Maintainerr's next run, so it counts as today. */
  days: number;
  /** Its collection in Maintainerr. */
  href: string;
}

/** The first `limit` items to go, and how many more Maintainerr has set to delete after them. */
export function leavingSoon(d: MaintainerrData, limit: number, now = Date.now()): { rows: LeavingRow[]; more: number } {
  const ids = new Map(d.collections.map((c) => [c.title, c.id]));
  const rows = [...d.leaving]
    .sort((a, b) => a.on.localeCompare(b.on))
    .slice(0, Math.max(0, limit))
    .map((x) => {
      const id = ids.get(x.collection);
      return { ...x, days: Math.max(0, daysUntil(x.on, now)), href: `${d.webUrl}/collections${id == null ? '' : `/${id}`}` };
    });
  const total = d.collections.reduce((n, c) => n + c.days.reduce((k, x) => k + x.n, 0), 0);
  return { rows, more: Math.max(0, total - rows.length) };
}
