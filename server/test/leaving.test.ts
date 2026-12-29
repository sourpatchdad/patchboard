import './isolate.ts';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { leavingSoon } from '../../shared/leaving.ts';
import type { MaintainerrData } from '../../shared/types.ts';
import { type MtCollection, type MtMedia, type MtPage, toMaintainerr } from '../adapters/maintainerr.ts';

const fixture = <T>(name: string) => JSON.parse(readFileSync(new URL(`./fixtures/maintainerr/${name}`, import.meta.url), 'utf8')) as T;
/** Noon local time on a day, so day counts don't hang on the hour the test runs. */
const noon = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime();

const data: MaintainerrData = {
  webUrl: 'http://mt:6246',
  collections: [
    { id: 4, title: 'Films', items: 6, days: [{ on: '2026-12-20', n: 1 }, { on: '2026-12-25', n: 5 }], next: [] },
    { id: 7, title: 'Seasons', items: 2, days: [{ on: '2026-12-17', n: 1 }, { on: '2026-12-19', n: 1 }], next: [] },
  ],
  leaving: [
    { title: 'Late Film', collection: 'Films', on: '2026-12-25', year: 2001 },
    { title: 'A Show S2', collection: 'Seasons', on: '2026-12-19' },
    { title: 'Next Film', collection: 'Films', on: '2026-12-20', year: 2015 },
    { title: 'A Show S1', collection: 'Seasons', on: '2026-12-17' },
  ],
};

test('Leaving soon: soonest first, each linked to its collection, a past day as today', () => {
  const { rows, more } = leavingSoon(data, 5, noon(2026, 12, 18));
  assert.deepEqual(rows.map((r) => [r.title, r.days, r.href]), [
    ['A Show S1', 0, 'http://mt:6246/collections/7'],
    ['A Show S2', 1, 'http://mt:6246/collections/7'],
    ['Next Film', 2, 'http://mt:6246/collections/4'],
    ['Late Film', 7, 'http://mt:6246/collections/4'],
  ]);
  assert.equal(rows[2].year, 2015);
  // 8 set to go across both collections, 4 of them shown.
  assert.equal(more, 4);
});

test('Leaving soon: the limit shortens the list and the rest are counted', () => {
  const { rows, more } = leavingSoon(data, 2, noon(2026, 12, 18));
  assert.deepEqual(rows.map((r) => r.title), ['A Show S1', 'A Show S2']);
  assert.equal(more, 6);
});

test('Leaving soon: nothing set to delete is an empty list', () => {
  assert.deepEqual(leavingSoon({ webUrl: 'http://mt', collections: [], leaving: [] }, 5), { rows: [], more: 0 });
});

test("Leaving soon: a paused collection's items never reach the list, and a film keeps its year", () => {
  const collections = fixture<MtCollection[]>('collections.json');
  const paused = collections.find((c) => !c.isActive)!;
  const page = fixture<MtPage>('content-1.json');
  // The paused collection holds the same titles; Maintainerr won't delete them, so neither list shows them.
  const d = toMaintainerr(
    'http://mt:6246',
    collections,
    new Map([[1, fixture<MtMedia[]>('media-1.json')], [paused.id, fixture<MtMedia[]>('media-1.json')]]),
    new Map([[1, page], [paused.id, page]]),
  );
  const { rows } = leavingSoon(d, 5, noon(2026, 12, 18));
  assert.ok(rows.length > 0);
  assert.ok(rows.every((r) => r.collection !== paused.title));
  assert.deepEqual(rows.map((r) => [r.title, r.year]), [['The Lighthouse Ledger', 2015], ['Salt and Static', 2017]]);
});
