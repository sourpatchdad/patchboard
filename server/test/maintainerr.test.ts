import './isolate.ts';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Catalog, MaintainerrData, SourceId, SourceState } from '../../shared/types.ts';
import { computeAlerts } from '../alerts.ts';
import { withConfig } from '../config.ts';
import { dayOf, maintainerrAdapter, type MtCollection, type MtMedia, type MtPage, titleOf, toMaintainerr } from '../adapters/maintainerr.ts';

const sources = (s: Partial<Record<SourceId, unknown>>): Partial<Record<SourceId, SourceState>> =>
  Object.fromEntries(Object.entries(s).map(([id, data]) => [id, { id: id as SourceId, label: id, ok: true, updatedAt: Date.now(), data }]));
const catalog: Catalog = { groups: [], dock: [] };
const fixture = <T>(name: string) => JSON.parse(readFileSync(new URL(`./fixtures/maintainerr/${name}`, import.meta.url), 'utf8')) as T;
const collections = fixture<MtCollection[]>('collections.json');
const media = fixture<MtMedia[]>('media-1.json');
const page = fixture<MtPage>('content-1.json');
/** Noon local time on a day, so day counts don't hang on the hour the test runs. */
const noon = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime();
const alertsAt = (data: MaintainerrData, now: number) => computeAlerts(sources({ maintainerr: data }), catalog, {}, now).filter((a) => a.source === 'maintainerr');

test('Maintainerr: the day an item joined, whatever time zone Maintainerr runs in', () => {
  assert.equal(dayOf('2026-12-18T00:00:00.000Z'), '2026-12-18');
  assert.equal(dayOf('2026-12-18T06:00:00.000Z'), '2026-12-18'); // Chicago midnight
  assert.equal(dayOf('2026-12-17T23:00:00.000Z'), '2026-12-18'); // Berlin midnight
  assert.equal(dayOf('2026-12-18 00:00:00.000'), '2026-12-18'); // as /api/collections writes it
  assert.equal(dayOf('not a date'), undefined);
});

test('Maintainerr: titles as people say them', () => {
  assert.equal(titleOf({ title: 'A Film', type: 'movie' }), 'A Film');
  assert.equal(titleOf({ title: 'Season 2', type: 'season', parentTitle: 'A Show', index: 2 }), 'A Show S2');
  assert.equal(titleOf({ title: 'Pilot', type: 'episode', grandparentTitle: 'A Show', parentIndex: 1, index: 3 }), 'A Show S1E3');
  assert.equal(titleOf({}), 'An item');
});

test('Maintainerr: active collections that delete, with their days and first titles', () => {
  const d = toMaintainerr('http://mt:6246', collections, new Map([[1, media], [2, []]]), new Map([[1, page], [2, null]]));
  // The paused collection and the one that only lists are left out.
  assert.deepEqual(d.collections.map((c) => c.title), ['Watched films, 30 days', 'Old shows']);
  const films = d.collections[0];
  assert.equal(films.items, 2);
  // Added 2026-12-18, deleted 2 days later; the member whose rules failed to check waits.
  assert.deepEqual(films.days, [{ on: '2026-12-20', n: 2 }]);
  assert.deepEqual(films.next.map((x) => x.title), ['The Lighthouse Ledger', 'Salt and Static']);
  assert.deepEqual(d.leaving.map((x) => [x.title, x.on]), [['The Lighthouse Ledger', '2026-12-20'], ['Salt and Static', '2026-12-20']]);
});

test('Maintainerr alerts: one per collection deleting in the next 3 days, linked to it', () => {
  const d = toMaintainerr('http://mt:6246', collections, new Map([[1, media]]), new Map([[1, page]]));
  const a = alertsAt(d, noon(2026, 12, 19));
  assert.equal(a.length, 1);
  assert.equal(a[0].title, 'Watched films, 30 days deletes 2 items tomorrow');
  assert.equal(a[0].level, 'info');
  assert.equal(a[0].detail, 'The Lighthouse Ledger, Salt and Static. Seen by Maintainerr.');
  assert.equal(a[0].href, 'http://mt:6246/collections/1');
  assert.equal(alertsAt(d, noon(2026, 12, 18))[0].title, 'Watched films, 30 days deletes 2 items in 2 days');
  // Three days out is not yet; a day already past still counts, as today.
  assert.equal(alertsAt(d, noon(2026, 12, 17)).length, 0);
  assert.equal(alertsAt(d, noon(2026, 12, 22))[0].title, 'Watched films, 30 days deletes 2 items today');
});

test('Maintainerr alerts: one item by name, and items spread over days', () => {
  const at = noon(2026, 12, 19);
  const c = (days: { on: string; n: number }[], next: { title: string; on: string }[]) => ({
    webUrl: 'http://mt:6246',
    collections: [{ id: 7, title: 'Old shows', items: 9, days, next: next.map((x) => ({ ...x, collection: 'Old shows' })) }],
    leaving: [],
  });
  assert.equal(alertsAt(c([{ on: '2026-12-19', n: 1 }], [{ title: 'A Show S2', on: '2026-12-19' }]), at)[0].title, 'Old shows deletes A Show S2 today');
  assert.equal(alertsAt(c([{ on: '2026-12-21', n: 1 }], [{ title: 'A Show S2', on: '2026-12-21' }]), at)[0].title, 'Old shows deletes A Show S2 in 2 days');
  const spread = alertsAt(c([{ on: '2026-12-19', n: 1 }, { on: '2026-12-20', n: 3 }, { on: '2026-12-30', n: 5 }], [{ title: 'A Show S1', on: '2026-12-19' }, { title: 'A Show S2', on: '2026-12-20' }]), at);
  assert.equal(spread[0].title, 'Old shows deletes 4 items in the next 2 days');
  assert.equal(spread[0].detail, 'A Show S1, A Show S2, and 2 more. Seen by Maintainerr.');
});

test('Maintainerr adapter: GET only, and never the GETs that change a collection', async () => {
  const real = globalThis.fetch;
  const seen: { url: string; method: string; key: string | null }[] = [];
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    seen.push({ url: u, method: init?.method ?? 'GET', key: new Headers(init?.headers).get('x-api-key') });
    if (u.endsWith('/api/collections')) return Response.json(collections);
    if (u.includes('/api/collections/media?collectionId=')) return Response.json(u.endsWith('=1') ? media : []);
    if (u.includes('/api/collections/media/1/content/1')) return Response.json(page);
    return new Response('', { status: 404 });
  }) as typeof fetch;
  try {
    const d = await withConfig({ MAINTAINERR_URL: 'http://mt:6246/', MAINTAINERR_KEY: 'k' }, () => maintainerrAdapter().fetch());
    assert.equal(d.webUrl, 'http://mt:6246');
    assert.equal(d.leaving.length, 2);
    assert.ok(seen.length >= 3);
    assert.ok(seen.every((r) => r.method === 'GET' && !/activate|handle|remove|add/.test(r.url)), JSON.stringify(seen));
    assert.ok(seen.every((r) => r.key === 'k'));
  } finally {
    globalThis.fetch = real;
  }
});

test('Maintainerr adapter: titles that fail to load leave the counts, and an unreadable list is an error without the address', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL) => {
    const u = String(url);
    if (u.endsWith('/api/collections')) return Response.json(collections);
    if (u.includes('/api/collections/media?collectionId=')) return Response.json(u.endsWith('=1') ? media : []);
    return new Response('{"message":"Plex is down"}', { status: 500, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  try {
    const d = await withConfig({ MAINTAINERR_URL: 'http://mt:6246' }, () => maintainerrAdapter().fetch());
    assert.deepEqual(d.collections[0].days, [{ on: '2026-12-20', n: 2 }]);
    assert.equal(d.collections[0].next.length, 0);
    globalThis.fetch = (async () => new Response('')) as typeof fetch;
    await assert.rejects(
      withConfig({ MAINTAINERR_URL: 'http://mt:6246' }, () => maintainerrAdapter().fetch()),
      (err: Error) => !err.message.includes('http') && /didn't list/.test(err.message),
    );
  } finally {
    globalThis.fetch = real;
  }
});
