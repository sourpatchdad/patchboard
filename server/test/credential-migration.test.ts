import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

// The server's own start on data an older Patchboard left: settings, saved
// keys and Trakt's sign-in in plain text. Each start seals what wants it,
// once, keeps what no key opens, and a backup taken after still restores.
// Every value here is synthetic, and the vault's format is reimplemented so
// the check doesn't lean on the code it checks.

const KEY_TEXT = randomBytes(32).toString('base64');
const SETTINGS = { SONARR_URL: 'http://sonarr.test:8989', SONARR_KEY: 'synthetic-sonarr-key' };
const SECRET = 'synthetic-secret-value';
const TRAKT = { access: 'synthetic-trakt-access', refresh: 'synthetic-trakt-refresh', expiresAt: Date.now() + 5 * 86_400_000, user: 'synthetic-user' };
const PASSWORD = 'a synthetic migration passphrase';

const digest = (s: string) => createHash('sha256').update(s.trim()).digest();
function sealWith(keyText: string, plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', digest(keyText), iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return 'enc1:' + [iv, c.getAuthTag(), body].map((b) => b.toString('base64')).join('.');
}
function openWith(keyText: string, stored: string): string {
  assert.ok(stored.startsWith('enc1:'), 'sealed');
  const [iv, tag, body] = stored.slice(5).split('.').map((s) => Buffer.from(s, 'base64'));
  const d = createDecipheriv('aes-256-gcm', digest(keyText), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString('utf8');
}

/** A data folder as an older Patchboard left it: everything in plain text, and a secret.key. */
function olderInstall(opts: { signIn?: boolean; noKey?: boolean } = {}): string {
  const dir = made(mkdtempSync(join(tmpdir(), 'pb-migrate-')));
  if (!opts.noKey) writeFileSync(join(dir, 'secret.key'), KEY_TEXT, { mode: 0o600 });
  const db = new DatabaseSync(join(dir, 'patchboard.db'));
  db.exec('create table if not exists kv (k text primary key, v text not null)');
  const settings: Record<string, { value: string; at: number }> = Object.fromEntries(Object.entries(SETTINGS).map(([k, v]) => [k, { value: v, at: 1 }]));
  if (opts.signIn) {
    const salt = randomBytes(16);
    settings.AUTH = { value: sealWith(KEY_TEXT, 'password'), at: 1 };
    settings.PATCHBOARD_PASSWORD_HASH = { value: sealWith(KEY_TEXT, `scrypt$${salt.toString('base64url')}$${scryptSync(PASSWORD, salt, 32).toString('base64url')}`), at: 1 };
  }
  const put = db.prepare('insert into kv (k, v) values (?, ?)');
  put.run('integration-settings', JSON.stringify(settings));
  put.run('secrets', JSON.stringify({ SYNTHETIC_TOKEN: { value: SECRET, at: 1 } }));
  put.run('trakt-tokens', JSON.stringify(TRAKT));
  db.close();
  return dir;
}

type Kv = Record<string, string>;
function kv(dir: string): Kv {
  const db = new DatabaseSync(join(dir, 'patchboard.db'));
  const out: Kv = {};
  for (const r of db.prepare("select k, v from kv where k in ('integration-settings', 'secrets', 'trakt-tokens')").all() as { k: string; v: string }[]) out[r.k] = r.v;
  db.close();
  return out;
}

/** Every saved credential, opened with this key; throws if one doesn't open. */
function openAll(rows: Kv, keyText: string) {
  const settings = JSON.parse(rows['integration-settings']) as Record<string, { value: string }>;
  const secrets = JSON.parse(rows.secrets) as Record<string, { value: string }>;
  const trakt = JSON.parse(rows['trakt-tokens']) as typeof TRAKT;
  return {
    settings: Object.fromEntries(Object.entries(settings).filter(([k]) => k in SETTINGS).map(([k, v]) => [k, openWith(keyText, v.value)])),
    secret: openWith(keyText, secrets.SYNTHETIC_TOKEN.value),
    trakt: { access: openWith(keyText, trakt.access), refresh: openWith(keyText, trakt.refresh), expiresAt: trakt.expiresAt, user: trakt.user },
  };
}

async function start(dir: string, extra: Record<string, string> = {}, then?: (base: string) => Promise<void>): Promise<{ result: number | 'up'; log: string }> {
  const port = 3310 + Math.floor(Math.random() * 15);
  const env: Record<string, string | undefined> = { ...baseEnv(), DATA_DIR: dir, PORT: String(port), ...extra };
  for (const k of ['AUTH', 'PATCHBOARD_PASSWORD', 'PATCHBOARD_SECRET_KEY', 'REPLACE_LOST_SIGN_IN', 'DEMO', 'TRAKT_CLIENT_ID', 'TRAKT_ACCESS_TOKEN']) if (!(k in extra)) delete env[k];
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

const noSyntheticValues = (log: string) => {
  for (const v of [...Object.values(SETTINGS), SECRET, TRAKT.access, TRAKT.refresh, PASSWORD, KEY_TEXT]) assert.ok(!log.includes(v), 'no saved value in the log');
};

test('an upgrade seals settings, saved keys and Trakt once, with the same values, and a restart writes nothing', async () => {
  const dir = olderInstall();
  const r = await start(dir);
  assert.equal(r.result, 'up');
  assert.match(r.log, /trakt: sealed/);
  assert.match(r.log, /keys: sealed 1 saved key/);
  noSyntheticValues(r.log);
  const after = kv(dir);
  for (const v of Object.values(after)) for (const plain of [SECRET, TRAKT.access, TRAKT.refresh, SETTINGS.SONARR_KEY]) assert.ok(!v.includes(plain), 'nothing left in plain text');
  assert.deepEqual(openAll(after, KEY_TEXT), { settings: SETTINGS, secret: SECRET, trakt: TRAKT }, 'the same values, so nobody reconnects');

  const again = await start(dir);
  assert.equal(again.result, 'up');
  assert.doesNotMatch(again.log, /sealed/);
  assert.deepEqual(kv(dir), after, 'the second start changes nothing');
});

test('a start cut off between stores finishes the rest next time', async () => {
  const dir = olderInstall();
  // As if the first start sealed settings, then stopped before keys and Trakt.
  const db = new DatabaseSync(join(dir, 'patchboard.db'));
  const settings = Object.fromEntries(Object.entries(SETTINGS).map(([k, v]) => [k, { value: sealWith(KEY_TEXT, v), at: 1 }]));
  db.prepare("update kv set v = ? where k = 'integration-settings'").run(JSON.stringify(settings));
  db.close();
  const r = await start(dir);
  assert.equal(r.result, 'up');
  assert.doesNotMatch(r.log, /settings: sealed/, 'settings were done already');
  assert.match(r.log, /trakt: sealed/);
  assert.deepEqual(openAll(kv(dir), KEY_TEXT), { settings: SETTINGS, secret: SECRET, trakt: TRAKT });
});

test('without the key, or with the wrong one, everything is kept as it is; the key brings it all back', async () => {
  const dir = olderInstall();
  assert.equal((await start(dir)).result, 'up');
  const sealed = kv(dir);
  const keyCopy = join(dir, 'secret.key.copy');
  copyFileSync(join(dir, 'secret.key'), keyCopy);
  rmSync(join(dir, 'secret.key'));

  for (const extra of [{}, { PATCHBOARD_SECRET_KEY: 'a wrong synthetic key' }] as Record<string, string>[]) {
    const r = await start(dir, extra);
    assert.equal(r.result, 'up', 'nothing here decides sign-in, so it starts');
    assert.match(r.log, /trakt: the saved sign-in can't be read/);
    assert.match(r.log, /keys: SYNTHETIC_TOKEN can't be read/);
    noSyntheticValues(r.log);
    assert.deepEqual(kv(dir), sealed, 'kept exactly');
  }

  copyFileSync(keyCopy, join(dir, 'secret.key'));
  const back = await start(dir);
  assert.equal(back.result, 'up');
  assert.doesNotMatch(back.log, /can't be read/);
  assert.deepEqual(openAll(kv(dir), KEY_TEXT), { settings: SETTINGS, secret: SECRET, trakt: TRAKT });
});

test('PATCHBOARD_PASSWORD stands in without the key and keeps Trakt; replacing the sign-in for good still keeps it', async () => {
  const dir = olderInstall({ signIn: true });
  assert.equal((await start(dir)).result, 'up');
  const sealed = kv(dir);
  const keyCopy = join(dir, 'secret.key.copy');
  copyFileSync(join(dir, 'secret.key'), keyCopy);
  rmSync(join(dir, 'secret.key'));

  assert.equal((await start(dir)).result, 1, 'never starts open');
  const stand = await start(dir, { PATCHBOARD_PASSWORD: PASSWORD });
  assert.equal(stand.result, 'up');
  assert.deepEqual(kv(dir), sealed, 'the override changes nothing saved');

  // The key comes back: the override goes, and the saved sign-in and Trakt read again.
  copyFileSync(keyCopy, join(dir, 'secret.key'));
  const back = await start(dir, {}, async (base) => {
    assert.equal((await fetch(`${base}/api/setup`)).status, 401, 'the saved sign-in is back');
  });
  assert.equal(back.result, 'up');
  assert.equal(openAll(kv(dir), KEY_TEXT).trakt.access, TRAKT.access);

  // Gone for good: REPLACE_LOST_SIGN_IN replaces sign-in only. Trakt waits to be connected again.
  rmSync(join(dir, 'secret.key'));
  const replaced = await start(dir, { PATCHBOARD_PASSWORD: PASSWORD, REPLACE_LOST_SIGN_IN: '1' });
  assert.equal(replaced.result, 'up');
  assert.equal(kv(dir)['trakt-tokens'], sealed['trakt-tokens'], 'Trakt kept for the old key');
  assert.equal(kv(dir).secrets, sealed.secrets, 'saved keys kept for the old key');
  const after = await start(dir, {}, async (base) => {
    // Disconnecting still clears the unreadable sign-in.
    const login = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' }, body: JSON.stringify({ password: PASSWORD }) });
    assert.equal(login.status, 200);
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    const off = await fetch(`${base}/api/trakt/disconnect`, { method: 'POST', headers: { cookie, 'X-Patchboard': 'action' } });
    assert.equal(off.status, 200);
  });
  assert.equal(after.result, 'up');
  assert.equal(kv(dir)['trakt-tokens'], 'null', 'disconnected on purpose');
});

test('an older backup back without its key seals nothing, so the original key still opens everything', async () => {
  // Sign-in sealed with the original key; settings, saved keys and Trakt still plain.
  const dir = olderInstall({ signIn: true });
  const keyCopy = join(dir, 'secret.key.copy');
  copyFileSync(join(dir, 'secret.key'), keyCopy);
  rmSync(join(dir, 'secret.key'));
  const before = kv(dir);

  const stand = await start(dir, { PATCHBOARD_PASSWORD: PASSWORD });
  assert.equal(stand.result, 'up');
  noSyntheticValues(stand.log);
  assert.deepEqual(kv(dir), before, 'plain values stay as they were');
  assert.equal(existsSync(join(dir, 'secret.key')), false, 'no new key is written');

  copyFileSync(keyCopy, join(dir, 'secret.key'));
  const back = await start(dir);
  assert.equal(back.result, 'up');
  assert.deepEqual(openAll(kv(dir), KEY_TEXT), { settings: SETTINGS, secret: SECRET, trakt: TRAKT });
});

test('a backup taken after the upgrade restores to a new folder with every value', async () => {
  const dir = olderInstall();
  assert.equal((await start(dir)).result, 'up');
  const restored = made(mkdtempSync(join(tmpdir(), 'pb-migrate-restore-')));
  // docs/BACKUP.md: VACUUM INTO, then copy the database and secret.key.
  const db = new DatabaseSync(join(dir, 'patchboard.db'));
  db.exec(`VACUUM INTO '${join(restored, 'patchboard.db').replace(/'/g, "''")}'`);
  db.close();
  copyFileSync(join(dir, 'secret.key'), join(restored, 'secret.key'));
  const r = await start(restored);
  assert.equal(r.result, 'up');
  assert.doesNotMatch(r.log, /can't be read|sealed/);
  assert.deepEqual(openAll(kv(restored), KEY_TEXT), { settings: SETTINGS, secret: SECRET, trakt: TRAKT });
  assert.equal(readFileSync(join(restored, 'secret.key'), 'utf8'), KEY_TEXT);
});

test('an older install that never had secret.key gets one, and everything opens with it', async () => {
  const dir = olderInstall({ noKey: true });
  const r = await start(dir);
  assert.equal(r.result, 'up');
  noSyntheticValues(r.log);
  const made = readFileSync(join(dir, 'secret.key'), 'utf8');
  assert.ok(made.trim().length >= 32, 'a real key was written');
  assert.equal(existsSync(join(dir, 'secret.key.new')), false, 'nothing half written left behind');
  assert.deepEqual(openAll(kv(dir), made), { settings: SETTINGS, secret: SECRET, trakt: TRAKT });
});

test('with PATCHBOARD_SECRET_KEY and no secret.key, an upgrade seals with the variable and writes no file', async () => {
  const dir = olderInstall({ noKey: true });
  const phrase = 'a synthetic environment key phrase';
  const r = await start(dir, { PATCHBOARD_SECRET_KEY: phrase });
  assert.equal(r.result, 'up');
  noSyntheticValues(r.log);
  assert.equal(existsSync(join(dir, 'secret.key')), false);
  assert.deepEqual(openAll(kv(dir), phrase), { settings: SETTINGS, secret: SECRET, trakt: TRAKT });
});

test('a fresh install writes no secret.key until something is saved', async () => {
  const dir = made(mkdtempSync(join(tmpdir(), 'pb-migrate-fresh-')));
  const r = await start(dir);
  assert.equal(r.result, 'up');
  assert.doesNotMatch(r.log, /sealed|can't be read/);
  assert.equal(existsSync(join(dir, 'secret.key')), false);
});

// Changing PATCHBOARD_SECRET_KEY on an install whose saved values are already
// sealed: a new or mistyped variable moves nothing, and only CHANGE_SECRET_KEY
// moves them.
const NEW_KEY = 'a synthetic replacement key phrase';
async function sealedInstall(): Promise<string> {
  const dir = olderInstall();
  assert.equal((await start(dir)).result, 'up');
  return dir;
}

test('a new or mistyped PATCHBOARD_SECRET_KEY moves nothing, and taking it out brings back the same install', async () => {
  const dir = await sealedInstall();
  const before = kv(dir);
  const typo = await start(dir, { PATCHBOARD_SECRET_KEY: 'a synthetic key with a typo' }, async (base) => {
    const sec = (await (await fetch(`${base}/api/security`)).json()) as { keyNotUsed?: boolean; keys?: string };
    assert.equal(sec.keyNotUsed, true, 'Settings says the variable opens nothing');
    assert.equal(sec.keys, 'file');
  });
  assert.equal(typo.result, 'up');
  assert.match(typo.log, /opens none of the saved values/);
  noSyntheticValues(typo.log);
  assert.deepEqual(kv(dir), before, 'nothing saved changed');
  const back = await start(dir);
  assert.equal(back.result, 'up');
  assert.doesNotMatch(back.log, /sealed|can't be read/);
  assert.deepEqual(openAll(kv(dir), KEY_TEXT), { settings: SETTINGS, secret: SECRET, trakt: TRAKT });
});

test('values an older version left plain are sealed with secret.key, not with a variable that opens nothing', async () => {
  const dir = olderInstall({ signIn: true });
  const r = await start(dir, { PATCHBOARD_SECRET_KEY: 'a synthetic key with a typo' });
  assert.equal(r.result, 'up');
  assert.deepEqual(openAll(kv(dir), KEY_TEXT), { settings: SETTINGS, secret: SECRET, trakt: TRAKT });
});

test('CHANGE_SECRET_KEY moves every value to the new key once; a restart and a backup keep it', async () => {
  const dir = await sealedInstall();
  const moved = await start(dir, { PATCHBOARD_SECRET_KEY: NEW_KEY, CHANGE_SECRET_KEY: '1' });
  assert.equal(moved.result, 'up');
  assert.match(moved.log, /moving saved values/);
  assert.match(moved.log, /every saved value opens with PATCHBOARD_SECRET_KEY now/);
  noSyntheticValues(moved.log);
  assert.deepEqual(openAll(kv(dir), NEW_KEY), { settings: SETTINGS, secret: SECRET, trakt: TRAKT });
  assert.ok(existsSync(join(dir, 'secret.key')), 'secret.key is left for the owner to remove');

  const after = kv(dir);
  const again = await start(dir, { PATCHBOARD_SECRET_KEY: NEW_KEY });
  assert.equal(again.result, 'up');
  assert.deepEqual(kv(dir), after, 'a restart without the flag writes nothing');

  // A backup taken afterwards restores with the variable alone.
  const restored = made(mkdtempSync(join(tmpdir(), 'pb-migrate-rekeyed-')));
  const db = new DatabaseSync(join(dir, 'patchboard.db'));
  db.exec(`VACUUM INTO '${join(restored, 'patchboard.db').replace(/'/g, "''")}'`);
  db.close();
  const r = await start(restored, { PATCHBOARD_SECRET_KEY: NEW_KEY });
  assert.equal(r.result, 'up');
  assert.equal(existsSync(join(restored, 'secret.key')), false);
  assert.deepEqual(openAll(kv(restored), NEW_KEY), { settings: SETTINGS, secret: SECRET, trakt: TRAKT });
});

test('a key change cut off part way finishes on the next start with the new key', async () => {
  const dir = await sealedInstall();
  // As if CHANGE_SECRET_KEY sealed settings with the new key, then stopped.
  const db = new DatabaseSync(join(dir, 'patchboard.db'));
  const settings = Object.fromEntries(Object.entries(SETTINGS).map(([k, v]) => [k, { value: sealWith(NEW_KEY, v), at: 1 }]));
  db.prepare("update kv set v = ? where k = 'integration-settings'").run(JSON.stringify(settings));
  db.close();
  const r = await start(dir, { PATCHBOARD_SECRET_KEY: NEW_KEY });
  assert.equal(r.result, 'up');
  assert.doesNotMatch(r.log, /opens none of the saved values/);
  assert.deepEqual(openAll(kv(dir), NEW_KEY), { settings: SETTINGS, secret: SECRET, trakt: TRAKT });
});

test('with the original configuration back after a change, the old key alone no longer opens; the new key does', async () => {
  const dir = await sealedInstall();
  assert.equal((await start(dir, { PATCHBOARD_SECRET_KEY: NEW_KEY, CHANGE_SECRET_KEY: '1' })).result, 'up');
  const moved = kv(dir);
  // Without the variable, nothing opens: kept as it is, never resealed with secret.key.
  const without = await start(dir);
  assert.equal(without.result, 'up');
  assert.match(without.log, /can't be read/);
  assert.deepEqual(kv(dir), moved, 'nothing written while the key is missing');
  assert.equal((await start(dir, { PATCHBOARD_SECRET_KEY: NEW_KEY })).result, 'up');
  assert.deepEqual(openAll(kv(dir), NEW_KEY), { settings: SETTINGS, secret: SECRET, trakt: TRAKT });
});

test('moving from one variable to another goes through secret.key holding the old value', async () => {
  const dir = olderInstall({ noKey: true });
  assert.equal((await start(dir, { PATCHBOARD_SECRET_KEY: KEY_TEXT })).result, 'up');
  assert.equal(existsSync(join(dir, 'secret.key')), false);
  const sealed = kv(dir);
  // A different variable alone opens nothing and changes nothing.
  assert.equal((await start(dir, { PATCHBOARD_SECRET_KEY: NEW_KEY })).result, 'up');
  assert.deepEqual(kv(dir), sealed);
  writeFileSync(join(dir, 'secret.key'), `${KEY_TEXT}\n`);
  assert.equal((await start(dir, { PATCHBOARD_SECRET_KEY: NEW_KEY, CHANGE_SECRET_KEY: '1' })).result, 'up');
  assert.deepEqual(openAll(kv(dir), NEW_KEY), { settings: SETTINGS, secret: SECRET, trakt: TRAKT });
});
