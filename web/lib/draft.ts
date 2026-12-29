// A board being arranged, kept on this device as it changes, so a reload, a
// crash or a phone that closed the app loses nothing. It is offered back
// where it was, with its undo steps, until someone goes on with it or
// discards it. It never goes to the server: only Save does that.

import type { Board } from '../../shared/board.ts';
import { validateBoard } from '../../shared/board.ts';
import type { JsonWidgetConfig } from '../../shared/jsonwidget.ts';
import { sealConfig } from '../../shared/sealconfig.ts';

/** A board while it is arranged. `sides`: the column each card is in with fewer columns than the board has, by how many. Never saved. */
export type Draft = Board & { sides?: Record<number, Record<string, number>> };

export interface Kept {
  /** This stretch of arranging. Another tab's, or a later one, has its own. */
  slot: string;
  tab: string;
  at: number;
  /** Someone is still at it, in a tab that is showing. */
  open: boolean;
  /** The saved version it began from, and that board. */
  base?: string;
  from: Board;
  draft: Draft;
  past: Draft[];
  next: Draft[];
  /** Widgets with a key typed in that isn't kept here: it has to be typed again. */
  keys?: string[];
}

const PREFIX = 'pb-draft:';
const DAY = 86_400_000;
const KEEP_FOR = 30 * DAY;
const STEPS = 30;
/** Undo steps go first when a full board with many of them gets large. */
const MOST = 1_500_000;
/** A tab that shows writes at every change. One that crashed never said it closed. */
const QUIET = 10 * 60_000;

const keyOf = (board: string, slot: string) => `${PREFIX}${board}:${slot}`;
export const newSlot = (): string => Math.random().toString(36).slice(2, 10);

/** This tab, through a reload. */
export function thisTab(): string {
  try {
    const was = sessionStorage.getItem('pb-tab');
    if (was) return was;
    const now = newSlot();
    sessionStorage.setItem('pb-tab', now);
    return now;
  } catch {
    return 'tab';
  }
}

/**
 * The board without a key typed into it: until the board is saved that is
 * still in the settings as typed, and a browser's storage is no place for one.
 */
export function withoutKeys(b: Draft, found: Set<string>): Draft {
  let changed = false;
  const widgets = b.widgets.map((w) => {
    if (w.type !== 'json' || !w.config?.json) return w;
    let cfg: JsonWidgetConfig;
    try {
      cfg = JSON.parse(w.config.json) as JsonWidgetConfig;
      const names: string[] = [];
      const sealed = sealConfig({ ...cfg, headers: cfg.headers ?? {}, url: cfg.url ?? '' }, '', w.id, (name) => void names.push(name));
      if (!sealed) return w;
      let json = JSON.stringify(sealed);
      for (const n of names) json = json.replaceAll(`\${secret:${n}}`, '');
      changed = true;
      found.add(w.id);
      return { ...w, config: { ...w.config, json } };
    } catch {
      // Not something that can be read, so nobody can say what in it is a key.
      changed = true;
      found.add(w.id);
      return { ...w, config: { ...w.config, json: '' } };
    }
  });
  return changed ? { ...b, widgets } : b;
}

/** When this browser last signed out. A page opened before that writes no draft: its board belongs to whoever left. */
const LEFT = 'pb-left';
const leftSince = (opened: number): boolean => {
  try {
    return Number(localStorage.getItem(LEFT)) > opened;
  } catch {
    return false;
  }
};

/** Keep a draft. False when this browser can't, so whoever leaves has to be asked. */
export function keepDraft(board: string, k: Omit<Kept, 'keys'>, opened = performance.timeOrigin): boolean {
  if (leftSince(opened)) return false;
  const found = new Set<string>();
  const clean = (b: Draft) => withoutKeys(b, found);
  const kept = { ...k, from: withoutKeys(k.from, new Set()), draft: clean(k.draft), past: k.past.slice(-STEPS).map(clean), next: k.next.slice(-STEPS).map(clean) };
  let text = '';
  for (;;) {
    text = JSON.stringify(found.size ? { ...kept, keys: [...found] } : kept);
    if (text.length <= MOST || !(kept.past.length + kept.next.length)) break;
    if (kept.next.length) kept.next = [];
    else kept.past = kept.past.slice(Math.ceil(kept.past.length / 2));
  }
  try {
    localStorage.setItem(keyOf(board, k.slot), text);
    return true;
  } catch {
    // Full: the draft matters more than its steps.
    try {
      localStorage.setItem(keyOf(board, k.slot), JSON.stringify({ ...kept, past: [], next: [], ...(found.size ? { keys: [...found] } : {}) }));
      return true;
    } catch {
      return false;
    }
  }
}

export function dropDraft(board: string, slot: string): void {
  try {
    localStorage.removeItem(keyOf(board, slot));
  } catch {}
}

/** A board that can be shown. Its unfinished widgets (no container picked, API numbers half set) wait to be finished: only Save needs them whole. */
const readable = (b: Draft): boolean => 'board' in validateBoard({ ...b, widgets: b.widgets.filter((w) => w?.type !== 'json' && w?.type !== 'container') });

function read(raw: string | null): Kept | null {
  try {
    const k = JSON.parse(raw ?? 'null') as Kept | null;
    if (!k || typeof k.slot !== 'string' || typeof k.at !== 'number' || !Array.isArray(k.past) || !Array.isArray(k.next)) return null;
    if (!Array.isArray(k.draft?.widgets) || !Array.isArray(k.from?.widgets) || !readable(k.draft)) return null;
    return k;
  } catch {
    return null;
  }
}

/** The newest draft of a board nobody is arranging any more, or null. */
export function keptDraft(board: string, now = Date.now(), tab = thisTab()): Kept | null {
  let best: Kept | null = null;
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(`${PREFIX}${board}:`)) continue;
      const k = read(localStorage.getItem(key));
      if (!k || now - k.at > KEEP_FOR) {
        localStorage.removeItem(key);
        continue;
      }
      // Open in another tab right now. In this one it can't be: this page has only just begun.
      if (k.open && k.tab !== tab && now - k.at < QUIET) continue;
      if (!best || k.at > best.at) best = k;
    }
  } catch {}
  return best;
}

/** Signing out leaves nothing of the boards behind, and another tab that is still open can't put any back. */
export function dropDrafts(now = Date.now()): void {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key);
    localStorage.setItem(LEFT, String(now));
  } catch {}
}
