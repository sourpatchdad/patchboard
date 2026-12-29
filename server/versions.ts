// The last versions of each board, so a change can be taken back days later.
// Every save writes the board it saved and what that save changed, in the
// same transaction as the save. The table is this version's own: an older
// Patchboard never looks at it, and the boards stay where they always were.

import { chmodSync, existsSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Board } from '../shared/board.ts';
import { type BoardChange, boardChanges, readChanges } from '../shared/boardchange.ts';
import { config } from './config.ts';
import { addVersion, clearVersions, getVersion, kvGet, kvSet, lastVersion, listVersions, replaceVersion, trimVersions } from './db.ts';
import { sealBoard } from './sealwidgets.ts';
import { sealingHeld } from './vault.ts';

/** How many of a board's versions are kept, besides the first. */
export const VERSIONS = 20;
/** Trying one color after another is one change. */
const LOOK_RUN = 10 * 60_000;

/** Who saved, and how when it wasn't by changing the board. */
export interface By {
  who: string;
  how?: BoardChange;
}

export interface SavedVersion {
  id: number;
  at: number;
  who: string;
  changes: BoardChange[];
  /** The board as it is now. */
  now?: true;
}

/** Never a key, even from a board saved before keys were moved out of widgets: its place says where the key went. */
const safe = (id: string, b: Board | null): Board | null => b && sealBoard(id, b, () => {});
/** The same whatever order the fields are written in: an older version may write them in another. */
const flat = (x: unknown): string => JSON.stringify(x, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v)) ?? 'null';
const same = (a: unknown, b: unknown) => flat(a) === flat(b);

/**
 * Remember a save. `from` and `to` are the board as stored before and after,
 * null for Home's default. Runs inside the save's own transaction.
 */
export function rememberSave(id: string, from: Board | null, to: Board | null, by: By, fallback: Board): void {
  const before = safe(id, from);
  const after = safe(id, to);
  if (same(before, after)) return;
  const last = lastVersion(id);
  const at = Date.now();
  // The board as it was before any version of it was kept, or as an older Patchboard left it since.
  if (!last) addVersion(id, { at, who: '', what: [{ kind: 'first' }], kept: true, data: before });
  else if (!same(last.data, before)) addVersion(id, { at, who: '', what: [{ kind: 'other' }], data: before });
  // The very board of an earlier version: someone went back to it.
  const back = after && listVersions(id).slice(1).find((v) => same(getVersion(id, v.id)?.data, after));
  const what: BoardChange[] = by.how ? [by.how] : !after ? [{ kind: 'default' }] : back ? [{ kind: 'restored', at: back.at }] : boardChanges(before ?? fallback, after);
  const run = last && !last.kept && same(last.data, before) && last.who === by.who && at - last.at < LOOK_RUN && [...readChanges(last.what), ...what].every((c) => c.kind === 'look');
  if (run) replaceVersion(last.id, { at, what, data: after });
  else addVersion(id, { at, who: by.who, what, data: after });
  trimVersions(id, VERSIONS);
}

/** A board's saved versions, newest first. */
export function versionsOf(id: string, stored: Board | null): SavedVersion[] {
  const last = lastVersion(id);
  const now = last && same(last.data, safe(id, stored)) ? last.id : 0;
  return listVersions(id).map((v) => ({ id: v.id, at: v.at, who: v.who, changes: readChanges(v.what), ...(v.id === now ? { now: true as const } : {}) }));
}

/** One saved version: the board, null for Home's default, or undefined when it isn't kept. */
export function versionOf(id: string, version: number): { at: number; data: unknown } | undefined {
  const v = getVersion(id, version);
  return v ? { at: v.at, data: v.data } : undefined;
}

/** The board is gone, and its past with it. */
export const forgetVersions = (id: string): void => clearVersions(id);

/** The copy of the setup from before 2.0, in the data folder. */
export const COPY = 'boards-before-2.0.json';

/** Whether that copy is there now. */
export const copyKept = (): boolean => existsSync(join(config.dataDir, COPY));

/**
 * Once, before this version writes a board: everything a setup file holds,
 * as a setup file any version can restore. `setup` makes it. Where it went,
 * or null when there was nothing to copy or it is done already.
 */
export function copyBeforeChange(setup: () => unknown): string | null {
  if (kvGet<unknown>('boards-copied') != null || sealingHeld()) return null;
  const any = kvGet<unknown>('board') != null || kvGet<unknown>('boards') != null;
  const file = join(config.dataDir, COPY);
  if (any && !existsSync(file)) {
    writeFileSync(`${file}.part`, JSON.stringify(setup(), null, 2), { mode: 0o600 });
    if (process.platform !== 'win32') chmodSync(`${file}.part`, 0o600);
    renameSync(`${file}.part`, file);
  }
  kvSet('boards-copied', { at: Date.now(), file: any ? COPY : null });
  return any ? file : null;
}
