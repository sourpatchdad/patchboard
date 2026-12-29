// What a save changed on a board, in a few plain facts: the saved versions of
// a board say so, and so do Undo and a draft that is offered back. Facts, not
// sentences: the browser says them in its own language.

import type { Board, Widget } from './board.ts';

/** A widget as a change names it: its type, and the name someone gave it. */
export interface Named {
  type: string;
  title?: string;
}

export type ChangeKind =
  | 'added'
  | 'removed'
  | 'moved'
  | 'size'
  | 'settings'
  | 'name'
  | 'columns'
  | 'fit'
  | 'wall'
  | 'look'
  /** The order or arrangement a phone or a smaller screen keeps for itself. */
  | 'narrow'
  /** Something this version doesn't know, or a difference with no name. */
  | 'other'
  /** Not a comparison: how the version came to be. */
  | 'first'
  | 'default'
  | 'restored'
  | 'imported';

export interface BoardChange {
  kind: ChangeKind;
  /** The widgets it happened to, a few of them. */
  widgets?: Named[];
  /** How many more. */
  more?: number;
  /** `restored`: when the version put back was saved. */
  at?: number;
}

const NAMED = 3;
const named = (w: Widget): Named => (typeof w.config?.title === 'string' && w.config.title ? { type: w.type, title: w.config.title.slice(0, 60) } : { type: w.type });
const list = (kind: ChangeKind, ws: Widget[]): BoardChange[] => (ws.length ? [{ kind, widgets: ws.slice(0, NAMED).map(named), ...(ws.length > NAMED ? { more: ws.length - NAMED } : {}) }] : []);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The fewest widgets that moved: those outside the longest run that kept its order. */
function moved(from: Widget[], to: Widget[]): Set<string> {
  const at = new Map(from.map((w, i) => [w.id, i]));
  const both = to.filter((w) => at.has(w.id));
  const seq = both.map((w) => at.get(w.id)!);
  const best = seq.map(() => 1);
  const prev = seq.map(() => -1);
  let end = -1;
  for (let i = 0; i < seq.length; i++) {
    for (let j = 0; j < i; j++) if (seq[j] < seq[i] && best[j] + 1 > best[i]) [best[i], prev[i]] = [best[j] + 1, j];
    if (end < 0 || best[i] > best[end]) end = i;
  }
  const kept = new Set<string>();
  for (let i = end; i >= 0; i = prev[i]) kept.add(both[i].id);
  return new Set(both.filter((w) => !kept.has(w.id)).map((w) => w.id));
}

/** What differs between two versions of a board, the most telling first. Empty when nothing does. */
export function boardChanges(from: Board, to: Board): BoardChange[] {
  const before = new Map(from.widgets.map((w) => [w.id, w]));
  const after = new Set(to.widgets.map((w) => w.id));
  const added = to.widgets.filter((w) => !before.has(w.id));
  const removed = from.widgets.filter((w) => !after.has(w.id));
  const stay = to.widgets.filter((w) => before.has(w.id));
  const went = moved(from.widgets, to.widgets);
  const columns = !same(from.columns, to.columns);
  const size = stay.filter((w) => {
    const was = before.get(w.id)!;
    // Going to fewer columns narrows the widest cards: that is the columns' doing.
    return !same(was.span, w.span) && !(columns && was.span !== undefined && was.span > (to.columns ?? 3));
  });
  const place = stay.filter((w) => went.has(w.id) || (!columns && !same(before.get(w.id)!.column, w.column) && !size.includes(w)));
  const settings = stay.filter((w) => !same(before.get(w.id)!.config, w.config));
  const out = [
    ...list('added', added),
    ...list('removed', removed),
    ...list('moved', place),
    ...list('size', size),
    ...list('settings', settings),
    ...(same(from.name, to.name) ? [] : [{ kind: 'name' as const }]),
    ...(columns ? [{ kind: 'columns' as const }] : []),
    ...(same(from.fit, to.fit) ? [] : [{ kind: 'fit' as const }]),
    ...(same(from.wall, to.wall) ? [] : [{ kind: 'wall' as const }]),
    ...(same(from.look, to.look) ? [] : [{ kind: 'look' as const }]),
    // Adding or removing a card touches these too, and is not a change of its own.
    ...(added.length || removed.length || (same(from.phone, to.phone) && same(from.narrow, to.narrow)) ? [] : [{ kind: 'narrow' as const }]),
  ];
  return out.length || same(from, to) ? out : [{ kind: 'other' }];
}

const KINDS = new Set<string>(['added', 'removed', 'moved', 'size', 'settings', 'name', 'columns', 'fit', 'wall', 'look', 'narrow', 'other', 'first', 'default', 'restored', 'imported']);

/** Changes read back from storage: one a newer version wrote in a way this one doesn't know reads as `other`. */
export function readChanges(raw: unknown): BoardChange[] {
  if (!Array.isArray(raw)) return [{ kind: 'other' }];
  return raw.slice(0, 12).map((c): BoardChange => {
    const r = (c && typeof c === 'object' ? c : {}) as Partial<BoardChange>;
    if (typeof r.kind !== 'string' || !KINDS.has(r.kind)) return { kind: 'other' };
    const widgets = Array.isArray(r.widgets) ? r.widgets.filter((w) => typeof w?.type === 'string').map((w) => ({ type: w.type, ...(typeof w.title === 'string' ? { title: w.title } : {}) })) : [];
    return { kind: r.kind, ...(widgets.length ? { widgets } : {}), ...(typeof r.more === 'number' ? { more: r.more } : {}), ...(typeof r.at === 'number' ? { at: r.at } : {}) };
  });
}
