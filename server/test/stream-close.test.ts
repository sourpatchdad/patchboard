import './isolate.ts';
import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Hono } from 'hono';

// Under npm test, inside its data folder, which the next run clears: the
// database stays open until the process ends, so it cannot go sooner.
function testRoot(): string {
  const root = process.env.DATA_DIR ?? tmpdir();
  mkdirSync(root, { recursive: true });
  return root;
}

const dir = mkdtempSync(join(testRoot(), 'pb-streams-'));
process.env.DATA_DIR = dir;
const { untilClosed } = await import('../routes/util.ts');
const { ProblemFeed } = await import('../problems.ts');
const { registerContainers } = await import('../routes/containers.ts');
const { registerLive } = await import('../routes/live.ts');

// A streamed answer whose client leaves while it is still sending the
// backlog: the subscription must still be let go. A stream announces its end
// once, to whoever listens then, so listening after an await missed it.

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('untilClosed settles for a client already gone, and for one that goes later', async () => {
  let fire: (() => void) | undefined;
  await untilClosed({ aborted: true, onAbort: () => assert.fail('no listener needed') });
  let settled = false;
  const p = untilClosed({ aborted: false, onAbort: (fn) => (fire = fn) }).then(() => (settled = true));
  await tick(5);
  assert.equal(settled, false);
  fire!();
  await p;
  assert.equal(settled, true);
});

// The real routes, with a stand-in hub: a client that reads one line of
// the backlog and leaves must not keep its subscription.

/** Subscriptions still held, across every ProblemFeed, with a long backlog for each. */
let held = 0;
const subscribe = ProblemFeed.prototype.subscribe;
ProblemFeed.prototype.subscribe = function (this: InstanceType<typeof ProblemFeed>, onLine) {
  const r = subscribe.call(this, onLine);
  held++;
  let gone = false;
  const backlog = Array.from({ length: 200 }, (_, i) => ({ at: Date.now(), container: 'synthetic', level: 'error', text: `line ${i}` })) as typeof r.backlog;
  return {
    backlog,
    unsubscribe: () => {
      if (!gone) held--;
      gone = true;
      r.unsubscribe();
    },
  };
};

let live = 0;
const hub = {
  containers: () => [],
  snapshot: () => ({}),
  subscribe: () => {
    live++;
    return () => live--;
  },
};

async function leaveEarly(app: Hono, path: string) {
  const res = await app.request(path);
  const reader = res.body!.getReader();
  await reader.read();
  await reader.cancel();
}

test('the Monitor feed lets its subscription go when a client leaves during the backlog', async () => {
  const app = new Hono();
  registerContainers(app, { hub } as never);
  await leaveEarly(app, '/api/monitor/feed');
  await tick(200);
  assert.equal(held, 0);
});

test('the live view lets its subscription go when a client leaves', async () => {
  const app = new Hono();
  registerLive(app, { hub } as never);
  // The server listens for itself too, once, for as long as it runs.
  const before = live;
  await leaveEarly(app, '/api/events');
  await tick(200);
  assert.equal(live, before);
});
