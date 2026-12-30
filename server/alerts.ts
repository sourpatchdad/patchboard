// "Needs attention" rules. Home lists only what needs a person, so these
// rules decide what earns space on the page. Keep them few and specific.

import { HOLD_MS, isMeant, purposes, standing } from '../shared/stopped.ts';
import { ignoredNow } from './meant.ts';
import { HOME_ID, type WidgetType } from '../shared/board.ts';
import { getBoard, savedBoards } from './boards.ts';
import { PSI, softTires } from '../shared/car.ts';
import { isQuiet } from '../shared/sync.ts';
import { MINER_HOT_C, MINER_WARM_C } from '../shared/types.ts';
import type {
  GlancesData,
  NextcloudData,
  TailnetData,
  UnifiData,
  MonitorData,
  PortainerData,
  NasSystem,
  NutData,
  Partly,
  CarData,
  MinerData,
  ProxmoxData,
  ScrutinyData,
  SyncthingData,
  MaintainerrData,
  AutobrrData,
  TracearrData,
  ReadMeABookData,
  Alert,
  ArrData,
  BackupRun,
  BackupsData,
  ChecksData,
  Catalog,
  DockerData,
  FrigateData,
  ImageUpdate,
  QbitData,
  SourceId,
  SourceState,
  SystemData,
  TruenasData,
  UptimeKumaData,
  DnsData,
  SpeedData,
} from '../shared/types.ts';
import { config } from './config.ts';
import { daysUntil, driveLimits, NAS_SOURCES } from '../shared/types.ts';
import { INTEGRATIONS } from '../shared/integrations.ts';
import { kvGet, kvSet, lastAction, lastEventAt } from './db.ts';
import { looping, settling, sickening, STOP_GRACE_MS, type Track } from './transitions.ts';
import { hookTurnedAway, openToInternetAt } from './security.ts';
import { currentPosture } from './posture.ts';

type Sources = Partial<Record<SourceId, SourceState>>;

const data = <T>(s: Sources, id: SourceId) => (s[id]?.ok ? ((s[id]?.data ?? null) as T | null) : null);

/**
 * A warning that is up, and when its source last confirmed it. The hub keeps
 * these across polls and restarts, so nothing clears for want of an answer.
 */
export interface Held {
  alert: Alert;
  at: number;
  /** The first answer that worked and didn't have its subject. */
  gone?: number;
}

export interface Judged {
  alerts: Alert[];
  /** What to hand back next time. */
  held: Held[];
  /** Taken down without a recovery: removed, switched off or covered by another alert. No "Fixed" goes out. */
  retired: string[];
  /** Read as healthy now, whether or not it was up. */
  fine: string[];
}

/** How long a drive, container or monitor may be missing from its list: compose takes one away for a moment to remake it. */
export const GONE_MS = 2 * 60_000;

/** Sources that list only what is wrong, so leaving the list is the recovery. */
const TROUBLE_ONLY = new Set<Alert['source']>(['sonarr', 'radarr', 'lidarr', 'readarr', 'prowlarr', 'bazarr', 'qbit', 'netdata', 'prometheus', 'grafana', 'readmeabook', 'patchboard']);
const listedTrouble = (a: Alert) =>
  TROUBLE_ONLY.has(a.source) || (a.source === 'truenas' && a.id.startsWith('nas-')) || (a.source === 'tracearr' && !a.id.startsWith('tracearr-server-'));

/** Whether an answer names this alert as one it couldn't read, or one that was closed (Partly in shared/types.ts). */
const namedIn = (state: SourceState | undefined, what: 'unreadAlerts' | 'closedAlerts', id: string) =>
  !!(state?.data as Partly | null)?.[what]?.some((u) => (u.endsWith('*') ? id.startsWith(u.slice(0, -1)) : u === id));

/** How long an integration fails before Patchboard mentions it. */
export const SOURCE_GRACE_MS = 2 * 60_000;

/** Sources that report monitors in Uptime Kuma's shape, and how alerts name them. */
const MONITORS = [
  ['uptimekuma', 'Uptime Kuma'],
  ['gatus', 'Gatus'],
  ['healthchecks', 'Healthchecks.io'],
  ['mailcow', 'Mailcow'],
  ['traefik', 'Traefik'],
  ['npm', 'Nginx Proxy Manager'],
  ['pbs', 'Proxmox Backup Server'],
  ['authentik', 'authentik'],
  ['backrest', 'Backrest'],
  ['sitewatcher', 'SiteWatcher'],
] as const;

/** An integration's own web page, with an optional path, or nothing when it isn't set up. */
function appUrl(c: { url: string } | undefined, path = ''): string | undefined {
  return c?.url ? `${c.url.replace(/\/+$/, '')}${path}` : undefined;
}

/** The first board with a widget of this type, on that widget: where its alert is acted on. */
function boardWith(type: WidgetType): string | undefined {
  for (const { id, board } of [{ id: HOME_ID, board: getBoard(HOME_ID)!.board }, ...savedBoards().filter((b) => b.id !== HOME_ID)]) {
    const w = board.widgets.find((x) => x.type === type);
    if (w) return `${id === HOME_ID ? '/' : `/b/${id}`}#w-${w.id}`;
  }
  return undefined;
}

/**
 * A title in English, with its template and values, so a browser can say it
 * in its own language. Notifications and the API keep the English.
 */
export function say(key: string, vars?: Record<string, string | number>): { title: string; say: { key: string; vars?: Record<string, string | number> } } {
  const title = vars ? key.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : key;
  return { title, say: vars ? { key, vars } : { key } };
}

/** How long after a stop from Patchboard a container may still be seen running. */
const PARKED_MS = 5 * 60_000;

/** Take names off a kept list, and write it only when that changed something. */
function drop(key: 'ignored' | 'ignored-in-loop' | 'parked', gone: (name: string) => boolean): void {
  const list = kvGet<string[]>(key) ?? [];
  const kept = list.filter((n) => !gone(n));
  if (kept.length !== list.length) kvSet(key, kept);
}

/** Where the ids of alerts ignored by hand are kept. Only offline UniFi devices can be, so far. */
export const IGNORED_ALERTS = 'ignored-alerts';
/** The alert ids that take an Ignore. */
export const IGNORABLE_ALERT = /^unifi-[\w.:-]{1,120}$/;

/** What the sources say now, with nothing remembered. */
export const computeAlerts = (sources: Sources, catalog: Catalog, updates: Record<string, ImageUpdate> = {}, now = Date.now()): Alert[] => judge(sources, catalog, updates, now).alerts;

/**
 * The alerts to show, given the ones that were up. A warning goes only on
 * evidence: a healthy reading clears it. A source that can't be reached, or a
 * reading that is missing, leaves it up, marked with when it was last read,
 * and never raises a new one. So each rule below says one of three things
 * about what it looked at and didn't list: `fine`, `unread` or `retire`.
 */
export function judge(sources: Sources, catalog: Catalog, updates: Record<string, ImageUpdate> = {}, now = Date.now(), was: Held[] = []): Judged {
  const alerts: Alert[] = [];
  const verdicts = new Map<string, 'fine' | 'unread' | 'retire'>();
  const tell = (what: 'fine' | 'unread' | 'retire') => (...ids: string[]) => ids.forEach((id) => verdicts.set(id, what));
  /** Read, and healthy. */
  const fine = tell('fine');
  /** Not read this time, or too soon to say. */
  const unread = tell('unread');
  /** Not trouble any more, and not a recovery: switched off, or another alert says it. */
  const retire = tell('retire');
  const heldNext = new Map<string, Held>();
  const looked = new Set<Alert['source']>();
  /** Puts back what this source had up and can't clear. Called once its own rules have run. */
  const keep = (source: Alert['source']) => {
    if (looked.has(source)) return;
    looked.add(source);
    const state = source === 'patchboard' ? undefined : sources[source];
    if (source !== 'patchboard' && !state) return; // Disconnected.
    const up = new Set(alerts.map((a) => a.id));
    for (const h of was) {
      if (h.alert.source !== source || up.has(h.alert.id)) continue;
      if (state?.ok && namedIn(state, 'closedAlerts', h.alert.id)) retire(h.alert.id);
      const said = verdicts.get(h.alert.id);
      if (said === 'retire') continue;
      let gone: number | undefined;
      if (!state || state.ok) {
        if (said !== 'unread' && !namedIn(state, 'unreadAlerts', h.alert.id)) {
          if (said === 'fine' || listedTrouble(h.alert)) continue;
          // It takes a later answer without it, not only time: this runs on every source's poll.
          const at = state?.updatedAt ?? now;
          gone = h.gone ?? at;
          if (at - gone >= GONE_MS) continue;
        }
      }
      heldNext.set(h.alert.id, { alert: h.alert, at: h.at, ...(gone === undefined ? {} : { gone }) });
      alerts.push({ ...h.alert, stale: h.at });
    }
  };

  const docker = data<DockerData>(sources, 'docker');
  const containers = docker?.containers ?? [];
  if (docker) {
    const stateOf = (n: string) => containers.find((x) => x.name === n)?.state;
    const runs = (n: string) => stateOf(n) === 'running';
    const tries = (n: string) => stateOf(n) === 'restarting';
    // Once it runs again a plain ignore ends, so a later crash is reported. "Always" stays.
    // Ignored while it kept crashing, that lasts until the crashing is over: it runs now and then all along.
    const crashing = new Set(looping(kvGet<Track>('container-track')));
    const inLoop = new Set(kvGet<string[]>('ignored-in-loop') ?? []);
    drop('ignored', (n) => (runs(n) || tries(n)) && !(inLoop.has(n) && (crashing.has(n) || tries(n))));
    drop('ignored-in-loop', (n) => !crashing.has(n) && !tries(n));
    // So does a stop from Patchboard, however it was started. Not right after the press: it may still be stopping.
    drop('parked', (n) => runs(n) && now - (lastEventAt(n, 'container.action') ?? 0) > PARKED_MS);
  }
  /** Who is stopped on purpose, and why (shared/stopped.ts). */
  const track = kvGet<Track>('container-track');
  const meantFor = purposes(catalog, ignoredNow(), kvGet<string[]>('parked') ?? [], looping(track));
  const named = (name: string) => meantFor.ignored.has(name) || meantFor.scheduled.has(name) || meantFor.parked.has(name);
  // Docker can't be asked, but someone here can still say a stop was meant.
  if (!docker) for (const { alert: a } of was) if (a.source === 'docker' && a.subject && named(a.subject)) retire(a.id);
  // Another Docker host that stopped answering: its containers are unknown, not down.
  for (const h of docker?.hosts ?? []) {
    if (!h.ok) alerts.push({ id: `dockerhost-${h.name}`, level: 'critical', subject: h.name, ...say('Docker host {name} is down', { name: h.name }), detail: h.error, href: '/settings?tab=connections&setup=dockerhosts', source: 'docker' });
    else fine(`dockerhost-${h.name}`);
    if (!h.ok) for (const { alert: a } of was) if (a.source === 'docker' && a.subject?.endsWith(`@${h.name}`)) (named(a.subject) ? retire : unread)(a.id);
  }
  // Stopped on purpose (scheduled, or from Patchboard) is not down: it never
  // absorbs a dependent's alert, so a real crash beside it still shows.
  const isDown = (name: string) => {
    const c = containers.find((x) => x.name === name);
    return !!c && standing(c, meantFor) === 'down';
  };
  // Root-cause folding: a container whose dependency is also down isn't its
  // own alert; it's listed under the dependency, which is what to fix first.
  const rootOf = (name: string, seen = new Set<string>()): string => {
    const c = containers.find((x) => x.name === name);
    for (const dep of c?.dependsOn ?? []) {
      if (seen.has(dep)) continue;
      seen.add(dep);
      if (isDown(dep)) return rootOf(dep, seen);
    }
    return name;
  };
  const folded = new Map<string, string[]>();
  for (const c of containers) {
    if (!isDown(c.name)) continue;
    const root = rootOf(c.name);
    if (root !== c.name) folded.set(root, [...(folded.get(root) ?? []), c.name]);
  }
  const foldedAway = new Set([...folded.values()].flat());

  const loops = (c: { name: string; state: string }) => c.state === 'restarting' || meantFor.looping.has(c.name);
  /** Stopped moments ago, and may be on its way back. Not one started from here that stopped again: that is the answer to the press. */
  const passing = (name: string): boolean => {
    if (!track || !settling(track, name, now)) return false;
    const asked = lastAction(name);
    if (asked?.action !== 'start') return true;
    const stopped = track.pending[name].at;
    // Down since before the press: Docker gets a moment to start it.
    return stopped >= asked.at ? stopped - asked.at >= STOP_GRACE_MS : now - asked.at < HOLD_MS || now - asked.at >= STOP_GRACE_MS;
  };
  // A container stopped moments ago is probably being updated or restarted.
  for (const c of containers) {
    const logs = `/c/${c.name}`;
    const down = `ctr-down-${c.name}`;
    const sick = `ctr-unhealthy-${c.name}`;
    // Made but not started yet, on its way back from an update.
    if (c.state === 'created') {
      unread(down, sick);
      continue;
    }
    if (foldedAway.has(c.name)) {
      // What it depends on may be on its way back, with no alert of its own to speak for this one yet.
      const root = containers.find((x) => x.name === rootOf(c.name))!;
      (!meantFor.looping.has(root.name) && passing(root.name) ? unread : retire)(down, sick);
      continue;
    }
    const how = standing(c, meantFor);
    const deliberate = how === 'parked';
    // A stop from Patchboard is known at once; only an unexplained stop waits out the grace.
    if (!deliberate && !meantFor.looping.has(c.name) && passing(c.name)) {
      unread(down, sick);
      continue;
    }
    // Ignored between two crashes, it runs for now: that's no recovery.
    if (how === 'running' && meantFor.looping.has(c.name)) retire(down);
    else if (how === 'running') fine(down);
    else retire(down, sick);
    if (how === 'running') (c.health === 'unhealthy' || c.health === 'starting' ? unread : fine)(sick);
    if (deliberate) {
      alerts.push({
        id: `ctr-parked-${c.name}`,
        subject: c.name,
        level: 'info',
        ...say('{name} is stopped', { name: c.name }),
        detail: 'You stopped it from Patchboard. Start it from its page when you want it back.',
        since: lastEventAt(c.name, 'container.stopped'),
        href: logs,
        source: 'docker',
      });
    } else if (how === 'down') {
      const dependents = folded.get(c.name);
      const what = loops(c) ? loopDetail(track?.loops?.[c.name]?.crashes ?? [], c.image, now) : stoppedDetail(c.status, c.image);
      alerts.push({
        id: `ctr-down-${c.name}`,
        subject: c.name,
        level: 'critical',
        ...(loops(c) ? say('{name} keeps restarting', { name: c.name }) : say('{name} is not running', { name: c.name })),
        detail: dependents
          ? `${what} Also down because of it: ${dependents.join(', ')}.`
          : what,
        since: track?.loops?.[c.name]?.open ?? track?.pending[c.name]?.at ?? lastEventAt(c.name, 'container.stopped'),
        href: logs,
        source: 'docker',
      });
    } else if (c.health === 'unhealthy' && !sickening(track ?? undefined, c.name)) {
      // Held for its grace first (transitions.ts), so one slow check under load isn't an alert.
      alerts.push({
        id: `ctr-unhealthy-${c.name}`,
        subject: c.name,
        level: 'warn',
        ...say('{name} is failing its health check', { name: c.name }),
        detail: c.status,
        since: lastEventAt(c.name, 'container.unhealthy'),
        href: logs,
        source: 'docker',
      });
    }
  }

  keep('docker');

  const nas = data<TruenasData>(sources, 'truenas');
  for (const p of nas?.pools ?? []) {
    if (p.healthy) fine(`pool-health-${p.name}`, `pool-errors-${p.name}`);
    else retire(`pool-errors-${p.name}`);
    // Only a scrub that got to the end clears what the last one found.
    (/scrub/i.test(p.scan?.kind ?? '') && /^FINISHED$/i.test(p.scan!.state) ? fine : unread)(`pool-scrub-${p.name}`);
    // A pool that is offline can have no size to go by.
    (p.sizeBytes ? fine : unread)(`pool-full-${p.name}`);
    if (!p.healthy) {
      alerts.push({ id: `pool-health-${p.name}`, subject: p.name, level: 'critical', title: `${p.name} is ${p.status.toLowerCase()}`, detail: p.disks.filter((d) => d.status !== 'ONLINE' || d.errors).map((d) => `${d.name} ${d.status}${d.errors ? `, ${d.errors} errors` : ''}`).join('; ') || 'Open the Server page for the pool layout.', href: `/server#storage-${encodeURIComponent(p.name)}`, source: 'truenas' });
    } else if (p.disks.some((d) => d.errors > 0)) {
      alerts.push({ id: `pool-errors-${p.name}`, subject: p.name, level: 'warn', ...say('{name} has disk errors', { name: p.name }), detail: p.disks.filter((d) => d.errors).map((d) => `${d.name}: ${d.errors}`).join(', '), href: `/server#storage-${encodeURIComponent(p.name)}`, source: 'truenas' });
    }
    if (p.scan?.errors) {
      alerts.push({ id: `pool-scrub-${p.name}`, subject: p.name, level: 'warn', ...(p.scan.errors === 1 ? say('{name} scrub found {n} error', { name: p.name, n: 1 }) : say('{name} scrub found {n} errors', { name: p.name, n: p.scan.errors })), href: `/server#storage-${encodeURIComponent(p.name)}`, source: 'truenas' });
    }
    if (p.usedPct >= config.poolWarnPct) {
      alerts.push({ id: `pool-full-${p.name}`, level: p.usedPct >= config.poolCritPct ? 'critical' : 'warn', ...say('Storage is {pct}% full', { pct: Math.round(p.usedPct) }), detail: `${fmtTB(p.freeBytes)} free on ${p.name}`, href: `/server#storage-${encodeURIComponent(p.name)}`, source: 'truenas' });
    }
  }
  for (const d of nas?.disks ?? []) {
    const lim = driveLimits(config, d.solid);
    (d.tempC == null ? unread : fine)(`disk-temp-${d.name}`);
    if (d.tempC != null && d.tempC >= lim.warnC) {
      alerts.push({ id: `disk-temp-${d.name}`, subject: d.name, level: d.tempC >= lim.critC ? 'critical' : 'warn', ...say('{name} is running at {c}°C ({f}°F)', { name: d.name, c: Math.round(d.tempC), f: Math.round(d.tempC * 1.8 + 32) }), detail: d.model, href: '/server#disks', source: 'truenas' });
    }
  }
  for (const a of nas?.alerts ?? []) {
    const level = ['CRITICAL', 'ALERT', 'EMERGENCY', 'ERROR'].includes(a.level) ? 'critical' : a.level === 'WARNING' ? 'warn' : null;
    // Pool capacity is already its own alert above, with Patchboard's threshold.
    if (!level || /space usage for pool/i.test(a.text)) continue;
    const [first, ...rest] = a.text.split(/(?<=\.)\s+/);
    alerts.push({ id: `nas-${a.id}`, level, title: first.length > 110 ? `${first.slice(0, 107)}...` : first, detail: rest.join(' ') || undefined, since: a.at ?? undefined, href: '/server#nas-alerts', source: 'truenas' });
  }

  keep('truenas');

  // Ad blocking switched off with no timer: someone paused it "for a minute"
  // from the app itself and it never came back. A timed pause stays quiet.
  for (const [id, name] of [['pihole', 'Pi-hole'], ['adguard', 'AdGuard Home']] as const) {
    const d = data<DnsData>(sources, id);
    if (d) (d.protecting ? fine : retire)(`dns-off-${id}`);
    if (d && !d.protecting && !d.resumesAt) {
      alerts.push({ id: `dns-off-${id}`, level: 'warn', ...say("{name} isn't blocking ads", { name }), detail: 'Blocking is off with no timer. Turn it back on from the Ad blocking widget.', href: boardWith('dns') ?? (id === 'pihole' ? appUrl(config.pihole, '/admin') : appUrl(config.adguard)), source: id });
    }
  }

  // Internet speed: Speedtest Tracker's own thresholds decide what is slow.
  const speed = data<SpeedData>(sources, 'speedtest');
  if (speed?.latest) {
    if (!speed.lastFailed || speed.latest.at >= speed.lastFailed) fine('speed-failed');
    // A test with no verdict means the thresholds are off.
    (speed.latest.healthy == null ? retire : fine)('speed-slow');
  }
  if (speed?.lastFailed && (!speed.latest || speed.lastFailed > speed.latest.at)) {
    alerts.push({ id: 'speed-failed', level: 'warn', ...say('The last speed test failed'), detail: 'Speedtest Tracker could not reach a test server. The connection may be down.', since: speed.lastFailed, href: appUrl(config.speedtest), source: 'speedtest' });
    unread('speed-slow');
  } else if (speed?.latest && speed.latest.healthy === false) {
    const l = speed.latest;
    alerts.push({ id: 'speed-slow', level: 'warn', ...say('The internet is slower than your thresholds'), detail: `${l.down} Mbps down, ${l.up} up${l.ping != null ? `, ${l.ping} ms ping` : ''} in the last test.`, since: l.at, href: appUrl(config.speedtest), source: 'speedtest' });
  }

  /** Meant to be stopped, as far as anyone knows while Docker can't be asked: not seen running since, give or take the minute a stop can take. */
  const meant = (name: string) => {
    if (docker || !named(name)) return false;
    const last = sources.docker as SourceState<DockerData> | undefined;
    const running = last?.data?.containers.find((c) => c.name === name)?.state === 'running';
    return !running || (meantFor.parked.has(name) && (last!.updatedAt ?? 0) < (lastEventAt(name, 'container.action') ?? 0) + 60_000);
  };

  // Off on purpose, by container and by app name, so a monitor watching it stays quiet too.
  // Not a scheduled job: its monitor is what says the job didn't run.
  const off = new Set(
    [...new Set([...meantFor.ignored, ...meantFor.parked])]
      .filter((n) => (docker ? containers.some((c) => c.name === n && ['ignored', 'parked'].includes(standing(c, meantFor))) : meant(n)))
      .flatMap((n) => [n, ...catalog.groups.flatMap((g) => g.services.filter((s) => s.container === n).map((s) => s.name))])
      .map((n) => n.toLowerCase()),
  );
  // An app on another host can share its name with a container that should be running here.
  for (const c of containers) if (!isMeant(standing(c, meantFor))) off.delete(c.name.toLowerCase());

  // Monitors (Uptime Kuma, Gatus, Healthchecks.io): one that is down right
  // now. Pending (a retry window, a job running late) waits for the monitor
  // to decide, so a single slow check stays quiet.
  for (const [src, label] of MONITORS) {
    const mon = data<UptimeKumaData>(sources, src);
    for (const m of mon?.monitors ?? []) {
      const id = src === 'uptimekuma' ? `kuma-${m.id}` : String(m.id);
      if (m.status !== 'down') {
        (m.status === 'up' ? fine : m.status === 'maintenance' ? retire : unread)(id);
        continue;
      }
      // A stopped container with the same name already says why; one alert is enough.
      // So does stopping it from Patchboard, also while Docker can't be asked.
      if (alerts.some((a) => a.subject?.toLowerCase() === m.name.toLowerCase()) || off.has(m.name.toLowerCase())) {
        retire(id);
        continue;
      }
      const job = src === 'healthchecks';
      alerts.push({
        id,
        subject: m.name,
        level: 'critical',
        ...(job && m.reported
          ? say('{name} reported a failure', { name: m.name })
          : job
            ? say('{name} missed its check-in', { name: m.name })
            : say('{name} is down', { name: m.name })),
        detail: `${m.msg && !job ? `${m.msg.replace(/\.$/, '')}. ` : ''}Seen by ${label}.`,
        since: m.since,
        href: mon!.link,
        source: src,
      });
    }
    keep(src);
  }

  // An app that doesn't answer while its container looks fine. Two misses in a
  // row first, so one slow minute doesn't raise anything.
  const checks = data<ChecksData>(sources, 'checks');
  const byName = new Map(containers.map((c) => [c.name, c]));
  for (const s of catalog.groups.flatMap((g) => g.services)) {
    const ck = checks?.services[s.name];
    if (!ck) continue;
    (ck.ok ? fine : unread)(`cert-${s.name}`, `check-${s.name}`);
    if (ck.ok) continue;
    // A different certificate where a trusted one was is news at once, and only you can say it's expected.
    if (ck.certChanged) {
      retire(`check-${s.name}`);
      alerts.push({
        id: `cert-${s.name}`,
        subject: s.name,
        level: 'warn',
        ...say("{name}'s certificate changed", { name: s.name }),
        detail: `${ck.target} shows a different certificate from the one Patchboard trusted there. If you replaced it, trust the new one on the app's page.`,
        href: s.container ? `/c/${s.container}` : `/apps?app=${encodeURIComponent(s.name)}`,
        source: 'checks',
      });
      continue;
    }
    if (ck.fails < 2) continue;
    const ctr = s.container ? byName.get(s.container) : undefined;
    // The container's alert, or a monitor's, covers it.
    if ((s.container && meant(s.container)) || (ctr && ctr.state !== 'running') || alerts.some((a) => (s.container && a.id === `ctr-down-${s.container}`) || (MONITORS.some(([m]) => m === a.source) && a.subject?.toLowerCase() === s.name.toLowerCase()))) {
      retire(`check-${s.name}`);
      continue;
    }
    alerts.push({
      id: `check-${s.name}`,
      subject: s.name,
      level: 'warn',
      ...say("{name} isn't answering", { name: s.name }),
      detail: `${ck.error ?? 'No answer'} from ${ck.target}${ctr ? ', though its container is running' : ''}.`,
      href: s.container ? `/c/${s.container}` : '/apps',
      source: 'checks',
    });
  }

  const backups = data<BackupsData>(sources, 'backups');
  if (backups) {
    const H = 3_600_000;
    const check = (runs: BackupRun[], what: string, id: string) => {
      const last = runs[runs.length - 1];
      if (!last) return;
      const failed = last.items.filter((i) => !i.ok).map((i) => i.label);
      // A run under way has proved nothing yet.
      (last.finishedAt ? fine : unread)(`bk-${id}-stuck`);
      (last.finishedAt && last.items.length ? fine : unread)(`bk-${id}-fail`);
      fine(`bk-${id}-stale`);
      if (failed.length) {
        alerts.push({ id: `bk-${id}-fail`, level: 'warn', ...(what === 'database' ? say("Last night's database backup failed for {names}", { names: failed.join(', ') }) : say("Last night's file backup failed for {names}", { names: failed.join(', ') })), detail: `${last.items.length - failed.length} of ${last.items.length} completed.`, since: last.startedAt, href: '/server#backups', source: 'backups' });
      }
      if (!last.finishedAt && Date.now() - last.startedAt > 2 * H) {
        alerts.push({ id: `bk-${id}-stuck`, level: 'warn', ...(what === 'database' ? say('The database backup started but never finished') : say('The file backup started but never finished')), since: last.startedAt, href: '/server#backups', source: 'backups' });
      }
      if (Date.now() - last.startedAt > 36 * H) {
        alerts.push({ id: `bk-${id}-stale`, level: 'warn', ...(what === 'database' ? say('No database backup in over a day and a half') : say('No file backup in over a day and a half')), detail: 'The nightly cron may have stopped.', since: last.startedAt, href: '/server#backups', source: 'backups' });
      }
    };
    check(backups.db, 'database', 'db');
    check(backups.files, 'file', 'files');
  }

  const sys = data<SystemData>(sources, 'system');
  // TrueNAS knows its pools better, even from its last answer.
  const nasHasIt = !!sources.truenas?.data || alerts.some((a) => a.id.startsWith('pool-full-'));
  if (sys?.pool) (nasHasIt ? retire : fine)('pool-full');
  if (!nasHasIt && sys?.pool && sys.pool.usedPct >= config.poolWarnPct) {
    alerts.push({
      id: 'pool-full',
      level: sys.pool.usedPct >= config.poolCritPct ? 'critical' : 'warn',
      ...say('Storage is {pct}% full', { pct: Math.round(sys.pool.usedPct) }),
      detail: `${fmtTB(sys.pool.totalBytes - sys.pool.usedBytes)} free on ${sys.pool.path}`,
      href: '/server#storage',
      source: 'system',
    });
  }

  const ARR_NAMES = { sonarr: 'Sonarr', radarr: 'Radarr', lidarr: 'Lidarr', readarr: 'Readarr', prowlarr: 'Prowlarr', bazarr: 'Bazarr' } as const;
  for (const id of Object.keys(ARR_NAMES) as (keyof typeof ARR_NAMES)[]) {
    const arr = data<ArrData>(sources, id);
    if (!arr) continue;
    const name = ARR_NAMES[id];
    for (const p of arr.problems) {
      alerts.push({ id: `${id}-q-${p.title}`, level: 'warn', ...say("{name} can't import a download", { name }), detail: `${p.message} (${p.title})`, href: appUrl(config[id], '/activity/queue') ?? `/c/${id}`, source: id });
    }
    for (const h of arr.health.filter((h) => h.level === 'error')) {
      alerts.push({ id: `${id}-h-${h.message}`, level: 'warn', ...say('{name} health check', { name }), detail: h.message, href: appUrl(config[id], '/system/status'), source: id });
    }
  }

  const qbit = data<QbitData>(sources, 'qbit');
  for (const name of qbit?.errored ?? []) {
    alerts.push({ id: `qbit-err-${name}`, level: 'warn', ...say('Torrent has errored'), detail: name, href: appUrl(config.qbit), source: 'qbit' });
  }

  const frigate = data<FrigateData>(sources, 'frigate');
  for (const cam of frigate?.cameras ?? []) {
    fine(`cam-${cam.name}`);
    if (!cam.online) {
      alerts.push({ id: `cam-${cam.name}`, level: 'critical', subject: cam.name, ...say('{name} camera is offline', { name: cam.name }), detail: 'Frigate is receiving no frames', href: appUrl(config.frigate) ?? '/c/frigate', source: 'frigate' });
    }
  }

  // Nextcloud: app updates waiting, as a quiet note.
  const nc = data<NextcloudData>(sources, 'nextcloud');
  if (nc?.appUpdates) alerts.push({ id: 'nc-apps', level: 'info', ...(nc.appUpdates === 1 ? say('{n} Nextcloud app has an update', { n: 1 }) : say('{n} Nextcloud apps have updates', { n: nc.appUpdates })), href: `${nc.webUrl}/settings/apps/updates`, source: 'nextcloud' });

  // UniFi: a device that drops off. Tailscale: keys expiring or expired.
  const unifi = data<UnifiData>(sources, 'unifi');
  // A device ignored by hand stays quiet while it is offline. Once it is back
  // (or gone from the console) the ignore ends, so its next drop is reported.
  const quiet = kvGet<string[]>(IGNORED_ALERTS) ?? [];
  if (unifi) {
    const kept = quiet.filter((id) => unifi.devices.some((d) => `unifi-${d.id}` === id && !d.online));
    if (kept.length !== quiet.length) kvSet(IGNORED_ALERTS, kept);
  }
  retire(...quiet);
  for (const d of unifi?.devices ?? []) {
    if (d.online) fine(`unifi-${d.id}`);
    if (!d.online && !quiet.includes(`unifi-${d.id}`)) alerts.push({ id: `unifi-${d.id}`, level: 'warn', subject: d.name, ...say('{name} is offline', { name: d.name }), detail: [d.model, unifi!.sites > 1 ? d.site : undefined].filter(Boolean).join(', ') || undefined, href: unifi!.webUrl, source: 'unifi' });
  }
  for (const d of data<TailnetData>(sources, 'tailscale')?.devices ?? []) {
    fine(`ts-exp-${d.id}`, `ts-soon-${d.id}`);
    if (d.keyExpires == null) continue;
    const days = (d.keyExpires - now) / 86_400_000;
    if (days < 0) retire(`ts-soon-${d.id}`);
    if (days < 0) alerts.push({ id: `ts-exp-${d.id}`, level: 'critical', subject: d.name, ...say("{name}'s Tailscale key has expired", { name: d.name }), detail: 'It is off the tailnet until someone signs it in again.', href: 'https://login.tailscale.com/admin/machines', source: 'tailscale' });
    else if (days < 7) alerts.push({ id: `ts-soon-${d.id}`, level: 'warn', subject: d.name, ...(Math.max(1, Math.round(days)) === 1 ? say("{name}'s Tailscale key expires in {n} day", { name: d.name, n: 1 }) : say("{name}'s Tailscale key expires in {n} days", { name: d.name, n: Math.round(days) })), detail: 'Renew it, or turn off key expiry for this machine.', href: 'https://login.tailscale.com/admin/machines', source: 'tailscale' });
  }

  // Netdata, Prometheus and Grafana: their firing alerts, as they rate them.
  for (const id of ['netdata', 'prometheus', 'grafana'] as const) {
    const m = data<MonitorData>(sources, id);
    for (const a of m?.alerts ?? []) {
      alerts.push({
        id: `${id}-${a.id}`,
        level: a.severity === 'critical' ? 'critical' : 'warn',
        subject: a.instance,
        title: a.instance && !a.name.includes(a.instance) ? `${a.name} on ${a.instance}` : a.name,
        detail: a.detail,
        since: a.since,
        href: m!.webUrl,
        source: id,
      });
    }
  }

  // Portainer: an environment that goes down, or unhealthy containers on one.
  const portainer = data<PortainerData>(sources, 'portainer');
  for (const e of portainer?.envs ?? []) {
    fine(`pt-down-${e.id}`);
    // Its counts come from a snapshot: none, or a host that is down, says nothing about them.
    (e.up && (e.unhealthy || e.snapshotAt) ? fine : unread)(`pt-sick-${e.id}`);
    if (!e.up) alerts.push({ id: `pt-down-${e.id}`, level: 'critical', subject: e.name, ...say('Docker host {name} is down', { name: e.name }), detail: "Portainer can't reach it.", href: portainer!.webUrl, source: 'portainer' });
    else if (e.unhealthy) alerts.push({ id: `pt-sick-${e.id}`, level: 'warn', subject: e.name, ...(e.unhealthy === 1 ? say('{n} unhealthy container on {name}', { n: 1, name: e.name }) : say('{n} unhealthy containers on {name}', { n: e.unhealthy, name: e.name })), href: portainer!.webUrl, source: 'portainer' });
  }

  // Unraid, Synology, QNAP: one set of rules for every storage system.
  for (const id of NAS_SOURCES) {
    const n = data<NasSystem>(sources, id);
    if (!n) continue;
    fine(`nas-state-${id}`);
    if (n.state) alerts.push({ id: `nas-state-${id}`, level: 'critical', subject: n.name, title: `${n.state} on ${n.name}`, href: n.webUrl, source: id });
    for (const v of n.volumes) {
      const pct = v.total ? (v.used / v.total) * 100 : 0;
      const bad = !!v.status && v.status !== 'ok';
      fine(`nas-vol-${id}-${v.name}`);
      (!v.total ? unread : bad && pct >= config.poolWarnPct ? retire : fine)(`nas-full-${id}-${v.name}`);
      if (v.status && v.status !== 'ok') {
        alerts.push({ id: `nas-vol-${id}-${v.name}`, level: v.status === 'failed' ? 'critical' : 'warn', subject: v.name, title: `${v.name} on ${n.name} is ${v.detail ?? (v.status === 'failed' ? 'failing' : 'degraded')}`, href: n.webUrl, source: id });
      } else if (pct >= config.poolWarnPct) {
        alerts.push({ id: `nas-full-${id}-${v.name}`, level: pct >= config.poolCritPct ? 'critical' : 'warn', subject: v.name, ...say('{name} on {host} is {pct}% full', { name: v.name, host: n.name, pct: Math.round(pct) }), detail: `${fmtTB(v.total - v.used)} free`, href: n.webUrl, source: id });
      }
    }
    for (const d of n.disks) {
      fine(`nas-disk-${id}-${d.name}`);
      (d.tempC == null ? unread : d.status !== 'ok' && d.tempC >= driveLimits(config, d.solid).warnC ? retire : fine)(`nas-temp-${id}-${d.name}`);
      if (d.status !== 'ok') {
        alerts.push({ id: `nas-disk-${id}-${d.name}`, level: d.status === 'failed' ? 'critical' : 'warn', subject: d.name, title: `Disk ${d.name} on ${n.name} is ${d.detail ?? (d.status === 'failed' ? 'failing' : 'reporting trouble')}`, detail: d.model, href: n.webUrl, source: id });
      } else if (d.tempC != null && d.tempC >= driveLimits(config, d.solid).warnC) {
        alerts.push({ id: `nas-temp-${id}-${d.name}`, level: d.tempC >= driveLimits(config, d.solid).critC ? 'critical' : 'warn', subject: d.name, ...say('Disk {name} on {host} is running at {c}°C ({f}°F)', { name: d.name, host: n.name, c: Math.round(d.tempC), f: Math.round(d.tempC * 1.8 + 32) }), detail: d.model, href: n.webUrl, source: id });
      }
    }
  }

  // NUT: the power is out, the battery is low, or it wants replacing.
  for (const u of data<NutData>(sources, 'nut')?.ups ?? []) {
    fine(`ups-power-${u.name}`, `ups-rb-${u.name}`);
    const left = u.runtimeSec != null ? `${Math.round(u.runtimeSec / 60)} minutes of battery left` : undefined;
    if (u.onBattery || u.lowBattery) {
      alerts.push({
        id: `ups-power-${u.name}`,
        level: 'critical',
        subject: u.name,
        ...(u.lowBattery ? say("{name}'s battery is nearly empty", { name: u.name }) : say('The power is out: {name} is on battery', { name: u.name })),
        detail: [left, u.charge != null ? `${Math.round(u.charge)}% charged` : undefined].filter(Boolean).join(', ') || undefined,
        href: boardWith('power'),
        source: 'nut',
      });
    }
    if (u.replaceBattery) {
      alerts.push({ id: `ups-rb-${u.name}`, level: 'warn', subject: u.name, ...say('{name} needs a new battery', { name: u.name }), detail: u.model, href: boardWith('power'), source: 'nut' });
    }
  }

  // Hosts (Glances, Beszel): one that stops answering, and disks past the
  // storage thresholds.
  for (const src of ['glances', 'beszel'] as const)
  for (const h of data<GlancesData>(sources, src)?.hosts ?? []) {
    fine(`host-down-${h.url}`);
    // A host can be known by its address while it is down, so its alerts are found by either.
    if (!h.ok || h.disksUnread) for (const { alert: a } of was) if (a.source === src && a.id.startsWith('host-disk-') && (a.subject === h.name || a.href === h.url)) unread(a.id);
    if (!h.ok) {
      alerts.push({ id: `host-down-${h.url}`, level: 'warn', subject: h.name, ...say("{name} isn't answering", { name: h.name }), detail: h.error, href: src === 'glances' ? h.url : appUrl(config.beszel), source: src });
      continue;
    }
    for (const d of h.disks) {
      fine(`host-disk-${h.name}-${d.mount}`);
      if (d.pct < config.poolWarnPct) continue;
      alerts.push({
        id: `host-disk-${h.name}-${d.mount}`,
        level: d.pct >= config.poolCritPct ? 'critical' : 'warn',
        subject: h.name,
        ...(d.mount === '/' && !d.size ? say('The disk on {host} is {pct}% full', { host: h.name, pct: Math.round(d.pct) }) : say('{name} on {host} is {pct}% full', { name: d.mount, host: h.name, pct: Math.round(d.pct) })),
        detail: d.size ? `${fmtTB(d.size - d.used)} free` : undefined,
        href: src === 'glances' ? h.url : appUrl(config.beszel),
        source: src,
      });
    }
  }

  // Tracearr: a media server it sees as down, and violations waiting on
  // someone. High severity is a warning; the rest a quiet note.
  const tr = data<TracearrData>(sources, 'tracearr');
  if (tr?.more) for (const { alert: a } of was) if (a.source === 'tracearr' && !a.id.startsWith('tracearr-server-')) unread(a.id);
  for (const sv of tr?.servers ?? []) {
    (sv.status === 'up' ? fine : sv.status === 'down' ? retire : unread)(`tracearr-server-${sv.id}`);
    if (sv.status !== 'down') continue;
    if (alerts.some((x) => x.subject?.toLowerCase() === sv.name.toLowerCase())) continue;
    alerts.push({ id: `tracearr-server-${sv.id}`, level: 'warn', subject: sv.name, ...say('{name} is down', { name: sv.name }), detail: `${sv.reason ? `${sv.reason.replace(/\.$/, '')}. ` : ''}Seen by Tracearr.`, href: tr!.webUrl, source: 'tracearr' });
  }
  for (const v of tr?.violations ?? []) {
    alerts.push({
      id: `tracearr-${v.id}`,
      // It names a person.
      admin: true,
      level: v.severity === 'high' ? 'warn' : 'info',
      subject: v.user,
      title: `${v.rule}: ${v.user}`,
      detail: `${v.server ? `On ${v.server}. ` : ''}Seen by Tracearr.`,
      since: v.at,
      href: `${tr!.webUrl}/violations/${encodeURIComponent(v.id)}`,
      source: 'tracearr',
    });
  }

  // ReadMeABook: a request that failed in the last week (older ones stay on
  // its page, not here), and its own health check when the token is an admin's.
  const rb = data<ReadMeABookData>(sources, 'readmeabook');
  if (rb?.health && rb.health !== 'healthy') {
    alerts.push({
      id: 'readmeabook-health',
      level: 'warn',
      subject: 'ReadMeABook',
      ...say('ReadMeABook reports a problem'),
      detail: `${rb.issues?.length ? `${rb.issues.join('. ').replace(/\.$/, '')}. ` : ''}Seen by ReadMeABook.`,
      href: `${rb.webUrl}/admin`,
      source: 'readmeabook',
    });
  }
  // It lists the latest few: one further back is not known to be over until it is a week old.
  if (rb && rb.failed > rb.failedList.length)
    for (const { alert: a } of was) if (a.source === 'readmeabook' && a.id !== 'readmeabook-health') (now - (a.since ?? 0) > 7 * 86_400_000 ? retire : unread)(a.id);
  // Being tried again is not here yet; arrived is.
  retire(...[...(rb?.waitingList ?? []), ...(rb?.activeList ?? [])].map((r) => `readmeabook-${r.id}`));
  fine(...(rb?.arrived ?? []).map((r) => `readmeabook-${r.id}`));
  for (const r of rb?.failedList ?? []) {
    if (now - r.at > 7 * 86_400_000) {
      retire(`readmeabook-${r.id}`);
      continue;
    }
    alerts.push({
      id: `readmeabook-${r.id}`,
      level: 'warn',
      subject: r.title,
      ...say("{name} didn't download", { name: r.title }),
      detail: `${r.error ? `${r.error.replace(/\.$/, '')}. ` : ''}Seen by ReadMeABook.`,
      since: r.at,
      href: `${rb!.webUrl}/requests`,
      source: 'readmeabook',
    });
  }

  // Autobrr: an IRC network it can't reach, or where it isn't in the announce
  // channels, stops grabbing without a word. A reconnect takes seconds, so a
  // network says so only once it has stayed that way (AUTOBRR_GRACE_MS). A feed
  // that hasn't read for three of its intervals is failing: Autobrr keeps only
  // its last good read.
  const ab = data<AutobrrData>(sources, 'autobrr');
  const words = (state: string) => state.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0]);
  const told = (errors: string[]) => (errors.length ? `${errors.map((e) => e.replace(/\.$/, '')).join('. ')}. ` : '');
  for (const n of ab?.networks ?? []) {
    // Unhealthy for less than its grace is not back: Patchboard's own restart starts that clock over.
    (n.healthy ? fine : unread)(`autobrr-irc-${n.id}`);
    if (!n.down) continue;
    const out = n.channels.filter((c) => !c.monitoring);
    alerts.push({
      id: `autobrr-irc-${n.id}`,
      level: 'warn',
      subject: n.name,
      ...(!n.connected
        ? say("Autobrr isn't connected to {name}", { name: n.name })
        : out.length
          ? say("Autobrr isn't watching {channels} on {name}", { channels: list(out.map((c) => c.name)), name: n.name })
          : say('Autobrr reports a problem on {name}', { name: n.name })),
      detail: `${n.connected ? out.filter((c) => c.state && c.state !== 'Idle').map((c) => `${c.name}: ${words(c.state)}. `).join('') : ''}${told(n.errors)}Nothing announced there is grabbed until it's back. Seen by Autobrr.`,
      since: n.since,
      href: `${ab!.webUrl}/settings/irc`,
      source: 'autobrr',
    });
  }
  // One switched off or removed is in neither list, and goes with no word.
  fine(...(ab?.goodFeeds ?? []).map((id) => `autobrr-feed-${id}`));
  for (const f of ab?.staleFeeds ?? []) {
    alerts.push({
      id: `autobrr-feed-${f.id}`,
      level: 'warn',
      subject: f.name,
      ...say("Autobrr can't read the {name} feed", { name: f.name }),
      detail: `${f.lastRun ? `It runs every ${f.intervalMin} minutes, and no read has worked since.` : `It runs every ${f.intervalMin} minutes, and no read has worked yet.`} Autobrr's logs say why. Seen by Autobrr.`,
      since: f.lastRun,
      href: `${ab!.webUrl}/settings/feeds`,
      source: 'autobrr',
    });
  }

  // Maintainerr: one note per collection that deletes something in the next
  // 3 days (today, tomorrow, the day after), so there's time to save it. A
  // day already past counts as today: it goes on Maintainerr's next run.
  const mt = data<MaintainerrData>(sources, 'maintainerr');
  for (const c of mt?.collections ?? []) {
    const soon = c.days.filter((d) => daysUntil(d.on, now) <= 2);
    if (!soon.length) continue;
    const n = soon.reduce((sum, d) => sum + d.n, 0);
    const first = Math.max(0, daysUntil(soon[0].on, now));
    const last = Math.max(0, daysUntil(soon[soon.length - 1].on, now));
    const titles = c.next.filter((x) => daysUntil(x.on, now) <= 2).map((x) => x.title);
    const name = c.title;
    const title = titles[0] ?? 'an item';
    // Written out in full, so each wording reaches the translations.
    const said =
      n === 1
        ? first === 0
          ? say('{name} deletes {title} today', { name, title })
          : first === 1
            ? say('{name} deletes {title} tomorrow', { name, title })
            : say('{name} deletes {title} in {days} days', { name, title, days: first })
        : first !== last
          ? say('{name} deletes {n} items in the next {days} days', { name, n, days: last + 1 })
          : first === 0
            ? say('{name} deletes {n} items today', { name, n })
            : first === 1
              ? say('{name} deletes {n} items tomorrow', { name, n })
              : say('{name} deletes {n} items in {days} days', { name, n, days: first });
    alerts.push({
      id: `maintainerr-${c.id}`,
      level: 'info',
      subject: c.title,
      ...said,
      detail: `${n > 1 && titles.length ? `${titles.join(', ')}${n > titles.length ? `, and ${n - titles.length} more` : ''}. ` : ''}Seen by Maintainerr.`,
      href: `${mt!.webUrl}/collections/${c.id}`,
      source: 'maintainerr',
    });
  }

  // Syncthing: a folder with files it can't sync, or stopped on an error; a
  // device that hasn't checked in for longer than Settings, Alerts allows it
  // (a day unless you change it). Syncing and paused stay quiet.
  const st = data<SyncthingData>(sources, 'syncthing');
  for (const f of st?.folders ?? []) {
    // Its errors are counted anew while it syncs or scans; idle says it got through.
    (f.state === 'idle' || f.clean ? fine : f.state === 'paused' ? retire : unread)(`sync-folder-${f.id}`);
    if (f.noStatus) continue;
    if (f.state !== 'error' && f.state !== 'failing') continue;
    alerts.push({
      id: `sync-folder-${f.id}`,
      level: 'warn',
      subject: f.label,
      ...(f.state === 'error' ? say('{name} stopped syncing', { name: f.label }) : f.failing === 1 ? say("{name} has {n} file it can't sync", { name: f.label, n: 1 }) : say("{name} has {n} files it can't sync", { name: f.label, n: f.failing })),
      detail: f.error ? `${f.error.replace(/\.$/, '')}. Seen by Syncthing.` : 'Seen by Syncthing.',
      href: st!.webUrl,
      source: 'syncthing',
    });
  }
  for (const d of st?.devices ?? []) {
    (d.paused ? retire : d.connected || d.lastSeen ? fine : unread)(`sync-device-${d.id}`);
    if (!d.lastSeen || !isQuiet(d, now, config)) continue;
    alerts.push({
      id: `sync-device-${d.id}`,
      level: 'warn',
      subject: d.name,
      ...say("{name} hasn't synced in {n} days", { name: d.name, n: Math.floor((now - d.lastSeen) / 86_400_000) }),
      detail: 'Its last contact with Syncthing.',
      since: d.lastSeen,
      href: st!.webUrl,
      source: 'syncthing',
    });
  }

  // BitAxe: a miner running hot, or not answering.
  for (const m of data<MinerData>(sources, 'bitaxe')?.miners ?? []) {
    // A miner that doesn't answer goes by its address, and by its own name once it does.
    for (const { alert: a } of was) if (a.source === 'bitaxe' && a.href === m.url) (m.ok && (a.id.startsWith('miner-down-') || m.tempC != null) ? fine : unread)(a.id);
    if (!m.ok) {
      alerts.push({ id: `miner-down-${m.name}`, level: 'warn', subject: m.name, ...say("Miner {name} isn't answering", { name: m.name }), detail: `${m.error ?? 'No answer'} from ${m.url}.`, href: m.url, source: 'bitaxe' });
    } else if (m.tempC != null && m.tempC >= MINER_WARM_C) {
      alerts.push({
        id: `miner-hot-${m.name}`,
        level: m.tempC >= MINER_HOT_C ? 'critical' : 'warn',
        subject: m.name,
        ...say('Miner {name} is running hot', { name: m.name }),
        detail: `The ASIC is at ${Math.round(m.tempC)} °C. Check its fan and airflow, or lower its frequency in AxeOS.`,
        href: m.url,
        source: 'bitaxe',
      });
    }
  }

  // Tessie: a tire going soft, named, so it's caught before the car's own warning.
  for (const car of data<CarData>(sources, 'tessie')?.cars ?? []) {
    const soft = softTires(car.tires, { tireLowPsi: config.tireLowPsi, tireSpreadPsi: config.tireSpreadPsi });
    (car.tires ? fine : unread)(`car-tire-${car.vin}`);
    if (!soft.length || !car.tires) continue;
    const names: Record<string, string> = { fl: 'front left', fr: 'front right', rl: 'rear left', rr: 'rear right' };
    alerts.push({
      id: `car-tire-${car.vin}`,
      level: 'warn',
      subject: car.name,
      ...(soft.length === 4 ? say("{name}'s tires are low", { name: car.name }) : soft.length > 1 ? say('{name} has {n} low tires', { name: car.name, n: soft.length }) : soft[0] === 'fl' ? say("{name}'s front left tire is low", { name: car.name }) : soft[0] === 'fr' ? say("{name}'s front right tire is low", { name: car.name }) : soft[0] === 'rl' ? say("{name}'s rear left tire is low", { name: car.name }) : say("{name}'s rear right tire is low", { name: car.name })),
      detail: tireDetail(soft, car.tires, names),
      source: 'tessie',
    });
  }

  // Scrutiny: a drive failing its own SMART check is an emergency; failing
  // Scrutiny's stricter thresholds is a warning to plan a replacement.
  for (const d of data<ScrutinyData>(sources, 'scrutiny')?.drives ?? []) {
    fine(`drive-${d.id}`);
    if (d.status === 'ok') continue;
    const where = [d.model, d.host].filter(Boolean).join(', ');
    alerts.push({
      id: `drive-${d.id}`,
      level: d.status === 'failed' ? 'critical' : 'warn',
      subject: d.name,
      ...(d.status === 'failed' ? say('Drive {name} is failing', { name: d.name }) : say('Drive {name} is wearing out', { name: d.name })),
      detail: `${d.status === 'failed' ? 'Its own SMART check failed. Back up what it holds and replace it.' : "It crossed Scrutiny's thresholds. Plan a replacement."}${where ? ` ${where}.` : ''}`,
      href: data<ScrutinyData>(sources, 'scrutiny')?.webUrl,
      source: 'scrutiny',
    });
  }

  // Proxmox: a node that drops out of the cluster.
  for (const n of data<ProxmoxData>(sources, 'proxmox')?.nodes ?? []) {
    fine(`pve-${n.name}`);
    if (!n.online) alerts.push({ id: `pve-${n.name}`, level: 'critical', subject: n.name, ...say('Proxmox node {name} is offline', { name: n.name }), detail: "The cluster can't reach it.", href: appUrl(config.proxmox), source: 'proxmox' });
  }

  // Image updates: one quiet line, not one per container.
  const pending = Object.keys(updates).filter((n) => containers.some((c) => c.name === n));
  if (pending.length) {
    alerts.push({
      id: 'image-updates',
      level: 'info',
      ...(pending.length === 1 ? say('An image update is available for {name}', { name: pending[0] }) : say('{n} containers have image updates', { n: pending.length })),
      detail: pending.length > 1 ? pending.slice(0, 6).join(', ') + (pending.length > 6 ? ', and more' : '') : undefined,
      href: '/stacks?updates=1',
      source: 'patchboard',
    });
  }

  // Sign-in off, and someone reached Patchboard from the internet.
  const open = openToInternetAt();
  // The note ends after a day; that is not the door being shut.
  if (config.auth.mode === 'none') retire('open-to-internet');
  // A demo is open to the internet on purpose, with nothing real behind it.
  if (config.auth.mode === 'none' && !config.demo && open && now - open < 24 * 3_600_000) {
    alerts.push({
      id: 'open-to-internet',
      admin: true,
      level: 'critical',
      ...say('Patchboard is open to the internet with no sign-in'),
      detail: 'Someone reached it from a public address. Turn on a password in Settings, Connections, Sign-in and keys, or put it behind your proxy\'s sign-in.',
      href: '/settings?tab=connections&part=access',
      source: 'patchboard',
    });
  }

  // Diun posting without the token: its update marks never arrive, and nothing else would say so.
  const turned = hookTurnedAway();
  if (turned) retire('hook-turned-away');
  if (turned && config.auth.mode !== 'none' && now - turned.at < 7 * 24 * 3_600_000) {
    alerts.push({
      id: 'hook-turned-away',
      admin: true,
      level: 'warn',
      ...say('Patchboard turned away a webhook from {name}', { name: turned.hook === 'diun' ? 'Diun' : turned.hook }),
      detail: turned.token === 'missing' ? 'It came without a token. Copy the address in Settings, Connections, Sign-in and keys into its webhook settings.' : 'Its token is wrong. Copy the address in Settings, Connections, Sign-in and keys into its webhook settings again.',
      since: turned.at,
      href: '/settings?tab=connections&part=access',
      source: 'patchboard',
    });
  }

  // Single sign-on that lets in anyone the provider knows, without saying so.
  if (config.auth.mode === 'oidc' && !config.auth.oidc.allowed.length && !config.auth.oidc.allowAnyone) {
    alerts.push({
      id: 'oidc-open',
      admin: true,
      level: 'warn',
      ...say('Anyone your sign-in provider knows can open Patchboard'),
      detail: 'Set OIDC_ALLOWED to the people or groups who may, or OIDC_ALLOW_ANYONE=1 if your provider already decides.',
      href: '/settings?tab=connections&part=access',
      source: 'patchboard',
    });
  }

  // Two that Settings, Security also says. Quiet lines: nothing is broken, so no message goes out.
  const p = currentPosture(!!sources.docker?.ok);
  if (p.proxyUnnamed) {
    alerts.push({
      id: 'proxy-unnamed',
      admin: true,
      level: 'info',
      ...say("Patchboard doesn't know the proxy in front of it"),
      detail: "Failed sign-ins count against everyone who comes through it. Set TRUSTED_PROXIES to the proxy's address.",
      href: '/settings?tab=connections&part=access',
      source: 'patchboard',
    });
  }
  if (p.keyNotUsed) {
    alerts.push({
      id: 'key-not-used',
      admin: true,
      level: 'info',
      ...say("PATCHBOARD_SECRET_KEY isn't in use"),
      detail: "It doesn't open your saved secrets, so Patchboard still uses secret.key. Check it for a typo, or set CHANGE_SECRET_KEY=1 for one start.",
      href: '/settings?tab=connections&part=access',
      source: 'patchboard',
    });
  }

  // An integration we can't reach is worth knowing about, but quietly, and
  // only once it has failed for two minutes: restarting Jellyfin isn't news.
  // The link opens that integration's own settings, not the top of the list.
  for (const s of Object.values(sources)) {
    if (s && !s.ok && s.error && (!s.failingSince || now - s.failingSince >= SOURCE_GRACE_MS)) {
      const href = INTEGRATIONS.some((i) => i.id === s.id) ? `/settings?tab=connections&setup=${encodeURIComponent(s.id)}` : '/settings?tab=connections';
      alerts.push({ id: `src-${s.id}`, level: 'info', ...say("Can't reach {name}", { name: s.label }), detail: s.error, since: s.failingSince, href, source: s.id });
    }
  }

  keep('patchboard');
  for (const id of Object.keys(sources) as SourceId[]) keep(id);
  for (const a of alerts) {
    if (a.stale !== undefined || a.level === 'info') continue;
    heldNext.set(a.id, { alert: a, at: (a.source === 'patchboard' ? null : sources[a.source]?.updatedAt) ?? now });
  }
  const up = new Set(alerts.map((a) => a.id));
  const cleared = (h: Held) => (h.alert.source === 'patchboard' || !!sources[h.alert.source]) && verdicts.get(h.alert.id) !== 'retire' && (verdicts.get(h.alert.id) === 'fine' || listedTrouble(h.alert));
  const rank = { critical: 0, warn: 1, info: 2 };
  return {
    alerts: alerts.sort((a, b) => rank[a.level] - rank[b.level]),
    held: [...heldNext.values()],
    fine: [...verdicts].filter(([id, v]) => v === 'fine' && !Object.values(sources).some((s) => namedIn(s, 'unreadAlerts', id))).map(([id]) => id),
    retired: was.filter((h) => !up.has(h.alert.id) && !cleared(h)).map((h) => h.alert.id),
  };
}

/**
 * "Exited (1) 2 hours ago" becomes "Exited with code 1. golift/unpackerr";
 * the alert already shows how long ago, so the status's own time is dropped.
 */
/** "11 times in 5 minutes." Whole minutes, so the words change slowly. */
function loopDetail(crashes: number[], image: string, now: number): string {
  const min = Math.max(1, Math.ceil((now - (crashes[0] ?? now)) / 60_000));
  return `${crashes.length > 1 ? `${crashes.length} times in ${min} ${min === 1 ? 'minute' : 'minutes'}` : 'It stops soon after each start'}. ${image}`;
}

export function stoppedDetail(status: string, image: string): string {
  const code = /Exited \((\d+)\)/.exec(status)?.[1];
  const what =
    code === undefined
      ? status.replace(/\s+(about\s+)?(an?|\d+)\s+\w+\s+ago$/i, '')
      : code === '0' || code === '143'
        ? 'Exited cleanly'
        : code === '137'
          ? "Killed when it didn't stop in time"
          : `Exited with code ${code}`;
  return `${what}. ${image}`;
}

function fmtTB(bytes: number): string {
  return bytes >= 1e12 ? `${(bytes / 1e12).toFixed(1)} TB` : `${Math.round(bytes / 1e9)} GB`;
}

/** "All four at 36 psi. Add air." or "Front left 33 psi, rear right 34 psi. Add air." */
export function tireDetail(soft: string[], tires: Record<string, number>, names: Record<string, string>): string {
  const psi = soft.map((t) => Math.round(tires[t] * PSI));
  if (soft.length === 4 && psi.every((p) => p === psi[0])) return `All four at ${psi[0]} psi. Add air.`;
  const list = soft.map((t, i) => `${names[t]} ${psi[i]} psi`).join(', ');
  return `${list[0].toUpperCase()}${list.slice(1)}. Add air.`;
}
