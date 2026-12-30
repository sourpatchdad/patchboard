// Types shared by the server and the web client. Keep this file free of runtime
// code so both sides can import it without pulling anything in.

export type SourceId =
  | 'docker'
  | 'system'
  | 'weather'
  | 'sonarr'
  | 'radarr'
  | 'tautulli'
  | 'jellyfin'
  | 'homeassistant'
  | 'tessie'
  | 'emby'
  | 'qbit'
  | 'transmission'
  | 'deluge'
  | 'sabnzbd'
  | 'nzbget'
  | 'miniflux'
  | 'fastmail'
  | 'trakt'
  | 'frigate'
  | 'uptimekuma'
  | 'gatus'
  | 'healthchecks'
  | 'mailcow'
  | 'traefik'
  | 'npm'
  | 'pbs'
  | 'authentik'
  | 'backrest'
  | 'sitewatcher'
  | 'beszel'
  | 'syncthing'
  | 'tracearr'
  | 'linkding'
  | 'maintainerr'
  | 'autobrr'
  | 'readmeabook'
  | 'pihole'
  | 'adguard'
  | 'speedtest'
  | 'immich'
  | 'proxmox'
  | 'scrutiny'
  | 'glances'
  | 'nut'
  | 'unraid'
  | 'synology'
  | 'qnap'
  | 'portainer'
  | 'netdata'
  | 'bitaxe'
  | 'prometheus'
  | 'grafana'
  | 'unifi'
  | 'tailscale'
  | 'lidarr'
  | 'readarr'
  | 'prowlarr'
  | 'bazarr'
  | 'paperless'
  | 'nextcloud'
  | 'audiobookshelf'
  | 'navidrome'
  | 'gitea'
  | 'calendar'
  | 'books'
  | 'kavita'
  | 'komga'
  | 'overseerr'
  | 'truenas'
  | 'stats'
  | 'checks'
  | 'backups';

/**
 * An answer with a hole in it. An adapter that goes on without one of its
 * readings names the alerts that reading decides, by id, or by the start of
 * one and a `*`. They stay as they were instead of clearing.
 */
export interface Partly {
  unreadAlerts?: string[];
  /** Ended there by a person, or too old to matter: these go without a "Fixed". */
  closedAlerts?: string[];
}

export interface SourceState<T = unknown> {
  id: SourceId;
  label: string;
  ok: boolean;
  error?: string;
  /** When the current run of failures began; cleared by the next success. */
  failingSince?: number;
  updatedAt: number | null;
  data: T | null;
}

export interface Container {
  id: string;
  name: string;
  image: string;
  /** Short id of the image the container runs, to notice when an update was applied. */
  imageId?: string;
  state: string; // running | exited | restarting | paused | dead | created
  status: string; // Docker's human string, e.g. "Up 3 days (healthy)"
  health: 'healthy' | 'unhealthy' | 'starting' | null;
  /** Unix ms. */
  created?: number;
  /** Compose project and service, from Docker's own labels. */
  project?: string;
  service?: string;
  /** The compose project's folder on the host. */
  workingDir?: string;
  /**
   * Its image tag now points at a newer image that is already downloaded:
   * someone pulled, but this container still runs the old copy.
   */
  staleImage?: boolean;
  /** Started by `docker compose run`: a one-off job, not a service. */
  oneoff?: boolean;
  /** Container names this one depends on, resolved from compose's depends_on label. */
  dependsOn?: string[];
  /** patchboard.* and homepage.* catalog labels (name, group, href, icon...), prefix dropped. */
  labels?: Record<string, string>;
  /** Another Docker host it runs on; its name then ends in @host. Absent on Patchboard's own. */
  host?: string;
}

export interface DockerHostState {
  name: string;
  ok: boolean;
  error?: string;
  /** Containers it has. */
  count?: number;
}

export interface DockerData {
  containers: Container[];
  /** Other Docker hosts, when any are set up. */
  hosts?: DockerHostState[];
}

export interface SystemData {
  cpuPct: number;
  load: [number, number, number];
  cores: number;
  uptimeSec: number;
  pool: { path: string; usedPct: number; usedBytes: number; totalBytes: number } | null;
  /** Host memory. `arc` is the ZFS cache, which the kernel gives back under pressure. */
  mem: { total: number; available: number; arc: number } | null;
}

export interface ContainerStats {
  /** Share of the whole machine, 0-100 (not of one core). */
  cpu: number;
  memBytes: number;
}

export interface StatsData {
  containers: Record<string, ContainerStats>;
}

export interface PoolDisk {
  name: string;
  status: string;
  errors: number;
}

export interface Pool {
  name: string;
  status: string;
  healthy: boolean;
  sizeBytes: number;
  usedBytes: number;
  freeBytes: number;
  usedPct: number;
  layout: string; // e.g. "MIRROR"
  disks: PoolDisk[];
  scan: { kind: string; state: string; endedAt: number | null; startedAt: number | null; errors: number } | null;
}

export interface Disk {
  name: string;
  model: string;
  sizeBytes: number;
  type: string;
  pool: string | null;
  tempC: number | null;
  /** True for an SSD or NVMe drive, false for a hard drive; missing when the source doesn't say. */
  solid?: boolean;
}

export interface Dataset {
  name: string;
  usedBytes: number;
}

export interface NasAlert {
  id: string;
  level: string; // TrueNAS levels: INFO, NOTICE, WARNING, ERROR, CRITICAL, ALERT, EMERGENCY
  text: string;
  at: number | null;
}

export interface CloudSyncTask {
  name: string;
  enabled: boolean;
  state: string | null;
  finishedAt: number | null;
  error: string | null;
}

export interface TruenasData extends Partly {
  hostname: string;
  version: string;
  pools: Pool[];
  disks: Disk[];
  datasets: Dataset[];
  snapshots: number | null;
  alerts: NasAlert[];
  cloudSync: CloudSyncTask[];
  /** Live interface rates in bytes/s, when the realtime feed is available. */
  net: { iface: string; rx: number; tx: number }[] | null;
}

export interface DiscoveredService {
  container: string;
  project?: string;
  name: string;
  icon: string;
  href?: string;
}

export interface CatalogAudit {
  /** Catalog entries whose container doesn't exist. */
  missing: { service: string; container: string }[];
  /** Running containers no entry covers, with a drafted entry. */
  discovered: DiscoveredService[];
  /** Drafted YAML for everything discovered. */
  yaml?: string;
  /** services.yaml entries not yet copied into Patchboard. */
  yamlApps?: number;
  yamlLinks?: number;
}

export interface UpdateEligibility {
  ok: boolean;
  reason?: string;
}

export interface UpdateStep {
  key: string;
  label: string;
  status: 'waiting' | 'running' | 'done' | 'failed' | 'skipped';
  note?: string;
  /** When this step began and ended, by the server's clock. */
  startedAt?: number;
  endedAt?: number;
}

/** One finished update or rollback, in a container's history. */
export interface UpdateRecord {
  at: number;
  kind: 'update' | 'rollback' | 'auto-rollback';
  status: 'done' | 'failed';
  /** Short image ids, before and after. */
  from?: string;
  to?: string;
  tookMs?: number;
  error?: string;
}

/** A pull-and-recreate (or rollback) run, streamed to the container page. */
export interface UpdateJob {
  id: string;
  container: string;
  kind: 'update' | 'rollback';
  /** `queued`: another update holds the slot; this one starts on its own when it ends. `cancelled`: stopped while it waited, nothing changed. */
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  /** While queued: the container whose update runs first. */
  waitingFor?: string;
  steps: UpdateStep[];
  log: string[];
  /** The server's clock when this copy was sent: the browser times steps against it, so its own clock can be off. */
  serverNow?: number;
  startedAt: number;
  finishedAt?: number;
  /** Short image ids before and after. */
  from?: string;
  to?: string;
  error?: string;
  /** With `failed`: it stopped itself before changing the container, and `error` says why. */
  refused?: boolean;
}

/** One container in an Update all run. */
export interface UpdateBatchItem {
  container: string;
  /**
   * `current`: the pull found nothing newer. `skipped`: it can't be updated
   * from here, found at the start or at its turn, and `reason` says why. `cancelled`: the run was stopped before
   * its turn.
   */
  status: 'queued' | 'running' | 'done' | 'current' | 'failed' | 'skipped' | 'cancelled';
  /** While running: the step it is on, and when that step began by the server's clock. */
  step?: string;
  stepStartedAt?: number;
  /** Why it was skipped, or how it failed. */
  reason?: string;
}

/** Update all: every waiting update, one after another. */
export interface UpdateBatch {
  id: string;
  startedAt: number;
  finishedAt?: number;
  /** Something is still running or waiting. */
  active: boolean;
  /** Stop was asked: the running update finishes, the rest were let go. */
  stopping?: boolean;
  items: UpdateBatchItem[];
  /** The server's clock when this copy was sent. */
  serverNow: number;
}

/** Detail for one container, from `docker inspect`. Never includes env. */
export interface ContainerDetail {
  name: string;
  id: string;
  image: string;
  imageId: string;
  imageCreated: number | null;
  created: number;
  startedAt: number | null;
  finishedAt: number | null;
  exitCode: number | null;
  /** The kernel killed it for its memory use, by Docker's own flag. */
  oomKilled?: boolean;
  restartCount: number;
  restartPolicy: string;
  state: string;
  health: string | null;
  healthLog: { at: number; exitCode: number; output: string }[];
  project?: string;
  service?: string;
  /** The image's org.opencontainers.image.source label: where it was built from. */
  source?: string;
  /** The image's org.opencontainers.image.version label: the version it runs. */
  version?: string;
  workingDir?: string;
  ports: { container: string; host: string | null }[];
  mounts: { source: string; target: string; rw: boolean; type: string }[];
  networks: string[];
  dependsOn: string[];
  usedBy: string[];
  /** Whether Patchboard can update it, filled in by the route. */
  update?: UpdateEligibility;
}

export interface RunbookSection {
  title: string;
  markdown: string;
}

export type Series = [number, number][];

/** One service's last reachability check. */
/** An image update Diun reported for a running container. */
/** One container's image, as Patchboard's own registry check last found it. */
export interface RegistryCheck {
  at: number;
  image: string;
  state: 'current' | 'newer' | 'unknown';
  reason?: string;
}

/** The last registry check, for Settings. */
export interface RegistryCheckSummary {
  at: number;
  checked: number;
  newer: string[];
  unknown: { name: string; reason: string }[];
}

export interface ImageUpdate {
  image: string;
  at: number;
  link?: string;
}

export interface ServiceCheck {
  name: string;
  /** host:port only, never a path or query. */
  target: string;
  ok: boolean;
  status: number | null;
  ms: number | null;
  at: number;
  error?: string;
  /** Consecutive failures; alerts start at 2. */
  fails: number;
  /** Answered over a self-signed certificate trusted on first use: the start of its fingerprint. */
  pinned?: string;
  /** The address showed a different certificate from the one trusted there. */
  certChanged?: boolean;
}

export interface ChecksData {
  services: Record<string, ServiceCheck>;
}

export interface BackupRun {
  startedAt: number;
  finishedAt: number | null;
  items: { label: string; ok: boolean }[];
  stored?: number;
  size?: string;
}

export interface BackupsData extends Partly {
  db: BackupRun[];
  files: BackupRun[];
}

/**
 * One square in a health grid: a day's worst state. `off` is stopped on
 * purpose all day, `part` a day Patchboard didn't watch all of, `none` one it
 * didn't watch at all.
 */
export type DayState = 'up' | 'warn' | 'down' | 'off' | 'part' | 'none';

/** How a container was for a while. `unwatched`: Patchboard was off, couldn't reach Docker, or hadn't started watching. */
export type HistoryState = 'up' | 'sick' | 'down' | 'looping' | 'meant' | 'unwatched';

/** One thing that happened to a container: a state other than running, a restart, or a command sent from here. */
export interface HistoryEntry {
  at: number;
  /** When it was over. Missing: it still is, or it took no time. */
  to?: number;
  what: Exclude<HistoryState, 'up'> | 'restarted' | 'asked';
  /** Docker's status line as it began, `updated` for a restart onto a new image, or the command. */
  detail?: string;
  /** It was already so at `at`: it began before the first day, or while nobody watched. */
  already?: true;
  /** Stopped, or started again, from Patchboard. */
  byHand?: true;
  endedByHand?: true;
}

/** One container's last 30 days (server/uptime.ts). */
export interface ContainerHistory {
  /** Local midnight of each day, oldest first, and each day's state. */
  days: number[];
  states: DayState[];
  /** When Patchboard started watching. */
  since: number;
  now: number;
  /** Newest first. */
  entries: HistoryEntry[];
}

export interface UptimeData {
  /** Local midnight of each day, oldest first. */
  days: number[];
  /** When Patchboard started recording state changes. */
  since: number;
  containers: Record<string, DayState[]>;
}

export interface WeatherDay {
  date: string;
  high: number;
  low: number;
  code: number;
  precipPct: number;
  /** Local ISO times. */
  sunrise?: string;
  sunset?: string;
  uvMax?: number;
  /** km/h */
  windMax?: number;
}

export interface WeatherHour {
  /** Local ISO time. */
  time: string;
  temp: number;
  code: number;
  precipPct: number;
}

export interface WeatherAlert {
  event: string;
  headline: string;
  /** NWS severity: Extreme, Severe, Moderate, Minor, Unknown. */
  severity: string;
  until?: string;
}

export interface WeatherData {
  label: string;
  /** All temperatures in °C; the browser converts. */
  tempNow: number;
  codeNow: number;
  feelsNow?: number;
  /** km/h */
  windNow?: number;
  humidityNow?: number;
  /** Degrees the wind blows from, 0 for north. */
  windDirNow?: number;
  /** °C */
  dewNow?: number;
  /** Percent of the sky covered. */
  cloudNow?: number;
  /** hPa, at sea level. */
  pressureNow?: number;
  /** The forecast point, to two decimals, and its height in meters. */
  lat?: number;
  lon?: number;
  elevation?: number;
  isDay?: boolean;
  hours?: WeatherHour[];
  days: WeatherDay[];
  alerts?: WeatherAlert[];
}

export interface ReleaseItem {
  id: string;
  source: 'sonarr' | 'radarr' | 'trakt';
  kind: 'episode' | 'movie';
  title: string;
  subtitle?: string;
  when: string; // ISO timestamp
  hasFile?: boolean;
  url?: string;
  /** Dedupe key so the same episode from Sonarr and Trakt shows once. */
  key: string;
  /** Other keys the same release may go by in another source (a title-based one, the film regardless of release type). */
  alt?: string[];
  /** Poster, through Patchboard's art proxy. */
  art?: string;
  /** Sonarr's episode id or Radarr's movie id, to search for it from Patchboard. */
  searchId?: number;
}

/** One item in Sonarr's or Radarr's download queue. */
export interface ArrQueueItem {
  id: number;
  title: string;
  /** 0 to 1. */
  progress: number;
  state: 'downloading' | 'queued' | 'paused' | 'importing' | 'warning' | 'failed';
  /** What's wrong, when it's stuck. */
  message?: string;
}

export interface ArrProblem {
  title: string;
  message: string;
}

export interface ArrData extends Partly {
  upcoming: ReleaseItem[];
  queueTotal: number;
  /** The queue, stuck items first, up to 20. */
  queue?: ArrQueueItem[];
  problems: ArrProblem[];
  health: { level: 'warning' | 'error' | 'notice'; message: string }[];
}

export type ArrApp = 'sonarr' | 'radarr';

/** A show in Sonarr or a film in Radarr. */
export interface LibraryItem {
  id: number;
  title: string;
  year?: number;
  monitored: boolean;
  /** Shows: still airing, ended or not started. Films: out, or not out yet. */
  status: 'airing' | 'ended' | 'upcoming' | 'out';
  /** Episodes on disk, or 1 when a film is. */
  have: number;
  /** Episodes aired so far, or 1 for a film. */
  total: number;
  /** Bytes on disk. */
  size: number;
  /** Network or studio. */
  by?: string;
  /** Milliseconds. */
  added?: number;
  art?: string;
  /** Its page in Sonarr or Radarr. */
  url: string;
}

/** One season of a show on the Library page. */
export interface SeasonInfo {
  number: number;
  monitored: boolean;
  /** Episodes on disk, aired so far, and in all. */
  have: number;
  aired: number;
  total: number;
  size: number;
}

export interface EpisodeInfo {
  id: number;
  season: number;
  number: number;
  title: string;
  /** When it airs or aired, in ms. */
  airs?: number;
  hasFile: boolean;
  monitored: boolean;
}

/** A show opened up: its seasons and every episode. */
export interface ShowDetail {
  seasons: SeasonInfo[];
  episodes: EpisodeInfo[];
}

export type HistoryEvent = 'grabbed' | 'imported' | 'failed' | 'deleted' | 'renamed' | 'ignored' | 'other';

/** Something Sonarr or Radarr did: grabbed a release, imported it, failed. */
export interface HistoryItem {
  id: number;
  event: HistoryEvent;
  at: number;
  title: string;
  /** S02E03 and the episode's name, or a film's year. */
  subtitle?: string;
  /** The release's own name. */
  release?: string;
  quality?: string;
  /** The indexer or download client it came through. */
  from?: string;
  /** Why it failed or went. */
  message?: string;
}

/** A monitored episode or film with no file. */
export interface WantedItem {
  /** The episode or film id, which a search takes. */
  id: number;
  title: string;
  /** S01E02 and its name, for an episode. */
  subtitle?: string;
  /** When it aired or came out, ISO. */
  when?: string;
  art?: string;
}

export interface WantedList {
  total: number;
  items: WantedItem[];
}

/** A Prowlarr indexer on the Library page. */
export interface Indexer {
  id: number;
  name: string;
  protocol: 'torrent' | 'usenet';
  enabled: boolean;
  /** Set while Prowlarr has set it aside after failing: when it tries again. */
  failingUntil?: number;
  failingSince?: number;
  queries?: number;
  grabs?: number;
  failed?: number;
  responseMs?: number;
}

export interface IndexerList {
  indexers: Indexer[];
}

export interface IndexerTest {
  id: number;
  name: string;
  ok: boolean;
  error?: string;
}

export type SubtitleKind = 'episodes' | 'movies';

export interface SubtitleLang {
  /** Two-letter code: en, fr. */
  code: string;
  name: string;
  forced?: boolean;
  /** For the hard of hearing. */
  hi?: boolean;
}

/** An episode or film Bazarr has no subtitles for yet, in some language. */
export interface SubtitleItem {
  /** "series:episode" for an episode, the Radarr id for a film. */
  id: string;
  title: string;
  subtitle?: string;
  missing: SubtitleLang[];
}

export interface SubtitleList {
  items: SubtitleItem[];
  total: number;
}

/** A show or film found by name, to add. */
export interface FoundItem {
  /** TVDB id for a show, TMDB id for a film. */
  key: number;
  title: string;
  year?: number;
  overview?: string;
  by?: string;
  seasons?: number;
  art?: string;
  /** Already in the library. */
  have: boolean;
}

export interface ArrOptions {
  profiles: { id: number; name: string }[];
  folders: { path: string; free?: number }[];
}

export interface Stream {
  /** The library item, when the source can open its own title. */
  itemId?: string;
  user: string;
  title: string;
  subtitle?: string;
  progress: number;
  /** Playback timing supplied by the source, in seconds. */
  positionSec?: number;
  durationSec?: number;
  state: 'playing' | 'paused' | 'buffering';
  transcode: boolean;
  thumb?: string;
  /** The server's session, to stop it from the Media page. */
  session?: string;
  /** The device or app it plays on. */
  device?: string;
}

export type MediaServerId = 'plex' | 'jellyfin' | 'emby';

/** A library on Plex, Jellyfin or Emby, for the Media page. */
export interface MediaLibrary {
  server: MediaServerId;
  id: string;
  name: string;
  kind: 'movies' | 'shows' | 'music' | 'photos' | 'other';
  /** Films, shows or albums in it, when the server says. */
  count?: number;
  scanning?: boolean;
  scannedAt?: number;
  canScan: boolean;
}

/** One library opened: what it holds and what came in last. */
export interface LibraryDetail {
  /** Episodes in a shows library. */
  episodes?: number;
  /** Tracks in a music library. */
  tracks?: number;
  /** The folders it reads, as the server sees them. */
  folders: string[];
  /** Newest first. */
  recent: RecentItem[];
}

/** Each server's libraries, or why they couldn't be read. */
export interface MediaLibraries {
  servers: { id: MediaServerId; name: string; libraries: MediaLibrary[]; error?: string; canScan: boolean; canOpen: boolean }[];
}

export interface RecentItem {
  id: string;
  title: string;
  subtitle?: string;
  type: string;
  addedAt: number;
  thumb?: string;
  /** A show's episodes that came in together, when more than one: the poster stands for the show. */
  episodes?: number;
}

/** One play on a media server, newest first in a list. */
export interface Play {
  user: string;
  title: string;
  subtitle?: string;
  /** When it was played, ms. */
  at: number;
  itemId?: string;
  thumb?: string;
}

/** What a media server holds. */
export interface LibraryCounts {
  movies: number;
  shows: number;
  episodes: number;
  songs?: number;
}

export interface TautulliData {
  streams: Stream[];
  recent: RecentItem[];
  /** The last plays, newest first. */
  watched?: Play[];
  library?: LibraryCounts;
  /** Plex: after the web app's address, then the item id, opens that title. Missing until Plex's server id is known. */
  itemPath?: string;
  /** The server's address from Connections, when it's https: one that opens away from home too. */
  webUrl?: string;
}

/** Jellyfin and Emby: the Plex shape plus the episodes you watch next. */
export interface MediaServerData extends TautulliData {
  nextUp: RecentItem[];
  /** Appended to the app's address, then the item id, to open it in the server's web app. */
  itemPath: string;
}

/** One entry from an RSS or Atom feed. */
export interface FeedItem {
  title: string;
  link?: string;
  at: number;
  /** The feed's own name. */
  source: string;
}

/** A GitHub project's newest release. */
/** One release of an image's project, for what an update brings. */
export interface ReleaseNote {
  version: string;
  name?: string;
  at: number;
  url: string;
  /** Markdown, capped; the browser sanitizes it before drawing. */
  body: string;
  prerelease: boolean;
}

export interface ReleaseInfo {
  repo: string;
  version: string;
  name?: string;
  at: number;
  url: string;
  prerelease?: boolean;
  /** The project has no releases. */
  none?: boolean;
}

export interface ActiveTorrent {
  name: string;
  progress: number;
  speed: number;
  etaSec: number;
}

export interface HaEntity {
  id: string;
  name: string;
  state: string;
  unit?: string;
  deviceClass?: string;
  changedAt: number;
  /** The few attributes the Thermostat and Shades widgets read. */
  attrs?: { current?: number; target?: number; min?: number; max?: number; step?: number; action?: string; position?: number };
}

/** One AxeOS miner (BitAxe and kin), as its local API reports it. */
export interface Miner {
  url: string;
  name: string;
  model?: string;
  version?: string;
  /** False when it didn't answer this time. */
  ok: boolean;
  error?: string;
  /** Gigahashes a second. */
  hashGh: number;
  tempC?: number;
  vrTempC?: number;
  powerW?: number;
  fanPct?: number;
  /** As AxeOS writes it: "4.29G". */
  bestDiff?: string;
  accepted: number;
  rejected: number;
  uptimeSec?: number;
}

export interface MinerData {
  miners: Miner[];
}

/** Where a miner's hashrate history is kept. */
export const minerKey = (name: string): string => `miner.hash:${name}`;

/** The ASIC's temperature: amber from 65 °C, red from 70, where AxeOS itself starts to throttle. */
export const MINER_WARM_C = 65;
export const MINER_HOT_C = 70;

/** One item on a Home Assistant to-do list. */
export interface TodoItem {
  uid: string;
  summary: string;
  done: boolean;
  due?: string;
}

export interface HomeAssistantData {
  /** Only the entities pinned to a Home Assistant widget. */
  entities: HaEntity[];
  /** How many entities Home Assistant has in all. */
  total: number;
  /** 3D printers Home Assistant knows, through the Bambu Lab integration. */
  printers?: Printer[];
}

/** A 3D printer and the print on it. Temperatures keep Home Assistant's unit. */
export interface Printer {
  /** Home Assistant's name for it, the shared start of its entity ids. */
  id: string;
  name: string;
  online: boolean;
  /** idle, prepare, running, pause, finish, failed, offline or unknown. */
  status: string;
  /** What it's doing within a print, as Bambu names it: heatbed_preheating, printing… */
  stage?: string;
  /** The print's name, tidied from its file names. */
  task?: string;
  /** 0 to 100. */
  progress?: number;
  minutesLeft?: number;
  layer?: number;
  layers?: number;
  nozzle?: PrinterTemp;
  bed?: PrinterTemp;
  /** The printer reports an error. */
  error: boolean;
  /** Its error messages, when Home Assistant has the words. */
  errors?: string[];
  /** The print's preview picture, through Patchboard. */
  cover?: string;
  /** Filament loaded in the AMS, in slot order. */
  trays?: PrinterTray[];
  /** When the status last changed, ms. */
  since: number;
}

export interface PrinterTemp {
  now: number;
  target: number;
  unit: string;
}

export interface PrinterTray {
  name: string;
  /** #rrggbb, when known. */
  color?: string;
  active: boolean;
}

export interface Car {
  vin: string;
  name: string;
  battery: number;
  rangeMi: number;
  /** Tesla's own word: Charging, Complete, Disconnected, Stopped, Starting, NoPower. */
  charging: string;
  minutesToFull?: number;
  chargeKw?: number;
  limit: number;
  insideC?: number;
  outsideC?: number;
  climateOn: boolean;
  locked: boolean;
  sentry: boolean;
  odometerMi: number;
  driving: boolean;
  asleep: boolean;
  updatedAt: number;
  /** What the climate is set to, in °C. */
  setC?: number;
  /** Tire pressures in bar, front left to rear right. */
  tires?: Record<TirePos, number>;
  /** "Model 3", from the car's own configuration. */
  model?: string;
  /** The built-in drawing to show (shared/car-art.ts): the one picked in TESSIE_CAR, else matched by model. None draws the outline. */
  art?: string;
  /** Tesla's trim badge, e.g. "50" or "74d". */
  trim?: string;
  /** Charge that can be used now, which reads lower than `battery` in the cold. */
  usable?: number;
  /** This charging session: energy added, and the charger's volts and amps. */
  addedKwh?: number;
  volts?: number;
  amps?: number;
  /** A cable is in the port. */
  cable?: boolean;
  portOpen?: boolean;
  /** What stands open: doors, the frunk and the trunk. */
  open?: Partial<Record<'fl' | 'fr' | 'rl' | 'rr' | 'frunk' | 'trunk', boolean>>;
  /** Where it's parked: your saved name for the place, or the town. Never the street. */
  parked?: string;
  /** The last week's drives, newest first. */
  drives?: Drive[];
}

/** One drive: when, how far (miles), the energy it took (kWh), and the charge before and after. */
export interface Drive {
  start: number;
  end: number;
  mi: number;
  kwh?: number;
  battery?: [number, number];
}

export type TirePos = 'fl' | 'fr' | 'rl' | 'rr';
export const TIRES: TirePos[] = ['fl', 'fr', 'rl', 'rr'];

/** Where a car's history is kept: car.battery:<vin>, car.tire.fl:<vin>. */
export const carKey = (what: 'battery' | 'range' | 'inside' | 'outside' | `tire.${TirePos}`, vin: string): string => `car.${what}:${vin}`;

/** One internet speed test, in megabits per second and milliseconds. */
export interface SpeedRun {
  at: number;
  down: number;
  up: number;
  ping?: number;
  jitter?: number;
  /** Percent of packets lost. */
  loss?: number;
  /** Speedtest Tracker's verdict against your thresholds, when you set some. */
  healthy?: boolean;
  server?: string;
  isp?: string;
}

/** One Immich job queue: thumbnails, face detection and so on. */
export interface ImmichQueue {
  name: string;
  active: number;
  /** Waiting plus delayed. */
  waiting: number;
  failed: number;
  paused: boolean;
}

export interface ImmichData {
  photos: number;
  videos: number;
  /** Bytes the library takes. */
  usage: number;
  version?: string;
  /** Empty when the key can't read queues. */
  queues: ImmichQueue[];
  webUrl: string;
}

export interface SpeedData {
  latest: SpeedRun | null;
  /** When the newest test failed, if it did. */
  lastFailed?: number;
  /** The last 24 hours, oldest first. */
  runs: SpeedRun[];
}

/** A request waiting in Overseerr or Jellyseerr. */
export interface SeerrRequest {
  id: number;
  kind: 'movie' | 'tv';
  title: string;
  year?: number;
  by: string;
  at: number;
  seasons?: number[];
  is4k: boolean;
  /** Poster through Patchboard's art proxy. */
  art?: string;
  /** Its page in Overseerr or Jellyseerr. */
  href?: string;
}

export interface SeerrData {
  pending: number;
  processing: number;
  requests: SeerrRequest[];
  /** Approved and not here yet, newest first. */
  coming?: SeerrRequest[];
}

/** A page of requests on the Requests page: the newest hundred, and how many there are. */
export interface RequestList {
  total: number;
  items: SeerrRequest[];
}

/** A film or show found to ask for, and how far along it already is. */
export interface AskItem {
  /** Its TMDB id. A show and a film can share one, so `kind` goes with it. */
  key: number;
  kind: 'movie' | 'tv';
  title: string;
  year?: number;
  overview?: string;
  art?: string;
  state: 'new' | 'asked' | 'coming' | 'partial' | 'here' | 'blocked';
  /** Its page in Overseerr or Jellyseerr. */
  href?: string;
}

/** Pi-hole or AdGuard Home: the last day's queries and whether blocking is on. */
export interface DnsData {
  kind: 'pihole' | 'adguard';
  queries: number;
  blocked: number;
  /** Percent of queries blocked. */
  pct: number;
  protecting: boolean;
  /** When a timed pause ends. Unset while blocking is on, or when it is off with no timer. */
  resumesAt?: number;
  /** Domains on the blocklists (Pi-hole). */
  listSize?: number;
}

/** What blocked a query: a blocklist, your own list, a rule, the upstream server, a blocked service, or safe browsing. */
export type DnsBlockedBy = 'list' | 'yours' | 'rule' | 'upstream' | 'service' | 'safety';

export interface DnsQuery {
  id: string;
  at: number;
  domain: string;
  /** The device's name when the blocker knows it, else its address. */
  client: string;
  blocked: boolean;
  by?: DnsBlockedBy;
}

export interface DnsLog {
  queries: DnsQuery[];
}

/** Your own exact-domain lists. `other` counts AdGuard rules the page leaves alone. */
export interface DnsLists {
  allow: string[];
  deny: string[];
  other?: number;
}

export type KumaState = 'up' | 'down' | 'pending' | 'maintenance' | 'unknown';

export interface KumaMonitor {
  id: number | string;
  name: string;
  group: string;
  status: KumaState;
  ping?: number;
  /** Percent up over the last 24 hours. */
  uptime24?: number;
  /** When the current state began, as far back as the beats go. */
  since?: number;
  /** A job: when it last ran, or last checked in. */
  last?: number;
  /** Kuma's message for the last beat, when it isn't up. */
  msg?: string;
  /** A job that checked in on time and said it failed, rather than one that went quiet. */
  reported?: boolean;
  /** The last beats, oldest first. */
  beats: Exclude<KumaState, 'unknown'>[];
}

export interface UptimeKumaData extends Partly {
  /** The status page, to open from the widget. */
  link: string;
  monitors: KumaMonitor[];
}

/** Tracearr: media servers it watches, and violations nobody has handled. */
export interface TracearrData {
  /** There can be more violations than it listed. */
  more?: true;
  webUrl: string;
  servers: { id: string; name: string; type: string; status: 'up' | 'down' | 'unknown'; reason?: string; streams: number }[];
  violations: { id: string; severity: 'high' | 'warning'; rule: string; user: string; server: string; at: number }[];
}

/** An audiobook (or ebook) request in ReadMeABook. */
export interface BookRequest {
  id: string;
  title: string;
  author?: string;
  /** Who asked. */
  by?: string;
  /** ReadMeABook's own status, such as awaiting_approval, downloading or failed. */
  status: string;
  ebook?: boolean;
  /** When it arrived, or else when it last changed. */
  at: number;
  /** Percent, while downloading. */
  progress?: number;
  /** Why it failed, in ReadMeABook's words, links left out. */
  error?: string;
}

/** ReadMeABook: audiobook requests waiting, on the way, failed and arrived. */
export interface ReadMeABookData extends Partly {
  webUrl: string;
  waiting: number;
  active: number;
  failed: number;
  completed: number;
  waitingList: BookRequest[];
  activeList: BookRequest[];
  failedList: BookRequest[];
  /** The latest to arrive, newest first. */
  arrived: BookRequest[];
  /** Its own health check, with an admin's token. */
  health?: 'healthy' | 'degraded' | 'unhealthy';
  issues?: string[];
  /** A second token that can approve is saved: waiting rows get Approve. */
  canApprove?: boolean;
}

/** An IRC network Autobrr listens on for announces. Only enabled ones are kept. */
export interface AutobrrNetwork {
  id: number;
  name: string;
  connected: boolean;
  /** Autobrr's own verdict: connected, and watching its announce channels. */
  healthy: boolean;
  /** Not healthy for longer than a reconnect takes, so worth saying. */
  down: boolean;
  /** Connected since, or else when Patchboard first saw it unhealthy. */
  since?: number;
  /** Its enabled channels, with Autobrr's state for each (Monitoring, Joining, InviteFailed and so on). */
  channels: { name: string; state: string; monitoring: boolean }[];
  /** Autobrr's own words for what went wrong, links, hosts and keys left out. */
  errors: string[];
}

/** A release Autobrr sent to a download client. */
export interface AutobrrPush {
  id: number;
  name: string;
  /** The download client, or else the action's name. */
  client?: string;
  filter?: string;
  indexer?: string;
  at: number;
}

/** Autobrr: IRC networks and feeds it reads, and what it grabbed. */
export interface AutobrrData {
  webUrl: string;
  networks: AutobrrNetwork[];
  /** Enabled filters. */
  filters: number;
  /** Enabled feeds that Autobrr runs. */
  feeds: number;
  /** Feeds read on time, by id. */
  goodFeeds?: number[];
  /** Feeds that haven't been read for several of their intervals: Autobrr only notes a good read. */
  staleFeeds: { id: number; name: string; intervalMin: number; lastRun?: number }[];
  /** Releases sent to a client in the last 24 hours. */
  grabbedToday: number;
  /** grabbedToday hit the page size, so there were at least that many. */
  grabbedMore?: boolean;
  /** Releases sent to a client in the last 48 hours, for Changes. */
  grabbedTwoDays?: number;
  /** grabbedTwoDays hit the page size, so there were at least that many. */
  grabbedTwoDaysMore?: boolean;
  /** The latest releases sent, newest first. */
  recent: AutobrrPush[];
}

/** Something Maintainerr is about to delete. on is the calendar day, YYYY-MM-DD. */
export interface LeavingItem {
  title: string;
  /** The collection it leaves with. */
  collection: string;
  on: string;
  /** A film's year, when the media server has it. */
  year?: number;
}

/** A Maintainerr collection that deletes what it holds after a set number of days. */
export interface MaintainerrCollection {
  id: number;
  title: string;
  /** Everything in it now. */
  items: number;
  /** How many go on each day, soonest first. */
  days: { on: string; n: number }[];
  /** The first few to go, with their titles, soonest first. */
  next: LeavingItem[];
}

/** Maintainerr: its active collections that delete, and what goes soonest. */
export interface MaintainerrData {
  webUrl: string;
  collections: MaintainerrCollection[];
  /** The soonest few across every collection. */
  leaving: LeavingItem[];
}

/** Whole days from today (local time) to a YYYY-MM-DD day: 0 today, 1 tomorrow, below 0 overdue. */
export function daysUntil(on: string, now = Date.now()): number {
  const [y, m, d] = on.split('-').map(Number);
  const t = new Date(now);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(t.getFullYear(), t.getMonth(), t.getDate())) / 86_400_000);
}

/** A bookmark in Linkding. */
export interface LinkdingBookmark {
  id: number;
  url: string;
  /** Its title, or the page's own when the bookmark has none. */
  title: string;
  description?: string;
  tags: string[];
  unread?: boolean;
  /** When it was added. */
  at: number;
  /** The file name of the favicon Linkding keeps, served through /api/img/linkding. */
  favicon?: string;
}

/** Linkding: how many bookmarks, how many unread, and the latest added. */
export interface LinkdingData {
  webUrl: string;
  bookmarks: number;
  unread: number;
  /** The newest first. */
  latest: LinkdingBookmark[];
}

/** A Syncthing folder. failing counts files it can't sync. */
export interface SyncFolder {
  id: string;
  label: string;
  state: 'idle' | 'syncing' | 'failing' | 'error' | 'paused';
  bytes: number;
  /** Percent in sync. */
  pct: number;
  failing: number;
  error?: string;
  /** Syncthing is done with it and has no errors, though a device may still hold files it needs. */
  clean?: true;
  /** Syncthing gave no status for it this time. */
  noStatus?: true;
}

export interface SyncDevice {
  id: string;
  name: string;
  connected: boolean;
  paused: boolean;
  lastSeen?: number;
}

export interface SyncthingData {
  webUrl: string;
  folders: SyncFolder[];
  devices: SyncDevice[];
}

/** A Proxmox VE node. CPU is a 0 to 1 share of its cores. */
export interface ProxmoxNode {
  name: string;
  online: boolean;
  cpu: number;
  cores: number;
  mem: number;
  maxmem: number;
  uptime: number;
}

/** A VM or LXC container on Proxmox. */
export interface ProxmoxGuest {
  vmid: number;
  name: string;
  kind: 'vm' | 'lxc';
  node: string;
  running: boolean;
  cpu: number;
  mem: number;
  maxmem: number;
  uptime: number;
}

export interface ProxmoxData {
  nodes: ProxmoxNode[];
  guests: ProxmoxGuest[];
  webUrl: string;
}

/** One drive as Scrutiny sees it. */
export interface DriveHealth {
  id: string;
  /** Device name without /dev/: sda, nvme0n1. */
  name: string;
  model: string;
  capacity: number;
  /** Scrutiny's collector host, when several machines report. */
  host?: string;
  /** failed: the drive's own SMART check failed. warn: Scrutiny's thresholds did. */
  status: 'ok' | 'warn' | 'failed';
  temp?: number;
  hours?: number;
  checkedAt?: number;
}

export interface ScrutinyData {
  drives: DriveHealth[];
  webUrl: string;
}

export interface GlancesDisk {
  mount: string;
  used: number;
  size: number;
  pct: number;
}

/** One machine running Glances. */
export interface GlancesHost {
  url: string;
  ok: boolean;
  error?: string;
  name: string;
  os: string;
  cpuPct: number;
  cores?: number;
  /** Five-minute load average. */
  load?: number;
  memPct: number;
  memUsed: number;
  memTotal: number;
  /** Fullest first. */
  disks: GlancesDisk[];
  /** Bytes per second across the physical interfaces. */
  rx: number;
  tx: number;
  /** The hottest temperature sensor. */
  tempC?: number;
  uptime?: string;
  /** Its disks couldn't be read this time. */
  disksUnread?: true;
}

export interface GlancesData {
  hosts: GlancesHost[];
}

/** One UPS from NUT. */
export interface Ups {
  name: string;
  model: string;
  /** The power is out and it runs on battery. */
  onBattery: boolean;
  lowBattery: boolean;
  /** The UPS asks for a new battery. */
  replaceBattery: boolean;
  charging: boolean;
  /** Percent. */
  charge?: number;
  runtimeSec?: number;
  loadPct?: number;
  watts?: number;
  inputVolts?: number;
}

export interface NutData extends Partly {
  ups: Ups[];
}

/**
 * A storage system in one shape, whatever runs it: Unraid, Synology or QNAP.
 * One Storage widget and one set of alert rules read them all.
 */
export interface NasVolume {
  name: string;
  used: number;
  total: number;
  /** A volume the system itself reports as degraded or crashed. */
  status?: 'ok' | 'warn' | 'failed';
  detail?: string;
}

export interface NasDisk {
  name: string;
  model?: string;
  role?: 'parity' | 'data' | 'cache';
  status: 'ok' | 'warn' | 'failed';
  /** The system's own word for a problem, when there is one. */
  detail?: string;
  /** Missing while a disk is spun down. */
  tempC?: number;
  /** True for an SSD or NVMe drive, false for a hard drive; missing when the source doesn't say. */
  solid?: boolean;
}

export interface NasSystem extends Partly {
  platform: 'Unraid' | 'Synology' | 'QNAP';
  name: string;
  webUrl: string;
  /** Set when the system as a whole is not in service, e.g. a stopped array. */
  state?: string;
  volumes: NasVolume[];
  disks: NasDisk[];
}

export interface Limits {
  poolWarnPct: number;
  poolCritPct: number;
  diskWarnC: number;
  diskCritC: number;
  /** The same pair for SSD and NVMe drives, which run hotter. */
  ssdWarnC?: number;
  ssdCritC?: number;
  /** A tire under this many psi is low; 0 turns the check off. */
  tireLowPsi?: number;
  /** A tire this many psi under the fullest is low; 0 turns the check off. */
  tireSpreadPsi?: number;
  /** Days a Syncthing device may go without syncing; 0 turns the check off. */
  syncQuietDays?: number;
  /** The same, per device: lowercase name or device ID to days (shared/sync.ts). */
  syncDeviceDays?: Record<string, number>;
}

/** A drive's warning and alarm temperatures: the SSD pair for a solid-state drive, the hard drive pair for the rest, including a drive of unknown kind. */
export function driveLimits(l: Pick<Limits, 'diskWarnC' | 'diskCritC' | 'ssdWarnC' | 'ssdCritC'>, solid?: boolean): { warnC: number; critC: number } {
  return solid ? { warnC: l.ssdWarnC ?? 65, critC: l.ssdCritC ?? 75 } : { warnC: l.diskWarnC, critC: l.diskCritC };
}

/** For a source that doesn't say what kind a drive is: "SSD" or "NVMe" in the model name means solid-state. */
export function solidFromModel(model?: string): true | undefined {
  return model && /SSD|NVMe/i.test(model) ? true : undefined;
}

/** The sources that report a NasSystem. */
export const NAS_SOURCES = ['unraid', 'synology', 'qnap'] as const;

/** One Docker environment in Portainer. */
export interface PortainerEnv {
  id: number;
  name: string;
  up: boolean;
  running: number;
  stopped: number;
  unhealthy: number;
  stacks: number;
  docker?: string;
  snapshotAt?: number;
}

export interface PortainerData extends Partly {
  envs: PortainerEnv[];
  webUrl: string;
}

/** A firing alert from Netdata, Prometheus or Grafana. */
export interface MonitorAlert {
  id: string;
  name: string;
  severity: 'critical' | 'warn';
  detail?: string;
  instance?: string;
  since?: number;
}

export interface MonitorData {
  alerts: MonitorAlert[];
  webUrl: string;
}

export interface UnifiDevice {
  id: string;
  name: string;
  model?: string;
  online: boolean;
  site: string;
}

export interface UnifiData extends Partly {
  clients: number;
  devices: UnifiDevice[];
  sites: number;
  webUrl: string;
  /** The first site's internet and WAN, when the console gives it. */
  health?: UnifiHealth;
}

export interface UnifiHealth {
  /** ok, warning or error for each part: wan, www (the internet), wlan, lan, vpn. */
  status: { part: string; status: string }[];
  wanIp?: string;
  isp?: string;
  latencyMs?: number;
  /** Seconds the internet connection has been up. */
  uptimeSec?: number;
  /** Bytes a second through the WAN port right now. */
  downBps?: number;
  upBps?: number;
  wlanClients?: number;
  lanClients?: number;
  /** The gateway's last speed test in Mbit/s, and when it ran (ms). */
  speedtest?: { down: number; up: number; at?: number };
}

export interface TailnetDevice {
  id: string;
  name: string;
  os?: string;
  online: boolean;
  lastSeen?: number;
  /** When its node key expires; missing when expiry is off. */
  keyExpires?: number;
  update: boolean;
}

export interface TailnetData extends Partly {
  devices: TailnetDevice[];
}

/** Who is listening: Audiobookshelf or Navidrome. Progress -1 means unknown. */
/** An audiobook started and not finished. */
export interface BookProgress {
  id: string;
  title: string;
  author?: string;
  /** 0 to 1. */
  progress: number;
  /** Last listened, ms. */
  at: number;
}

/** An album played lately. */
export interface AlbumPlay {
  title: string;
  artist?: string;
  at?: number;
}

export interface ListeningData {
  streams: Stream[];
  /** Audiobookshelf: books in progress, most recent first. */
  inProgress?: BookProgress[];
  /** Navidrome: albums played lately. */
  albums?: AlbumPlay[];
}

export interface Book {
  title: string;
  author?: string;
  /** Through Patchboard's image proxy. */
  cover?: string;
  /** How far through, 0 to 1, where the app knows (Kavita, Komga). */
  progress?: number;
}

export interface BooksData {
  books: Book[];
  source: 'Hardcover' | 'Goodreads' | 'Kavita' | 'Komga';
  webUrl: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  start: number;
  end?: number;
  allDay: boolean;
  location?: string;
  /** The calendar's own name, when it gives one. */
  calendar?: string;
}

export interface CalendarData {
  events: CalendarEvent[];
  /** Calendar addresses that could not be read this time. */
  failed: number;
}

export interface GiteaData {
  unread: number;
  repos: number;
  webUrl: string;
}

export interface PaperlessData {
  total: number;
  /** Documents still carrying the inbox tag. */
  inbox: number;
  webUrl: string;
}

export interface NextcloudData {
  version?: string;
  files: number;
  users: number;
  activeToday?: number;
  freeBytes?: number;
  appUpdates: number;
  webUrl: string;
}

export interface CarData extends Partly {
  cars: Car[];
}

export type DownloadClientId = 'qbit' | 'transmission' | 'deluge' | 'sabnzbd' | 'nzbget';

/** Any download client. Usenet clients report no seeding or upload. */
/** One unfinished download a client can pause, resume or remove. */
export interface QueueItem {
  /** The client's own id: a torrent's hash. */
  id: string;
  name: string;
  /** 0 to 1. */
  progress: number;
  speed: number;
  etaSec: number;
  state: 'downloading' | 'stalled' | 'queued' | 'paused' | 'errored';
}

/** What one download is doing, as the Downloads page shows it. */
export type DownloadState = 'downloading' | 'stalled' | 'queued' | 'checking' | 'paused' | 'seeding' | 'done' | 'errored';

/** One download, finished or not, from any client. */
export interface DownloadEntry {
  /** The client's own id: a torrent's hash, an NZB's id. */
  id: string;
  name: string;
  state: DownloadState;
  /** 0 to 1. */
  progress: number;
  /** Bytes in all, and bytes downloaded. */
  size: number;
  done: number;
  /** Bytes a second. */
  down: number;
  up: number;
  /** Seconds left, or -1 when unknown. */
  etaSec: number;
  /** Uploaded over downloaded, for a torrent. */
  ratio?: number;
  /** Bytes uploaded in all, for a torrent. */
  uploaded?: number;
  category?: string;
  /** When it was added, in ms. */
  added?: number;
  /** The tracker's host, for a torrent. */
  tracker?: string;
  /** What the client says went wrong. */
  error?: string;
  /** Usenet: the job sits in the client's history rather than its queue. */
  history?: boolean;
}

/** Everything in one client, for the Downloads page. */
export interface DownloadList {
  kind: 'torrent' | 'usenet';
  entries: DownloadEntry[];
}

export type FilePriority = 'skip' | 'normal' | 'high';

export interface TorrentFile {
  /** The client's own number for the file. */
  index: number;
  name: string;
  size: number;
  /** 0 to 1. */
  progress: number;
  priority: FilePriority;
}

/** One torrent opened up: its files, its own speed limits and its category. */
export interface TorrentDetail {
  files: TorrentFile[];
  /** Bytes a second; 0 means it has no limit of its own. */
  limits: { down: number; up: number };
  category?: string;
  /** The client's categories, when it keeps them (qBittorrent). */
  categories?: string[];
}

export type TorrentChange = { files: number[]; priority: FilePriority } | { category: string } | { limits: { down: number; up: number } };

/** What can be done to one download: delete removes its files too. */
export type EntryAction = 'pause' | 'resume' | 'remove' | 'delete';

export interface QbitData {
  kind?: 'torrent' | 'usenet';
  /** Unfinished downloads with their ids, errored first, up to 20. Clients that can act on one item report these. */
  items?: QueueItem[];
  /** qBittorrent's alternative speed limits are on. */
  altSpeed?: boolean;
  /** Everything is paused, by Patchboard or by hand. */
  paused?: boolean;
  down: number;
  up: number;
  downloading: number;
  seeding: number;
  stalled: number;
  errored: string[];
  active: ActiveTorrent[];
}

export interface FeedEntry {
  id: number;
  title: string;
  url: string;
  feed: string;
  feedId?: number;
  category: string;
  categoryId?: number;
  publishedAt: string;
  readingTime: number;
  /** A picture for the card: an image enclosure or the article's first image. */
  image?: string;
  content?: string;
}

export interface FeedCategory {
  id: number;
  title: string;
  unread: number;
}

export interface FeedsResponse {
  /** Unread in Miniflux for this view (all, or one category), counting articles not loaded yet. */
  total: number;
  entries: FeedEntry[];
  categories: FeedCategory[];
  /** Feeds with unread articles, for the feed filter. */
  feeds?: FeedCategory[];
}

/** Narrowing the Feeds page beyond a category. */
export interface FeedFilter {
  feedId?: number;
  /** Only articles published within this many hours. */
  withinHours?: number;
  search?: string;
}

export interface MinifluxData {
  unread: number;
  entries: FeedEntry[];
}

export interface MailMessage {
  id: string;
  from: string;
  subject: string;
  preview: string;
  receivedAt: string;
  unread: boolean;
}

export interface FastmailData {
  unread: number;
  messages: MailMessage[];
  webUrl: string;
}

export interface TraktData {
  upcoming: ReleaseItem[];
}

export interface FrigateEvent {
  id: string;
  camera: string;
  /** What Frigate saw: person, car, dog. */
  label: string;
  /** A face or plate Frigate recognized. */
  name?: string;
  at: number;
  /** Confidence, 0 to 100. */
  score?: number;
  zones: string[];
}

export interface FrigateData {
  webUrl?: string;
  /** detect: the camera looks for objects, so it has events. */
  cameras: { name: string; fps: number; online: boolean; detect?: boolean }[];
  /** The last day's events, newest first. */
  events?: FrigateEvent[];
}

export type AlertLevel = 'critical' | 'warn' | 'info';

export interface Alert {
  id: string;
  level: AlertLevel;
  title: string;
  /** The title's English template and values, for a browser in another language. */
  say?: { key: string; vars?: Record<string, string | number> };
  /** Identifier the title starts with (a container or camera name), set in mono. */
  subject?: string;
  detail?: string;
  /** Since when it has been wrong, as its app or Docker says. Many can't say. */
  since?: number;
  /** When Patchboard first noticed it. Every alert the server sends has one; it lasts over a restart (server/noticed.ts). */
  seen?: number;
  /** When it was last confirmed, set while its source or its reading can't be had. */
  stale?: number;
  href?: string;
  source: SourceId | 'patchboard';
  /** How this server is guarded, or what someone did: for whoever runs it. A household device is never sent one (server/viewers.ts). */
  admin?: true;
  /** Said for the people in the house, about an app they use (server/house-alerts.ts): the name in it is translated too. */
  house?: true;
  /** Whoever runs the server was sent this one. Only on a household device's alerts. */
  told?: true;
}

export interface ChangeEvent {
  id: number;
  at: number;
  kind: 'container.stopped' | 'container.started' | 'container.restarted' | 'container.unhealthy' | 'container.recovered' | 'container.action';
  subject: string;
  detail?: string;
}

export interface Service {
  name: string;
  /** Short name for the patch-row tape; defaults to a shortened name. */
  label?: string;
  href?: string;
  icon?: string;
  container?: string;
  description?: string;
  /** Containers that are meant to exit (one-shot jobs) never raise an alert. */
  expectStopped?: boolean;
  /**
   * Reachability check. By default Patchboard checks hrefs on private or
   * tailnet addresses and on CHECK_DOMAINS. `false` turns it off, `true`
   * forces it on, a URL checks that address instead of href.
   */
  check?: boolean | string;
  /** Where the entry came from: the YAML catalog (default), Docker labels, or added in the UI. */
  source?: 'yaml' | 'labels' | 'ui';
}

export interface Bookmark {
  name: string;
  href: string;
  icon?: string;
  /** Added in the UI, or from services.yaml (default). */
  source?: 'yaml' | 'ui';
}

export interface Catalog {
  groups: { name: string; services: Service[] }[];
  dock: Bookmark[];
  /** True when someone rearranged the apps in the UI (see shared/order.ts). */
  ordered?: boolean;
  /** Catalog group name -> the name it was given in the UI. */
  renamed?: Record<string, string>;
  /** Hidden in the UI, with the group each would return to. */
  hiddenApps?: { group: string; service: Service }[];
  hiddenDock?: Bookmark[];
  /** App or bookmark name -> icon chosen in the UI. */
  iconOverrides?: Record<string, string>;
  /** Apps with a live number set up in the UI. */
  statApps?: string[];
  /** A phone's own order of the groups and the apps in each, once arranged there. */
  phoneOrder?: { groups: string[]; apps: Record<string, string[]> };
}

export interface Links {
  dozzle?: string;
  fastmail?: string;
  miniflux?: string;
  sonarr?: string;
  radarr?: string;
}

export interface Snapshot {
  demo: boolean;
  /** A demo's start time. A page that sees it change reloads: the demo started over under it. */
  demoStarted?: number;
  /** Which pool the storage history follows, as "truenas:<name>" or "path:<mount>" (shared/pools.ts). */
  poolHistory?: string | null;
  generatedAt: number;
  sources: Partial<Record<SourceId, SourceState>>;
  alerts: Alert[];
  changes: ChangeEvent[];
  catalog: Catalog;
  links: Links;
  /** Container name -> pending image update. */
  updates: Record<string, ImageUpdate>;
  /** Containers held at the version they run: their updates stay quiet. */
  held?: string[];
  /** READ_ONLY=1, or a household device: the UI hides every control that changes something. */
  readOnly: boolean;
  /** Containers left out of Needs attention while they are stopped. */
  ignored?: string[];
  /** The ones among them that stay ignored after they run again. */
  ignoredAlways?: string[];
  /** Stopped from Patchboard, and not started since. */
  parked?: string[];
  /** Ids of alerts left out the same way: offline UniFi devices, until each is online again. */
  ignoredAlerts?: string[];
  /** What the Monitor feed leaves out, on every screen: a container, or one message from it. */
  feedMutes?: FeedMute[];
  /** This browser is a household device: it views, and may switch pinned lights and scenes when `lights` is true. */
  household?: { id: string; name: string; lights: boolean } & DeviceView;
  /** Settings, Alerts thresholds, so meters turn amber and red where alerts do. */
  limits?: Limits;
  /** What each page shows (its Customize button). */
  pages?: import('./pages.ts').Pages;
  /** The menu's order, and the pages it leaves out. */
  menu?: import('./menu.ts').Menu;
  /** This Patchboard: its version, and its own container's name when it runs in Docker. */
  self?: { version: string; container: string | null; check?: SelfCheck; /** Its container has a network of its own: localhost, asked from there, is Patchboard itself. */ ownNetwork?: boolean };
  /** The name in the header and the tab. */
  brand?: Brand;
  /** The boards, Home first, for the tabs over the board. */
  boards?: import('./board.ts').BoardRef[];
  /** The board saved last since this tab opened, so a wall display redraws it. */
  boardSaved?: { id: string; at: number };
  /** Features turned on by configuration alone (no polling): updates, runbook, dozzle, diun. */
  features?: string[];
  /** Wake-on-LAN device names, from WOL_DEVICES. */
  wake?: string[];
  /** Nobody has finished the first-run sheet on this server yet. */
  firstRun?: boolean;
}

/** A container muted in the Monitor feed, or with `shape`, one message from it (shared/feed.ts). */
export interface FeedMute {
  who: string;
  shape?: string;
  /** The message as it read when muted, to show in the list. */
  sample?: string;
  at: number;
}

export type ServerEvent =
  | { type: 'source'; state: SourceState }
  | { type: 'sources'; sources: Snapshot['sources'] }
  | { type: 'alerts'; alerts: Alert[]; ignored?: string[]; ignoredAlways?: string[]; parked?: string[]; ignoredAlerts?: string[] }
  | { type: 'changes'; changes: ChangeEvent[] }
  | { type: 'updates'; updates: Record<string, ImageUpdate>; held?: string[] }
  | { type: 'catalog'; catalog: Catalog }
  | { type: 'pages'; pages: import('./pages.ts').Pages }
  | { type: 'menu'; menu: import('./menu.ts').Menu }
  | { type: 'brand'; brand: Brand }
  | { type: 'boards'; boards: import('./board.ts').BoardRef[]; changed?: string }
  | { type: 'feedMutes'; mutes: FeedMute[] }
  // To one household device only: what it should show, changed from Settings.
  | ({ type: 'household'; id: string } & DeviceView);

/** One line of a Markets widget. A line that couldn't be priced has `failed`. */
export interface MarketQuote {
  /** The name you gave it, if any. */
  label?: string;
  symbol: string;
  /** The source's own name for it: Bitcoin, Apple Inc. */
  name?: string;
  price?: number;
  /** Percent, over `span`. */
  change?: number;
  currency?: string;
  /** Prices over `span`, oldest first, for a sparkline. */
  line?: number[];
  span?: '24h' | 'today' | '30d';
  failed?: string;
}

/** What a household device shows, set from Settings. A field left out is unset. */
export interface DeviceView {
  /** Where it opens, and the first page it swipes through: /, /b/<board>, /server, /monitor, /upcoming, /reading or /weather. */
  opens?: string;
  /** More pages, in order, that a swipe moves to. */
  pages?: string[];
  /** Seconds between pages when it turns them by itself. */
  rotate?: number;
  tint?: 'gray' | 'blue' | 'color';
  /** Night hours to dim for, like '22-7'. */
  dim?: string;
  /** An e-ink screen: no motion, redrawn once a minute; black on white, or a color panel's few inks. */
  screen?: 'eink' | 'eink-color';
  /** Which problems it shows: what the house uses, in household words, or none. Unset, all of them, as whoever runs the server sees them. */
  trouble?: 'here' | 'none';
  /** How it looks, set from Settings, Devices. A field left out stays as the device has it. */
  look?: DeviceLook;
  /** Changes with every save, so the device knows to follow. */
  rev?: number;
}

/** The parts of a device's look that can be set from another one. */
export interface DeviceLook {
  theme?: string;
  scheme?: 'auto' | 'dark' | 'light';
  density?: 'compact' | 'comfortable' | 'large';
  clock24?: boolean;
  temp?: 'f' | 'c' | 'both';
  /** A language code with a catalog: en, fr. */
  lang?: string;
  /** How dates and numbers are written, as a language tag. */
  locale?: string;
  /** Prices in this currency. */
  currency?: string;
}

/** One published Patchboard release and its notes (Markdown), from GitHub Releases. */
export interface SelfRelease {
  version: string;
  /** Unix ms. */
  at: number;
  notes: string;
  url: string;
}

/** The last time Patchboard asked its registry about its own image, and what it heard. */
export interface SelfCheck {
  at: number;
  state: 'current' | 'newer' | 'unknown';
  /** Why it couldn't tell, in a sentence. */
  reason?: string;
}

/** A key for the read-only API, as Settings lists it. */
export interface ApiKeyInfo {
  id: string;
  name: string;
  created: number;
  lastUsed?: number;
}

export interface Brand {
  /** Empty means Patchboard. */
  name?: string;
  /** The uploaded app icon's version, while one replaces the P. */
  icon?: string;
}
