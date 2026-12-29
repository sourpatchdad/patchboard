import './isolate.ts';
import { strict as assert } from 'node:assert';
import { mock, test } from 'node:test';
import type { Alert, SourceState } from '../../shared/types.ts';
import type { Adapter } from '../adapters/adapter.ts';
import { computeAlerts } from '../alerts.ts';
import { kvGet, kvSet } from '../db.ts';
import { Hub, NOTICED } from '../hub.ts';
import { CLEARED_MS, notice, type Notice, noticeKey } from '../noticed.ts';

const MIN = 60_000;
const T = 1_800_000_000_000;
const alert = (id: string, more: Partial<Alert> = {}): Alert => ({ id, level: 'warn', title: id, source: 'docker', ...more });

test('an alert keeps its first time while it stays up, and gets a new one once it was gone a while', () => {
  const a = [alert('pool-full')];
  let kept: Record<string, Notice> = {};
  const look = (alerts: Alert[], now: number) => {
    const r = notice(alerts, kept, now);
    kept = r.notices;
    return r;
  };
  assert.equal(look(a, T).alerts[0].seen, T);
  const same = look(a, T + 10 * MIN);
  assert.deepEqual([same.alerts[0].seen, same.changed], [T, false], 'nothing to write either');
  look([], T + 11 * MIN);
  assert.equal(look(a, T + 13 * MIN).alerts[0].seen, T, 'gone for two minutes: the same trouble');
  look([], T + 20 * MIN);
  look([], T + 20 * MIN + CLEARED_MS);
  assert.deepEqual(kept, {}, 'nothing kept of what is over');
  assert.equal(look(a, T + 30 * MIN).alerts[0].seen, T + 30 * MIN);
  // Gone, and nobody looked until long after.
  look([], T + 31 * MIN);
  assert.equal(look(a, T + 90 * MIN).alerts[0].seen, T + 90 * MIN);
});

test('a clock set back never gives a time that is still to come', () => {
  const r = notice([alert('x')], { x: { at: T + 60 * MIN } }, T);
  assert.equal(r.alerts[0].seen, T);
});

test('a health warning reworded while it stays keeps its time, and other ids are kept whole', () => {
  const health = (...messages: string[]) =>
    computeAlerts({ sonarr: { id: 'sonarr', label: 'Sonarr', ok: true, updatedAt: T, data: { upcoming: [], queueTotal: 0, problems: [], health: messages.map((message) => ({ level: 'error', message })) } } as SourceState }, { groups: [], dock: [] }, {}, T);
  const first = notice(health('Indexers unavailable due to failures: a', '2 series were removed'), {}, T);
  const later = notice(health('Indexers unavailable due to failures: a, b', '3 series were removed', 'No download client is available'), first.notices, T + 9 * MIN);
  assert.deepEqual(later.alerts.map((a) => a.seen), [T, T, T + 9 * MIN]);
  assert.equal(noticeKey({ id: 'host-disk-box: 2-/mnt/4', source: 'glances' }), 'host-disk-box: 2-/mnt/4');
  assert.equal(noticeKey({ id: 'sonarr-q-Show 12: Part 3', source: 'sonarr' }), 'sonarr-q-Show 12: Part 3', 'a release is a name');
});

const sick = { pools: [{ name: 'tank', healthy: true, status: 'ONLINE', usedPct: 99, sizeBytes: 100, freeBytes: 1, disks: [] }], disks: [], alerts: [] };
const nas = (says: () => unknown): Adapter => ({ id: 'truenas', label: 'TrueNAS', intervalMs: 1e9, fetch: async () => {
  const d = says();
  if (!d) throw new Error('No answer');
  return d;
} }) as unknown as Adapter;

test('hub: the first time lasts over a restart, and over a source out of reach', async () => {
  let says: unknown = sick;
  kvSet('held-alerts', []);
  mock.timers.enable({ apis: ['Date'], now: T });
  try {
    const one = new Hub([nas(() => says)]);
    await one.pollNow('truenas');
    assert.deepEqual(one.snapshot().alerts.map((a) => [a.id, a.seen]), [['pool-full-tank', T]]);
    mock.timers.setTime(T + 45 * MIN);
    const two = new Hub([nas(() => says)]);
    says = null;
    await two.pollNow('truenas');
    assert.deepEqual(two.snapshot().alerts.filter((a) => a.id === 'pool-full-tank').map((a) => [a.seen, !!a.stale]), [[T, true]], 'not read yet');
    says = sick;
    await two.pollNow('truenas');
    assert.equal(two.snapshot().alerts[0].seen, T);
    says = { ...sick, pools: [{ ...sick.pools[0], usedPct: 10 }] };
    await two.pollNow('truenas');
    assert.deepEqual(two.snapshot().alerts, []);
    mock.timers.setTime(T + 45 * MIN + CLEARED_MS);
    await two.pollNow('truenas');
    assert.deepEqual(kvGet(NOTICED), {});
  } finally {
    mock.timers.reset();
  }
});

test('hub: coming from a version that kept no times, old trouble is not called new', async () => {
  const held = [{ alert: alert('nas-a1', { source: 'truenas', since: T - 600 * MIN }), at: T }];
  mock.timers.enable({ apis: ['Date'], now: T });
  try {
    kvSet(NOTICED, null);
    kvSet('held-alerts', held);
    const hub = new Hub([nas(() => ({ ...sick, alerts: [{ id: 'a1', level: 'CRITICAL', text: 'A drive failed', at: T - 600 * MIN }] }))]);
    await hub.pollNow('truenas');
    assert.deepEqual(hub.snapshot().alerts.map((a) => [a.id, a.seen]).sort(), [['nas-a1', T - 600 * MIN], ['pool-full-tank', T]]);
  } finally {
    mock.timers.reset();
  }
});
