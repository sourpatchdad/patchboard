import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';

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

// The server's own start, on a database restored without its secret.key:
// what each environment does to the sign-in saved in Settings.

/** Sealed with a key this server doesn't have. */
const foreign = { value: 'enc1:AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA==.AAAA', at: 1 };
const PASSWORD = 'a synthetic recovery passphrase';

function restoredWithoutKey(): string {
  const dir = made(mkdtempSync(join(tmpdir(), 'pb-keyloss-start-')));
  const db = new DatabaseSync(join(dir, 'patchboard.db'));
  db.exec('create table if not exists kv (k text primary key, v text not null)');
  db.prepare('insert into kv (k, v) values (?, ?)').run('integration-settings', JSON.stringify({ AUTH: foreign, PATCHBOARD_PASSWORD_HASH: foreign, SONARR_KEY: foreign }));
  db.close();
  return dir;
}

function saved(dir: string): Record<string, unknown> {
  const db = new DatabaseSync(join(dir, 'patchboard.db'));
  const row = db.prepare("select v from kv where k = 'integration-settings'").get() as { v: string } | undefined;
  db.close();
  return row ? JSON.parse(row.v) : {};
}

/**
 * Every row of every table, by table. A start that refuses must leave this
 * as it was: a table the server creates on opening the database is allowed,
 * as long as nothing is written into it.
 */
function rows(dir: string): Record<string, unknown[]> {
  const db = new DatabaseSync(join(dir, 'patchboard.db'));
  const out: Record<string, unknown[]> = {};
  for (const { name } of db.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name").all() as { name: string }[]) {
    out[name] = db.prepare(`select * from "${name}"`).all().map((r) => JSON.stringify(r)).sort();
  }
  db.close();
  return out;
}

function unchanged(dir: string, before: Record<string, unknown[]>): void {
  const after = rows(dir);
  for (const [t, r] of Object.entries(after)) assert.deepEqual(r, before[t] ?? [], `${t} unchanged`);
  assert.equal(existsSync(join(dir, 'secret.key')), false, 'no new secret.key');
  assert.deepEqual(readdirSync(dir).filter((f) => !/^patchboard\.db(-wal|-shm|-journal)?$/.test(f)), [], 'nothing else in the data folder');
}

/** Start the server; resolves with its exit code if it stops, or 'up' once it answers (and is then stopped). */
async function start(dir: string, extra: Record<string, string>, then?: (base: string) => Promise<void>): Promise<{ result: number | 'up'; log: string }> {
  const port = 3270 + Math.floor(Math.random() * 15);
  const env: Record<string, string | undefined> = { ...baseEnv(), DATA_DIR: dir, PORT: String(port), ...extra };
  for (const k of ['AUTH', 'PATCHBOARD_PASSWORD', 'PATCHBOARD_SECRET_KEY', 'REPLACE_LOST_SIGN_IN', 'DEMO']) if (!(k in extra)) delete env[k];
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.ts'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const exited = new Promise<number>((r) => child.once('exit', (code) => r(code ?? -1)));
  for (let i = 0; i < 150; i++) {
    const done = await Promise.race([exited, new Promise<null>((r) => setTimeout(() => r(null), 100))]);
    if (done !== null) return { result: done, log };
    const up = await fetch(`http://127.0.0.1:${port}/api/session`).then((r) => r.status < 500, () => false);
    if (!up) continue;
    try {
      await then?.(`http://127.0.0.1:${port}`);
    } finally {
      child.kill();
      await exited;
    }
    return { result: 'up', log };
  }
  child.kill();
  throw new Error(`neither started nor stopped: ${log}`);
}

const signIn = async (base: string, password: string) =>
  (await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' }, body: JSON.stringify({ password }) })).status;

test('without the key and without an override it refuses to start, and changes nothing', async () => {
  const dir = restoredWithoutKey();
  const before = rows(dir);
  const r = await start(dir, {});
  assert.equal(r.result, 1);
  assert.match(r.log, /won't start without sign-in/);
  unchanged(dir, before);
});

test('a refused start writes nothing even when other saved values want sealing again', async () => {
  const dir = restoredWithoutKey();
  const db = new DatabaseSync(join(dir, 'patchboard.db'));
  const plain = { AUTH: foreign, PATCHBOARD_PASSWORD_HASH: foreign, SONARR_URL: { value: 'http://sonarr.test:8989', at: 1 } };
  db.prepare("update kv set v = ? where k = 'integration-settings'").run(JSON.stringify(plain));
  db.prepare('insert into kv (k, v) values (?, ?)').run('secrets', JSON.stringify({ SYNTHETIC_KEY: { value: 'synthetic-plain-value', at: 1 } }));
  db.close();
  const before = rows(dir);
  const r = await start(dir, { DEMO: '1' });
  assert.equal(r.result, 1);
  unchanged(dir, before);
});

test('an AUTH Patchboard does not know stops it before anything saved changes, even with REPLACE_LOST_SIGN_IN', async () => {
  const dir = restoredWithoutKey();
  const before = saved(dir);
  const all = rows(dir);
  const r = await start(dir, { AUTH: 'passwrd', PATCHBOARD_PASSWORD: PASSWORD, REPLACE_LOST_SIGN_IN: '1' });
  assert.equal(r.result, 1);
  assert.match(r.log, /isn't a sign-in mode/);
  assert.deepEqual(saved(dir), before);
  unchanged(dir, all);
});

test('PATCHBOARD_PASSWORD stands in while the key is missing; taking it out refuses to start again', async () => {
  const dir = restoredWithoutKey();
  const before = saved(dir);
  const r = await start(dir, { PATCHBOARD_PASSWORD: PASSWORD }, async (base) => {
    assert.equal((await fetch(`${base}/api/setup`)).status, 401, 'asks for sign-in');
    assert.equal(await signIn(base, PASSWORD), 200);
  });
  assert.equal(r.result, 'up');
  for (const k of ['AUTH', 'PATCHBOARD_PASSWORD_HASH', 'SONARR_KEY']) assert.deepEqual((saved(dir) as Record<string, unknown>)[k], foreign, `${k} kept`);
  assert.deepEqual(Object.keys(saved(dir)).sort(), Object.keys(before).sort());
  const again = await start(dir, {});
  assert.equal(again.result, 1, 'never starts open');
});

test('REPLACE_LOST_SIGN_IN needs PATCHBOARD_PASSWORD, and says so', async () => {
  const dir = restoredWithoutKey();
  const before = saved(dir);
  const all = rows(dir);
  const r = await start(dir, { AUTH: 'forward', REPLACE_LOST_SIGN_IN: '1' });
  assert.equal(r.result, 1);
  assert.match(r.log, /needs|isn't set/);
  assert.deepEqual(saved(dir), before);
  unchanged(dir, all);
});

test('REPLACE_LOST_SIGN_IN with PATCHBOARD_PASSWORD hands sign-in back to Settings without a moment open', async () => {
  const dir = restoredWithoutKey();
  const r = await start(dir, { PATCHBOARD_PASSWORD: PASSWORD, REPLACE_LOST_SIGN_IN: '1' }, async (base) => {
    assert.equal((await fetch(`${base}/api/setup`)).status, 401);
  });
  assert.equal(r.result, 'up');
  assert.match(r.log, /now uses PATCHBOARD_PASSWORD/);
  assert.deepEqual((saved(dir) as Record<string, unknown>).SONARR_KEY, foreign, 'other values wait to be set again');
  // Both variables out: Settings' password sign-in, the same password.
  const after = await start(dir, {}, async (base) => {
    assert.equal((await fetch(`${base}/api/setup`)).status, 401, 'still asks for sign-in');
    const login = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' }, body: JSON.stringify({ password: PASSWORD }) });
    assert.equal(login.status, 200, 'the same password signs in');
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    const s = (await (await fetch(`${base}/api/auth/settings`, { headers: { cookie } })).json()) as { mode: string; locked: boolean };
    assert.deepEqual([s.mode, s.locked], ['password', false], 'password sign-in, from Settings');
  });
  assert.equal(after.result, 'up');
});
