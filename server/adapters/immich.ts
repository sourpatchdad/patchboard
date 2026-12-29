// Immich: how big the library is and what Immich is working on.
// Statistics and job queues need an admin's API key. Queues come from
// /api/jobs (Immich 1.x and 2.0); newer servers that only offer /api/queues
// work too. Without permission for queues the widget shows the library alone.
// https://immich.app/docs/api

import type { ImmichData, ImmichQueue } from '../../shared/types.ts';
import { config } from '../config.ts';
import { getJson, HttpError, request } from '../http.ts';
import { cleanPicture } from '../pictures.ts';
import { PICTURE_MAX } from '../../shared/pictures.ts';
import { type Adapter, MINUTE } from './adapter.ts';

interface Stats {
  photos: number;
  videos: number;
  usage: number;
}

type Counts = { active?: number; waiting?: number; delayed?: number; failed?: number; paused?: number };

/** /api/jobs: one entry per queue name. */
export type JobsMap = Record<string, { jobCounts?: Counts; queueStatus?: { isPaused?: boolean } }>;
/** /api/queues: a list. */
export type QueuesList = { name: string; isPaused?: boolean; statistics?: Counts }[];

export function toQueues(raw: JobsMap | QueuesList): ImmichQueue[] {
  const rows: [string, Counts, boolean][] = Array.isArray(raw)
    ? raw.map((q) => [q.name, q.statistics ?? {}, !!q.isPaused])
    : Object.entries(raw).map(([name, q]) => [name, q.jobCounts ?? {}, !!q.queueStatus?.isPaused]);
  return rows
    .map(([name, c, paused]) => ({ name, active: c.active ?? 0, waiting: (c.waiting ?? 0) + (c.delayed ?? 0), failed: c.failed ?? 0, paused }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function immichAdapter(): Adapter<ImmichData> {
  const { url, key } = config.immich!;
  const headers = { 'x-api-key': key, Accept: 'application/json' };
  return {
    id: 'immich',
    label: 'Immich',
    intervalMs: MINUTE,
    async fetch() {
      const [stats, version] = await Promise.all([
        getJson<Stats>(`${url}/api/server/statistics`, { headers }),
        getJson<{ major: number; minor: number; patch: number }>(`${url}/api/server/version`, { headers }).catch(() => null),
      ]);
      let queues: ImmichQueue[] = [];
      try {
        queues = toQueues(await getJson<JobsMap>(`${url}/api/jobs`, { headers }));
      } catch {
        queues = await getJson<QueuesList>(`${url}/api/queues`, { headers })
          .then(toQueues)
          .catch(() => []);
      }
      return {
        photos: stats.photos,
        videos: stats.videos,
        usage: stats.usage,
        version: version ? `${version.major}.${version.minor}.${version.patch}` : undefined,
        queues,
        webUrl: url,
      };
    },
  };
}

// Pictures for the Pictures widget. Lists come from /api/search/random and
// /api/memories, the pictures from Immich's own small copies.

/** What to show: starred ones, this day in other years, any at all, or one album. */
export interface ImmichAsk {
  from: 'favorites' | 'thisday' | 'library' | 'album';
  album?: string;
}
/** Which picture, and for this day in other years, which year. Nothing else Immich says about it goes on from here. */
export interface ImmichPicture {
  id: string;
  year?: number;
}

export const IMMICH_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIST_MAX = 60;

export interface ImmichAsset {
  id?: string;
  type?: string;
  isArchived?: boolean;
  isTrashed?: boolean;
  isOffline?: boolean;
  isFavorite?: boolean;
  visibility?: string;
  localDateTime?: string;
}

/** The ones to show. Asked for already, and looked at again: an older Immich ignores what it doesn't know. */
export function toPictures(assets: ImmichAsset[], ask: ImmichAsk): ImmichPicture[] {
  const seen = new Set<string>();
  return assets
    .filter((a) => a.type === 'IMAGE' && !a.isArchived && !a.isTrashed && !a.isOffline && (a.visibility ?? 'timeline') === 'timeline' && (ask.from !== 'favorites' || a.isFavorite) && IMMICH_ID.test(a.id ?? '') && !seen.has(a.id!) && seen.add(a.id!))
    .slice(0, LIST_MAX)
    .map((a) => {
      const year = ask.from === 'thisday' ? Number(/^\d{4}/.exec(a.localDateTime ?? '')?.[0]) : 0;
      return { id: a.id!.toLowerCase(), ...(year ? { year } : {}) };
    });
}

const immichHeaders = (): Record<string, string> => ({ 'x-api-key': config.immich!.key, Accept: 'application/json' });

/** A key from before this widget may count pictures and not show them. */
const mayNot = (err: unknown): never => {
  if (err instanceof HttpError && err.status === 403) throw new Error("Immich's key may not show pictures. Give it asset.read, asset.view, album.read and memory.read in Immich.");
  throw err;
};

/** `day` as YYYY-MM-DD. */
export async function immichPictures(ask: ImmichAsk, day: string): Promise<ImmichPicture[]> {
  const { url } = config.immich!;
  try {
    if (ask.from === 'thisday') {
      const memories = await getJson<{ assets?: ImmichAsset[] }[]>(`${url}/api/memories?for=${day}&type=on_this_day`, { headers: immichHeaders() });
      if (!Array.isArray(memories)) throw new Error("Immich didn't list its memories");
      return toPictures(memories.flatMap((m) => m.assets ?? []), ask);
    }
    if (ask.from === 'album' && !IMMICH_ID.test(ask.album ?? '')) throw new Error('Choose an album');
    const body = { size: LIST_MAX, type: 'IMAGE', visibility: 'timeline', withDeleted: false, ...(ask.from === 'favorites' ? { isFavorite: true } : {}), ...(ask.from === 'album' ? { albumIds: [ask.album] } : {}) };
    const assets = await getJson<ImmichAsset[]>(`${url}/api/search/random`, { method: 'POST', headers: { ...immichHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, 15_000);
    if (!Array.isArray(assets)) throw new Error("Immich didn't list its pictures");
    return toPictures(assets, ask);
  } catch (err) {
    return mayNot(err);
  }
}

export async function immichAlbums(): Promise<{ id: string; name: string; count: number }[]> {
  const { url } = config.immich!;
  const albums = await getJson<{ id?: string; albumName?: string; assetCount?: number }[]>(`${url}/api/albums`, { headers: immichHeaders() }).catch(mayNot);
  if (!Array.isArray(albums)) throw new Error("Immich didn't list its albums");
  return albums
    .filter((a) => IMMICH_ID.test(a.id ?? ''))
    .map((a) => ({ id: a.id!.toLowerCase(), name: a.albumName?.trim() || 'Untitled', count: a.assetCount ?? 0 }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Immich's small copy of one picture, read and put together again as the person's own are. */
export async function immichPicture(id: string): Promise<{ data: Buffer; type: string }> {
  if (!IMMICH_ID.test(id)) throw new Error('Bad image id');
  const { url } = config.immich!;
  const res = await request(`${url}/api/assets/${id}/thumbnail?size=preview`, { headers: { ...immichHeaders(), Accept: 'image/*' }, redirect: 'manual' }, 10_000);
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of res.body ?? []) {
    size += part.length;
    if (size > PICTURE_MAX) throw new Error('Too large');
    parts.push(part);
  }
  const p = cleanPicture(Buffer.concat(parts));
  if (!p) throw new Error('Not a picture');
  return { data: p.data, type: `image/${p.ext === 'jpg' ? 'jpeg' : p.ext}` };
}
