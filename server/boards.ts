// Where boards live. Home stays under the `board` key it always had, so an
// older setup keeps working; the boards added after it live under `boards`,
// in the order their tabs show.

import { createHash } from 'node:crypto';
import { type Board, type BoardRef, BOARD_ID, cleanBoardName, DEFAULT_BOARD, EMPTY_BOARD, HOME_ID, MAX_BOARDS, validateBoard, withAttention } from '../shared/board.ts';
import { frameOrigins } from '../shared/fields.ts';
import { kvGet, kvSet, transaction } from './db.ts';
import { sealingHeld } from './vault.ts';
import { sealBoard } from './sealwidgets.ts';
import { getSecret } from './secrets.ts';
import { type By, forgetVersions, rememberSave } from './versions.ts';

interface Stored {
  id: string;
  board: Board;
}

/** Said for a board this version can't read: from a newer Patchboard, or damaged. Its saved copy is never touched. */
export const UNREADABLE = "This Patchboard can't read this board. A newer version saved it, or its saved copy is damaged. Nothing on it has changed.";

function valid(raw: unknown): Board | null {
  const v = raw ? validateBoard(raw) : null;
  return v && 'board' in v ? v.board : null;
}

/** A row as stored. Every change below edits this list and writes it back whole, so a row this version can't read stays as it is. */
interface Row {
  id?: unknown;
  board?: unknown;
}

function rows(): Row[] {
  const raw = kvGet<unknown>('boards');
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new Error("The saved boards can't be read");
  return raw as Row[];
}

const addressOf = (r: Row | null): string | null => (typeof r?.id === 'string' && BOARD_ID.test(r.id) && r.id !== HOME_ID ? r.id : null);

function extras(): Stored[] {
  const out: Stored[] = [];
  let all: Row[] = [];
  try {
    all = rows();
  } catch {}
  for (const r of all) {
    const id = addressOf(r);
    const board = id && valid(r.board);
    if (id && board) out.push({ id, board });
  }
  return out;
}

/** Home's board as saved, or null while it is still the default. Also null when it can't be read: ask homeUnreadable. */
export function savedHome(): Board | null {
  const home = valid(kvGet<unknown>('board'));
  return home && withAttention(home);
}

const homeUnreadable = (): boolean => kvGet<unknown>('board') != null && !savedHome();

/**
 * One board, or null for an address that has none. Home is never missing. A
 * board that is there but can't be read is `unreadable`, with an empty one in
 * its place for code that only looks for widgets: never show or save that.
 */
export function getBoard(id: string): { board: Board; custom: boolean; unreadable?: true } | null {
  if (id === HOME_ID) {
    if (homeUnreadable()) return { board: EMPTY_BOARD, custom: true, unreadable: true };
    const saved = savedHome();
    return { board: saved ?? DEFAULT_BOARD, custom: !!saved };
  }
  const found = extras().find((s) => s.id === id);
  if (found) return { board: found.board, custom: true };
  return unreadableIds().includes(id) ? { board: EMPTY_BOARD, custom: true, unreadable: true } : null;
}

/**
 * Names the version of a board that is saved now. A save sends back the one
 * it began from, and is refused when another was saved since. Null when there
 * is no such board.
 */
export function boardRev(id: string): string | null {
  const stored = id === HOME_ID ? (kvGet<unknown>('board') ?? 'default') : storedRow(id);
  return stored === undefined ? null : revOf(stored);
}

export const revOf = (stored: unknown): string => createHash('sha256').update(JSON.stringify(stored)).digest('hex').slice(0, 16);

function storedRow(id: string): unknown {
  try {
    return rows().find((r) => addressOf(r) === id)?.board;
  } catch {
    return undefined;
  }
}

/**
 * The same board as the saved one: a save sent again because its answer got
 * lost. A key typed into it has to be the stored one too: a corrected key
 * looks the same once it's moved out, and is a change like any other.
 */
export function isSaved(id: string, input: Board): boolean {
  const stored = id === HOME_ID ? savedHome() : (extras().find((s) => s.id === id)?.board ?? null);
  if (!stored) return false;
  // As it would be stored, keys moved out, but moving none.
  let keys = true;
  const as = sealBoard(id, id === HOME_ID ? withAttention(input) : input, (name, value) => {
    if (getSecret(name) !== value) keys = false;
  });
  return keys && JSON.stringify(as) === JSON.stringify(stored);
}

function unreadableIds(): string[] {
  try {
    return rows().flatMap((r) => {
      const id = addressOf(r);
      return id && !valid(r.board) ? [id] : [];
    });
  } catch {
    return [];
  }
}

/** Every saved board, Home first, for the server's own lookups (pinned entities, API widgets). */
export function savedBoards(): { id: string; board: Board }[] {
  const home = savedHome();
  return [...(home ? [{ id: HOME_ID, board: home }] : []), ...extras()];
}

/** The tabs: each board's address and name, those that can't be read too. */
export function boardList(): BoardRef[] {
  const read = new Map(extras().map((s) => [s.id, s.board]));
  let all: Row[] = [];
  try {
    all = rows();
  } catch {}
  const seen = new Set<string>();
  const out: BoardRef[] = [{ id: HOME_ID, name: savedHome()?.name ?? 'Home' }];
  for (const r of all) {
    const id = addressOf(r);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const board = read.get(id);
    const name = board ? board.name : cleanBoardName((r.board as { name?: unknown } | null | undefined)?.name);
    out.push({ id, name: name ?? id, ...(board?.wall ? { wall: true } : {}) });
  }
  return out;
}

/**
 * Save a board, adding it when the address is new. Keys typed into its
 * widgets move to the key store first. The board as stored, or why not.
 * `by`: who saved it, for the board's saved versions.
 */
export function putBoard(id: string, input: Board, by: By = { who: '' }): { board: Board } | { error: string } {
  if (!BOARD_ID.test(id)) return { error: 'A board address is lowercase letters, digits and dashes' };
  if (id === HOME_ID) {
    if (homeUnreadable()) return { error: UNREADABLE };
    const board = sealBoard(id, withAttention(input));
    transaction(() => {
      rememberSave(id, savedHome(), board, by, DEFAULT_BOARD);
      kvSet('board', board);
    });
    return { board };
  }
  let all: Row[];
  try {
    all = rows();
  } catch {
    return { error: UNREADABLE };
  }
  const at = all.findIndex((r) => addressOf(r) === id);
  if (at >= 0 && !valid(all[at].board)) return { error: UNREADABLE };
  if (at < 0 && all.length + 1 >= MAX_BOARDS) return { error: `At most ${MAX_BOARDS} boards` };
  const board = sealBoard(id, input);
  transaction(() => {
    // An address used before starts over: what was kept there was another board's.
    if (at < 0) forgetVersions(id);
    else rememberSave(id, valid(all[at].board), board, by, EMPTY_BOARD);
    kvSet('boards', at < 0 ? [...all, { id, board }] : all.map((r, i) => (i === at ? { ...r, board } : r)));
  });
  return { board };
}

/** Boards saved before keys were moved out of widgets: move them now. */
export function sealSavedBoards(): void {
  // Moving a key seals it; wait until every saved value opens (server/vault.ts).
  if (sealingHeld()) return;
  const home = savedHome();
  if (home) {
    const sealed = sealBoard(HOME_ID, home);
    if (sealed !== home) kvSet('board', sealed);
  }
  let all: Row[];
  try {
    all = rows();
  } catch {
    return;
  }
  let changed = false;
  const sealed = all.map((r) => {
    const id = addressOf(r);
    const board = id && valid(r.board);
    const safe = id && board ? sealBoard(id, board) : null;
    if (!safe || safe === board) return r;
    changed = true;
    return { ...r, board: safe };
  });
  if (changed) kvSet('boards', sealed);
}

/** Reset Home to the default, or delete another board. False when there was nothing to delete. */
export function removeBoard(id: string, by: By = { who: '' }): boolean {
  if (id === HOME_ID) {
    transaction(() => {
      if (!homeUnreadable()) rememberSave(id, savedHome(), null, by, DEFAULT_BOARD);
      kvSet('board', null);
    });
    return true;
  }
  let all: Row[];
  try {
    all = rows();
  } catch {
    return false;
  }
  const next = all.filter((r) => addressOf(r) !== id);
  if (next.length === all.length) return false;
  transaction(() => {
    kvSet('boards', next);
    // Its saved versions and its Notes widgets' text go with it.
    forgetVersions(id);
    const notes = kvGet<Record<string, unknown>>('board-notes');
    if (notes) kvSet('board-notes', Object.fromEntries(Object.entries(notes).filter(([k]) => !k.startsWith(`${id}.`))));
  });
  return true;
}

/** Every saved board this version can't read, Home's included, as stored: a setup file carries them apart. */
export function unreadableBoards(): { id: string; board: unknown }[] {
  const home = homeUnreadable() ? [{ id: HOME_ID, board: kvGet<unknown>('board') }] : [];
  let all: Row[] = [];
  try {
    all = rows();
  } catch {}
  return [...home, ...all.flatMap((r) => (addressOf(r) && !valid(r.board) ? [{ id: addressOf(r)!, board: r.board ?? null }] : []))];
}

/** The boards after Home, for a setup export. */
export function exportExtras(): Stored[] {
  return extras();
}

/** Replace the boards after Home from a setup file. An error message when the file's are bad. */
export function importExtras(raw: unknown): { boards: Stored[] } | { error: string } {
  if (raw == null) return { boards: [] };
  if (!Array.isArray(raw) || raw.length >= MAX_BOARDS) return { error: `Expected up to ${MAX_BOARDS - 1} boards` };
  const out: Stored[] = [];
  for (const s of raw as Partial<Stored>[]) {
    if (typeof s?.id !== 'string' || !BOARD_ID.test(s.id) || s.id === HOME_ID || out.some((x) => x.id === s.id)) return { error: `Bad board address ${String(s?.id).slice(0, 40)}` };
    const v = validateBoard(s.board);
    if ('error' in v) return { error: `${s.id}: ${v.error}` };
    out.push({ id: s.id, board: v.board });
  }
  return { boards: out };
}

/**
 * `kept`: boards this version can't read, stored as they came. `by`: who
 * restored a setup file, for the saved versions of the boards it replaces.
 * One the file doesn't have keeps its versions, for a file that brings it back.
 */
export function saveExtras(boards: Stored[], kept: { id: string; board: unknown }[] = [], by?: By): void {
  const sealed = boards.map((s) => ({ id: s.id, board: sealBoard(s.id, s.board) }));
  const was = by ? new Map(extras().map((s) => [s.id, s.board])) : null;
  for (const s of sealed) if (was?.has(s.id)) rememberSave(s.id, was.get(s.id)!, s.board, by!, EMPTY_BOARD);
  const all = [...sealed, ...kept];
  kvSet('boards', all.length ? all : null);
}

/** Home from a setup file, or back to the default with null. */
export function saveHome(board: Board | null, by?: By): void {
  const next = board && sealBoard(HOME_ID, withAttention(board));
  if (by && !homeUnreadable()) rememberSave(HOME_ID, savedHome(), next, by, DEFAULT_BOARD);
  kvSet('board', next);
}

let framesAt = 0;
let framesNow: string[] = [];

/** The sites the boards' Web page widgets show, read again every few seconds: they go in every page's policy. */
export function frameSources(): string[] {
  if (Date.now() - framesAt > 5000) {
    framesNow = frameOrigins(savedBoards().flatMap((b) => b.board.widgets));
    framesAt = Date.now();
  }
  return framesNow;
}
