import './isolate.ts';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { Container, Snapshot } from '../../shared/types.ts';
import { fakeDocker } from '../../scripts/fake-docker.ts';
import { cleanVars, startServer } from '../../scripts/start-server.ts';
import { HOLD_MS } from '../../shared/stopped.ts';
import { begin, cameTo, look, type Try } from '../../web/lib/started.ts';

// A press of Start ends in one of two answers, and neither is given early:
// running once it has lasted a moment, stopped again as soon as it has.

const T = 1_800_000_000_000;
const is = (state: string, status: string) => ({ state, status }) as Container;
/** What one press has come to, once Docker has said this, by the seconds since. */
function press(before: Container, ...news: [number, Container | undefined][]): string {
  let t: Try = begin(before, T - 4000);
  for (const [s, c] of news) t = look(t, c, T + s * 1000);
  return cameTo(t);
}
const DOWN = is('exited', 'Exited (2) 5 minutes ago');
const FRESH = is('running', 'Up Less than a second');

test('taken by Docker is not running yet, and running for a moment is not enough', () => {
  assert.equal(press(DOWN), 'starting');
  assert.equal(press(DOWN, [1, is('created', 'Created')]), 'starting');
  assert.equal(press(DOWN, [3, undefined]), 'starting');
  assert.equal(press(DOWN, [1, FRESH]), 'starting');
  assert.equal(press(DOWN, [1, FRESH], [4, is('running', 'Up 3 seconds')]), 'starting');
  assert.equal(press(DOWN, [1, FRESH], [1 + HOLD_MS / 1000, is('running', 'Up 5 seconds (healthy)')]), 'running');
  // Seen late, going by how long Docker says it has been up.
  assert.equal(press(DOWN, [9, is('running', 'Up 8 seconds')]), 'running');
  assert.equal(press(DOWN, [70, is('running', 'Up About a minute')]), 'running');
});

test('hearing nothing more is not the same as running', () => {
  // The last look was at one second. Without another there is no answer, however long it takes.
  let t = look(begin(DOWN, T), FRESH, T + 1000);
  assert.equal(cameTo(t), 'starting');
  t = look(t, is('exited', 'Exited (2) 7 seconds ago'), T + 10_000);
  assert.equal(cameTo(t), 'stopped');
});

test('one that exits seconds later never counts as running', () => {
  assert.equal(press(DOWN, [1, FRESH], [4, is('exited', 'Exited (2) Less than a second ago')]), 'stopped');
  assert.equal(press(DOWN, [1, FRESH], [4, is('exited', 'Exited (2) Less than a second ago')], [60, is('exited', 'Exited (2) 56 seconds ago')]), 'stopped');
});

test('one that exits before anybody looked is told from the stop before the press', () => {
  assert.equal(press(DOWN, [1, is('exited', 'Exited (127) Less than a second ago')]), 'stopped');
  assert.equal(press(is('exited', 'Exited (2) 3 seconds ago'), [1, is('exited', 'Exited (2) Less than a second ago')]), 'stopped');
  // Only the clock moved: the same stop, a poll later.
  assert.equal(press(DOWN, [8, is('exited', 'Exited (2) 6 minutes ago')]), 'starting');
  assert.equal(press(is('exited', 'Exited (2) 3 seconds ago'), [6, is('exited', 'Exited (2) 13 seconds ago')]), 'starting');
  assert.equal(press(is('exited', 'Exited (2) 55 seconds ago'), [6, is('exited', 'Exited (2) About a minute ago')]), 'starting');
});

test('Docker starting it over and over is not running', () => {
  assert.equal(press(DOWN, [1, FRESH], [5, FRESH], [9, is('running', 'Up 1 second')]), 'starting');
  assert.equal(press(DOWN, [1, FRESH], [5, is('restarting', 'Restarting (1) 2 seconds ago')]), 'stopped');
  // It holds in the end.
  assert.equal(press(DOWN, [1, FRESH], [5, FRESH], [9, is('running', 'Up 1 second')], [14, is('running', 'Up 6 seconds')]), 'running');
});

/** A server on a made-up Docker, and a way to wait for its snapshot to say something. */
async function board(job: number, events: boolean, run: (b: { start: () => Promise<void>; until: (what: string, ok: (x: Snapshot) => boolean, ms: number) => Promise<number> }) => Promise<void>) {
  const d = await fakeDocker({ job }, { events });
  const s = await startServer({ only: cleanVars(), vars: { DOCKER_HOST: `tcp://127.0.0.1:${d.port}` } });
  try {
    await run({
      async until(what, ok, ms) {
        const from = Date.now();
        for (;;) {
          if (ok((await (await fetch(`${s.base}/api/snapshot`)).json()) as Snapshot)) return Date.now() - from;
          assert.ok(Date.now() - from < ms, `not within ${ms / 1000} s: ${what}`);
          await new Promise((r) => setTimeout(r, 100));
        }
      },
      async start() {
        const r = await fetch(`${s.base}/api/containers/job/action`, { method: 'POST', headers: { 'x-patchboard': 'action', 'content-type': 'application/json' }, body: '{"action":"start"}' });
        assert.equal(r.status, 200);
      },
    });
  } finally {
    await s.stop();
    d.close();
  }
}
const state = (x: Snapshot) => (x.sources.docker?.data as { containers: Container[] } | null)?.containers[0]?.state;
const listed = (x: Snapshot) => x.alerts.some((a) => a.id === 'ctr-down-job');

test('started from Patchboard and stopped again: the alert is back within seconds, not after the wait for an update', () =>
  board(2500, true, async ({ start, until }) => {
    await until('the stopped container is listed', listed, 15_000);
    await start();
    await until('it runs, and is off the list', (x) => state(x) === 'running' && !listed(x), 5000);
    await until('it stopped again', (x) => state(x) === 'exited', 15_000);
    await until('and is listed again', listed, 3000);
    // Again, while the wait after that stop still runs.
    await start();
    await until('it runs once more', (x) => state(x) === 'running', 5000);
    await until('and is listed once more', (x) => state(x) === 'exited' && listed(x), 6000);
  }));

test('where Docker tells nothing by itself, it is looked at again after a start', () =>
  board(1500, false, async ({ start, until }) => {
    await until('the stopped container is listed', listed, 15_000);
    // Right after a poll, so the next one on the clock is ten seconds away.
    const at = (x: Snapshot) => x.sources.docker?.updatedAt ?? 0;
    let was = 0;
    await until('a first look', (x) => (was = at(x)) > 0, 5000);
    await until('a poll', (x) => at(x) > was, 12_000);
    await start();
    await until('it runs', (x) => state(x) === 'running', 3000);
    await until('it stopped again, and is listed', (x) => state(x) === 'exited' && listed(x), 7500);
  }));
