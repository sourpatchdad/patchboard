// The hub owns polling. Each adapter runs on its own timer; results are cached
// and pushed to every open browser over SSE. The browser never talks to an
// integration directly, so no key ever leaves the server.

import { CrashLog } from './crashes.ts';
import { purposes } from '../shared/stopped.ts';
import { ignoredNow, noteMeant } from './meant.ts';
import { noteWatched } from './watched.ts';
import { withIcon } from './appicon.ts';
import { firstRunPending } from './firstrun.ts';
import { boardList } from './boards.ts';
import { readFileSync } from 'node:fs';
import { emptyTrack, LOOP_DETAIL, settle, type Track } from './transitions.ts';
import type { Adapter } from './adapters/adapter.ts';
import type { Alert, CarData, ChangeEvent, ChecksData, Container, DeviceView, DockerData, FeedMute, ServerEvent, Snapshot, SourceId, SourceState, StatsData, SystemData, TruenasData } from '../shared/types.ts';
import { carKey, type MinerData, minerKey, TIRES } from '../shared/types.ts';
import { type Held, IGNORED_ALERTS, judge } from './alerts.ts';
import { notice, type Notice } from './noticed.ts';
import { dockerCli } from './cli.ts';
import { checkSelfImage, composeMounted, hasOwnNetwork, selfCheckStatus, whoAmI } from './updater.ts';
import { setOwnNetwork } from './adapters/checks.ts';
import { anyNotifier, dropSent, notifyAlerts, send, sentIds } from './notify.ts';
import { dockerBlind } from './blind.ts';
import { composeDigest, digestDue, digestSettings, gatherDigest } from './digest.ts';
import { getCatalog, setCatalogContainers } from './catalog.ts';
import { config } from './config.ts';
import { addSamples, clearSamples, firstEventAt, kvGet, kvSet, lastEventAt, latestSample, pruneAudit, listChanges, prune, pruneSamples, recordEvent, recordSamples, transaction } from './db.ts';
import { poolSample } from '../shared/pools.ts';

/** kv: which pool the storage history follows (shared/pools.ts). */
const POOL_HISTORY = 'pool.history';
import { demoContainers, demoSampleHistory } from './demo.ts';
import { seedPoolHistoryFromAudits } from './notes.ts';
import { heldContainers, pendingUpdates, settleUpdates } from './updates.ts';
import { inspectImage, watchContainerEvents } from './adapters/docker.ts';
import { checkImages, parseLogins } from './imagewatch.ts';
import { RegistryClient } from './registry.ts';

/** Where the Monitor feed's mutes are kept (shared/feed.ts). */
export const FEED_MUTES = 'feed-mutes';

/** kv: the warnings that are up, so a restart doesn't take a source's silence for a recovery. */
const HELD_ALERTS = 'held-alerts';
/** kv: when each alert was first noticed (noticed.ts). An older version leaves it alone. */
export const NOTICED = 'alert-seen';
/** How stale the saved confirmation times may get. */
const HELD_SAVE_MS = 5 * 60_000;
/** How long the first start after an older version takes to see what is still wrong: a check needs two misses, Autobrr three minutes. */
const SORT_MS = 5 * 60_000;

/** When this server started; a demo's pages reload when it changes. */
const STARTED = Date.now();

type Listener = (e: ServerEvent) => void;

const CHANGE_WINDOW = 48 * 3_600_000;

/** Always on: these keep their loops when integrations change. */
const CORE = new Set<SourceId>(['docker', 'stats', 'system', 'checks']);

/**
 * The version, and for an edge or dev image the commit it was built from:
 * 1.13.0+edge.4f2c1a9. Release images are the plain version. Between releases
 * every edge build is a new version, so wall devices reload onto it and
 * Settings says exactly which build runs.
 */
export const APP_VERSION: string = (() => {
  let base = 'dev';
  try {
    base = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;
  } catch {
    // Run from a checkout without its package.json: just "dev".
  }
  return base + buildSuffix(process.env.PATCHBOARD_BUILD);
})();

/** "edge.4f2c1a9e…" from the image build becomes "+edge.4f2c1a9"; anything else, nothing. */
export function buildSuffix(build: string | undefined): string {
  const m = /^(edge|dev)\.([0-9a-f]{7,40})$/.exec(build ?? '');
  return m ? `+${m[1]}.${m[2].slice(0, 7)}` : '';
}
let selfContainer: string | null = null;
let ownNetwork = false;
void whoAmI().then(async (n) => {
  selfContainer = n;
  ownNetwork = await hasOwnNetwork();
  setOwnNetwork(ownNetwork);
});

/** The longest an unchanged source goes without being sent again. */
const QUIET_MS = 60_000;

/** Which containers are stopped on purpose, for every open page. */
const stoppedOnPurpose = () => ({ ignored: ignoredNow(), ignoredAlways: kvGet<string[]>('ignored-always') ?? [], parked: kvGet<string[]>('parked') ?? [] });

export class Hub {
  /** Containers that died by themselves, from Docker's events, and whether those are coming. */
  private crashes = new CrashLog();
  private hearing = false;
  private sources: Partial<Record<SourceId, SourceState>> = {};
  private alerts: Alert[] = [];
  /** What is up now, and when each was last confirmed. */
  private held: Held[] = kvGet<Held[]>(HELD_ALERTS) ?? [];
  private heldSaved = { ids: '', at: 0 };
  /** When each alert was first noticed. Null until the first look, on a server that never kept it. */
  private noticed: Record<string, Notice> | null = kvGet<Record<string, Notice>>(NOTICED) ?? null;
  /** Coming from a version that kept no such list: what it sent has no source to ask until every one has answered. */
  private sorting = kvGet(HELD_ALERTS) == null;
  private readonly sortUntil = Date.now() + SORT_MS;
  /** Read as healthy at the last look. */
  private fine = new Set<string>();
  private changes: ChangeEvent[] = [];
  private listeners = new Set<Listener>();
  private lastCatalog = '';
  /** What each source last sent, and when: an unchanged poll isn't sent again for a minute. */
  private sent = new Map<SourceId, { body: string; at: number }>();
  private adapters: Adapter[];

  constructor(adapters: Adapter[]) {
    this.adapters = adapters;
    for (const a of adapters) {
      this.sources[a.id] = { id: a.id, label: a.label, ok: false, updatedAt: null, data: null };
    }
    this.changes = listChanges(CHANGE_WINDOW);
  }

  /** Bumped when the adapter set changes, so loops from the old set stop. */
  private generation = 0;

  /**
   * Swap the integrations after settings change in the UI. Old poll loops end
   * at their next tick; sources that went away leave every open tab.
   */
  replaceAdapters(next: Adapter[]): void {
    this.generation++;
    this.adapters = next;
    const keep = new Set(next.map((a) => a.id));
    for (const id of Object.keys(this.sources) as SourceId[]) if (!keep.has(id)) delete this.sources[id];
    for (const a of next) this.sources[a.id] ??= { id: a.id, label: a.label, ok: false, updatedAt: null, data: null };
    this.emit({ type: 'sources', sources: this.sources });
    for (const a of next) if (!CORE.has(a.id)) void this.loop(a);
    // Settings changed: every push line reopens with the new address and key.
    for (const [id, stop] of this.lines) if (!keep.has(id)) (stop(), this.lines.delete(id));
    for (const a of next) this.startLive(a);
    // One that was disconnected takes its alerts along.
    this.refreshAlerts();
  }

  /** Open push lines, by source. */
  private lines = new Map<SourceId, () => void>();

  /** Shutting down: close every push line properly, so Jellyfin and the rest see a goodbye, not a dropped line. */
  closeLines(): void {
    for (const stop of this.lines.values()) stop();
    this.lines.clear();
  }

  /** Open (or reopen) an adapter's push line, if it has one. */
  private startLive(a: Adapter): void {
    this.lines.get(a.id)?.();
    this.lines.delete(a.id);
    if (!a.live) return;
    // A burst of news (three sessions starting) is one poll; never more than one every 3 seconds.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = 0;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        last = Date.now();
        void this.pollNow(a.id);
      }, Math.max(300, last + 3000 - Date.now()));
      timer.unref?.();
    };
    const update = (data: unknown) => {
      const prev = this.sources[a.id];
      if (!prev) return;
      const next: SourceState = { id: a.id, label: a.label, ok: true, updatedAt: Date.now(), data };
      this.sources[a.id] = next;
      this.emit({ type: 'source', state: next });
    };
    this.lines.set(a.id, a.live({ update, refresh }));
  }

  start(): void {
    for (const a of this.adapters) void this.loop(a);
    for (const a of this.adapters) this.startLive(a);
    // Docker pushes lifecycle events; refresh on them instead of waiting for
    // the next 10-second poll. Bursts (a compose up) collapse into one poll.
    if (!config.demo) {
      let t: NodeJS.Timeout | undefined;
      watchContainerEvents(
        (e) => {
          this.crashes.hear(e);
          clearTimeout(t);
          t = setTimeout(() => void this.pollNow('docker'), 400);
        },
        (open) => (this.hearing = open),
      );
    }
    const H = 3_600_000;
    const housekeeping = () => {
      // The first of the 30 days is shown whole, and so is what came just before it.
      prune(32 * 24 * H);
      pruneAudit();
      pruneSamples('ctr.', 2 * 24 * H);
      pruneSamples('svc.', 8 * 24 * H);
      pruneSamples('cpu', 8 * 24 * H);
      pruneSamples('mem.', 8 * 24 * H);
      pruneSamples('car.', 31 * 24 * H);
      pruneSamples('miner.', 8 * 24 * H);
      void seedPoolHistoryFromAudits();
    };
    housekeeping();
    setInterval(housekeeping, 6 * H).unref();
    // A new Patchboard shows up without Diun watching it: one registry
    // request an hour. The first look waits a minute, for Docker's list.
    const selfCheck = () => {
      if (!config.demo) void checkSelfImage(this.containers()).then((flagged) => flagged && this.emitUpdates());
    };
    setTimeout(selfCheck, 60_000).unref();
    setInterval(selfCheck, H).unref();
    // Every image's registry, every few hours, for what Diun missed. Settings
    // can change the pace or turn it off; an hour later it looks again.
    const registry = new RegistryClient(fetch, (host) => parseLogins(config.registryLogins).get(host));
    const imageCheck = async () => {
      const hours = config.updateCheckHours;
      if (!config.demo && hours > 0) {
        const flagged = await checkImages(this.containers(), { client: registry, inspect: inspectImage, self: await whoAmI() }).catch(() => false);
        if (flagged) this.emitUpdates();
      }
      setTimeout(() => void imageCheck(), (hours > 0 ? hours : 1) * H).unref();
    };
    setTimeout(() => void imageCheck(), 3 * 60_000).unref();
    setInterval(() => this.sample(), 60_000).unref();
    // A problem waits two minutes before it notifies; this tick sends it on time.
    setInterval(() => this.tell(), 30_000).unref();
    // The weekly summary, when it's on and its hour has come.
    setInterval(() => void this.sendDigestIfDue(), 60_000).unref();
  }

  /** The data every minute-by-minute chart is drawn from. */
  private sample(): void {
    const at = Date.now();
    const out: [string, number][] = [];
    const sys = this.sources.system?.ok ? (this.sources.system.data as SystemData) : null;
    if (sys) {
      out.push(['cpu', sys.cpuPct]);
      if (sys.mem) {
        out.push(['mem.used', Math.max(0, sys.mem.total - sys.mem.available - sys.mem.arc)]);
        out.push(['mem.arc', sys.mem.arc]);
      }
    }
    // The host's network, all interfaces together: the Monitor's network line.
    const live = this.sources.truenas?.ok ? (this.sources.truenas.data as TruenasData) : null;
    if (live?.net?.length) {
      out.push(['net.rx', live.net.reduce((n, i) => n + i.rx, 0)], ['net.tx', live.net.reduce((n, i) => n + i.tx, 0)]);
    }
    const stats = this.sources.stats?.ok ? (this.sources.stats.data as StatsData) : null;
    for (const [name, s] of Object.entries(stats?.containers ?? {})) {
      out.push([`ctr.cpu:${name}`, s.cpu], [`ctr.mem:${name}`, s.memBytes]);
    }
    const checks = this.sources.checks?.ok ? (this.sources.checks.data as ChecksData) : null;
    for (const c of Object.values(checks?.services ?? {})) {
      if (c.ms != null) out.push([`svc.ms:${c.name}`, c.ms]);
    }
    // Pool size changes slowly; one point every six hours is plenty.
    const last = latestSample('pool.used');
    if (!last || at - last.at >= 6 * 3_600_000) {
      const nas = this.sources.truenas?.ok ? (this.sources.truenas.data as TruenasData) : null;
      const s = poolSample(nas?.pools, sys?.pool, kvGet<string>(POOL_HISTORY), !!config.truenas);
      if (s) {
        if (s.restart) {
          clearSamples('pool.used');
          clearSamples('pool.size');
        }
        kvSet(POOL_HISTORY, s.id);
        out.push(['pool.used', s.used], ['pool.size', s.size]);
      }
    }
    // The car's own readings, once each time Tessie has a newer one, kept a month.
    const cars = this.sources.tessie?.ok ? (this.sources.tessie.data as CarData) : null;
    for (const car of cars?.cars ?? []) {
      if ((this.carSeen.get(car.vin) ?? 0) >= car.updatedAt) continue;
      this.carSeen.set(car.vin, car.updatedAt);
      out.push([carKey('battery', car.vin), car.battery], [carKey('range', car.vin), car.rangeMi]);
      if (car.insideC != null) out.push([carKey('inside', car.vin), car.insideC]);
      if (car.outsideC != null) out.push([carKey('outside', car.vin), car.outsideC]);
      for (const t of TIRES) if (car.tires) out.push([carKey(`tire.${t}`, car.vin), car.tires[t]]);
    }
    // Each miner's hashrate, a point a minute, for the Miners widget's line.
    const rigs = this.sources.bitaxe?.ok ? (this.sources.bitaxe.data as MinerData) : null;
    for (const m of rigs?.miners ?? []) if (m.ok) out.push([minerKey(m.name), m.hashGh]);
    if (out.length) recordSamples(at, out);
  }

  /** The newest reading recorded for each car, so a sleeping car isn't recorded again every minute. */
  private carSeen = new Map<string, number>();

  /** Re-read recent changes after something was recorded outside a poll. */
  refreshChanges(): void {
    this.changes = listChanges(CHANGE_WINDOW);
    this.emit({ type: 'changes', changes: this.changes });
  }

  /** Current containers, for routes that need them (detail pages, runbook lookup). */
  /** What the weekly summary says about right now: the rest comes from history. */
  digestNow(): { name: string; running: number; alerts: Alert[]; pendingUpdates: string[]; blind: string | null } {
    return {
      name: kvGet<{ name?: string }>('brand')?.name || 'Patchboard',
      running: this.containers().filter((c) => c.state === 'running').length,
      alerts: this.alerts,
      pendingUpdates: Object.keys(pendingUpdates()),
      blind: dockerBlind(this.sources.docker),
    };
  }

  /** Send the summary once its hour has passed. Marked sent first, so a failing channel can't make it repeat. */
  async sendDigestIfDue(now = Date.now()): Promise<void> {
    const s = digestSettings();
    if (config.demo || !digestDue(s, now) || !anyNotifier()) return;
    kvSet('digest', { ...s, lastSent: now });
    await send(composeDigest(gatherDigest(now, this.digestNow()))).catch(() => {});
  }

  containers(): Container[] {
    return (this.sources.docker?.data as DockerData | null)?.containers ?? [];
  }

  /** Poll one source out of schedule, e.g. after the user changed something. */
  async pollNow(id: SourceId): Promise<void> {
    const a = this.adapters.find((x) => x.id === id);
    if (a) await this.poll(a);
  }

  /** Polls in a row that failed, per source, for the retry below. */
  private misses = new Map<string, number>();

  private async loop(a: Adapter, gen = this.generation): Promise<void> {
    if (gen !== this.generation && !CORE.has(a.id)) return;
    await this.poll(a);
    const missed = this.sources[a.id]?.ok === false ? (this.misses.get(a.id) ?? 0) + 1 : 0;
    this.misses.set(a.id, missed);
    setTimeout(() => void this.loop(a, gen), nextPollIn(a.intervalMs, missed)).unref();
  }

  private async poll(a: Adapter): Promise<void> {
    const prev = this.sources[a.id]!;
    let next: SourceState;
    try {
      const data = await a.fetch();
      next = { id: a.id, label: a.label, ok: true, updatedAt: Date.now(), data };
      if (a.id === 'docker') {
        setCatalogContainers((data as DockerData).containers);
        // A container gained or lost catalog labels: tabs get the new catalog now.
        const cat = JSON.stringify(getCatalog());
        if (cat !== this.lastCatalog) {
          if (this.lastCatalog) this.emit({ type: 'catalog', catalog: getCatalog() });
          this.lastCatalog = cat;
        }
        noteWatched(data as DockerData);
        this.trackContainers((data as DockerData).containers);
      }
    } catch (err) {
      const error = (err as Error).message || 'Unknown error';
      if (prev.error !== error) console.warn(`${a.id}: ${error}`);
      // Keep the last good data so the page degrades instead of going blank.
      next = { ...prev, ok: false, error, failingSince: prev.ok || !prev.failingSince ? Date.now() : prev.failingSince };
    }
    // Disconnected, or set up anew, while this was on its way.
    // The core sources keep their first loop through every save.
    if (!CORE.has(a.id) && !this.adapters.includes(a)) return;
    this.sources[a.id] = next;
    // Every open screen redraws on each update, so a poll that found nothing
    // new stays quiet. Once a minute it goes out anyway, so "updated" times
    // on screen never fall more than a minute behind.
    const body = next.ok ? JSON.stringify(next.data) : `!${next.error ?? ''}`;
    const last = this.sent.get(a.id);
    const now = Date.now();
    if (!last || last.body !== body || now - last.at >= QUIET_MS) {
      this.sent.set(a.id, { body, at: now });
      this.emit({ type: 'source', state: next });
    }
    this.refreshAlerts();
  }

  /** Record container state transitions so "since when" survives restarts. */
  private trackContainers(containers: Container[]): void {
    // Health grids show days before this as "not watched yet".
    if (kvGet('tracking-since') === undefined) kvSet('tracking-since', Math.min(firstEventAt() ?? Date.now(), Date.now()));
    // Brief stops (an update, a restart) settle into one event; see transitions.ts.
    const prev = kvGet<Track>('container-track') ?? { ...emptyTrack(), states: kvGet<Track['states']>('container-states') ?? {} };
    const { track, events } = settle(
      prev,
      containers,
      Date.now(),
      this.crashes.take(),
      (c) => !c.host && this.hearing,
      (name) => Date.now() - (lastEventAt(name, 'container.action') ?? 0) < 2 * 60_000,
    );
    for (const e of events) {
      // Restarted or updated from Patchboard: the command already says so.
      // (Stops and starts are recorded: the health history needs them.
      // Changes hides the twin line instead; see listChanges.)
      if (e.kind === 'container.restarted' && e.at - (lastEventAt(e.subject, 'container.action') ?? 0) < 5 * 60_000) continue;
      recordEvent(e.kind, e.subject, e.detail, e.at);
    }
    const changed = events.length > 0;
    kvSet('container-track', track);
    if (settleUpdates(containers)) this.emitUpdates();
    if (changed) {
      this.changes = listChanges(CHANGE_WINDOW);
      this.emit({ type: 'changes', changes: this.changes });
    }
  }

  /** Diun reported something, or an update was applied: tell every tab. */
  /** Page settings changed: tell every tab. */
  emitPages(pages: import('../shared/pages.ts').Pages): void {
    this.emit({ type: 'pages', pages });
  }

  emitMenu(menu: import('../shared/menu.ts').Menu): void {
    this.emit({ type: 'menu', menu });
  }

  emitBrand(brand: import('../shared/types.ts').Brand): void {
    this.emit({ type: 'brand', brand: withIcon(brand) });
  }

  /** A board was added, saved or deleted: every tab redraws its tabs, and any tab showing `changed` reloads it. */
  emitBoards(changed?: string): void {
    this.emit({ type: 'boards', boards: boardList(), ...(changed ? { changed } : {}) });
  }

  /** A household device's view changed: the events route passes it to that device only. */
  emitHousehold(id: string, view: DeviceView): void {
    this.emit({ type: 'household', id, ...view });
  }

  /** What household devices may be told changed: everything goes out again, and each open one gets it as it now should. */
  resend(): void {
    this.emit({ type: 'sources', sources: this.sources });
    this.emit({ type: 'feedMutes', mutes: kvGet<FeedMute[]>(FEED_MUTES) ?? [] });
    this.refreshAlerts(true);
  }

  /** The Monitor feed's mutes changed: every screen leaves the same lines out. */
  emitFeedMutes(mutes: FeedMute[]): void {
    this.emit({ type: 'feedMutes', mutes });
  }

  /** The catalog changed outside a poll (e.g. a rearrange): tell every tab. */
  emitCatalog(): void {
    const cat = getCatalog();
    this.lastCatalog = JSON.stringify(cat);
    this.emit({ type: 'catalog', catalog: cat });
  }

  emitUpdates(): void {
    this.emit({ type: 'updates', updates: pendingUpdates(), held: [...heldContainers()] });
    this.refreshAlerts();
  }

  /** `force` sends the alerts even when unchanged, so an Ignore shows at once in every open tab. */
  refreshAlerts(force = false): void {
    const now = Date.now();
    const { alerts: listed, held, retired, fine } = judge(this.sources, getCatalog(), pendingUpdates(), now, this.held);
    // The first look since times are kept: what was up already was noticed before now. So was a demo's invented trouble.
    const known = !config.demo && this.noticed ? undefined : new Set((config.demo ? listed : this.held.map((h) => h.alert)).map((a) => a.id));
    const { alerts: next, notices, changed: news } = notice(listed, this.noticed ?? {}, now, known);
    if (news || !this.noticed) kvSet(NOTICED, notices);
    this.noticed = notices;
    this.held = held;
    this.fine = new Set(fine);
    if (this.sources.docker?.ok) noteMeant(this.containers(), purposes(getCatalog(), ignoredNow(), kvGet<string[]>('parked') ?? []), now);
    if (retired.length) dropSent(retired);
    if (force || JSON.stringify(next) !== JSON.stringify(this.alerts)) {
      this.alerts = next;
      this.emit({ type: 'alerts', alerts: next, ...stoppedOnPurpose(), ignoredAlerts: kvGet<string[]>(IGNORED_ALERTS) ?? [] });
    }
    this.tell();
    // Not until the older version's are sorted out, or a restart halfway would lose track of them.
    if (this.sorting) return;
    const ids = JSON.stringify(held.map((h) => [h.alert.id, h.alert.level, h.alert.title]));
    if (ids === this.heldSaved.ids && (!held.length || now - this.heldSaved.at < HELD_SAVE_MS)) return;
    this.heldSaved = { ids, at: now };
    kvSet(HELD_ALERTS, held);
  }

  /** Hands the alerts to the notifier, which sends what is due. */
  private tell(): void {
    if (this.sorting) {
      const all = Object.values(this.sources);
      if (Date.now() < this.sortUntil || all.some((s) => !s.ok && !s.error)) return void notifyAlerts(this.alerts, Date.now(), false);
      this.sorting = false;
      // Those read as healthy are fixed. For the rest there is no telling, and silence beats a wrong "Fixed".
      dropSent(sentIds().filter((id) => !this.fine.has(id) && !this.alerts.some((a) => a.id === id)));
    }
    void notifyAlerts(this.alerts);
  }

  snapshot(): Snapshot {
    return {
      demo: config.demo,
      ...(config.demo ? { demoStarted: STARTED } : {}),
      generatedAt: Date.now(),
      sources: this.sources,
      alerts: this.alerts,
      changes: this.changes,
      catalog: getCatalog(),
      updates: pendingUpdates(),
      held: [...heldContainers()],
      readOnly: config.readOnly,
      ...stoppedOnPurpose(),
      ignoredAlerts: kvGet<string[]>(IGNORED_ALERTS) ?? [],
      feedMutes: kvGet<FeedMute[]>(FEED_MUTES) ?? [],
      poolHistory: kvGet<string>(POOL_HISTORY) ?? null,
      self: { version: APP_VERSION, container: config.demo ? 'patchboard' : selfContainer, ...(ownNetwork && !config.demo ? { ownNetwork } : {}), ...(config.demo ? { check: { at: Date.now(), state: 'current' as const } } : selfCheckStatus() ? { check: selfCheckStatus() } : {}) },
      limits: { poolWarnPct: config.poolWarnPct, poolCritPct: config.poolCritPct, diskWarnC: config.diskWarnC, diskCritC: config.diskCritC, ssdWarnC: config.ssdWarnC, ssdCritC: config.ssdCritC, tireLowPsi: config.tireLowPsi, tireSpreadPsi: config.tireSpreadPsi, syncQuietDays: config.syncQuietDays, syncDeviceDays: config.syncDeviceDays },
      pages: kvGet('pages') ?? {},
      menu: kvGet('menu') ?? {},
      brand: withIcon(kvGet('brand') ?? {}),
      boards: boardList(),
      firstRun: firstRunPending() && !config.readOnly && !config.demo,
      features: [
        'diun',
        ...((dockerCli && composeMounted(this.containers())) || config.demo ? ['updates'] : []),
        ...(config.docsPath || config.demo ? ['runbook'] : []),
        ...(config.dozzleUrl || config.demo ? ['dozzle'] : []),
        ...(config.wake.devices.length || config.demo ? ['wake'] : []),
        ...(config.plex || config.demo ? ['plex'] : []),
        ...(config.dockerHosts.length || config.demo ? ['dockerhosts'] : []),
        ...(config.notify.ntfy || config.demo ? ['ntfy'] : []),
        ...(config.notify.gotify ? ['gotify'] : []),
        ...(config.notify.pushover ? ['pushover'] : []),
        ...(config.notify.email ? ['email'] : []),
        ...(config.notify.discord ? ['discord'] : []),
        ...(config.notify.webhook ? ['webhook'] : []),
        ...(config.books?.hardcoverToken ? ['hardcover'] : config.books?.goodreadsUser ? ['goodreads'] : []),
        // The slim image: Settings says why updates are off.
        ...(!dockerCli && !config.demo ? ['no-docker-cli'] : []),
      ],
      wake: config.demo ? ['Desktop', 'Media PC', 'Backup NAS'] : config.wake.devices.map((d) => d.name),
      links: config.demo
        ? { dozzle: '#', fastmail: '#', miniflux: '#', sonarr: '#', radarr: '#' }
        : {
            dozzle: config.dozzleUrl,
            fastmail: config.fastmail?.webUrl,
            miniflux: config.miniflux?.url,
            sonarr: config.sonarr?.url,
            radarr: config.radarr?.url,
          },
    };
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(e: ServerEvent): void {
    for (const fn of this.listeners) fn(e);
  }
}

/** Demo installs start with a little history so the Changes list isn't empty. */
export function seedDemoHistory(): void {
  if (kvGet('demo-seeded')) return;
  const H = 3_600_000;
  const t = Date.now();
  recordEvent('container.started', 'plex', 'Up 4 hours', t - 4 * H);
  recordEvent('container.restarted', 'sonarr', 'updated', t - 1.5 * H);
  recordEvent('container.stopped', 'plex', 'Exited (0)', t - 4 * H - 40_000);
  recordEvent('container.unhealthy', 'immich-server', 'Up 6 days (unhealthy)', t - 11 * H);
  recordEvent('container.recovered', 'immich-server', undefined, t - 10.6 * H);
  recordEvent('container.stopped', 'recyclarr', 'Exited (0)', t - 9 * H);
  recordEvent('container.stopped', 'immich-server', 'Exited (1)', t - 2 * H);
  // Older history, so the health grids have something to show.
  const D = 24 * H;
  recordEvent('container.stopped', 'immich-server', 'Exited (1)', t - 9 * D);
  recordEvent('container.started', 'immich-server', 'Up', t - 9 * D + 3 * H);
  recordEvent('container.unhealthy', 'immich-server', 'Up (unhealthy)', t - 4 * D);
  recordEvent('container.recovered', 'immich-server', undefined, t - 4 * D + 40 * 60_000);
  recordEvent('container.stopped', 'plex', 'Exited (0)', t - 16 * D);
  recordEvent('container.started', 'plex', 'Up', t - 16 * D + 25 * 60_000);
  recordEvent('container.stopped', 'nextcloud', 'Exited (137)', t - 12 * D);
  recordEvent('container.started', 'nextcloud', 'Up', t - 12 * D + 2 * H);
  recordEvent('container.unhealthy', 'frigate', 'Up (unhealthy)', t - 6 * D);
  recordEvent('container.recovered', 'frigate', undefined, t - 6 * D + 20 * 60_000);
  // An hour of crashing, a night Patchboard itself was off, and two days switched off: one whole day of it at any hour.
  recordEvent('container.stopped', 'frigate', LOOP_DETAIL, t - 13 * D);
  recordEvent('container.started', 'frigate', 'Up', t - 13 * D + H);
  recordEvent('container.action', 'tautulli', 'stop', t - 8 * D - 5000);
  recordEvent('container.stopped', 'tautulli', 'Exited (0)', t - 8 * D);
  recordEvent('container.action', 'tautulli', 'start', t - 6 * D - 5000);
  recordEvent('container.started', 'tautulli', 'Up', t - 6 * D);
  kvSet('meant-spans', { tautulli: [[t - 8 * D, t - 6 * D]] });
  kvSet('watched', { '': { at: t, gaps: [[t - 20 * D, t - 20 * D + 9 * H]] } });
  // Two minutes of waiting for it to come back, then an alert.
  kvSet(NOTICED, { 'ctr-down-immich-server': { at: t - 2 * H + 2 * 60_000 } });
  kvSet('tracking-since', t - 24 * D);
  kvSet('image-updates', {
    // Found after the update it already had (1.5 hours ago), so the two agree.
    sonarr: { image: 'lscr.io/linuxserver/sonarr:latest', at: t - 40 * 60_000, link: '#' },
    'immich-server': { image: 'ghcr.io/immich-app/immich-server:release', at: t - 29 * H, link: '#' },
    caddy: { image: 'caddy:2', at: t - 3 * D, link: '#' },
  });
  kvSet('demo-seeded', true);
}

/** Demo charts start with a day of history instead of a single point. */
export function seedDemoSamples(): void {
  if (kvGet('demo-samples-seeded')) return;
  // One write for all of it: a commit for each of some 1,500 minutes took a demo ten seconds and more to start.
  transaction(() => {
    demoSampleHistory(demoContainers(), addSamples);
    kvSet('demo-samples-seeded', true);
  });
}

/**
 * When to poll again. A failed poll tries again sooner, 30 s and then double
 * each time, so a brief outage (a 503 from the weather service) clears in
 * seconds instead of waiting out a 15-minute interval. Never more often than
 * the source's own interval, so a fast one keeps its pace and a login is
 * never hammered.
 */
export function nextPollIn(intervalMs: number, missed: number): number {
  if (missed <= 0) return intervalMs;
  return Math.min(intervalMs, 30_000 * 2 ** (missed - 1));
}
