import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { FIRST_WAIT, LONGEST_WAIT, readSession, SILENT_FOR, startLive, type LineLike, type LiveDeps } from '../../web/lib/live.ts';

// The page's live line (web/lib/live.ts) on a pretend clock: what it does
// when the network drops, the server restarts, a proxy answers with an
// error page, a tablet sleeps, or sign-in changes underneath it.

class FakeLine implements LineLike {
  readyState = 0;
  onopen: LineLike['onopen'] = null;
  onerror: LineLike['onerror'] = null;
  onmessage: LineLike['onmessage'] = null;
  closed = false;
  named: Record<string, (() => void)[]> = {};
  addEventListener(type: string, fn: () => void) {
    (this.named[type] ??= []).push(fn);
  }
  close() {
    this.closed = true;
    this.readyState = 2;
  }
  up() {
    this.readyState = 1;
    this.onopen?.({} as Event);
  }
  fail() {
    this.onerror?.({} as Event);
  }
  say(data: string) {
    this.onmessage?.({ data } as MessageEvent);
  }
  ping() {
    for (const f of this.named.ping ?? []) f();
  }
  renew() {
    for (const f of this.named.renew ?? []) f();
  }
}

function harness(server: { answer: 'ok' | 'auth' | 'proxy' | 'down' | 'hang' } = { answer: 'ok' }) {
  let now = 0;
  let seq = 0;
  const timers = new Map<number, { at: number; fn: () => void; every?: number }>();
  const lines: FakeLine[] = [];
  const log: string[] = [];
  let checks = 0;
  const d: LiveDeps = {
    open: () => {
      const l = new FakeLine();
      lines.push(l);
      return l;
    },
    check: () => {
      checks++;
      return server.answer === 'hang' ? new Promise<never>(() => {}) : Promise.resolve(server.answer);
    },
    onOpen: () => log.push('open'),
    onDown: () => log.push('down'),
    onAuth: () => log.push('auth'),
    onProxy: () => log.push('proxy'),
    onMessage: (m) => log.push(`msg:${m}`),
    now: () => now,
    setTimeout: (fn, ms) => (timers.set(++seq, { at: now + ms, fn }), seq),
    clearTimeout: (t) => void timers.delete(t as number),
    setInterval: (fn, ms) => (timers.set(++seq, { at: now + ms, fn, every: ms }), seq),
    clearInterval: (t) => void timers.delete(t as number),
    random: () => 1,
  };
  /** Move the clock on, running what falls due, and let checks settle. */
  async function pass(ms: number) {
    const end = now + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      const [id, t] = due;
      now = t.at;
      if (t.every) t.at += t.every;
      else timers.delete(id);
      t.fn();
      for (let i = 0; i < 5; i++) await Promise.resolve();
    }
    now = end;
    for (let i = 0; i < 5; i++) await Promise.resolve();
  }
  const open = () => lines.filter((l) => !l.closed);
  return { d, lines, open, log, pass, timers, checks: () => checks, server };
}

test('one line at a time: a failure closes it and the next opens after a wait', async () => {
  const h = harness();
  const live = startLive(h.d);
  assert.equal(h.open().length, 1);
  h.lines[0].up();
  h.lines[0].say('{"type":"x"}');
  h.lines[0].fail();
  assert.equal(h.open().length, 0, 'closed, not left to the browser to retry');
  assert.deepEqual(h.log, ['open', 'msg:{"type":"x"}', 'down']);
  await h.pass(FIRST_WAIT - 1);
  assert.equal(h.lines.length, 1, 'waits first');
  await h.pass(1);
  assert.equal(h.lines.length, 2);
  assert.equal(h.open().length, 1);
  live.stop();
  assert.equal(h.open().length, 0);
  assert.equal(h.timers.size, 0, 'no timer left behind');
});

test('a server that stays down is asked less and less often, a minute apart at most', async () => {
  const h = harness({ answer: 'down' });
  const live = startLive(h.d);
  h.lines[0].fail();
  await h.pass(30 * 60_000);
  // 2, 4, 8, 16, 32 s, then once a minute: about 34 checks in 30 minutes, not 600.
  assert.ok(h.checks() <= 36, `${h.checks()} checks`);
  assert.ok(h.checks() >= 28, `${h.checks()} checks`);
  assert.equal(h.lines.length, 1, 'no line opened while the server is down');
  h.server.answer = 'ok';
  await h.pass(LONGEST_WAIT);
  assert.equal(h.open().length, 1, 'back within a minute of the server');
  h.lines[1].up();
  h.lines[1].ping();
  h.lines[1].fail();
  await h.pass(FIRST_WAIT);
  assert.equal(h.lines.length, 3, 'a line that got a word through starts the waits over');
  live.stop();
});

test('a line that opens and then goes quiet every time still waits longer each time', async () => {
  // A proxy that holds the stream back: it opens, nothing arrives, the watch drops it.
  const h = harness();
  const live = startLive(h.d);
  for (let t = 0; t < 60 * 60_000; t += 1_000) {
    for (const l of h.open()) if (l.readyState === 0) l.up();
    await h.pass(1_000);
  }
  // Each round is the silent spell plus a wait growing to a minute: about 28 lines an hour, not 45.
  assert.ok(h.lines.length <= 32, `${h.lines.length} lines in an hour`);
  assert.ok(h.checks() <= 32, `${h.checks()} checks in an hour`);
  live.stop();
});

test('a line that goes silent is taken for dead, even with no error', async () => {
  const h = harness();
  const live = startLive(h.d);
  h.lines[0].up();
  for (let i = 0; i < 10; i++) {
    await h.pass(25_000);
    h.lines[0].ping();
  }
  assert.equal(h.lines.length, 1, 'pings keep it');
  await h.pass(SILENT_FOR + 10_000);
  assert.ok(h.lines[0].closed, 'silent past the limit: closed');
  await h.pass(FIRST_WAIT);
  assert.equal(h.open().length, 1);
  live.stop();
});

test('coming back online or to the front checks at once, but never twice, and leaves a fresh line alone', async () => {
  const h = harness();
  const live = startLive(h.d);
  h.lines[0].up();
  h.lines[0].ping();
  live.nudge();
  assert.equal(h.lines.length, 1, 'a line heard from just now is left alone');
  // The tablet sleeps: timers stop, the clock doesn't.
  h.lines[0].readyState = 1;
  await h.pass(0);
  (h.d as { now: () => number }).now = (() => {
    const base = h.d.now();
    return () => base + 10 * 60_000;
  })();
  live.nudge();
  live.nudge();
  await h.pass(0);
  assert.equal(h.checks(), 1, 'one check for two nudges');
  assert.equal(h.open().length, 1, 'one line');
  assert.equal(h.lines.length, 2);
  live.stop();
});

test('sign-in needed: it stops trying and lets the page ask', async () => {
  const h = harness({ answer: 'auth' });
  const live = startLive(h.d);
  h.lines[0].up();
  h.lines[0].fail();
  await h.pass(10 * 60_000);
  assert.deepEqual(h.log, ['open', 'down', 'auth']);
  assert.equal(h.checks(), 1);
  assert.equal(h.open().length, 0);
  assert.equal(h.timers.size, 0, 'nothing keeps running');
  live.nudge();
  await h.pass(60_000);
  assert.equal(h.checks(), 1, 'a nudge after that does nothing');
  live.stop();
});

test('many interruptions in a row leave one line, one wait and one watch', async () => {
  const h = harness();
  const live = startLive(h.d);
  for (let i = 0; i < 50; i++) {
    const l = h.open()[0];
    if (l) {
      l.up();
      l.fail();
    }
    live.nudge();
    await h.pass(1_000);
  }
  assert.ok(h.open().length <= 1);
  assert.ok(h.timers.size <= 2, `${h.timers.size} timers`);
  live.stop();
  assert.equal(h.timers.size, 0);
});

test('an old line that fires after it was replaced changes nothing', async () => {
  const h = harness();
  const live = startLive(h.d);
  const first = h.lines[0];
  first.fail();
  await h.pass(FIRST_WAIT);
  h.lines[1].up();
  const before = [...h.log];
  first.onerror?.({} as Event);
  first.onmessage?.({ data: 'late' } as MessageEvent);
  assert.deepEqual(h.log, before, 'handlers were taken off the old line');
  live.stop();
});

test('a check that never answers, as after sleep on a dead connection, is given up and tried again', async () => {
  const h = harness({ answer: 'hang' });
  const live = startLive(h.d);
  h.lines[0].fail();
  await h.pass(10 * 60_000);
  assert.ok(h.checks() >= 5, `${h.checks()} checks in ten minutes`);
  h.server.answer = 'ok';
  await h.pass(2 * 60_000);
  assert.equal(h.lines.length, 2, 'a line opens again once the server answers');
  live.stop();
  assert.equal(h.timers.size, 0, 'no timer left behind');
});

test('asked to renew, the next line opens beside the old one and takes over at its first word', async () => {
  const h = harness();
  const live = startLive(h.d);
  h.lines[0].up();
  h.lines[0].ping();
  h.lines[0].renew();
  h.lines[0].renew();
  assert.equal(h.lines.length, 2, 'one new line however often it is asked');
  h.lines[0].say('old');
  h.lines[1].up();
  assert.equal(h.open().length, 2, 'open is not enough: a proxy can hold a stream back');
  h.lines[1].ping();
  assert.deepEqual([h.lines[0].closed, h.lines[1].closed], [true, false]);
  assert.deepEqual(h.log, ['open', 'msg:old', 'open'], 'never shown as down');
  h.lines[1].say('new');
  assert.equal(h.log.at(-1), 'msg:new');
  assert.equal(h.checks(), 0, 'nothing else asked');
  live.stop();
  assert.equal(h.open().length + h.timers.size, 0);
});

test('a renewal that is refused drops the line; the board goes only once the proxy says no twice, and it comes back by itself', async () => {
  const h = harness();
  const live = startLive(h.d);
  h.lines[0].up();
  h.lines[0].ping();
  h.lines[0].renew();
  h.server.answer = 'proxy';
  h.lines[1].fail();
  assert.equal(h.open().length, 0);
  await h.pass(FIRST_WAIT);
  assert.deepEqual(h.log, ['open', 'down'], 'one refusal can be the proxy starting');
  await h.pass(2 * FIRST_WAIT);
  assert.deepEqual(h.log, ['open', 'down', 'proxy']);
  const asked = h.checks();
  await h.pass(60 * 60_000);
  assert.ok(h.checks() - asked <= 64, `${h.checks() - asked} checks in an hour`);
  assert.equal(h.lines.length, 2, 'no line opened meanwhile');
  h.server.answer = 'ok';
  await h.pass(LONGEST_WAIT);
  assert.equal(h.open().length, 1);
  h.lines[2].up();
  assert.equal(h.log.at(-1), 'open');
  live.stop();
});

test('two refusals with a good answer between them never clear the board', async () => {
  const h = harness();
  const live = startLive(h.d);
  h.lines[0].up();
  for (let i = 0; i < 3; i++) {
    h.server.answer = 'proxy';
    h.lines.at(-1)!.fail();
    await h.pass(FIRST_WAIT);
    h.server.answer = 'ok';
    await h.pass(2 * FIRST_WAIT);
    h.lines.at(-1)!.up();
    h.lines.at(-1)!.ping();
  }
  assert.ok(!h.log.includes('proxy'), h.log.join());
  live.stop();
});

test("a proxy's sign-in is told from Patchboard's own answers and from a server that is down", async () => {
  const json = (status: number, body: unknown) => Response.json(body, { status });
  const page = (status: number) => new Response('<!doctype html><title>Sign in</title>', { status, headers: { 'Content-Type': 'text/html' } });
  for (const [res, want] of [
    [{ type: 'opaqueredirect', status: 0, ok: false, text: async () => '' } as Response, 'proxy'],
    [page(200), 'proxy'],
    [page(401), 'proxy'],
    [page(403), 'proxy'],
    [json(401, { error: 'login required' }), 'proxy'],
    [json(403, { error: 'denied' }), 'proxy'],
    [json(200, { auth: 'forward', user: null }), 'proxy'],
    [json(200, { auth: 'forward', user: 'sam' }), 'ok'],
    [json(200, { auth: 'none' }), 'ok'],
    [json(200, { auth: 'password', user: null, household: 'Kitchen' }), 'ok'],
    [json(200, { auth: 'password', user: null }), 'auth'],
    [json(401, { error: 'This device was removed', auth: 'forward', removed: true }), 'auth'],
    [json(403, { error: 'Patchboard refuses requests addressed to x.' }), 'down'],
    [page(502), 'down'],
    [json(503, {}), 'down'],
  ] as const) assert.equal(await readSession(res), want, `${res.status} ${res.type}`);
  const cut = new Response(new ReadableStream({ start: (c) => c.error(new Error('cut off')) }), { status: 200 });
  await assert.rejects(readSession(cut), /cut off/, 'the page takes that as down');
});

test('a renewal nobody answers is given up with its old line', async () => {
  const h = harness();
  const live = startLive(h.d);
  h.lines[0].up();
  h.lines[0].ping();
  h.lines[0].renew();
  h.lines[0].fail();
  assert.equal(h.open().length, 0);
  await h.pass(FIRST_WAIT);
  assert.equal(h.open().length, 1);
  h.lines[2].up();
  h.lines[2].ping();
  h.lines[2].renew();
  live.nudge();
  assert.equal(h.open().length, 2, 'a healthy line is left alone');
  live.stop();
  assert.equal(h.open().length, 0, 'stopping ends both');
});
