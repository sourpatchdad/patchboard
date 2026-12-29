// The one line under each app tile: the most useful thing to know about that
// app right now. Trouble comes first; otherwise the app's own integration's
// number (streams, queue, unread), and failing that, how fast it answers or
// how long it has been up.

import { isMeant } from '../../shared/stopped.ts';
import { keepsRestarting, MEANT_TEXT, standingOf } from './services.ts';
import type {
  SourceId,
  ArrData,
  ChecksData,
  Container,
  FrigateData,
  MinifluxData,
  ImmichData,
  NextcloudData,
  GiteaData,
  PaperlessData,
  QbitData,
  Service,
  Snapshot,
  StatsData,
  TautulliData,
  DnsData,
  HomeAssistantData,
  ListeningData,
  PortainerData,
  ScrutinyData,
  SeerrData,
  SpeedData,
  SyncthingData,
  TracearrData,
  LinkdingData,
  AutobrrData,
  ReadMeABookData,
  MaintainerrData,
  UptimeKumaData,
} from '../../shared/types.ts';
import { daysUntil } from '../../shared/types.ts';
import { speed } from './format.ts';
import { lang, t, tn } from './i18n.ts';
import { dockerTime, shortStatus } from './services.ts';
import { locale } from './region.ts';

export type Tone = 'ok' | 'warn' | 'crit' | 'idle' | 'none';

export interface AppStat {
  tone: Tone;
  /** The line under the name. */
  text: string;
  /** Longer explanation for the tooltip and screen readers. */
  title: string;
  /** Diun reported a newer image. Shown as a marker, not in the line. */
  update?: boolean;
}

const data = <T>(snap: Snapshot, id: keyof Snapshot['sources']) => (snap.sources[id]?.ok ? (snap.sources[id]!.data as T) : null);

const num = (n: number) => n.toLocaleString(locale());

const ARRS = ['sonarr', 'radarr', 'lidarr', 'readarr'];
/** Downloads this app has and can't import. */
const stuckIn = (snap: Snapshot, s: Service): boolean => ARRS.includes(s.container ?? '') && !!data<ArrData>(snap, s.container as SourceId)?.problems.length;

/** What the app's own integration can say, keyed by container name. */
function integrationLine(snap: Snapshot, s: Service): string | null {
  const c = s.container ?? '';
  if (c === 'plex' || c === 'jellyfin' || c === 'emby') {
    const p = data<TautulliData>(snap, c === 'plex' ? 'tautulli' : c);
    if (!p) return null;
    return p.streams.length ? tn(p.streams.length, '{n} stream', '{n} streams') : t('Nobody watching');
  }
  if (c === 'sonarr' || c === 'radarr' || c === 'lidarr' || c === 'readarr') {
    const a = data<ArrData>(snap, c);
    if (!a) return null;
    if (a.problems.length) return t('{n} stuck', { n: a.problems.length });
    return a.queueTotal ? t('{n} queued', { n: a.queueTotal }) : t('Queue empty');
  }
  if (c === 'prowlarr') {
    const a = data<ArrData>(snap, 'prowlarr');
    if (!a) return null;
    const bad = a.health.filter((h) => h.level !== 'notice').length;
    return bad ? tn(bad, '{n} warning', '{n} warnings') : t('Indexers OK');
  }
  if (c === 'bazarr') {
    const a = data<ArrData>(snap, 'bazarr');
    return a ? (a.queueTotal ? t('{n} missing subs', { n: num(a.queueTotal) }) : t('Subtitles complete')) : null;
  }
  if (c === 'paperless' || c === 'paperless-ngx' || c === 'paperless-webserver') {
    const p = data<PaperlessData>(snap, 'paperless');
    return p ? (p.inbox ? t('{n} in inbox', { n: num(p.inbox) }) : tn(p.total, '{n} document', '{n} documents', { n: num(p.total) })) : null;
  }
  if (c === 'gitea' || c === 'forgejo') {
    const g = data<GiteaData>(snap, 'gitea');
    return g ? (g.unread ? t('{n} unread', { n: num(g.unread) }) : tn(g.repos, '{n} repo', '{n} repos')) : null;
  }
  if (c === 'nextcloud' || c === 'nextcloud-app') {
    const n = data<NextcloudData>(snap, 'nextcloud');
    return n ? (n.appUpdates ? tn(n.appUpdates, '{n} app update', '{n} app updates') : tn(n.files, '{n} file', '{n} files', { n: num(n.files) })) : null;
  }
  const dl = { qbittorrent: 'qbit', transmission: 'transmission', deluge: 'deluge', sabnzbd: 'sabnzbd', nzbget: 'nzbget' }[c] as SourceId | undefined;
  if (dl) {
    const q = data<QbitData>(snap, dl);
    if (!q) return null;
    if (q.paused) return t('Paused');
    if (q.downloading) return `↓ ${speed(q.down)}`;
    return q.kind === 'usenet' ? t('Queue empty') : t('{n} seeding', { n: q.seeding });
  }
  if (c === 'immich' || c === 'immich-server') {
    const im = data<ImmichData>(snap, 'immich');
    if (!im) return null;
    const busy = im.queues.reduce((n, q) => n + q.active + q.waiting, 0);
    return busy ? t('Processing {n}', { n: num(busy) }) : tn(im.photos, '{n} photo', '{n} photos', { n: num(im.photos) });
  }
  if (c === 'miniflux') {
    const m = data<MinifluxData>(snap, 'miniflux');
    return m ? (m.unread ? t('{n} unread', { n: num(m.unread) }) : t('All read')) : null;
  }
  if (c === 'audiobookshelf' || c === 'navidrome') {
    const l = data<ListeningData>(snap, c);
    return l ? (l.streams.length ? t('{n} listening', { n: l.streams.length }) : t('Nobody listening')) : null;
  }
  if (c === 'overseerr' || c === 'jellyseerr' || c === 'seerr') {
    const r = data<SeerrData>(snap, 'overseerr');
    return r ? (r.pending ? t('{n} waiting', { n: r.pending }) : r.processing ? t('{n} on the way', { n: r.processing }) : t('Nothing waiting')) : null;
  }
  if (c === 'homeassistant' || c === 'home-assistant') {
    const h = data<HomeAssistantData>(snap, 'homeassistant');
    return h ? tn(h.total, '{n} entity', '{n} entities', { n: num(h.total) }) : null;
  }
  if (c === 'readmeabook') {
    const r = data<ReadMeABookData>(snap, 'readmeabook');
    return r ? (r.waiting ? t('{n} waiting', { n: r.waiting }) : r.active ? t('{n} downloading', { n: r.active }) : t('Nothing waiting')) : null;
  }
  if (c === 'autobrr') {
    const a = data<AutobrrData>(snap, 'autobrr');
    if (!a) return null;
    const down = a.networks.filter((n) => n.down).length;
    if (down) return down === a.networks.length ? t('IRC down') : tn(down, '{n} network down', '{n} networks down');
    return a.grabbedToday ? t('{n} grabbed today', { n: `${a.grabbedToday}${a.grabbedMore ? '+' : ''}` }) : t('Nothing grabbed today');
  }
  if (c === 'maintainerr') {
    const m = data<MaintainerrData>(snap, 'maintainerr');
    if (!m) return null;
    const week = m.collections.reduce((n, x) => n + x.days.filter((d) => daysUntil(d.on) <= 6).reduce((k, d) => k + d.n, 0), 0);
    return week ? t('{n} leaving this week', { n: num(week) }) : t('Nothing leaving soon');
  }
  if (c === 'linkding') {
    const l = data<LinkdingData>(snap, 'linkding');
    return l ? tn(l.bookmarks, '{n} bookmark', '{n} bookmarks', { n: num(l.bookmarks) }) : null;
  }
  if (c === 'tracearr') {
    const tr = data<TracearrData>(snap, 'tracearr');
    if (!tr) return null;
    const down = tr.servers.filter((x) => x.status === 'down').length;
    return down ? tn(down, '{n} server down', '{n} servers down') : tr.violations.length ? t('{n} to review', { n: tr.violations.length }) : t('{n} streaming', { n: tr.servers.reduce((n, x) => n + x.streams, 0) });
  }
  if (c === 'uptime-kuma' || c === 'uptimekuma' || c === 'gatus') {
    const u = data<UptimeKumaData>(snap, c === 'gatus' ? 'gatus' : 'uptimekuma');
    if (!u) return null;
    const down = u.monitors.filter((m) => m.status === 'down').length;
    return down ? t('{n} down', { n: down }) : t('{n} up', { n: u.monitors.filter((m) => m.status === 'up').length });
  }
  if (c === 'pihole' || c === 'adguard' || c === 'adguardhome') {
    const d = data<DnsData>(snap, c === 'pihole' ? 'pihole' : 'adguard');
    return d ? (d.protecting ? t('{n}% blocked', { n: d.pct.toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }) : t('Blocking paused')) : null;
  }
  if (c === 'speedtest-tracker' || c === 'speedtest') {
    const sp = data<SpeedData>(snap, 'speedtest');
    return sp?.latest ? `↓ ${Math.round(sp.latest.down)} Mbps` : null;
  }
  if (c === 'scrutiny') {
    const sc = data<ScrutinyData>(snap, 'scrutiny');
    if (!sc) return null;
    const bad = sc.drives.filter((d) => d.status !== 'ok').length;
    return bad ? tn(bad, '{n} drive failing', '{n} drives failing') : tn(sc.drives.length, '{n} drive healthy', '{n} drives healthy');
  }
  if (c === 'portainer') {
    const pt = data<PortainerData>(snap, 'portainer');
    return pt ? t('{n} running', { n: pt.envs.reduce((n, e) => n + e.running, 0) }) : null;
  }
  if (c === 'syncthing') {
    const st = data<SyncthingData>(snap, 'syncthing');
    if (!st) return null;
    const bad = st.folders.filter((f) => f.state === 'error' || f.state === 'failing').length;
    const busy = st.folders.filter((f) => f.state === 'syncing').length;
    return bad ? t("{n} can't sync", { n: bad }) : busy ? t('{n} syncing', { n: busy }) : t('In sync');
  }
  if (c === 'frigate') {
    const f = data<FrigateData>(snap, 'frigate');
    if (!f) return null;
    const off = f.cameras.filter((x) => !x.online).length;
    return off ? t('{n} of {total} cameras offline', { n: off, total: f.cameras.length }) : tn(f.cameras.length, '{n} camera', '{n} cameras');
  }
  return null;
}

export function appStat(s: Service, snap: Snapshot, containers: Map<string, Container>, custom?: { text: string; tone: 'ok' | 'warn' | 'crit' } | null): AppStat {
  const ctr = s.container ? containers.get(s.container) : undefined;
  const ck = (snap.sources.checks?.data as ChecksData | null)?.services[s.name];
  const update = s.container ? snap.updates[s.container] : undefined;
  const withUpdate = (st: AppStat): AppStat => (update ? { ...st, update: true, title: `${st.title}. ${t('An image update is available.')}` } : st);

  // 1. Catalog says a container exists that Docker doesn't know.
  if (s.container && snap.sources.docker?.ok && !ctr) {
    return { tone: 'warn', text: t('No container “{name}”', { name: s.container }), title: t('The catalog names a container called {name}, but Docker has none. Check config/services.yaml.', { name: s.container }) };
  }

  // 2. The container itself.
  if (ctr && (ctr.state !== 'running' || keepsRestarting(ctr))) {
    const how = standingOf(ctr);
    if (isMeant(how)) return { tone: 'idle', text: t(MEANT_TEXT[how]), title: how === 'scheduled' ? t('{name} finished its last run: {status}', { name: s.name, status: ctr.status }) : `${s.name}: ${t(MEANT_TEXT[how]).toLowerCase()}. ${ctr.status}` };
    const exited = /Exited \((\d+)\)/.exec(ctr.status)?.[1];
    // "Exited (1) 2 hours ago" -> "2h ago", short enough for a phone tile.
    const when = ctr.status.replace(/^Exited \(\d+\)\s*/, '').replace(/^About an? /i, '1 ');
    const since = lang() !== 'en' ? dockerTime(when, true) : when.replace(/(\d+) (second|minute|hour|day|week|month)s?/i, (_m, n: string, u: string) => `${n}${u === 'month' ? 'mo' : u[0]}`);
    return {
      tone: 'crit',
      text: keepsRestarting(ctr) ? t('Keeps restarting') : since ? t('Stopped {ago}', { ago: since }) : t('Stopped'),
      title: `${s.name}: ${ctr.status}${exited ? ` (${t('exit code {n}', { n: exited })})` : ''}`,
    };
  }
  if (ctr?.health === 'unhealthy') return withUpdate({ tone: 'warn', text: t('Failing its health check'), title: `${s.name}: ${ctr.status}` });

  // 3. The app doesn't answer though the container runs.
  if (ck && !ck.ok && ck.fails >= 2) {
    return withUpdate({ tone: 'warn', text: ck.error ?? t('No answer'), title: t("{name} didn't answer at {address}: {why}", { name: s.name, address: ck.target, why: ck.error ?? '' }) });
  }

  const up = ctr ? t('Up {time}', { time: shortStatus(ctr) }) : '';
  const answers = ck?.ok ? t('answers in {n} ms', { n: ck.ms ?? 0 }) : '';
  const title = [s.name, up, answers].filter(Boolean).join(', ');

  // 4. The app's own numbers: one set up in Edit apps first, then built-in ones.
  if (custom) {
    return withUpdate({ tone: custom.tone, text: custom.text, title });
  }
  const line = integrationLine(snap, s);
  if (line && stuckIn(snap, s)) return withUpdate({ tone: 'warn', text: line, title: t("{name} has downloads it can't import", { name: s.name }) });
  if (line) return withUpdate({ tone: 'ok', text: line, title });

  // 5. Fallbacks: a slow answer is worth saying, a quick one is not. Then
  // uptime, then simply that it answers.
  const SLOW_MS = 1000;
  if (ck?.ok && ck.ms != null && ck.ms >= SLOW_MS) return withUpdate({ tone: 'ok', text: t('Slow, {n} ms', { n: num(ck.ms) }), title });
  if (ctr) {
    const cpu = (snap.sources.stats?.data as StatsData | null)?.containers[ctr.name]?.cpu;
    return withUpdate({ tone: 'ok', text: up, title: cpu != null ? `${title}, ${cpu.toFixed(1)}% CPU` : title });
  }
  if (ck?.ok) return withUpdate({ tone: 'ok', text: t('Online'), title });
  if (s.href) return { tone: 'none', text: new URL(s.href, 'http://x').host, title: s.href };
  return { tone: 'none', text: '', title: s.name };
}

