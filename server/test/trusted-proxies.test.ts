import './isolate.ts';
import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

// Under npm test, inside its data folder, which the next run clears: the
// database stays open until the process ends, so it cannot go sooner.
function testRoot(): string {
  const root = process.env.DATA_DIR ?? tmpdir();
  mkdirSync(root, { recursive: true });
  return root;
}

// Sign-in attempts are counted by who is asking. A forwarded address counts
// only when the connection comes from a proxy named in TRUSTED_PROXIES.

process.env.DATA_DIR = mkdtempSync(join(testRoot(), 'pb-proxies-'));
process.env.PATCHBOARD_PASSWORD = 'a synthetic test passphrase';
const { visitorAddress, proxyList, forgetOldest, checkPassword, resetAttemptsForTests } = await import('../security.ts');

const headers = (h: Record<string, string>) => (n: string) => h[n.toLowerCase()];

test('with no proxy named, the connection itself counts, whatever headers it sends', () => {
  const none = proxyList([]);
  for (const peer of ['127.0.0.1', '172.18.0.4', '192.168.1.20', '203.0.113.50']) {
    assert.equal(visitorAddress(peer, none, headers({ 'x-forwarded-for': '198.51.100.7', 'x-real-ip': '198.51.100.8', 'cf-connecting-ip': '198.51.100.9' })), peer);
  }
});

test('from a named proxy, X-Forwarded-For is read from the right, past the trusted proxies', () => {
  const list = proxyList(['172.18.0.0/16', '10.0.0.5']);
  // A visitor can write anything at the left; the proxy adds what it heard at the right.
  assert.equal(visitorAddress('172.18.0.2', list, headers({ 'x-forwarded-for': '1.2.3.4, 198.51.100.7' })), '198.51.100.7');
  // Two proxies in a row: the first address neither of them is.
  assert.equal(visitorAddress('172.18.0.2', list, headers({ 'x-forwarded-for': '203.0.113.9, 10.0.0.5' })), '203.0.113.9');
  // Every hop trusted: the leftmost.
  assert.equal(visitorAddress('172.18.0.2', list, headers({ 'x-forwarded-for': '10.0.0.5' })), '10.0.0.5');
  // Something that isn't an address in the chain: the proxy itself counts.
  assert.equal(visitorAddress('172.18.0.2', list, headers({ 'x-forwarded-for': 'hello, 198.51.100.7, nonsense' })), '172.18.0.2');
  // No X-Forwarded-For: X-Real-IP, then CF-Connecting-IP.
  assert.equal(visitorAddress('172.18.0.2', list, headers({ 'x-real-ip': '198.51.100.8' })), '198.51.100.8');
  assert.equal(visitorAddress('172.18.0.2', list, headers({ 'cf-connecting-ip': '198.51.100.9' })), '198.51.100.9');
  assert.equal(visitorAddress('172.18.0.2', list, headers({})), '172.18.0.2');
  // Another private address on the network is not the proxy.
  assert.equal(visitorAddress('192.168.1.20', list, headers({ 'x-forwarded-for': '198.51.100.7' })), '192.168.1.20');
});

test('proxy entries take addresses and ranges, IPv4 and IPv6, and leave out what isn\'t one', () => {
  const bad: string[] = [];
  const list = proxyList(['127.0.0.1', 'fd00::/8', '::1', 'nope', '10.0.0.0/33', '1.2.3.4/8/9', '10.0.0.0/x'], (b) => bad.push(b));
  assert.deepEqual(bad, ['nope', '10.0.0.0/33', '1.2.3.4/8/9', '10.0.0.0/x']);
  assert.equal(visitorAddress('127.0.0.1', list, headers({ 'x-forwarded-for': '198.51.100.7' })), '198.51.100.7');
  assert.equal(visitorAddress('fd12::3', list, headers({ 'x-forwarded-for': '2001:db8::7' })), '2001:db8::7');
  assert.equal(visitorAddress('::1', list, headers({ 'x-forwarded-for': '[2001:db8::8]' })), '2001:db8::8');
});

test('past the cap, the oldest counts go first, and a lockout outlasts plain counts', () => {
  const now = 1_000_000;
  const map = new Map([
    ['a', { fails: 9, until: now + 60_000 }],
    ['b', { fails: 1, until: 0 }],
    ['c', { fails: 2, until: 0 }],
    ['d', { fails: 1, until: 0 }],
  ]);
  forgetOldest(map, 3, now);
  assert.deepEqual([...map.keys()], ['a', 'c', 'd']);
  forgetOldest(map, 1, now);
  assert.deepEqual([...map.keys()], ['a']);
  forgetOldest(map, 0, now);
  assert.equal(map.size, 0, 'with nothing else to forget, a lockout goes too');
});

const ctx = (peer: string) => ({ env: { incoming: { socket: { remoteAddress: peer } } }, req: { header: () => undefined, raw: new Request('http://patchboard.test/') } }) as never;

test('wrong passwords from many addresses at once wait their turn, and a long line is turned away', async () => {
  resetAttemptsForTests();
  // One failure first, so the next checks are slowed.
  assert.equal((await checkPassword(ctx('198.51.100.1'), 'wrong')).ok, false);
  const started = Date.now();
  const results = await Promise.all(Array.from({ length: 12 }, (_, i) => checkPassword(ctx(`198.51.100.${10 + i}`), 'wrong')));
  const elapsed = Date.now() - started;
  const statuses = results.map((r) => (r.ok ? 200 : r.status));
  assert.equal(statuses.filter((s) => s === 429).length, 4, 'past eight waiting, the rest are turned away');
  assert.ok(results.filter((r) => !r.ok && r.status === 429).every((r) => !r.ok && /at once/.test(r.error)));
  assert.equal(statuses.filter((s) => s === 401).length, 8);
  // One at a time, each slowed by the failures before it: 250 + 500 + ... + 2000 ms.
  assert.ok(elapsed >= 8000, `checks ran one at a time (${elapsed} ms)`);
});

test('one address holds at most two places in line, so it cannot fill it for everyone', async () => {
  resetAttemptsForTests();
  const results = await Promise.all(Array.from({ length: 6 }, () => checkPassword(ctx('198.51.100.40'), 'wrong')));
  const statuses = results.map((r) => (r.ok ? 200 : r.status));
  assert.equal(statuses.filter((s) => s === 401).length, 2);
  assert.equal(statuses.filter((s) => s === 429).length, 4);
  // Its places are given back: the next try from it is checked again.
  assert.equal((await checkPassword(ctx('198.51.100.40'), 'wrong')).ok, false);
  assert.deepEqual(await checkPassword(ctx('198.51.100.41'), 'a synthetic test passphrase'), { ok: true });
});

test('the right password still gets in after failures from elsewhere, and five wrong ones lock that address only', async () => {
  resetAttemptsForTests();
  for (let i = 0; i < 5; i++) await checkPassword(ctx('198.51.100.30'), 'wrong');
  const locked = await checkPassword(ctx('198.51.100.30'), 'a synthetic test passphrase');
  assert.ok(!locked.ok && locked.status === 429 && /Too many attempts/.test(locked.error));
  assert.deepEqual(await checkPassword(ctx('192.168.1.5'), 'a synthetic test passphrase'), { ok: true });
});

test('a forwarded address with a port counts as the address alone', () => {
  const list = proxyList(['172.18.0.2']);
  assert.equal(visitorAddress('172.18.0.2', list, headers({ 'x-forwarded-for': '198.51.100.7:5678' })), '198.51.100.7');
  assert.equal(visitorAddress('172.18.0.2', list, headers({ 'x-forwarded-for': '[2001:db8::8]:443' })), '2001:db8::8');
});

test('a device that signed in before gets in past a full line and a locked shared address, and counts its own failures', async () => {
  resetAttemptsForTests();
  const { Hono } = await import('hono');
  const { login } = await import('../security.ts');
  const app = new Hono();
  app.post('/login', async (c) => {
    const r = await login(c, ((await c.req.json()) as { password: string }).password);
    return c.json(r, r.ok ? 200 : r.status);
  });
  const signIn = (password: string, cookie = '') =>
    app.request('/login', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify({ password }) });
  const right = 'a synthetic test passphrase';

  const first = await signIn(right);
  assert.equal(first.status, 200);
  const device = (first.headers.getSetCookie().find((c) => c.startsWith('pb_device=')) ?? '').split(';')[0];
  assert.ok(device, 'the browser is remembered');
  assert.match(first.headers.get('set-cookie') ?? '', /^pb_session=/, 'the session cookie comes first, for clients that read only one');

  // Strangers through the same address lock it, and fill the line from elsewhere.
  for (let i = 0; i < 5; i++) await signIn('wrong');
  assert.equal((await signIn(right)).status, 429, 'a new browser waits out the lock');
  const flood = Promise.all(Array.from({ length: 12 }, (_, i) => checkPassword(ctx(`198.51.100.${60 + i}`), 'wrong')));
  const started = Date.now();
  assert.equal((await signIn(right, device)).status, 200, 'the remembered browser still gets in');
  assert.ok(Date.now() - started < 1000, 'without waiting in line');
  await flood;

  // Its own five wrong tries lock it out like an address; then it waits with everyone.
  for (let i = 0; i < 5; i++) assert.equal((await signIn('wrong', device)).status, 401);
  assert.equal((await signIn(right, device)).status, 429);
});

test('a new password forgets the browsers that knew the old one', async () => {
  resetAttemptsForTests();
  const { Hono } = await import('hono');
  const { login, endAllSessions } = await import('../security.ts');
  const app = new Hono();
  app.post('/login', async (c) => {
    const r = await login(c, ((await c.req.json()) as { password: string }).password);
    return c.json(r, r.ok ? 200 : r.status);
  });
  const signIn = (password: string, cookie = '') =>
    app.request('/login', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify({ password }) });
  const first = await signIn('a synthetic test passphrase');
  const device = (first.headers.getSetCookie().find((c) => c.startsWith('pb_device=')) ?? '').split(';')[0];
  endAllSessions();
  for (let i = 0; i < 5; i++) await signIn('wrong');
  assert.equal((await signIn('a synthetic test passphrase', device)).status, 429, 'it waits like any new browser');
});
