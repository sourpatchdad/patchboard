// The setup file: export, check and restore. A restore is checked whole
// before anything changes, then written in one database transaction, so a
// failure partway leaves the setup that was there. The caller tells other
// devices only after the write has landed.

import { parse as parseYaml } from 'yaml';
import { cleanBrand } from '../shared/brand.ts';
import { type Board, BOARD_ID, HOME_ID, knownWidget, MAX_BOARDS, validateBoard } from '../shared/board.ts';
import { type AppOrder, validateOrder } from '../shared/order.ts';
import { SECRET_REF } from '../shared/jsonwidget.ts';
import { type Pages, validatePages } from '../shared/pages.ts';
import { type Menu, validateMenu } from '../shared/menu.ts';
import { exportExtras, importExtras, saveExtras, saveHome, unreadableBoards } from './boards.ts';
import { kvGet, kvSet, transaction } from './db.ts';
import { sealOrder } from './sealwidgets.ts';
import { checkThresholds, loadSavedSettings, savedThresholds, saveValues } from './setup.ts';

/** The setup file format this Patchboard writes, and the newest it reads. */
export const SETUP_VERSION = 1;

// Notes widgets: one text per widget, keyed by board and widget (noteKey).
export const NOTE_KEY = /^[\w.-]{1,80}$/;

type Notes = Record<string, { text: string; at: number }>;

/** Notes from a setup file: every key and text checked, or the reason not. */
function cleanNotes(raw: unknown): { notes: Notes } | { error: string } {
  if (raw == null) return { notes: {} };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { error: 'Expected a map of notes' };
  const out: Notes = {};
  const entries = Object.entries(raw as Record<string, { text?: unknown; at?: unknown }>);
  if (entries.length > 200) return { error: 'At most 200 notes' };
  for (const [k, v] of entries) {
    if (!NOTE_KEY.test(k) || typeof v?.text !== 'string' || v.text.length > 20_000) return { error: `Bad note ${k.slice(0, 40)}` };
    out[k] = { text: v.text, at: typeof v.at === 'number' ? v.at : Date.now() };
  }
  return { notes: out };
}

/** The parts of a setup file this version reads. */
const PARTS = new Set(['patchboard', 'version', 'exportedAt', 'board', 'boards', 'unreadBoards', 'apps', 'pages', 'menu', 'brand', 'notes', 'thresholds']);

type Unread = { id: string; board: unknown }[];

/** Boards the file's own server couldn't read. This one may: those that check out join the rest. */
function sortUnread(raw: unknown, taken: Set<string>): { read: { id: string; board: Board }[]; unread: Unread } | { error: string } {
  if (raw == null) return { read: [], unread: [] };
  if (!Array.isArray(raw)) return { error: 'Expected a list' };
  const read: { id: string; board: Board }[] = [];
  const unread: Unread = [];
  for (const r of raw as Partial<Unread[number]>[]) {
    if (typeof r?.id !== 'string' || !BOARD_ID.test(r.id) || taken.has(r.id)) return { error: `Bad board address ${String(r?.id).slice(0, 40)}` };
    taken.add(r.id);
    const v = validateBoard(r.board);
    if ('board' in v) read.push({ id: r.id, board: v.board });
    else unread.push({ id: r.id, board: r.board ?? null });
  }
  return { read, unread };
}

/** The whole setup, as the file carries it. */
export function exportSetup() {
  const unread = unreadableBoards();
  return {
    patchboard: 'setup',
    version: SETUP_VERSION,
    exportedAt: new Date().toISOString(),
    board: unread.some((b) => b.id === HOME_ID) ? null : (kvGet('board') ?? null),
    boards: exportExtras(),
    ...(unread.length ? { unreadBoards: unread } : {}),
    apps: kvGet('app-order') ?? null,
    pages: kvGet('pages') ?? {},
    menu: kvGet('menu') ?? {},
    brand: kvGet('brand') ?? {},
    notes: kvGet('board-notes') ?? {},
    thresholds: savedThresholds(),
  };
}

/** A setup file checked and ready to write. */
export interface SetupPlan {
  board: Board | null;
  boards: ReturnType<typeof exportExtras>;
  /** Boards this version can't read either. They're stored as they came. */
  unread: Unread;
  /** Parts of the file this version doesn't know, by name. */
  unknownParts: string[];
  apps: AppOrder | null;
  pages: Pages;
  /** Absent in files from before the menu could change: the one here stays. */
  menu: Menu | null;
  brand: Exclude<ReturnType<typeof cleanBrand>, { error: string }>;
  /** Absent in files from before notes: the notes here stay. */
  notes: Notes | null;
  thresholds: Record<string, string | null> | null;
  /** When the file was saved, as it says; null when it doesn't. */
  exportedAt: string | null;
}

/**
 * Check a parsed setup file whole. `demo`: thresholds aren't restored.
 * Files without a version are from before it was written, and read as 1.
 */
export function checkSetup(parsed: unknown, { demo }: { demo: boolean }): { plan: SetupPlan } | { error: string } {
  const raw = (parsed && typeof parsed === 'object' ? parsed : null) as { patchboard?: string; version?: unknown; exportedAt?: unknown; board?: unknown; boards?: unknown; apps?: unknown; pages?: unknown; menu?: unknown; brand?: unknown; notes?: unknown; thresholds?: unknown } | null;
  if (!raw || raw.patchboard !== 'setup') return { error: "That isn't a Patchboard setup file." };
  const version = raw.version ?? 1;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return { error: "This setup file's version isn't one Patchboard knows." };
  if (version > SETUP_VERSION) return { error: `This setup file is from a newer Patchboard (format ${version}). Update Patchboard, then restore it again.` };
  const board = raw.board ? validateBoard(raw.board) : null;
  if (board && 'error' in board) return { error: `Board: ${board.error}` };
  const boards = importExtras(raw.boards);
  if ('error' in boards) return { error: `Boards: ${boards.error}` };
  const more = sortUnread((raw as { unreadBoards?: unknown }).unreadBoards, new Set([...(board ? [HOME_ID] : []), ...boards.boards.map((b) => b.id)]));
  if ('error' in more) return { error: `Boards: ${more.error}` };
  const extra = [...boards.boards, ...more.read.filter((b) => b.id !== HOME_ID)];
  if (extra.length + more.unread.filter((b) => b.id !== HOME_ID).length >= MAX_BOARDS) return { error: `Boards: Expected up to ${MAX_BOARDS - 1} boards` };
  const apps = raw.apps ? validateOrder(raw.apps) : null;
  if (apps && 'error' in apps) return { error: `Apps: ${apps.error}` };
  const pages = raw.pages ? validatePages(raw.pages) : null;
  if (pages && 'error' in pages) return { error: `Pages: ${pages.error}` };
  const menu = raw.menu != null ? validateMenu(raw.menu) : null;
  if (menu && 'error' in menu) return { error: `Menu: ${menu.error}` };
  const brand = raw.brand ? cleanBrand(raw.brand) : {};
  if ('error' in brand) return { error: `Name: ${brand.error}` };
  const notes = cleanNotes(raw.notes);
  if ('error' in notes) return { error: `Notes: ${notes.error}` };
  // Thresholds set in the environment win, so a file's own are only checked against the rest.
  const thresholds = raw.thresholds && !demo ? checkThresholds(raw.thresholds) : null;
  if (thresholds && 'error' in thresholds) return { error: `Alerts: ${thresholds.error}` };
  return {
    plan: {
      board: board ? board.board : (more.read.find((b) => b.id === HOME_ID)?.board ?? null),
      boards: extra,
      unread: more.unread,
      unknownParts: Object.keys(raw).filter((k) => !PARTS.has(k)).map((k) => k.replace(/[^\w. -]/g, '').slice(0, 40)).filter(Boolean).slice(0, 10),
      apps: apps ? apps.order : null,
      pages: pages ? pages.pages : {},
      menu: menu ? menu.menu : null,
      brand,
      notes: raw.notes != null ? notes.notes : null,
      thresholds: thresholds ? thresholds.values : null,
      exportedAt: typeof raw.exportedAt === 'string' && raw.exportedAt.length <= 40 && !Number.isNaN(Date.parse(raw.exportedAt)) ? raw.exportedAt : null,
    },
  };
}

/** patchboard-setup-2026-12-21-2114, in the server's time zone, so two files from one day sort and don't collide. */
export function setupFileName(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `patchboard-setup-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

/** The largest setup file Patchboard reads. */
export const SETUP_MAX = 5 * 1024 * 1024;

/**
 * A setup file as sent, read and checked: what both Preview and Replace use,
 * so the preview can't promise a file the restore would refuse.
 */
export function readSetup(text: string, { demo }: { demo: boolean }): { plan: SetupPlan } | { error: string; status: 400 | 413 } {
  if (text.length > SETUP_MAX) return { error: 'A setup file can be up to 5 MB', status: 413 };
  // YAML reads JSON too, so one parser takes either file.
  let parsed: unknown = null;
  try {
    parsed = parseYaml(text, { maxAliasCount: 50 });
  } catch {
    return { error: "Patchboard can't read that file as JSON or YAML.", status: 400 };
  }
  const checked = checkSetup(parsed, { demo });
  return 'error' in checked ? { error: checked.error, status: 400 } : checked;
}

/** What a restore would put in place, in counts, and what it can't bring. Never a value. */
export interface SetupPreview {
  exportedAt: string | null;
  /** The server's name in the file, empty when it has none. */
  name: string;
  boards: number;
  widgets: number;
  apps: number;
  groups: number;
  pages: number;
  /** null: the file is from before the menu could change, and the one here stays. Else whether it differs from the usual one. */
  menu: boolean | null;
  /** null: the file has no notes, and the ones here stay. */
  notes: number | null;
  /** null: the file sets no alert thresholds, and the ones here stay. */
  thresholds: number | null;
  /** Saved secrets the file's widgets and apps use that this server doesn't have. */
  missingSecrets: number;
  /** Icons uploaded to the other server that this one doesn't have. */
  missingIcons: number;
  /** Widgets from a newer Patchboard. They're kept, and show as a plain card. */
  unknownWidgets?: number;
  /** Boards this version can't read. They're kept as they are. */
  unreadBoards?: number;
  /** Parts of the file this version doesn't know, by name. They're left out. */
  unknownParts?: string[];
}

export function previewSetup(plan: SetupPlan, has: { secret: (name: string) => boolean; icon: (file: string) => boolean }): SetupPreview {
  const boards = [plan.board, ...plan.boards.map((b) => b.board)].filter((b): b is Board => !!b);
  const apps = plan.apps;
  const text = JSON.stringify([plan.board, plan.boards, plan.apps]);
  const secrets = new Set([...text.matchAll(new RegExp(SECRET_REF.source, 'g'))].map((m) => m[2]));
  const icons = new Set([...text.matchAll(/\/api\/icons\/([a-f0-9]{16}\.(?:png|jpg|webp|svg|gif|ico))/g)].map((m) => m[1]));
  const unknown = boards.reduce((n, b) => n + b.widgets.filter((w) => !knownWidget(w.type)).length, 0);
  return {
    exportedAt: plan.exportedAt,
    name: plan.brand.name ?? '',
    boards: boards.length,
    widgets: boards.reduce((n, b) => n + b.widgets.length, 0),
    apps: apps ? new Set([...Object.values(apps.apps).flat(), ...(apps.added ?? []).map((a) => a.name)]).size : 0,
    groups: apps ? apps.groups.length : 0,
    pages: Object.keys(plan.pages).length,
    menu: plan.menu ? !!(plan.menu.order?.length || plan.menu.hidden?.length) : null,
    notes: plan.notes ? Object.keys(plan.notes).length : null,
    // An empty map writes nothing, so the thresholds here stay, the same as a file without any.
    thresholds: plan.thresholds && Object.keys(plan.thresholds).length ? Object.values(plan.thresholds).filter((v) => v != null).length : null,
    missingSecrets: [...secrets].filter((n) => !has.secret(n)).length,
    missingIcons: [...icons].filter((f) => !has.icon(f)).length,
    ...(unknown ? { unknownWidgets: unknown } : {}),
    ...(plan.unread.length ? { unreadBoards: plan.unread.length } : {}),
    ...(plan.unknownParts.length ? { unknownParts: plan.unknownParts } : {}),
  };
}

/** The stages of a restore, in the order they're written. */
export const RESTORE_STAGES = ['board', 'boards', 'apps', 'pages', 'menu', 'brand', 'notes', 'thresholds'] as const;

/**
 * Write a checked setup in one transaction. When any stage throws, nothing is
 * written and the error goes to the caller. `after` runs once each stage is
 * written, inside the transaction; tests make it throw.
 */
export function applySetup(plan: SetupPlan, after: (stage: (typeof RESTORE_STAGES)[number]) => void = () => {}, who = ''): void {
  const by = { who, how: { kind: 'imported' as const } };
  try {
    transaction(() => {
      const home = plan.unread.find((b) => b.id === HOME_ID);
      if (home) kvSet('board', home.board);
      else saveHome(plan.board, by);
      after('board');
      saveExtras(plan.boards, plan.unread.filter((b) => b.id !== HOME_ID), by);
      after('boards');
      kvSet('app-order', plan.apps ? sealOrder(plan.apps) : null);
      after('apps');
      kvSet('pages', plan.pages);
      after('pages');
      if (plan.menu) kvSet('menu', plan.menu);
      after('menu');
      kvSet('brand', plan.brand);
      after('brand');
      if (plan.notes) kvSet('board-notes', plan.notes);
      after('notes');
      if (plan.thresholds) saveValues(plan.thresholds);
      after('thresholds');
    });
  } finally {
    // Saved settings live in memory too: match them to what the database holds now.
    loadSavedSettings();
  }
}
