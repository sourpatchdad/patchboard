// The setup file: export, check and restore. A restore is checked whole
// before anything changes, then written in one database transaction, so a
// failure partway leaves the setup that was there. The caller tells other
// devices only after the write has landed.

import { cleanBrand } from '../shared/brand.ts';
import { type Board, validateBoard } from '../shared/board.ts';
import { type AppOrder, validateOrder } from '../shared/order.ts';
import { type Pages, validatePages } from '../shared/pages.ts';
import { exportExtras, importExtras, saveExtras, saveHome } from './boards.ts';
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

/** The whole setup, as the file carries it. */
export function exportSetup() {
  return {
    patchboard: 'setup',
    version: SETUP_VERSION,
    exportedAt: new Date().toISOString(),
    board: kvGet('board') ?? null,
    boards: exportExtras(),
    apps: kvGet('app-order') ?? null,
    pages: kvGet('pages') ?? {},
    brand: kvGet('brand') ?? {},
    notes: kvGet('board-notes') ?? {},
    thresholds: savedThresholds(),
  };
}

/** A setup file checked and ready to write. */
export interface SetupPlan {
  board: Board | null;
  boards: ReturnType<typeof exportExtras>;
  apps: AppOrder | null;
  pages: Pages;
  brand: Exclude<ReturnType<typeof cleanBrand>, { error: string }>;
  /** Absent in files from before notes: the notes here stay. */
  notes: Notes | null;
  thresholds: Record<string, string | null> | null;
}

/**
 * Check a parsed setup file whole. `demo`: thresholds aren't restored.
 * Files without a version are from before it was written, and read as 1.
 */
export function checkSetup(parsed: unknown, { demo }: { demo: boolean }): { plan: SetupPlan } | { error: string } {
  const raw = (parsed && typeof parsed === 'object' ? parsed : null) as { patchboard?: string; version?: unknown; board?: unknown; boards?: unknown; apps?: unknown; pages?: unknown; brand?: unknown; notes?: unknown; thresholds?: unknown } | null;
  if (!raw || raw.patchboard !== 'setup') return { error: "That isn't a Patchboard setup file." };
  const version = raw.version ?? 1;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return { error: "This setup file's version isn't one Patchboard knows." };
  if (version > SETUP_VERSION) return { error: `This setup file is from a newer Patchboard (format ${version}). Update Patchboard, then restore it again.` };
  const board = raw.board ? validateBoard(raw.board) : null;
  if (board && 'error' in board) return { error: `Board: ${board.error}` };
  const boards = importExtras(raw.boards);
  if ('error' in boards) return { error: `Boards: ${boards.error}` };
  const apps = raw.apps ? validateOrder(raw.apps) : null;
  if (apps && 'error' in apps) return { error: `Apps: ${apps.error}` };
  const pages = raw.pages ? validatePages(raw.pages) : null;
  if (pages && 'error' in pages) return { error: `Pages: ${pages.error}` };
  const brand = raw.brand ? cleanBrand(raw.brand) : {};
  if ('error' in brand) return { error: `Name: ${brand.error}` };
  const notes = cleanNotes(raw.notes);
  if ('error' in notes) return { error: `Notes: ${notes.error}` };
  // Thresholds set in the environment win, so a file's own are only checked against the rest.
  const thresholds = raw.thresholds && !demo ? checkThresholds(raw.thresholds) : null;
  if (thresholds && 'error' in thresholds) return { error: `Alerts: ${thresholds.error}` };
  return {
    plan: {
      board: board ? board.board : null,
      boards: boards.boards,
      apps: apps ? apps.order : null,
      pages: pages ? pages.pages : {},
      brand,
      notes: raw.notes != null ? notes.notes : null,
      thresholds: thresholds ? thresholds.values : null,
    },
  };
}

/** The stages of a restore, in the order they're written. */
export const RESTORE_STAGES = ['board', 'boards', 'apps', 'pages', 'brand', 'notes', 'thresholds'] as const;

/**
 * Write a checked setup in one transaction. When any stage throws, nothing is
 * written and the error goes to the caller. `after` runs once each stage is
 * written, inside the transaction; tests make it throw.
 */
export function applySetup(plan: SetupPlan, after: (stage: (typeof RESTORE_STAGES)[number]) => void = () => {}): void {
  try {
    transaction(() => {
      saveHome(plan.board);
      after('board');
      saveExtras(plan.boards);
      after('boards');
      kvSet('app-order', plan.apps ? sealOrder(plan.apps) : null);
      after('apps');
      kvSet('pages', plan.pages);
      after('pages');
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
