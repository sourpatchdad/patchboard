import './isolate.ts';
import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import type { Container, DayState, UptimeData } from '../../shared/types.ts';

// Under npm test, inside its data folder, which the next run clears: the
// database stays open until the process ends, so it cannot go sooner.
function testRoot(): string {
  const root = process.env.DATA_DIR ?? tmpdir();
  mkdirSync(root, { recursive: true });
  return root;
}

// The uptime grids read only the window and each container's last change
// before it. This checks the answer against the way they were worked out
// before (every event, grouped in memory), kept here as it was, on the same
// synthetic history: ties, actions mixed in, stops not settled yet, days
// before tracking began.

const dir = mkdtempSync(join(testRoot(), 'pb-uptime-'));
process.env.DATA_DIR = dir;
const { kvSet, recordEvent, transaction } = await import('../db.ts');
const { uptimeDays } = await import('../uptime.ts');

// ---- The earlier calculation, unchanged apart from taking its inputs.
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const GRACE = 5 * MIN;
type S = 'running' | 'stopped' | 'unhealthy';
const after: Record<string, S> = { 'container.stopped': 'stopped', 'container.started': 'running', 'container.unhealthy': 'unhealthy', 'container.recovered': 'running' };
const before: Record<string, S> = { 'container.stopped': 'running', 'container.started': 'stopped', 'container.unhealthy': 'running', 'container.recovered': 'unhealthy' };
function localMidnight(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
function earlier(events: { at: number; kind: string; subject: string }[], containers: Container[], days: number, expectStopped: Set<string>, now: number, since: number, pending: Record<string, { at: number }>): UptimeData {
  const today = localMidnight(now);
  const starts: number[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    starts.push(d.getTime());
  }
  const windowStart = starts[0];
  const bySubject = new Map<string, { at: number; kind: string }[]>();
  for (const e of events) bySubject.set(e.subject, [...(bySubject.get(e.subject) ?? []), e]);
  const out: Record<string, DayState[]> = {};
  for (const c of containers) {
    const list = (bySubject.get(c.name) ?? []).filter((e) => e.kind in after);
    if (c.state !== 'running' && pending[c.name] && !list.some((e) => e.at >= pending[c.name].at)) list.push({ at: pending[c.name].at, kind: 'container.stopped' });
    const current: S = c.state !== 'running' ? 'stopped' : c.health === 'unhealthy' ? 'unhealthy' : 'running';
    const prior = list.filter((e) => e.at < windowStart).pop();
    const firstIn = list.find((e) => e.at >= windowStart);
    let state: S = prior ? after[prior.kind] : firstIn ? before[firstIn.kind] : current;
    const spans: [number, number, S][] = [];
    let from = windowStart;
    for (const e of list.filter((x) => x.at >= windowStart)) {
      spans.push([from, e.at, state]);
      state = after[e.kind];
      from = e.at;
    }
    spans.push([from, now, state]);
    out[c.name] = starts.map((start) => {
      const end = start + DAY;
      const lo = Math.max(start, since);
      const hi = Math.min(end, now);
      if (hi <= lo) return 'none';
      let stopped = 0;
      let unhealthy = 0;
      for (const [a, b, s] of spans) {
        const overlap = Math.min(b, hi) - Math.max(a, lo);
        if (overlap <= 0) continue;
        if (s === 'stopped') stopped += overlap;
        if (s === 'unhealthy') unhealthy += overlap;
      }
      if (expectStopped.has(c.name)) return 'up';
      if (stopped >= GRACE) return 'down';
      if (unhealthy >= GRACE) return 'warn';
      return 'up';
    });
  }
  return { days: starts, since, containers: out };
}

// ---- Synthetic history, from a fixed seed.
function rng(seed: number) {
  return () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
    return seed / 2 ** 31;
  };
}
const KINDS = ['container.stopped', 'container.started', 'container.unhealthy', 'container.recovered'] as const;
const NOISE = ['container.action', 'update.applied', 'container.restarted'] as const;

const NOW = new Date(2026, 11, 22, 15, 37, 12).getTime();
const r = rng(20_261_222);
const names = Array.from({ length: 30 }, (_, i) => `app-${i}`);
const historyDays = 200;
let t = NOW - historyDays * DAY;
let count = 0;
// One write for all of them: a commit each took half a minute.
transaction(() => {
  while (t < NOW - MIN && count < 20_000) {
    // Bursts at one moment make ties; actions and updates sit among them.
    const subject = names[Math.floor(r() * names.length)];
    const burst = r() < 0.1 ? 3 : 1;
    for (let i = 0; i < burst; i++) {
      const kind = r() < 0.75 ? KINDS[Math.floor(r() * KINDS.length)] : NOISE[Math.floor(r() * NOISE.length)];
      recordEvent(kind as never, subject, undefined, t);
      count++;
    }
    t += Math.floor(r() * 30 * MIN);
  }
});
// Containers that have never changed, and ones that changed only long ago.
names.push('quiet-one', 'quiet-two');
recordEvent('container.stopped' as never, 'old-only', undefined, NOW - 150 * DAY);
names.push('old-only');
// Edges: a stop not settled yet from before the window with nothing since,
// a change exactly at the 7-day window's first midnight, and an unsettled
// stop at the same moment as a recorded change.
recordEvent('container.started' as never, 'held-stop', undefined, NOW - 50 * DAY);
const sevenDayStart = (() => {
  const d = new Date(localMidnight(NOW));
  d.setDate(d.getDate() - 6);
  return d.getTime();
})();
recordEvent('container.started' as never, 'on-the-edge', undefined, NOW - 20 * DAY);
recordEvent('container.stopped' as never, 'on-the-edge', undefined, sevenDayStart);
const tieAt = NOW - 3 * DAY;
recordEvent('container.started' as never, 'tied', undefined, tieAt);

const containers: Container[] = names.map((name, i) => ({ name, state: i % 4 === 0 ? 'exited' : 'running', health: i % 7 === 0 ? 'unhealthy' : undefined }) as unknown as Container);
const extra = [
  { name: 'held-stop', state: 'exited' },
  { name: 'on-the-edge', state: 'exited' },
  { name: 'tied', state: 'exited' },
] as unknown as Container[];
containers.push(...extra);
const pending: Record<string, { at: number }> = {
  'held-stop': { at: NOW - 35 * DAY },
  tied: { at: tieAt },
  'app-0': { at: NOW - 2 * MIN },
  'app-4': { at: NOW - 100 * DAY },
  'app-8': { at: NOW - 45 * DAY },
  'quiet-one': { at: NOW - 3 * DAY },
  'old-only': { at: NOW - 160 * DAY },
};
kvSet('container-track', { pending });

const raw = new DatabaseSync(join(dir, 'patchboard.db'), { readOnly: true });
const all = raw.prepare('select at, kind, subject from events order by at, id').all().map((x) => ({ at: Number(x.at), kind: String(x.kind), subject: String(x.subject) }));
raw.close();

test('the uptime grids come out the same as before, day for day, on the same history', () => {
  assert.ok(all.length > 5_000, `${all.length} events`);
  const cases: { days: number; now: number; since: number; expect: string[] }[] = [
    { days: 7, now: NOW, since: NOW - historyDays * DAY, expect: [] },
    { days: 30, now: NOW, since: NOW - historyDays * DAY, expect: ['app-3'] },
    { days: 90, now: NOW, since: NOW - 40 * DAY, expect: [] },
    { days: 90, now: NOW - 13 * DAY - 5 * 3_600_000, since: NOW - historyDays * DAY, expect: ['app-5', 'app-6'] },
    { days: 30, now: NOW, since: NOW, expect: [] },
  ];
  for (const c of cases) {
    kvSet('tracking-since', c.since);
    const exp = new Set(c.expect);
    const got = uptimeDays(containers, c.days, exp, c.now);
    const want = earlier(all, containers, c.days, exp, c.now, c.since, pending);
    assert.deepEqual(got, want, `days ${c.days}, now ${new Date(c.now).toISOString()}`);
  }
});

test('a stop not settled yet from before the window decides how it opens, as before', () => {
  kvSet('tracking-since', NOW - historyDays * DAY);
  for (const days of [7, 30, 90]) {
    const got = uptimeDays(extra, days, new Set(), NOW);
    const want = earlier(all, extra, days, new Set(), NOW, NOW - historyDays * DAY, pending);
    assert.deepEqual(got, want, `days ${days}`);
  }
  // Stopped all through a 30-day window, from a stop 35 days ago that isn't settled yet.
  assert.ok(uptimeDays(extra, 30, new Set(), NOW).containers['held-stop'].every((d) => d === 'down'));
});

test('the grids are not all one state, so the comparison means something', () => {
  kvSet('tracking-since', NOW - historyDays * DAY);
  const got = uptimeDays(containers, 30, new Set(), NOW);
  const seen = new Set(Object.values(got.containers).flat());
  for (const s of ['up', 'down', 'warn']) assert.ok(seen.has(s as DayState), `some ${s}`);
});
