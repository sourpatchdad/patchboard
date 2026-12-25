import './isolate.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromSiteWatcher } from '../adapters/monitors.ts';

// Shaped like a public page's /data?days=1: a site that failed earlier and
// is up now, one down now, one paused, one never checked.
const bucket = (start_at: string, successful: number, failed: number) => ({ index: 0, start_at, label: '', latency_ms: 90, successful, failed, unknown: 0, sample_count: successful + failed, success_percent: 0, failure_percent: 0 });

test('sitewatcher: the current state decides; an earlier failure only lowers the uptime', () => {
  const m = fromSiteWatcher([
    {
      domain: 'shop.example.com',
      current_state: 'available',
      totals: { success_percent: 98.80478087649402, latency_ms: 142.25 },
      response_times: [{ minutes: 15, latency_ms: 134.66666666666669 }, { minutes: 60, latency_ms: 140 }],
      buckets: [bucket('2026-12-06T10:00:00Z', 2, 0), bucket('2026-12-06T10:12:00Z', 1, 1), bucket('2026-12-06T10:24:00Z', 0, 0), bucket('2026-12-06T10:36:00Z', 3, 0), bucket('2026-12-06T10:48:00Z', 2, 0)],
    },
    {
      domain: 'api.example.com',
      current_state: 'unavailable',
      totals: { success_percent: 0, latency_ms: null },
      response_times: [{ minutes: 15, latency_ms: null }],
      buckets: [bucket('2026-12-06T10:36:00Z', 0, 2), bucket('2026-12-06T10:48:00Z', 0, 1)],
    },
    { domain: 'old.example.com', current_state: 'paused', totals: { success_percent: 100, latency_ms: 50 }, buckets: [bucket('2026-12-06T08:00:00Z', 1, 0)] },
    { domain: 'new.example.com', current_state: 'no_recent_data', totals: { success_percent: null, latency_ms: null }, buckets: [] },
    { current_state: 'available' },
  ]);
  assert.deepEqual(
    m.map((x) => [x.id, x.name, x.status, x.uptime24, x.ping, x.msg, x.since, x.beats.join(' ')]),
    [
      ['sitewatcher-shop.example.com', 'shop.example.com', 'up', 98.8, 135, undefined, Date.parse('2026-12-06T10:36:00Z'), 'up down up up'],
      ['sitewatcher-api.example.com', 'api.example.com', 'down', 0, undefined, undefined, Date.parse('2026-12-06T10:36:00Z'), 'down down'],
      ['sitewatcher-old.example.com', 'old.example.com', 'maintenance', 100, 50, 'Paused', undefined, 'up'],
      ['sitewatcher-new.example.com', 'new.example.com', 'unknown', undefined, undefined, 'No recent data', undefined, ''],
    ],
  );
  assert(m.every((x) => x.group === 'SiteWatcher'));
});

test('sitewatcher: at most the last 30 checked buckets are beats', () => {
  const buckets = Array.from({ length: 120 }, (_, i) => bucket(new Date(Date.UTC(2026, 11, 6) + i * 720_000).toISOString(), 1, i === 0 ? 1 : 0));
  const [m] = fromSiteWatcher([{ domain: 'a.example.com', current_state: 'available', buckets }]);
  assert.equal(m.beats.length, 30);
  assert(m.beats.every((b) => b === 'up'));
  // The streak goes back past the 30 beats shown, to the bucket after the failure.
  assert.equal(m.since, Date.UTC(2026, 11, 6) + 720_000);
});
