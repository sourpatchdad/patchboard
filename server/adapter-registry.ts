// The integrations Patchboard can turn on, and the controls each offers the
// routes. realAdapters() builds them from the settings, at startup and again
// whenever a connection is saved or removed. The maps are refilled in place,
// and routes look a control up when a request comes in, so a rebuild reaches
// them all.

import type { DownloadClientId, SourceId } from '../shared/types.ts';
import { type DownloadControl, type ItemAction, type DownloadManager, transmissionClient, delugeClient, sabnzbdClient, nzbgetClient } from './adapters/downloads.ts';
import type { Adapter } from './adapters/adapter.ts';
import { type ArrControl, sonarrAdapter, arrControl, radarrAdapter } from './adapters/arr.ts';
import { type DnsControl, type DnsDomains, piholeClient, adguardClient } from './adapters/dns.ts';
import { type SeerrClient, seerrClient } from './adapters/seerr.ts';
import { config } from './config.ts';
import { truenasAdapter } from './adapters/truenas.ts';
import { backupsAdapter } from './adapters/backups.ts';
import { weatherAdapter } from './adapters/weather.ts';
import { traktAdapter } from './adapters/trakt.ts';
import { tautulliAdapter } from './adapters/tautulli.ts';
import { plexAdapter } from './adapters/plex.ts';
import { mediaServerAdapter } from './adapters/mediaserver.ts';
import { homeAssistantAdapter } from './adapters/homeassistant.ts';
import { tessieAdapter } from './adapters/tessie.ts';
import { qbitClient } from './adapters/qbit.ts';
import { minifluxAdapter } from './adapters/miniflux.ts';
import { fastmailAdapter } from './adapters/fastmail.ts';
import { frigateAdapter } from './adapters/frigate.ts';
import { uptimeKumaAdapter } from './adapters/uptimekuma.ts';
import { speedtestAdapter } from './adapters/speedtest.ts';
import { immichAdapter } from './adapters/immich.ts';
import { proxmoxAdapter } from './adapters/proxmox.ts';
import { scrutinyAdapter } from './adapters/scrutiny.ts';
import { gatusAdapter, healthchecksAdapter, mailcowAdapter, traefikAdapter, npmAdapter, pbsAdapter, authentikAdapter, backrestAdapter, siteWatcherAdapter } from './adapters/monitors.ts';
import { beszelAdapter } from './adapters/beszel.ts';
import { maintainerrAdapter } from './adapters/maintainerr.ts';
import { syncthingAdapter } from './adapters/syncthing.ts';
import { linkdingAdapter } from './adapters/linkding.ts';
import { autobrrAdapter } from './adapters/autobrr.ts';
import { tracearrAdapter } from './adapters/tracearr.ts';
import { readmeabookAdapter } from './adapters/readmeabook.ts';
import { glancesAdapter } from './adapters/glances.ts';
import { bitaxeAdapter } from './adapters/bitaxe.ts';
import { nutAdapter } from './adapters/nut.ts';
import { unraidAdapter } from './adapters/unraid.ts';
import { synologyAdapter } from './adapters/synology.ts';
import { qnapAdapter } from './adapters/qnap.ts';
import { portainerAdapter } from './adapters/portainer.ts';
import { netdataAdapter, prometheusAdapter, grafanaAdapter } from './adapters/monitoring.ts';
import { unifiAdapter, tailscaleAdapter } from './adapters/network.ts';
import { starrAdapter, bazarrAdapter, paperlessAdapter, nextcloudAdapter, giteaAdapter } from './adapters/apps.ts';
import { calendarAdapter } from './adapters/calendar.ts';
import { booksAdapter } from './adapters/books.ts';
import { audiobookshelfAdapter, navidromeAdapter } from './adapters/listening.ts';
import { kavitaAdapter, komgaAdapter } from './adapters/comics.ts';
import { dockerAdapter, statsAdapter } from './adapters/docker.ts';
import { systemAdapter } from './adapters/system.ts';
import { checksAdapter } from './adapters/checks.ts';

/** Pause and resume for each configured download client. */
export const downloadControls = new Map<DownloadClientId, DownloadControl>();

type Made = {
  adapter: Adapter;
  control?: DownloadControl;
  item?: (id: string, action: ItemAction) => Promise<void>;
  altSpeed?: () => Promise<void>;
  manage?: DownloadManager;
  arr?: ArrControl;
  dns?: DnsControl;
  domains?: DnsDomains;
  seerr?: Omit<SeerrClient, 'adapter'>;
};
export const itemControls = new Map<DownloadClientId, (id: string, action: ItemAction) => Promise<void>>();
export const altSpeedControls = new Map<DownloadClientId, () => Promise<void>>();
export const downloadManagers = new Map<DownloadClientId, DownloadManager>();
export const arrControls = new Map<'sonarr' | 'radarr', ArrControl>();
export const dnsControls = new Map<'pihole' | 'adguard', DnsControl>();
export const dnsDomains = new Map<'pihole' | 'adguard', DnsDomains>();
let seerrApi: Omit<SeerrClient, 'adapter'> | null = null;

/** Every source but the four realAdapters always builds: one without a factory does not compile. */
export type FactoryId = Exclude<SourceId, 'docker' | 'stats' | 'system' | 'checks'>;
export type Factory = () => Made | null;

/**
 * One factory per integration you can turn on. Each reads config when called,
 * so the same factory builds the live adapter and, inside withConfig, a
 * connection test against values that aren't saved yet.
 */
export const FACTORIES: Record<FactoryId, Factory> = {
  truenas: () => (config.truenas ? { adapter: truenasAdapter() } : null),
  backups: () => (config.logsPath ? { adapter: backupsAdapter() } : null),
  weather: () => (config.weather ? { adapter: weatherAdapter() } : null),
  sonarr: () => (config.sonarr ? { adapter: sonarrAdapter(), arr: arrControl('sonarr') } : null),
  radarr: () => (config.radarr ? { adapter: radarrAdapter(), arr: arrControl('radarr') } : null),
  trakt: () => (config.trakt ? { adapter: traktAdapter() } : null),
  // Plex's place: Tautulli when it's set up, else Plex itself.
  tautulli: () => (config.tautulli ? { adapter: tautulliAdapter() } : config.plex ? { adapter: plexAdapter() } : null),
  jellyfin: () => (config.jellyfin ? { adapter: mediaServerAdapter('jellyfin') } : null),
  emby: () => (config.emby ? { adapter: mediaServerAdapter('emby') } : null),
  homeassistant: () => (config.homeassistant ? { adapter: homeAssistantAdapter() } : null),
  tessie: () => (config.tessie ? { adapter: tessieAdapter() } : null),
  qbit: () => (config.qbit ? qbitClient() : null),
  transmission: () => (config.transmission ? transmissionClient() : null),
  deluge: () => (config.deluge ? delugeClient() : null),
  sabnzbd: () => (config.sabnzbd ? sabnzbdClient() : null),
  nzbget: () => (config.nzbget ? nzbgetClient() : null),
  miniflux: () => (config.miniflux ? { adapter: minifluxAdapter() } : null),
  fastmail: () => (config.fastmail ? { adapter: fastmailAdapter() } : null),
  frigate: () => (config.frigate ? { adapter: frigateAdapter() } : null),
  uptimekuma: () => (config.uptimekuma ? { adapter: uptimeKumaAdapter() } : null),
  pihole: () => (config.pihole ? piholeClient() : null),
  adguard: () => (config.adguard ? adguardClient() : null),
  speedtest: () => (config.speedtest ? { adapter: speedtestAdapter() } : null),
  immich: () => (config.immich ? { adapter: immichAdapter() } : null),
  proxmox: () => (config.proxmox ? { adapter: proxmoxAdapter() } : null),
  scrutiny: () => (config.scrutiny ? { adapter: scrutinyAdapter() } : null),
  gatus: () => (config.gatus ? { adapter: gatusAdapter() } : null),
  healthchecks: () => (config.healthchecks ? { adapter: healthchecksAdapter() } : null),
  mailcow: () => (config.mailcow ? { adapter: mailcowAdapter() } : null),
  traefik: () => (config.traefik ? { adapter: traefikAdapter() } : null),
  npm: () => (config.npm ? { adapter: npmAdapter() } : null),
  pbs: () => (config.pbs ? { adapter: pbsAdapter() } : null),
  authentik: () => (config.authentik ? { adapter: authentikAdapter() } : null),
  backrest: () => (config.backrest ? { adapter: backrestAdapter() } : null),
  sitewatcher: () => (config.sitewatcher ? { adapter: siteWatcherAdapter() } : null),
  beszel: () => (config.beszel ? { adapter: beszelAdapter() } : null),
  maintainerr: () => (config.maintainerr ? { adapter: maintainerrAdapter() } : null),
  syncthing: () => (config.syncthing ? { adapter: syncthingAdapter() } : null),
  linkding: () => (config.linkding ? { adapter: linkdingAdapter() } : null),
  autobrr: () => (config.autobrr ? { adapter: autobrrAdapter() } : null),
  tracearr: () => (config.tracearr ? { adapter: tracearrAdapter() } : null),
  readmeabook: () => (config.readmeabook ? { adapter: readmeabookAdapter() } : null),
  glances: () => (config.glances ? { adapter: glancesAdapter() } : null),
  bitaxe: () => (config.bitaxe?.urls.length ? { adapter: bitaxeAdapter() } : null),
  nut: () => (config.nut ? { adapter: nutAdapter() } : null),
  unraid: () => (config.unraid ? { adapter: unraidAdapter() } : null),
  synology: () => (config.synology ? { adapter: synologyAdapter() } : null),
  qnap: () => (config.qnap ? { adapter: qnapAdapter() } : null),
  portainer: () => (config.portainer ? { adapter: portainerAdapter() } : null),
  netdata: () => (config.netdata ? { adapter: netdataAdapter() } : null),
  prometheus: () => (config.prometheus ? { adapter: prometheusAdapter() } : null),
  grafana: () => (config.grafana ? { adapter: grafanaAdapter() } : null),
  unifi: () => (config.unifi ? { adapter: unifiAdapter() } : null),
  tailscale: () => (config.tailscale ? { adapter: tailscaleAdapter() } : null),
  lidarr: () => (config.lidarr ? { adapter: starrAdapter('lidarr', 'Lidarr') } : null),
  readarr: () => (config.readarr ? { adapter: starrAdapter('readarr', 'Readarr') } : null),
  prowlarr: () => (config.prowlarr ? { adapter: starrAdapter('prowlarr', 'Prowlarr') } : null),
  bazarr: () => (config.bazarr ? { adapter: bazarrAdapter() } : null),
  paperless: () => (config.paperless ? { adapter: paperlessAdapter() } : null),
  nextcloud: () => (config.nextcloud ? { adapter: nextcloudAdapter() } : null),
  gitea: () => (config.gitea ? { adapter: giteaAdapter() } : null),
  calendar: () => (config.calendar?.urls.length ? { adapter: calendarAdapter() } : null),
  books: () => (config.books ? { adapter: booksAdapter() } : null),
  audiobookshelf: () => (config.audiobookshelf ? { adapter: audiobookshelfAdapter() } : null),
  kavita: () => (config.kavita ? { adapter: kavitaAdapter() } : null),
  komga: () => (config.komga ? { adapter: komgaAdapter() } : null),
  navidrome: () => (config.navidrome ? { adapter: navidromeAdapter() } : null),
  overseerr: () => {
    if (!config.overseerr) return null;
    const c = seerrClient();
    return { adapter: c.adapter, seerr: c };
  },
};

export function realAdapters(): Adapter[] {
  const list: Adapter[] = [dockerAdapter(), statsAdapter(), systemAdapter(), checksAdapter()];
  downloadControls.clear();
  itemControls.clear();
  altSpeedControls.clear();
  downloadManagers.clear();
  arrControls.clear();
  dnsControls.clear();
  dnsDomains.clear();
  seerrApi = null;
  for (const [id, make] of Object.entries(FACTORIES)) {
    const m = make();
    if (!m) continue;
    list.push(m.adapter);
    if (m.control) downloadControls.set(id as DownloadClientId, m.control);
    if (m.item) itemControls.set(id as DownloadClientId, m.item);
    if (m.altSpeed) altSpeedControls.set(id as DownloadClientId, m.altSpeed);
    if (m.manage) downloadManagers.set(id as DownloadClientId, m.manage);
    if (m.arr) arrControls.set(id as 'sonarr' | 'radarr', m.arr);
    if (m.dns) dnsControls.set(id as 'pihole' | 'adguard', m.dns);
    if (m.domains) dnsDomains.set(id as 'pihole' | 'adguard', m.domains);
    if (m.seerr) seerrApi = m.seerr;
  }
  return list;
}

/** Seerr's client while it is set up. A function, because each rebuild replaces it. */
export const seerr = () => seerrApi;
