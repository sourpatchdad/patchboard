// Who is listening right now: Audiobookshelf's open sessions and Navidrome's
// now-playing list (the Subsonic API, so other Subsonic servers work too).

import { createHash, randomBytes } from 'node:crypto';
import type { AlbumPlay, BookProgress, ListeningData, Stream } from '../../shared/types.ts';
import { every } from './every.ts';
import { config } from '../config.ts';
import { getJson, request } from '../http.ts';
import { type Adapter, SECOND } from './adapter.ts';
import { keepSocket, wsUrl } from './live.ts';

type AbsSession = { id?: string; userId?: string; libraryItemId?: string; displayTitle?: string; displayAuthor?: string; currentTime?: number; duration?: number; updatedAt?: number; user?: { username?: string } };

/** Sessions touched in the last ten minutes count as listening. */
export function fromAudiobookshelf(r: { usersOnline?: { id?: string; username?: string }[]; openSessions?: AbsSession[] }, now = Date.now(), known: ReadonlyMap<string | undefined, string | undefined> = new Map()): Stream[] {
  const names = new Map([...known, ...(r.usersOnline ?? []).map((u) => [u.id, u.username] as const)]);
  return (r.openSessions ?? [])
    .filter((s) => !s.updatedAt || now - s.updatedAt < 10 * 60_000)
    .map((s) => ({
      user: s.user?.username ?? names.get(s.userId) ?? 'Someone',
      title: s.displayTitle ?? 'Something',
      subtitle: s.displayAuthor,
      progress: Number.isFinite(s.currentTime) && s.currentTime! >= 0 && Number.isFinite(s.duration) && s.duration! > 0
        ? Math.min(100, (s.currentTime! / s.duration!) * 100) : -1,
      ...(Number.isFinite(s.currentTime) && s.currentTime! >= 0 ? { positionSec: s.currentTime! } : {}),
      ...(Number.isFinite(s.duration) && s.duration! > 0 ? { durationSec: s.duration! } : {}),
      ...(s.libraryItemId && ABS_ID.test(s.libraryItemId) ? { thumb: `/api/img/audiobookshelf?id=${encodeURIComponent(s.libraryItemId)}` } : {}),
      state: 'playing' as const,
      transcode: false,
    }));
}

type AbsOnline = Parameters<typeof fromAudiobookshelf>[0];

/**
 * The names behind listeners Audiobookshelf gives only an id for: someone on
 * an app that keeps no line open to it isn't in its list of who is online.
 * The full list is asked for only when such an id turns up, and again after
 * an hour, or after ten minutes for an id it didn't have. It carries each
 * person's token and settings: the id and the name are all that's kept.
 */
export function absNames(ask: () => Promise<{ users?: { id?: unknown; username?: unknown }[] }>, clock: () => number = Date.now) {
  let names = new Map<string | undefined, string | undefined>();
  let good = -Infinity;
  let asked = -Infinity;
  return async (r: AbsOnline): Promise<ReadonlyMap<string | undefined, string | undefined>> => {
    const online = new Set((r.usersOnline ?? []).map((u) => u.id));
    const nameless = (r.openSessions ?? []).filter((s) => s.userId && !s.user?.username && !online.has(s.userId));
    const now = clock();
    if (nameless.length && now - asked >= 10 * 60_000 && (now - good >= 60 * 60_000 || nameless.some((s) => !names.has(s.userId)))) {
      asked = now;
      try {
        const { users } = await ask();
        names = new Map((users ?? []).flatMap((u) => (typeof u.id === 'string' && typeof u.username === 'string' ? [[u.id, u.username] as const] : [])));
        good = now;
      } catch {
        // A key that may not read the list: "Someone" stays.
      }
    }
    return names;
  };
}

/** Library item ids: UUIDs now, li_… in older libraries. */
const ABS_ID = /^[\w-]{1,64}$/;

/** A book's cover, fetched with the API key so the browser never holds it. */
export async function audiobookshelfCover(id: string): Promise<Response> {
  if (!ABS_ID.test(id)) throw new Error('Bad item id');
  const { url, key } = config.audiobookshelf!;
  return request(`${url}/api/items/${id}/cover?width=400&format=jpeg`, { headers: { Authorization: `Bearer ${key}` } });
}

type SubEntry = { username?: string; title?: string; artist?: string; album?: string; minutesAgo?: number; duration?: number };

/** Played within the last ten minutes counts. Subsonic gives no position, so no progress bar. */
export function fromSubsonic(r: { 'subsonic-response'?: { status?: string; error?: { message?: string }; nowPlaying?: { entry?: SubEntry[] } } }): Stream[] {
  const s = r['subsonic-response'];
  if (s?.status === 'failed') throw new Error(s.error?.message ?? 'Navidrome refused the request');
  return (s?.nowPlaying?.entry ?? [])
    .filter((e) => (e.minutesAgo ?? 0) < 10)
    .map((e) => ({ user: e.username ?? 'Someone', title: e.title ?? 'A track', subtitle: [e.artist, e.album].filter(Boolean).join(', ') || undefined, progress: -1, ...(Number.isFinite(e.duration) && e.duration! > 0 ? { durationSec: e.duration! } : {}), state: 'playing' as const, transcode: false }));
}

type AbsProgress = { libraryItemId?: string; progress?: number; isFinished?: boolean; lastUpdate?: number; mediaItemType?: string; episodeId?: string | null };
type AbsItem = { id?: string; media?: { metadata?: { title?: string; authorName?: string } } };

/** Books started and not finished, most recent first, with titles from the in-progress list. */
export function absInProgress(me: { mediaProgress?: AbsProgress[] }, items: { libraryItems?: AbsItem[] }): BookProgress[] {
  const meta = new Map((items.libraryItems ?? []).map((i) => [i.id, i.media?.metadata]));
  return (me.mediaProgress ?? [])
    .filter((p) => !p.isFinished && (p.progress ?? 0) > 0 && !p.episodeId && p.libraryItemId && meta.has(p.libraryItemId))
    .sort((a, b) => (b.lastUpdate ?? 0) - (a.lastUpdate ?? 0))
    .slice(0, 8)
    .map((p) => {
      const m = meta.get(p.libraryItemId)!;
      return { id: p.libraryItemId!, title: m?.title ?? 'A book', ...(m?.authorName ? { author: m.authorName } : {}), progress: Math.min(1, p.progress ?? 0), at: p.lastUpdate ?? 0 };
    });
}

export function audiobookshelfAdapter(): Adapter<ListeningData> {
  const { url, key } = config.audiobookshelf!;
  const headers = { Authorization: `Bearer ${key}` };
  const progress = every(2 * 60_000, async () => {
    const [me, items] = await Promise.all([getJson<{ mediaProgress?: AbsProgress[] }>(`${url}/api/me`, { headers }), getJson<{ libraryItems?: AbsItem[] }>(`${url}/api/me/items-in-progress`, { headers })]);
    return absInProgress(me, items);
  });
  const names = absNames(() => getJson(`${url}/api/users`, { headers }));
  let listening = false;
  /** When the line last spoke (signed in, a ping, news). Polling slows only while it does. */
  let heard = 0;
  const pushing = () => Date.now() - heard < 60 * SECOND;
  return {
    id: 'audiobookshelf',
    label: 'Audiobookshelf',
    // Pushed: once a minute, as a check. Polled: every 5 seconds while someone listens, otherwise 20.
    get intervalMs() {
      return pushing() ? 60 * SECOND : listening ? 5 * SECOND : 20 * SECOND;
    },
    // Audiobookshelf speaks Socket.IO; its few frames are handled here
    // instead of pulling in the client library. Any listening news asks for
    // one poll (the hub runs at most one every 3 seconds).
    live(on) {
      return keepSocket(`${wsUrl(url)}/socket.io/?EIO=4&transport=websocket`, {
        message(text, send) {
          if (text.startsWith('0')) send('40'); // handshake: join the default namespace
          else if (text === '2') {
            send('3'); // ping, pong
            if (heard) heard = Date.now();
          } else if (text.startsWith('40')) send(`42${JSON.stringify(['auth', key])}`);
          else if (text.startsWith('42')) {
            const [event] = JSON.parse(text.slice(2)) as [string];
            // "init" answers a good sign-in: from here the line counts.
            if (event === 'init' || heard) heard = Date.now();
            if (heard && /^(user_online|user_offline|user_stream_update|user_item_progress_updated|stream_open|stream_closed)$/.test(event)) on.refresh();
          }
        },
        close() {
          heard = 0;
        },
      });
    },
    async fetch() {
      const [online, inProgress] = await Promise.all([getJson<Parameters<typeof fromAudiobookshelf>[0]>(`${url}/api/users/online`, { headers }), progress()]);
      const streams = fromAudiobookshelf(online, Date.now(), await names(online));
      listening = streams.length > 0;
      return { streams, ...(inProgress ? { inProgress } : {}) };
    },
  };
}

/** Subsonic's recent album list. OpenSubsonic servers such as Navidrome say when each was played. */
export function fromAlbumList(r: { 'subsonic-response'?: { albumList2?: { album?: { name?: string; artist?: string; played?: string }[] } } }): AlbumPlay[] {
  return (r['subsonic-response']?.albumList2?.album ?? []).map((a) => ({ title: a.name ?? 'An album', ...(a.artist ? { artist: a.artist } : {}), ...(a.played ? { at: Date.parse(a.played) } : {}) }));
}

export function navidromeAdapter(): Adapter<ListeningData> {
  const { url, username, password } = config.navidrome!;
  /** Subsonic token auth: md5(password + salt), with a fresh salt each time. */
  const auth = () => {
    const s = randomBytes(6).toString('hex');
    const t = createHash('md5').update(password + s).digest('hex');
    return new URLSearchParams({ u: username, t, s, v: '1.16.1', c: 'patchboard', f: 'json' });
  };
  const recent = every(2 * 60_000, async () => fromAlbumList(await getJson(`${url}/rest/getAlbumList2.view?${auth()}&type=recent&size=8`)));
  let listening = false;
  return {
    id: 'navidrome',
    label: 'Navidrome',
    // While someone listens, every 5 seconds; otherwise 20.
    get intervalMs() {
      return listening ? 5 * SECOND : 20 * SECOND;
    },
    async fetch() {
      const [now, albums] = await Promise.all([getJson<Parameters<typeof fromSubsonic>[0]>(`${url}/rest/getNowPlaying.view?${auth()}`), recent()]);
      const streams = fromSubsonic(now);
      listening = streams.length > 0;
      return { streams, ...(albums ? { albums } : {}) };
    },
  };
}
