// Notes widgets: one shared text per widget, keyed by board and widget
// (noteKey). Two devices can edit one note, so a save names the copy it
// started from and is refused when another device saved since.

import { kvGet, kvSet } from './db.ts';

export type BoardNote = { text: string; at: number };

/**
 * Save one note. `base`: when the copy this edit started from was saved, 0
 * for a note not written yet. Saved since by another device: nothing is
 * written, and the answer carries theirs. Without `base` it writes as before.
 */
export function saveBoardNote(id: string, text: string, base?: number): { note: BoardNote } | { conflict: BoardNote } {
  const all = kvGet<Record<string, BoardNote>>('board-notes') ?? {};
  if (base !== undefined && base !== (all[id]?.at ?? 0)) return { conflict: all[id] ?? { text: '', at: 0 } };
  // Strictly later than the copy it replaces, so two saves in one millisecond still differ.
  all[id] = { text, at: Math.max(Date.now(), (all[id]?.at ?? 0) + 1) };
  kvSet('board-notes', all);
  return { note: all[id] };
}
