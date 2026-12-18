// Bookmark titles that tell bookmarks apart. Many sites give every page the
// same title ("Reddit - The heart of the internet"), so a list of saved posts
// reads as one line over and over. When titles repeat in a list, each of
// those bookmarks is named from its own link instead: the words of its last
// readable path segment, with where it sits on the site beside it.

import type { LinkdingBookmark } from './types.ts';

/** Path segments that are ids or plumbing, not words worth reading. */
const PLUMBING = new Set(['comments', 'comment', 'status', 'statuses', 'watch', 'p', 'post', 'posts', 'article', 'articles', 'blob', 'tree', 'index.html', 'index.php', 'amp']);
const isId = (s: string) => /^\d+$/.test(s) || /^[0-9a-f]{12,}$/i.test(s) || (/\d/.test(s) && /^[a-z0-9]{5,12}$/i.test(s) && !/[-_]/.test(s));

const host = (u: URL) => u.hostname.replace(/^www\./, '');

/** The page a link points at, in words, and where on its site it sits. */
export function linkLabel(url: string): { title?: string; site: string } {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { site: '' };
  }
  const segs = u.pathname
    .split('/')
    .filter(Boolean)
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    });
  const words = (s: string) => /[a-z]/i.test(s) && !isId(s) && !PLUMBING.has(s.toLowerCase());
  let at = -1;
  for (let i = segs.length - 1; i >= 0; i--) {
    if (words(segs[i]) && (/[-_+ ]/.test(segs[i]) || segs[i].length >= 4)) {
      at = i;
      break;
    }
  }
  const before = segs.slice(0, at < 0 ? segs.length : at).filter((s) => !isId(s) && !PLUMBING.has(s.toLowerCase()));
  const site = [host(u), ...before.slice(0, 2)].join('/');
  if (at < 0) return { site };
  const text = segs[at]
    .replace(/\.(html?|php|aspx?)$/i, '')
    .replace(/[-_+]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { title: text ? text[0].toUpperCase() + text.slice(1) : undefined, site };
}

export interface ShownBookmark extends LinkdingBookmark {
  /** The site, and for a renamed bookmark where on it. */
  site: string;
}

/** Each bookmark with a title worth reading: a repeated title gives way to its link's words. */
export function tidyTitles(list: LinkdingBookmark[]): ShownBookmark[] {
  const seen = new Map<string, number>();
  for (const b of list) seen.set(b.title.trim().toLowerCase(), (seen.get(b.title.trim().toLowerCase()) ?? 0) + 1);
  return list.map((b) => {
    const label = linkLabel(b.url);
    const plainSite = label.site.split('/')[0];
    if ((seen.get(b.title.trim().toLowerCase()) ?? 0) < 2) return { ...b, site: plainSite };
    return label.title ? { ...b, title: label.title, site: label.site } : { ...b, site: label.site || plainSite };
  });
}
