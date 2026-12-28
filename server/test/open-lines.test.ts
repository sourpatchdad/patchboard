import './isolate.ts';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { cleanVars, startServer, type RunningServer } from '../../scripts/start-server.ts';
import { recheckMs } from '../config.ts';
import { holdLine, openLines } from '../lines.ts';

// A streamed answer lasts as long as the access of whoever opened it, and
// sessions last as long as the sign-in that made them.

const folders: string[] = [];
after(() => { for (const d of folders) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
const folder = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'pb-lines-'));
  folders.push(d);
  return d;
};
const PASSWORD = 'a synthetic passphrase';
const OTHER = 'another synthetic passphrase';

async function run(dir: string, vars: Record<string, string>, then: (s: RunningServer) => Promise<void>): Promise<string> {
  const s = await startServer({ dir, only: cleanVars(), vars });
  try {
    await then(s);
  } finally {
    await s.stop();
  }
  return s.log();
}

const call = (s: RunningServer, method: string, path: string, cookie = '', body?: unknown) =>
  fetch(s.base + path, { method, redirect: 'manual', headers: { 'X-Patchboard': 'action', 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json', Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
const cookieOf = (res: Response, name: string) => (res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`) && !c.startsWith(`${name}=;`)) ?? '').split(';')[0];
async function signIn(s: RunningServer, password: string): Promise<string> {
  const res = await call(s, 'POST', '/api/login', '', { password });
  assert.equal(res.status, 200, await res.text());
  return cookieOf(res, 'pb_session');
}
const works = async (s: RunningServer, cookie: string) => (await call(s, 'GET', '/api/audit', cookie)).status;

interface Stream { path: string; closed: boolean; gone: Promise<void>; leave: () => void }
/** Open a stream and wait for its first bytes. */
function listen(s: RunningServer, path: string, cookie: string): Promise<Stream> {
  return new Promise((ready, fail) => {
    const req = http.get(s.base + path, { agent: false, headers: { Cookie: cookie } }, (res) => {
      if (res.statusCode !== 200) return fail(new Error(`${path} answered ${res.statusCode}`));
      const stream: Stream = { path, closed: false, gone: new Promise((r) => res.once('close', () => ((stream.closed = true), r()))), leave: () => req.destroy() };
      res.on('error', () => {});
      res.once('data', () => ready(stream));
      res.resume();
    });
    req.on('error', fail);
  });
}
/** Far under the half-minute recheck: these end because something changed. */
async function allEnd(streams: Stream[], why: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, fail) => (timer = setTimeout(() => fail(new Error(`${why}: still open: ${streams.filter((s) => !s.closed).map((s) => s.path).join(', ')}`)), 5000)));
  await Promise.race([Promise.all(streams.map((s) => s.gone)), late]).finally(() => clearTimeout(timer));
}

test('a line ends when access does, on the half-minute look too, and the timer stops with the last one', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let may = true;
  const a = holdLine(() => may);
  const b = holdLine(() => true);
  t.mock.timers.tick(30_000);
  assert.equal(a.signal.aborted, false);
  may = false;
  t.mock.timers.tick(30_000);
  assert.equal(a.signal.aborted, true);
  assert.equal(b.signal.aborted, false);
  a.close();
  b.close();
  assert.equal(openLines(), 0);
  const c = holdLine(() => false);
  t.mock.timers.tick(30_000);
  assert.equal(c.signal.aborted, true, 'the look starts again with the next line');
  c.close();
});

test('a line with a longest life asks for the next one well before it ends, each at its own moment', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const HOUR = 3_600_000;
  const asked: number[] = [];
  const ended: number[] = [];
  let now = 0;
  const lines = Array.from({ length: 40 }, () => {
    const l = holdLine(() => true, HOUR);
    l.onRenew(() => asked.push(now));
    l.signal.addEventListener('abort', () => ended.push(now));
    return l;
  });
  const forever = holdLine(() => true);
  forever.onRenew(() => assert.fail('only a line that ends is renewed'));
  const left = holdLine(() => true, HOUR);
  left.onRenew(() => assert.fail('closed before'));
  left.close();
  for (; now < HOUR; ) t.mock.timers.tick((now += 60_000, 60_000));
  assert.equal(asked.length, 40);
  assert.equal(ended.length, 40, 'an old page, which never answers the ask, is ended within the hour');
  assert.ok(Math.min(...asked) >= 0.4 * HOUR && Math.max(...asked) <= 0.77 * HOUR);
  assert.ok(Math.min(...ended) - Math.max(...asked) >= 60_000, 'the next has time to open');
  for (const times of [asked, ended]) assert.ok(new Set(times).size >= 5, 'spread out');
  assert.equal(forever.signal.aborted, false);
  for (const l of [...lines, forever]) l.close();
  assert.equal(openLines(), 0);
});

test('FORWARD_RECHECK_MINUTES is an hour unless it is less', () => {
  for (const [raw, minutes] of [[undefined, 60], ['', 60], ['15', 15], ['90', 60], ['0', 60], ['-1', 60], ['soon', 60]] as const) assert.equal(recheckMs(raw), minutes * 60_000, String(raw));
});

test('behind a sign-in proxy every stream has to pass the proxy again, and one it refuses stays shut', async () => {
  await run(folder(), { DEMO: '1', AUTH: 'forward', FORWARD_RECHECK_MINUTES: '0.05' }, async (s) => {
    let signedIn = true;
    const asked: string[] = [];
    // The way Authelia and its kind do it: ask per request, pass the name along, or send away.
    const proxy = http.createServer((req, res) => {
      asked.push(req.url!);
      if (!signedIn) return res.writeHead(302, { Location: 'https://sign-in.example.org/' }).end();
      const up = http.request(s.base + req.url!, { headers: { ...req.headers, 'Remote-User': 'sam' }, agent: false }, (r) => {
        res.writeHead(r.statusCode!, r.headers);
        r.on('error', () => {});
        r.once('close', () => res.destroy());
        r.pipe(res);
      });
      up.on('error', () => res.destroy());
      up.end();
    });
    await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', r));
    const through = { ...s, base: `http://127.0.0.1:${(proxy.address() as AddressInfo).port}` };
    try {
      let heard = '';
      http.get(`${through.base}/api/events`, { agent: false }, (r) => r.on('data', (d) => (heard += d)).on('error', () => {}));
      const all = await Promise.all(['/api/events', '/api/monitor/feed', '/api/logs/jellyfin'].map((p) => listen(through, p, '')));
      await allEnd(all, 'three seconds up');
      assert.match(heard, /event: renew\n/, 'the page was asked first');
      await listen(through, '/api/events', '');
      signedIn = false;
      const before = asked.length;
      await assert.rejects(listen(through, '/api/events', ''), /answered 302/);
      assert.equal(asked.length, before + 1);
    } finally {
      proxy.closeAllConnections();
      proxy.close();
    }
  });
});

test('a password, a provider or no sign-in at all leaves a stream open past that time', async () => {
  await run(folder(), { DEMO: '1', PATCHBOARD_PASSWORD: PASSWORD, FORWARD_RECHECK_MINUTES: '0.05' }, async (s) => {
    const cookie = await signIn(s, PASSWORD);
    const line = await listen(s, '/api/events', cookie);
    await new Promise((r) => setTimeout(r, 3500));
    assert.equal(line.closed, false);
    line.leave();
  });
});

test('every route that streams holds a line', () => {
  const dir = new URL('../routes/', import.meta.url);
  const streaming: string[] = [];
  for (const f of readdirSync(dir)) {
    const text = readFileSync(new URL(f, dir), 'utf8');
    const streams = (text.match(/\b(streamSSE|streamText|stream|frigateLive)\(/g) ?? []).length;
    const lines = (text.match(/= openLine\(c\)/g) ?? []).length;
    assert.equal(lines, streams, `server/routes/${f}: a streamed answer takes openLine(c) first and ends on its signal (server/routes/util.ts)`);
    if (streams) streaming.push(`${f} ${streams}`);
  }
  assert.deepEqual(streaming.sort(), ['containers.ts 2', 'images.ts 1', 'live.ts 1', 'updates.ts 1'], 'a new stream belongs in the test below as well');
});

test("signing out, running out and a household device's removal end their own streams and no others", async () => {
  await run(folder(), { DEMO: '1', PATCHBOARD_PASSWORD: PASSWORD }, async (s) => {
    const [one, two, three] = [await signIn(s, PASSWORD), await signIn(s, PASSWORD), await signIn(s, PASSWORD)];
    const paths = ['/api/events', '/api/monitor/feed', '/api/logs/jellyfin'];
    const every = (cookie: string, list = paths) => Promise.all(list.map((p) => listen(s, p, cookie)));
    const device = async (name: string) => {
      const made = (await (await call(s, 'POST', '/api/household', one, { name })).json()) as { id: string; path: string };
      return { id: made.id, cookie: cookieOf(await call(s, 'GET', made.path), 'pb_household') };
    };
    const [tablet, kitchen, hall] = [await device('Tablet'), await device('Kitchen'), await device('Hall')];
    const kept = [...(await every(one)), ...(await every(hall.cookie, ['/api/events', '/api/monitor/feed']))];

    const job = (await (await call(s, 'POST', '/api/containers/sonarr/update', two, {})).json()) as { id: string };
    const mine = [...(await every(two)), await listen(s, `/api/jobs/${job.id}`, two)];
    assert.equal((await call(s, 'POST', '/api/logout', two)).status, 200);
    await allEnd(mine, 'signed out');

    const old = await every(three);
    const db = new DatabaseSync(join(s.dir, 'patchboard.db'));
    const all = JSON.parse(String(db.prepare("select v from kv where k = 'sessions'").get()!.v));
    all[createHash('sha256').update(three.split('=')[1]).digest('hex')].expires = Date.now() - 1;
    db.prepare("update kv set v = ? where k = 'sessions'").run(JSON.stringify(all));
    db.close();

    const tabletLines = await every(tablet.cookie, ['/api/events', '/api/monitor/feed']);
    assert.equal((await call(s, 'DELETE', `/api/household/${tablet.id}`, one)).status, 200);
    await allEnd([...tabletLines, ...old], 'device removed, session run out');

    const kitchenLines = await every(kitchen.cookie, ['/api/events', '/api/monitor/feed']);
    assert.equal((await call(s, 'POST', `/api/household/${kitchen.id}/link`, one)).status, 200);
    await allEnd(kitchenLines, 'new link');

    assert.deepEqual(kept.filter((k) => k.closed).map((k) => k.path), [], 'everyone else keeps theirs');
    for (const k of kept) k.leave();
  });
});

test('read-only mode lets someone signed in remove a household device, and changes nothing else about one', async () => {
  const dir = folder();
  let [admin, tablet, hall] = ['', '', ''];
  let [tabletId, hallId, panel, link] = ['', '', '', ''];
  await run(dir, { PATCHBOARD_PASSWORD: PASSWORD }, async (s) => {
    admin = await signIn(s, PASSWORD);
    const add = async (name: string) => (await (await call(s, 'POST', '/api/household', admin, { name })).json()) as { id: string; path: string; panel: string };
    const [a, b] = [await add('Tablet'), await add('Hall')];
    [tabletId, hallId, panel, link] = [a.id, b.id, a.panel, a.path];
    tablet = cookieOf(await call(s, 'GET', a.path), 'pb_household');
    hall = cookieOf(await call(s, 'GET', b.path), 'pb_household');
  });
  await run(dir, { PATCHBOARD_PASSWORD: PASSWORD, READ_ONLY: '1' }, async (s) => {
    const status = async (method: string, path: string, cookie: string, body?: unknown) => (await call(s, method, path, cookie, body)).status;
    const lines = [await listen(s, '/api/events', tablet)];
    const kept = await listen(s, '/api/events', hall);
    assert.equal(await status('GET', panel, ''), 200);
    // Not without the header, not signed out, not by a device, itself included.
    assert.equal((await fetch(`${s.base}/api/household/${tabletId}`, { method: 'DELETE', headers: { Cookie: admin } })).status, 403);
    assert.equal(await status('DELETE', `/api/household/${tabletId}`, ''), 401);
    for (const cookie of [tablet, hall]) assert.equal(await status('DELETE', `/api/household/${tabletId}`, cookie), 403);
    for (const [method, path] of [['POST', '/api/household'], ['PUT', `/api/household/${tabletId}`], ['POST', `/api/household/${tabletId}/link`], ['POST', `/api/household/${tabletId}/panel`], ['DELETE', '/api/household'], ['DELETE', `/api/household/${tabletId}/`], ['DELETE', `/api/household/${tabletId}/link`], ['POST', `/api/household/${tabletId}`], ['DELETE', '/api/boards/home']] as const) {
      assert.equal(await status(method, path, admin, { name: 'Changed' }), 403, `${method} ${path}`);
    }
    assert.equal(await status('DELETE', `/api/household/${tabletId}`, admin), 200);
    await allEnd(lines, 'removed');
    for (const path of ['/api/snapshot', '/api/events', '/api/boards/home']) assert.equal(await status('GET', path, tablet), 401, path);
    assert.equal(await status('GET', link, ''), 404, 'its link');
    assert.equal(await status('GET', panel, ''), 404, 'its panel address');
    assert.equal(kept.closed, false);
    kept.leave();
    const left = (await (await call(s, 'GET', '/api/household', admin)).json()) as { id: string; name: string }[];
    assert.deepEqual(left.map((d) => [d.id, d.name]), [[hallId, 'Hall']]);
    assert.match(await (await call(s, 'GET', '/api/audit', admin)).text(), /household\.remove/);
  });
  // With sign-in off nobody is known to be the administrator.
  await run(dir, { AUTH: 'none', READ_ONLY: '1' }, async (s) => assert.equal((await call(s, 'DELETE', `/api/household/${hallId}`)).status, 403));
});

test('behind a sign-in proxy, a removed or replaced household link never turns into the person the proxy names', async () => {
  await run(folder(), { AUTH: 'forward' }, async (s) => {
    const as = (method: string, path: string, cookie = '', body?: unknown) =>
      fetch(s.base + path, { method, redirect: 'manual', headers: { 'X-Patchboard': 'action', 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json', 'Remote-User': 'sam', Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
    const add = async (name: string) => (await (await as('POST', '/api/household', '', { name })).json()) as { id: string; path: string };
    const [lost, hall] = [await add('Tablet'), await add('Hall')];
    const tablet = cookieOf(await as('GET', lost.path), 'pb_household');
    const old = cookieOf(await as('GET', hall.path), 'pb_household');
    assert.equal((await as('GET', '/api/snapshot', tablet)).status, 200);
    assert.equal((await as('DELETE', `/api/household/${lost.id}`)).status, 200);
    const next = (await (await as('POST', `/api/household/${hall.id}/link`)).json()) as { path: string };
    for (const cookie of [tablet, old]) {
      for (const path of ['/api/session', '/api/snapshot', '/api/events', '/api/audit', '/api/household']) {
        const res = await as('GET', path, cookie);
        assert.equal(res.status, 401, path);
        assert.equal(res.headers.get('set-cookie'), null, 'it keeps the cookie that tells it apart');
      }
      assert.equal((await as('POST', '/api/household', cookie, { name: 'Another' })).status, 401);
    }
    // A new link brings it back as a household device, and sam's own browser never noticed.
    assert.equal((await as('GET', '/api/snapshot', cookieOf(await as('GET', next.path, old), 'pb_household'))).status, 200);
    assert.equal((await as('GET', '/api/audit')).status, 200);
  });
});

test('a password left in the environment does not keep its sessions, or hide a list, once OIDC signs people in', async () => {
  const dir = folder();
  let cookie = '';
  await run(dir, { PATCHBOARD_PASSWORD: PASSWORD }, async (s) => void (cookie = await signIn(s, PASSWORD)));
  const oidc = { AUTH: 'oidc', PATCHBOARD_PASSWORD: PASSWORD, OIDC_ISSUER: 'http://127.0.0.1:9', OIDC_CLIENT_ID: 'x', OIDC_CLIENT_SECRET: 'x', OIDC_REDIRECT_URL: 'http://localhost/api/oidc/callback' };
  assert.match(await run(dir, { ...oidc, OIDC_ALLOWED: 'user:sam' }, async (s) => assert.equal(await works(s, cookie), 401)), /every browser signed in before/);
  assert.match(await run(dir, { ...oidc, OIDC_ALLOWED: 'user:alex' }, async () => {}), /every browser signed in before/, 'the list is watched');
  assert.doesNotMatch(await run(dir, { ...oidc, OIDC_ALLOWED: 'user:alex' }, async () => {}), /every browser signed in before/);
});

test("a camera's live picture ends when its browser signs out", async () => {
  const frigate = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'multipart/x-mixed-replace;boundary=frame' });
    const t = setInterval(() => res.write('--frame\r\n\r\nJPEG\r\n'), 20);
    res.once('close', () => clearInterval(t));
  });
  await new Promise<void>((r) => frigate.listen(0, '127.0.0.1', r));
  try {
    await run(folder(), { PATCHBOARD_PASSWORD: PASSWORD, FRIGATE_URL: `http://127.0.0.1:${(frigate.address() as AddressInfo).port}` }, async (s) => {
      const [one, two] = [await signIn(s, PASSWORD), await signIn(s, PASSWORD)];
      const [mine, theirs] = [await listen(s, '/api/live/frigate?camera=porch', one), await listen(s, '/api/live/frigate?camera=porch', two)];
      await call(s, 'POST', '/api/logout', one);
      await allEnd([mine], 'signed out');
      assert.equal(theirs.closed, false, 'the other viewer keeps it');
      theirs.leave();
      // Asked for the headers alone, a stream is not opened, so it takes no place.
      for (const path of ['/api/live/frigate?camera=porch', '/api/events', '/api/monitor/feed', '/api/logs/x']) for (let i = 0; i < 4; i++) assert.equal((await call(s, 'HEAD', path, two)).status, 200, path);
      (await listen(s, '/api/live/frigate?camera=porch', two)).leave();
    });
  } finally {
    frigate.closeAllConnections();
    frigate.close();
  }
});

test('turning sign-in on or changing the password in Settings ends open streams, and whoever did it stays signed in', async () => {
  const dir = folder();
  let mine = '';
  await run(dir, {}, async (s) => {
    const before = [await listen(s, '/api/events', '')];
    const on = await call(s, 'PUT', '/api/auth/settings', '', { mode: 'password', password: PASSWORD });
    assert.equal(on.status, 200);
    await allEnd(before, 'sign-in turned on');
    const other = await signIn(s, PASSWORD);
    const theirs = [await listen(s, '/api/events', other)];
    const changed = await call(s, 'PUT', '/api/auth/settings', cookieOf(on, 'pb_session'), { mode: 'password', password: OTHER, current: PASSWORD });
    assert.equal(changed.status, 200);
    await allEnd(theirs, 'password changed');
    mine = cookieOf(changed, 'pb_session');
    assert.equal(await works(s, mine), 200);
    assert.equal(await works(s, other), 401);
  });
  const log = await run(dir, {}, async (s) => assert.equal(await works(s, mine), 200, 'and across a restart'));
  assert.doesNotMatch(log, /every browser signed in before/);
});

test('a password or provider changed in the environment signs every browser out, and only then', async () => {
  const dir = folder();
  let cookie = '';
  let device = '';
  await run(dir, { PATCHBOARD_PASSWORD: PASSWORD }, async (s) => {
    cookie = await signIn(s, PASSWORD);
    const made = (await (await call(s, 'POST', '/api/household', cookie, { name: 'Hall' })).json()) as { path: string };
    device = cookieOf(await call(s, 'GET', made.path), 'pb_household');
  });
  // As 1.35.0 left it: sessions, and nothing noted about the sign-in.
  const db = new DatabaseSync(join(dir, 'patchboard.db'));
  assert.ok(!JSON.stringify(db.prepare("select v from kv where k = 'sign-in-mark'").get()).includes(PASSWORD), 'the note is not the password');
  db.prepare("delete from kv where k = 'sign-in-mark'").run();
  db.close();
  await run(dir, { PATCHBOARD_PASSWORD: PASSWORD }, async (s) => assert.equal(await works(s, cookie), 200, 'the first start after upgrading signs nobody out'));
  await run(dir, { PATCHBOARD_PASSWORD: PASSWORD }, async (s) => assert.equal(await works(s, cookie), 200, 'the same password'));
  const log = await run(dir, { PATCHBOARD_PASSWORD: OTHER }, async (s) => {
    assert.equal(await works(s, cookie), 401, 'another password');
    assert.equal((await call(s, 'GET', '/api/snapshot', device)).status, 200, 'a household device stays');
    cookie = await signIn(s, OTHER);
  });
  assert.match(log, /every browser signed in before/);
  const oidc = { AUTH: 'oidc', OIDC_ISSUER: 'http://127.0.0.1:9', OIDC_CLIENT_ID: 'x', OIDC_CLIENT_SECRET: 'x', OIDC_REDIRECT_URL: 'http://localhost/api/oidc/callback', OIDC_ALLOWED: 'user:x' };
  await run(dir, oidc, async (s) => assert.equal(await works(s, cookie), 401, 'a provider instead'));
  const slash = await run(dir, { ...oidc, OIDC_ISSUER: 'http://127.0.0.1:9/' }, async () => {});
  assert.doesNotMatch(slash, /every browser signed in before/, 'the same provider written with a slash');
});

test('changing who OIDC_ALLOWED lets in signs every browser out, and writing the same list another way does not', async () => {
  const dir = folder();
  const oidc = (OIDC_ALLOWED: string) => ({ AUTH: 'oidc', OIDC_ISSUER: 'http://127.0.0.1:9', OIDC_CLIENT_ID: 'x', OIDC_CLIENT_SECRET: 'x', OIDC_REDIRECT_URL: 'http://localhost/api/oidc/callback', OIDC_ALLOWED });
  const cookie = 'pb_session=a-synthetic-session';
  const change = (fn: (db: DatabaseSync) => void) => {
    const db = new DatabaseSync(join(dir, 'patchboard.db'));
    fn(db);
    db.close();
  };
  const session = () => change((db) => db.prepare("insert or replace into kv (k, v) values ('sessions', ?)").run(JSON.stringify({ [createHash('sha256').update('a-synthetic-session').digest('hex')]: { user: 'sam@example.org', expires: Date.now() + 3_600_000 } })));
  const start = async (allowed: string, status: number, why: string) => assert.equal(await run(dir, oidc(allowed), async (s) => assert.equal(await works(s, cookie), status, why)).then((log) => /every browser signed in before/.test(log)), status === 401, why);
  await run(dir, oidc('email:sam@example.org,group:family'), async () => {});
  session();
  await start('email:sam@example.org,group:family', 200, 'a restart');
  await start(' group:Family, SAM@example.org ,', 200, 'another order and spelling');
  // As an edge image left it before the list was part of the note.
  change((db) => {
    const { v } = db.prepare("select v from kv where k = 'sign-in-mark'").get() as { v: string };
    assert.doesNotMatch(v, /sam|family/, 'the note names nobody');
    db.prepare("update kv set v = ? where k = 'sign-in-mark'").run(JSON.stringify(String(JSON.parse(v)).split(':').slice(0, 2).join(':')));
  });
  await start('email:sam@example.org,group:family', 200, 'the first start after that upgrade');
  await start('email:alex@example.org', 401, 'another list');
  session();
  await start('', 401, 'no list');
  session();
  await start('email:sam@example.org', 401, 'a list where there was none');
  session();
  await start('email:sam@example.org', 200, 'a new session under the new list');
});

test('a session does not come back with its password after sign-in was off or left to a proxy', async () => {
  const dir = folder();
  let cookie = '';
  await run(dir, { PATCHBOARD_PASSWORD: PASSWORD }, async (s) => void (cookie = await signIn(s, PASSWORD)));
  await run(dir, { AUTH: 'none' }, async () => {});
  await run(dir, { PATCHBOARD_PASSWORD: PASSWORD }, async (s) => {
    assert.equal(await works(s, cookie), 401);
    cookie = await signIn(s, PASSWORD);
  });
  await run(dir, { AUTH: 'forward' }, async () => {});
  await run(dir, { PATCHBOARD_PASSWORD: PASSWORD }, async (s) => assert.equal(await works(s, cookie), 401));
});
