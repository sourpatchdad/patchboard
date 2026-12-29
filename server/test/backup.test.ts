import { strict as assert } from 'node:assert';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { cleanVars, type RunningServer, ServerStopped, startServer } from '../../scripts/start-server.ts';

// A backup made by one server and restored into another, both real ones on
// folders of their own: every board, key, device and picture has to be there,
// and a server that doesn't come up on the restored data has to come back as
// it was.

const PASSWORD = 'a synthetic sign-in passphrase';
const OTHER = 'another synthetic sign-in one';
const PASS = 'a synthetic backup passphrase';
const SECRET = 'synthetic-secret-value-1234';
const ALL = { 'X-Patchboard': 'action', 'Content-Type': 'application/json' };

const folders: string[] = [];
const running = new Set<RunningServer>();
after(async () => {
  for (const s of running) await s.stop('SIGKILL');
  for (const d of folders) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});
const folder = () => {
  const d = mkdtempSync(join(tmpdir(), 'pb-backup-'));
  folders.push(d);
  return d;
};
async function start(dir: string, vars: Record<string, string> = {}): Promise<RunningServer> {
  const s = await startServer({ dir, only: cleanVars(), vars });
  running.add(s);
  return s;
}
const stop = async (s: RunningServer) => (running.delete(s), s.stop());

interface Asked {
  status: number;
  body: Record<string, unknown>;
  cookie: string;
}
async function ask(s: RunningServer, route: string, body?: unknown, cookie = '', headers: Record<string, string> = ALL): Promise<Asked> {
  const [method, path] = route.split(' ');
  const r = await fetch(s.base + path, { method, headers: { ...headers, ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body), redirect: 'manual' });
  const text = await r.text();
  return { status: r.status, body: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : { text }, cookie: r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') };
}
const ok = (a: Asked): Asked => (assert.equal(a.status, 200, JSON.stringify(a.body)), a);
const setPassword = async (s: RunningServer, password: string) => ok(await ask(s, 'PUT /api/auth/settings', { mode: 'password', password })).cookie;
const signIn = async (s: RunningServer, password: string) => ask(s, 'POST /api/login', { password });

async function backup(s: RunningServer, cookie: string, current?: string): Promise<Buffer> {
  const r = await fetch(`${s.base}/api/backup`, { method: 'POST', headers: { ...ALL, cookie }, body: JSON.stringify({ passphrase: PASS, current }) });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition') ?? '', /patchboard-backup-[\d-]+\.patchboard/);
  return Buffer.from(await r.arrayBuffer());
}
async function open(s: RunningServer, file: Buffer, cookie = '') {
  const up = ok(await ask(s, 'POST /api/backup/upload', file, cookie, { 'X-Patchboard': 'action', 'Content-Type': 'application/octet-stream' }));
  return ok(await ask(s, 'POST /api/backup/open', { id: up.body.id, passphrase: PASS }, cookie)).body;
}
/** Restore, and wait for the server to stop itself the way Docker starts it again after. */
async function restore(s: RunningServer, id: unknown, cookie = '', current?: string): Promise<void> {
  const gone = new Promise<number | null>((r) => s.child.once('close', r));
  ok(await ask(s, 'POST /api/backup/restore', { id, current }, cookie));
  assert.equal(await gone, 75);
  running.delete(s);
}
function rows(dir: string, key: string): unknown {
  const db = new DatabaseSync(join(dir, 'patchboard.db'), { readOnly: true });
  try {
    const r = db.prepare('select v from kv where k = ?').get(key);
    return r ? JSON.parse(String(r.v)) : undefined;
  } finally {
    db.close();
  }
}

const png = (n: number): string => {
  const b = Buffer.alloc(40);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(n, 16);
  b.writeUInt32BE(n, 20);
  return `data:image/png;base64,${b.toString('base64')}`;
};
// A JPEG as far as its parts go, with a place in the second.
const jpeg = (where = '') => Buffer.concat([Buffer.from('ffd8', 'hex'), ...(where ? [Buffer.from([0xff, 0xe1, 0, where.length + 2]), Buffer.from(where)] : []), Buffer.from('ffc0000b080028003c01011100ffda0008010100003f00010203ffd9', 'hex')]);
let picture = '';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><title>made up</title></svg>';
const BOARD = {
  version: 1,
  name: 'Kitchen',
  columns: 3,
  widgets: [{ id: 'notes', type: 'notes', size: 'm' }],
  narrow: { 2: [{ id: 'notes', span: 2 }] },
};

const source = folder();
let file: Buffer;
let icon = '';
let keyText = '';
let device = '';

test('a server with everything on it makes a backup, and only for who may', async () => {
  const s = await start(source);
  ok(await ask(s, 'GET /api/backup'));
  const off = await ask(s, 'POST /api/backup', { passphrase: PASS });
  assert.equal(off.status, 403, 'not while anybody could ask');
  assert.match(String(off.body.error), /Turn sign-in on first/);

  const me = await setPassword(s, PASSWORD);
  const put = async (route: string, body: unknown, headers?: Record<string, string>) => ok(await ask(s, route, body, me, headers)).body;
  await put('PUT /api/secrets/SYNTHETIC', { value: SECRET });
  icon = String((await put('POST /api/icons', Buffer.from(SVG), { 'X-Patchboard': 'action', 'Content-Type': 'image/svg+xml' })).icon);
  const sizes = Object.fromEntries([64, 180, 192, 512].map((n) => [n, png(n)]));
  await put('PUT /api/app-icon', { color: sizes, mono: sizes });
  picture = String((await put('POST /api/pictures', jpeg(), { 'X-Patchboard': 'action', 'Content-Type': 'image/jpeg' })).file);
  // Put there past the server, as a hostile backup would have it: under a picture's name, with a place in it, and one that is no picture.
  writeFileSync(join(source, 'pictures', `${'a'.repeat(32)}.jpg`), jpeg('GPS 41.8781'));
  writeFileSync(join(source, 'pictures', `${'b'.repeat(32)}.jpg`), '<script>alert(1)</script>');
  await put('POST /api/boards', BOARD);
  await put('PUT /api/boards/kitchen', { ...BOARD, name: 'Kitchen wall' });
  await put('PUT /api/boards/kitchen', BOARD);
  await put('PUT /api/app-order', { groups: ['Media'], apps: { Media: ['Made up'] }, added: [{ name: 'Made up', group: 'Media', href: 'http://made-up.lan', icon }] });
  await put('PUT /api/setup/integrations/sonarr', { values: { SONARR_URL: 'http://127.0.0.1:9', SONARR_KEY: 'synthetic-sonarr-key' } });
  keyText = String((await put('POST /api/keys', { name: 'Script' })).key);
  const made = await put('POST /api/household', { name: 'Kitchen tablet' });
  const joined = await fetch(s.base + String(made.path), { method: 'POST', redirect: 'manual', headers: { origin: s.base } });
  device = joined.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  assert.match(device, /pb_household=/);

  assert.equal((await ask(s, 'POST /api/backup', { passphrase: PASS, current: PASSWORD })).status, 401, 'not without signing in');
  for (const route of ['GET /api/backup', 'POST /api/backup', 'POST /api/backup/upload', 'POST /api/backup/open', 'POST /api/backup/restore', 'POST /api/backup/previous', 'DELETE /api/backup/previous/x', 'DELETE /api/backup/upload']) {
    const body = route.startsWith('GET') ? undefined : { passphrase: PASS, current: PASSWORD };
    assert.equal((await ask(s, route, body, device)).status, 403, `not for a household device: ${route}`);
    assert.equal((await ask(s, route, body, '', { ...ALL, authorization: `Bearer ${keyText}` })).status, 401, `not for an API key: ${route}`);
    if (body) assert.equal((await ask(s, route, body, me, { 'Content-Type': 'application/json' })).status, 403, `not from another page: ${route}`);
  }
  assert.equal((await ask(s, 'POST /api/backup', { passphrase: PASS, current: 'wrong' }, me)).status, 403, 'not with a wrong password');
  assert.equal((await ask(s, 'POST /api/backup', { passphrase: 'short', current: PASSWORD }, me)).status, 400);

  file = await backup(s, me, PASSWORD);
  for (const text of ['synthetic', 'Kitchen', 'made-up', 'sonarr', keyText]) assert.equal(file.includes(text), false, `${text} doesn't show in it`);
  const info = ok(await ask(s, 'GET /api/backup', undefined, me)).body;
  assert.deepEqual([info.password, info.unreadable, info.refused], [true, 0, undefined]);
  assert.deepEqual(readdirSync(join(source, 'restore')), [], 'the copy it was made from is gone');
  assert.equal(s.log().includes(PASS), false);
  assert.ok((ok(await ask(s, 'GET /api/audit', undefined, me)).body as unknown as { action: string }[]).some((a) => a.action === 'backup.made'));
  await stop(s);
});

test('it restores onto an empty folder, and every board, key, device and picture is there', async () => {
  const dir = folder();
  let s = await start(dir);
  const wrong = ok(await ask(s, 'POST /api/backup/upload', file, '', { 'X-Patchboard': 'action' }));
  assert.equal((await ask(s, 'POST /api/backup/open', { id: wrong.body.id, passphrase: 'not this passphrase' })).status, 403);
  // Restoring needs the check first.
  assert.equal((await ask(s, 'POST /api/backup/restore', { id: wrong.body.id })).status, 409);
  const p = await open(s, file);
  assert.deepEqual([p.boards, p.apps, p.connections, p.secrets, p.icons, p.unreadable, p.signIn], [2, 1, 1, 1, 1, 0, 'backup']);
  assert.deepEqual([p.pictures, p.leftOut], [2, 1]);
  assert.deepEqual([p.devices, p.keys], [['Kitchen tablet'], ['Script']]);
  assert.equal((await ask(s, 'GET /api/boards/kitchen')).status, 404, 'nothing has changed yet');
  await restore(s, p.id);

  s = await start(dir);
  assert.equal((await ask(s, 'GET /api/boards/kitchen')).status, 401, 'the backup brings its sign-in');
  const me = ok(await signIn(s, PASSWORD)).cookie;
  const board = ok(await ask(s, 'GET /api/boards/kitchen', undefined, me)).body.board as typeof BOARD;
  assert.equal(board.name, 'Kitchen');
  assert.deepEqual(board.narrow, BOARD.narrow, "a tablet's own arrangement included");
  const versions = ok(await ask(s, 'GET /api/board-versions/kitchen', undefined, me)).body.versions as { id: number }[];
  assert.ok(versions.length >= 3, `its saved versions too, not ${versions.length}`);
  assert.deepEqual(((ok(await ask(s, 'GET /api/secrets', undefined, me)).body as unknown) as { name: string }[]).map((x) => x.name), ['SYNTHETIC']);
  const sonarr = (ok(await ask(s, 'GET /api/setup/integrations', undefined, me)).body.integrations as { id: string; fields: { name: string; set: boolean; value?: string }[] }[]).find((i) => i.id === 'sonarr')!;
  assert.deepEqual(sonarr.fields.filter((f) => f.set).map((f) => f.name).sort(), ['SONARR_KEY', 'SONARR_URL']);
  assert.equal(ok(await ask(s, `GET ${icon}`, undefined, me)).body.text, SVG);
  assert.equal(existsSync(join(dir, 'app-icon', 'mono-512.png')), true);
  assert.deepEqual(readFileSync(join(dir, 'pictures', picture)), jpeg());
  assert.deepEqual(readFileSync(join(dir, 'pictures', `${'a'.repeat(32)}.jpg`)), jpeg(), 'and nothing in one that a picture has no use for');
  assert.equal(readdirSync(join(dir, 'pictures')).length, 2);
  assert.equal((await ask(s, 'GET /api/v1/status', undefined, '', { authorization: `Bearer ${keyText}` })).status, 200, 'the API key works');
  assert.equal((await ask(s, 'GET /api/boards', undefined, device)).status, 200, 'and so does the household device');
  const info = ok(await ask(s, 'GET /api/backup', undefined, me)).body as { last: { ok: boolean }; previous: { id: string; signInOff?: true }; unreadable: number };
  assert.equal(info.previous.signInOff, true, 'going back would turn sign-in off, and it says so');
  assert.equal(info.last.ok, true);
  assert.equal(info.unreadable, 0, 'every value opens');
  assert.ok((ok(await ask(s, 'GET /api/audit', undefined, me)).body as unknown as { action: string }[]).some((a) => a.action === 'backup.restored'));

  // The key it came with is its own: not the one of the server it was made on.
  assert.notEqual(readFileSync(join(dir, 'secret.key'), 'utf8'), readFileSync(join(source, 'secret.key'), 'utf8'));
  const old = readFileSync(join(source, 'secret.key'), 'utf8').trim();
  assert.equal(file.includes(old), false);

  // What was here before: put back, then deleted.
  const gone = new Promise<number | null>((r) => s.child.once('close', r));
  assert.equal((await ask(s, 'POST /api/backup/previous', { id: info.previous.id, current: 'wrong' }, me)).status, 403);
  ok(await ask(s, 'POST /api/backup/previous', { id: info.previous.id, current: PASSWORD }, me));
  assert.equal(await gone, 75);
  running.delete(s);
  s = await start(dir);
  assert.equal((await ask(s, 'GET /api/boards/kitchen')).status, 404, 'the empty server is back');
  const again = ok(await ask(s, 'GET /api/backup')).body as { previous: { id: string }; last: { kind: string } };
  assert.equal(again.last.kind, 'before');
  assert.equal('signInOff' in again.previous, false, 'and going forward again turns it on');
  ok(await ask(s, `DELETE /api/backup/previous/${again.previous.id}`));
  assert.deepEqual(readdirSync(dir).filter((f) => f.startsWith('before-restore-')), []);
  await stop(s);
});

test('what a restore would refuse as too large is never made', async () => {
  // Icons by the hundred, each of the largest size, and none of them written: a file can be long without holding anything.
  const dir = folder();
  mkdirSync(join(dir, 'icons'));
  for (let i = 0; i < 205; i++) {
    const path = join(dir, 'icons', `${String(i).padStart(16, '0')}.png`);
    writeFileSync(path, '');
    truncateSync(path, 10 * 1024 * 1024);
  }
  const s = await start(dir);
  const me = await setPassword(s, PASSWORD);
  const refused = await ask(s, 'POST /api/backup', { passphrase: PASS, current: PASSWORD }, me);
  assert.equal(refused.status, 413);
  assert.match(String(refused.body.error), /more than the 2 GB a backup can.*Copy the data folder instead/);
  assert.deepEqual(readdirSync(join(dir, 'restore')), [], 'and nothing is left of the try');
  // With room again, the next one is made.
  rmSync(join(dir, 'icons'), { recursive: true });
  assert.ok((await backup(s, me, PASSWORD)).length > 1000);
  await stop(s);
});

test('a restored server that never comes up goes back to what it was', async () => {
  const dir = folder();
  let s = await start(dir);
  const mine = await setPassword(s, OTHER);
  ok(await ask(s, 'POST /api/boards', { ...BOARD, name: 'Mine' }, mine));
  const p = await open(s, file, mine);
  assert.equal((await ask(s, 'POST /api/backup/restore', { id: p.id, current: 'wrong' }, mine)).status, 403);
  await restore(s, p.id, mine, OTHER);
  // An address nobody can listen on: a start that gets past everything but the last step.
  await assert.rejects(startServer({ dir, only: cleanVars(), vars: { LISTEN_HOST: '203.0.113.1' } }), ServerStopped);
  s = await start(dir);
  assert.match(s.log(), /what was here before is back/);
  const me = ok(await signIn(s, OTHER)).cookie;
  ok(await ask(s, 'GET /api/boards/mine', undefined, me));
  assert.equal((await ask(s, 'GET /api/boards/kitchen', undefined, me)).status, 404);
  const info = ok(await ask(s, 'GET /api/backup', undefined, me)).body as { last: { ok: boolean; why: string }; previous?: unknown };
  assert.deepEqual([info.last.ok, info.last.why, info.previous], [false, 'start', undefined]);
  await stop(s);
});

test('a backup without a sign-in never turns this one off, and nobody stays signed in', async () => {
  // Made where the environment holds the password, so the backup has none.
  const from = folder();
  let s = await start(from, { PATCHBOARD_PASSWORD: PASSWORD, WEATHER_LAT: '1', WEATHER_LON: '1' });
  const open1 = await backup(s, ok(await signIn(s, PASSWORD)).cookie, PASSWORD);
  await stop(s);

  const dir = folder();
  s = await start(dir);
  const mine = await setPassword(s, OTHER);
  const p = await open(s, open1, mine);
  assert.equal(p.signIn, 'kept');
  assert.deepEqual(p.outside, ['weather'], 'says what the environment held there');
  await restore(s, p.id, mine, OTHER);
  s = await start(dir);
  assert.equal((await ask(s, 'GET /api/boards', undefined, mine)).status, 401, 'signed out by it');
  ok(await signIn(s, OTHER));
  await stop(s);
});

test('PATCHBOARD_SECRET_KEY here opens what a backup brings, and never travels in one', async () => {
  const dir = folder();
  const vars = { PATCHBOARD_SECRET_KEY: 'a synthetic key from the environment' };
  let s = await start(dir, vars);
  await restore(s, (await open(s, file)).id);
  s = await start(dir, vars);
  const me = ok(await signIn(s, PASSWORD)).cookie;
  assert.equal((ok(await ask(s, 'GET /api/backup', undefined, me)).body as { unreadable: number }).unreadable, 0);
  assert.equal(existsSync(join(dir, 'secret.key')), false, 'no file needed');
  const next = await backup(s, me, PASSWORD);
  await stop(s);

  const plain = folder();
  s = await start(plain);
  await restore(s, (await open(s, next)).id);
  s = await start(plain);
  ok(await signIn(s, PASSWORD));
  assert.equal(readFileSync(join(plain, 'secret.key'), 'utf8').includes('from the environment'), false);
  await stop(s);
  assert.ok(rows(plain, 'secrets'));
});

test('read-only and demo servers refuse, and a stopped upload is cleared at the next start', async () => {
  const dir = folder();
  let s = await start(dir, { READ_ONLY: '1' });
  assert.equal((await ask(s, 'POST /api/backup/upload', file)).status, 403);
  await stop(s);
  s = await start(dir);
  ok(await ask(s, 'POST /api/backup/upload', file));
  assert.ok(statSync(join(dir, 'restore', 'upload')).size > 0);
  await stop(s);
  writeFileSync(join(dir, 'restore', 'left'), 'something');
  s = await start(dir);
  await new Promise((r) => setTimeout(r, 200));
  assert.deepEqual(readdirSync(join(dir, 'restore')), []);
  await stop(s);
  s = await start(folder(), { DEMO: '1' });
  assert.equal((await ask(s, 'POST /api/backup/upload', file)).status, 400);
  await stop(s);
});
