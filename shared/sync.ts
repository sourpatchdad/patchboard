// When a Syncthing device counts as quiet. Shared so the alert and the Sync
// widget agree: Settings, Alerts sets one number of days for every device,
// and a list of exceptions for devices that sync on their own schedule.

import type { Limits, SyncDevice } from './types.ts';

const DAY = 86_400_000;

/**
 * "Laptop=7, Cold backup=30" as a map of lowercase name or device ID to days.
 * Entries that don't read as name=days are left out; the server checks them
 * before saving.
 */
export function parseDeviceDays(s: string | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const part of (s ?? '').split(',')) {
    const m = /^(.+?)\s*=\s*(\d+)$/.exec(part.trim());
    if (m) out[m[1].trim().toLowerCase()] = Number(m[2]);
  }
  return out;
}

/** Days a device may go without syncing before it warns. 0 means never. */
export function quietDays(d: Pick<SyncDevice, 'id' | 'name'>, limits?: Pick<Limits, 'syncQuietDays' | 'syncDeviceDays'>): number {
  const own = limits?.syncDeviceDays ?? {};
  // A device matches by its name, its full ID or the short ID Syncthing shows.
  const key = [d.name, d.id, d.id.slice(0, 7)].map((k) => k.toLowerCase()).find((k) => k in own);
  return key !== undefined ? own[key] : (limits?.syncQuietDays ?? 1);
}

/** Out of touch past its limit. Connected, paused and never-seen devices stay quiet. */
export function isQuiet(d: SyncDevice, now: number, limits?: Pick<Limits, 'syncQuietDays' | 'syncDeviceDays'>): boolean {
  if (d.connected || d.paused || d.lastSeen == null) return false;
  const days = quietDays(d, limits);
  return days > 0 && now - d.lastSeen >= days * DAY;
}
