import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { untilClosed } from '../routes/util.ts';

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

function feed(listen: 'late' | 'first') {
  let listeners = 0;
  let ended = false;
  const app = new Hono();
  app.get('/feed', (c) =>
    streamSSE(c, async (stream) => {
      const closed = listen === 'first' ? untilClosed(stream) : null;
      listeners++;
      try {
        // A backlog that takes a while to send.
        for (let i = 0; i < 20; i++) {
          if (stream.aborted) break;
          await stream.writeSSE({ data: String(i) });
          await tick(10);
        }
        await (closed ?? new Promise<void>((resolve) => stream.onAbort(resolve)));
      } finally {
        listeners--;
        ended = true;
      }
    }),
  );
  return { app, count: () => listeners, ended: () => ended };
}

async function leaveEarly(app: Hono) {
  const res = await app.request('/feed');
  const reader = res.body!.getReader();
  await reader.read();
  await reader.cancel();
}

test('a client that leaves during the backlog lets its subscription go', async () => {
  const f = feed('first');
  await leaveEarly(f.app);
  await tick(400);
  assert.equal(f.ended(), true);
  assert.equal(f.count(), 0);
});

test('listening after the backlog, as before, never lets go: the bug this guards', async () => {
  const f = feed('late');
  await leaveEarly(f.app);
  await tick(400);
  assert.equal(f.ended(), false, 'still waiting for an end it already missed');
  assert.equal(f.count(), 1);
});
