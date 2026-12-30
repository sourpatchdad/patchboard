import './isolate.ts';
import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, mock, test } from 'node:test';
import { WebSocketServer } from 'ws';
import type { Alert, Catalog, SourceId, SourceState } from '../../shared/types.ts';
import type { Adapter } from '../adapters/adapter.ts';

// A warning clears on evidence. A source that can't be reached, a reading
// that is missing and a restart are none; something taken away on purpose
// goes without a "Fixed".

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'pb-recovery-'));
const logs = mkdtempSync(join(tmpdir(), 'pb-logs-'));
process.env.LOGS_PATH = logs;

/** What reached the phone. */
const pushed: string[] = [];
/** Holds a message on its way out. */
let slow: Promise<void> | null = null;
/** What the stand-in apps answer, by path. Anything else is a 500. */
let answers: Record<string, unknown> = {};
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const d of req) body += d;
  if (req.url === '/hook') {
    await slow;
    pushed.push((JSON.parse(body) as { title: string }).title);
    return void res.end('{}');
  }
  const hit = Object.keys(answers).find((k) => req.url!.startsWith(k));
  if (!hit) return void res.writeHead(500).end();
  const a = answers[hit];
  res.writeHead(200, { 'content-type': 'application/json' }).end(typeof a === 'string' ? a : JSON.stringify(a));
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
process.env.WEBHOOK_URL = `${base}/hook`;
process.env.NOTIFY_LEVEL = 'warn';

const { computeAlerts, GONE_MS, judge } = await import('../alerts.ts');
type Held = import('../alerts.ts').Held;
const notify = await import('../notify.ts');
const { config, withConfig } = await import('../config.ts');
const { kvGet, kvSet, recordEvent } = await import('../db.ts');
const { Hub } = await import('../hub.ts');

after(() => server.close());
beforeEach(() => {
  pushed.length = 0;
  notify.resetNotifyForTests();
  for (const k of ['held-alerts', 'ignored', 'ignored-alerts', 'parked', 'pbs-failed']) kvSet(k, []);
  kvSet('container-track', null);
});

const none = { groups: [] } as unknown as Catalog;
const MIN = 60_000;
type Data = Record<string, unknown> | null;

/** One install over time: each step is what the sources say then, null for one that can't be reached. */
class Story {
  held: Held[] = [];
  now = 1_800_000_000_000;
  sent = { seen: new Map<string, number>(), sent: {} as Record<string, string> };
  last: Partial<Record<SourceId, SourceState>> = {};
  catalog = none;
  step(sources: Partial<Record<SourceId, Data>>, ms = 3 * MIN): { alerts: Alert[]; warn: Alert[]; told: string[] } {
    this.now += ms;
    const next: Partial<Record<SourceId, SourceState>> = {};
    for (const [k, data] of Object.entries(sources) as [SourceId, Data][])
      next[k] = data ? { id: k, label: k, ok: true, updatedAt: this.now, data } : { id: k, label: k, updatedAt: null, data: null, ...this.last[k], ok: false, error: 'HTTP 500', failingSince: this.now - 10 * MIN };
    this.last = next;
    const { alerts, held, retired } = judge(next, this.catalog, {}, this.now, this.held);
    this.held = held;
    for (const id of retired) delete this.sent.sent[id];
    const told = notify.plan(alerts, this.now, this.sent, 'warn');
    for (const m of told) notify.delivered(m, this.sent);
    return { alerts, warn: alerts.filter((a) => a.level !== 'info'), told: told.map((m) => m.title) };
  }
  /** Patchboard starts again: only what is saved comes back. */
  restart(): void {
    this.held = JSON.parse(JSON.stringify(this.held));
    this.sent.seen.clear();
    this.last = {};
  }
}
const ids = (s: { warn: Alert[] }) => s.warn.map((a) => a.id).sort();

// ---- Every kind of alert, through the same story ----

const pool = (x: object = {}) => ({ name: 'tank', status: 'ONLINE', healthy: true, sizeBytes: 100, usedBytes: 10, freeBytes: 90, usedPct: 10, disks: [], scan: null, ...x });
const nas = (x: object = {}) => ({ hostname: 'nas', pools: [pool()], disks: [{ name: 'sda', model: 'M', type: 'HDD', solid: false, tempC: 30 }], alerts: [], ...x });
const box = (x: object = {}) => ({ platform: 'Unraid', name: 'tower', webUrl: '', volumes: [{ name: 'Array', used: 1, total: 100 }], disks: [{ name: 'd1', status: 'ok', tempC: 30, solid: false }], ...x });
const ctr = (x: object = {}) => ({ id: 'c', name: 'plex', image: 'plex:1', state: 'running', status: 'Up', health: 'healthy', ...x });
const mon = (status: string) => ({ link: '', monitors: [{ id: 7, name: 'Site', group: '', status, beats: [] }] });
const run = (x: object = {}) => ({ db: [{ startedAt: Date.now() - 3_600_000, finishedAt: Date.now() - 3_500_000, items: [{ label: 'immich', ok: true }], ...x }], files: [] });
const host = (x: object = {}) => ({ url: 'http://h', ok: true, name: 'h', disks: [{ mount: '/', used: 1, size: 100, pct: 1 }], ...x });
const miner = (x: object = {}) => ({ url: 'http://10.0.0.9', name: 'axe', ok: true, tempC: 50, hashGh: 1, accepted: 0, rejected: 0, ...x });
const ups = (x: object = {}) => ({ ups: [{ name: 'u', model: 'U', onBattery: false, lowBattery: false, replaceBattery: false, charging: false, ...x }] });
const ts = (days: number) => ({ devices: [{ id: 'd', name: 'laptop', online: true, update: false, keyExpires: 1_800_000_000_000 + days * 86_400_000 }] });
const irc = (x: object) => ({ networks: [{ id: 1, name: 'n', connected: false, healthy: false, down: false, channels: [], errors: [], ...x }], staleFeeds: [] });
const folder = (state: string) => ({ folders: [{ id: 'f', label: 'F', state, failing: state === 'failing' ? 2 : 0 }], devices: [] });
const media = (status: string) => ({ servers: [{ id: 1, name: 'Plex', status }], violations: [] });
const env = (x: object) => ({ envs: [{ id: 1, name: 'e', up: true, unhealthy: 0, snapshotAt: 1, ...x }] });
const car = (bar?: number) => ({ cars: [{ vin: 'V', name: 'Car', ...(bar ? { tires: { fl: bar, fr: bar, rl: bar, rr: bar } } : {}) }] });

/** Source, alert, trouble, healthy, and an answer that works but lacks this reading, where there can be one. */
const KINDS: [SourceId, string, Data, Data, Data?][] = [
  ['truenas', 'pool-health-tank', nas({ pools: [pool({ healthy: false, status: 'DEGRADED' })] }), nas(), nas({ pools: [], unreadAlerts: ['pool-*'] })],
  ['truenas', 'pool-errors-tank', nas({ pools: [pool({ disks: [{ name: 'sda', status: 'ONLINE', errors: 2 }] })] }), nas(), nas({ pools: [], unreadAlerts: ['pool-*'] })],
  ['truenas', 'pool-scrub-tank', nas({ pools: [pool({ scan: { kind: 'SCRUB', state: 'FINISHED', errors: 3 } })] }), nas({ pools: [pool({ scan: { kind: 'SCRUB', state: 'FINISHED', errors: 0 } })] }), nas({ pools: [pool({ scan: { kind: 'SCRUB', state: 'SCANNING', errors: 0 } })] })],
  ['truenas', 'pool-full-tank', nas({ pools: [pool({ usedPct: 99 })] }), nas(), nas({ pools: [pool({ sizeBytes: 0, usedPct: 0 })] })],
  ['truenas', 'disk-temp-sda', nas({ disks: [{ name: 'sda', solid: false, tempC: 71 }] }), nas(), nas({ disks: [{ name: 'sda', solid: false, tempC: null }] })],
  ['truenas', 'nas-a1', nas({ alerts: [{ id: 'a1', level: 'CRITICAL', text: 'A drive failed', at: null }] }), nas(), nas({ unreadAlerts: ['nas-*'] })],
  ['unraid', 'nas-state-unraid', box({ state: 'The array is stopped' }), box(), box({ unreadAlerts: ['nas-state-unraid'] })],
  ['unraid', 'nas-vol-unraid-Array', box({ volumes: [{ name: 'Array', used: 1, total: 100, status: 'warn' }] }), box()],
  ['unraid', 'nas-full-unraid-Array', box({ volumes: [{ name: 'Array', used: 99, total: 100 }] }), box(), box({ volumes: [], unreadAlerts: ['nas-full-unraid-Array'] })],
  ['unraid', 'nas-disk-unraid-d1', box({ disks: [{ name: 'd1', status: 'failed', tempC: 30 }] }), box(), box({ unreadAlerts: ['nas-disk-unraid-d1'] })],
  ['unraid', 'nas-temp-unraid-d1', box({ disks: [{ name: 'd1', status: 'ok', tempC: 71 }] }), box(), box({ disks: [{ name: 'd1', status: 'ok' }] })],
  ['scrutiny', 'drive-w1', { drives: [{ id: 'w1', name: 'sda', status: 'failed' }] }, { drives: [{ id: 'w1', name: 'sda', status: 'ok' }] }],
  ['docker', 'ctr-down-plex', { containers: [ctr({ state: 'exited', status: 'Exited (1)' })] }, { containers: [ctr()] }, { containers: [ctr({ state: 'created', status: 'Created' })] }],
  ['docker', 'ctr-unhealthy-plex', { containers: [ctr({ health: 'unhealthy' })] }, { containers: [ctr()] }, { containers: [ctr({ health: 'starting' })] }],
  ['docker', 'dockerhost-b', { containers: [], hosts: [{ name: 'b', ok: false, error: 'x' }] }, { containers: [], hosts: [{ name: 'b', ok: true }] }],
  ['uptimekuma', 'kuma-7', mon('down'), mon('up'), mon('pending')],
  ['gatus', '7', mon('down'), mon('up'), mon('unknown')],
  ['pbs', '7', mon('down'), mon('up')],
  ['backups', 'bk-db-fail', run({ items: [{ label: 'immich', ok: false }] }), run(), run({ startedAt: Date.now() - 1000, finishedAt: null, items: [] })],
  ['backups', 'bk-db-stale', run({ startedAt: Date.now() - 40 * 3_600_000 }), run(), { db: [], files: [], unreadAlerts: ['bk-db-*'] }],
  ['prometheus', 'prometheus-x', { alerts: [{ id: 'x', name: 'Disk', severity: 'critical' }], webUrl: '' }, { alerts: [], webUrl: '' }],
  ['glances', 'host-down-http://h', { hosts: [host({ ok: false, disks: [] })] }, { hosts: [host()] }],
  ['glances', 'host-disk-h-/', { hosts: [host({ disks: [{ mount: '/', used: 99, size: 100, pct: 99 }] })] }, { hosts: [host()] }, { hosts: [host({ disks: [], disksUnread: true })] }],
  ['nut', 'ups-power-u', ups({ onBattery: true }), ups(), { ...ups(), unreadAlerts: ['ups-power-u', 'ups-rb-u'] }],
  ['nut', 'ups-rb-u', ups({ replaceBattery: true }), ups(), { ...ups(), unreadAlerts: ['ups-power-u', 'ups-rb-u'] }],
  ['proxmox', 'pve-n1', { nodes: [{ name: 'n1', online: false }], guests: [] }, { nodes: [{ name: 'n1', online: true }], guests: [] }],
  ['portainer', 'pt-down-1', env({ up: false }), env({})],
  ['portainer', 'pt-sick-1', env({ unhealthy: 2 }), env({}), env({ snapshotAt: undefined })],
  ['unifi', 'unifi-s', { devices: [{ id: 's', name: 'Switch', online: false, site: '' }], sites: 1 }, { devices: [{ id: 's', name: 'Switch', online: true, site: '' }], sites: 1 }],
  ['tailscale', 'ts-soon-d', ts(2), ts(90)],
  ['frigate', 'cam-door', { cameras: [{ name: 'door', online: false }] }, { cameras: [{ name: 'door', online: true }] }],
  ['speedtest', 'speed-slow', { latest: { at: 1, down: 1, up: 1, healthy: false } }, { latest: { at: 2, down: 9, up: 9, healthy: true } }],
  ['speedtest', 'speed-failed', { lastFailed: 5, latest: { at: 1, down: 9, up: 9, healthy: true } }, { lastFailed: 5, latest: { at: 6, down: 9, up: 9, healthy: true } }],
  ['adguard', 'dns-off-adguard', { kind: 'adguard', protecting: false }, { kind: 'adguard', protecting: true }],
  ['sonarr', 'sonarr-q-Show', { problems: [{ title: 'Show', message: 'No files' }], health: [] }, { problems: [], health: [] }],
  ['syncthing', 'sync-folder-f', folder('failing'), folder('idle'), folder('syncing')],
  ['autobrr', 'autobrr-irc-1', irc({ down: true }), irc({ connected: true, healthy: true }), irc({})],
  ['tracearr', 'tracearr-server-1', media('down'), media('up'), media('unknown')],
  ['readmeabook', 'readmeabook-health', { health: 'degraded', failedList: [] }, { health: 'healthy', failedList: [] }, { failedList: [], unreadAlerts: ['readmeabook-health'] }],
  ['bitaxe', 'miner-hot-axe', { miners: [miner({ tempC: 99 })] }, { miners: [miner()] }, { miners: [miner({ tempC: undefined })] }],
  ['bitaxe', 'miner-down-10.0.0.9', { miners: [miner({ ok: false, name: '10.0.0.9' })] }, { miners: [miner()] }],
  ['tessie', 'car-tire-V', car(1), car(2.9), car()],
];

for (const [source, id, bad, good, hole] of KINDS) {
  test(`${source}, ${id}: up until it is read as healthy, through silence, a restart and a missing reading`, () => {
    const s = new Story();
    s.step({ [source]: bad });
    const up = s.step({ [source]: bad });
    assert.deepEqual(ids(up), [id], 'one alert');
    assert.equal(up.told.length, 1, 'sent once it lasts');
    assert.equal(up.warn[0].stale, undefined);
    const read = s.now;
    const silences: [string, Data][] = [['the source unreachable', null], ...(hole ? [['the reading missing', hole] as [string, Data]] : [])];
    for (const [why, says] of silences) {
      for (let i = 0; i < 3; i++) {
        const quiet = s.step({ [source]: says });
        assert.deepEqual(ids(quiet), [id], `still up with ${why}`);
        assert.equal(quiet.warn[0].stale, read, 'says when it was last read');
        assert.deepEqual([quiet.warn[0].title, quiet.warn[0].level], [up.warn[0].title, up.warn[0].level], 'in the same words');
        assert.deepEqual(quiet.told, [], `nothing sent with ${why}`);
        assert.equal(quiet.alerts.some((a) => a.id === `src-${source}`), says === null, 'not being reachable is said apart');
      }
    }
    s.restart();
    assert.deepEqual([ids(s.step({ [source]: null })), s.sent.sent[id] !== undefined], [[id], true], 'a restart keeps it');
    const still = s.step({ [source]: bad });
    assert.deepEqual([ids(still), still.warn[0].stale, still.told], [[id], undefined, []], 'still wrong: current again, and no second message');
    const fixed = s.step({ [source]: good });
    assert.deepEqual(ids(fixed), []);
    assert.deepEqual(fixed.told, [`Fixed: ${up.warn[0].title}`], 'a healthy reading is what fixes it');
    assert.deepEqual(s.step({ [source]: good }).told, [], 'said once');
  });
  test(`${source}, ${id}: disconnected on purpose, it goes without a "Fixed"`, () => {
    const s = new Story();
    s.step({ [source]: bad });
    s.step({ [source]: bad });
    const off = s.step({});
    assert.deepEqual([ids(off), off.told, s.held], [[], [], []]);
  });
}

test('a source out of reach raises nothing new, whatever the clock does', () => {
  const s = new Story();
  const away = { folders: [], devices: [{ id: 'd', name: 'laptop', connected: false, paused: false, lastSeen: s.now - 3_600_000 }] };
  for (const [src, data] of [['tailscale', ts(8)], ['backups', run()], ['syncthing', away]] as [SourceId, Data][]) {
    assert.deepEqual(ids(s.step({ [src]: data }, 0)), [], src);
    assert.deepEqual(ids(s.step({ [src]: null }, 20 * 86_400_000)), [], src);
    s.now = 1_800_000_000_000;
  }
});

test('trouble seen once and then silence is listed, and only sent once it is seen to last', () => {
  const s = new Story();
  const bad = nas({ pools: [pool({ healthy: false, status: 'DEGRADED' })] });
  s.step({ truenas: bad });
  for (let i = 0; i < 4; i++) {
    const quiet = s.step({ truenas: null });
    assert.deepEqual([ids(quiet), quiet.told], [['pool-health-tank'], []]);
  }
  assert.equal(s.step({ truenas: bad }).told.length, 1);
  assert.equal(s.step({ truenas: nas() }).told.length, 1);
});

// ---- Taken away, switched off, covered ----

test('a drive taken out goes after two minutes, without a "Fixed"; one back in time never left', () => {
  const hot = nas({ disks: [{ name: 'sda', solid: false, tempC: 71 }] });
  const s = new Story();
  s.step({ truenas: hot });
  s.step({ truenas: hot });
  assert.deepEqual(ids(s.step({ truenas: nas({ disks: [] }) })), ['disk-temp-sda'], 'missing once');
  assert.deepEqual(s.step({ truenas: hot }).told, [], 'back');
  s.step({ truenas: nas({ disks: [] }) });
  const gone = s.step({ truenas: nas({ disks: [] }) }, GONE_MS);
  assert.deepEqual([ids(gone), gone.told], [[], []]);
});

test('a stopped container: made anew it is fixed; stopped on purpose, ignored or covered, it is not', () => {
  const down = { containers: [ctr({ state: 'exited', status: 'Exited (1)' })] };
  const start = () => {
    const s = new Story();
    s.step({ docker: down });
    assert.equal(s.step({ docker: down }).told.length, 1);
    return s;
  };
  let s = start();
  s.step({ docker: { containers: [] } }, 5000);
  assert.deepEqual(s.step({ docker: { containers: [ctr()] } }, 5000).told, ['Fixed: plex is not running'], 'compose took it away and made it again');
  s = start();
  kvSet('ignored', ['plex']);
  assert.deepEqual([ids(s.step({ docker: null })), s.sent.sent], [[], {}], 'ignored while Docker is out of reach');
  kvSet('ignored', []);
  s = start();
  kvSet('parked', ['plex']);
  let r = s.step({ docker: down });
  assert.deepEqual([ids(r), r.told], [[], []], 'stopped from Patchboard');
  kvSet('parked', []);
  s = start();
  const both = { containers: [ctr({ state: 'exited', status: 'Exited (1)', dependsOn: ['db'] }), ctr({ name: 'db', state: 'exited', status: 'Exited (1)' })] };
  r = s.step({ docker: both });
  assert.deepEqual([ids(r), r.told], [['ctr-down-db'], []], "its database's alert speaks for it");
  assert.deepEqual(s.step({ docker: both }).told, ['db is not running'], 'and is sent once it lasts');
});

test('containers of a Docker host out of reach stay up, and the rest are judged', () => {
  const s = new Story();
  const both = { containers: [ctr({ name: 'a@b', state: 'exited', status: 'Exited (1)' }), ctr({ state: 'exited', status: 'Exited (1)' })], hosts: [{ name: 'b', ok: true }] };
  s.step({ docker: both });
  s.step({ docker: both });
  const cut = s.step({ docker: { containers: [ctr()], hosts: [{ name: 'b', ok: false }] } });
  assert.deepEqual(ids(cut), ['ctr-down-a@b', 'dockerhost-b']);
  assert.deepEqual(cut.told, ['Fixed: plex is not running']);
});

test('one trouble is one alert: a monitor or check beside a container Docker can no longer be asked about', () => {
  const s = new Story();
  s.catalog = { groups: [{ services: [{ name: 'Plex', container: 'plex' }] }] } as unknown as Catalog;
  const docker = { containers: [ctr({ state: 'exited', status: 'Exited (1)' })] };
  const checks = { services: { Plex: { name: 'Plex', target: 't', ok: false, fails: 5 } } };
  const uptimekuma = { link: '', monitors: [{ id: 1, name: 'plex', status: 'down', group: '', beats: [] }] };
  s.step({ docker, checks, uptimekuma });
  s.step({ docker, checks, uptimekuma });
  const r = s.step({ docker: null, checks, uptimekuma });
  assert.deepEqual([ids(r), r.told], [['ctr-down-plex'], []]);
  s.restart();
  assert.deepEqual(ids(s.step({ docker: null, checks, uptimekuma })), ['ctr-down-plex'], 'nor after a restart');
});

test('one pool is one alert: the local disk does not repeat a TrueNAS that went quiet', () => {
  const s = new Story();
  const system = { pool: { path: '/mnt', usedPct: 99, usedBytes: 99, totalBytes: 100 } };
  s.step({ truenas: nas({ pools: [pool({ usedPct: 99 })] }), system });
  s.restart();
  assert.deepEqual(ids(s.step({ truenas: null, system })), ['pool-full-tank']);
});

test('a monitor paused and a key that ran out end their warnings without a "Fixed"', () => {
  const s = new Story();
  s.step({ uptimekuma: mon('down'), tailscale: ts(0.1) });
  s.step({ uptimekuma: mon('down'), tailscale: ts(0.1) });
  const r = s.step({ uptimekuma: mon('maintenance'), tailscale: ts(-1) });
  assert.deepEqual([ids(r), r.told], [['ts-exp-d'], []], 'the expired key is an alert of its own, and new');
});

test('nothing remembered: computeAlerts says only what is read now', () => {
  const truenas: SourceState = { id: 'truenas', label: 'TrueNAS', ok: false, updatedAt: 1, data: nas({ pools: [pool({ healthy: false, status: 'DEGRADED' })] }) };
  assert.deepEqual(computeAlerts({ truenas }, none), []);
});

// ---- The adapters say what they went without ----

/** A TrueNAS over its own protocol. */
async function truenas(fn: (say: { temps: unknown; disks: string[]; refuse: string[]; alerts: object[] }, make: () => Adapter) => Promise<void>): Promise<void> {
  const say = { temps: { sda: 30 } as unknown, disks: ['sda'], refuse: [] as string[], alerts: [] as object[] };
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise((r) => wss.once('listening', r));
  wss.on('connection', (ws) =>
    ws.on('message', (raw) => {
      const { id, method } = JSON.parse(String(raw));
      const results: Record<string, unknown> = {
        'auth.login_with_api_key': true,
        'core.subscribe': 'x',
        'system.info': { hostname: 'nas' },
        'disk.temperatures': say.temps,
        'disk.query': say.disks.map((name) => ({ name, type: 'HDD' })),
        'alert.list': say.alerts,
        'pool.query': [{ name: 'tank', status: 'ONLINE', healthy: true, size: 100, allocated: 10 }],
      };
      ws.send(JSON.stringify({ jsonrpc: '2.0', id, ...(say.refuse.includes(method) ? { error: { message: 'Not authorized' } } : { result: results[method] ?? [] }) }));
    }),
  );
  const { truenasAdapter } = await import('../adapters/truenas.ts');
  try {
    await withConfig({ TRUENAS_API_KEY: 'synthetic' }, async () => {
      // Settings turn ws:// into wss://; this stand-in has no certificate.
      config.truenas!.url = `ws://127.0.0.1:${(wss.address() as AddressInfo).port}/api/current`;
      await fn(say, truenasAdapter);
    });
  } finally {
    for (const c of wss.clients) c.terminate();
    wss.close();
  }
}

test('TrueNAS: a drive that ran hot stays hot until a temperature says otherwise', async () => {
  await truenas(async (say, make) => {
    const a = make();
    const s = new Story();
    const poll = async () => s.step({ truenas: (await a.fetch()) as Data });
    assert.deepEqual(ids(await poll()), [], 'healthy to begin with');
    say.temps = { sda: 71 };
    await poll();
    assert.equal((await poll()).told.length, 1, 'hot');
    say.refuse = ['disk.temperatures'];
    for (let i = 0; i < 3; i++) {
      const r = await poll();
      assert.deepEqual([ids(r), r.told], [['disk-temp-sda'], []], 'the temperatures fail');
      assert.ok(r.warn[0].stale);
      assert.ok(!r.alerts.some((x) => x.id.startsWith('src-')), 'the rest of TrueNAS still reads');
      assert.equal((s.last.truenas!.data as { pools: unknown[] }).pools.length, 1);
    }
    say.refuse = [];
    let r = await poll();
    assert.deepEqual([ids(r), r.warn[0].stale, r.told], [['disk-temp-sda'], undefined, []], 'back, and still hot');
    say.temps = {};
    r = await poll();
    assert.deepEqual([ids(r), r.told], [['disk-temp-sda'], []], 'an answer without this drive');
    say.temps = { sda: 34 };
    assert.deepEqual((await poll()).told, ['Fixed: sda is running at 71°C (160°F)']);
    say.temps = { sda: 71 };
    await poll();
    await poll();
    say.disks = [];
    await poll();
    r = await poll();
    assert.deepEqual([ids(r), r.told], [[], []], 'the drive was taken out');
  });
});

test('TrueNAS: a key that may not read temperatures costs nothing else; after a restart one refusal clears nothing', async () => {
  await truenas(async (say, make) => {
    say.refuse = ['disk.temperatures'];
    const s = new Story();
    const a = make();
    for (let i = 0; i < 3; i++) {
      const r = s.step({ truenas: (await a.fetch()) as Data });
      assert.deepEqual([r.alerts, r.told], [[], []]);
    }
    say.refuse = [];
    say.temps = { sda: 71 };
    for (let i = 0; i < 2; i++) s.step({ truenas: (await a.fetch()) as Data });
    // A new adapter has no last answer to fall back on: a first refusal reads as a narrow key.
    s.restart();
    say.refuse = ['disk.query', 'pool.query', 'alert.list'];
    const r = s.step({ truenas: (await make().fetch()) as Data });
    assert.deepEqual([ids(r), r.told], [['disk-temp-sda'], []]);
  });
});

test('TrueNAS: an alert dismissed there is let go; one that leaves its list is fixed', async () => {
  await truenas(async (say, make) => {
    const a = make();
    const s = new Story();
    const poll = async () => s.step({ truenas: (await a.fetch()) as Data });
    const alarm = { uuid: 'x', level: 'CRITICAL', formatted: 'A drive failed' };
    for (const [then, told] of [[[{ ...alarm, dismissed: true }], []], [[], ['Fixed: A drive failed']]] as [object[], string[]][]) {
      say.alerts = [alarm];
      await poll();
      assert.equal((await poll()).told.length, 1);
      say.alerts = then;
      const r = await poll();
      assert.deepEqual([ids(r), r.told], [[], told]);
    }
  });
});

const unreadOf = async (a: Adapter) => ((await a.fetch()) as { unreadAlerts?: string[] }).unreadAlerts;

test('Glances, QNAP and the backup logs name what they could not read', async () => {
  const { glancesAdapter } = await import('../adapters/glances.ts');
  const { qnapAdapter } = await import('../adapters/qnap.ts');
  const { backupsAdapter } = await import('../adapters/backups.ts');
  await withConfig({ GLANCES_URL: base }, async () => {
    answers = { '/api/5/pluginslist': [], '/api/5/system': { hostname: 'h' }, '/api/5/quicklook': {}, '/api/5/mem': {} };
    const read = async () => (await glancesAdapter().fetch()).hosts[0].disksUnread;
    assert.equal(await read(), true);
    answers['/api/5/fs'] = { data: [] };
    assert.equal(await read(), undefined, 'no disks is an answer');
  });
  await withConfig({ QNAP_URL: base, QNAP_USERNAME: 'u', QNAP_PASSWORD: 'synthetic' }, async () => {
    answers = { '/cgi-bin/authLogin.cgi': '<authPassed>1</authPassed><authSid>s</authSid>', '/cgi-bin/management/chartReq.cgi': '<x/>' };
    assert.deepEqual(await unreadOf(qnapAdapter()), ['nas-disk-qnap-*', 'nas-temp-qnap-*']);
    answers['/cgi-bin/disk/qsmart.cgi'] = '<x/>';
    assert.equal(await unreadOf(qnapAdapter()), undefined);
  });
  mkdirSync(join(logs, 'ops'));
  writeFileSync(join(logs, 'ops', 'db-backup.log'), '[11-04-2026 01:00 AM CST] Starting database backups...\nImmich backup complete\n');
  assert.equal(await unreadOf(backupsAdapter()), undefined, 'one script may be all there is');
  // There, and not a file that can be read.
  mkdirSync(join(logs, 'ops', 'file-backup.log'));
  assert.deepEqual(await unreadOf(backupsAdapter()), ['bk-files-*']);
  rmSync(logs, { recursive: true });
});

test('Proxmox Backup Server: a failed job is over when that job works, not when it leaves the two days asked for', async () => {
  const { pbsAdapter } = await import('../adapters/monitors.ts');
  await withConfig({ PBS_URL: base, PBS_TOKEN_ID: 'u@pbs!t', PBS_SECRET: 'synthetic' }, async () => {
    const s = new Story();
    let daysAgo = 1;
    const poll = async (...jobs: [string, string][]) => {
      const endtime = Math.floor(Date.now() / 1000 - daysAgo * 86_400);
      answers = { '/api2/json/status/datastore-usage': { data: [] }, '/api2/json/nodes/localhost/tasks': { data: jobs.map(([worker_type, status]) => ({ worker_type, worker_id: 'a', endtime, status })) } };
      return s.step({ pbs: (await pbsAdapter().fetch()) as unknown as Data });
    };
    const bad: [string, string] = ['verificationjob', 'connection lost'];
    await poll(bad);
    assert.deepEqual((await poll(bad)).told, ['Backup jobs is down']);
    for (const jobs of [[], [['backup', 'OK']]] as [string, string][][]) {
      const r = await poll(...jobs);
      assert.deepEqual([ids(r), r.told], [['pbs-tasks'], []], `${jobs.length} other jobs`);
    }
    daysAgo = 0;
    assert.deepEqual((await poll(['verificationjob', 'OK'])).told, ['Fixed: Backup jobs is down']);
    daysAgo = 9;
    await poll(bad);
    assert.equal((await poll(bad)).told.length, 1);
    const old = await poll();
    assert.deepEqual([ids(old), old.told], [[], []], 'after eight days it is let go, with no word');
    daysAgo = 5;
    await poll(bad);
    assert.equal((await poll(bad)).told.length, 1);
    assert.deepEqual(ids(await poll(['backup', 'OK'])), ['pbs-tasks'], 'five days is not too long');
    kvSet('pbs-failed', { ...kvGet<object>('pbs-failed'), url: 'http://another' });
    const other = await poll(['backup', 'OK']);
    assert.deepEqual([ids(other), other.told], [[], []], "another server's failure is not this one's");
    daysAgo = 1;
    const once: [string, string] = ['reader', 'connection error'];
    await poll(once);
    assert.equal((await poll(once)).told.length, 1);
    const failed = kvGet<{ url: string; tasks: { endtime: number }[] }>('pbs-failed')!;
    kvSet('pbs-failed', { ...failed, tasks: failed.tasks.map((t) => ({ ...t, endtime: t.endtime - 2 * 86_400 })) });
    const done = await poll(['backup', 'OK']);
    assert.deepEqual([ids(done), done.told], [[], []], 'a restore that failed never runs again');
    daysAgo = 5;
    await poll(bad, once);
    assert.deepEqual((await pbsAdapter().fetch() as { closedAlerts?: string[] }).closedAlerts, undefined, 'one of two let go leaves the other');
    answers = { ...answers, '/api2/json/status/datastore-usage': { data: [{ store: 'a' }, { store: 'b', total: 9, used: 1 }] } };
    assert.deepEqual(await unreadOf(pbsAdapter() as unknown as Adapter), ['pbs-store-a']);
  });
});

test('a monitor app that answers with something else is out of reach, not empty', async () => {
  const m = await import('../adapters/monitors.ts');
  answers = { '/': {} };
  await withConfig({ GATUS_URL: base, HEALTHCHECKS_URL: base, HEALTHCHECKS_KEY: 'synthetic', TRAEFIK_URL: base }, async () => {
    for (const make of [m.gatusAdapter, m.healthchecksAdapter, m.traefikAdapter]) await assert.rejects(Promise.resolve(make().fetch()), /didn't list/);
  });
});

test('Unraid: an array or a drive that says nothing about itself is not a healthy one', async () => {
  const { toUnraid } = await import('../adapters/unraid.ts');
  assert.deepEqual(toUnraid({ array: { disks: [{ name: 'd1' }, { name: 'd2', status: 'DISK_OK' }] } }, base).unreadAlerts, ['nas-state-unraid', 'nas-disk-unraid-d1', 'nas-full-unraid-Array']);
  assert.equal(toUnraid({ array: { state: 'STARTED', capacity: { kilobytes: { total: '9', used: '1' } }, disks: [{ name: 'd1', status: 'DISK_OK' }] } }, base).unreadAlerts, undefined);
});

test('NUT: a UPS without a status is not on mains power', async () => {
  let status = 'OB DISCHRG';
  const upsd = createServer((sock) => {
    sock.on('error', () => {});
    sock.on('data', (d) => {
      const cmd = String(d).trim();
      if (cmd === 'LIST UPS') sock.write('BEGIN LIST UPS\nUPS u "U"\nEND LIST UPS\n');
      else if (cmd.startsWith('LIST VAR')) sock.write(`BEGIN LIST VAR u\n${status ? `VAR u ups.status "${status}"\n` : ''}END LIST VAR u\n`);
    });
  });
  await new Promise<void>((r) => upsd.listen(0, '127.0.0.1', r));
  const { nutAdapter } = await import('../adapters/nut.ts');
  try {
    await withConfig({ NUT_HOST: `127.0.0.1:${(upsd.address() as AddressInfo).port}` }, async () => {
      const s = new Story();
      const poll = async () => s.step({ nut: (await nutAdapter().fetch()) as unknown as Data });
      await poll();
      assert.equal((await poll()).told.length, 1);
      for (status of ['', 'WAIT']) assert.deepEqual((await poll()).told, [], JSON.stringify(status));
      status = 'OL CHRG';
      assert.deepEqual((await poll()).told, ['Fixed: The power is out: u is on battery']);
    });
  } finally {
    upsd.close();
  }
});

// ---- The real hub and notifier ----

const fake = (id: SourceId, says: () => Data): Adapter => ({ id, label: id, intervalMs: 3_600_000, fetch: async () => says() ?? Promise.reject(new Error('HTTP 500')) }) as unknown as Adapter;
/** Long enough for a message on its way to arrive. */
const quiet = () => new Promise((r) => setTimeout(r, 120));
const broken = nas({ pools: [pool({ healthy: false, status: 'DEGRADED' })] });

/** Sends what is up, as if it had lasted its two minutes. */
async function sendAll(hub: InstanceType<typeof Hub>): Promise<void> {
  await quiet();
  await notify.notifyAlerts(hub.snapshot().alerts, Date.now() + notify.SETTLE_MS + 1000);
}

test('hub: a restart sends nothing while sources start up, and "Fixed" only after a healthy answer', async () => {
  let says: Data = broken;
  const boot = () => new Hub([fake('truenas', () => says), fake('system', () => ({ cpuPct: 1 }))]);
  const first = boot();
  await first.pollNow('truenas');
  await sendAll(first);
  assert.deepEqual(pushed, ['tank is degraded']);
  const again = boot();
  await again.pollNow('system');
  await quiet();
  assert.deepEqual(pushed.slice(1), [], 'the first source to answer speaks only for itself');
  assert.ok(again.snapshot().alerts.find((a) => a.id === 'pool-health-tank')?.stale, 'listed, as last read');
  says = null;
  await again.pollNow('truenas');
  await quiet();
  assert.deepEqual(pushed.slice(1), []);
  says = nas();
  await again.pollNow('truenas');
  await quiet();
  assert.deepEqual(pushed.slice(1), ['Fixed: tank is degraded']);
  assert.deepEqual(kvGet('held-alerts'), []);
});

test('hub: disconnecting an integration takes its alerts at once, with no message', async () => {
  const hub = new Hub([fake('truenas', () => broken)]);
  await hub.pollNow('truenas');
  await sendAll(hub);
  hub.replaceAdapters([]);
  await quiet();
  assert.deepEqual([hub.snapshot().alerts, kvGet('held-alerts'), notify.sentIds()], [[], [], []]);
  assert.deepEqual(pushed, ['tank is degraded']);
});

test('hub: disconnected while its alert is on the way out, there is still no "Fixed" later', async () => {
  const hub = new Hub([fake('truenas', () => broken)]);
  await hub.pollNow('truenas');
  await quiet();
  let go = () => {};
  slow = new Promise((r) => (go = r));
  const sending = notify.notifyAlerts(hub.snapshot().alerts, Date.now() + notify.SETTLE_MS + 1000);
  await quiet();
  hub.replaceAdapters([]);
  go();
  await sending;
  slow = null;
  await notify.notifyAlerts([]);
  assert.deepEqual([pushed, notify.sentIds()], [['tank is degraded'], []]);
});

test('hub: the first start after an older version waits for every source before it calls anything fixed', async () => {
  const older: Alert[] = [
    { id: 'pool-health-tank', title: 'tank is degraded', level: 'critical', source: 'truenas' },
    { id: 'ctr-down-plex', title: 'plex is not running', level: 'critical', source: 'docker' },
  ];
  const boot = async (says: Data) => {
    notify.resetNotifyForTests();
    kvSet('held-alerts', null);
    // What the older version had sent.
    await notify.notifyAlerts(older, 0);
    await notify.notifyAlerts(older, notify.SETTLE_MS);
    assert.equal(notify.sentIds().length, 2);
    pushed.length = 0;
    const hub = new Hub([fake('system', () => ({ cpuPct: 1 })), fake('truenas', () => says)]);
    await hub.pollNow('system');
    await quiet();
    assert.deepEqual(pushed, [], 'TrueNAS has not answered yet');
    await hub.pollNow('truenas');
    await quiet();
    assert.deepEqual(pushed, [], 'nor has there been time to miss twice');
    mock.timers.enable({ apis: ['Date'], now: Date.now() + 6 * MIN });
    await hub.pollNow('truenas');
    await quiet();
    mock.timers.reset();
  };
  await boot(broken);
  assert.deepEqual([pushed, notify.sentIds()], [[], ['pool-health-tank']], 'no Docker here, so nobody saw plex running');
  await boot(nas());
  assert.deepEqual([pushed, notify.sentIds()], [['Fixed: tank is degraded'], []], 'read as healthy');
  await boot(nas({ pools: [], unreadAlerts: ['pool-*'] }));
  assert.deepEqual([pushed, notify.sentIds()], [[], []], 'not read');
  await boot(null);
  assert.deepEqual([pushed, notify.sentIds()], [[], []], 'with one out of reach it says nothing it cannot know');
});

test('hub: an answer that arrives after its integration was disconnected brings nothing back', async () => {
  let answer = (_: Data) => {};
  const late = { ...fake('truenas', () => null), fetch: () => new Promise<Data>((r) => (answer = r)) } as unknown as Adapter;
  const hub = new Hub([late]);
  const polling = hub.pollNow('truenas');
  hub.replaceAdapters([]);
  answer(broken);
  await polling;
  assert.deepEqual([hub.snapshot().alerts, Object.keys(hub.snapshot().sources)], [[], []]);
});

// ---- Lists that are cut short, and other ways to say nothing ----

/** Raises it, reads `then`, and says what is up and what was sent. */
function afterwards(source: SourceId, bad: Data, then: Data): [string[], string[]] {
  const s = new Story();
  s.step({ [source]: bad });
  assert.equal(s.step({ [source]: bad }).told.length, 1);
  const r = s.step({ [source]: then });
  return [ids(r), r.told];
}

test('a longer list than was read clears nothing it left out', async () => {
  const { sonarrAdapter } = await import('../adapters/arr.ts');
  const { bazarrAdapter, starrAdapter } = await import('../adapters/apps.ts');
  const row = (id: number, stuck = false) => ({ id, title: `Show ${id}`, ...(stuck ? { trackedDownloadStatus: 'warning', errorMessage: 'No files' } : {}) });
  const rows = [...Array.from({ length: 120 }, (_, i) => row(i)), row(120, true)];
  await withConfig({ SONARR_URL: base, SONARR_KEY: 'synthetic', LIDARR_URL: base, LIDARR_KEY: 'synthetic', BAZARR_URL: base, BAZARR_KEY: 'synthetic' }, async () => {
    const both = { '/api/v3/calendar': [], '/api/v3/health': [], '/api/v1/health': [] };
    const long = { totalRecords: 121, records: rows };
    const page = { totalRecords: 121, records: rows.slice(0, 100) };
    answers = { ...both, '/api/v3/queue?pageSize=100': page, '/api/v3/queue?pageSize=141': long, '/api/v1/queue?pageSize=100': page, '/api/v1/queue?pageSize=141': long };
    for (const a of [sonarrAdapter(), starrAdapter('lidarr', 'Lidarr')]) {
      const d = await a.fetch();
      assert.deepEqual([d.problems.map((p) => p.title), d.unreadAlerts], [['Show 120'], undefined], 'the rest is read too');
    }
    answers = { ...both, '/api/v3/queue': page, '/api/v1/queue': page };
    assert.deepEqual((await sonarrAdapter().fetch()).unreadAlerts, ['sonarr-q-*'], 'or said to be missing');
    assert.deepEqual((await starrAdapter('lidarr', 'Lidarr').fetch()).unreadAlerts, ['lidarr-q-*']);
    answers = { '/api/badges': {}, '/api/system/health': { data: [{ object: 'Sonarr', issue: 'down' }] } };
    const bad = (await bazarrAdapter().fetch()) as unknown as Data;
    answers = { '/api/badges': {} };
    const [up, told] = afterwards('bazarr', bad, (await bazarrAdapter().fetch()) as unknown as Data);
    assert.deepEqual([up.length, told], [1, []], "Bazarr's health check failed to load");
  });
  const one = { id: 'r', title: 'Dune', status: 'failed', at: 1_800_000_000_000 };
  assert.deepEqual(afterwards('readmeabook', { failed: 1, failedList: [one] }, { failed: 21, failedList: Array.from({ length: 20 }, (_, i) => ({ ...one, id: `x${i}`, at: 0 })) }), [['readmeabook-r'], []]);
  assert.deepEqual(afterwards('readmeabook', { failed: 1, failedList: [one] }, { failed: 0, failedList: [] })[1], ["Fixed: Dune didn't download"]);
  const violation = { servers: [], violations: [{ id: 'v', severity: 'high', rule: 'Travel', user: 'u', server: 's', at: 1 }] };
  assert.deepEqual(afterwards('tracearr', violation, { servers: [], violations: [], more: true }), [['tracearr-v'], []]);
});

test('closed by hand in the app is not fixed: a dismissed TrueNAS alert, a feed switched off', () => {
  const alarm = nas({ alerts: [{ id: 'a1', level: 'CRITICAL', text: 'A drive failed', at: null }] });
  assert.deepEqual(afterwards('truenas', alarm, nas({ closedAlerts: ['nas-a1'] })), [[], []]);
  const feed = { networks: [], goodFeeds: [], staleFeeds: [{ id: 3, name: 'F', intervalMin: 15 }] };
  assert.deepEqual(afterwards('autobrr', feed, { networks: [], goodFeeds: [3], staleFeeds: [] })[1].length, 1, 'read again');
  const s = new Story();
  for (let i = 0; i < 2; i++) s.step({ autobrr: feed });
  s.step({ autobrr: { networks: [], goodFeeds: [], staleFeeds: [] } });
  const off = s.step({ autobrr: { networks: [], goodFeeds: [], staleFeeds: [] } });
  assert.deepEqual([ids(off), off.told], [[], []]);
});

test('one answer without its subject is not enough, however long until the next', () => {
  const s = new Story();
  const bad = { drives: [{ id: 'w1', name: 'sda', status: 'failed' }] };
  s.step({ scrutiny: bad });
  s.step({ scrutiny: bad });
  s.step({ scrutiny: { drives: [] } });
  const { alerts } = judge(s.last, none, {}, s.now + 10 * MIN, s.held);
  assert.deepEqual(ids({ warn: alerts }), ['drive-w1'], 'other sources polling does not count as an answer');
  assert.deepEqual(s.step({ scrutiny: bad }, 5 * MIN).told, []);
});

test('a scrub cut short, a resilver or no scan at all clears no scrub errors', () => {
  const scan = (x: object | null) => nas({ pools: [pool({ scan: x })] });
  const bad = scan({ kind: 'SCRUB', state: 'FINISHED', errors: 3 });
  for (const x of [{ kind: 'SCRUB', state: 'CANCELED', errors: 0 }, { kind: 'RESILVER', state: 'FINISHED', errors: 0 }, null]) assert.deepEqual(afterwards('truenas', bad, scan(x)), [['pool-scrub-tank'], []]);
});

test('a speed test that is waiting or skipped does not undo the one that failed', async () => {
  const { speedtestAdapter } = await import('../adapters/speedtest.ts');
  await withConfig({ SPEEDTEST_URL: base, SPEEDTEST_TOKEN: 'synthetic', SPEEDTEST_KEY: 'synthetic' }, async () => {
    const run = (status: string, hour: number) => ({ status, created_at: `2026-12-20T0${hour}:00:00Z`, ...(status === 'completed' ? { download: 9e6, upload: 9e6 } : {}) });
    const read = async (...rows: object[]) => {
      answers = { '/api': { data: rows } };
      return (await speedtestAdapter().fetch()) as unknown as Data;
    };
    const bad = await read(run('failed', 2), run('completed', 1));
    assert.deepEqual(afterwards('speedtest', bad, await read(run('running', 3), run('failed', 2), run('completed', 1))), [['speed-failed'], []]);
    assert.deepEqual(afterwards('speedtest', bad, await read(run('completed', 4), run('skipped', 3), run('failed', 2)))[1], ['Fixed: The last speed test failed']);
  });
});

test('Docker out of reach: a check is not kept quiet by a stop nobody meant, and a stop that was meant stays quiet', () => {
  const s = new Story();
  s.catalog = { groups: [{ services: [{ name: 'Plex', container: 'plex' }] }] } as unknown as Catalog;
  const stopped = { containers: [ctr({ state: 'exited', status: 'Exited (0)' })] };
  const checks = { services: { Plex: { name: 'Plex', target: 't', ok: false, fails: 9 } } };
  kvSet('container-track', { states: {}, pending: { plex: { at: s.now + 1000, from: 'running' } } });
  assert.deepEqual(ids(s.step({ docker: stopped, checks: { services: {} } }, 2000)), [], 'stopped seconds ago, perhaps for an update');
  assert.deepEqual(ids(s.step({ docker: null, checks })), ['check-Plex']);
  kvSet('container-track', null);
  kvSet('parked', ['plex']);
  const p = new Story();
  p.catalog = s.catalog;
  const uptimekuma = { link: '', monitors: [{ id: 1, name: 'plex', status: 'down', group: '', beats: [] }] };
  assert.deepEqual(ids(p.step({ docker: stopped, checks, uptimekuma })), []);
  assert.deepEqual(ids(p.step({ docker: null, checks, uptimekuma })), []);
});

test('ignored on a Docker host out of reach', () => {
  const s = new Story();
  const two = (ok: boolean) => ({ docker: { containers: ok ? [ctr({ name: 'a@b', state: 'exited', status: 'Exited (1)' })] : [], hosts: [{ name: 'b', ok }] } });
  s.step(two(true));
  s.step(two(true));
  assert.deepEqual(ids(s.step(two(false))), ['ctr-down-a@b', 'dockerhost-b']);
  kvSet('ignored', ['a@b']);
  assert.deepEqual(ids(s.step(two(false))), ['dockerhost-b']);
});

test('an app that was down stays listed while the database it needs restarts', () => {
  const s = new Story();
  const app = ctr({ name: 'app', state: 'exited', status: 'Exited (1)', dependsOn: ['db'] });
  const db = (state: string) => ctr({ name: 'db', state, status: state === 'running' ? 'Up' : 'Exited (0)' });
  for (let i = 0; i < 2; i++) s.step({ docker: { containers: [app, db('running')] } });
  kvSet('container-track', { states: {}, pending: { db: { at: s.now + 4000, from: 'running' } } });
  const r = s.step({ docker: { containers: [app, db('exited')] } }, 5000);
  assert.deepEqual([ids(r), r.told], [['ctr-down-app'], []]);
  kvSet('container-track', null);
  assert.deepEqual(s.step({ docker: { containers: [app, db('running')] } }, 5000).told, [], 'and is not sent again');
});

test('Syncthing: done and without errors is fixed though files wait on a device; no status says nothing', async () => {
  const { toFolder } = await import('../adapters/syncthing.ts');
  const read = (st: Parameters<typeof toFolder>[1]) => ({ folders: [toFolder({ id: 'f', label: 'F' }, st)], devices: [] });
  const bad = read({ state: 'idle', pullErrors: 2, needBytes: 5, globalBytes: 9 });
  assert.deepEqual(afterwards('syncthing', bad, read({ state: 'idle', needBytes: 5, globalBytes: 9 }))[1].length, 1);
  assert.deepEqual(afterwards('syncthing', bad, read({ state: 'syncing', needBytes: 5, globalBytes: 9 })), [['sync-folder-f'], []]);
  assert.deepEqual(afterwards('syncthing', bad, read(null)), [['sync-folder-f'], []]);
  assert.deepEqual(ids(new Story().step({ syncthing: read(null) })), [], 'and starts nothing');
});

test('a field left out is not a healthy one', async () => {
  const { portainerAdapter } = await import('../adapters/portainer.ts');
  const { unreadIn } = await import('../adapters/qnap.ts');
  const { toSynology } = await import('../adapters/synology.ts');
  const { unifiAdapter } = await import('../adapters/network.ts');
  await withConfig({ PORTAINER_URL: base, PORTAINER_KEY: 'synthetic', UNIFI_URL: base, UNIFI_KEY: 'synthetic' }, async () => {
    answers = { '/api/endpoints': [{ Id: 1 }, { Id: 2, Status: 1 }] };
    assert.deepEqual(await unreadOf(portainerAdapter()), ['pt-down-1']);
    answers = { '/proxy/network/integration/v1/sites?': { data: [] }, '/proxy/network/integration/v1/sites/s/devices': { data: [{ id: 'd' }, { id: 'e', state: 'ONLINE' }] }, '/proxy/network/integration/v1/sites/s/clients': {}, '/proxy/network/integration/v1/sites': { data: [{ id: 's' }] } };
    assert.deepEqual(await unreadOf(unifiAdapter()), ['unifi-d']);
  });
  assert.deepEqual(toSynology({ volumes: [{ id: 'v1' }, { id: 'v2', status: 'normal' }], disks: [{ id: 'd1' }, { id: 'd2', smart_status: 'normal' }] }, 'n', base).unreadAlerts, ['nas-vol-synology-v1', 'nas-disk-synology-d1']);
  const usage = '<volume><volumeValue>1</volumeValue><volumeLabel>Data</volumeLabel></volume><volumeUse><volumeValue>1</volumeValue><total_size>9</total_size><free_size>1</free_size></volumeUse>';
  assert.deepEqual(unreadIn(usage, '<entry><HDNo>1</HDNo></entry><entry><HDNo>2</HDNo><Health>OK</Health></entry>').unreadAlerts, ['nas-vol-qnap-Data', 'nas-disk-qnap-Drive 1']);
  assert.equal(unreadIn(usage.replace('</volumeLabel>', '</volumeLabel><volumeStatus>0</volumeStatus>'), '').unreadAlerts, undefined);
  assert.deepEqual(afterwards('backups', run({ items: [{ label: 'immich', ok: false }] }), run({ items: [] })), [['bk-db-fail'], []], 'a run that names nothing it backed up');
});

test('hub: after a settings save the core sources go on, and a rebuilt app takes only its new answer', async () => {
  let load = 1;
  const core = () => fake('system', () => ({ cpuPct: load }));
  const first = core();
  let answer = (_: Data) => {};
  const old = { ...fake('truenas', () => null), fetch: () => new Promise<Data>((r) => (answer = r)) } as unknown as Adapter;
  const hub = new Hub([first, old]);
  // The loop a source started with, which a save doesn't replace for the core ones.
  const loop = (a: Adapter) => (hub as unknown as { poll(a: Adapter): Promise<void> }).poll(a);
  await loop(first);
  const late = loop(old);
  hub.replaceAdapters([core(), fake('truenas', () => nas())]);
  load = 2;
  await loop(first);
  assert.deepEqual(hub.snapshot().sources.system!.data, { cpuPct: 2 }, 'still read');
  await quiet();
  answer(broken);
  await late;
  assert.deepEqual(hub.snapshot().alerts, [], 'the old address answered last');
});

test('hub: nothing is saved until the older alerts are sorted out, and a dropped alert is news again when it returns', async () => {
  kvSet('held-alerts', null);
  let says: Data = broken;
  const hub = new Hub([fake('truenas', () => says)]);
  await hub.pollNow('truenas');
  assert.equal(kvGet('held-alerts'), null);
  kvSet('held-alerts', []);
  const next = new Hub([fake('truenas', () => says)]);
  await next.pollNow('truenas');
  await sendAll(next);
  notify.dropSent(['pool-health-tank']);
  await sendAll(next);
  await sendAll(next);
  assert.deepEqual(pushed, ['tank is degraded', 'tank is degraded']);
  says = nas();
  await next.pollNow('truenas');
  await quiet();
  assert.deepEqual(pushed.slice(2), ['Fixed: tank is degraded'], 'and its fix is sent');
});

test('Autobrr, Tracearr, Syncthing and ReadMeABook: what the adapters pass on', async () => {
  const { toAutobrr } = await import('../adapters/autobrr.ts');
  const { tracearrAdapter } = await import('../adapters/tracearr.ts');
  const { syncthingAdapter } = await import('../adapters/syncthing.ts');
  const { readmeabookAdapter } = await import('../adapters/readmeabook.ts');
  const { noExpiry } = await import('../adapters/network.ts');
  const now = Date.now();
  const feed = (id: number, x: object = {}) => ({ id, name: `F${id}`, enabled: true, interval: 15, next_run: new Date(now + MIN).toISOString(), last_run: new Date(now - MIN).toISOString(), ...x });
  const feeds = [feed(1), feed(2, { enabled: false }), feed(3, { last_run: new Date(now - 900 * MIN).toISOString() }), feed(4, { next_run: undefined })] as never;
  assert.deepEqual(toAutobrr(base, { networks: [], filters: [], feeds, releases: {} }, now).goodFeeds, [1]);
  await withConfig({ TRACEARR_URL: base, TRACEARR_KEY: 'synthetic', SYNCTHING_URL: base, SYNCTHING_KEY: 'synthetic', READMEABOOK_URL: base, READMEABOOK_KEY: 'synthetic' }, async () => {
    const low = Array.from({ length: 50 }, (_, i) => ({ id: `l${i}`, severity: 'low', created_at: '2026-12-01T00:00:00Z' }));
    const path = '/api/v2/public/violations?acknowledged=false&pageSize=50';
    answers = { '/api/v2/public/servers': { data: [] }, [`${path}&cursor=a%2B`]: { data: [{ ...low[0], id: 'h', severity: 'high' }], meta: { nextCursor: null } }, [path]: { data: low.slice(0, 25), meta: { nextCursor: 'a+' } } };
    let t = await tracearrAdapter().fetch();
    assert.deepEqual([t.violations.map((v) => v.id), t.more], [['h'], undefined], 'past a page of low ones');
    answers = { '/api/v2/public/servers': { data: [] }, [path]: { data: low, meta: { nextCursor: 'a' } } };
    t = await tracearrAdapter().fetch();
    assert.deepEqual([t.more, t.violations.length], [true, 0], 'and no end to them');
    answers = { '/api/v2/public/servers': { data: [] }, [path]: { data: [{ ...low[0], severity: 'high' }], meta: { nextCursor: 'a' } } };
    assert.equal((await tracearrAdapter().fetch()).violations.length, 1, 'the same one again is one');
    answers = { '/api/v2/public/servers': { data: [] }, [path]: {} };
    assert.equal((await tracearrAdapter().fetch()).more, true, 'or no list');
    answers = { '/rest/system/status': { myID: 'me' }, '/rest/config/folders': [{ id: 'f' }], '/rest/config/devices': [], '/rest/system/connections': { connections: {} }, '/rest/stats/device': {} };
    assert.equal((await syncthingAdapter().fetch()).folders[0].noStatus, true);
    answers = { '/api/requests': {} };
    await assert.rejects(Promise.resolve(readmeabookAdapter().fetch()), /didn't list/);
  });
  assert.deepEqual(noExpiry([{ id: 'a' }, { id: 'b', keyExpiryDisabled: true }, { id: 'c', expires: '2027-01-01T00:00:00Z' }]), ['ts-exp-a', 'ts-soon-a']);
});

test('ReadMeABook: past its newest twenty, a book that arrived is fixed and one tried again is let go', () => {
  const one = { id: 'r', title: 'Dune', status: 'failed', at: 1_800_000_000_000 };
  const long = { failed: 25, failedList: Array.from({ length: 20 }, (_, i) => ({ ...one, id: `x${i}`, at: 0 })) };
  const bad = { failed: 1, failedList: [one] };
  assert.deepEqual(afterwards('readmeabook', bad, { ...long, arrived: [one] }), [[], ["Fixed: Dune didn't download"]]);
  assert.deepEqual(afterwards('readmeabook', bad, { ...long, activeList: [one] }), [[], []]);
  assert.equal(afterwards('readmeabook', { health: 'degraded', failed: 0, failedList: [] }, { health: 'healthy', ...long })[1].length, 1, 'its own health is read apart');
});

test('ended for another reason, or too soon to say: no "Fixed"', () => {
  const speedBad = { latest: { at: 1, down: 1, up: 1, healthy: false } };
  const gone: [string, SourceId, Data, Data, string[]][] = [
    ['no thresholds', 'speedtest', speedBad, { latest: { at: 2, down: 1, up: 1 } }, []],
    ['blocking paused on a timer', 'pihole', { kind: 'pihole', protecting: false }, { kind: 'pihole', protecting: false, resumesAt: 9e12 }, []],
    ['a folder paused', 'syncthing', folder('failing'), folder('paused'), []],
    ['a folder idle with errors is not clean', 'syncthing', folder('failing'), folder('syncing'), ['sync-folder-f']],
  ];
  for (const [why, src, bad, then, left] of gone) assert.deepEqual(afterwards(src, bad, then), [left, []], why);
  const both = afterwards('speedtest', speedBad, { lastFailed: 5, latest: { at: 1, down: 9, up: 9, healthy: true } });
  assert.deepEqual(both, [['speed-failed', 'speed-slow'], []], 'the test after it failed');

  const server = { servers: [{ id: 1, name: 'Plex', status: 'down' }], violations: [] };
  assert.equal(afterwards('tracearr', server, { ...server, servers: [{ id: 1, name: 'Plex', status: 'up' }], more: true })[1].length, 1, 'a long list of violations says nothing about servers');

  const s = new Story();
  const switchOff = { devices: [{ id: 's', name: 'Switch', online: false, site: '' }], sites: 1 };
  for (let i = 0; i < 2; i++) s.step({ unifi: switchOff });
  kvSet('ignored-alerts', ['unifi-s']);
  const quietNow = s.step({ unifi: switchOff });
  assert.deepEqual([ids(quietNow), quietNow.told], [[], []], 'ignored');
});

test('a check: covered by its container it goes with no word, and one miss after a restart does not clear it', () => {
  const s = new Story();
  s.catalog = { groups: [{ services: [{ name: 'Web', container: 'plex' }] }] } as unknown as Catalog;
  const checks = (fails: number) => ({ services: { Web: { name: 'Web', target: 't', ok: false, fails } } });
  const up = { containers: [ctr()] };
  for (let i = 0; i < 2; i++) s.step({ docker: up, checks: checks(5) });
  s.restart();
  let r = s.step({ docker: up, checks: checks(1) });
  assert.deepEqual([ids(r), r.told], [['check-Web'], []], 'one miss');
  r = s.step({ docker: { containers: [ctr({ state: 'exited', status: 'Exited (1)' })] }, checks: checks(5) });
  assert.deepEqual([ids(r), r.told], [['ctr-down-plex'], []]);
});

test('started again elsewhere, a container stopped from here no longer keeps its monitor quiet', () => {
  kvSet('parked', ['plex']);
  const s = new Story();
  s.catalog = { groups: [{ services: [{ name: 'Web', container: 'plex' }] }] } as unknown as Catalog;
  const uptimekuma = { link: '', monitors: [{ id: 1, name: 'plex', status: 'down', group: '', beats: [] }] };
  for (let i = 0; i < 2; i++) s.step({ docker: { containers: [ctr()] }, uptimekuma });
  const r = s.step({ docker: null, uptimekuma });
  assert.deepEqual([ids(r), r.told], [['kuma-1'], []]);
  const checks = { services: { Web: { name: 'Web', target: 't', ok: false, fails: 5 } } };
  assert.deepEqual(ids(s.step({ docker: null, checks })), ['check-Web'], 'nor its check');
  assert.deepEqual(kvGet('parked'), [], 'seen running, so that stop is over');
  // The socket proxy itself, stopped from here: Docker is gone before it can say so.
  kvSet('parked', ['plex']);
  recordEvent('container.action', 'plex', 'stop', s.now);
  const p = new Story();
  p.now = s.now;
  p.catalog = s.catalog;
  p.step({ docker: { containers: [ctr()] } }, 5000);
  assert.deepEqual(ids(p.step({ docker: null, checks, uptimekuma })), [], 'last seen running while it was stopping');
});

test('a container that is down and starting over is not fixed while its stop settles', () => {
  const s = new Story();
  const sick = { containers: [ctr({ health: 'unhealthy' })] };
  for (let i = 0; i < 2; i++) s.step({ docker: sick });
  kvSet('container-track', { states: {}, images: {}, pending: { plex: { at: s.now + 4000, status: '' } } });
  const r = s.step({ docker: { containers: [ctr({ state: 'exited', status: 'Exited (0)' })] } }, 5000);
  assert.deepEqual([ids(r), r.told], [['ctr-unhealthy-plex'], []]);
});

test('Unraid: an empty cache slot is not a cache with no size', async () => {
  const { toUnraid } = await import('../adapters/unraid.ts');
  const array = { state: 'STARTED', capacity: { kilobytes: { total: '9', used: '1' } }, caches: [{ name: 'old', status: 'DISK_NP' }, { name: 'cache', status: 'DISK_OK' }] };
  assert.deepEqual(toUnraid({ array }, base).unreadAlerts, ['nas-full-unraid-cache']);
});
