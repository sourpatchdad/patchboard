// Kavita and Komga: what you are reading now, read into the same shape the
// Books widget shows for Hardcover and Goodreads, with how far along.
// Kavita: POST /api/Plugin/authenticate with your API key gives a token, then
// POST /api/Series/on-deck (https://wiki.kavitareader.com/guides/api/).
// Komga: POST /api/v1/books/list with an X-API-Key header
// (https://komga.org/docs/openapi/komga-api). Covers come through
// Patchboard, so the browser never holds either key.

import type { Book, BooksData } from '../../shared/types.ts';
import { config } from '../config.ts';
import { getJson, HttpError, request } from '../http.ts';
import { type Adapter, SECOND } from './adapter.ts';

const part = (read: number | undefined, pages: number | undefined) => (pages && read !== undefined && read >= 0 ? Math.min(1, read / pages) : undefined);

export interface KavitaSeries {
  id?: number;
  name?: string;
  libraryName?: string;
  pages?: number;
  pagesRead?: number;
}

/** Kavita's On Deck: series started and not finished, in its own order (latest read first). */
export function fromKavita(rows: KavitaSeries[]): Book[] {
  return rows
    .filter((s) => s.id !== undefined && s.name)
    .slice(0, 12)
    .map((s) => {
      const progress = part(s.pagesRead, s.pages);
      return { title: s.name!, ...(s.libraryName ? { author: s.libraryName } : {}), cover: `/api/img/kavita?id=${s.id}`, ...(progress !== undefined ? { progress } : {}) };
    });
}

/** A series' cover. Kavita's image routes take the key in the address, so it stays on this side. */
export async function kavitaCover(id: string): Promise<Response> {
  if (!/^\d{1,10}$/.test(id)) throw new Error('Bad series id');
  const { url, key } = config.kavita!;
  return request(`${url}/api/Image/series-cover?seriesId=${id}&apiKey=${encodeURIComponent(key)}`);
}

export function kavitaAdapter(): Adapter<BooksData> {
  const { url, key } = config.kavita!;
  let token: string | undefined;
  const signIn = async () => {
    const res = await request(`${url}/api/Plugin/authenticate?apiKey=${encodeURIComponent(key)}&pluginName=Patchboard`, { method: 'POST' });
    token = ((await res.json()) as { token?: string }).token;
    if (!token) throw new Error('Kavita gave no token');
  };
  const onDeck = () => getJson<KavitaSeries[]>(`${url}/api/Series/on-deck?libraryId=0&pageNumber=1&pageSize=12`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}' });
  return {
    id: 'kavita',
    label: 'Kavita',
    intervalMs: 5 * 60 * SECOND,
    async fetch() {
      if (!token) await signIn();
      // The token runs out in time: it is replaced once, and the read tried again.
      const rows = await onDeck().catch(async (err) => {
        if (!(err instanceof HttpError) || err.status !== 401) throw err;
        await signIn();
        return onDeck();
      });
      return { books: fromKavita(Array.isArray(rows) ? rows : []), source: 'Kavita', webUrl: url };
    },
  };
}

export interface KomgaBook {
  id?: string;
  seriesTitle?: string;
  name?: string;
  metadata?: { title?: string; authors?: { name?: string; role?: string }[] };
  media?: { pagesCount?: number };
  readProgress?: { page?: number; completed?: boolean; readDate?: string } | null;
}

/** Komga's books in progress, latest read first. A book says who wrote it, or else which series it belongs to. */
export function fromKomga(rows: KomgaBook[]): Book[] {
  return rows
    .filter((b) => b.id && b.readProgress && !b.readProgress.completed)
    .sort((a, b) => Date.parse(b.readProgress?.readDate ?? '') - Date.parse(a.readProgress?.readDate ?? ''))
    .slice(0, 12)
    .map((b) => {
      const writers = (b.metadata?.authors ?? []).filter((a) => a.name && (!a.role || a.role.toLowerCase() === 'writer')).map((a) => a.name);
      const title = b.metadata?.title || b.name || 'A book';
      const author = writers.length ? writers.join(', ') : b.seriesTitle && b.seriesTitle !== title ? b.seriesTitle : undefined;
      const progress = part(b.readProgress?.page, b.media?.pagesCount);
      return { title, ...(author ? { author } : {}), cover: `/api/img/komga?id=${b.id}`, ...(progress !== undefined ? { progress } : {}) };
    });
}

export async function komgaCover(id: string): Promise<Response> {
  if (!/^[0-9A-Za-z]{1,40}$/.test(id)) throw new Error('Bad book id');
  const { url, key } = config.komga!;
  return request(`${url}/api/v1/books/${id}/thumbnail`, { headers: { 'X-API-Key': key } });
}

export function komgaAdapter(): Adapter<BooksData> {
  const { url, key } = config.komga!;
  const headers = { 'X-API-Key': key, Accept: 'application/json' };
  return {
    id: 'komga',
    label: 'Komga',
    intervalMs: 5 * 60 * SECOND,
    async fetch() {
      // The search Komga's own pages use; an older server only has the list it replaced.
      const page = await getJson<{ content?: KomgaBook[] }>(`${url}/api/v1/books/list?size=12&sort=readProgress.readDate,desc`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ condition: { readStatus: { operator: 'is', value: 'IN_PROGRESS' } } }),
      }).catch((err) => {
        if (!(err instanceof HttpError) || (err.status !== 404 && err.status !== 405)) throw err;
        return getJson<{ content?: KomgaBook[] }>(`${url}/api/v1/books?read_status=IN_PROGRESS&size=12&sort=readProgress.readDate,desc`, { headers });
      });
      return { books: fromKomga(page.content ?? []), source: 'Komga', webUrl: url };
    },
  };
}
