// The full backup: making one, and checking and staging one to restore.
//
// Making: SQLite writes a whole copy of the database into a work folder. What
// belongs to this moment (who is signed in, updates under way) comes out of
// the copy, and every sealed value in it is sealed again with a key made for
// this backup alone, which goes along as secret.key. This server's own key
// never leaves it. The files then stream out through server/backup-file.ts.
//
// Restoring: the file is unpacked and checked in the work folder. The database
// in it is only read: its rows go into a new one made from our own schema.
// Nothing live is touched until all of that has worked and a plan is on disk;
// the move itself happens at the next start (server/swap.ts).

import { randomBytes } from 'node:crypto';
import { closeSync, createWriteStream, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { BackupInfo, BackupPreview, BackupUpload } from '../shared/backup.ts';
import { INTEGRATIONS } from '../shared/integrations.ts';
import { compareVersions } from '../shared/version.ts';
import { pngSize } from './appicon.ts';
import { BACKUP_MAX, BackupError, type BackupHeader, type BackupSource, DAMAGED, KINDS, newer, readBackup, readHeader, UNPACKED_MAX, writeBackup } from './backup-file.ts';
import { authLocked, config, envHas } from './config.ts';
import { copyDatabase, kvGet, SCHEMA } from './db.ts';
import { APP_VERSION } from './hub.ts';
import { isPicture } from './icon-store.ts';
import { cleanPicture } from './pictures.ts';
import { unreadableSecrets } from './secrets.ts';
import { unreadableSettings } from './setup.ts';
import { beforeFolders, clean, cleanFailed, fingerprint, LIVE, lastRestore, type Plan, readPlan, signInWasOff, syncDir, tidyWork, WORK, writePlan } from './swap.ts';
import { traktUnreadable } from './trakt-auth.ts';
import { isSealed, keyOf, openWith, sealWith, unsealOr, variableKey } from './vault.ts';

const MB = 1024 * 1024;
/** Room always left on the disk: a full one stops the live database. */
const SPARE = 200 * MB;
/** An upload nobody goes on with is deleted. */
const KEEP_MS = 30 * 60_000;
/** Belongs to one server and one moment: never in a backup, and never taken from one. */
export const NOT_KEPT = ['sessions', 'known-devices', 'sign-in-mark', 'update-jobs', 'hook-turned-away'];

const work = (...parts: string[]) => join(config.dataDir, WORK, ...parts);
const newId = () => Date.now().toString(36) + randomBytes(4).toString('hex');
const makeWork = (name: string): string => {
  mkdirSync(work(), { recursive: true, mode: 0o700 });
  mkdirSync(work(name), { mode: 0o700 });
  return work(name);
};

/** A pipeline that fails is over before its file is closed, and an open file can keep its folder from being removed. */
const closed = (out: Writable): Promise<void> => new Promise((r) => (out.closed ? r() : void out.once('close', () => r())));

/** clean() with a few tries. What stays is removed by the next upload or start. */
const clear = (path: string): Promise<void> => rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(cleanFailed);

const NO_ROOM = "There isn't enough free space in Patchboard's data folder for this. Nothing has changed.";
function room(bytes: number): void {
  const s = statfsSync(config.dataDir);
  if (s.bavail * s.bsize < bytes + SPARE) throw new BackupError(NO_ROOM, 507);
}

/** SQLite's number for an error: 10 is the disk failing, 13 the disk full. */
const sqliteCode = (e: unknown): number => Number((e as { errcode?: unknown } | null)?.errcode ?? 0) & 0xff;
/** A disk that filled up on the way is said the way one found full beforehand is. */
const said = (e: unknown): unknown => ((e as NodeJS.ErrnoException | null)?.code === 'ENOSPC' || sqliteCode(e) === 13 ? new BackupError(NO_ROOM, 507) : e);

// ---------- What every value in the store goes through ----------

/** Every sealed value in a stored row, however deep, replaced by what `to` makes of it. */
function mapSealed(v: unknown, to: (sealed: string) => string): unknown {
  if (typeof v === 'string') return isSealed(v) ? to(v) : v;
  if (Array.isArray(v)) return v.map((x) => mapSealed(x, to));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mapSealed(x, to)]));
  return v;
}

/** Seal every value again. Returns how many `open` couldn't, which stay as they are. */
function resealAll(db: DatabaseSync, open: (sealed: string) => string | null, key: Buffer): number {
  let lost = 0;
  const set = db.prepare('update kv set v = ? where k = ?');
  for (const row of db.prepare(`select k, v from kv where v like '%enc1:%'`).all()) {
    const v = mapSealed(JSON.parse(String(row.v)), (sealed) => {
      const plain = open(sealed);
      if (plain === null) lost++;
      return plain === null ? sealed : sealWith(plain, key);
    });
    set.run(JSON.stringify(v), String(row.k));
  }
  return lost;
}

// ---------- Making one ----------

const unreadable = (): number => unreadableSettings().length + unreadableSecrets().length + (traktUnreadable() ? 1 : 0);

/** Integrations this server takes from the environment, by id. */
const fromEnvironment = (): string[] => INTEGRATIONS.filter((i) => i.env.length && i.env.some(envHas)).map((i) => i.id);

/** One at a time, whichever it is: each needs the disk and a good part of the memory. */
let busy = false;
const start = (): void => {
  if (busy || readPlan()) throw new BackupError('A backup is being made or restored already. Try again when it is done.', 409);
  busy = true;
};
export async function alone<T>(fn: () => T | Promise<T>): Promise<T> {
  start();
  try {
    return await fn();
  } finally {
    busy = false;
  }
}

/** The files besides the database, as they are on disk now. */
function filesIn(folder: string): BackupSource[] {
  const dir = join(config.dataDir, folder);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).sort().flatMap((f) => {
    const name = `${folder}/${f}`;
    const kind = KINDS.find((k) => k.name.test(name));
    const stat = statSync(join(dir, f));
    return kind && stat.isFile() && stat.size <= kind.max ? [{ name, size: stat.size, path: join(dir, f) }] : [];
  });
}

/** A backup as a stream. The work folder goes when the stream ends, however it ends, and until then no other can begin. */
export async function makeBackup(passphrase: string): Promise<Readable> {
  start();
  try {
    return await make(passphrase, () => (busy = false));
  } catch (e) {
    busy = false;
    throw e;
  }
}

async function make(passphrase: string, ended: () => void): Promise<Readable> {
  dropUpload();
  const icons = [...filesIn('icons'), ...filesIn('app-icon'), ...filesIn('pictures')];
  const size = (f: string) => (existsSync(join(config.dataDir, f)) ? statSync(join(config.dataDir, f)).size : 0);
  room(size('patchboard.db') + size('patchboard.db-wal'));
  const dir = makeWork(`make-${newId()}`);
  try {
    const path = join(dir, 'patchboard.db');
    copyDatabase(path);
    const text = randomBytes(32).toString('base64');
    const db = new DatabaseSync(path);
    try {
      // What is taken out is written over, not only forgotten.
      db.exec('pragma secure_delete = on; pragma journal_mode = memory');
      const drop = db.prepare('delete from kv where k = ?');
      for (const k of NOT_KEPT) drop.run(k);
      resealAll(db, (s) => unsealOr(s)?.value ?? null, keyOf(text));
    } finally {
      db.close();
    }
    const files: BackupSource[] = [{ name: 'patchboard.db', size: statSync(path).size, path }, { name: 'secret.key', size: text.length, data: Buffer.from(text) }, ...icons];
    // One that couldn't be restored is worse than none.
    if (files.reduce((n, f) => n + f.size, 0) > UNPACKED_MAX) throw new BackupError(`This server holds more than the ${UNPACKED_MAX / 1024 / MB} GB a backup can. Copy the data folder instead, with Patchboard stopped.`, 413);
    const out = await writeBackup(
      files,
      passphrase,
      APP_VERSION,
      { outside: fromEnvironment() },
    );
    // Someone who stops taking it in, without hanging up, doesn't hold the next one back for good.
    const limit = setTimeout(() => out.destroy(new Error('taking too long')), KEEP_MS).unref();
    out.once('close', () => {
      clearTimeout(limit);
      clean(dir);
      ended();
    });
    return out;
  } catch (e) {
    clean(dir);
    throw said(e);
  }
}

// ---------- Restoring one ----------

let upload: (BackupUpload & { timer: NodeJS.Timeout; opened?: Pick<Plan, 'from' | 'brings' | 'holds'> }) | null = null;

/** Forget the upload and what was unpacked from it. */
export function dropUpload(): void {
  if (upload) clearTimeout(upload.timer);
  upload = null;
  tidyWork();
}

const later = () => {
  const t = setTimeout(() => (busy ? (upload!.timer = later()) : dropUpload()), KEEP_MS);
  t.unref();
  return t;
};

/** Take in a file. Only its first lines are read; `bytes` is what the browser said, when it did. */
export async function receiveBackup(body: Readable, bytes: number | undefined): Promise<BackupUpload> {
  dropUpload();
  const tooBig = () => new BackupError(`A backup can be up to ${BACKUP_MAX / 1024 / MB} GB.`, 413);
  if ((bytes ?? 0) > BACKUP_MAX) throw tooBig();
  room(bytes ?? 0);
  mkdirSync(work(), { recursive: true, mode: 0o700 });
  const file = work('upload');
  let got = 0;
  let checked = MB * 64;
  const out = createWriteStream(file, { mode: 0o600 });
  try {
    await pipeline(
      body,
      async function* (parts) {
        for await (const part of parts) {
          got += (part as Buffer).length;
          if (got > BACKUP_MAX) throw tooBig();
          if (got > checked) (room(0), (checked = got + MB * 64));
          yield part;
        }
      },
      out,
    );
    if (bytes !== undefined && got !== bytes) throw new BackupError("The file didn't arrive whole. Nothing has changed. Try again.");
    const h = readHeader(file);
    refuseNewer(h.app);
    upload = { id: newId(), app: h.app, made: h.made, timer: later() };
    return { id: upload.id, app: h.app, made: h.made };
  } catch (e) {
    await closed(out);
    dropUpload();
    throw said(e);
  }
}

function refuseNewer(app: string): void {
  if (compareVersions(app, APP_VERSION) > 0) throw new BackupError(newer(app));
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const mapOf = (ok: (v: Record<string, unknown>) => boolean) => (v: unknown) => v === null || (isObject(v) && Object.values(v).every((x) => isObject(x) && ok(x)));
/** What the server reads at its start or at the door, and would stop on. Everything else it already reads with care. */
const SHAPES: Record<string, (v: unknown) => boolean> = {
  'integration-settings': mapOf((x) => typeof x.value === 'string'),
  secrets: mapOf((x) => typeof x.value === 'string'),
  household: mapOf((x) => typeof x.name === 'string' && typeof x.hash === 'string' && typeof x.created === 'number'),
  'api-keys': (v) => v === null || Array.isArray(v),
  brand: (v) => v === null || isObject(v),
  pages: (v) => v === null || isObject(v),
};

const COLUMNS = {
  events: ['id', 'at', 'kind', 'subject', 'detail'],
  kv: ['k', 'v'],
  audit: ['id', 'at', 'who', 'action', 'target', 'detail'],
  samples: ['key', 'at', 'v'],
};
/** Tables a backup from an earlier version doesn't have. */
const LATER: Record<string, string[]> = {
  board_versions: ['id', 'board', 'at', 'who', 'what', 'kept', 'data'],
};

/** Copy the rows of a database somebody sent into a new one of ours. It is only read, and refused if it is anything but plain tables. */
export function rebuildDatabase(received: string, to: string): void {
  let from: DatabaseSync | undefined;
  let db: DatabaseSync | undefined;
  try {
    from = new DatabaseSync(received, { readOnly: true });
    from.exec('pragma trusted_schema = off; pragma cell_size_check = on; pragma mmap_size = 0');
    const known = new DatabaseSync(':memory:');
    known.exec(SCHEMA);
    const list = 'select type, name from sqlite_master';
    const ours = new Set(known.prepare(list).all().map((r) => `${String(r.type)} ${String(r.name)}`));
    known.close();
    for (const r of from.prepare('select type, name, sql from sqlite_master').all())
      if (!ours.has(`${String(r.type)} ${String(r.name)}`) || (r.type === 'table' && !/^create table /i.test(String(r.sql)))) throw new BackupError(DAMAGED);
    const missing = new Set<string>();
    for (const [table, columns] of Object.entries({ ...COLUMNS, ...LATER })) {
      const has = from.prepare(`select name, hidden from pragma_table_xinfo('${table}')`).all();
      if (!has.length && table in LATER) {
        missing.add(table);
        continue;
      }
      if (has.some((c) => Number(c.hidden) !== 0) || columns.some((c) => !has.some((h) => h.name === c))) throw new BackupError(DAMAGED);
    }
    if (from.prepare('pragma integrity_check(1)').get()?.integrity_check !== 'ok') throw new BackupError(DAMAGED);

    db = new DatabaseSync(to);
    db.exec('pragma journal_mode = memory');
    db.exec(SCHEMA);
    db.exec('begin');
    const copy = (sql: string, into: string) => {
      const put = db!.prepare(into);
      for (const row of from!.prepare(sql).iterate()) put.run(...(Object.values(row) as (string | number | null)[]));
    };
    copy("select id, at, kind, subject, detail from events where typeof(at) = 'integer' and typeof(kind) = 'text' and typeof(subject) = 'text' and typeof(detail) in ('text', 'null')", 'insert into events (id, at, kind, subject, detail) values (?, ?, ?, ?, ?)');
    copy(
      "select id, at, who, action, target, detail from audit where typeof(at) = 'integer' and typeof(who) = 'text' and typeof(action) = 'text' and typeof(target) = 'text' and typeof(detail) in ('text', 'null')",
      'insert into audit (id, at, who, action, target, detail) values (?, ?, ?, ?, ?, ?)',
    );
    copy("select key, at, v from samples where typeof(key) = 'text' and typeof(at) = 'integer' and typeof(v) in ('real', 'integer')", 'insert into samples (key, at, v) values (?, ?, ?)');
    if (!missing.has('board_versions'))
      copy(
        "select id, board, at, who, what, kept, data from board_versions where typeof(board) = 'text' and typeof(at) = 'integer' and typeof(who) = 'text' and typeof(kept) = 'integer' and typeof(what) = 'text' and json_valid(what) and typeof(data) = 'text' and json_valid(data)",
        'insert into board_versions (id, board, at, who, what, kept, data) values (?, ?, ?, ?, ?, ?, ?)',
      );
    const put = db.prepare('insert into kv (k, v) values (?, ?)');
    for (const { k, v } of from.prepare('select k, v from kv').iterate()) {
      if (typeof k !== 'string' || typeof v !== 'string') throw new BackupError(DAMAGED);
      if (NOT_KEPT.includes(k)) continue;
      const value = JSON.parse(v) as unknown;
      if (Object.hasOwn(SHAPES, k) && !SHAPES[k](value)) throw new BackupError(DAMAGED);
      put.run(k, v);
    }
    db.exec('commit');
  } catch (e) {
    if (e instanceof BackupError) throw e;
    // This server's own disk, not the file.
    if ([10, 13].includes(sqliteCode(e))) throw e;
    // SQLite's or JSON's own words for a file that isn't what it says.
    if (e instanceof SyntaxError || (e as { code?: string }).code === 'ERR_SQLITE_ERROR') throw new BackupError(DAMAGED);
    throw e;
  } finally {
    from?.close();
    db?.close();
  }
}

/** Whether a file is a picture. The server's own icon also has to be the size its name says, and a picture of the person's what would be kept here. */
function pictureAt(name: string, path: string): boolean {
  const b = readFileSync(path);
  if (name.startsWith('pictures/')) {
    // Read as one just added is. It keeps its name, which the widgets go by.
    const p = cleanPicture(b);
    if (p && !p.data.equals(b)) writeFileSync(path, p.data);
    return !!p;
  }
  const size = name.startsWith('app-icon/') ? Number(/-(\d+)\.png$/.exec(name)![1]) : 0;
  return size ? pngSize(b)?.every((n) => n === size) === true : isPicture(b);
}

type Saved = Record<string, { value: string; at: number }>;

/** Unpack, check and rebuild the upload, and say what it would bring. Nothing live changes. */
export async function openBackup(id: string, passphrase: string): Promise<BackupPreview> {
  const up = upload;
  if (!up || up.id !== id) throw new BackupError('That backup is no longer here. Choose the file again.', 409);
  for (const f of readdirSync(work())) if (f.startsWith('staged-') || f.startsWith('open-')) rmSync(work(f), { recursive: true, force: true });
  up.opened = undefined;
  const from = `staged-${id}`;
  // The key it was sealed with, and the database as it came, stay out of what goes live.
  const raw = makeWork(`open-${id}`);
  const staged = makeWork(from);
  try {
    const names: string[] = [];
    let leftOut = 0;
    const h = await readBackup(work('upload'), passphrase, {
      ready: (files) => {
        room(files.reduce((n, f) => n + f.size, 0) + files.find((f) => f.name === 'patchboard.db')!.size);
        for (const dir of ['icons', 'app-icon', 'pictures']) if (files.some((f) => f.name.startsWith(`${dir}/`))) mkdirSync(join(staged, dir));
      },
      write: async (f, bytes) => {
        const to = f.name === 'patchboard.db' || f.name === 'secret.key' ? join(raw, f.name) : join(staged, f.name);
        const out: Writable = createWriteStream(to, { flags: 'wx', mode: 0o600 });
        try {
          await pipeline(bytes, out);
        } finally {
          await closed(out);
        }
        if (!f.name.includes('/')) return;
        if (pictureAt(f.name, to)) names.push(f.name);
        else (leftOut++, rmSync(to));
      },
    });
    refuseNewer(h.app);
    rebuildDatabase(join(raw, 'patchboard.db'), join(staged, 'patchboard.db'));
    const text = readFileSync(join(raw, 'secret.key'), 'utf8').trim();
    if (!text) throw new BackupError(DAMAGED);
    const preview = settle(join(staged, 'patchboard.db'), text, h, { id, icons: names.filter((n) => n.startsWith('icons/')).length, pictures: names.filter((n) => n.startsWith('pictures/')).length, leftOut });
    // With the variable in use here, everything is sealed with that instead, and the file would open nothing.
    if (!variableKey()) writeFileSync(join(staged, 'secret.key'), text, { mode: 0o600 });
    if (upload !== up) throw new BackupError('That backup is no longer here. Choose the file again.', 409);
    const brings = LIVE.filter((name) => existsSync(join(staged, name)));
    const holds = fingerprint(staged);
    if (!holds) throw new Error('what was unpacked could not be read again');
    up.opened = { from: `${WORK}/${from}`, brings, holds };
    return preview;
  } catch (e) {
    await clear(staged);
    throw said(e);
  } finally {
    await clear(raw);
  }
}

/** Fit the rebuilt database to this server, its key and its sign-in, and read what it holds. */
function settle(path: string, text: string, h: BackupHeader & { outside: string[] }, about: Pick<BackupPreview, 'id' | 'icons' | 'pictures' | 'leftOut'>): BackupPreview {
  const db = new DatabaseSync(path);
  try {
    db.exec('pragma secure_delete = on; pragma journal_mode = memory');
    const get = <T>(k: string): T | undefined => {
      const row = db.prepare('select v from kv where k = ?').get(k);
      return row ? ((JSON.parse(String(row.v)) as T) ?? undefined) : undefined;
    };
    const theirs = keyOf(text);
    const here = variableKey();
    const key = here ?? theirs;
    db.exec('begin');
    let lost = 0;
    if (here) lost = resealAll(db, (s) => openWith(s, theirs), here);
    else for (const row of db.prepare(`select v from kv where v like '%enc1:%'`).all()) mapSealed(JSON.parse(String(row.v)), (s) => (openWith(s, theirs) === null && lost++, s));

    // Sign-in. A restore never turns it off, and never brings one that nobody can use.
    const settings: Saved = get<Saved>('integration-settings') ?? {};
    const reads = (name: string): string | null | undefined => (settings[name] ? (isSealed(settings[name].value) ? openWith(settings[name].value, key) : settings[name].value) : undefined);
    const [mode, hash] = [reads('AUTH'), reads('PATCHBOARD_PASSWORD_HASH')];
    let signIn: BackupPreview['signIn'] = 'environment';
    if (!authLocked()) {
      const asks = mode !== undefined && mode !== 'none' ? true : hash !== undefined && mode === undefined;
      if (asks && (mode === null || !hash?.startsWith('scrypt$') || (mode !== undefined && mode !== 'password'))) throw new BackupError("The sign-in in this backup can't be read, so nobody could get in after restoring it. Nothing has changed.");
      signIn = asks ? 'backup' : 'off';
    }
    const mine = kvGet<Saved>('integration-settings') ?? {};
    const keep = (name: string) => {
      const plain = mine[name] ? unsealOr(mine[name].value)?.value : undefined;
      if (plain !== undefined) settings[name] = { value: sealWith(plain, key), at: mine[name].at };
      return plain;
    };
    if (signIn === 'off' && config.auth.mode === 'password') {
      for (const name of ['AUTH', 'PATCHBOARD_PASSWORD_HASH', 'HOOK_TOKEN']) keep(name);
      signIn = 'kept';
    }
    // The name this page was opened by keeps working.
    const hosts = [reads('ALLOWED_HOSTS'), mine.ALLOWED_HOSTS && unsealOr(mine.ALLOWED_HOSTS.value)?.value].flatMap((v) => v?.split(',') ?? []).filter(Boolean);
    if (hosts.length) settings.ALLOWED_HOSTS = { value: sealWith([...new Set(hosts)].join(','), key), at: Date.now() };
    if (Object.keys(settings).length) db.prepare('insert into kv (k, v) values (?, ?) on conflict(k) do update set v = excluded.v').run('integration-settings', JSON.stringify(settings));
    db.exec('commit');

    type Named = { name: string; hash: string };
    const apart = (backup: Named[], now: Named[]) => backup.filter((x) => !now.some((y) => y.hash === x.hash)).map((x) => String(x.name).slice(0, 60));
    const list = (v: unknown): Named[] => (Array.isArray(v) ? v : Object.values((v as object | undefined) ?? {})).filter((x): x is Named => isObject(x) && typeof x.name === 'string' && typeof x.hash === 'string');
    const order = get<{ apps?: Record<string, string[]>; added?: { name: string }[] }>('app-order');
    const extra = get<unknown[]>('boards');
    const first = db.prepare('select min(at) as at from (select min(at) as at from events union all select min(at) from samples)').get()?.at;
    const connected = INTEGRATIONS.filter((i) => i.env.length && i.env.every((n) => settings[n])).length;
    return {
      ...about,
      app: h.app,
      made: h.made,
      name: String(get<{ name?: unknown }>('brand')?.name ?? '').slice(0, 40),
      boards: 1 + (Array.isArray(extra) ? extra.length : 0),
      apps: new Set([...Object.values(order?.apps ?? {}).flat(), ...(order?.added ?? []).map((a) => a?.name)]).size,
      connections: connected,
      secrets: Object.keys(get<object>('secrets') ?? {}).length,
      ...(first ? { since: Number(first) } : {}),
      devices: apart(list(get('household')), list(kvGet('household'))),
      keys: apart(list(get('api-keys')), list(kvGet('api-keys'))),
      outside: h.outside.filter((x) => INTEGRATIONS.some((i) => i.id === x) && !fromEnvironment().includes(x)),
      unreadable: lost,
      signIn,
    };
  } finally {
    db.close();
  }
}

/** Every byte on the disk itself before the plan that relies on them. */
function syncAll(dir: string): void {
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    if (f.isDirectory()) syncAll(join(dir, f.name));
    else {
      const fd = openSync(join(dir, f.name), 'r+');
      try {
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
    }
  }
  syncDir(dir);
}

/** Going back to a server anybody could open is something to be told first. */
const signInNow = (): Pick<Plan, 'signInOff'> => (config.auth.mode === 'none' ? { signInOff: true } : {});

/** Leave the plan for the next start. The caller stops the server. */
export function commitRestore(id: string, who: string): Plan {
  const up = upload;
  if (!up?.opened || up.id !== id) throw new BackupError('That backup is no longer here. Choose the file again.', 409);
  const plan: Plan = { id: newId(), step: 'ready', ...up.opened, kind: 'backup', made: up.made, who, ...signInNow() };
  try {
    syncAll(join(config.dataDir, plan.from));
    writePlan(plan);
  } catch (e) {
    throw said(e);
  }
  // From here the next start restores it, so nothing may say it failed.
  clearTimeout(up.timer);
  upload = null;
  clean(work('upload'));
  return plan;
}

const before = (): string | undefined => beforeFolders()[0];

/** Go back to what the last restore replaced. */
export function commitPrevious(id: string, who: string): Plan {
  const from = before();
  if (!from || from !== `before-restore-${id}` || !existsSync(join(config.dataDir, from, 'patchboard.db'))) throw new BackupError("What was here before the restore isn't kept anymore.", 409);
  const holds = fingerprint(join(config.dataDir, from));
  if (!holds) throw new Error('what was here before could not be read');
  const plan: Plan = { id: newId(), step: 'ready', from, brings: LIVE.filter((n) => existsSync(join(config.dataDir, from, n))), holds, kind: 'before', who, ...signInNow() };
  dropUpload();
  try {
    writePlan(plan);
  } catch (e) {
    throw said(e);
  }
  return plan;
}

export function dropPrevious(id: string): boolean {
  const from = before();
  if (from !== `before-restore-${id}`) return false;
  // First, so one that is only partly deleted is never gone back to.
  rmSync(join(config.dataDir, from, 'patchboard.db'), { force: true });
  rmSync(join(config.dataDir, from), { recursive: true, force: true });
  return true;
}

const sizeOf = (dir: string): number => readdirSync(dir, { withFileTypes: true }).reduce((n, f) => n + (f.isDirectory() ? sizeOf(join(dir, f.name)) : statSync(join(dir, f.name)).size), 0);

export function backupInfo(): BackupInfo {
  const password = config.auth.mode === 'password';
  if (config.demo) return { refused: 'demo', password, outside: [], unreadable: 0 };
  const from = before();
  const last = lastRestore();
  const dir = from && join(config.dataDir, from);
  return {
    ...(config.readOnly ? { refused: 'readonly' as const } : config.auth.mode === 'none' ? { refused: 'signin' as const } : {}),
    password,
    outside: fromEnvironment(),
    unreadable: unreadable(),
    ...(dir ? { previous: { id: from.slice('before-restore-'.length), at: last?.at ?? statSync(dir).mtimeMs, bytes: sizeOf(dir), ...(config.auth.mode !== 'none' && !authLocked() && signInWasOff(from) ? { signInOff: true as const } : {}) } } : {}),
    ...(last ? { last: { ok: last.ok, kind: last.kind, at: last.at, ...(last.made ? { made: last.made } : {}), ...(last.why ? { why: last.why } : {}) } } : {}),
  };
}
