import './isolate.ts';
import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, test } from 'node:test';
import type { Container } from '../../shared/types.ts';
import { config } from '../config.ts';
import { kvSet, prune, recordEvent } from '../db.ts';
import { LOOP_DETAIL } from '../transitions.ts';
import { containerHistory, uptimeDays } from '../uptime.ts';
import { BLINK_MS, noteWatched, unwatched } from '../watched.ts';

// One container's last 30 days: what is trouble, what was meant, and what
// nobody saw. Time Patchboard didn't watch is never called healthy.

const MIN = 60_000;
const H = 60 * MIN;
const D = 24 * H;
const NOW = new Date(2026, 5, 30, 15, 0).getTime();
const at = (daysAgo: number, hour: number) => new Date(2026, 5, 30 - daysAgo, hour).getTime();
const raw = new DatabaseSync(join(config.dataDir, 'patchboard.db'));
const box = (state = 'running', more: Partial<Container> = {}): Container => ({ id: 'a', name: 'photos', image: 'example/photos', state, status: '', health: null, created: 0, ...more }) as Container;

beforeEach(() => {
  raw.exec('delete from events');
  kvSet('tracking-since', NOW - 60 * D);
  kvSet('container-track', null);
  kvSet('watched', {});
});

test('a day Patchboard was off is not a healthy day, and no hour of it is either', () => {
  const gaps: [number, number][] = [[at(5, 20), at(3, 6)], [at(2, 9), at(2, 9) + 4 * MIN]];
  const h = containerHistory(box(), false, NOW, [], gaps);
  assert.deepEqual(h.states.slice(-7), ['up', 'part', 'none', 'part', 'up', 'up', 'up'], 'four minutes away marks nothing');
  assert.deepEqual(h.entries.map((e) => [e.what, e.at, e.to]), [['unwatched', gaps[1][0], gaps[1][1]], ['unwatched', gaps[0][0], gaps[0][1]]]);
  const strip = uptimeDays([box()], 14, new Set(), NOW, {}, () => gaps).containers.photos;
  assert.deepEqual(strip, h.states.slice(-14), 'the grids elsewhere say the same');
  assert.deepEqual(uptimeDays([box()], 14, new Set(['photos']), NOW, {}, () => gaps).containers.photos.slice(-6, -3), ['part', 'none', 'part'], 'nor for a scheduled job');
});

test('trouble on a day partly watched is still trouble, and a stop on the far side of a gap is not called new', () => {
  recordEvent('container.stopped', 'photos', 'Exited (1) 2 seconds ago', at(3, 1));
  recordEvent('container.started', 'photos', 'Up', at(1, 12));
  const h = containerHistory(box(), false, NOW, [], [[at(3, 5), at(2, 5)]]);
  assert.deepEqual(h.states.slice(-4), ['down', 'down', 'down', 'up']);
  assert.deepEqual(h.entries.map((e) => [e.what, e.at, !!e.already, e.detail]), [
    ['down', at(2, 5), true, 'Exited (1) 2 seconds ago'],
    ['unwatched', at(3, 5), false, undefined],
    ['down', at(3, 1), false, 'Exited (1) 2 seconds ago'],
  ]);
});

test('a crash loop, a health check, a stop that was meant and an update each say what they were', () => {
  recordEvent('container.stopped', 'photos', LOOP_DETAIL, at(9, 10));
  recordEvent('container.started', 'photos', 'Up', at(9, 11));
  recordEvent('container.unhealthy', 'photos', 'Up (unhealthy)', at(8, 10));
  recordEvent('container.recovered', 'photos', undefined, at(8, 12));
  recordEvent('container.action', 'photos', 'stop', at(6, 23) - 1000);
  recordEvent('container.stopped', 'photos', 'Exited (0)', at(6, 23));
  recordEvent('container.action', 'photos', 'start', at(4, 1) - 1000);
  recordEvent('container.started', 'photos', 'Up', at(4, 1));
  recordEvent('container.restarted', 'photos', 'updated', at(2, 3));
  recordEvent('container.action', 'photos', 'restart', at(1, 3));
  // The note that it was meant comes a moment after the stop is seen.
  const h = containerHistory(box(), false, NOW, [[at(6, 23) + 40, at(4, 1) + 20]]);
  assert.deepEqual(h.states.slice(-10), ['down', 'warn', 'up', 'up', 'off', 'up', 'up', 'up', 'up', 'up']);
  assert.deepEqual(h.entries.map(({ what, to, detail, byHand, endedByHand }) => [what, to, detail, !!byHand, !!endedByHand]), [
    ['asked', undefined, 'restart', false, false],
    ['restarted', undefined, 'updated', false, false],
    ['meant', at(4, 1), 'Exited (0)', true, true],
    ['sick', at(8, 12), 'Up (unhealthy)', false, false],
    ['looping', at(9, 11), LOOP_DETAIL, false, false],
  ]);
});

test('what is still going on has no end, and what began before the first day says so', () => {
  recordEvent('container.stopped', 'photos', 'Exited (137)', NOW - 31 * D);
  const h = containerHistory(box('exited'), false, NOW);
  assert.ok(h.states.every((s) => s === 'down'));
  assert.deepEqual(h.entries, [{ at: h.days[0], what: 'down', detail: 'Exited (137)', already: true }]);
  assert.deepEqual(containerHistory(box('exited'), true, NOW).entries, [], 'a scheduled job rests, and that is no news');
});

test('a new install claims nothing about the days before it', () => {
  kvSet('tracking-since', at(2, 12));
  const h = containerHistory(box(), false, NOW);
  assert.deepEqual([h.states.slice(-4), h.entries], [['none', 'up', 'up', 'up'], []]);
});

test('the first of the 30 days, and what came just before it, outlast pruning', () => {
  const day = 86_400_000;
  recordEvent('container.unhealthy', 'photos', undefined, Date.now() - 31 * day);
  prune(32 * day);
  assert.equal(containerHistory(box(), false).states[0], 'warn');
  prune(30 * day);
  assert.equal(containerHistory(box(), false).states[0], 'up', 'as it was: the change that says otherwise is gone');
});

test("one container's history is read through its index", () => {
  const plan = raw.prepare('explain query plan select at, kind, subject, detail from events where subject = ? and at >= ? order by at, id').all('photos', 0).map((r) => String(r.detail)).join('; ');
  assert.match(plan, /USING INDEX events_subject/);
  assert.doesNotMatch(plan, /B-TREE/);
});

test('watching: a restart is no gap, an evening off is one, and each Docker host has its own', () => {
  const pi = (ok: boolean) => ({ hosts: [{ name: 'pi', ok }] }) as never;
  noteWatched(pi(true), NOW);
  assert.deepEqual(unwatched('', NOW + MIN), []);
  noteWatched(pi(false), NOW + BLINK_MS - 1);
  noteWatched(pi(false), NOW + BLINK_MS + MIN);
  assert.deepEqual(unwatched('', NOW + BLINK_MS + MIN), []);
  assert.deepEqual(unwatched('pi', NOW + BLINK_MS + MIN), [[NOW, NOW + BLINK_MS + MIN]], 'still going on');
  noteWatched(pi(true), NOW + 5 * H);
  assert.deepEqual(unwatched('pi', NOW + 5 * H), [[NOW, NOW + 5 * H]]);
  assert.deepEqual(unwatched('', NOW + 5 * H), [[NOW + BLINK_MS + MIN, NOW + 5 * H]]);
  // A clock set back starts over from there, and makes no gap out of nothing.
  noteWatched({}, NOW);
  noteWatched({}, NOW + 2 * MIN);
  assert.equal(unwatched('', NOW + 2 * MIN).length, 1);
  noteWatched({}, NOW + 60 * D);
  noteWatched({}, NOW + 120 * D);
  assert.equal(unwatched('', NOW + 120 * D).length, 1, 'old ones go');
});
