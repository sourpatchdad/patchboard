// SQLite via Node's built-in driver, so the image needs no native build step.
// It holds what the integrations can't tell us themselves: when a container
// changed state, and the last state we saw for each one.

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { ChangeEvent } from '../shared/types.ts';
import { config } from './config.ts';

mkdirSync(config.dataDir, { recursive: true });

/** Every table there is. A restored database is made from this, never from the file somebody sent (server/backup.ts). */
export const SCHEMA = `
  create table if not exists events (
    id integer primary key,
    at integer not null,
    kind text not null,
    subject text not null,
    detail text
  );
  create index if not exists events_at on events(at);
  create index if not exists events_subject on events(subject, at);
  create table if not exists kv (k text primary key, v text not null);
  create table if not exists audit (
    id integer primary key,
    at integer not null,
    who text not null,
    action text not null,
    target text not null,
    detail text
  );
  create index if not exists audit_at on audit(at);
  create table if not exists samples (
    key text not null,
    at integer not null,
    v real not null,
    primary key (key, at)
  ) without rowid;
  create table if not exists board_versions (
    id integer primary key,
    board text not null,
    at integer not null,
    who text not null,
    what text not null,
    kept integer not null default 0,
    data text not null
  );
  create index if not exists board_versions_board on board_versions(board, id);
`;

const db = new DatabaseSync(join(config.dataDir, 'patchboard.db'));
db.exec('pragma journal_mode = wal');
db.exec(SCHEMA);

/** A whole copy as of this moment, in one file that mustn't exist yet. */
export function copyDatabase(to: string): void {
  db.prepare('vacuum into ?').run(to);
}

// Time series: one row per key per sample. Keys are short and flat:
// "cpu", "mem.used", "pool.used", "ctr.cpu:plex", "ctr.mem:plex".
const insertSample = db.prepare('insert or replace into samples (key, at, v) values (?, ?, ?)');
const selectSeries = db.prepare('select at, v from samples where key = ? and at >= ? order by at');
const lastSample = db.prepare('select at, v from samples where key = ? order by at desc limit 1');
const pruneSamplesStmt = db.prepare('delete from samples where key like ? and at < ?');

export function recordSamples(at: number, values: [string, number][]): void {
  transaction(() => addSamples(at, values));
}

/** The same inside a transaction already open, for many moments written at once. */
export function addSamples(at: number, values: [string, number][]): void {
  for (const [k, v] of values) if (Number.isFinite(v)) insertSample.run(k, at, v);
}

/** A series averaged into at most `maxPoints` buckets, oldest first. */
export function series(key: string, sinceMs: number, maxPoints = 240): [number, number][] {
  const from = Date.now() - sinceMs;
  const rows = selectSeries.all(key, from).map((r) => [Number(r.at), Number(r.v)] as [number, number]);
  if (rows.length <= maxPoints) return rows;
  const width = sinceMs / maxPoints;
  const out: [number, number][] = [];
  let bucket = -1;
  let sumT = 0;
  let sumV = 0;
  let n = 0;
  for (const [t, v] of rows) {
    const b = Math.floor((t - from) / width);
    if (b !== bucket && n) {
      out.push([sumT / n, sumV / n]);
      sumT = sumV = n = 0;
    }
    bucket = b;
    sumT += t;
    sumV += v;
    n++;
  }
  if (n) out.push([sumT / n, sumV / n]);
  return out;
}

export function latestSample(key: string): { at: number; v: number } | undefined {
  const r = lastSample.get(key);
  return r ? { at: Number(r.at), v: Number(r.v) } : undefined;
}

const clearSampleStmt = db.prepare('delete from samples where key = ?');

/** Every sample of one key: its history starts over. */
export function clearSamples(key: string): void {
  clearSampleStmt.run(key);
}

export function pruneSamples(keyPrefix: string, olderThanMs: number): void {
  pruneSamplesStmt.run(`${keyPrefix}%`, Date.now() - olderThanMs);
}

const insertEvent = db.prepare('insert into events (at, kind, subject, detail) values (?, ?, ?, ?)');
const recentEvents = db.prepare('select id, at, kind, subject, detail from events where at >= ? order by at desc limit ?');
const lastEventFor = db.prepare('select at, detail from events where subject = ? and kind = ? order by at desc limit 1');
const STATE_KINDS = "('container.stopped', 'container.started', 'container.unhealthy', 'container.recovered')";
// Ties at the same moment keep the order they were recorded in.
const stateChangesFrom = db.prepare(`select at, kind, subject, detail from events where at >= ? and kind in ${STATE_KINDS} order by at, id`);
const lastStateChangeBefore = db.prepare(
  `select at, kind, subject, detail from (
     select at, kind, subject, detail, row_number() over (partition by subject order by at desc, id desc) as n
     from events where at < ? and kind in ${STATE_KINDS}
   ) where n = 1`,
);
const eventsFor = db.prepare('select at, kind, subject, detail from events where subject = ? and at >= ? order by at, id');
const lastStateFor = db.prepare(`select at, kind, subject, detail from events where subject = ? and at < ? and kind in ${STATE_KINDS} order by at desc, id desc limit 1`);
const firstEvent = db.prepare('select min(at) as at from events');
const pruneEvents = db.prepare('delete from events where at < ?');
const getKv = db.prepare('select v from kv where k = ?');
const setKv = db.prepare('insert into kv (k, v) values (?, ?) on conflict(k) do update set v = excluded.v');

export function recordEvent(kind: ChangeEvent['kind'], subject: string, detail?: string, at = Date.now()): void {
  insertEvent.run(at, kind, subject, detail ?? null);
}

export function listChanges(sinceMs: number, limit = 30): ChangeEvent[] {
  const rows: ChangeEvent[] = recentEvents.all(Date.now() - sinceMs, limit + 10).map((r) => ({
    id: Number(r.id),
    at: Number(r.at),
    kind: r.kind as ChangeEvent['kind'],
    subject: String(r.subject),
    detail: r.detail == null ? undefined : String(r.detail),
  }));
  // A stop or start sent from Patchboard already reads "stopped from
  // Patchboard": the state change it caused is the same news, so it's left out.
  const twin = (e: ChangeEvent) =>
    (e.kind === 'container.stopped' || e.kind === 'container.started') &&
    rows.some((a) => a.kind === 'container.action' && a.subject === e.subject && a.detail === (e.kind === 'container.stopped' ? 'stop' : 'start') && e.at >= a.at && e.at - a.at < 5 * 60_000);
  return rows.filter((e) => !twin(e)).slice(0, limit);
}

type StateChange = { at: number; kind: string; subject: string; detail?: string };
const asChange = (r: Record<string, unknown>): StateChange => ({ at: Number(r.at), kind: String(r.kind), subject: String(r.subject), ...(r.detail == null ? {} : { detail: String(r.detail) }) });

/**
 * Containers' state changes for the uptime grids: every one from `at` on,
 * in order, and the last one before it for each container, which says how
 * each one stood when the window opened.
 */
export function stateChangesSince(at: number): { from: StateChange[]; lastBefore: StateChange[] } {
  return { from: stateChangesFrom.all(at).map(asChange), lastBefore: lastStateChangeBefore.all(at).map(asChange) };
}

/** Everything recorded about one container from `at` on, in order, and its last state change before that. */
export function changesFor(subject: string, at: number): { from: StateChange[]; before?: StateChange } {
  const prior = lastStateFor.get(subject, at);
  return { from: eventsFor.all(subject, at).map(asChange), ...(prior ? { before: asChange(prior) } : {}) };
}

export function lastEventAt(subject: string, kind: ChangeEvent['kind']): number | undefined {
  const row = lastEventFor.get(subject, kind);
  return row ? Number(row.at) : undefined;
}

/** What was last asked of a container from here, and when. */
export function lastAction(name: string): { at: number; action: string } | undefined {
  const row = lastEventFor.get(name, 'container.action');
  return row ? { at: Number(row.at), action: String(row.detail ?? '') } : undefined;
}

export function firstEventAt(): number | undefined {
  const r = firstEvent.get();
  return r?.at == null ? undefined : Number(r.at);
}

export function prune(olderThanMs: number): void {
  pruneEvents.run(Date.now() - olderThanMs);
}

export function kvGet<T>(key: string): T | undefined {
  const row = getKv.get(key);
  return row ? (JSON.parse(String(row.v)) as T) : undefined;
}

export function kvSet(key: string, value: unknown): void {
  setKv.run(key, JSON.stringify(value));
}

/**
 * Run `fn` as one write: every change it makes lands together, or, when it
 * throws, none of them does. Inside another one it is a part of it: the
 * outer one decides whether anything lands, and a part that throws takes back
 * only its own changes.
 */
export function transaction<T>(fn: () => T): T {
  const inside = db.isTransaction;
  db.exec(inside ? 'savepoint part' : 'begin immediate');
  try {
    const out = fn();
    db.exec(inside ? 'release part' : 'commit');
    return out;
  } catch (err) {
    db.exec(inside ? 'rollback to part; release part' : 'rollback');
    throw err;
  }
}

// Who did what: actions, updates, board changes, sign-ins. Kept 180 days.
const insertAudit = db.prepare('insert into audit (at, who, action, target, detail) values (?, ?, ?, ?, ?)');
const selectAudit = db.prepare('select id, at, who, action, target, detail from audit order by at desc limit ?');
const pruneAuditStmt = db.prepare('delete from audit where at < ?');

export function recordAudit(who: string, action: string, target: string, detail?: string): void {
  insertAudit.run(Date.now(), who.slice(0, 200), action, target.slice(0, 200), detail?.slice(0, 500) ?? null);
}

export function listAudit(limit = 200): { id: number; at: number; who: string; action: string; target: string; detail?: string }[] {
  return selectAudit.all(limit).map((r) => ({
    id: Number(r.id),
    at: Number(r.at),
    who: String(r.who),
    action: String(r.action),
    target: String(r.target),
    detail: r.detail == null ? undefined : String(r.detail),
  }));
}

export function pruneAudit(): void {
  pruneAuditStmt.run(Date.now() - 180 * 86_400_000);
}

// Each board as it was saved, newest last (server/versions.ts). `data` is the
// board as stored, or null for Home's default. `kept` rows are outside the cap.
export interface VersionRow {
  id: number;
  at: number;
  who: string;
  what: unknown;
  kept: boolean;
}

const insertVersion = db.prepare('insert into board_versions (board, at, who, what, kept, data) values (?, ?, ?, ?, ?, ?)');
const updateVersion = db.prepare('update board_versions set at = ?, what = ?, data = ? where id = ?');
const selectVersions = db.prepare('select id, at, who, what, kept from board_versions where board = ? order by id desc');
const selectVersion = db.prepare('select id, at, who, what, kept, data from board_versions where board = ? and id = ?');
const lastVersionStmt = db.prepare('select id, at, who, what, kept, data from board_versions where board = ? order by id desc limit 1');
const capVersions = db.prepare('delete from board_versions where board = ? and kept = 0 and id not in (select id from board_versions where board = ? and kept = 0 order by id desc limit ?)');
const clearVersionsStmt = db.prepare('delete from board_versions where board = ?');

const asVersion = (r: Record<string, unknown>): VersionRow => ({ id: Number(r.id), at: Number(r.at), who: String(r.who), what: JSON.parse(String(r.what)), kept: Number(r.kept) === 1 });
const withData = (r: Record<string, unknown> | undefined): (VersionRow & { data: unknown }) | null => (r ? { ...asVersion(r), data: JSON.parse(String(r.data)) } : null);

export const addVersion = (board: string, v: { at: number; who: string; what: unknown; kept?: boolean; data: unknown }): void => void insertVersion.run(board, v.at, v.who.slice(0, 200), JSON.stringify(v.what), v.kept ? 1 : 0, JSON.stringify(v.data));
export const replaceVersion = (id: number, v: { at: number; what: unknown; data: unknown }): void => void updateVersion.run(v.at, JSON.stringify(v.what), JSON.stringify(v.data), id);
export const listVersions = (board: string): VersionRow[] => selectVersions.all(board).map(asVersion);
export const getVersion = (board: string, id: number) => withData(selectVersion.get(board, id));
export const lastVersion = (board: string) => withData(lastVersionStmt.get(board));
export const trimVersions = (board: string, keep: number): void => void capVersions.run(board, board, keep);
export const clearVersions = (board: string): void => void clearVersionsStmt.run(board);
