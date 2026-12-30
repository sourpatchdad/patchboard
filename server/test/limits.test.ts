import { strict as assert } from 'node:assert';
import { connect } from 'node:net';
import { test } from 'node:test';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { HttpError } from '../http.ts';
import { cleanVars, startServer } from '../../scripts/start-server.ts';
import { bodyMax, DEFAULT_BODY_MAX, limitBodies, onUncaught } from '../limits.ts';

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

/**
 * POST a body sent in pieces with no length over a plain socket, and resolve
 * with the status the server answered. A server that refuses early answers
 * and closes the connection while the body is still going; the writes that
 * follow then fail, and HTTP clients on Linux report that failure instead of
 * the answer. Reading the socket shows what the server actually sent, and
 * how much of the body went before it closed. On Linux a close with the body
 * still arriving can reset the connection before its answer is read, so a
 * reset once connected is an answer of its own: status 0, with `reset` set.
 * A server that isn't there, or that never answers, is an error instead.
 */
function streamPost(port: number, path: string, headers: Record<string, string>, total: number, piece = 64 * 1024): Promise<{ status: number; sent: number; reset: boolean }> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1');
    let got = '';
    let sent = 0;
    let connected = false;
    let reset = false;
    socket.setTimeout(15_000, () => socket.destroy(new Error(`no answer to POST ${path} in 15 seconds, ${sent} bytes in`)));
    socket.once('connect', () => (connected = true));
    socket.on('data', (d) => (got += d));
    socket.on('error', (e: NodeJS.ErrnoException) => {
      if (connected && (e.code === 'ECONNRESET' || e.code === 'EPIPE' || e.code === 'ECONNABORTED')) reset = true;
      else reject(e);
    });
    socket.on('close', () => resolve({ status: Number(/^HTTP\/1\.1 (\d{3})/.exec(got)?.[1] ?? 0), sent, reset }));
    const head = Object.entries({ Host: '127.0.0.1', ...headers, 'Transfer-Encoding': 'chunked', Connection: 'close' }).map(([k, v]) => `${k}: ${v}\r\n`).join('');
    socket.write(`POST ${path} HTTP/1.1\r\n${head}\r\n`);
    const chunk = Buffer.concat([Buffer.from(`${piece.toString(16)}\r\n`), Buffer.alloc(piece, 120), Buffer.from('\r\n')]);
    const more = () => {
      while (sent < total && !socket.destroyed && !got) {
        sent += piece;
        if (!socket.write(chunk)) return void socket.once('drain', more);
      }
      if (!socket.destroyed) { if (got) socket.end(); else socket.end("0\r\n\r\n"); }
    };
    more();
  });
}

/** POST that announces a body of `length` and sends one byte of it; the status that comes back anyway. */
function heldPost(port: number, path: string, headers: Record<string, string>, length: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1');
    socket.setTimeout(15_000, () => socket.destroy(new Error(`POST ${path} waited for a body that never comes`)));
    socket.once('error', reject);
    socket.once('data', (d) => {
      resolve(Number(/^HTTP\/1\.1 (\d{3})/.exec(String(d))?.[1] ?? 0));
      socket.destroy();
    });
    const head = Object.entries({ Host: '127.0.0.1', ...headers, 'Content-Length': String(length) }).map(([k, v]) => `${k}: ${v}\r\n`).join('');
    socket.write(`POST ${path} HTTP/1.1\r\n${head}\r\nx`);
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
  const server = await startServer({ only: cleanVars(), vars: { PATCHBOARD_PASSWORD: 'a synthetic limits passphrase' } });
  const { base, port } = server;
  // Refused and still running: a server that crashed closes its connections too.
  const running = async (after: string) => {
    assert.equal(server.child.exitCode, null, `still running after ${after}: ${server.log()}`);
    assert.equal((await fetch(`${base}/healthz`)).status, 200, `answers after ${after}`);
  };
  try {
    const h = { 'X-Patchboard': 'action' };
    const login = await streamPost(port, '/api/login', { ...h, 'Content-Type': 'application/json' }, 3 * MB);
    assert.equal(login.status, 413, `${JSON.stringify(login)} ${server.log()}`);
    await running('an oversized sign-in');
    // Refused before the body: a 401, or a connection reset long before 5 MB went.
    const upload = await streamPost(port, '/api/icons', { ...h, 'Content-Type': 'image/png' }, 5 * MB);
    assert.ok(upload.status === 401 || (upload.reset && upload.status === 0 && upload.sent < 5 * MB), `refused at sign-in, before the body: ${JSON.stringify(upload)}`);
    await running('a refused upload');
    // A body announced and never sent: a server that waited for it could not answer at all.
    assert.equal(await heldPost(port, '/api/icons', { ...h, 'Content-Type': 'image/png' }, 5 * MB), 401);
    const joined = await fetch(`${base}/join/not-a-token`, { method: 'POST', headers: { Origin: 'not an address' }, redirect: 'manual' });
    assert.equal(joined.status, 403, 'a malformed Origin is refused, not a server error');
  } finally {
    await server.stop();
  }
});

test('a request to a server that is not there is an error, never an early refusal', async () => {
  const server = await startServer({ only: cleanVars(), vars: { PATCHBOARD_PASSWORD: 'a synthetic limits passphrase' } });
  await server.stop();
  await assert.rejects(streamPost(server.port, '/api/icons', {}, MB), /ECONNREFUSED/);
});

test('only a backup being uploaded is let past, to be counted on the disk', async () => {
  const app = new Hono();
  app.use('*', limitBodies());
  app.post('*', async (c) => c.json({ size: (await c.req.arrayBuffer()).byteLength }));
  const post = (path: string) => app.request(path, { method: 'POST', body: chunked(DEFAULT_BODY_MAX + MB), duplex: 'half' } as RequestInit);
  assert.equal((await post('/api/backup/upload')).status, 200);
  for (const path of ['/api/backup/uploads', '/api/backup/upload/x', '/api/backup', '/api/backup/restore']) assert.equal((await post(path)).status, 413, path);
});
