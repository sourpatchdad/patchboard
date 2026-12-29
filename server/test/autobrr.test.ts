import './isolate.ts';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { AutobrrData, Catalog, SourceId, SourceState } from '../../shared/types.ts';
import { computeAlerts } from '../alerts.ts';
import { type AbFeed, type AbFilter, type AbNetwork, type AbReleases, AUTOBRR_GRACE_MS, plain, toAutobrr } from '../adapters/autobrr.ts';

const sources = (s: Partial<Record<SourceId, unknown>>): Partial<Record<SourceId, SourceState>> =>
  Object.fromEntries(Object.entries(s).map(([id, data]) => [id, { id: id as SourceId, label: id, ok: true, updatedAt: Date.now(), data }]));
const catalog: Catalog = { groups: [], dock: [] };
const MIN = 60_000;
const fixture = <T>(name: string) => JSON.parse(readFileSync(new URL(`./fixtures/autobrr/${name}.json`, import.meta.url), 'utf8')) as T;
// Captured from a throwaway Autobrr 1.93.0 with a read-only key: one network
// that can't connect and one switched off, a feed that reads and one that can't,
// two filters on and one off, and three releases sent.
const live = { networks: fixture<AbNetwork[]>('irc'), filters: fixture<AbFilter[]>('filters'), feeds: fixture<AbFeed[]>('feeds'), releases: fixture<AbReleases>('releases') };
const NOW = Date.parse('2026-12-18T17:30:00Z');

test('Autobrr: its own answers in Patchboard words, a network down only once it stays down', () => {
  const seen = new Map<number, number>();
  const first = toAutobrr('http://autobrr:7474', live, NOW, seen);
  assert.equal(first.networks.length, 1, 'the network switched off is left out');
  const n = first.networks[0];
  assert.deepEqual([n.name, n.connected, n.healthy, n.down], ['ExampleNet', false, false, false]);
  assert.deepEqual(n.channels, [{ name: '#announce', state: 'Idle', monitoring: false }]);
  assert.equal(n.since, NOW);
  const later = toAutobrr('http://autobrr:7474', live, NOW + AUTOBRR_GRACE_MS, seen).networks[0];
  assert.equal(later.down, true);
  assert.equal(later.since, NOW, 'dated from when it was first seen');

  assert.equal(first.filters, 2);
  assert.equal(first.feeds, 2);
  assert.equal(first.grabbedToday, 3);
  assert.equal(first.grabbedMore, undefined);
  assert.equal(first.recent.length, 3);
  assert.ok(first.recent.every((p) => p.client && p.at === Date.parse('2026-12-18T16:10:59Z')));
  assert.ok(first.recent.some((p) => p.name === 'Example.Show.S01E05.1080p.WEB.h264-GRP'));
  // A day on, nothing counts as today, but Changes still lists all three for its 48 hours.
  const dayOn = toAutobrr('http://autobrr:7474', live, NOW + 86_400_000);
  assert.deepEqual([dayOn.grabbedToday, dayOn.grabbedTwoDays], [0, 3]);
  assert.equal(toAutobrr('http://autobrr:7474', live, NOW + 2 * 86_400_000).grabbedTwoDays, 0);
});

test('Autobrr: a feed that has not read for three intervals is stale; one that reads, or is not running, is not', () => {
  const feeds = live.feeds.map((f) => (f.name === 'ExampleRSS' ? { ...f, last_run: new Date(NOW - 10 * MIN).toISOString() } : f));
  const d = toAutobrr('http://autobrr:7474', { ...live, feeds }, NOW);
  assert.deepEqual(d.staleFeeds.map((f) => [f.name, f.intervalMin, f.lastRun]), [['BrokenRSS', 15, undefined]]);
  // Its indexer switched off: Autobrr gives it no next run, and it is no feed of ours.
  const off = feeds.map((f) => ({ ...f, next_run: '0001-01-01T00:00:00Z' }));
  assert.equal(toAutobrr('http://autobrr:7474', { ...live, feeds: off }, NOW).feeds, 0);
  // Brand new: not stale for its first hour.
  assert.deepEqual(toAutobrr('http://autobrr:7474', { ...live, feeds }, Date.parse('2026-12-18T16:40:00Z')).staleFeeds, []);
});

test('Autobrr: text it passes on loses links, servers and anything like a key', () => {
  const s = plain('Could not connect to irc.tracker.example:6697 (10.0.0.4) with passkey=abc123SECRET, see https://tracker.example/rules?key=1 or magnet:?xt=urn:btih:abcdef; token 4f2a9c1e8b7d6a5f4e3d2c1b');
  assert.ok(!/tracker\.example|10\.0\.0\.4|abc123|SECRET|https?:|magnet|4f2a9c1e8b7d/.test(s), s);
  assert.ok(s.startsWith('Could not connect to a server'), s);
});

test('Autobrr alerts: a network down past its grace, channels not watched, a stale feed; nothing while it reconnects', () => {
  const net = (id: number, name: string, over: Partial<AutobrrData['networks'][number]>) => ({ id, name, connected: false, healthy: false, down: true, since: NOW - 10 * MIN, channels: [], errors: [], ...over });
  const d: AutobrrData = {
    webUrl: 'http://autobrr:7474',
    networks: [
      net(1, 'ExampleNet', { channels: [{ name: '#announce', state: 'Idle', monitoring: false }], errors: ['NickServ is not online: retrying identify'] }),
      net(2, 'OtherNet', { connected: true, channels: [{ name: '#announce', state: 'InviteFailed', monitoring: false }, { name: '#chat', state: 'Monitoring', monitoring: true }] }),
      net(3, 'BlinkNet', { down: false }),
      net(4, 'FineNet', { connected: true, healthy: true, down: false, channels: [{ name: '#announce', state: 'Monitoring', monitoring: true }] }),
    ],
    filters: 3,
    feeds: 1,
    staleFeeds: [{ id: 7, name: 'BrokenRSS', intervalMin: 15, lastRun: NOW - 3 * 60 * MIN }],
    grabbedToday: 0,
    recent: [],
  };
  const alerts = computeAlerts(sources({ autobrr: d }), catalog, {}, NOW);
  assert.deepEqual(alerts.map((a) => a.title).sort(), ["Autobrr can't read the BrokenRSS feed", "Autobrr isn't connected to ExampleNet", "Autobrr isn't watching #announce on OtherNet"]);
  const other = alerts.find((a) => a.subject === 'OtherNet')!;
  assert.ok(other.detail!.startsWith('#announce: invite failed.'), other.detail);
  const example = alerts.find((a) => a.subject === 'ExampleNet')!;
  assert.ok(example.detail!.startsWith('NickServ is not online: retrying identify.'), example.detail);
  assert.ok(alerts.every((a) => a.level === 'warn' && a.href?.startsWith('http://autobrr:7474/settings/')));
});
