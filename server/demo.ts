// DEMO=1 swaps every adapter for these. Same shapes, invented content, no
// network access. This is what the public portfolio build and screenshots run
// on, so it should look like a believable, slightly imperfect homelab.

import { pinnedAnywhere } from './adapters/homeassistant.ts';
import { poster } from './demo-media.ts';
import { plexItemPath } from './adapters/tautulli.ts';
import { episodeKey } from './adapters/arr.ts';
import type {
  DownloadEntry,
  DownloadState,
  ArrData,
  Catalog,
  Container,
  DockerData,
  FastmailData,
  FeedEntry,
  FrigateData,
  DnsData,
  DnsQuery,
  FilePriority,
  TorrentChange,
  TorrentDetail,
  TorrentFile,
  SeerrData,
  SeerrRequest,
  AskItem,
  SpeedData,
  FeedFilter,
  ImmichData,
  ProxmoxData,
  ScrutinyData,
  SyncthingData,
  MaintainerrData,
  AutobrrData,
  ReadMeABookData,
  GlancesData,
  NutData,
  NasSystem,
  PortainerData,
  MonitorData,
  UnifiData,
  GiteaData,
  MinerData,
  PaperlessData,
  NextcloudData,
  ListeningData,
  CalendarData,
  BooksData,
  TailnetData,
  KumaMonitor,
  UptimeKumaData,
  MinifluxData,
  LinkdingBookmark,
  LinkdingData,
  QbitData,
  ReleaseItem,
  BackupsData,
  ChecksData,
  StatsData,
  SystemData,
  Car,
  CarData,
  DownloadClientId,
  FeedsResponse,
  HaEntity,
  TodoItem,
  HomeAssistantData,
  MediaServerData,
  TautulliData,
  TraktData,
  TruenasData,
  WeatherData,
  QueueItem,
  Printer,
} from '../shared/types.ts';
import { type CarCommand } from '../shared/car-commands.ts';
import type { Adapter } from './adapters/adapter.ts';
import type { DownloadManager } from './adapters/downloads.ts';
import type { SeerrClient } from './adapters/seerr.ts';
import { byShow, type MediaControl } from './adapters/media-control.ts';
import type { DnsDomains } from './adapters/dns.ts';
import type { IndexerControl } from './adapters/indexers.ts';
import type { SubtitleControl } from './adapters/subtitles.ts';
import { MINUTE, SECOND } from './adapters/adapter.ts';
import type { HostDetail } from './adapters/beszel.ts';
import { DEPENDS, demoBackups, demoChecks, demoMem, demoStats, demoTruenas, hash, IMAGES, PROJECTS } from './demo-ops.ts';

export { demoInspect, demoRunbook, demoSampleHistory } from './demo-ops.ts';

const H = 3_600_000;
const D = 24 * H;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const dayAt = (days: number, hour: number, min = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, min, 0, 0);
  return d.toISOString();
};
const jitter = (base: number, spread: number) => base + (Math.random() - 0.5) * 2 * spread;

export const demoCatalog: Catalog = {
  groups: [
    {
      name: 'Watch & listen',
      services: [
        { name: 'Plex', href: '#', icon: 'plex.png', container: 'plex' },
        { name: 'Jellyfin', href: '#', icon: 'jellyfin.png', container: 'jellyfin' },
        { name: 'Audiobookshelf', label: 'Books', href: '#', icon: 'audiobookshelf.png', container: 'audiobookshelf' },
        { name: 'Tautulli', href: '#', icon: 'tautulli.png', container: 'tautulli' },
        { name: 'Navidrome', href: '#', icon: 'navidrome.png', container: 'navidrome' },
      ],
    },
    {
      name: 'Acquire',
      services: [
        { name: 'Sonarr', href: '#', icon: 'sonarr.png', container: 'sonarr' },
        { name: 'Radarr', href: '#', icon: 'radarr.png', container: 'radarr' },
        { name: 'Prowlarr', href: '#', icon: 'prowlarr.png', container: 'prowlarr' },
        { name: 'Bazarr', href: '#', icon: 'bazarr.png', container: 'bazarr' },
        { name: 'qBittorrent', label: 'qBit', href: '#', icon: 'qbittorrent.png', container: 'qbittorrent' },
        { name: 'SABnzbd', href: '#', icon: 'sabnzbd.png', container: 'sabnzbd' },
        { name: 'Unpackerr', icon: 'unpackerr.png', container: 'unpackerr' },
        { name: 'Recyclarr', icon: 'recyclarr.png', container: 'recyclarr', expectStopped: true },
      ],
    },
    {
      name: 'Home',
      services: [
        { name: 'Immich', href: '#', icon: 'immich.png', container: 'immich-server' },
        { name: 'Frigate', href: '#', icon: 'frigate.png', container: 'frigate' },
        { name: 'Home Assistant', label: 'HA', href: '#', icon: 'home-assistant.png', container: 'homeassistant' },
        { name: 'Nextcloud', href: '#', icon: 'nextcloud.png', container: 'nextcloud' },
        { name: 'Paperless', href: '#', icon: 'paperless-ngx.png', container: 'paperless' },
      ],
    },
    {
      name: 'Tools',
      services: [
        { name: 'Miniflux', href: '#', icon: 'miniflux.png', container: 'miniflux' },
        { name: 'Linkding', href: '#', icon: 'linkding.png', container: 'linkding' },
        { name: 'Dozzle', href: '#', icon: 'dozzle.png', container: 'dozzle' },
        { name: 'Diun', icon: 'diun.png', container: 'diun' },
        { name: 'Vaultwarden', label: 'Vault', href: '#', icon: 'vaultwarden.png', container: 'vaultwarden' },
        { name: 'Uptime Kuma', label: 'Kuma', href: '#', icon: 'uptime-kuma.png', container: 'uptime-kuma' },
        { name: 'Patchboard', label: 'Patch', href: '#', icon: '/icon-192.png', container: 'patchboard' },
      ],
    },
  ],
  dock: [
    { name: 'Mail', href: '#', icon: 'fastmail.png' },
    { name: 'Calendar', href: '#', icon: 'google-calendar.png' },
    { name: 'GitHub', href: '#', icon: 'github.png' },
    { name: 'Home Assistant', href: '#', icon: 'home-assistant.png' },
    { name: 'Trakt', href: '#', icon: 'trakt.png' },
    { name: 'YouTube', href: '#', icon: 'youtube.png' },
    { name: 'Letterboxd', href: '#', icon: 'letterboxd.png' },
    { name: 'Hardcover', href: '#', icon: 'hardcover.png' },
    { name: 'Cloudflare', href: '#', icon: 'cloudflare.png' },
    { name: 'Tailscale', href: '#', icon: 'tailscale.png' },
    { name: 'Backblaze', href: '#', icon: 'backblaze.png' },
    { name: 'Router', href: '#', icon: 'ubiquiti-unifi.png' },
  ],
};

/** When the demo started: stops are dated from here, so every page agrees. */
const DEMO_BOOT = Date.now();
export const demoStoppedAt: Record<string, number> = { 'immich-server': DEMO_BOOT - 2 * H - 5 * 60_000, recyclarr: DEMO_BOOT - 9 * H - 5 * 60_000 };

/** Start, stop and restart in demo mode change what the demo shows. */
const demoActed = new Map<string, { state: 'running' | 'exited'; at: number }>();
/** Stopped from the demo (not crashed). */
export const demoStopped = (name: string) => demoActed.get(name)?.state === 'exited';

/** When a container started, for the ones started from the demo. */
export const demoStartedAt: Record<string, number> = {};
export function demoContainerAction(name: string, action: 'start' | 'stop' | 'restart', delay = 1500): void {
  const apply = () => {
    demoActed.set(name, { state: action === 'stop' ? 'exited' : 'running', at: Date.now() });
    if (action === 'stop') demoStoppedAt[name] = Date.now();
    else demoStartedAt[name] = Date.now();
  };
  // A moment later, the way Docker answers: the poll after the action sees it.
  // An update or rollback has already recreated the container: at once.
  if (delay) setTimeout(apply, delay);
  else apply();
}

const sinceText = (ms: number) => {
  const m = Math.max(1, Math.round((Date.now() - ms) / 60_000));
  return m < 60 ? `${m} minute${m === 1 ? '' : 's'} ago` : `${Math.floor(m / 60)} hour${m < 120 ? '' : 's'} ago`;
};

export function demoContainers(): Container[] {
  const names = demoCatalog.groups.flatMap((g) => g.services.map((s) => s.container!)).filter(Boolean);
  names.push('immich-postgres', 'immich-redis', 'cloudflared', 'mosquitto', 'caddy');
  return names
    .map((name): Container => {
      const meta = {
        project: PROJECTS[name],
        service: name.replace(/^immich-/, ''),
        dependsOn: DEPENDS[name],
        created: Date.now() - (name === 'plex' ? 4 * H : 6 * D),
      };
      const acted = demoActed.get(name);
      if (acted?.state === 'running' && name === 'recyclarr')
        return { id: 'f6e5d4c3b2a1', name, image: `recyclarr/${name}:7`, state: 'running', status: 'Up Less than a second', health: null, ...meta };
      if (acted?.state === 'exited')
        return { id: Math.abs(hash(name)).toString(16).padStart(12, '0').slice(0, 12), name, image: IMAGES[name] ?? `lscr.io/linuxserver/${name}:latest`, state: 'exited', status: `Exited (0) ${sinceText(acted.at)}`, health: null, ...meta };
      // Immich crashed two hours ago, after its database restarted under it: the demo's one stopped app.
      if (name === 'immich-server' && acted?.state !== 'running')
        return { id: Math.abs(hash(name)).toString(16).padStart(12, '0').slice(0, 12), name, image: IMAGES[name], state: 'exited', status: `Exited (1) ${sinceText(demoStoppedAt['immich-server'])}`, health: null, ...meta };
      if (name === 'recyclarr')
        return { id: 'f6e5d4c3b2a1', name, image: `recyclarr/${name}:7`, state: 'exited', status: `Exited (0) ${sinceText(demoStoppedAt.recyclarr)}`, health: null, ...meta };
      const healthy = ['immich-server', 'immich-postgres', 'vaultwarden', 'paperless', 'plex', 'frigate'].includes(name);
      return {
        id: Math.abs(hash(name)).toString(16).padStart(12, '0').slice(0, 12),
        name,
        labels: name === 'caddy' ? { name: 'Caddy', group: 'Tools', icon: 'caddy.png', href: '#' } : undefined,
        image: IMAGES[name] ?? `lscr.io/linuxserver/${name}:latest`,
        state: 'running',
        status: acted?.state === 'running' ? `Up ${Date.now() - acted.at < 60_000 ? `${Math.max(1, Math.round((Date.now() - acted.at) / 1000))} seconds` : sinceText(acted.at).replace(/ ago$/, '')}` : `Up ${name === 'plex' ? '4 hours' : '6 days'}${healthy ? ' (healthy)' : ''}`,
        health: healthy ? ('healthy' as const) : null,
        // Pulled last night, never recreated: still on the old copy.
        ...(name === 'immich-postgres' ? { staleImage: true } : {}),
        ...meta,
      };
    })
    .concat(DEMO_PI)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** A second Docker host in the demo, a Raspberry Pi by the router, so Stacks shows one. */
const DEMO_PI: Container[] = [
  { id: '9a1b2c3d4e5f', name: 'pihole@pi', host: 'pi', image: 'pihole/pihole:latest', state: 'running', status: 'Up 12 days (healthy)', health: 'healthy', project: 'dns', service: 'pihole', created: Date.now() - 12 * D },
  { id: '8b2c3d4e5f6a', name: 'homebridge@pi', host: 'pi', image: 'homebridge/homebridge:latest', state: 'running', status: 'Up 12 days', health: null, project: 'home', service: 'homebridge', created: Date.now() - 12 * D },
];

/** The Pi's page on Server: a week of CPU by hour, its two containers and its disks, as Beszel gives them. */
export function demoHostDetail(host: string): HostDetail | null {
  if (host !== 'pi') return null;
  const now = Date.now();
  const series: [number, number][] = [];
  for (let t = now - 7 * D; t < now; t += H) {
    const hour = new Date(t).getHours();
    series.push([t, 4 + (hour >= 2 && hour < 4 ? 30 : 0) + 3 * Math.abs(Math.sin(t / 7_000_000))]);
  }
  return {
    series,
    containers: [
      { name: 'pihole', cpu: 1.8, memBytes: 96 * 1024 * 1024 },
      { name: 'homebridge', cpu: 0.9, memBytes: 210 * 1024 * 1024 },
    ],
    volumes: [
      { name: 'System', used: 12.1 * 1024 ** 3, total: 29.5 * 1024 ** 3 },
      { name: 'usb-backup', used: 610 * 1024 ** 3, total: 932 * 1024 ** 3 },
    ],
  };
}

const sonarrUpcoming = (): ReleaseItem[] => [
  // Aired this morning and not downloaded yet: This week offers Search.
  ep('Andor', 2, 9, dayAt(0, 6), false),
  ep('Severance', 3, 6, dayAt(0, 21), false),
  ep('The Bear', 4, 4, dayAt(1, 20), false),
  ep('Slow Horses', 5, 1, dayAt(3, 21, 30), false),
  ep('Severance', 3, 7, dayAt(7, 21), false),
  ep('The Last of Us', 3, 2, dayAt(9, 21), false),
  ep('Silo', 3, 5, dayAt(8, 20), false),
  // A whole season dropped at once: one row on the calendar.
  ...[1, 2, 3, 4, 5, 6].map((e) => ep('Fallout', 2, e, dayAt(4, 3), false)),
];

/** Demo rows open a real page: the title on TMDB, where a real install opens Sonarr, Radarr or Overseerr. */
const tmdb = (title: string, kind: 'movie' | 'tv') => `https://www.themoviedb.org/search/${kind}?query=${encodeURIComponent(title)}`;

function ep(show: string, s: number, e: number, when: string, hasFile: boolean): ReleaseItem {
  const sxe = `S${String(s).padStart(2, '0')}E${String(e).padStart(2, '0')}`;
  return {
    id: `sonarr-${show}-${s}-${e}`,
    source: 'sonarr',
    kind: 'episode',
    title: show,
    subtitle: sxe,
    when,
    hasFile,
    url: tmdb(show, 'tv'),
    art: poster(show),
    key: episodeKey(show, s, e),
    alt: [episodeKey(show, s, e)],
    searchId: [...show].reduce((n, ch) => n + ch.charCodeAt(0), 0) * 100 + s * 10 + e,
  };
}

const radarrUpcoming = (): ReleaseItem[] => [
  { id: 'r1', source: 'radarr', kind: 'movie', title: 'Sinners', art: poster('Sinners'), subtitle: 'Digital release', when: dayAt(2, 0), url: tmdb('Sinners', 'movie'), key: 'mv:1:d', alt: ['mv:1'] },
  { id: 'r2', source: 'radarr', kind: 'movie', title: 'Weapons', art: poster('Weapons'), subtitle: 'In cinemas', when: dayAt(4, 0), url: tmdb('Weapons', 'movie'), key: 'mv:2:c' },
  { id: 'r3', source: 'radarr', kind: 'movie', title: 'One Battle After Another', art: poster('One Battle After Another'), subtitle: 'Digital release', when: dayAt(11, 0), url: tmdb('One Battle After Another', 'movie'), key: 'mv:3:d' },
];

const traktUpcoming = (): ReleaseItem[] => [
  // Duplicate of a Sonarr item; the client dedupes by key.
  { ...sonarrUpcoming()[0], id: 'trakt-dup', source: 'trakt' },
  // The same show under another name for it (a year in parentheses): matched by title.
  { id: 'trakt-us', source: 'trakt', kind: 'episode', title: 'Slow Horses (2022)', subtitle: 'S05E01', when: dayAt(3, 21, 30), url: tmdb('Slow Horses (2022)', 'tv'), key: 'tv:0:5:1', alt: [episodeKey('Slow Horses (2022)', 5, 1)] },
  // A film Radarr has as a digital release, which Trakt calls just "Release".
  { id: 'trakt-mv', source: 'trakt', kind: 'movie', title: 'Sinners', subtitle: 'Release', when: dayAt(2, 12), url: tmdb('Sinners', 'movie'), key: 'mv:1:Release', alt: ['mv:1'] },
  { id: 't1', source: 'trakt', kind: 'episode', title: 'Shōgun', art: poster('Shōgun'), subtitle: 'S02E02', when: dayAt(2, 20), url: tmdb('Shōgun', 'tv'), key: 'ep:shogun:2:2' },
  { id: 't2', source: 'trakt', kind: 'episode', title: 'The Pitt', art: poster('The Pitt'), subtitle: 'S02E01', when: dayAt(5, 21), url: tmdb('The Pitt', 'tv'), key: 'ep:pitt:2:1' },
];

/** Entries marked read during this demo session. */
export const demoReadIds = new Set<number>();

// Demo article photos from Wikimedia Commons, under the licenses listed:
//   Hard disk head crash.jpg, CC BY-SA 3.0, https://commons.wikimedia.org/wiki/File:Hard_disk_head_crash.jpg
//   Tangled cables mrbill.jpg, CC BY 2.0, https://commons.wikimedia.org/wiki/File:Tangled_cables_mrbill.jpg
//   Carolina Chickadee feeding off of bird feeder.jpg, CC BY 4.0, https://commons.wikimedia.org/wiki/File:Carolina_Chickadee_feeding_off_of_bird_feeder.jpg
//   RaspberryPi.jpg, CC BY-SA 3.0, https://commons.wikimedia.org/wiki/File:RaspberryPi.jpg
//   HP Pavilion v72 17 inch CRT Monitor front view IMG 9419.JPG, CC BY 3.0, https://commons.wikimedia.org/wiki/File:HP_Pavilion_v72_17_inch_CRT_Monitor_front_view_IMG_9419.JPG
//   Smoked Brisket with smoke ring.jpg, CC BY-SA 4.0, https://commons.wikimedia.org/wiki/File:Smoked_Brisket_with_smoke_ring.jpg
//   Numerical Keys on a Vintage Typewriter.jpg, CC BY-SA 4.0, https://commons.wikimedia.org/wiki/File:Numerical_Keys_on_a_Vintage_Typewriter.jpg
//   Raised vegetable beds Harmony Gardens Broadwater Farm Estate Haringey London England 01.jpg, CC BY-SA 4.0, https://commons.wikimedia.org/wiki/File:Raised_vegetable_beds_Harmony_Gardens_Broadwater_Farm_Estate_Haringey_London_England_01.jpg
//   Shipping container - Port of Rotterdam - 2017 - 3.jpg, CC BY-SA 4.0, https://commons.wikimedia.org/wiki/File:Shipping_container_-_Port_of_Rotterdam_-_2017_-_3.jpg
//   India - Kolkata electricity meters - 3832.jpg, CC BY-SA 3.0, https://commons.wikimedia.org/wiki/File:India_-_Kolkata_electricity_meters_-_3832.jpg
//   Mechanical keyboard example.jpg, CC BY-SA 4.0, https://commons.wikimedia.org/wiki/File:Mechanical_keyboard_example.jpg
//   Desk with notebook pens and glasses.jpg, CC BY 2.0, https://commons.wikimedia.org/wiki/File:Desk_with_notebook_pens_and_glasses.jpg
const FEED_IMAGES: Record<number, string> = {
  1: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/8/8f/Hard_disk_head_crash.jpg/960px-Hard_disk_head_crash.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  2: 'https://upload.wikimedia.org/wikipedia/commons/f/f7/Tangled_cables_mrbill.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail_unscaled',
  3: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/06/Carolina_Chickadee_feeding_off_of_bird_feeder.jpg/960px-Carolina_Chickadee_feeding_off_of_bird_feeder.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  4: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/3d/RaspberryPi.jpg/960px-RaspberryPi.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  5: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/16/HP_Pavilion_v72_17_inch_CRT_Monitor_front_view_IMG_9419.JPG/960px-HP_Pavilion_v72_17_inch_CRT_Monitor_front_view_IMG_9419.JPG?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  6: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/2d/Smoked_Brisket_with_smoke_ring.jpg/960px-Smoked_Brisket_with_smoke_ring.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  7: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/12/Numerical_Keys_on_a_Vintage_Typewriter.jpg/960px-Numerical_Keys_on_a_Vintage_Typewriter.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  8: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7c/Raised_vegetable_beds_Harmony_Gardens_Broadwater_Farm_Estate_Haringey_London_England_01.jpg/960px-Raised_vegetable_beds_Harmony_Gardens_Broadwater_Farm_Estate_Haringey_London_England_01.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  9: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/2/2d/Shipping_container_-_Port_of_Rotterdam_-_2017_-_3.jpg/960px-Shipping_container_-_Port_of_Rotterdam_-_2017_-_3.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  10: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/ce/India_-_Kolkata_electricity_meters_-_3832.jpg/960px-India_-_Kolkata_electricity_meters_-_3832.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
  11: 'https://upload.wikimedia.org/wikipedia/commons/d/df/Mechanical_keyboard_example.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail_unscaled',
  12: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7b/Desk_with_notebook_pens_and_glasses.jpg/960px-Desk_with_notebook_pens_and_glasses.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail',
};
const CATEGORY_IDS: Record<string, number> = { Homelab: 1, Outdoors: 2, Dev: 3, Tech: 4, Food: 5, Productivity: 6 };

export function demoFeedsResponse(status: 'unread' | 'all', categoryId?: number, filter: FeedFilter = {}): FeedsResponse {
  const unread = demoFeeds.filter((e) => !demoReadIds.has(e.id));
  const pool = status === 'all' ? demoFeeds : unread;
  const after = filter.withinHours ? Date.now() - filter.withinHours * 3_600_000 : 0;
  const needle = filter.search?.toLowerCase();
  const entries = pool.filter(
    (e) =>
      (!categoryId || e.categoryId === categoryId) &&
      (!filter.feedId || e.feedId === filter.feedId) &&
      Date.parse(e.publishedAt) >= after &&
      (!needle || e.title.toLowerCase().includes(needle)),
  );
  const categories = Object.entries(CATEGORY_IDS).map(([title, id]) => ({ id, title, unread: unread.filter((e) => e.categoryId === id).length }));
  const feeds = [...new Set(unread.map((e) => e.feed))]
    .map((title) => ({ id: feedIdOf(title), title, unread: unread.filter((e) => e.feed === title).length }))
    .sort((a, b) => b.unread - a.unread || a.title.localeCompare(b.title));
  return { total: status === 'unread' ? entries.length : unread.length, entries, categories, feeds };
}

const feedIds = new Map<string, number>();
const feedIdOf = (name: string) => {
  if (!feedIds.has(name)) feedIds.set(name, 100 + feedIds.size);
  return feedIds.get(name)!;
};

export const demoFeeds: FeedEntry[] = [
  feed(1, 'Running ZFS special vdevs for metadata: a year of numbers', 'Disk Pressure', 'Homelab', 40 * MINUTE, 7),
  feed(2, 'Why my reverse proxy config finally fits on one screen', 'Small Servers', 'Homelab', 2 * H, 5),
  feed(3, 'A field guide to the birds that ignore your feeder', 'Backyard Ledger', 'Outdoors', 3 * H, 4),
  feed(4, 'SQLite as the default, Postgres as the exception', 'Plain Text Engineering', 'Dev', 5 * H, 9),
  feed(5, 'The quiet return of the 4:3 monitor', 'Desk Setup Weekly', 'Tech', 7 * H, 3),
  feed(6, 'Smoked brisket on a pellet grill without the stall panic', 'Low & Slow', 'Food', 9 * H, 6),
  feed(7, 'Writing release notes people actually read', 'Plain Text Engineering', 'Dev', 13 * H, 4),
  feed(8, 'A fall planting calendar for warm zones', 'Backyard Ledger', 'Outdoors', 20 * H, 5),
  feed(9, 'Container image updates without surprises', 'Small Servers', 'Homelab', 26 * H, 8),
  feed(10, 'What 400 days of power monitoring taught me about idle draw', 'Disk Pressure', 'Homelab', 30 * H, 11),
  feed(11, 'Keyboard-first interfaces, revisited', 'Interface Notes', 'Tech', 36 * H, 6),
  feed(12, 'A better weekly review in 15 minutes', 'Calm Systems', 'Productivity', 44 * H, 4),
];

function feed(id: number, title: string, feedName: string, category: string, age: number, mins: number): FeedEntry {
  return {
    id,
    title,
    url: '#',
    feed: feedName,
    feedId: feedIdOf(feedName),
    category,
    categoryId: CATEGORY_IDS[category],
    image: FEED_IMAGES[id],
    publishedAt: ago(age),
    readingTime: mins,
    content: `<p>This is demo content for <em>${title}</em>. In a real install, Patchboard shows the full article that Miniflux fetched, cleaned and sanitized, right here in the reader.</p>
<p>The reader keeps lines short, uses the same type as the rest of the dashboard, and marks the entry read in Miniflux as soon as you open it. Press <kbd>j</kbd> and <kbd>k</kbd> to move between entries, <kbd>o</kbd> to open the original.</p>
<h3>Why it lives here</h3>
<p>Feeds are one of the few things on a home server that change every hour. Putting a proper reader on the start page means the first thing you see each morning is what is actually new.</p>
<blockquote>Everything on this page is invented for the demo.</blockquote>`,
  };
}

const demoMail = (): FastmailData => ({
  unread: 4,
  webUrl: '#',
  messages: [
    { id: 'm1', from: 'Ridgeline Credit Union', subject: 'Your November statement is ready', preview: 'Your statement for the period ending October 31 is now available to view online.', receivedAt: ago(9 * MINUTE), unread: true },
    { id: 'm2', from: 'Jordan Ames', subject: 'Saturday plans', preview: 'Still on for the farmers market? I can grab coffee on the way if you want.', receivedAt: ago(52 * MINUTE), unread: true },
    { id: 'm3', from: 'Northside Vet Clinic', subject: 'Reminder: annual checkup on the 14th', preview: 'This is a reminder that Biscuit is due for an annual exam. Reply to confirm.', receivedAt: ago(3 * H), unread: true },
    { id: 'm4', from: 'Hollis Hardware', subject: 'Order shipped', preview: 'Good news: your order #20418 has shipped and should arrive Thursday.', receivedAt: ago(6 * H), unread: true },
    { id: 'm5', from: 'Riverside Library', subject: 'A hold is ready for pickup', preview: 'The item you placed on hold is waiting at the circulation desk until Nov 10.', receivedAt: ago(26 * H), unread: false },
    { id: 'm6', from: 'Alex Rivera', subject: 'Re: photos from the lake', preview: 'These came out great. Can you share the album link again? The old one expired.', receivedAt: ago(30 * H), unread: false },
  ],
});

/** Invented timing uses the same position as the visible progress bar. */
const demoTiming = (progress: number, durationSec: number) => ({ progress, positionSec: Math.round((progress / 100) * durationSec), durationSec });
/** A demo stream that plays: it starts at `fromPct` when the demo boots and moves on in real time, looping at the end. */
const demoPlaying = (fromPct: number, durationSec: number) => {
  const pos = ((fromPct / 100) * durationSec + (Date.now() - DEMO_BOOT) / 1000) % durationSec;
  return { progress: (pos / durationSec) * 100, positionSec: Math.round(pos), durationSec };
};

/** Streams stopped from the Media page; they stay gone until the demo restarts. */
const demoStreamStopped = new Set<string>();
const demoLibScan = new Map<string, number>();

const demoPlex = (): TautulliData => ({
  streams: [
    { itemId: '4105', user: 'Sam', title: 'Severance', subtitle: 'S02E05', ...demoPlaying(48, 3000), state: 'playing' as const, transcode: false, thumb: poster('Severance'), session: 'plex-1', device: 'Living room TV' },
    { itemId: '5310', user: 'Kit', title: 'Poor Things', ...demoTiming(81, 8460), state: 'paused' as const, transcode: true, thumb: poster('Poor Things'), session: 'plex-2', device: 'iPad' },
  ].filter((s) => !demoStreamStopped.has(s.session)),
  recent: [
    { id: 'p1', type: 'episode', title: 'The Bear', thumb: poster('The Bear'), subtitle: 'S04E03', addedAt: Date.now() - 3 * H },
    { id: 'p2', type: 'movie', title: 'Dune: Part Two', thumb: poster('Dune: Part Two'), subtitle: '2024', addedAt: Date.now() - 8 * H },
    { id: 'p3', type: 'episode', title: 'Shōgun', thumb: poster('Shōgun'), subtitle: 'S01E08', addedAt: Date.now() - 20 * H },
    { id: 'p4', type: 'movie', title: 'Past Lives', thumb: poster('Past Lives'), subtitle: '2023', addedAt: Date.now() - 30 * H },
    { id: 'p5', type: 'season', title: 'The White Lotus', thumb: poster('The White Lotus'), subtitle: 'Season 3', addedAt: Date.now() - 2 * D },
    { id: 'p6', type: 'movie', title: 'Oppenheimer', thumb: poster('Oppenheimer'), subtitle: '2023', addedAt: Date.now() - 3 * D },
    { id: 'p7', type: 'movie', title: 'The Holdovers', thumb: poster('The Holdovers'), subtitle: '2023', addedAt: Date.now() - 4 * D },
    { id: 'p8', type: 'season', title: 'Andor', thumb: poster('Andor'), subtitle: 'Season 2', addedAt: Date.now() - 5 * D },
    { id: 'p9', type: 'movie', title: 'Spider-Man: Across the Spider-Verse', thumb: poster('Spider-Man: Across the Spider-Verse'), subtitle: '2023', addedAt: Date.now() - 6 * D },
  ],
  watched: [
    { user: 'Kit', title: 'Dune: Part Two', at: Date.now() - 2 * H, thumb: poster('Dune: Part Two') },
    { user: 'Sam', title: 'The Bear', subtitle: 'S04E03 Bears', at: Date.now() - 5 * H, thumb: poster('The Bear') },
    { user: 'Sam', title: 'The Bear', subtitle: 'S04E02 Worms', at: Date.now() - 6 * H, thumb: poster('The Bear') },
    { user: 'Jo', title: 'Past Lives', at: Date.now() - 26 * H, thumb: poster('Past Lives') },
    { user: 'Kit', title: 'Shōgun', subtitle: 'S01E07 A Stick of Time', at: Date.now() - 2 * D, thumb: poster('Shōgun') },
  ],
  library: { movies: 1204, shows: 212, episodes: 9387, songs: 18420 },
  // A made-up server id, so a title opens in Plex's web app and, on a phone, its app.
  itemPath: plexItemPath('demo-plex-server'),
});

const DEMO_LIBRARIES: Record<'plex' | 'jellyfin', [string, string, 'movies' | 'shows' | 'music', number][]> = {
  plex: [
    ['1', 'Films', 'movies', 1204],
    ['2', 'TV', 'shows', 212],
    ['3', 'Music', 'music', 1630],
  ],
  jellyfin: [
    ['a1', 'Movies', 'movies', 980],
    ['a2', 'Shows', 'shows', 164],
  ],
};

/** The Media page in demo mode: Stop ends a stream on Home too; Scan runs for a few seconds. */
export function demoMediaControl(server: 'plex' | 'jellyfin' | 'emby'): MediaControl | undefined {
  if (server === 'emby') return undefined;
  return {
    async stop(session) {
      demoStreamStopped.add(session);
    },
    async libraries() {
      return DEMO_LIBRARIES[server].map(([id, name, kind, count]) => ({ server, id, name, kind, count, scanning: (demoLibScan.get(`${server}:${id}`) ?? 0) > Date.now(), scannedAt: Date.now() - (kind === 'music' ? 3 * D : 4 * H), canScan: true }));
    },
    async scan(id) {
      demoLibScan.set(`${server}:${id}`, Date.now() + 8000);
    },
    async library(id) {
      const kind = DEMO_LIBRARIES[server].find((l) => l[0] === id)?.[2];
      const titles = kind === 'shows' ? DEMO_LIB_SHOWS : kind === 'movies' ? DEMO_LIB_FILMS : [];
      return {
        ...(kind === 'shows' ? { episodes: server === 'plex' ? 9418 : 7260 } : {}),
        ...(kind === 'music' ? { tracks: 21877 } : {}),
        folders: [kind === 'shows' ? '/data/media/tv' : kind === 'music' ? '/data/media/music' : '/data/media/movies'],
        recent: byShow(titles.map(([title, subtitle], i) => ({ id: `${server}-${id}-${i}`, type: kind === 'shows' ? 'episode' : 'movie', title, subtitle, thumb: poster(title), addedAt: Date.now() - (i * 9 + 2) * H }))),
      };
    },
  };
}

const DEMO_LIB_SHOWS: [string, string][] = [['Silo', 'S02E10'], ['Silo', 'S02E09'], ['Silo', 'S02E08'], ['Slow Horses', 'S05E02'], ['The Pitt', 'S01E15'], ['Andor', 'S02E12'], ['Fallout', 'S01E08'], ['Severance', 'S02E10'], ['The Bear', 'S04E01'], ['Shōgun', 'S01E10']];
const DEMO_LIB_FILMS: [string, string][] = [['Weapons', '2025'], ['Sinners', '2025'], ['One Battle After Another', '2025'], ['Dune: Part Two', '2024'], ['Poor Things', '2023'], ['Past Lives', '2023'], ['The Holdovers', '2023'], ['Oppenheimer', '2023']];

const demoJellyfin = (): MediaServerData => ({
  streams: [{ user: 'Jo', title: 'Slow Horses', subtitle: 'S05E02', ...demoPlaying(22, 2700), state: 'playing' as const, transcode: false, thumb: poster('Slow Horses'), session: 'jf-1', device: 'Bedroom Shield' }].filter((s) => !demoStreamStopped.has(s.session)),
  recent: [
    { id: 'j1', type: 'episode', title: 'Silo', thumb: poster('Silo'), subtitle: 'S02E10', addedAt: Date.now() - 5 * H },
    // The same file on Plex too: Home shows it once, labeled Plex + Jellyfin.
    { id: 'j4', type: 'movie', title: 'Dune: Part Two (2024)', thumb: poster('Dune: Part Two'), subtitle: '2024', addedAt: Date.now() - 8 * H - 4 * 60_000 },
    { id: 'j2', type: 'movie', title: 'Weapons', thumb: poster('Weapons'), subtitle: '2025', addedAt: Date.now() - 26 * H },
    { id: 'j3', type: 'series', title: 'Fallout', thumb: poster('Fallout'), subtitle: '8 new', addedAt: Date.now() - 2.5 * D },
  ],
  nextUp: [
    { id: 'n1', type: 'episode', title: 'Andor', thumb: poster('Andor'), subtitle: 'S02E07', addedAt: Date.now() - 6 * D },
    { id: 'n2', type: 'episode', title: 'The Pitt', thumb: poster('The Pitt'), subtitle: 'S01E12', addedAt: Date.now() - 9 * D },
    { id: 'n3', type: 'episode', title: 'Slow Horses', thumb: poster('Slow Horses'), subtitle: 'S05E02', addedAt: Date.now() - 2 * D },
    { id: 'n4', type: 'episode', title: 'Silo', thumb: poster('Silo'), subtitle: 'S02E04', addedAt: Date.now() - 5 * H },
    { id: 'n5', type: 'episode', title: 'Severance', thumb: poster('Severance'), subtitle: 'S02E06', addedAt: Date.now() - 12 * D },
    { id: 'n6', type: 'episode', title: 'The Last of Us', thumb: poster('The Last of Us'), subtitle: 'S02E03', addedAt: Date.now() - 20 * D },
    { id: 'n7', type: 'episode', title: 'Fallout', thumb: poster('Fallout'), subtitle: 'S01E01', addedAt: Date.now() - 2.5 * D },
  ],
  watched: [
    { user: 'Jo', title: 'Slow Horses', subtitle: 'S05E01 Bad Actors', at: Date.now() - 3 * H, thumb: poster('Slow Horses') },
    { user: 'Jo', title: 'Silo', subtitle: 'S02E09 The Book of Quinn', at: Date.now() - 28 * H, thumb: poster('Silo') },
  ],
  library: { movies: 842, shows: 160, episodes: 6120 },
  itemPath: '',
});

// ---------- Speed tests and requests ----------

/** A test every hour for a day: a cable line, with one slow evening hour. */
function demoSpeed(): SpeedData {
  const now = Date.now();
  const runs = Array.from({ length: 24 }, (_, i) => {
    const at = now - (23 - i) * 60 * MINUTE - 7 * MINUTE;
    const slow = i === 17;
    const wobble = ((i * 53) % 37) - 18;
    return { at, down: slow ? 212.4 : Math.round((918 + wobble * 3) * 10) / 10, up: Math.round((41 + (wobble % 5)) * 10) / 10, ping: Math.round((11 + (i % 4) * 0.7) * 10) / 10, jitter: 1.2, loss: 0, healthy: true, server: 'Frontier, Dallas', isp: 'Spectrum' };
  });
  return { latest: runs[runs.length - 1], runs };
}

const demoRequests = [
  { id: 41, kind: 'movie' as const, title: 'Poor Things', year: 2023, by: 'Kit', at: Date.now() - 2 * H, is4k: false, art: poster('Poor Things') },
  { id: 40, kind: 'tv' as const, title: 'Andor', year: 2022, by: 'Sam', at: Date.now() - 9 * H, seasons: [1, 2], is4k: false, art: poster('Andor') },
  { id: 38, kind: 'movie' as const, title: 'Sinners', year: 2025, by: 'Jo', at: Date.now() - 30 * H, is4k: true, art: poster('Sinners') },
];
const demoDecided = new Set<number>();
const demoApproved: number[] = [];
const demoAsked: SeerrRequest[] = [];

// Audiobooks approved here move from waiting to searching.
const demoBooksApproved = new Set<string>();
export async function demoApproveBook(id: string): Promise<void> {
  demoBooksApproved.add(id);
}

async function demoSeerrAct(id: number, action?: 'approve' | 'decline'): Promise<void> {
  demoDecided.add(id);
  if (action === 'approve') demoApproved.unshift(id);
}

function demoWaiting(): SeerrRequest[] {
  return demoRequests.filter((r) => !demoDecided.has(r.id)).map((r) => ({ ...r, href: tmdb(r.title, r.kind) }));
}

function demoComing(): SeerrRequest[] {
  const approved = demoApproved.map((id) => demoRequests.find((r) => r.id === id)).filter((r) => !!r);
  return [
    ...demoAsked,
    ...approved.map((r) => ({ ...r, href: tmdb(r.title, r.kind) })),
    { id: 36, kind: 'movie' as const, title: 'Weapons', year: 2025, by: 'Kit', at: Date.now() - 3 * 24 * H, is4k: false, art: poster('Weapons'), href: tmdb('Weapons', 'movie') },
    { id: 33, kind: 'tv' as const, title: 'Severance', year: 2022, by: 'Sam', at: Date.now() - 6 * 24 * H, seasons: [2], is4k: false, art: poster('Severance'), href: tmdb('Severance', 'tv') },
  ];
}

function demoSeerr(): SeerrData {
  const requests = demoWaiting();
  const coming = demoComing();
  return { pending: requests.length, processing: coming.length, requests, coming };
}

// What Find knows: a few already here, some asked for, some new.
const DEMO_FIND: (Omit<AskItem, 'state' | 'art' | 'href'> & { here?: 'here' | 'partial' })[] = [
  { key: 250307, kind: 'tv', title: 'The Pitt', year: 2025, overview: 'A day in a Pittsburgh emergency room, one hour per episode.' },
  { key: 111803, kind: 'tv', title: 'The White Lotus', year: 2021, overview: 'Guests and staff at a luxury resort over one week.' },
  { key: 136315, kind: 'tv', title: 'The Bear', year: 2022, here: 'partial' },
  { key: 100088, kind: 'tv', title: 'The Last of Us', year: 2023, here: 'here' },
  { key: 83867, kind: 'tv', title: 'Andor', year: 2022 },
  { key: 95396, kind: 'tv', title: 'Severance', year: 2022 },
  { key: 666277, kind: 'movie', title: 'Past Lives', year: 2023, overview: 'Two childhood friends from Seoul meet again, decades later, in New York.' },
  { key: 840430, kind: 'movie', title: 'The Holdovers', year: 2023, overview: 'A teacher spends Christmas at a New England boarding school with a student who has nowhere to go.' },
  { key: 792307, kind: 'movie', title: 'Poor Things', year: 2023 },
  { key: 1233413, kind: 'movie', title: 'Sinners', year: 2025 },
  { key: 1078605, kind: 'movie', title: 'Weapons', year: 2025 },
  { key: 872585, kind: 'movie', title: 'Oppenheimer', year: 2023, here: 'here' },
  { key: 693134, kind: 'movie', title: 'Dune: Part Two', year: 2024, here: 'here' },
];

function demoFindState(f: (typeof DEMO_FIND)[number]): AskItem['state'] {
  if (f.here) return f.here;
  if (demoComing().some((r) => r.title === f.title)) return 'coming';
  if (demoWaiting().some((r) => r.title === f.title)) return 'asked';
  return 'new';
}

/** The Requests page in demo mode: approving moves a request to Coming, asking adds one there. */
export const demoRequestsApi: Omit<SeerrClient, 'adapter'> = {
  act: demoSeerrAct,
  async list(which) {
    const items = which === 'waiting' ? demoWaiting() : demoComing();
    return { total: items.length, items };
  },
  async find(term) {
    const needle = term.toLowerCase();
    return DEMO_FIND.filter((f) => f.title.toLowerCase().includes(needle)).map(({ here: _, ...f }) => ({ ...f, state: demoFindState(DEMO_FIND.find((x) => x.key === f.key)!), art: poster(f.title), href: tmdb(f.title, f.kind) }) as AskItem);
  },
  async ask(kind, key) {
    const f = DEMO_FIND.find((x) => x.key === key && x.kind === kind);
    if (!f) throw new Error('Not found');
    if (demoFindState(f) !== 'new' && demoFindState(f) !== 'partial') throw new Error('Request for this media already exists.');
    demoAsked.unshift({ id: 900 + demoAsked.length, kind, title: f.title, year: f.year, by: 'You', at: Date.now(), is4k: false, art: poster(f.title), href: tmdb(f.title, kind), ...(kind === 'tv' ? { seasons: [1] } : {}) });
  },
};

// ---------- Ad blocking ----------

let demoDnsPausedUntil = 0;

export function demoDnsControl(id: string): ((minutes: number | null) => Promise<void>) | undefined {
  if (id !== 'pihole') return undefined;
  return async (minutes) => {
    demoDnsPausedUntil = minutes === null ? 0 : Date.now() + minutes * MINUTE;
  };
}

// ---------- Prowlarr and Bazarr ----------

// Six indexers: one Prowlarr has set aside after failures, one turned off.
const demoIndexerList = [
  { id: 1, name: '1337x', protocol: 'torrent', enabled: true, queries: 412, grabs: 38, failed: 3, responseMs: 840 },
  { id: 2, name: 'EZTV', protocol: 'torrent', enabled: true, queries: 380, grabs: 61, failed: 1, responseMs: 410 },
  { id: 3, name: 'NZBgeek', protocol: 'usenet', enabled: true, queries: 520, grabs: 94, failed: 0, responseMs: 290 },
  { id: 4, name: 'TorrentGalaxy', protocol: 'torrent', enabled: true, queries: 205, grabs: 7, failed: 41, responseMs: 2900 },
  { id: 5, name: 'DrunkenSlug', protocol: 'usenet', enabled: true, queries: 498, grabs: 52, failed: 2, responseMs: 350 },
  { id: 6, name: 'The Pirate Bay', protocol: 'torrent', enabled: false, queries: 12, grabs: 0, failed: 9, responseMs: 5200 },
] as const;
const demoIndexerOn = new Map<number, boolean>(demoIndexerList.map((i) => [i.id, i.enabled]));
const DEMO_DOWN = 'Unable to connect to indexer, check the log above the ValidationFailure for more details';

export const demoIndexers: IndexerControl = {
  async list() {
    const now = Date.now();
    return demoIndexerList.map((i) => ({
      ...i,
      enabled: demoIndexerOn.get(i.id)!,
      ...(i.id === 4 ? { failingUntil: now + 25 * MINUTE, failingSince: now - 3 * 60 * MINUTE } : {}),
    }));
  },
  async test(id) {
    await new Promise((r) => setTimeout(r, 600));
    if (id === 4 || id === 6) throw new Error(DEMO_DOWN);
  },
  async testAll() {
    await new Promise((r) => setTimeout(r, 1200));
    return demoIndexerList.filter((i) => demoIndexerOn.get(i.id)).map((i) => ({ id: i.id, name: i.name, ok: i.id !== 4, error: i.id === 4 ? DEMO_DOWN : undefined }));
  },
  async enable(id, on) {
    demoIndexerOn.set(id, on);
  },
};

const demoSubsFound = new Set<string>();
const en = { code: 'en', name: 'English' };
const DEMO_SUBS = {
  episodes: [
    { id: '11:1103', title: 'Severance', subtitle: '2x03 Who Is Alive?', missing: [en] },
    { id: '14:1401', title: 'The Bear', subtitle: '3x01 Tomorrow', missing: [en, { code: 'es', name: 'Spanish' }] },
    { id: '17:1705', title: 'Shōgun', subtitle: '1x05 Broken to the Fist', missing: [{ ...en, forced: true }] },
    { id: '19:1902', title: 'Slow Horses', subtitle: '4x02 Hello Goodbye', missing: [{ ...en, hi: true }] },
    { id: '21:2107', title: 'Andor', subtitle: '2x07 Messenger', missing: [en] },
  ],
  movies: [
    { id: '301', title: 'Dune: Part Two', missing: [{ code: 'es', name: 'Spanish' }] },
    { id: '302', title: 'Past Lives', missing: [en] },
    { id: '303', title: 'Perfect Days', missing: [en, { ...en, hi: true }] },
  ],
};

export const demoSubtitles: SubtitleControl = {
  async wanted(kind) {
    const items = DEMO_SUBS[kind].filter((i) => !demoSubsFound.has(`${kind}:${i.id}`));
    return { items, total: items.length };
  },
  async search(kind, item) {
    await new Promise((r) => setTimeout(r, 900));
    demoSubsFound.add(`${kind}:${item.id}`);
  },
  async searchAll() {},
};

// The query log: a few minutes of a household's devices, some blocked by the
// lists, one by your own list. Allow and Block move a domain between lists.
const DEMO_CLIENTS = ['Living room TV', 'Sam’s phone', 'Kitchen speaker', 'Office laptop', 'Doorbell', '192.168.1.48'];
const DEMO_ASKED = ['api.github.com', 'googleads.g.doubleclick.net', 'www.netflix.com', 'time.apple.com', 'scribe.logs.roku.com', 'connectivitycheck.gstatic.com', 'app-measurement.com', 'plex.direct', 'click.mailchimp.com', 'registry-1.docker.io', 'device-metrics-us.amazon.com', 'i.ytimg.com', 'metrics.icloud.com', 'api.weather.gov', 'graph.facebook.com', 'cdn.jsdelivr.net'];
const DEMO_ON_LISTS = new Set(['googleads.g.doubleclick.net', 'scribe.logs.roku.com', 'app-measurement.com', 'click.mailchimp.com', 'metrics.icloud.com', 'graph.facebook.com']);
const demoAllow = new Set(['click.mailchimp.com']);
const demoDeny = new Set(['device-metrics-us.amazon.com']);

export function demoDnsDomains(id: string): DnsDomains | undefined {
  if (id !== 'pihole') return undefined;
  return {
    async log({ search, blocked }) {
      const now = Date.now();
      const all: DnsQuery[] = Array.from({ length: 90 }, (_, i) => {
        const domain = DEMO_ASKED[(i * 7) % DEMO_ASKED.length];
        const by = demoDeny.has(domain) ? 'yours' : DEMO_ON_LISTS.has(domain) && !demoAllow.has(domain) ? 'list' : undefined;
        return { id: String(i), at: now - i * 6_500 - ((i * 37) % 5) * 1000, domain, client: DEMO_CLIENTS[(i * 5) % DEMO_CLIENTS.length], blocked: !!by, by };
      });
      return all.filter((q) => (!search || q.domain.includes(search)) && (!blocked || q.blocked));
    },
    async lists() {
      return { allow: [...demoAllow].sort(), deny: [...demoDeny].sort() };
    },
    async put(domain, on) {
      demoAllow.delete(domain);
      demoDeny.delete(domain);
      if (on === 'allow') demoAllow.add(domain);
      if (on === 'deny') demoDeny.add(domain);
    },
  };
}

function demoPihole(): DnsData {
  const paused = demoDnsPausedUntil > Date.now();
  const queries = 48_213 + Math.floor((Date.now() / 60_000) % 400);
  const blocked = Math.round(queries * 0.183);
  return { kind: 'pihole', queries, blocked, pct: Math.round((blocked / queries) * 1000) / 10, protecting: !paused, resumesAt: paused ? demoDnsPausedUntil : undefined, listSize: 912_406 };
}

// ---------- Uptime Kuma ----------

/** Monitors on a status page: one retrying after a blip, the rest steady. */
function demoKuma(): UptimeKumaData {
  const up = Array<KumaMonitor['beats'][number]>(30).fill('up');
  const m = (id: number, name: string, group: string, extra: Partial<KumaMonitor> = {}): KumaMonitor => ({
    id, name, group, status: 'up', ping: 20 + ((id * 37) % 90), uptime24: 100, beats: up, ...extra,
  });
  return {
    link: '#',
    monitors: [
      m(1, 'Router', 'Network', { ping: 2 }),
      m(2, 'Cloudflare tunnel', 'Network', { uptime24: 99.3, beats: [...up.slice(0, 18), 'down', 'down', ...up.slice(0, 10)] }),
      m(3, 'Home Assistant', 'House', { status: 'pending', msg: 'timeout of 48000ms exceeded', since: Date.now() - 3 * MINUTE, uptime24: 99.8, beats: [...up.slice(0, 28), 'pending', 'pending'] }),
      m(4, 'Plex', 'Media'),
      m(5, 'Jellyfin', 'Media'),
      m(6, 'Immich', 'Photos'),
      m(7, 'Nextcloud', 'Files', { uptime24: 99.9 }),
      m(8, 'Vaultwarden', 'Files'),
      m(9, 'Public website', 'Web', { ping: 140 }),
      m(10, 'Mail (IMAP)', 'Web'),
    ],
  };
}

// ---------- Home Assistant and the car ----------

const HA_DEMO: HaEntity[] = [
  { id: 'light.living_room', name: 'Living room', state: 'on', changedAt: Date.now() - 2 * H },
  { id: 'light.kitchen', name: 'Kitchen', state: 'off', changedAt: Date.now() - 40 * 60_000 },
  { id: 'light.porch', name: 'Porch', state: 'on', changedAt: Date.now() - 3 * H },
  { id: 'switch.coffee_maker', name: 'Coffee maker', state: 'off', changedAt: Date.now() - 9 * H },
  { id: 'fan.bedroom', name: 'Bedroom fan', state: 'off', changedAt: Date.now() - 11 * H },
  { id: 'input_boolean.guest_mode', name: 'Guest mode', state: 'off', changedAt: Date.now() - 4 * D },
  { id: 'automation.night_lights', name: 'Night lights', state: 'on', changedAt: Date.now() - 6 * D },
  { id: 'scene.movie_night', name: 'Movie night', state: 'scening', changedAt: Date.now() - D },
  { id: 'script.goodnight', name: 'Goodnight', state: 'off', changedAt: Date.now() - 20 * H },
  { id: 'sensor.living_room_temperature', name: 'Living room', state: '71.2', unit: '°F', deviceClass: 'temperature', changedAt: Date.now() - 5 * 60_000 },
  { id: 'sensor.outside_temperature', name: 'Outside', state: '67.1', unit: '°F', deviceClass: 'temperature', changedAt: Date.now() - 4 * 60_000 },
  { id: 'sensor.office_temperature', name: 'Office', state: '75.4', unit: '°F', deviceClass: 'temperature', changedAt: Date.now() - 3 * 60_000 },
  { id: 'sensor.kid_room_temperature', name: 'Kid room', state: '71.4', unit: '°F', deviceClass: 'temperature', changedAt: Date.now() - 6 * 60_000 },
  { id: 'sensor.outdoor_humidity', name: 'Outside humidity', state: '58', unit: '%', deviceClass: 'humidity', changedAt: Date.now() - 9 * 60_000 },
  { id: 'sensor.house_power', name: 'House power', state: '1.84', unit: 'kW', deviceClass: 'power', changedAt: Date.now() - 60_000 },
  { id: 'sensor.washer_status', name: 'Washer', state: 'Rinse', changedAt: Date.now() - 22 * 60_000 },
  { id: 'binary_sensor.front_door', name: 'Front door', state: 'off', deviceClass: 'door', changedAt: Date.now() - 2 * H },
  { id: 'binary_sensor.back_door', name: 'Back door', state: 'on', deviceClass: 'door', changedAt: Date.now() - 6 * 60_000 },
  { id: 'lock.front_door', name: 'Front door lock', state: 'locked', changedAt: Date.now() - 2 * H },
  { id: 'cover.garage_door', name: 'Garage door', state: 'closed', deviceClass: 'garage', changedAt: Date.now() - 5 * H },
  { id: 'cover.living_room_blinds', name: 'Living room blinds', state: 'open', deviceClass: 'blind', changedAt: Date.now() - 3 * H, attrs: { position: 83 } },
  { id: 'cover.office_shade', name: 'Office shade', state: 'open', deviceClass: 'shade', changedAt: Date.now() - 5 * H, attrs: { position: 23 } },
  { id: 'cover.bedroom_curtains', name: 'Bedroom curtains', state: 'closed', deviceClass: 'curtain', changedAt: Date.now() - 9 * H, attrs: { position: 0 } },
  { id: 'climate.thermostat', name: 'Thermostat', state: 'cool', changedAt: Date.now() - 2 * H, attrs: { current: 72, target: 73, min: 50, max: 90, step: 1, action: 'idle' } },
  { id: 'person.sam', name: 'Sam', state: 'home', changedAt: Date.now() - 7 * H },
  { id: 'person.alex', name: 'Alex', state: 'home', changedAt: Date.now() - 3 * H },
  { id: 'person.jo', name: 'Jo', state: 'School', changedAt: Date.now() - 5 * H },
  { id: 'person.riley', name: 'Riley', state: 'not_home', changedAt: Date.now() - 40 * 60_000 },
  { id: 'todo.shopping_list', name: 'Shopping list', state: '5', changedAt: Date.now() - 30 * 60_000 },
  { id: 'todo.chores', name: 'Chores', state: '3', changedAt: Date.now() - 2 * H },
];
const haState = new Map(HA_DEMO.map((e) => [e.id, { ...e }]));

export const demoHaList = (): HaEntity[] => [...haState.values()];

export function demoHaAction(id: string, action: string, extra: Record<string, number> = {}): void {
  const e = haState.get(id);
  if (!e) throw new Error('No such entity');
  if (action === 'toggle') e.state = e.state === 'on' ? 'off' : 'on';
  if (action === 'set' && extra.temperature != null) e.attrs = { ...e.attrs, target: extra.temperature };
  if (action === 'open' || action === 'close') {
    e.attrs = { ...e.attrs, position: action === 'open' ? 100 : 0 };
    e.state = action === 'open' ? 'open' : 'closed';
  }
  e.changedAt = Date.now();
}

/** A day of each room: outside swings with the sun, the office warms through the workday. */
export function demoHaHistory(ids: string[]): Record<string, [number, number][]> {
  const now = Date.now();
  const out: Record<string, [number, number][]> = {};
  for (const id of ids) {
    const base = Number(haState.get(id)?.state ?? 70);
    const points: [number, number][] = [];
    for (let t = now - 24 * H; t <= now; t += 15 * 60_000) {
      const hour = new Date(t).getHours() + new Date(t).getMinutes() / 60;
      const sun = Math.sin(((hour - 9) / 24) * 2 * Math.PI);
      const swing = id.includes('outside') ? 9 * sun : id.includes('office') ? (hour >= 8 && hour <= 18 ? 3 : -1) : 1.5 * sun;
      points.push([t, Math.round((base + swing - (id.includes('outside') ? 3 : 0) + (Math.random() - 0.5) * 0.6) * 10) / 10]);
    }
    out[id] = points;
  }
  return out;
}

const todos = new Map<string, TodoItem[]>([
  [
    'todo.shopping_list',
    ['Milk', 'Eggs', 'Coffee beans', 'Bananas', 'Dish soap'].map((summary, i) => ({ uid: `s${i}`, summary, done: false })).concat([{ uid: 's9', summary: 'Bread', done: true }]),
  ],
  ['todo.chores', ['Take out the recycling', 'Water the plants', 'Change the furnace filter'].map((summary, i) => ({ uid: `c${i}`, summary, done: false }))],
]);

export const demoTodo = (id: string): TodoItem[] => todos.get(id) ?? [];

export function demoTodoChange(id: string, change: { add?: string; done?: string; undo?: string }): void {
  const list = todos.get(id) ?? [];
  if (change.add) list.unshift({ uid: `n${Date.now()}`, summary: change.add, done: false });
  for (const i of list) {
    if (i.uid === change.done) i.done = true;
    if (i.uid === change.undo) i.done = false;
  }
  todos.set(id, list);
  // Home Assistant's own count of what's left, as the real entity reports it.
  const e = haState.get(id);
  if (e) e.state = String(list.filter((i) => !i.done).length);
}

/** The demo pins the board's Home Assistant entities, like the real adapter. */
function demoHa(pinned: () => Set<string>): HomeAssistantData {
  const want = pinned();
  return { total: 412, entities: [...haState.values()].filter((e) => want.has(e.id)), printers: [demoPrinter()] };
}

/** A P1S partway through a three-hour print, one more layer every few minutes. */
function demoPrinter(): Printer {
  const total = 180;
  const done = 110 + ((Date.now() / 60_000) % 60);
  const progress = Math.round((done / total) * 100);
  return {
    id: 'p1s_demo',
    name: 'Bambu Lab P1S',
    online: true,
    status: 'running',
    stage: 'printing',
    task: 'Cable clips',
    progress,
    minutesLeft: Math.round(total - done),
    layer: Math.round((progress / 100) * 240),
    layers: 240,
    nozzle: { now: 428, target: 428, unit: '°F' },
    bed: { now: 131, target: 131, unit: '°F' },
    error: false,
    cover: '/api/img/ha-printer?id=demo',
    trays: [
      { name: 'Bambu PLA Basic', color: '#161616', active: false },
      { name: 'Bambu PLA Basic', color: '#00ae42', active: true },
      { name: 'Bambu PLA Basic', color: '#f5f5f0', active: false },
      { name: 'Bambu PLA Matte', color: '#ff6a13', active: false },
    ],
    since: Date.now() - Math.round(done) * 60_000,
  };
}

/** The demo print's preview: a row of cable clips on a build plate. */
export const DEMO_PRINT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><rect width="300" height="300" fill="#2a2d31"/><path d="M40 210 150 260 260 210 150 160Z" fill="#3c4046"/>${[0, 1, 2]
  .map((i) => `<g transform="translate(${95 + i * 55} ${150 + i * 18})"><path d="M-22 10v-24a22 22 0 0 1 44 0v24h-11v-24a11 11 0 0 0-22 0v24Z" fill="#00ae42"/><path d="M-22 10h11v8h-11zM11 10h11v8h-11z" fill="#008a35"/></g>`)
  .join('')}</svg>`;

/** What the demo car has been asked to do since the server started. */
const demoCarNow: Partial<Car> = {};

/** The demo car does as it's told, after a moment, as a real one would. */
export async function demoCarCommand(cmd: CarCommand, percent?: number): Promise<void> {
  await new Promise((r) => setTimeout(r, 1200));
  const open = { fl: false, fr: false, rl: false, rr: false, frunk: false, trunk: false, ...demoCarNow.open };
  const set: Partial<Car> = {
    lock: { locked: true },
    unlock: { locked: false },
    frunk: { open: { ...open, frunk: true } },
    trunk: { open: { ...open, trunk: !open.trunk } },
    'port-open': { portOpen: true },
    'port-close': { portOpen: false },
    'charge-start': { charging: 'Charging' },
    'charge-stop': { charging: 'Stopped' },
    'climate-on': { climateOn: true },
    'climate-off': { climateOn: false },
    'sentry-on': { sentry: true },
    'sentry-off': { sentry: false },
    limit: percent != null ? { limit: percent } : {},
    flash: {},
    honk: {},
  }[cmd];
  Object.assign(demoCarNow, set);
}

function demoCar(): CarData {
  const car = demoCarBase();
  const now = { ...car, ...demoCarNow };
  // Stopped charging: no power flowing, no time to full.
  if (now.charging !== 'Charging') Object.assign(now, { chargeKw: undefined, volts: undefined, amps: undefined, minutesToFull: undefined });
  return { cars: [now] };
}

function demoCarBase(): Car {
  return (
      {
        vin: 'DEMO',
        name: 'sudo ./drive',
        battery: Math.min(90, 72 + Math.floor((Date.now() / 600_000) % 18)),
        rangeMi: 231,
        charging: 'Charging',
        minutesToFull: 85,
        chargeKw: 11,
        limit: 90,
        insideC: 19,
        outsideC: 14,
        climateOn: false,
        locked: true,
        sentry: false,
        odometerMi: 23418,
        driving: false,
        asleep: false,
        updatedAt: Date.now() - 4 * 60_000,
        setC: 21,
        tires: { fl: 2.9, fr: 2.9, rl: 2.86, rr: 2.62 },
        model: 'Model 3',
        art: 'model3-2017',
        trim: '50',
        usable: 72,
        addedKwh: 12.4,
        volts: 240,
        amps: 46,
        cable: true,
        portOpen: true,
        open: { fl: false, fr: false, rl: false, rr: false, frunk: false, trunk: false },
        parked: 'Home',
        // A week of errands and a commute, newest first: hours ago, miles, kWh, minutes.
        drives: (
          [
            [3, 12.4, 3.1, 24],
            [7, 11.8, 2.9, 22],
            [27, 4.2, 1.2, 11],
            [31, 4.4, 1.1, 12],
            [52, 23.6, 5.6, 34],
            [75, 12.1, 3.0, 23],
            [79, 12.3, 3.2, 25],
            [122, 61.5, 15.1, 58],
          ] as const
        ).map(([h, mi, kwh, min]) => ({ start: Date.now() - h * 3_600_000 - min * 60_000, end: Date.now() - h * 3_600_000, mi, kwh })),
      }
  );
}

/** Demo pause and resume: flips a flag the demo clients read. */
const demoPaused = new Set<DownloadClientId>();
export function demoDownloadControl(id: DownloadClientId): ((action: 'pause' | 'resume') => Promise<void>) | undefined {
  if (id !== 'qbit' && id !== 'sabnzbd') return undefined;
  return async (action) => {
    if (action === 'pause') demoPaused.add(id);
    else demoPaused.delete(id);
  };
}

function demoSab(): QbitData {
  const paused = demoPaused.has('sabnzbd');
  const rate = paused ? 0 : jitter(61e6, 8e6);
  return {
    kind: 'usenet',
    paused,
    down: rate,
    up: 0,
    downloading: 2,
    seeding: 0,
    stalled: 0,
    errored: [],
    active: [
      // Progress and time left run off one clock, so they agree.
      { name: 'Silo.S02E10.2160p.ATVP.WEB-DL', progress: (Date.now() / 1000 / 300) % 1, speed: rate, etaSec: paused ? -1 : Math.round((1 - ((Date.now() / 1000 / 300) % 1)) * 300) },
      { name: 'Andor.S02E08.1080p.DSNP.WEB-DL', progress: 0, speed: 0, etaSec: -1 },
    ],
  };
}

/** Demo torrents paused or removed one at a time, and the alternative speed limits. */
const demoItemPaused = new Set<string>();
/** The Bear's progress when it was paused, so it holds still instead of running on. */
let bearHeld: number | null = null;
const bearNow = () => (Date.now() / 1000 / 600) % 1;
const demoItemRemoved = new Set<string>();
let demoTurtle = false;
export function demoItemControl(id: DownloadClientId): ((item: string, action: 'pause' | 'resume' | 'remove') => Promise<void>) | undefined {
  if (id !== 'qbit') return undefined;
  return async (item, action) => {
    if (action === 'remove') demoItemRemoved.add(item);
    else if (action === 'pause') {
      demoItemPaused.add(item);
      if (item === 'a1b2') bearHeld = bearNow();
    } else {
      demoItemPaused.delete(item);
      if (item === 'a1b2') bearHeld = null;
    }
  };
}
export function demoAltSpeed(id: DownloadClientId): (() => Promise<void>) | undefined {
  return id === 'qbit' ? async () => void (demoTurtle = !demoTurtle) : undefined;
}
/** Demo Sonarr and Radarr: a retried download leaves the queue; searches are accepted. */
const demoRetried = new Set<number>();
export function demoArrControl(): { retry(id: number): Promise<void>; searchMissing(): Promise<void>; search(id: number): Promise<void> } {
  return { retry: async (id) => void demoRetried.add(id), searchMissing: async () => {}, search: async () => {} };
}

function demoQbit(): QbitData {
  const paused = demoPaused.has('qbit');
  const slow = demoTurtle ? 0.15 : 1;
  const run = (hash: string) => !paused && !demoItemPaused.has(hash);
  const s1 = run('a1b2') ? jitter(28e6, 6e6) * slow : 0;
  const s2 = run('c3d4') ? jitter(9e6, 3e6) * slow : 0;
  const items: QueueItem[] = [
    { id: 'a1b2', name: 'The.Bear.S04E04.1080p.WEB.h264', progress: bearHeld ?? bearNow(), speed: s1, etaSec: s1 ? Math.round((1 - bearNow()) * 600) : -1, state: run('a1b2') ? 'downloading' : 'paused' },
    { id: 'c3d4', name: 'One.Battle.After.Another.2025.2160p.WEB-DL', progress: 0.37, speed: s2, etaSec: s2 ? 2900 : -1, state: run('c3d4') ? 'downloading' : 'paused' },
    { id: 'e5f6', name: 'Slow.Horses.S05E02.1080p.ATVP.WEB-DL', progress: 0.62, speed: 0, etaSec: -1, state: demoItemPaused.has('e5f6') ? 'paused' : 'stalled' },
  ].filter((i) => !demoItemRemoved.has(i.id)) as QueueItem[];
  return {
    items,
    altSpeed: demoTurtle,
    kind: 'torrent',
    paused,
    down: s1 + s2,
    up: jitter(2.4e6, 0.8e6),
    downloading: items.filter((i) => i.state === 'downloading').length,
    seeding: paused ? 0 : 41,
    stalled: 1,
    errored: [],
    active: items.filter((i) => i.state === 'downloading').map(({ name, progress, speed, etaSec }) => ({ name, progress, speed, etaSec })),
  };
}

const GB = 1024 ** 3;
const DAY = 86_400_000;
/** Torrents that sit still in the demo: seeding, finished, failing. */
const DEMO_TORRENTS: DownloadEntry[] = [
  { id: 'f101', name: 'Severance.S02.1080p.ATVP.WEB-DL', state: 'seeding', progress: 1, size: 38.2 * GB, done: 38.2 * GB, down: 0, up: 1.1e6, etaSec: -1, ratio: 1.84, category: 'tv-sonarr', added: Date.now() - 12 * DAY, tracker: 'torrentleech.org' },
  { id: 'f102', name: 'Dune.Part.Two.2024.2160p.UHD.BluRay.REMUX', state: 'seeding', progress: 1, size: 71.4 * GB, done: 71.4 * GB, down: 0, up: 0.6e6, etaSec: -1, ratio: 0.93, category: 'radarr', added: Date.now() - 5 * DAY, tracker: 'passthepopcorn.me' },
  { id: 'f103', name: 'Andor.S02E07.1080p.DSNP.WEB-DL', state: 'done', progress: 1, size: 3.1 * GB, done: 3.1 * GB, down: 0, up: 0, etaSec: -1, ratio: 2.4, category: 'tv-sonarr', added: Date.now() - 2 * DAY, tracker: 'torrentleech.org' },
  { id: 'f104', name: 'ubuntu-24.04.2-desktop-amd64.iso', state: 'seeding', progress: 1, size: 5.9 * GB, done: 5.9 * GB, down: 0, up: 0.2e6, etaSec: -1, ratio: 6.1, added: Date.now() - 40 * DAY, tracker: 'ubuntu.com' },
  { id: 'f105', name: 'Shogun.S01E05.2160p.HULU.WEB-DL', state: 'errored', progress: 0.81, size: 9.6 * GB, done: 7.8 * GB, down: 0, up: 0, etaSec: -1, ratio: 0.1, category: 'tv-sonarr', added: Date.now() - 1 * DAY, tracker: 'torrentleech.org', error: 'Files missing from /downloads/tv' },
];
const DEMO_SAB_DONE: DownloadEntry[] = [
  { id: 'SABnzbd_nzo_h1', name: 'The.Last.of.Us.S02E07.2160p.MAX.WEB-DL', state: 'done', progress: 1, size: 8.4 * GB, done: 8.4 * GB, down: 0, up: 0, etaSec: -1, category: 'tv', added: Date.now() - 3 * 3600_000, history: true },
  { id: 'SABnzbd_nzo_h2', name: 'Paddington.in.Peru.2024.1080p.BluRay', state: 'errored', progress: 1, size: 12.1 * GB, done: 12.1 * GB, down: 0, up: 0, etaSec: -1, category: 'movies', added: Date.now() - 9 * 3600_000, error: 'Repair failed, not enough repair blocks', history: true },
];
const demoGone = new Set<string>();
const demoHeld = new Set<string>();
const demoAdded: (DownloadEntry & { client: DownloadClientId })[] = [];

/** The demo's Downloads page: the widget's live torrents and jobs, with finished and failed ones around them. */
// A torrent opened up: a season pack has its episodes and a sample, a film
// its video and subtitles. Priorities, limits and categories stick.
const demoPrio = new Map<string, Map<number, FilePriority>>();
const demoLimits = new Map<string, { down: number; up: number }>();
const demoCategory = new Map<string, string>();
const DEMO_CATEGORIES = ['movies', 'music', 'radarr', 'tv-sonarr'];

function demoFiles(e: DownloadEntry): TorrentFile[] {
  const base = e.name.replace(/\.(mkv|mp4)$/i, '');
  const pack = /S\d\d(?!E)/i.test(e.name) || e.size > 20 * GB;
  const list: [string, number][] = pack
    ? [...Array.from({ length: 8 }, (_, i): [string, number] => [`${base}.E0${i + 1}.mkv`, e.size * 0.12]), [`${base}.sample.mkv`, e.size * 0.02], [`${base}.nfo`, 4_000]]
    : [[`${base}.mkv`, e.size * 0.995], [`${base}.en.srt`, 90_000], [`${base}.nfo`, 3_000]];
  const set = demoPrio.get(e.id);
  return list.map(([name, size], index) => {
    const priority = set?.get(index) ?? (/sample/i.test(name) || /\.nfo$/i.test(name) ? 'skip' : 'normal');
    // Earlier files fill first, the way most clients fetch them.
    const progress = priority === 'skip' ? 0 : Math.max(0, Math.min(1, e.progress * list.length - index * 0.6));
    return { index, name, size: Math.round(size), progress, priority };
  });
}

export function demoManager(id: DownloadClientId): DownloadManager | undefined {
  if (id !== 'qbit' && id !== 'sabnzbd') return undefined;
  const mine = () => demoAdded.filter((a) => a.client === id && !demoGone.has(a.id)).map(({ client: _, ...e }) => ({ ...e, state: demoHeld.has(e.id) ? ('paused' as const) : e.state }));
  const fixed = (list: DownloadEntry[]) =>
    list.filter((e) => !demoGone.has(e.id)).map((e) => (demoHeld.has(e.id) ? { ...e, state: (e.progress >= 1 ? 'done' : 'paused') as DownloadState, up: 0 } : e));
  return {
    async list() {
      if (id === 'qbit') {
        const q = demoQbit();
        const live: DownloadEntry[] = (q.items ?? []).map((i) => {
          const size = i.id === 'c3d4' ? 58.3 * GB : i.id === 'a1b2' ? 2.8 * GB : 4.2 * GB;
          return { id: i.id, name: i.name, state: i.state, progress: i.progress, size, done: size * i.progress, down: i.speed, up: i.speed ? i.speed / 9 : 0, etaSec: i.etaSec, ratio: 0.02, category: i.id === 'c3d4' ? 'radarr' : 'tv-sonarr', added: Date.now() - 40 * 60_000, tracker: 'torrentleech.org' };
        });
        const entries = [...live, ...mine(), ...fixed(DEMO_TORRENTS)].map((e) => (demoCategory.has(e.id) ? { ...e, category: demoCategory.get(e.id) || undefined } : e));
        return { kind: 'torrent', entries };
      }
      const s = demoSab();
      const queue: DownloadEntry[] = s.active.map((a, i) => {
        const nid = `SABnzbd_nzo_q${i}`;
        const size = (i ? 2.9 : 9.8) * GB;
        const held = s.paused || demoHeld.has(nid);
        return { id: nid, name: a.name, state: held ? 'paused' : a.speed ? 'downloading' : 'queued', progress: a.progress, size, done: size * a.progress, down: held ? 0 : a.speed, up: 0, etaSec: held ? -1 : a.etaSec, category: 'tv' };
      });
      return { kind: 'usenet', entries: [...queue.filter((e) => !demoGone.has(e.id)), ...mine(), ...fixed(DEMO_SAB_DONE)] };
    },
    async act(entry, action) {
      // qBittorrent's live three go through the widget's controls, so both show the same thing.
      if (id === 'qbit' && ['a1b2', 'c3d4', 'e5f6'].includes(entry.id)) return demoItemControl('qbit')!(entry.id, action === 'delete' ? 'remove' : action);
      if (action === 'pause') demoHeld.add(entry.id);
      else if (action === 'resume') demoHeld.delete(entry.id);
      else demoGone.add(entry.id);
    },
    async add(what) {
      const name = 'file' in what ? what.file.name.replace(/\.(torrent|nzb)$/i, '') : (/[?&]dn=([^&]+)/.exec(what.url)?.[1] ? decodeURIComponent(/[?&]dn=([^&]+)/.exec(what.url)![1].replace(/\+/g, ' ')) : what.url.split('/').pop() || 'New download');
      demoAdded.unshift({ client: id, id: `new${demoAdded.length + 1}`, name, state: 'queued', progress: 0, size: 0, done: 0, down: 0, up: 0, etaSec: -1, added: Date.now() });
    },
    ...(id === 'qbit'
      ? {
          async detail(e: DownloadEntry): Promise<TorrentDetail> {
            return { files: demoFiles(e), limits: demoLimits.get(e.id) ?? { down: 0, up: 0 }, category: e.category ?? '', categories: DEMO_CATEGORIES };
          },
          async change(e: DownloadEntry, change: TorrentChange) {
            if ('files' in change) {
              const set = demoPrio.get(e.id) ?? new Map<number, FilePriority>();
              for (const f of change.files) set.set(f, change.priority);
              demoPrio.set(e.id, set);
            } else if ('category' in change) demoCategory.set(e.id, change.category);
            else demoLimits.set(e.id, change.limits);
          },
        }
      : {}),
  };
}

function demo<T>(id: Adapter['id'], label: string, intervalMs: number, make: () => T): Adapter<T> {
  return { id, label, intervalMs, fetch: async () => make() };
}

const demoPower = new Map<number, boolean>();

/** A demo guest changes state when asked, so the buttons visibly work. */
export function demoProxmoxAct(vmid: number, action: 'start' | 'shutdown' | 'reboot'): void {
  if (action !== 'reboot') demoPower.set(vmid, action === 'start');
}

function withPower(d: ProxmoxData): ProxmoxData {
  return { ...d, guests: d.guests.map((g) => (demoPower.has(g.vmid) ? { ...g, running: demoPower.get(g.vmid)!, cpu: demoPower.get(g.vmid) ? g.cpu || 0.02 : 0, mem: demoPower.get(g.vmid) ? g.mem || g.maxmem / 3 : 0, uptime: demoPower.get(g.vmid) ? g.uptime || 60 : 0 } : g)) };
}

export function demoAdapters(): Adapter[] {
  return [
    demo<DockerData>('docker', 'Docker', 10 * SECOND, () => ({ containers: demoContainers(), hosts: [{ name: 'pi', ok: true, count: DEMO_PI.length }] })),
    demo<SystemData>('system', 'System', 5 * SECOND, () => ({
      cpuPct: jitter(14, 6),
      load: [jitter(1.6, 0.4), 1.4, 1.2],
      cores: 12,
      uptimeSec: 19 * 86400 + 4 * 3600,
      pool: { path: '/mnt/sourpatchnas', usedPct: 87.2, usedBytes: 34.9e12, totalBytes: 40e12 },
      mem: demoMem(),
    })),
    demo<StatsData>('stats', 'Container stats', 15 * SECOND, () => demoStats(demoContainers())),
    demo<TruenasData>('truenas', 'TrueNAS', MINUTE, demoTruenas),
    demo<ChecksData>('checks', 'Service checks', MINUTE, () => demoChecks(demoCatalog)),
    demo<BackupsData>('backups', 'Backups', 5 * MINUTE, demoBackups),
    demo<WeatherData>('weather', 'Weather', 15 * MINUTE, () => {
      const h0 = new Date();
      h0.setMinutes(0, 0, 0);
      const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
      return {
        label: 'Riverside',
        // Now matches the hourly line's first point.
        tempNow: Math.round(17 + 6 * Math.sin(((new Date().getHours() - 9) / 24) * 2 * Math.PI)),
        codeNow: 1,
        feelsNow: Math.round(17 + 6 * Math.sin(((new Date().getHours() - 9) / 24) * 2 * Math.PI)) - 1,
        windNow: 14,
        humidityNow: 58,
        windDirNow: 225,
        dewNow: 9,
        cloudNow: 30,
        pressureNow: 1016,
        lat: 33.95,
        lon: -117.4,
        elevation: 252,
        isDay: true,
        hours: Array.from({ length: 24 }, (_, i) => {
          const t = new Date(h0.getTime() + i * 3_600_000);
          const hr = t.getHours();
          return {
            time: local(t),
            temp: Math.round(17 + 6 * Math.sin(((hr - 9) / 24) * 2 * Math.PI)),
            code: hr >= 18 && hr <= 21 ? 61 : hr >= 6 && hr <= 18 ? 1 : 0,
            precipPct: hr >= 17 && hr <= 22 ? [20, 45, 60, 55, 35, 15][hr - 17] : 0,
          };
        }),
        days: [0, 1, 2, 3, 4, 5, 6].map((i) => ({
          date: dayAt(i, 12).slice(0, 10),
          high: [23, 22, 19, 21, 25, 24, 18][i],
          low: [11, 13, 9, 8, 12, 14, 7][i],
          code: [1, 3, 61, 0, 2, 95, 3][i],
          precipPct: [0, 10, 70, 0, 5, 80, 20][i],
          sunrise: `${dayAt(i, 12).slice(0, 10)}T07:${String(14 + i).padStart(2, '0')}`,
          sunset: `${dayAt(i, 12).slice(0, 10)}T17:${String(32 - i).padStart(2, '0')}`,
          uvMax: [5, 4, 2, 6, 6, 3, 4][i],
          windMax: [18, 22, 30, 12, 15, 41, 20][i],
        })),
        alerts: [{ event: 'Wind Advisory', headline: `Wind Advisory until ${new Date(dayAt(1, 19)).toLocaleDateString('en-US', { weekday: 'long' })} evening: gusts up to 45 mph`, severity: 'Moderate', until: dayAt(1, 19) }],
      };
    }),
    demo<ArrData>('sonarr', 'Sonarr', 5 * MINUTE, () => ({
      upcoming: sonarrUpcoming(),
      queueTotal: 3,
      queue: [
        { id: 101, title: 'The.Bear.S04E04.1080p.WEB.h264', progress: (Date.now() / 1000 / 600) % 1, state: 'downloading' as const },
        { id: 102, title: 'Silo.S02E10.2160p.ATVP.WEB-DL', progress: 0.8, state: 'downloading' as const },
        { id: 103, title: 'Slow.Horses.S05E02.1080p.ATVP.WEB-DL', progress: 0.62, state: 'queued' as const },
      ],
      problems: [],
      health: [],
    })),
    demo<ArrData>('radarr', 'Radarr', 5 * MINUTE, () => ({
      upcoming: radarrUpcoming(),
      queueTotal: demoRetried.has(201) ? 1 : 2,
      queue: [
        { id: 201, title: 'One.Battle.After.Another.2025.2160p.WEB-DL', progress: 1, state: 'warning' as const, message: 'No files found are eligible for import' },
        { id: 202, title: 'Sinners.2025.1080p.WEB-DL', progress: 0.12, state: 'downloading' as const },
      ].filter((q) => !demoRetried.has(q.id)),
      problems: demoRetried.has(201) ? [] : [{ title: 'One.Battle.After.Another.2025.2160p.WEB-DL', message: 'No files found are eligible for import' }],
      health: [],
    })),
    demo<TraktData>('trakt', 'Trakt', 30 * MINUTE, () => ({ upcoming: traktUpcoming() })),
    demo<TautulliData>('tautulli', 'Plex', 15 * SECOND, demoPlex),
    demo<MediaServerData>('jellyfin', 'Jellyfin', 15 * SECOND, demoJellyfin),
    demo<QbitData>('qbit', 'qBittorrent', 5 * SECOND, demoQbit),
    demo<QbitData>('sabnzbd', 'SABnzbd', 5 * SECOND, demoSab),
    demo<HomeAssistantData>('homeassistant', 'Home Assistant', 15 * SECOND, () => demoHa(pinnedAnywhere)),
    demo<CarData>('tessie', 'Tesla', 2 * MINUTE, demoCar),
    demo<UptimeKumaData>('uptimekuma', 'Uptime Kuma', 30 * SECOND, demoKuma),
    demo<DnsData>('pihole', 'Pi-hole', 30 * SECOND, demoPihole),
    demo<SpeedData>('speedtest', 'Speedtest Tracker', 5 * MINUTE, demoSpeed),
    demo<NasSystem>('unraid', 'Unraid', MINUTE, () => {
      const T = 1e12;
      return {
        platform: 'Unraid',
        name: 'tower',
        webUrl: 'http://tower.local',
        volumes: [
          { name: 'Array', used: 31.2 * T, total: 48 * T },
          { name: 'cache', used: 0.42 * T, total: 1 * T },
        ],
        disks: [
          { name: 'parity', role: 'parity', status: 'ok', tempC: 34, solid: false },
          { name: 'disk1', role: 'data', status: 'ok', tempC: 36 },
          { name: 'disk2', role: 'data', status: 'ok', tempC: 37 },
          { name: 'disk3', role: 'data', status: 'ok' },
          { name: 'disk4', role: 'data', status: 'ok', tempC: 38 },
          { name: 'cache', role: 'cache', status: 'ok', tempC: 56, solid: true },
        ],
      };
    }),
    demo<MonitorData>('netdata', 'Netdata', 30 * SECOND, () => ({ alerts: [], webUrl: 'http://netdata.local:19999' })),
    demo<PaperlessData>('paperless', 'Paperless-ngx', 5 * MINUTE, () => ({ total: 4_382, inbox: 7, webUrl: 'http://paperless.local' })),
    demo<ArrData>('prowlarr', 'Prowlarr', 2 * MINUTE, () => ({ upcoming: [], queueTotal: 0, problems: [], health: [{ level: 'warning', message: 'Indexers unavailable: The Pirate Bay' }] })),
    demo<ArrData>('lidarr', 'Lidarr', 2 * MINUTE, () => ({ upcoming: [], queueTotal: 3, problems: [], health: [] })),
    demo<MinerData>('bitaxe', 'BitAxe', 30 * SECOND, () => ({
      miners: [
        { url: 'http://192.168.1.50', name: 'bitaxe-gamma', model: 'Gamma', version: 'v2.6.1', ok: true, hashGh: 1210 + Math.round((Math.random() - 0.5) * 60), tempC: 58.4, vrTempC: 49, powerW: 17.8, fanPct: 64, bestDiff: '4.29G', accepted: 18_402, rejected: 12, uptimeSec: 9 * 86_400 },
        { url: 'http://192.168.1.51', name: 'nerdqaxe', model: 'NerdQAxe++', version: 'v1.0.30', ok: true, hashGh: 4720 + Math.round((Math.random() - 0.5) * 140), tempC: 66.1, vrTempC: 61, powerW: 76.5, fanPct: 88, bestDiff: '12.7G', accepted: 51_337, rejected: 41, uptimeSec: 3 * 86_400 },
      ],
    })),
    demo<GiteaData>('gitea', 'Gitea', 2 * MINUTE, () => ({ unread: 2, repos: 37, webUrl: 'http://git.local' })),
    demo<ArrData>('bazarr', 'Bazarr', 5 * MINUTE, () => ({ upcoming: [], queueTotal: 23, problems: [], health: [] })),
    demo<NextcloudData>('nextcloud', 'Nextcloud', 5 * MINUTE, () => ({ version: '30.0.2', files: 128_403, users: 4, activeToday: 2, appUpdates: 0, webUrl: 'http://nextcloud.local' })),
    demo<ListeningData>('navidrome', 'Navidrome', 20 * SECOND, () => ({
      streams: [{ user: 'Jo', title: 'Nights', subtitle: 'Frank Ocean, Blonde', progress: -1, durationSec: 307, state: 'playing', transcode: false }],
      albums: [
        { title: 'Blonde', artist: 'Frank Ocean', at: Date.now() - 0.2 * H },
        { title: 'In Rainbows', artist: 'Radiohead', at: Date.now() - 20 * H },
        { title: 'Carrie & Lowell', artist: 'Sufjan Stevens', at: Date.now() - 2 * D },
      ],
    })),
    demo<BooksData>('books', 'Hardcover', 30 * MINUTE, () => ({
      source: 'Hardcover',
      webUrl: 'https://hardcover.app',
      // Covers from Open Library, by ISBN.
      books: [
        { title: 'Project Hail Mary', author: 'Andy Weir', cover: 'https://covers.openlibrary.org/b/isbn/9780593135204-M.jpg' },
        { title: 'Piranesi', author: 'Susanna Clarke', cover: 'https://covers.openlibrary.org/b/isbn/9781635575637-M.jpg' },
        { title: 'The Wind-Up Bird Chronicle', author: 'Haruki Murakami', cover: 'https://covers.openlibrary.org/b/isbn/9780679775430-M.jpg' },
      ],
    })),
    demo<BooksData>('kavita', 'Kavita', 30 * MINUTE, () => ({
      source: 'Kavita',
      webUrl: 'http://kavita.local',
      books: [
        { title: 'Saga, Volume One', author: 'Brian K. Vaughan', progress: 0.42, cover: 'https://covers.openlibrary.org/b/isbn/9781607066019-M.jpg' },
        { title: 'The Fellowship of the Ring: Being the First Part of The Lord of the Rings', author: 'J. R. R. Tolkien', progress: 0.08 },
        { title: 'Dune', author: 'Frank Herbert', progress: 0.91, cover: 'https://covers.openlibrary.org/b/isbn/9780441172719-M.jpg' },
      ],
    })),
    demo<CalendarData>('calendar', 'Calendar', 15 * MINUTE, () => {
      const day = new Date();
      day.setHours(0, 0, 0, 0);
      const at = (d: number, h: number, m = 0) => day.getTime() + d * 86_400_000 + (h * 60 + m) * 60_000;
      return {
        failed: 0,
        events: [
          { id: '1', title: 'Trash and recycling', start: at(0, 0), allDay: true, calendar: 'Home' },
          { id: '2', title: 'Dentist', start: at(0, 15, 30), end: at(0, 16, 30), allDay: false, location: 'Main St Dental', calendar: 'Family' },
          { id: '3', title: 'Soccer practice', start: at(1, 17, 30), end: at(1, 19), allDay: false, location: 'North Field', calendar: 'Family' },
          { id: '4', title: 'Replace furnace filter', start: at(2, 0), allDay: true, calendar: 'Home' },
          { id: '5', title: 'Dinner with the Riveras', start: at(3, 19), end: at(3, 21), allDay: false, calendar: 'Family' },
          { id: '6', title: 'NAS scrub (monthly)', start: at(5, 2), end: at(5, 6), allDay: false, calendar: 'Home' },
        ],
      };
    }),
    demo<ListeningData>('audiobookshelf', 'Audiobookshelf', 20 * SECOND, () => ({
      streams: [{ user: 'Sam', title: 'Project Hail Mary', subtitle: 'Andy Weir', ...demoTiming(62 + ((Date.now() / 60_000) % 5), 57960), state: 'playing', transcode: false }],
      inProgress: [
        { id: 'b1', title: 'Project Hail Mary', author: 'Andy Weir', progress: 0.62, at: Date.now() - 0.1 * H },
        { id: 'b2', title: 'Piranesi', author: 'Susanna Clarke', progress: 0.31, at: Date.now() - 3 * D },
        { id: 'b3', title: 'The Wind-Up Bird Chronicle', author: 'Haruki Murakami', progress: 0.08, at: Date.now() - 9 * D },
      ],
    })),
    demo<UnifiData>('unifi', 'UniFi', MINUTE, () => ({
      clients: 37,
      sites: 1,
      webUrl: 'https://unifi.local',
      health: { status: [{ part: 'wan', status: 'ok' }, { part: 'www', status: 'ok' }, { part: 'wlan', status: 'ok' }, { part: 'lan', status: 'ok' }], wanIp: '203.0.113.24', isp: 'Fiberline', latencyMs: 6, uptimeSec: 23 * 86_400 + 4 * 3600, downBps: Math.round(4.2e6 + 2.5e6 * Math.sin(Date.now() / 41_000)), upBps: Math.round(0.6e6 + 0.3e6 * Math.sin(Date.now() / 29_000)), speedtest: { down: 912, up: 884, at: Date.now() - 5 * H } },
      devices: [
        { id: 'g', name: 'Cloud Gateway', model: 'UCG-Ultra', online: true, site: 'Default' },
        { id: 's', name: 'Office switch', model: 'USW-Lite-8-PoE', online: true, site: 'Default' },
        { id: 'a1', name: 'Living room AP', model: 'U6-Lite', online: true, site: 'Default' },
        { id: 'a2', name: 'Garage AP', model: 'U6-Mesh', online: true, site: 'Default' },
      ],
    })),
    demo<TailnetData>('tailscale', 'Tailscale', 2 * MINUTE, () => ({
      devices: [
        { id: '1', name: 'nas', os: 'linux', online: true, update: false },
        { id: '2', name: 'iphone', os: 'iOS', online: true, update: false, keyExpires: Date.now() + 120 * 86_400_000 },
        { id: '3', name: 'laptop', os: 'macOS', online: true, update: true, keyExpires: Date.now() + 40 * 86_400_000 },
        { id: '4', name: 'parents-pi', os: 'linux', online: false, lastSeen: Date.now() - 3 * 3_600_000, update: false },
      ],
    })),
    demo<PortainerData>('portainer', 'Portainer', MINUTE, () => ({
      webUrl: 'https://portainer.local:9443',
      envs: [
        { id: 1, name: 'local', up: true, running: 28, stopped: 2, unhealthy: 0, stacks: 9, docker: '27.3.1' },
        { id: 2, name: 'beelink', up: true, running: 11, stopped: 0, unhealthy: 0, stacks: 4, docker: '27.3.1' },
        { id: 3, name: 'raspberrypi', up: true, running: 5, stopped: 1, unhealthy: 0, stacks: 2, docker: '26.1.4' },
      ],
    })),
    demo<NasSystem>('synology', 'Synology', 2 * MINUTE, () => {
      const T = 1e12;
      return {
        platform: 'Synology',
        name: 'DS923+',
        webUrl: 'https://nas.local:5001',
        volumes: [{ name: 'Volume 1', used: 9.8 * T, total: 21.8 * T, status: 'ok' }],
        disks: [
          { name: 'Drive 1', model: 'HAT5300-8T', status: 'ok', tempC: 38 },
          { name: 'Drive 2', model: 'HAT5300-8T', status: 'ok', tempC: 39 },
          { name: 'Drive 3', model: 'HAT5300-8T', status: 'ok', tempC: 39 },
          { name: 'Drive 4', model: 'HAT5300-8T', status: 'ok', tempC: 37 },
        ],
      };
    }),
    demo<NutData>('nut', 'NUT', 15 * SECOND, () => ({
      ups: [
        { name: 'rack', model: 'CyberPower CP1500PFCLCD', onBattery: false, lowBattery: false, replaceBattery: false, charging: false, charge: 100, runtimeSec: 41 * 60, loadPct: 24, watts: 216, inputVolts: 121 },
        { name: 'desk', model: 'APC Back-UPS 600', onBattery: false, lowBattery: false, replaceBattery: false, charging: true, charge: 87, runtimeSec: 18 * 60, loadPct: 31, watts: 99, inputVolts: 121 },
      ],
    })),
    demo<GlancesData>('glances', 'Glances', 15 * SECOND, () => {
      const wave = (base: number, amp: number, period: number) => Math.max(1, base + amp * Math.sin(Date.now() / period));
      const G = 1024 ** 3;
      const T = 1e12;
      return {
        hosts: [
          { url: 'http://beelink.local:61208', ok: true, name: 'beelink', os: 'Ubuntu 24.04', cpuPct: wave(14, 6, 30_000), cores: 8, load: 1.2, memPct: 58, memUsed: 9.3 * G, memTotal: 16 * G, disks: [{ mount: '/', used: 0.31 * T, size: 0.5 * T, pct: 62 }], rx: wave(2.4e6, 1.5e6, 20_000), tx: wave(0.6e6, 0.3e6, 25_000), tempC: 52, uptime: '18 days, 4:12:09' },
          { url: 'http://pi.local:61208', ok: true, name: 'raspberrypi', os: 'Debian 12', cpuPct: wave(6, 3, 26_000), cores: 4, load: 0.3, memPct: 41, memUsed: 1.6 * G, memTotal: 4 * G, disks: [{ mount: '/', used: 0.019 * T, size: 0.064 * T, pct: 30 }], rx: wave(0.2e6, 0.1e6, 18_000), tx: wave(0.05e6, 0.02e6, 21_000), tempC: 48, uptime: '41 days, 2:01:55' },
          { url: 'http://backup.local:61208', ok: true, name: 'backup-box', os: 'Debian 12', cpuPct: wave(3, 2, 33_000), cores: 4, load: 0.1, memPct: 22, memUsed: 1.8 * G, memTotal: 8 * G, disks: [{ mount: '/mnt/backup', used: 3.5 * T, size: 4 * T, pct: 88 }, { mount: '/', used: 0.04 * T, size: 0.25 * T, pct: 16 }], rx: 0.1e6, tx: 0.02e6, tempC: 39, uptime: '9 days, 22:40:01' },
        ],
      };
    }),
    // ReadMeABook: one request waiting for approval and one downloading,
    // which the Requests widget shows under Seerr's, one that failed
    // yesterday on a busy indexer, and the last to arrive.
    demo<ReadMeABookData>('readmeabook', 'ReadMeABook', 60 * SECOND, () => {
      const H = 3600_000;
      const now = Date.now();
      const asked = [{ id: 'w1', title: 'The Lighthouse Ledger', author: 'Mara Quill', by: 'jamie', status: 'awaiting_approval', at: now - 3 * H }];
      const waitingList = asked.filter((b) => !demoBooksApproved.has(b.id));
      const approved = asked.filter((b) => demoBooksApproved.has(b.id)).map((b) => ({ ...b, status: 'searching' }));
      const activeList = [...approved, { id: 'a1', title: 'Salt and Static', author: 'Oren Vale', by: 'sam', status: 'downloading', at: now - 0.4 * H, progress: 62 }];
      return {
        webUrl: 'http://books.local:3030',
        waiting: waitingList.length,
        active: activeList.length,
        failed: 1,
        completed: 41,
        canApprove: true,
        waitingList,
        activeList,
        failedList: [{ id: 'f1', title: 'A Field Guide to Small Moons', author: 'Ines Okafor', by: 'sam', status: 'failed', at: now - 26 * H, error: 'Grab failed: the indexer returned HTTP 429' }],
        arrived: [{ id: 'c1', title: 'Northbound Quiet', author: 'Theo Marsh', by: 'jamie', status: 'available', at: now - 20 * H }],
        health: 'healthy',
        issues: [],
      };
    }),
    // Autobrr: both IRC networks connected and watching, one RSS feed reading,
    // and a few releases sent to qBittorrent in the last two days, which
    // Changes on Home lists beside the container events.
    demo<AutobrrData>('autobrr', 'Autobrr', 60 * SECOND, () => {
      const H = 3600_000;
      const now = Date.now();
      return {
        webUrl: 'http://autobrr.local:7474',
        networks: [
          { id: 1, name: 'LanternNet', connected: true, healthy: true, down: false, since: now - 52 * H, channels: [{ name: '#lantern-announce', state: 'Monitoring', monitoring: true }], errors: [] },
          { id: 2, name: 'Orchard IRC', connected: true, healthy: true, down: false, since: now - 52 * H, channels: [{ name: '#announce', state: 'Monitoring', monitoring: true }], errors: [] },
        ],
        filters: 6,
        feeds: 1,
        staleFeeds: [],
        grabbedToday: 4,
        grabbedTwoDays: 5,
        recent: [
          { id: 104, name: 'Harbor.Lights.S02E07.1080p.WEB.h264-QUAY', client: 'qBittorrent', filter: 'Shows', indexer: 'LanternNet', at: now - 0.6 * H },
          { id: 103, name: 'The.Paper.Garden.2025.1080p.BluRay.x264-LEAF', client: 'qBittorrent', filter: 'Movies', indexer: 'Orchard', at: now - 3.2 * H },
          { id: 102, name: 'Harbor.Lights.S02E06.1080p.WEB.h264-QUAY', client: 'qBittorrent', filter: 'Shows', indexer: 'LanternNet', at: now - 9 * H },
          { id: 101, name: 'Quiet.Machines.S01E03.720p.WEB.h264-COIL', client: 'qBittorrent', filter: 'Shows', indexer: 'Orchard', at: now - 20 * H },
          { id: 100, name: 'Lowland.Radio.S03E01.1080p.WEB.h264-REED', client: 'qBittorrent', filter: 'Shows', indexer: 'LanternNet', at: now - 31 * H },
        ],
      };
    }),
    // Maintainerr: a film collection with two titles going tomorrow, watched
    // episodes that go in a few days, and a slower one for old seasons with
    // nothing due for a fortnight.
    demo<MaintainerrData>('maintainerr', 'Maintainerr', 5 * MINUTE, () => {
      const day = (n: number) => {
        const d = new Date();
        return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() + n)).toISOString().slice(0, 10);
      };
      const films = 'Watched films, 30 days';
      const episodes = 'Watched episodes';
      const seasons = 'Finished seasons';
      const next = {
        films: [
          { title: 'The Lighthouse Ledger', collection: films, on: day(1), year: 2015 },
          { title: 'Salt and Static', collection: films, on: day(1), year: 2017 },
          { title: 'Northbound Quiet', collection: films, on: day(4), year: 2009 },
          { title: 'Paper Lanterns', collection: films, on: day(11), year: 2021 },
          { title: 'The Long Thaw', collection: films, on: day(11), year: 1998 },
        ],
        episodes: [
          { title: 'Quiet Machines S1E3', collection: episodes, on: day(6) },
          { title: 'Quiet Machines S1E4', collection: episodes, on: day(6) },
        ],
        seasons: [{ title: 'Harbor Lights S2', collection: seasons, on: day(15) }],
      };
      return {
        webUrl: 'http://maintainerr.local:6246',
        collections: [
          { id: 1, title: films, items: 9, days: [{ on: day(1), n: 2 }, { on: day(4), n: 1 }, { on: day(11), n: 6 }], next: next.films },
          { id: 3, title: episodes, items: 5, days: [{ on: day(6), n: 2 }, { on: day(9), n: 3 }], next: next.episodes },
          { id: 2, title: seasons, items: 4, days: [{ on: day(15), n: 4 }], next: next.seasons },
        ],
        leaving: [...next.films, ...next.episodes, ...next.seasons].sort((a, b) => a.on.localeCompare(b.on)).slice(0, 5),
      };
    }),
    // Linkding: a few hundred bookmarks, a handful saved to read later.
    demo<LinkdingData>('linkding', 'Linkding', 5 * MINUTE, () => ({ webUrl: 'http://links.local:9090', bookmarks: 412, unread: 7, latest: demoBookmarks() })),
    // Syncthing: everything in sync but one folder catching up after a trip.
    demo<SyncthingData>('syncthing', 'Syncthing', 60 * SECOND, () => {
      const G = 1024 ** 3;
      return {
        webUrl: 'http://syncthing.local:8384',
        folders: [
          { id: 'photos', label: 'Phone photos', state: 'syncing', bytes: 182 * G, pct: 91, failing: 0 },
          { id: 'docs', label: 'Documents', state: 'idle', bytes: 14 * G, pct: 100, failing: 0 },
          { id: 'notes', label: 'Obsidian vault', state: 'idle', bytes: 0.4 * G, pct: 100, failing: 0 },
          { id: 'music', label: 'Music', state: 'idle', bytes: 96 * G, pct: 100, failing: 0 },
        ],
        devices: [
          { id: 'P', name: 'Sam’s phone', connected: true, paused: false, lastSeen: Date.now() },
          { id: 'L', name: 'Laptop', connected: false, paused: false, lastSeen: Date.now() - 5 * 3600_000 },
        ],
      };
    }),
    // Beszel's systems join the Glances hosts in one widget.
    demo<GlancesData>('beszel', 'Beszel', 30 * SECOND, () => ({
      hosts: [
        { url: 'http://beszel.local:8090/system/pi', ok: true, name: 'pi', os: 'Debian 12', cpuPct: 6 + 3 * Math.sin(Date.now() / 31_000), cores: 4, load: 0.3, memPct: 38, memUsed: 0, memTotal: 0, disks: [{ mount: '/', used: 0, size: 0, pct: 41 }], rx: 0.2e6, tx: 0, tempC: 51, uptime: '12d 2h' },
        { url: 'http://beszel.local:8090/system/office-pc', ok: true, name: 'office-pc', os: 'Linux 6.8', cpuPct: 9 + 4 * Math.sin(Date.now() / 28_000), cores: 12, load: 0.8, memPct: 47, memUsed: 0, memTotal: 0, disks: [{ mount: '/', used: 0, size: 0, pct: 54 }], rx: 0.8e6, tx: 0, tempC: 44, uptime: '3d 6h' },
      ],
    })),
    // Healthchecks.io: cron jobs beside the Uptime Kuma monitors. One runs late, which waits quietly.
    demo<UptimeKumaData>('healthchecks', 'Healthchecks', 60 * SECOND, () => ({
      link: 'https://healthchecks.io',
      monitors: [
        { id: 'hc-backup', name: 'Nightly backup', group: 'jobs', status: 'up', beats: [] },
        { id: 'hc-certs', name: 'Certificate renewal', group: 'jobs', status: 'up', beats: [] },
        { id: 'hc-photos', name: 'Photo sync', group: 'jobs', status: 'pending', beats: [] },
      ],
    })),
    // Mailcow: the mail server's containers and its queue.
    demo<UptimeKumaData>('mailcow', 'Mailcow', 60 * SECOND, () => ({
      link: 'https://mail.example.com',
      monitors: [
        { id: 'mailcow-postfix', name: 'Mailcow postfix', group: 'Mailcow', status: 'up', beats: [] },
        { id: 'mailcow-dovecot', name: 'Mailcow dovecot', group: 'Mailcow', status: 'up', beats: [] },
        { id: 'mailcow-queue', name: 'Mail queue', group: 'Mailcow', status: 'up', msg: undefined, beats: [] },
      ],
    })),
    demo<ScrutinyData>('scrutiny', 'Scrutiny', 5 * MINUTE, () => {
      const T = 1e12;
      const at = Date.now() - 40 * MINUTE;
      return {
        webUrl: 'http://scrutiny.local',
        drives: [
          { id: 'w1', name: 'nvme0n1', model: 'Samsung 980 PRO', capacity: 1 * T, status: 'ok', temp: 41, hours: 14_210, checkedAt: at },
          { id: 'w2', name: 'sda', model: 'WD Red Plus', capacity: 8 * T, status: 'ok', temp: 36, hours: 26_480, checkedAt: at },
          { id: 'w3', name: 'sdb', model: 'WD Red Plus', capacity: 8 * T, status: 'ok', temp: 37, hours: 26_475, checkedAt: at },
          { id: 'w4', name: 'sdc', model: 'Seagate IronWolf', capacity: 12 * T, status: 'ok', temp: 39, hours: 9_120, checkedAt: at },
          { id: 'w5', name: 'sdd', model: 'Seagate IronWolf', capacity: 12 * T, status: 'ok', temp: 40, hours: 9_118, checkedAt: at },
        ],
      };
    }),
    demo<ProxmoxData>('proxmox', 'Proxmox', 30 * SECOND, () => withPower((() => {
      const wave = (base: number, amp: number, period: number) => Math.max(0.005, base + amp * Math.sin(Date.now() / period));
      const G = 1024 ** 3;
      return {
        webUrl: 'https://pve.local:8006',
        nodes: [
          { name: 'pve1', online: true, cpu: wave(0.18, 0.06, 40_000), cores: 16, mem: 41 * G, maxmem: 64 * G, uptime: 34 * 86_400 },
          { name: 'pve2', online: true, cpu: wave(0.07, 0.03, 55_000), cores: 8, mem: 12 * G, maxmem: 32 * G, uptime: 34 * 86_400 },
        ],
        guests: [
          { vmid: 100, name: 'truenas', kind: 'vm', node: 'pve1', running: true, cpu: wave(0.09, 0.03, 30_000), mem: 24 * G, maxmem: 32 * G, uptime: 34 * 86_400 },
          { vmid: 101, name: 'home-assistant', kind: 'vm', node: 'pve1', running: true, cpu: wave(0.04, 0.02, 25_000), mem: 3.1 * G, maxmem: 4 * G, uptime: 12 * 86_400 },
          { vmid: 102, name: 'docker', kind: 'vm', node: 'pve1', running: true, cpu: wave(0.22, 0.08, 35_000), mem: 11 * G, maxmem: 16 * G, uptime: 6 * 86_400 },
          { vmid: 200, name: 'pihole', kind: 'lxc', node: 'pve2', running: true, cpu: wave(0.01, 0.005, 20_000), mem: 0.2 * G, maxmem: 0.5 * G, uptime: 34 * 86_400 },
          { vmid: 201, name: 'unifi', kind: 'lxc', node: 'pve2', running: true, cpu: wave(0.03, 0.01, 22_000), mem: 1.4 * G, maxmem: 2 * G, uptime: 9 * 86_400 },
          { vmid: 202, name: 'windows-11', kind: 'vm', node: 'pve2', running: false, cpu: 0, mem: 0, maxmem: 8 * G, uptime: 0 },
        ],
      };
    })())),
    demo<ImmichData>('immich', 'Immich', MINUTE, () => ({
      photos: 48_213,
      videos: 2_311,
      usage: 1_910_000_000_000,
      version: '2.3.1',
      webUrl: 'http://immich.local',
      queues: [
        { name: 'faceDetection', active: 1, waiting: 36, failed: 0, paused: false },
        { name: 'metadataExtraction', active: 0, waiting: 0, failed: 3, paused: false },
        { name: 'thumbnailGeneration', active: 2, waiting: 148, failed: 0, paused: false },
        { name: 'videoConversion', active: 0, waiting: 0, failed: 0, paused: false },
      ],
    })),
    demo<SeerrData>('overseerr', 'Requests', 2 * MINUTE, demoSeerr),
    demo<MinifluxData>('miniflux', 'Feeds', 5 * MINUTE, () => ({
      unread: demoFeeds.filter((e) => !demoReadIds.has(e.id)).length,
      entries: demoFeeds.filter((e) => !demoReadIds.has(e.id)).slice(0, 10).map(({ content: _c, ...e }) => e),
    })),
    demo<FastmailData>('fastmail', 'Mail', 2 * MINUTE, demoMail),
    demo<FrigateData>('frigate', 'Frigate', 30 * SECOND, () => {
      const now = Date.now();
      return {
        webUrl: '#',
        cameras: [
          { name: 'front_door', fps: 5, online: true, detect: true },
          { name: 'driveway', fps: 5, online: true, detect: true },
          { name: 'backyard', fps: 5, online: true, detect: true },
          { name: 'garage', fps: 0, online: false, detect: false },
        ],
        events: [
          { id: 'demo-1', camera: 'front_door', label: 'person', name: 'Sam', at: now - 9 * 60_000, score: 91, zones: ['porch'] },
          { id: 'demo-2', camera: 'driveway', label: 'car', at: now - 47 * 60_000, score: 88, zones: [] },
          { id: 'demo-3', camera: 'front_door', label: 'person', at: now - 2.2 * 3_600_000, score: 84, zones: ['porch'] },
          { id: 'demo-4', camera: 'backyard', label: 'dog', at: now - 5.5 * 3_600_000, score: 79, zones: [] },
          { id: 'demo-5', camera: 'driveway', label: 'person', at: now - 9 * 3_600_000, score: 82, zones: [] },
        ],
      };
    }),
  ];
}

// Stand-in camera pictures for demo mode: a dusk scene per camera, stamped
// with the time the way Frigate stamps its frames.
const SCENES: Record<string, [string, string, string]> = {
  front_door: ['#3b4a63', '#2a2f3a', 'M250 120h140v170H250zM300 190h40v100h-40z'],
  driveway: ['#46506b', '#30343c', 'M0 230L640 200v160H0zM360 230h170l20 40H340z'],
  backyard: ['#3d5560', '#24342b', 'M60 210h120v80H60zM420 160c40-60 120-60 160 0v130H420z'],
  garage: ['#2a2d33', '#1d1f23', 'M150 110h340v200H150z'],
};
const OBJECT: Record<string, string> = { person: '#d8c3a5', car: '#9fb3c8', dog: '#c9a46b' };

export function demoFrigateImage(q: { camera?: string; event?: string }): string | null {
  if (q.camera && SCENES[q.camera]) {
    const [sky, ground, shape] = SCENES[q.camera];
    const stamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><defs><linearGradient id="s" x2="0" y2="1"><stop offset="0" stop-color="${sky}"/><stop offset="1" stop-color="${ground}"/></linearGradient></defs><rect width="640" height="360" fill="url(#s)"/><path d="${shape}" fill="#151820" opacity=".75"/><text x="16" y="30" font-family="monospace" font-size="18" fill="#e8e8e8">${stamp}</text></svg>`;
  }
  const ev = q.event?.match(/^demo-(\d)$/);
  if (ev) {
    const label = ['person', 'car', 'person', 'dog', 'person'][Number(ev[1]) - 1] ?? 'person';
    const body = label === 'car' ? '<rect x="40" y="95" width="120" height="45" rx="14"/><circle cx="70" cy="142" r="13"/><circle cx="130" cy="142" r="13"/>' : label === 'dog' ? '<ellipse cx="100" cy="120" rx="50" ry="24"/><circle cx="150" cy="96" r="18"/>' : '<circle cx="100" cy="62" r="24"/><path d="M62 175c0-60 16-86 38-86s38 26 38 86z"/>';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#2c3240"/><g fill="${OBJECT[label]}">${body}</g></svg>`;
  }
  return null;
}

const LOG_LINES = [
  'INFO  Scheduled task "RSS Sync" completed',
  'INFO  Checking for new releases',
  'DEBUG Cache hit for /api/v3/series (12ms)',
  'INFO  GET /health 200 3ms',
  'WARN  Indexer returned no results for query, backing off 60s',
  'INFO  Import complete: 1 file',
  'INFO  Housekeeping: removed 3 orphaned records',
];

/** What each demo app writes: the arr apps search indexers; the rest serve, scan and tidy. */
const APP_LINES: Record<string, string[]> = {
  plex: ['INFO  Library scan complete: Movies', 'INFO  Transcoder: session ended', 'INFO  GET /library/sections 200', 'INFO  Butler: optimizing database', 'WARN  Slow query on metadata_items (812 ms)'],
  jellyfin: ['INFO  Scheduled task "Scan Media Library" completed', 'INFO  Playback started: Slow Horses S05E02', 'INFO  GET /System/Info 200 4ms', 'INFO  Image cache cleaned: 12 files'],
  unpackerr: ['INFO  Checking Sonarr queue: 0 items to extract', 'INFO  Checking Radarr queue: 1 item to extract', 'INFO  Extraction finished: 2 files'],
  qbittorrent: ['INFO  Torrent finished: The.Bear.S04E03', 'INFO  Tracker announce OK', 'WARN  Tracker timed out, retrying in 300 s'],
  immich: ['INFO  Thumbnail generation queued: 14 assets', 'INFO  Smart search index updated', 'INFO  GET /api/server/ping 200 1ms'],
};
function linesFor(name: string): string[] {
  if (/sonarr|radarr|prowlarr|bazarr|lidarr|readarr/.test(name)) return LOG_LINES;
  const key = Object.keys(APP_LINES).find((k) => name.includes(k));
  return key ? APP_LINES[key] : ['INFO  Started', 'INFO  GET /health 200 2ms', 'INFO  Housekeeping: removed 3 orphaned records', 'INFO  Config reloaded'];
}

/** Fake log stream for the Logs view in demo mode. */
export function demoLogs(
  name: string,
  tail: number,
  emit: (l: { stream: 'out' | 'err'; text: string; at?: number }) => void,
  signal: AbortSignal,
  // A page picking a log back up skips lines it has, by their times.
  _since?: number,
): Promise<void> {
  // Apps write their own time in UTC, as many containers do; Docker's stamp
  // rides along so the browser shows local time.
  let at = 0;
  const stamp = (offsetMs = 0) => ((at = Date.now() - offsetMs), new Date(at).toISOString().replace('T', ' ').slice(0, 19));
  const onLine = (l: { stream: 'out' | 'err'; text: string }) => emit({ ...l, at });
  const n = Math.min(tail, 60);
  const running = demoContainers().find((c) => c.name === name)?.state === 'running';
  const end = running ? 0 : Date.now() - (demoStoppedAt[name] ?? Date.now());
  const lines = linesFor(name);
  for (let i = n; i > 0; i--) {
    onLine({ stream: 'out', text: `${stamp(end + i * 41_000)} [${name}] ${lines[(i * 3 + i * i) % lines.length]}` });
    if (name === 'immich-server' && i === Math.ceil(n / 3)) {
      onLine({ stream: 'err', text: `${stamp(end + i * 41_000 - 5_000)} [immich-server] ERROR Database connection failed: connect ECONNREFUSED 172.19.0.3:5432, retrying` });
    }
  }
  // Immich crashed: its last word is the error the runbook sends you to.
  if (!running && name === 'immich-server' && !demoStopped(name)) onLine({ stream: 'err', text: `${stamp(end)} [immich-server] FATAL Could not connect to the database at immich-postgres:5432, exiting` });
  if (!running) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setInterval(() => {
      // Stopped meanwhile: the stream ends, as Docker's does.
      if (demoContainers().find((c) => c.name === name)?.state !== 'running') {
        clearInterval(t);
        return resolve();
      }
      const line = lines[Math.floor(Math.random() * lines.length)];
      onLine({ stream: line.startsWith('WARN') ? 'err' : 'out', text: `${stamp()} [${name}] ${line}` });
    }, 2200);
    signal.addEventListener('abort', () => {
      clearInterval(t);
      resolve();
    });
  });
}

/** Demo Feeds: a few made-up posts from two made-up feeds. */
export function demoFeedItems(): { items: import('../shared/types.ts').FeedItem[]; failed: string[] } {
  const now = Date.now();
  return {
    items: [
      { title: 'Self-hosting in 2026: what changed', link: 'https://example.com/a', at: now - 40 * 60_000, source: 'Small Servers' },
      { title: 'ZFS 2.4 lands with faster scrubs', link: 'https://example.com/b', at: now - 3 * 3600_000, source: 'Disk Pressure' },
      { title: 'A quieter NAS fan curve', link: 'https://example.com/c', at: now - 9 * 3600_000, source: 'Small Servers' },
      { title: 'Why I moved my photos off the cloud', link: 'https://example.com/d', at: now - 26 * 3600_000, source: 'Disk Pressure' },
    ],
    failed: [],
  };
}

/** Demo Releases: plausible versions for whatever projects the widget lists. */
export function demoReleases(repos: string[]): import('../shared/types.ts').ReleaseInfo[] {
  const now = Date.now();
  const known: Record<string, string> = { 'immich-app/immich': 'v2.2.3', 'jellyfin/jellyfin': 'v10.11.2', 'sourpatchdad/patchboard': 'v1.20.0' };
  return repos.map((repo, i) => ({ repo, version: known[repo] ?? `v1.${(i * 7) % 12}.${i % 5}`, at: now - (i * 2 + 1) * 86_400_000, url: `https://github.com/${repo}/releases` }));
}

/** Demo: what an update brings, for any container, with made-up notes in a real release's shape. */
export function demoNotes(name: string): { repo: string; running: string; releases: import('../shared/types.ts').ReleaseNote[] } {
  const day = 86_400_000;
  const app = name.replace(/@.*$/, '');
  // Immich is the demo's stopped app: its versions match the Releases card (v2.2.3), its notes a photo library.
  if (app.startsWith('immich'))
    return {
      repo: `example/${app}`,
      running: '2.2.1',
      releases: [
        { version: 'v2.2.3', at: Date.now() - 2 * day, url: `https://github.com/example/${app}/releases`, prerelease: false, body: '### Fixed\n- Thumbnails for portrait videos come out the right way up\n- Search finds faces again after a library rescan\n\n### Changed\n- Faster startup on large libraries' },
        { version: 'v2.2.2', at: Date.now() - 9 * day, url: `https://github.com/example/${app}/releases`, prerelease: false, body: '### Security\n- Updated a dependency with a known vulnerability (CVE-2026-0000)\n\n### Fixed\n- Shared links open on phones without signing in' },
      ],
    };
  return {
    repo: `example/${app}`,
    running: '4.0.10',
    releases: [
      { version: 'v4.0.12', at: Date.now() - 2 * day, url: `https://github.com/example/${app}/releases`, prerelease: false, body: '### Fixed\n- Imports no longer stall when a download client restarts mid-transfer\n- Calendar shows the right air date across time zones\n\n### Changed\n- Faster startup on large libraries' },
      { version: 'v4.0.11', at: Date.now() - 9 * day, url: `https://github.com/example/${app}/releases`, prerelease: false, body: '### Security\n- Updated a dependency with a known vulnerability (CVE-2026-0000)\n\n### Fixed\n- Health check reports the right disk when paths are mapped' },
    ],
  };
}

/** Demo: a week to summarize, with what's live now and a made-up week behind it. */
export function demoDigestInput(live: { name: string; running: number; alerts: import('../shared/types.ts').Alert[]; pendingUpdates: string[] }): import('./digest.ts').DigestInput {
  const at = Date.now() - 3 * 86_400_000;
  const e = (id: number, kind: import('../shared/types.ts').ChangeEvent['kind'], subject: string, detail?: string) => ({ id, at: at + id * 3_600_000, kind, subject, detail });
  return {
    ...live,
    events: [e(1, 'container.restarted', 'sonarr', 'updated'), e(2, 'container.restarted', 'immich', 'updated'), e(3, 'container.stopped', 'immich-server'), e(4, 'container.started', 'immich-server'), e(5, 'container.stopped', 'immich-server')],
    pool: { now: 87.2, weekAgo: 85.4 },
  };
}

/** Linkding's demo bookmarks, newest first: invented titles on familiar sites, no favicons. */
function demoBookmarks(): LinkdingBookmark[] {
  const H = 3600_000;
  const now = Date.now();
  const marks: [string, string, string[], number, boolean?][] = [
    ['https://docs.docker.com/reference/compose-file/', 'Compose file reference', ['docker', 'homelab'], 2],
    ['https://wiki.archlinux.org/title/Systemd/Timers', 'Systemd timers instead of cron', ['linux', 'homelab'], 9, true],
    ['https://www.seriouseats.com/sourdough-starter', 'Keeping a sourdough starter alive', ['recipes'], 20],
    ['https://selfh.st/apps/', 'Self-hosted app directory', ['homelab'], 31, true],
    ['https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_grid_layout', 'CSS grid layout guide', ['docs', 'css'], 50],
    ['https://www.rhs.org.uk/vegetables/tomatoes/grow-your-own', 'Pruning tomato plants', ['garden'], 70],
    ['https://restic.readthedocs.io/en/stable/040_backup.html', 'Restic: backing up', ['backups', 'homelab'], 96],
    ['https://www.postgresql.org/docs/current/indexes.html', 'Postgres indexes, explained', ['docs', 'databases'], 130],
    ['https://tailscale.com/kb/1019/subnets', 'Subnet routers', ['network', 'homelab'], 170, true],
    ['https://www.home-assistant.io/docs/automation/trigger/', 'Automation triggers', ['homeassistant'], 220],
  ];
  return marks.map(([url, title, tags, hours, unread], i) => ({ id: 412 - i, url, title, tags, at: now - hours * H, ...(unread ? { unread: true } : {}) }));
}

/** Jump to in demo mode: the bookmarks whose title, address or tags hold every word. */
export function demoFindBookmarks(words: string): LinkdingBookmark[] {
  const want = words.toLowerCase().split(/\s+/).filter(Boolean);
  return demoBookmarks()
    .filter((b) => want.every((w) => `${b.title} ${b.url} ${b.tags.join(' ')}`.toLowerCase().includes(w)))
    .slice(0, 6);
}

/** A Bookmarks widget set to one tag, in demo mode. */
export function demoTagged(tag: string): LinkdingBookmark[] {
  return demoBookmarks().filter((b) => b.tags.includes(tag.replace(/^#/, '').toLowerCase()));
}
