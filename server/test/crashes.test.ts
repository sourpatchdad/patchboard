import './isolate.ts';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { Catalog, Container, Snapshot } from '../../shared/types.ts';
import { type Held, judge } from '../alerts.ts';
import { CrashLog, LOOP_CALM_MS, upSeconds } from '../crashes.ts';
import { kvGet, kvSet } from '../db.ts';
import * as notify from '../notify.ts';
import { emptyTrack, settle, type Track } from '../transitions.ts';

const T0 = 1_800_000_000_000;
const MIN = 60_000;
beforeEach(() => ['ignored', 'ignored-in-loop', 'ignored-always', 'parked', 'container-track'].forEach((k) => kvSet(k, null)));

/** When two real containers started and died, in seconds, recorded from Docker with a restart policy of always. */
const RECORDED: Record<string, { up: number[]; waits: number[]; end: number }> = {
  'three seconds': { up: [0.1, 3.2, 6.3, 9.9, 14.2, 19.1, 25.4, 34.6, 51.1, 79.8, 134.2, 197.2, 260.8], waits: [2.6, 9.3, 13, 17.3, 21.7, 28.5, 37.6, 54.1, 82.8, 136.8, 200.5, 263.9], end: 270 },
  'twenty-five seconds': { up: [0.1, 25.4, 51.1, 76.1, 101.3, 126.6, 152, 177.1, 202.4, 228.3, 253.5, 278.5], waits: [50.5, 227.6], end: 300 },
};

const box = (state: string, status: string): Container => ({ id: 'p', name: 'photos', image: 'x/photos', state, status, health: null }) as Container;
const running = (sec: number) => box('running', sec < 1 ? 'Up Less than a second' : sec < 60 ? `Up ${Math.floor(sec)} seconds` : `Up ${Math.floor(sec / 60)} minutes`);
const none = { groups: [], dock: [] } as unknown as Catalog;

/** One server over time: what Docker's events say, and a look at it every 10 seconds and just after each event. */
class Story {
  track: Track = settle(emptyTrack(), [running(3600)], T0 - MIN).track;
  held: Held[] = [];
  sent = { seen: new Map<string, number>(), sent: {} as Record<string, string> };
  log = new CrashLog();
  told: string[] = [];
  history: string[] = [];
  opened: number[] = [];
  closed: number[] = [];
  title = '';
  look(ms: number, c: Container, heard = true): void {
    const now = T0 + ms;
    // Through JSON each time, as a restart of Patchboard would.
    const r = settle(JSON.parse(JSON.stringify(this.track)) as Track, [c], now, this.log.take(), () => heard);
    this.track = r.track;
    this.history.push(...r.events.map((e) => e.kind));
    kvSet('container-track', this.track);
    const sources = { docker: { id: 'docker', label: 'Docker', ok: true, updatedAt: now, data: { containers: [c] } } } as unknown as Snapshot['sources'];
    const j = judge(sources, none, {}, now, this.held);
    this.held = j.held;
    for (const id of j.retired) delete this.sent.sent[id];
    const up = j.alerts.find((a) => a.id === 'ctr-down-photos');
    if (!!up !== !!this.title) (up ? this.opened : this.closed).push(ms);
    this.title = up?.title ?? '';
    for (const m of notify.plan(j.alerts, now, this.sent, 'warn')) (notify.delivered(m, this.sent), this.told.push(m.title));
  }
  hear(ms: number, action: string, exitCode?: string): void {
    this.log.hear({ action, name: 'photos', exitCode }, T0 + ms);
  }
}

for (const [label, { up, waits, end }] of Object.entries(RECORDED))
  test(`a container that dies every ${label} is one alert, one message, and one more once it stays up`, () => {
    const s = new Story();
    const starts = up.map((x) => x * 1000);
    const stops = waits.map((x) => x * 1000);
    // It dies as Docker begins to wait, or right before a start with no wait between.
    const deaths = [...stops, ...starts.slice(1).filter((x) => !stops.some((w) => w < x && !starts.some((y) => y > w && y < x))).map((x) => x - 100)].sort((a, b) => a - b);
    const looks = [...new Set([...Array.from({ length: 80 }, (_, i) => i * 10_000), ...starts, ...stops, ...starts.map((x) => x + 400), ...stops.map((x) => x + 400)])].sort((a, b) => a - b);
    let dead = 0;
    for (const ms of looks) {
      while (dead < deaths.length && deaths[dead] <= ms) s.hear(deaths[dead++], 'die', '1');
      const start = starts.filter((x) => x <= ms).at(-1);
      const stop = stops.filter((x) => x <= ms).at(-1);
      s.look(ms, start === undefined ? running(3600) : stop !== undefined && stop > start ? box('restarting', 'Restarting (1) 1 second ago') : running((ms - start) / 1000));
      if (s.title) assert.equal(s.title, 'photos keeps restarting');
    }
    assert.ok(end * 1000 < looks.at(-1)! || deaths.length > 3);
    assert.equal(s.opened.length, 1, 'it opens once');
    if (stops.at(-1)! > starts.at(-1)!) {
      // This recording ends in a wait. Fixed after that, it runs.
      assert.equal(s.closed.length, 0, 'nothing closes it while it crashes');
      for (let ms = 800_000; ms <= 800_000 + LOOP_CALM_MS; ms += 10_000) s.look(ms, running((ms - 800_000) / 1000));
      assert.deepEqual(s.closed, [800_000 + LOOP_CALM_MS]);
    } else assert.ok(s.closed.length === 1 && s.closed[0] - deaths.at(-1)! >= LOOP_CALM_MS && s.closed[0] - deaths.at(-1)! < LOOP_CALM_MS + 11_000, `closed at ${s.closed}`);
    assert.equal(s.told.length, 2, s.told.join(' | '));
    assert.deepEqual(s.history.filter((k) => k === 'container.stopped' || k === 'container.started'), ['container.stopped', 'container.started']);
  });

test('an hour of long waits and short runs is one message', () => {
  const s = new Story();
  for (let ms = 0; ms < 60 * MIN; ms += 4000) {
    const at = ms % 68_000;
    if (at === 0 && ms) s.hear(ms, 'die', '1');
    s.look(ms, at < 60_000 ? box('restarting', 'Restarting (1) 5 seconds ago') : running((at - 60_000) / 1000));
  }
  assert.deepEqual([s.opened.length, s.closed.length, s.told.length], [1, 0, 1]);
});

test('restarts by hand and by an update never look like a loop, however they end', () => {
  for (const code of ['0', '143', '137', '1']) {
    const s = new Story();
    for (let i = 1; i <= 4; i++) {
      s.hear(i * MIN, 'kill');
      s.hear(i * MIN + 5000, 'die', code);
      s.look(i * MIN + 5400, box('exited', `Exited (${code}) 1 second ago`));
      s.hear(i * MIN + 6000, 'start');
      s.look(i * MIN + 6400, running(0));
      s.look(i * MIN + 30_000, running(24));
    }
    assert.deepEqual([s.opened, s.told, s.track.loops], [[], [], {}], `exit code ${code}`);
  }
  // A job started over and over that ends well.
  const s = new Story();
  for (let i = 1; i <= 5; i++) (s.hear(i * MIN, 'start'), s.hear(i * MIN + 9000, 'die', '0'), s.look(i * MIN + 9400, running(0)));
  assert.deepEqual(s.opened, []);
});

test('two crashes are not a loop, three within 30 minutes are', () => {
  const s = new Story();
  const crash = (ms: number) => (s.hear(ms, 'die', '1'), s.look(ms + 400, running(0)));
  crash(MIN);
  crash(12 * MIN);
  assert.deepEqual(s.opened, []);
  crash(40 * MIN);
  assert.deepEqual(s.opened, [], 'the first two are too long ago');
  crash(41 * MIN);
  crash(42 * MIN);
  assert.equal(s.opened.length, 1);
});

test('Ignore holds through a loop, and ends once it runs properly', () => {
  const s = new Story();
  for (const m of [1, 2, 3]) (s.hear(m * MIN, 'die', '1'), s.look(m * MIN + 400, running(0)));
  assert.equal(s.title, 'photos keeps restarting');
  kvSet('ignored', ['photos']);
  kvSet('ignored-in-loop', ['photos']);
  for (const m of [4, 5, 6]) (s.hear(m * MIN, 'die', '1'), s.look(m * MIN + 400, running(0)));
  assert.equal(s.title, '');
  assert.deepEqual(kvGet('ignored'), ['photos']);
  for (let m = 7; m < 13; m++) s.look(m * MIN, running((m - 6) * 60));
  assert.deepEqual(kvGet('ignored'), []);
});

test('Docker gives up: the same alert says it is not running, and nothing says fixed', () => {
  const s = new Story();
  for (const m of [1, 2, 3]) (s.hear(m * MIN, 'die', '1'), s.look(m * MIN + 400, running(0)));
  s.hear(4 * MIN, 'die', '1');
  for (let ms = 4 * MIN; ms < 12 * MIN; ms += 10_000) s.look(ms, box('exited', 'Exited (1) 2 minutes ago'));
  assert.equal(s.title, 'photos is not running');
  assert.deepEqual([s.opened.length, s.closed.length], [1, 0]);
  assert.ok(!s.told.some((t) => /fixed/i.test(t)), s.told.join());
});

test('on another Docker host, an uptime that went backward is a crash', () => {
  assert.deepEqual(['Up Less than a second', 'Up 1 second (health: starting)', 'Up About a minute', 'Up 5 minutes (healthy)', 'Up About an hour', 'Up 2 weeks', 'Exited (1) 3 minutes ago'].map(upSeconds), [0, 1, 60, 300, 3600, 1_209_600, undefined]);
  const s = new Story();
  s.look(0, running(3600), false);
  for (let ms = 10_000; ms < 4 * MIN; ms += 10_000) s.look(ms, running((ms % 25_000) / 1000), false);
  assert.equal(s.opened.length, 1);
  assert.equal(s.closed.length, 0);
});

const crashAt = (s: Story, ms: number) => (s.hear(ms, 'die', '1'), s.look(ms + 400, running(0)));

test('an Ignore on one that is down ends at the next start, even when that start crashes over and over', () => {
  for (const heard of [true, false]) {
    const s = new Story();
    for (let ms = 0; ms < 5 * MIN; ms += 10_000) s.look(ms, box('exited', 'Exited (1) 1 minute ago'), heard);
    kvSet('ignored', ['photos']);
    s.look(5 * MIN, box('exited', 'Exited (1) 5 minutes ago'), heard);
    assert.equal(s.title, '');
    // Started, and the first look lands on its wait.
    for (let ms = 6 * MIN; ms < 20 * MIN; ms += 10_000) {
      const at = ms % 68_000;
      if (heard && at < 10_000) s.hear(ms, 'die', '1');
      s.look(ms, at < 60_000 ? box('restarting', 'Restarting (1) 5 seconds ago') : running((at - 60_000) / 1000), heard);
    }
    assert.deepEqual(kvGet('ignored'), []);
    assert.equal(s.title, 'photos keeps restarting', `heard: ${heard}`);
  }
});

test('ignored between two crashes, nothing says fixed', () => {
  const s = new Story();
  for (const m of [1, 2, 3]) crashAt(s, m * MIN);
  for (let ms = 3 * MIN + 10_000; ms < 6 * MIN; ms += 20_000) crashAt(s, ms);
  assert.ok(s.told.length);
  kvSet('ignored', ['photos']);
  kvSet('ignored-in-loop', ['photos']);
  for (let ms = 6 * MIN; ms < 9 * MIN; ms += 20_000) (crashAt(s, ms), s.look(ms + 10_000, running(9)));
  assert.ok(!s.told.some((t) => /fixed/i.test(t)), s.told.join());
  assert.deepEqual(kvGet('ignored'), ['photos']);
});

test('five minutes means five minutes of running, whatever was missed meanwhile', () => {
  const s = new Story();
  for (const m of [1, 2, 3]) crashAt(s, m * MIN);
  // Nobody looked for a while, and it crashed on: Docker says it has just started.
  s.look(9 * MIN, running(3));
  assert.deepEqual(s.closed, []);
  for (let m = 10; m < 16; m++) s.look(m * MIN, running((m - 9) * 60));
  assert.equal(s.closed.length, 1);
});

test('a signal to reload does not hide the next crash; one that stops it does', () => {
  for (const [signal, opened] of [['1', 1], ['SIGUSR1', 1], ['15', 0], [undefined, 0]] as const) {
    const s = new Story();
    for (const m of [1, 2, 3]) {
      s.log.hear({ action: 'start', name: 'photos' }, T0 + m * MIN - 5000);
      s.log.hear({ action: 'kill', name: 'photos', signal }, T0 + m * MIN - 3000);
      crashAt(s, m * MIN);
    }
    assert.equal(s.opened.length, opened, String(signal));
  }
});

test('one that crashes every nine minutes is one alert too, and ends after twice that', () => {
  const s = new Story();
  const last = 6 * 60 * MIN;
  for (let ms = 0; ms <= last; ms += MIN) {
    if (ms % (9 * MIN) === 0 && ms) crashAt(s, ms);
    else s.look(ms, running((ms % (9 * MIN)) / 1000));
  }
  assert.deepEqual([s.opened.length, s.closed.length, s.told.length], [1, 0, 1], s.told.join());
  for (let ms = last + MIN; ms < last + 30 * MIN; ms += MIN) s.look(ms, running((ms - last) / 1000));
  assert.equal(s.closed.length, 1);
  assert.ok(s.closed[0] - last >= 17 * MIN && s.closed[0] - last <= 19 * MIN, String(s.closed[0] - last));
});

test('one crash caught waiting for its restart is no loop and sends nothing', () => {
  const s = new Story();
  s.hear(MIN, 'die', '1');
  s.look(MIN + 400, box('restarting', 'Restarting (1) Less than a second ago'));
  for (let ms = MIN + 2000; ms < 10 * MIN; ms += 10_000) s.look(ms, running((ms - MIN) / 1000));
  assert.deepEqual([s.opened, s.told], [[], []]);
  assert.ok(!s.history.includes('container.stopped'));
});

test('a loop that ends while its health check fails still counts as started', () => {
  const s = new Story();
  for (const m of [1, 2, 3]) crashAt(s, m * MIN);
  for (let m = 4; m < 10; m++) s.look(m * MIN, { ...running((m - 3) * 60), health: 'unhealthy' } as Container);
  assert.deepEqual(s.history.filter((k) => k !== 'container.unhealthy'), ['container.stopped', 'container.started']);
});

test('a clock set back an hour does not hold a loop open', () => {
  const s = new Story();
  for (const m of [61, 62, 63]) crashAt(s, m * MIN);
  for (let m = 3; m < 10; m++) s.look(m * MIN, running((m - 2) * 60));
  assert.equal(s.closed.length, 1);
});

test("ignoring one host's container leaves a monitor of the same name here alone", () => {
  kvSet('ignored-always', ['plex@pi']);
  const catalog = { groups: [{ name: 'Media', services: [{ name: 'Plex', container: 'plex@pi' }] }], dock: [] } as unknown as Catalog;
  const two = (local: string) => [{ ...box(local, 'Up 3 hours'), name: 'plex' }, { ...box('exited', 'Exited (0) 1 hour ago'), name: 'plex@pi', host: 'pi' }];
  const alerts = (containers: Container[]) =>
    judge({ docker: { id: 'docker', label: 'Docker', ok: true, updatedAt: T0, data: { containers } }, uptimekuma: { id: 'uptimekuma', label: 'Uptime Kuma', ok: true, updatedAt: T0, data: { monitors: [{ id: 1, name: 'plex', status: 'down' }] } } } as unknown as Snapshot['sources'], catalog, {}, T0).alerts.map((a) => a.id);
  assert.deepEqual(alerts(two('running')), ['kuma-1']);
  assert.deepEqual(alerts(two('running').slice(1)), [], 'with only the ignored one, its monitor stays quiet');
});

test('Start from Patchboard ends a plain ignore at once, and leaves Always alone', async () => {
  const { Hono } = await import('hono');
  const { registerContainers } = await import('../routes/containers.ts');
  const app = new Hono();
  registerContainers(app, { hub: { containers: () => [box('exited', 'Exited (1) 1 hour ago')], pollNow: async () => {}, refreshChanges() {}, refreshAlerts() {} } } as unknown as Parameters<typeof registerContainers>[1]);
  const press = (action: string) => app.request('/api/containers/photos/action', { method: 'POST', headers: { 'X-Patchboard': 'action', 'Content-Type': 'application/json' }, body: JSON.stringify({ action }) });
  kvSet('ignored', ['photos', 'other']);
  kvSet('ignored-always', ['photos']);
  await press('stop');
  assert.deepEqual(kvGet('ignored'), ['photos', 'other']);
  await press('start');
  assert.deepEqual([kvGet('ignored'), kvGet('ignored-always')], [['other'], ['photos']]);
});
