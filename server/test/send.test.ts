import './isolate.ts';
import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { send, sendOr } from '../../web/lib/send.ts';

// web/lib/send.ts: every way a change can fail ends in words, and nothing throws.

const answers: Record<string, [number, string, string]> = {
  '/ok': [200, 'application/json', '{"id":"a"}'],
  '/empty': [204, 'text/plain', ''],
  '/bad-gateway': [502, 'text/html', '<h1>Bad gateway</h1>'],
  '/signed-out': [401, 'text/html', '<h1>Sign in</h1>'],
  '/refused': [401, 'application/json', '{"error":"Sign in first","auth":"password"}'],
  '/newer': [409, 'application/json', '{"error":"Changed elsewhere","rev":"b"}'],
  '/login': [200, 'text/html', '<html>login</html>'],
  '/silent-500': [500, 'application/json', '{}'],
};
const seen: { method?: string; type?: string; action?: string; body: string }[] = [];
const server = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    seen.push({ method: req.method, type: req.headers['content-type'], action: String(req.headers['x-patchboard']), body: Buffer.concat(chunks).toString() });
    if (req.url === '/never') return;
    if (req.url === '/stalls') return void res.writeHead(200, { 'Content-Type': 'application/json' }).write('{"id"');
    if (req.url === '/cut') return void req.socket.destroy();
    if (req.url === '/file') return void res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="one.patchboard"' }).end(Buffer.from([0, 255, 1]));
    if (req.url === '/to-login') return void res.writeHead(302, { Location: '/ok' }).end();
    const [status, type, body] = answers[req.url!];
    res.writeHead(status, { 'Content-Type': type }).end(body);
  });
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
test.after(() => (server.closeAllConnections(), server.close()));

test('a change that worked brings its answer', async () => {
  assert.deepEqual(await send(`${base}/ok`, { method: 'PUT', body: { a: 1 } }), { ok: true, data: { id: 'a' }, status: 200 });
  assert.deepEqual(seen.at(-1), { method: 'PUT', type: 'application/json', action: 'action', body: '{"a":1}' });
  assert.deepEqual(await send(`${base}/empty`), { ok: true, data: undefined, status: 204 });
  assert.equal(seen.at(-1)?.type, undefined);
  await send(`${base}/ok`, { body: 'a: 1' });
  assert.deepEqual([seen.at(-1)?.type, seen.at(-1)?.body], ['text/plain', 'a: 1']);
  assert.equal(await sendOr(`${base}/ok`), null);
});

test('an answer that is a file comes with its name, and a refusal of one still says why', async () => {
  const r = await send<File>(`${base}/file`, { file: true });
  assert.ok(r.ok);
  assert.equal(r.data.name, 'one.patchboard');
  assert.deepEqual([...new Uint8Array(await r.data.arrayBuffer())], [0, 255, 1]);
  const no = await send<File>(`${base}/refused`, { file: true });
  assert.ok(!no.ok);
  assert.equal(no.error, 'Sign in first');
  assert.ok(!(await send<File>(`${base}/login`, { file: true })).ok, 'a sign-in page is not a backup');
});

test('every failure is words, and none throws', async () => {
  const fails = async (path: string, words: RegExp, status: number) => {
    const r = await send(`${base}${path}`, { ms: 300 });
    assert.ok(!r.ok, path);
    assert.match(r.error, words, path);
    assert.equal(r.status, status, path);
    return r;
  };
  await fails('/cut', /Can't reach Patchboard/, 0);
  await fails('/bad-gateway', /\(502\)/, 502);
  await fails('/silent-500', /\(500\)/, 500);
  await fails('/signed-out', /sign-in ran out/, 401);
  await fails('/refused', /^Sign in first$/, 401);
  await fails('/login', /\(200\)/, 200);
  await fails('/to-login', /sign-in ran out/, 200);
  assert.equal((await fails('/newer', /^Changed elsewhere$/, 409)).body?.rev, 'b');
  for (const path of ['/never', '/stalls']) {
    const began = Date.now();
    const r = await fails(path, /No answer. It may have been saved/, path === '/never' ? 0 : 200);
    assert.equal(r.late, true);
    assert.ok(Date.now() - began < 3000);
  }
});

test('nothing in the browser changes the server except through send', () => {
  // The shared look is saved in the background, with no one waiting on it: it is sent again with the next change.
  const allowed = ['lib/appearance.ts', 'lib/send.ts'];
  const dir = new URL('../../web/', import.meta.url);
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).map((f) => f.replaceAll('\\', '/')).filter((f) => /\.tsx?$/.test(f));
  assert.ok(files.length > 100);
  // Every change has to carry this header, so it names each one that doesn't go through send.
  const others = files.filter((f) => !allowed.includes(f) && /x-patchboard['"]?\s*:/i.test(readFileSync(new URL(f, dir), 'utf8')));
  assert.deepEqual(others, []);
});
