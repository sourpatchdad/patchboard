import './isolate.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Catalog, Container, Snapshot } from '../../shared/types.ts';
import { purposes, standing, tally } from '../../shared/stopped.ts';
import { computeAlerts } from '../alerts.ts';
import * as api from '../api.ts';
import { kvGet, kvSet, recordEvent } from '../db.ts';
import { ignoredNow, meantSpans, noteMeant } from '../meant.ts';
import { uptimeDays } from '../uptime.ts';
import { appStat } from '../../web/lib/appstat.ts';
import { ctrState, fleetText, jackState, setMeant, statusLine } from '../../web/lib/services.ts';

const box = (name: string, state = 'exited', extra: Partial<Container> = {}) =>
  ({ id: name, name, image: `x/${name}`, state, status: state === 'running' ? 'Up 1 minute' : 'Exited (0) 3 days ago', health: null, ...extra }) as Container;
const catalog = (expectStopped = false) => ({ groups: [{ name: 'A', services: [{ name: 'Photos', container: 'photos', ...(expectStopped ? { expectStopped } : {}) }] }], dock: [] }) as unknown as Catalog;
const monitor = (name: string) => ({ link: '', monitors: [{ id: 7, name, group: '', status: 'down', beats: [], msg: 'timeout' }] });
const sources = (containers: Container[], watched?: string, source = 'uptimekuma') =>
  ({ docker: { id: 'docker', label: 'Docker', ok: true, updatedAt: Date.now(), data: { containers } }, ...(watched ? { [source]: { id: source, label: source, ok: true, updatedAt: Date.now(), data: monitor(watched) } } : {}) }) as unknown as Snapshot['sources'];
const clean = () => ['ignored', 'ignored-always', 'parked', 'meant-spans', 'container-track'].forEach((k) => kvSet(k, null));

test('every page, the alerts and the API give one answer about a stopped container', () => {
  for (const [label, ignored, parked, job, word] of [
    ['plain stop', [], [], false, null],
    ['stopped from Patchboard', [], ['photos'], false, 'Stopped by you'],
    ['ignored', ['photos'], [], false, 'Ignored'],
    ['stopped from Patchboard, then ignored', ['photos'], ['photos'], false, 'Ignored'],
    ['a scheduled job', [], [], true, 'Finished'],
  ] as [string, string[], string[], boolean, string | null][]) {
    kvSet('ignored', ignored);
    kvSet('parked', parked);
    const c = box('photos');
    const cat = catalog(job);
    const snap = { sources: sources([c]), alerts: computeAlerts(sources([c]), cat), updates: {}, catalog: cat, ignored, parked, generatedAt: Date.now() } as unknown as Snapshot;
    setMeant(snap);
    const s = cat.groups[0].services[0];
    const map = new Map([['photos', c]]);
    const off = word !== null;
    assert.equal(snap.alerts.some((a) => a.level !== 'info'), !off, `${label}: alerts`);
    assert.equal(jackState(s, map), off ? 'idle' : 'down', `${label}: Home light`);
    assert.equal(ctrState(c), off ? 'idle' : 'down', `${label}: Stacks, Logs and Server`);
    assert.equal(appStat(s, snap, map).tone, off ? 'idle' : 'crit', `${label}: Apps`);
    if (word) assert.equal(statusLine(c), word, label);
    assert.equal(api.status(snap).containers.meant, off ? 1 : 0, `${label}: the API`);
    assert.equal(fleetText([c, box('plex', 'running')]), off ? '1 running, 1 stopped on purpose' : '1 of 2 running', label);
  }
  clean();
});

test('the default is down, and only an ignore covers one that keeps restarting', () => {
  const p = purposes(catalog(), ['a'], ['b']);
  const say = (name: string, state: string) => standing({ name, state } as Container, p);
  assert.deepEqual([say('a', 'restarting'), say('b', 'restarting'), say('b', 'exited'), say('c', 'exited'), say('c', 'dead'), say('a', 'running'), say('a', 'created')], ['ignored', 'down', 'parked', 'down', 'down', 'running', 'created']);
  assert.deepEqual(tally([box('a'), box('b'), box('c'), box('d', 'running')], p), { running: 1, of: 2, meant: 2 });
});

test('a monitor stays quiet for a container stopped on purpose, and speaks for any other', () => {
  const ids = (containers: Container[], watched: string, cat = catalog(), source?: string) => computeAlerts(sources(containers, watched, source), cat).filter((a) => a.level !== 'info').map((a) => a.id);
  try {
    assert.deepEqual(ids([box('photos')], 'photos'), ['ctr-down-photos'], 'a plain stop is one alert');
    kvSet('ignored', ['photos']);
    assert.deepEqual(ids([box('photos')], 'photos'), []);
    assert.deepEqual(ids([box('photos')], 'Photos'), [], "by the app's name too");
    assert.deepEqual(ids([box('photos')], 'router'), ['kuma-7']);
    kvSet('ignored', ['photos']);
    assert.deepEqual(ids([box('photos', 'running')], 'photos'), ['kuma-7'], 'running, yet it does not answer');
    kvSet('ignored', null);
    assert.deepEqual(ids([box('photos')], 'photos', catalog(true)), ['kuma-7'], "a scheduled job's monitor says the job didn't run");
  } finally {
    clean();
  }
});

test('Ignore ends when the container runs again, and Always does not', () => {
  const stopped = () => computeAlerts(sources([box('photos')]), catalog()).map((a) => a.id);
  try {
    for (const [key, after] of [['ignored', ['ctr-down-photos']], ['ignored-always', []]] as const) {
      kvSet(key, ['photos']);
      assert.deepEqual(stopped(), []);
      computeAlerts(sources([box('photos', 'running')]), catalog());
      assert.deepEqual(stopped(), after, key);
      clean();
    }
    kvSet('ignored-always', ['photos']);
    assert.deepEqual(ignoredNow(), ['photos']);
    assert.deepEqual(computeAlerts(sources([box('photos', 'running', { health: 'unhealthy' })]), catalog()).map((a) => a.id), ['ctr-unhealthy-photos'], 'running and unhealthy still shows');
  } finally {
    clean();
  }
});

test('a container stopped here and started elsewhere is down the next time it stops', () => {
  try {
    const now = Date.now();
    kvSet('parked', ['photos']);
    recordEvent('container.action', 'photos', 'stop', now - 60_000);
    computeAlerts(sources([box('photos', 'running')]), catalog(), {}, now);
    assert.deepEqual(kvGet('parked'), ['photos'], 'still stopping, a minute after the press');
    computeAlerts(sources([box('photos', 'running')]), catalog(), {}, now + 6 * 60_000);
    assert.deepEqual(kvGet('parked'), []);
    assert.deepEqual(computeAlerts(sources([box('photos')]), catalog(), {}, now + 7 * 60_000).map((a) => a.id), ['ctr-down-photos']);
  } finally {
    clean();
  }
});

test('a day spent stopped on purpose is not a day down', () => {
  const H = 60 * 60_000;
  const now = new Date(2026, 5, 20, 20).getTime();
  const c = [box('quiet'), box('crashed')];
  kvSet('tracking-since', now - 5 * 24 * H);
  for (const { name } of c) recordEvent('container.stopped', name, undefined, now - 10 * H);
  try {
    const p = purposes(undefined, ['quiet']);
    noteMeant(c, p, now - 10 * H);
    noteMeant(c, p, now - 5 * H);
    assert.deepEqual(meantSpans(), { quiet: [[now - 10 * H]] }, 'one note, and none for the crash');
    const day = (at = now) => Object.fromEntries(Object.entries(uptimeDays(c, 1, new Set(), at, meantSpans()).containers).map(([k, v]) => [k, v[0]]));
    assert.deepEqual(day(), { quiet: 'up', crashed: 'down' });
    // No longer ignored, and still stopped: from here on it is down.
    noteMeant(c, purposes(undefined), now);
    assert.deepEqual(meantSpans(), { quiet: [[now - 10 * H, now]] });
    assert.equal(day(now + H).quiet, 'down');
  } finally {
    clean();
    kvSet('tracking-since', null);
  }
});
