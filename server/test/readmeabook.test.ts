import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Catalog, SourceId, SourceState } from '../../shared/types.ts';
import { computeAlerts } from '../alerts.ts';
import { type RmabList, toBook, toReadMeABook } from '../adapters/readmeabook.ts';

const sources = (s: Partial<Record<SourceId, unknown>>): Partial<Record<SourceId, SourceState>> =>
  Object.fromEntries(Object.entries(s).map(([id, data]) => [id, { id: id as SourceId, label: id, ok: true, updatedAt: Date.now(), data }]));
const catalog: Catalog = { groups: [], dock: [] };
const DAY = 86_400_000;
const failed = JSON.parse(readFileSync(new URL('./fixtures/readmeabook/failed.json', import.meta.url), 'utf8')) as RmabList;

test('ReadMeABook: a request in Patchboard words, with any link in its error left out', () => {
  const b = toBook(failed.requests![0]);
  assert.equal(b.title, 'Example Book');
  assert.equal(b.author, 'A. Writer');
  assert.equal(b.by, 'reader');
  assert.equal(b.status, 'failed');
  assert.equal(b.progress, undefined);
  assert.ok(b.error!.startsWith('Grab failed: Prowlarr returned HTTP 429'));
  assert.ok(!/https?:|apikey|SECRET/.test(b.error!), b.error);
});

test('ReadMeABook: counts from its list, health only with an admin token', () => {
  const none: RmabList = { requests: [], counts: failed.counts };
  const d = toReadMeABook('http://rmab:3030', { waiting: none, active: none, failed, arrived: none });
  assert.deepEqual([d.waiting, d.active, d.failed, d.completed], [0, 0, 3, 93]);
  assert.equal(d.health, undefined);
  const h = toReadMeABook('http://rmab:3030', { waiting: none, active: none, failed, arrived: none }, { systemHealth: { status: 'degraded', issues: ['2 downloads stuck for over 24 hours'] } });
  assert.deepEqual([h.health, h.issues], ['degraded', ['2 downloads stuck for over 24 hours']]);
});

test('ReadMeABook alerts: failures from the last week and a bad health check; older failures stay off', () => {
  const now = Date.now();
  const book = (id: string, title: string, daysAgo: number) => ({ id, title, status: 'failed', at: now - daysAgo * DAY, error: 'Grab failed' });
  const alerts = computeAlerts(
    sources({
      readmeabook: {
        webUrl: 'http://rmab:3030',
        waiting: 2, active: 0, failed: 2, completed: 10,
        waitingList: [], activeList: [], arrived: [],
        failedList: [book('a', 'Recent Book', 1), book('b', 'Old Book', 30)],
        health: 'degraded',
        issues: ['Download client unreachable'],
      },
    }),
    catalog,
    {},
    now,
  );
  assert.deepEqual(alerts.map((a) => a.title).sort(), ['ReadMeABook reports a problem', "Recent Book didn't download"]);
  assert.ok(alerts.every((a) => a.href?.startsWith('http://rmab:3030/')));
});
