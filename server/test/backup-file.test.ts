import './isolate.ts';
import { strict as assert } from 'node:assert';
import { createCipheriv, createHash, createHmac, scryptSync } from 'node:crypto';
import fs, { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { mock, test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { gzipSync } from 'node:zlib';
import { BackupError, type BackupSource, readHeader, writeBackup } from '../backup-file.ts';
import { dropUpload, openBackup, rebuildDatabase, receiveBackup } from '../backup.ts';
import { config } from '../config.ts';
import { kvGet, kvSet, SCHEMA } from '../db.ts';
import { APP_VERSION } from '../hub.ts';
import { keyOf, seal, sealWith } from '../vault.ts';

// Damaged, cut, hostile and newer files against the reading side: each is
// refused with a sentence and leaves the data folder as it was.

const PASS = 'a synthetic backup passphrase';
const KEY = 'a synthetic key for one backup';
const folder = join(config.dataDir, 'made');
mkdirSync(folder);

/** A database as Patchboard writes it, then whatever `more` does to it. */
function database(more: (db: DatabaseSync) => void = () => {}, kv: Record<string, unknown> = {}): Buffer {
  const path = join(folder, `${Math.random().toString(36).slice(2)}.db`);
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  const put = db.prepare('insert into kv (k, v) values (?, ?)');
  for (const [k, v] of Object.entries({ brand: { name: 'The other server' }, ...kv })) put.run(k, JSON.stringify(v));
  db.prepare('insert into samples (key, at, v) values (?, ?, ?)').run('cpu', 1000, 0.5);
  more(db);
  db.close();
  return readFileSync(path);
}

const source = (name: string, data: Buffer | string): BackupSource => ({ name, size: Buffer.from(data).length, data: Buffer.from(data) });
const plain = (db = database(), ...more: BackupSource[]) => [source('patchboard.db', db), source('secret.key', KEY), ...more];

async function file(files: BackupSource[], { pass = PASS, app = APP_VERSION } = {}): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const p of await writeBackup(files, pass, app)) parts.push(p as Buffer);
  return Buffer.concat(parts);
}

const restore = async (bytes: Buffer, pass = PASS) => {
  const up = await receiveBackup(Readable.from([bytes]), bytes.length);
  return openBackup(up.id, pass);
};

kvSet('brand', { name: 'This server' });
// This server's own key, made on its first use.
seal('anything');
/** Everything in the data folder but the test's own files and an emptied work folder. */
const here = () => JSON.stringify([kvGet('brand'), readdirSync(config.dataDir).filter((f) => f !== 'made' && f !== 'restore' && !f.startsWith('patchboard.db')).sort()]);
const before = here();

async function refused(bytes: Buffer, says: RegExp, pass = PASS): Promise<void> {
  await assert.rejects(restore(bytes, pass), (e: Error) => e instanceof BackupError && says.test(e.message), String(says));
  dropUpload();
  assert.equal(here(), before, 'nothing changed');
  assert.deepEqual(readdirSync(join(config.dataDir, 'restore')), [], 'and nothing is left behind');
}

const DAMAGED = /damaged or isn't whole/;

test('a backup opens with its passphrase and says what it holds', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
  const db = database(undefined, {
    'integration-settings': { SONARR_URL: { value: 'http://sonarr.lan', at: 1 }, SONARR_KEY: { value: sealWith('k', keyOf(KEY)), at: 1 } },
    secrets: { ONE: { value: sealWith('v', keyOf(KEY)), at: 1 }, LOST: { value: seal('from another key'), at: 1 } },
    household: { x: { name: 'Kitchen tablet', hash: 'aa', created: 1 } },
    'api-keys': [{ id: 'a', name: 'Script', hash: 'bb', created: 1 }],
  });
  const p = await restore(await file(plain(db, source('icons/0123456789abcdef.svg', svg), source('icons/0123456789abcdee.png', 'not a picture'))));
  assert.equal(p.name, 'The other server');
  assert.deepEqual([p.connections, p.secrets, p.icons, p.leftOut, p.unreadable], [1, 2, 1, 1, 1]);
  assert.deepEqual([p.devices, p.keys, p.signIn, p.since], [['Kitchen tablet'], ['Script'], 'off', 1000]);
  assert.equal(here(), before, 'checking changes nothing');
  dropUpload();
});

test('a backup is unreadable without its passphrase, and nothing in it shows', async () => {
  const bytes = await file(plain());
  assert.equal(bytes.includes('The other server') || bytes.includes(KEY) || bytes.includes('patchboard.db'), false);
  await refused(bytes, /passphrase doesn't open/, 'another passphrase');
  // Two keyboards can write the same letter two ways.
  const accent = await file(plain(), { pass: 'caf\u00e9 au lait s\u00fcss' });
  assert.equal((await restore(accent, 'cafe\u0301 au lait su\u0308ss')).name, 'The other server');
  dropUpload();
});

test('a changed, cut, swapped or longer file is refused', async () => {
  // Not compressible, so it takes several pieces.
  const noise = createHash('shake256', { outputLength: 300_000 }).update('noise').digest();
  const bytes = await file(plain(database(), source('icons/0123456789abcdef.png', Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), noise]))));
  writeFileSync(join(folder, 'one'), bytes);
  const head = readHeader(join(folder, 'one')).raw.length;
  const piece = 64 * 1024 + 16;
  assert.ok(bytes.length > head + 2 * piece, 'more than two pieces');
  for (const at of [head, head + 100, head + piece, bytes.length - 1]) {
    const bad = Buffer.from(bytes);
    bad[at] ^= 1;
    await refused(bad, DAMAGED);
  }
  // On a piece's edge, inside one, inside the last tag, and nothing but the lines in the clear.
  for (const end of [head + piece, head + 2 * piece, head + 1000, bytes.length - 5, head]) await refused(bytes.subarray(0, end), DAMAGED);
  const swapped = Buffer.concat([bytes.subarray(0, head), bytes.subarray(head + piece, head + 2 * piece), bytes.subarray(head, head + piece), bytes.subarray(head + 2 * piece)]);
  await refused(swapped, DAMAGED);
  await refused(Buffer.concat([bytes, Buffer.from('more')]), DAMAGED);
  // The time it was made is in the clear, and changing it is noticed too.
  await refused(Buffer.from(bytes.toString('latin1').replace(/"made":"2/, '"made":"3'), 'latin1'), DAMAGED);
});

test('a file that is something else, or from a newer Patchboard, is refused before a passphrase', async () => {
  for (const other of ['{"patchboard":"setup"}', 'PK\x03\x04 a zip', '']) await refused(Buffer.from(other), /isn't a Patchboard backup/);
  await refused(await file(plain(), { app: '9.0.0' }), /from a newer Patchboard, 9\.0\.0\. Update this one/);
  await refused(Buffer.from('PATCHBOARD BACKUP\n{"format":2,"app":"9.1.0","kdf":"else"}\n'), /from a newer Patchboard, 9\.1\.0/);
  for (const bad of ['PATCHBOARD BACKUP\n{"format":1}\n', 'PATCHBOARD BACKUP\nno json\n', `PATCHBOARD BACKUP\n${'x'.repeat(5000)}\n`]) await refused(Buffer.from(bad), DAMAGED);
});

/** A file sealed the right way around a list written by hand: whoever knows the passphrase can make one. */
function byHand(list: unknown, body: Buffer = Buffer.alloc(0), app = APP_VERSION): Buffer {
  const salt = Buffer.alloc(16, 7);
  const out = scryptSync(PASS, salt, 64, { N: 65_536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 });
  const check = createHmac('sha256', out.subarray(32)).update('patchboard backup').digest('base64');
  const about = { format: 1, app, made: '2026-12-01T10:00:00.000Z' };
  const raw = Buffer.from(`PATCHBOARD BACKUP\n${JSON.stringify({ ...about, salt: salt.toString('base64'), check })}\n`);
  const inner = gzipSync(Buffer.concat([Buffer.from(`${JSON.stringify({ ...about, files: list })}\n`), body]));
  const pieces: Buffer[] = [];
  for (let n = 0, at = 0; ; n++, at += 65_536) {
    const last = at + 65_536 >= inner.length;
    const iv = Buffer.alloc(12);
    iv.writeUIntBE(n, 2, 6);
    iv[11] = last ? 1 : 0;
    const c = createCipheriv('aes-256-gcm', out.subarray(0, 32), iv);
    c.setAAD(raw);
    pieces.push(Buffer.concat([c.update(inner.subarray(at, at + 65_536)), c.final(), c.getAuthTag()]));
    if (last) return Buffer.concat([raw, ...pieces]);
  }
}

test('a list that names another place, repeats a name or lies about a size writes nothing', async () => {
  const db = database();
  const good = [{ name: 'patchboard.db', size: db.length }, { name: 'secret.key', size: KEY.length }];
  const body = Buffer.concat([db, Buffer.from(KEY)]);
  assert.equal((await restore(byHand(good, body))).name, 'The other server', 'made the right way it opens');
  dropUpload();
  for (const name of ['../evil', '/etc/passwd', 'C:\\evil', 'icons/../../evil', 'icons\\0123456789abcdef.png', 'icons/0123456789abcdef.png\0', 'icons/0123456789abcdef.exe', 'icons/', 'plan.json', 'patchboard.db-wal', 'app-icon/color-65.png', 7, null])
    await refused(byHand([...good, { name, size: 1 }], Buffer.concat([body, Buffer.from('x')])), /doesn't know/);
  assert.equal(existsSync(join(config.dataDir, '..', 'evil')), false);
  for (const list of [
    [...good, good[1]],
    [good[0]],
    [good[1]],
    [good[0], { name: 'secret.key', size: 2000 }],
    [{ name: 'patchboard.db', size: 1e15 }, good[1]],
    [{ name: 'patchboard.db', size: -1 }, good[1]],
    [{ name: 'patchboard.db', size: '5' }, good[1]],
    'nothing',
    Array.from({ length: 20_001 }, () => good[0]),
  ])
    await refused(byHand(list, body), DAMAGED);
  // Fewer bytes than the list says, more of them, and a great many more, squeezed small.
  await refused(byHand(good, body.subarray(0, body.length - 3)), DAMAGED);
  await refused(byHand(good, Buffer.concat([body, Buffer.from('x')])), DAMAGED);
  await refused(byHand(good, Buffer.concat([body, Buffer.alloc(80 * 1024 * 1024)])), DAMAGED);
  // Its lines in the clear say this version, and the sealed ones a newer one.
  await refused(byHand(good, body, '9.0.0'), /newer Patchboard/);
});

test('a refused backup says why, and leaves nothing open or behind', async (t) => {
  const db = database();
  const cut = byHand([{ name: 'patchboard.db', size: db.length }, { name: 'secret.key', size: KEY.length }], Buffer.concat([db, Buffer.from(KEY)]).subarray(0, -3));
  // Windows can't remove a folder while a file in it is open. Here no system can, so this doesn't take luck.
  const { createWriteStream, rmSync: removeNow } = fs;
  const { rm } = fs.promises;
  const files: fs.WriteStream[] = [];
  let stuck = false;
  const held = () => {
    if (stuck || files.some((f) => !f.closed)) throw Object.assign(new Error('Directory not empty: a path'), { code: 'ENOTEMPTY' });
  };
  t.after(() => (mock.restoreAll(), syncBuiltinESMExports()));
  mock.method(fs, 'createWriteStream', (...a: Parameters<typeof createWriteStream>) => (files.push(createWriteStream(...a)), files.at(-1)!));
  mock.method(fs, 'rmSync', (...a: Parameters<typeof removeNow>) => (held(), removeNow(...a)));
  mock.method(fs.promises, 'rm', async (...a: Parameters<typeof rm>) => (held(), rm(...a)));
  const said = mock.method(console, 'error', () => {});
  syncBuiltinESMExports();
  const folders = () => readdirSync(join(config.dataDir, 'restore')).filter((f) => f !== 'upload');

  const up = await receiveBackup(Readable.from([cut]), cut.length);
  await assert.rejects(openBackup(up.id, PASS), DAMAGED);
  assert.ok(files.length > 1, 'its files were being written');
  assert.deepEqual(folders(), []);
  assert.equal(said.mock.callCount(), 0);

  // An upload that breaks off.
  await assert.rejects(receiveBackup(Readable.from((async function* () { yield cut.subarray(0, 10); throw new Error('hung up'); })()), undefined), /hung up/);
  assert.equal(existsSync(join(config.dataDir, 'restore', 'upload')), false);

  // Even when the folder can't be removed, that isn't what the person is told. The next one removes it.
  const again = await receiveBackup(Readable.from([cut]), cut.length);
  stuck = true;
  const open = openBackup(again.id, PASS);
  await assert.rejects(open, DAMAGED);
  assert.ok(said.mock.callCount() > 0);
  assert.doesNotMatch(JSON.stringify(said.mock.calls.map((c) => c.arguments)), /a path/);
  stuck = false;
  dropUpload();
  assert.deepEqual(folders(), []);
});

test('a database that does anything, or is not one, never becomes the live one', async () => {
  const hostile: ((db: DatabaseSync) => void)[] = [
    (db) => db.exec("create trigger t after insert on kv begin delete from kv; end"),
    (db) => db.exec('create view v as select * from kv'),
    (db) => db.exec('create table more (x)'),
    (db) => db.exec('create index more on kv (v)'),
    (db) => db.exec('drop table audit; create view audit as select 1 as id, 2 as at, 3 as who, 4 as action, 5 as target, 6 as detail'),
    (db) => db.exec('drop table samples; create table samples (key text, at integer)'),
    (db) => db.exec("drop table events; create table events (id integer primary key, at integer, kind text, subject text, detail text as (upper(kind)))"),
    (db) => void db.prepare('insert into kv (k, v) values (?, ?)').run('pages', 'not json'),
    (db) => void db.prepare('insert into kv (k, v) values (?, ?)').run('secrets', '{"A":null}'),
    (db) => void db.prepare('insert into kv (k, v) values (?, ?)').run('integration-settings', '{"A":{"value":5}}'),
    (db) => void db.prepare('insert into kv (k, v) values (?, ?)').run('household', '[1]'),
    (db) => void db.prepare('insert into kv (k, v) values (?, ?)').run('pages', new Uint8Array([1, 2, 3])),
  ];
  for (const more of hostile) await refused(await file(plain(database(more))), DAMAGED);
  await refused(await file(plain(Buffer.from('SQLite format 3\0 and then nothing'))), DAMAGED);
  await refused(await file(plain(Buffer.alloc(8192, 3))), DAMAGED);
  const torn = database((db) => {
    const put = db.prepare('insert into kv (k, v) values (?, ?)');
    for (let i = 0; i < 400; i++) put.run(`note-${i}`, JSON.stringify('x'.repeat(200)));
  });
  torn.fill(0xff, 4096 * 6, 4096 * 9);
  await refused(await file(plain(torn)), DAMAGED);
});

test('a backup from before boards kept versions still opens', async () => {
  const p = await restore(await file(plain(database((db) => db.exec('drop table board_versions')))));
  assert.equal(p.boards, 1);
  dropUpload();
  await refused(await file(plain(database((db) => db.exec('drop table board_versions; create table board_versions (id integer primary key, board text)')))), DAMAGED);
});

test('every table comes back from a backup, with all of its columns', () => {
  // A table a restore leaves behind on purpose is named here, with why. Any
  // other that server/db.ts gains has to be copied in server/backup.ts.
  const LEFT_BEHIND: Record<string, string> = {};
  const [from, to] = [join(folder, 'tables-from.db'), join(folder, 'tables-to.db')];
  const tables = (db: DatabaseSync) => db.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%'").all().map((r) => String(r.name));
  const source = new DatabaseSync(from);
  source.exec(SCHEMA);
  const wrote: Record<string, unknown[]> = {};
  for (const t of tables(source)) {
    const columns = source.prepare(`select name, type from pragma_table_info('${t}')`).all();
    // Words that are also JSON, for the columns that hold some.
    const value = (type: unknown) => (/int/i.test(String(type)) ? 7 : /real/i.test(String(type)) ? 1.5 : '{}');
    source.prepare(`insert into ${t} (${columns.map((c) => c.name).join(', ')}) values (${columns.map(() => '?').join(', ')})`).run(...columns.map((c) => value(c.type)));
    wrote[t] = source.prepare(`select * from ${t}`).all();
  }
  source.close();
  rebuildDatabase(from, to);
  const made = new DatabaseSync(to, { readOnly: true });
  const lost = Object.keys(wrote).filter((t) => !(t in LEFT_BEHIND) && !isDeepStrictEqual(made.prepare(`select * from ${t}`).all(), wrote[t]));
  made.close();
  assert.ok(Object.keys(wrote).length >= 4, 'it looks at the real tables');
  assert.deepEqual(lost, [], 'a restore would lose what these hold: copy them in rebuildDatabase (server/backup.ts), or name them in LEFT_BEHIND');
});

test('a sign-in nobody could use is refused, and who was signed in never comes along', async () => {
  const lost = { AUTH: { value: seal('password'), at: 1 }, PATCHBOARD_PASSWORD_HASH: { value: seal('scrypt$a$b'), at: 1 } };
  await refused(await file(plain(database(undefined, { 'integration-settings': lost }))), /sign-in in this backup can't be read/);
  const half = { AUTH: { value: 'password', at: 1 } };
  await refused(await file(plain(database(undefined, { 'integration-settings': half }))), /sign-in in this backup can't be read/);

  const p = await restore(await file(plain(database(undefined, { sessions: { planted: { user: 'admin', expires: 9e15 } }, 'known-devices': { planted: { at: 9e15, fails: 0, until: 0 } } }))));
  const db = new DatabaseSync(join(config.dataDir, 'restore', `staged-${p.id}`, 'patchboard.db'), { readOnly: true });
  assert.deepEqual(db.prepare("select k from kv where k in ('sessions', 'known-devices')").all(), []);
  db.close();
  dropUpload();
});

test('a file that arrives short is said to be, and one past the limit is not read', async () => {
  const bytes = await file(plain());
  await assert.rejects(receiveBackup(Readable.from([bytes.subarray(0, 500)]), bytes.length), /didn't arrive whole/);
  await assert.rejects(receiveBackup(Readable.from([bytes]), 2 * 1024 ** 3), (e: BackupError) => e.status === 413);
  assert.deepEqual(readdirSync(join(config.dataDir, 'restore')), []);
});
