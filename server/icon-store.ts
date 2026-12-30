// Where icons live: uploads in the data folder, and the caches of the two
// icon sets and of icons fetched by address. Shared by the icon, setup file
// and catalog routes. The caches only fetch when asked.

import { join } from 'node:path';
import { config } from './config.ts';
import { iconCache, urlIconCache } from './icon-cache.ts';
import { iconIndex } from './icon-index.ts';

// Uploaded icons. Named by content hash, so the same file uploads once and
// can be cached forever. Served with a sandboxing CSP: an SVG opened directly
// can't run script.
export const ICON_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/gif': 'gif', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico' };
export const ICON_MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', gif: 'image/gif', ico: 'image/x-icon' };
export const iconDir = join(config.dataDir, 'icons');
/** Browsers shrink big photos first; this is for SVGs and animated GIFs, which they send as they are. */
export const ICON_MAX = 10 * 1024 * 1024;

/** Whether a file holds a picture of a kind above, whatever its name says. Browsers name them by extension, so the two can differ. */
export function isPicture(b: Buffer): boolean {
  const at = (n: number, s: string) => b.toString('latin1', n, n + s.length) === s;
  return at(0, '\x89PNG\r\n') || at(0, '\xff\xd8\xff') || at(0, 'GIF8') || (at(0, 'RIFF') && at(8, 'WEBP')) || at(4, 'ftyp') || at(0, '\0\0\x01\0') || /<svg[\s>]/i.test(b.toString('utf8', 0, 64 * 1024));
}

// A name the set doesn't draw is looked up in both sets' indexes
// (server/icon-index.ts): an alias, the name without "-ce" or "-server", or
// an icon only selfh.st has.
export const icons = iconCache(join(config.dataDir, 'icon-cache'));
export const selfhstIcons = iconCache(join(config.dataDir, 'icon-cache', 'selfhst'), 'https://cdn.jsdelivr.net/gh/selfhst/icons');
export const iconIdx = iconIndex(join(config.dataDir, 'icon-cache'));

export const urlIcons = urlIconCache(join(config.dataDir, 'icon-cache', 'url'));
