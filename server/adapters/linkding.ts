// Linkding: bookmarks, from its REST API with a token made under Settings,
// Integrations, REST API. Patchboard only reads. The poll keeps the count,
// the unread count and the latest few for the tile, the app's page and the
// Bookmarks widget; Jump to and a widget showing one tag ask Linkding's own
// search as they need it, so a collection of any size works.
// https://github.com/sissbruecker/linkding/blob/master/docs/src/content/docs/api.md

import type { LinkdingBookmark, LinkdingData } from '../../shared/types.ts';
import { tagField } from '../../shared/fields.ts';
import { config } from '../config.ts';
import { getJson, request } from '../http.ts';
import { type Adapter, MINUTE } from './adapter.ts';

export interface LdBookmark {
  id: number;
  url: string;
  title?: string;
  description?: string;
  website_title?: string | null;
  website_description?: string | null;
  favicon_url?: string | null;
  unread?: boolean;
  is_archived?: boolean;
  tag_names?: string[];
  date_added?: string;
}
export interface LdList {
  count: number;
  results: LdBookmark[];
}

/** The most the poll keeps: the widget shows 30 at most. */
export const LATEST = 30;

/** A favicon's file name under Linkding's /static/, or nothing for anything else. */
export function faviconFile(u: string | null | undefined): string | undefined {
  const m = /\/static\/([\w.-]{1,200})$/.exec(u ?? '');
  return m && !m[1].startsWith('.') ? m[1] : undefined;
}

/** Only web addresses: a bookmark is opened from the page, so nothing else passes. */
const webUrl = (u: string): boolean => /^https?:\/\//i.test(u);

export function toBookmark(b: LdBookmark): LinkdingBookmark {
  const host = (() => {
    try {
      return new URL(b.url).hostname;
    } catch {
      return b.url;
    }
  })();
  const description = (b.description || b.website_description || '').trim();
  return {
    id: b.id,
    url: b.url,
    title: (b.title || b.website_title || '').trim() || host,
    ...(description ? { description: description.slice(0, 300) } : {}),
    tags: b.tag_names ?? [],
    ...(b.unread ? { unread: true } : {}),
    at: Date.parse(b.date_added ?? '') || 0,
    ...(faviconFile(b.favicon_url) ? { favicon: faviconFile(b.favicon_url) } : {}),
  };
}

/** Bookmarks Patchboard can open: web addresses only. */
export const toBookmarks = (list: LdList): LinkdingBookmark[] => list.results.filter((b) => webUrl(b.url)).map(toBookmark);

export function toLinkding(url: string, latest: LdList, unread: LdList): LinkdingData {
  return { webUrl: url, bookmarks: latest.count, unread: unread.count, latest: toBookmarks(latest) };
}

const headers = () => ({ Authorization: `Token ${config.linkding!.key}`, Accept: 'application/json' });

/** One page of Linkding's search, in its own syntax: words, #tag, !unread. GET only. */
function search(q: string, limit: number): Promise<LdList> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (q) params.set('q', q);
  return getJson<LdList>(`${config.linkding!.url}/api/bookmarks/?${params}`, { headers: headers() });
}

/** Jump to: bookmarks whose title, address, description or tags hold these words. */
export async function findBookmarks(words: string, limit = 6): Promise<LinkdingBookmark[]> {
  // Linkding reads # and ! as tag and filter markers: typed words are words.
  const q = words.replace(/[#!]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (!q) return [];
  return toBookmarks(await search(q, limit));
}

/** The Bookmarks widget with a tag: the newest carrying it. */
export async function taggedBookmarks(tag: string, limit = LATEST): Promise<LinkdingBookmark[]> {
  const t = tagField.check(tag);
  return t ? toBookmarks(await search(`#${t}`, limit)) : [];
}

/** A favicon Linkding keeps, fetched from Linkding so the browser never asks another site. */
export function linkdingFavicon(file: string): Promise<Response> {
  if (!/^[\w-][\w.-]{0,199}$/.test(file)) return Promise.reject(new Error('Not a favicon'));
  return request(`${config.linkding!.url}/static/${file}`, {}, 6000);
}

export function linkdingAdapter(): Adapter<LinkdingData> {
  const { url } = config.linkding!;
  return {
    id: 'linkding',
    label: 'Linkding',
    intervalMs: 5 * MINUTE,
    async fetch() {
      const [latest, unread] = await Promise.all([search('', LATEST), search('!unread', 1)]);
      return toLinkding(url, latest, unread);
    },
  };
}
