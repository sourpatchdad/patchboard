import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { HttpError } from '../http.ts';
import { bodyMax, DEFAULT_BODY_MAX, limitBodies, onUncaught } from '../limits.ts';

// The server starts with only what Node needs, never the developer's own
// integrations, and a Docker address that leads nowhere.
function baseEnv(): Record<string, string | undefined> {
  const keep = ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA'];
  const out: Record<string, string | undefined> = { DOCKER_HOST: 'tcp://127.0.0.1:9' };
  for (const k of keep) if (process['env'][k] !== undefined) out[k] = process['env'][k];
  return out;
}

// Each data folder goes once the file's tests are done; the servers they started have exited.
const folders: string[] = [];
const made = (dir: string): string => (folders.push(dir), dir);
after(() => { for (const d of folders) rmSync(d, { recursive: true, force: true }); });

const MB = 1024 * 1024;

/** A body sent in pieces with no length, the way a client can dodge Content-Length. */
function chunked(total: number, piece = 64 * 1024): ReadableStream<Uint8Array> {
  let sent = 0;
  return new ReadableStream({
    pull(ctl) {
      if (sent >= total) return ctl.close();
      const n = Math.min(piece, total - sent);
      sent += n;
      ctl.enqueue(new Uint8Array(n).fill(120));
    },
  });
}

function app() {
  const a = new Hono();
  let read = 0;
  a.use('/api/*', limitBodies());
  a.post('/api/login', async (c) => {
    read += (await c.req.text()).length;
    return c.json({ ok: true });
  });
  a.post('/api/icons', async (c) => c.json({ size: (await c.req.arrayBuffer()).byteLength }));
  a.get('/api/fail', () => {
    throw new Error('ENOENT: no such file, open /data/private/thing.json token=synthetic-secret');
  });
  a.get('/api/upstream', () => {
    throw new HttpError(502, 'Bad Gateway');
  });
  a.get('/api/teapot', () => {
    throw new HTTPException(418, { message: 'short and stout' });
  });
  a.onError(onUncaught);
  return { a, read: () => read };
}

test('each route gets room for the largest file it takes, and everything else the default', () => {
  assert.equal(bodyMax('POST', '/api/login'), DEFAULT_BODY_MAX);
  assert.equal(bodyMax('POST', '/api/icons'), 11 * MB);
  assert.equal(bodyMax('PUT', '/api/app-icon'), 4 * MB);
  assert.equal(bodyMax('POST', '/api/downloads/qbittorrent/add'), 14 * MB);
  assert.equal(bodyMax('POST', '/api/downloads/qbittorrent/pause'), DEFAULT_BODY_MAX);
  assert.equal(bodyMax('PUT', '/api/setup'), 6 * MB);
  assert.equal(bodyMax('POST', '/api/setup/preview'), 6 * MB);
  assert.equal(bodyMax('GET', '/api/setup'), DEFAULT_BODY_MAX, 'by method too');
});

test('a body past the limit is refused with 413 before the route reads it, with or without a length', async () => {
  const { a, read } = app();
  const big = 'x'.repeat(DEFAULT_BODY_MAX + 1);
  const withLength = await a.request('/api/login', { method: 'POST', body: big, headers: { 'Content-Type': 'text/plain', 'Content-Length': String(big.length) } });
  assert.equal(withLength.status, 413);
  assert.match(((await withLength.json()) as { error: string }).error, /2 MB at most/);
  const inPieces = await a.request('/api/login', { method: 'POST', body: chunked(DEFAULT_BODY_MAX + 64 * 1024), headers: { 'Transfer-Encoding': 'chunked' }, duplex: 'half' } as RequestInit);
  assert.equal(inPieces.status, 413);
  assert.equal(read(), 0, 'the route never read either');
  const fine = await a.request('/api/login', { method: 'POST', body: chunked(64 * 1024), headers: { 'Transfer-Encoding': 'chunked' }, duplex: 'half' } as RequestInit);
  assert.equal(fine.status, 200);
  assert.equal(read(), 64 * 1024);
});

test('an icon of 10 MB still goes through', async () => {
  const { a } = app();
  const r = await a.request('/api/icons', { method: 'POST', body: chunked(10 * MB), headers: { 'Transfer-Encoding': 'chunked' }, duplex: 'half' } as RequestInit);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { size: 10 * MB });
});

test('an uncaught error answers with a plain message and logs the details without secrets', async () => {
  const { a } = app();
  const logged: string[] = [];
  const was = console.error;
  console.error = (...args: unknown[]) => void logged.push(args.join(' '));
  try {
    const r = await a.request('/api/fail');
    assert.equal(r.status, 500);
    const body = JSON.stringify(await r.json());
    assert.match(body, /Something went wrong in Patchboard/);
    for (const leak of ['ENOENT', '/data/private', 'synthetic-secret']) assert.ok(!body.includes(leak), `no ${leak} in the answer`);
    assert.equal(logged.length, 1);
    assert.match(logged[0], /GET \/api\/fail failed: Error: ENOENT/);
    assert.ok(!logged[0].includes('synthetic-secret'), 'the log is redacted');

    const upstream = await a.request('/api/upstream');
    assert.deepEqual([upstream.status, await upstream.json()], [500, { error: 'HTTP 502 Bad Gateway' }], "an app's status is kept");
    const teapot = await a.request('/api/teapot');
    assert.equal(teapot.status, 418, 'a deliberate HTTP error keeps its status');
  } finally {
    console.error = was;
  }
});

// The real server: a signed-out client can't make it read a large body, and
// sign-in itself is limited. Synthetic password, a throwaway data folder.
test('the server refuses oversized bodies on sign-in, and signed out never reads an upload', { timeout: 60_000 }, async () => {
  const dir = made(mkdtempSync(join(tmpdir(), 'pb-limits-')));
  const port = 3330 + Math.floor(Math.random() * 15);
  const env: Record<string, string | undefined> = { ...baseEnv(), DATA_DIR: dir, PORT: String(port), PATCHBOARD_PASSWORD: 'a synthetic limits passphrase' };
  for (const k of ['AUTH', 'DEMO', 'PATCHBOARD_SECRET_KEY', 'REPLACE_LOST_SIGN_IN']) delete env[k];
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.ts'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const exited = new Promise<void>((r) => child.once('exit', () => r()));
  const base = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; i < 150 && !(await fetch(`${base}/api/session`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 100));
    const h = { 'X-Patchboard': 'action' };
    const login = await fetch(`${base}/api/login`, { method: 'POST', headers: { ...h, 'Content-Type': 'application/json' }, body: chunked(3 * MB), duplex: 'half' } as RequestInit);
    assert.equal(login.status, 413, log);
    const upload = await fetch(`${base}/api/icons`, { method: 'POST', headers: { ...h, 'Content-Type': 'image/png' }, body: chunked(5 * MB), duplex: 'half' } as RequestInit);
    assert.equal(upload.status, 401, 'refused at sign-in, before the body');
    const join = await fetch(`${base}/join/not-a-token`, { method: 'POST', headers: { Origin: 'not an address' }, redirect: 'manual' });
    assert.equal(join.status, 403, 'a malformed Origin is refused, not a server error');
  } finally {
    child.kill();
    await exited;
  }
});
