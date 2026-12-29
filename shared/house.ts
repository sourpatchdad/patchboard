// What the people in the house use, and what it is called there: Photos, not
// immich-server. A household device can be set to show only this. The server
// turns its alerts into these words before it sends them
// (server/house-alerts.ts); a page works out what is up from the same list.

import type { Alert, Catalog, Container, Service, Snapshot, SourceState } from './types.ts';
import { purposes, standing } from './stopped.ts';

const msg = (english: string): string => english;

/** By the app's own name or its image. No word: people know it by its name. `many`: "aren't", not "isn't". */
const KINDS: { app: RegExp; image: RegExp; word?: string; many?: true }[] = [
  { app: /^(immich|photoprism|photoview|lychee)$/, image: /(^|\/)(immich-server|photoprism|photoview|lychee)$/, word: msg('Photos'), many: true },
  { app: /^(plex|jellyfin|emby)(mediaserver|server)?$/, image: /(^|\/)(plex|pms-docker|jellyfin|emby|embyserver)$/ },
  { app: /^audiobookshelf$/, image: /(^|\/)audiobookshelf$/, word: msg('Audiobooks'), many: true },
  { app: /^(navidrome|airsonic|gonic|koel)$/, image: /(^|\/)(navidrome|airsonic-advanced|gonic|koel)$/, word: msg('Music') },
  { app: /^(homeassistant|openhab)$/, image: /(^|\/)(home-assistant|homeassistant|openhab)$/, word: msg('Home controls'), many: true },
  { app: /^(frigate|scrypted)$/, image: /(^|\/)(frigate|scrypted)$/, word: msg('Cameras'), many: true },
  { app: /^(overseerr|jellyseerr|seerr|ombi)$/, image: /(^|\/)(overseerr|jellyseerr|seerr|ombi)$/, word: msg('Film requests'), many: true },
  { app: /^(nextcloud|owncloud|seafile)$/, image: /(^|\/)(nextcloud|aio-nextcloud|owncloud|seafile-mc)$/, word: msg('Files'), many: true },
  { app: /^paperless(ngx)?$/, image: /(^|\/)paperless-ngx$/, word: msg('Documents'), many: true },
  { app: /^(mealie|tandoor|tandoorrecipes)$/, image: /(^|\/)(mealie|vabene1111\/recipes)$/, word: msg('Recipes'), many: true },
  { app: /^(vaultwarden|bitwarden)$/, image: /(^|\/)(vaultwarden|bitwarden\/self-host)$/, word: msg('Passwords'), many: true },
  { app: /^(kavita|komga|calibreweb|calibrewebautomated)$/, image: /(^|\/)(kavita|komga|calibre-web|calibre-web-automated)$/, word: msg('Books'), many: true },
];

export interface HouseApp {
  /** What the house calls it, in English; translated where it is shown. */
  word: string;
  many: boolean;
  service: string;
  container?: string;
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const bare = (image: string) => image.toLowerCase().replace(/@.*$/, '').replace(/:[^/]*$/, '');

function houseApp(s: Service, image?: string): HouseApp | null {
  const known = KINDS.find((k) => k.app.test(plain(s.name)));
  if (known) return { word: known.word ?? s.name, many: !!known.many, service: s.name, container: s.container };
  // Called something of the owner's own, which the house knows it by. The image says what it is.
  if (image && KINDS.some((k) => k.image.test(bare(image)))) return { word: s.name, many: false, service: s.name, container: s.container };
  return null;
}

const dockerContainers = (sources: Snapshot['sources']): Container[] => (sources.docker?.data as { containers?: Container[] } | null | undefined)?.containers ?? [];

/** The apps the house uses, in the app list's order. Two of one kind keep their own names. */
export function houseApps(catalog: Catalog | undefined, sources: Snapshot['sources']): HouseApp[] {
  const images = new Map(dockerContainers(sources).map((c) => [c.name, c.image]));
  const all = (catalog?.groups ?? []).flatMap((g) => g.services).flatMap((s) => houseApp(s, s.container ? images.get(s.container) : undefined) ?? []);
  return all.map((a) => (all.some((b) => b !== a && b.word === a.word) ? { ...a, word: a.service, many: false } : a));
}

/** What works now, or null when that can't be told. An app turned off, unhealthy or not answering is left out. */
export function workingNow(snap: Pick<Snapshot, 'catalog' | 'sources' | 'alerts' | 'ignored' | 'parked'>): string[] | null {
  const docker = snap.sources.docker;
  if (!docker?.ok) return null;
  const containers = new Map(dockerContainers(snap.sources).map((c) => [c.name, c]));
  const meant = purposes(snap.catalog, snap.ignored, snap.parked);
  const checks = (snap.sources.checks as SourceState<{ services: Record<string, { ok: boolean }> }> | undefined)?.data?.services ?? {};
  return houseApps(snap.catalog, snap.sources)
    .filter((a) => {
      if (snap.alerts.some((x) => x.subject === a.service)) return false;
      if (checks[a.service] && !checks[a.service].ok) return false;
      const c = a.container ? containers.get(a.container) : undefined;
      return c ? standing(c, meant) === 'running' && (c.health === null || c.health === 'healthy') : !!checks[a.service]?.ok;
    })
    .map((a) => a.word);
}

type Say = (english: string, vars?: Record<string, string | number>) => string;

/** A household alert's title: the app's word is translated too, since it goes into the sentence. */
export const houseTitle = (a: Alert, t: Say): string => (a.say ? t(a.say.key, { ...a.say.vars, ...(a.house && typeof a.say.vars?.name === 'string' ? { name: t(a.say.vars.name) } : {}) }) : a.title);
