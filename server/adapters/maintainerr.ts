// Maintainerr: deletes media from Plex, Jellyfin or Emby on rules, a set number
// of days after an item joins a collection. Patchboard shows what goes next, so
// someone can save it in time. Read-only: GET requests only, and none of the
// GETs that change something (activate, deactivate).
// https://github.com/Maintainerr/Maintainerr

import type { LeavingItem, MaintainerrCollection, MaintainerrData } from '../../shared/types.ts';
import { config } from '../config.ts';
import { getJson } from '../http.ts';
import { type Adapter, MINUTE } from './adapter.ts';

/** A collection, as GET /api/collections lists it. */
export interface MtCollection {
  id: number;
  title: string;
  isActive: boolean;
  /** Maintainerr's ServarrAction: 0 delete, 1 unmonitor and delete all, 2 unmonitor and delete existing, 3 unmonitor, 4 do nothing, 5 delete the show if empty, 6 unmonitor the show if empty, 7 change quality profile. */
  arrAction: number;
  /** Days an item stays before the action; null means never. */
  deleteAfterDays: number | null;
  type?: string;
  mediaCount?: number;
}

/** A collection's member, as GET /api/collections/media?collectionId= lists it. */
export interface MtMedia {
  id: number;
  collectionId: number;
  mediaServerId: string;
  addDate: string;
  isManual?: boolean | null;
  manualMembershipSource?: string | null;
  ruleEvaluationFailed?: boolean;
}

/** The media server's side of an item. */
export interface MtMediaItem {
  title?: string;
  type?: string;
  year?: number;
  parentTitle?: string;
  grandparentTitle?: string;
  index?: number;
  parentIndex?: number;
  parentItem?: { title?: string };
}

/** A page of a collection's members with the media server's data, soonest first. */
export interface MtPage {
  totalSize?: number;
  items?: (MtMedia & { mediaData?: MtMediaItem })[];
}

/** The actions that delete files. Unmonitor, do nothing and a quality change leave them. */
const DELETES = new Set([0, 1, 2, 5]);
const DAY = 86_400_000;

/** Whether Maintainerr will delete what this collection holds. */
export const deletes = (c: MtCollection): boolean => c.isActive && c.deleteAfterDays != null && DELETES.has(c.arrAction);

/**
 * The calendar day an item joined, YYYY-MM-DD. Maintainerr stores a date with
 * no time, which comes back as midnight in its own time zone; the nearest UTC
 * midnight is that same day for any zone within 12 hours.
 */
export function dayOf(addDate: string): string | undefined {
  if (/^\d{4}-\d{2}-\d{2}( |$)/.test(addDate)) return addDate.slice(0, 10);
  const t = Date.parse(addDate);
  return Number.isNaN(t) ? undefined : new Date(Math.round(t / DAY) * DAY).toISOString().slice(0, 10);
}

const plusDays = (on: string, n: number): string => {
  const [y, m, d] = on.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** The day Maintainerr acts on an item: the day it joined plus the collection's days. */
const goesOn = (m: MtMedia, days: number): string | undefined => {
  const joined = dayOf(m.addDate);
  return joined ? plusDays(joined, days) : undefined;
};

/** Maintainerr skips a rule-added item whose rules failed to check, so it isn't leaving yet. */
const due = (m: MtMedia): boolean => !m.ruleEvaluationFailed || !!m.isManual || m.manualMembershipSource != null;

/** A title as people say it: the film or show, or the show with its season and episode. */
export function titleOf(m: MtMediaItem): string {
  const show = m.grandparentTitle || m.parentTitle || m.parentItem?.title;
  if (m.type === 'episode' && show) return `${show} S${m.parentIndex ?? '?'}E${m.index ?? '?'}`;
  if (m.type === 'season' && show) return `${show} S${m.index ?? '?'}`;
  return m.title || 'An item';
}

const byDay = (a: { on: string }, b: { on: string }) => a.on.localeCompare(b.on);

export function toMaintainerr(webUrl: string, collections: MtCollection[], media: Map<number, MtMedia[]>, pages: Map<number, MtPage | null>): MaintainerrData {
  const out: MaintainerrCollection[] = collections.filter(deletes).map((c) => {
    const days = new Map<string, number>();
    for (const m of (media.get(c.id) ?? []).filter(due)) {
      const on = goesOn(m, c.deleteAfterDays!);
      if (on) days.set(on, (days.get(on) ?? 0) + 1);
    }
    const next: LeavingItem[] = [];
    for (const m of pages.get(c.id)?.items ?? []) {
      const on = goesOn(m, c.deleteAfterDays!);
      if (!on || !m.mediaData || !due(m)) continue;
      // A film's year tells a remake from the original; a show's season says enough.
      const year = m.mediaData.type === 'movie' && Number.isInteger(m.mediaData.year) ? m.mediaData.year : undefined;
      next.push({ title: titleOf(m.mediaData), collection: c.title, on, ...(year ? { year } : {}) });
    }
    return {
      id: c.id,
      title: c.title,
      items: c.mediaCount ?? media.get(c.id)?.length ?? 0,
      days: [...days].map(([on, n]) => ({ on, n })).sort(byDay),
      next: next.sort(byDay).slice(0, 5),
    };
  });
  // Soonest first; an empty collection after the rest.
  out.sort((a, b) => (a.days[0]?.on ?? '9999').localeCompare(b.days[0]?.on ?? '9999') || a.title.localeCompare(b.title));
  return { webUrl, collections: out, leaving: out.flatMap((c) => c.next).sort(byDay).slice(0, 5) };
}

/** GET as JSON. Maintainerr answers an empty page, not an error, when it can't read its own database: that reads as null. */
async function read<T>(url: string, headers: Record<string, string>): Promise<T | null> {
  return getJson<T>(url, { headers }).catch((err: Error) => {
    if (err instanceof SyntaxError) return null;
    throw err;
  });
}

export function maintainerrAdapter(): Adapter<MaintainerrData> {
  const { url, key } = config.maintainerr!;
  const headers: Record<string, string> = key ? { 'X-Api-Key': key } : {};
  return {
    id: 'maintainerr',
    label: 'Maintainerr',
    intervalMs: 5 * MINUTE,
    async fetch() {
      const all = await read<MtCollection[]>(`${url}/api/collections`, headers);
      if (!Array.isArray(all)) throw new Error("Maintainerr didn't list its collections");
      const watched = all.filter((c) => deletes(c) && (c.mediaCount ?? 1) > 0);
      const [media, pages] = await Promise.all([
        Promise.all(watched.map((c) => read<MtMedia[]>(`${url}/api/collections/media?collectionId=${c.id}`, headers))),
        // Titles come from the media server through Maintainerr; while that is
        // down the counts and days still show, just without names.
        Promise.all(watched.map((c) => read<MtPage>(`${url}/api/collections/media/${c.id}/content/1?size=5&sort=deleteSoonest&sortOrder=asc`, headers).catch(() => null))),
      ]);
      return toMaintainerr(
        url,
        all,
        new Map(watched.map((c, i) => [c.id, media[i] ?? []])),
        new Map(watched.map((c, i) => [c.id, pages[i]])),
      );
    },
  };
}
