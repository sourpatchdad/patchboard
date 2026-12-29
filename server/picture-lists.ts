// What each Pictures widget shows. The browser says which board and which
// widget, and the server reads the rest from what is saved: Immich's own
// pictures are named by ids, and its key opens every one of them, so an id is
// only served while it is on a list handed out here.

import { savedBoards, savedHome } from './boards.ts';
import { boardList } from './boards.ts';
import { config } from './config.ts';
import { immichPictures, type ImmichAsk, type ImmichPicture } from './adapters/immich.ts';
import { ownPictures } from './pictures.ts';
import { DEMO_PICTURES } from './demo-pictures.ts';
import type { Widget } from '../shared/board.ts';
import type { WidgetPictures } from '../shared/pictures.ts';

type Config = Record<string, string> | undefined;

/** Every Pictures widget on a saved board, with the board's name. */
function pictureWidgets(): { board: string; name: string; w: Widget }[] {
  const names = new Map(boardList().map((b) => [b.id, b.name]));
  const home = savedHome();
  return [...(home ? [{ id: 'home', board: home }] : []), ...savedBoards().filter((b) => b.id !== 'home')].flatMap(({ id, board }) =>
    board.widgets.filter((w) => w.type === 'pictures').map((w) => ({ board: id, name: names.get(id) ?? id, w })),
  );
}

const ticked = (c: Config): string[] => (c?.pictures ?? '').split('\n').filter(Boolean);
/** The person's own that this widget shows: the ticked ones, or all when none is. */
const ownOf = (c: Config, kept: string[]): string[] => {
  const want = ticked(c);
  return want.length ? want.filter((f) => kept.includes(f)) : kept;
};

/** What a widget asks Immich for, or null when it shows the person's own. */
export function askOf(c: Config): ImmichAsk | null {
  if (c?.from === 'favorites' || c?.from === 'thisday' || c?.from === 'library') return { from: c.from };
  if (c?.from === 'album') return { from: 'album', album: c.album };
  return null;
}

/** The boards whose Pictures widgets show each of the person's own. */
export function boardsShowing(kept: string[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const { name, w } of pictureWidgets()) if (!askOf(w.config)) for (const f of ownOf(w.config, kept)) out.set(f, [...new Set([...(out.get(f) ?? []), name])]);
  return out;
}

const FRESH = 60 * 60_000;
/** After a failure, how long until Immich is asked again. */
const AGAIN = 30_000;
const LISTS_MAX = 40;

interface List {
  at: number;
  pictures: ImmichPicture[];
  /** This list's and the one before it, for a page that still shows that. */
  served: Set<string>;
  failed?: { at: number; error: Error };
}
const lists = new Map<string, List>();
const asking = new Map<string, Promise<List>>();

const today = (now: number) => {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** One list for every widget that asks the same, on one connection. */
const keyOf = (ask: ImmichAsk, now: number) => JSON.stringify([config.immich?.url, ask.from, ask.album ?? '', ask.from === 'thisday' ? today(now) : '']);

async function listOf(ask: ImmichAsk, now = Date.now()): Promise<List> {
  const key = keyOf(ask, now);
  const have = lists.get(key);
  if (have && now - have.at < FRESH) return have;
  // Immich is out of reach: what it said last still stands.
  if (have?.failed && now - have.failed.at < AGAIN) {
    if (have.pictures.length) return have;
    throw have.failed.error;
  }
  const busy = asking.get(key);
  if (busy) return busy;
  const ask1 = immichPictures(ask, today(now))
    .then((pictures) => {
      const list: List = { at: now, pictures, served: new Set([...(have?.pictures ?? []), ...pictures].map((p) => p.id)) };
      lists.delete(key);
      lists.set(key, list);
      while (lists.size > LISTS_MAX) lists.delete(lists.keys().next().value!);
      return list;
    })
    .catch((error: Error) => {
      const list: List = { at: 0, pictures: [], served: new Set(), ...have, failed: { at: now, error } };
      lists.set(key, list);
      if (list.pictures.length) return list;
      throw error;
    })
    .finally(() => asking.delete(key));
  asking.set(key, ask1);
  return ask1;
}

/** What a widget with these settings shows now. */
export async function picturesFor(c: Config): Promise<WidgetPictures> {
  if (config.demo) return { pictures: DEMO_PICTURES.map((_, i) => ({ src: `/api/img/own/demo-${i + 1}.svg`, ...(c?.from === 'thisday' ? { year: new Date().getFullYear() - i - 1 } : {}) })) };
  const ask = askOf(c);
  if (!ask) return { pictures: ownOf(c, ownPictures().map((p) => p.file)).map((f) => ({ src: `/api/img/own/${f}` })) };
  if (!config.immich) return { pictures: [], needs: 'immich' };
  if (ask.from === 'album' && !ask.album) return { pictures: [], needs: 'album' };
  return { pictures: (await listOf(ask)).pictures.map((p) => ({ src: `/api/img/immich/${p.id}`, ...(p.year ? { year: p.year } : {}) })) };
}

/** What the widget saved under this board and id shows, or null when there is none. */
export function savedPictures(board: string, id: string): Promise<WidgetPictures> | null {
  const found = pictureWidgets().find((x) => x.board === board && x.w.id === id);
  return found ? picturesFor(found.w.config) : null;
}

/** Whether a household device may see one of the person's own: only while a saved board shows it. */
export function ownOnBoard(file: string): boolean {
  return boardsShowing(ownPictures().map((p) => p.file)).has(file);
}

/**
 * Whether this id of Immich's is on a list handed out: for a household device
 * a list some saved board shows, for anyone else any list.
 */
export function immichHanded(id: string, onBoardsOnly: boolean, now = Date.now()): boolean {
  if (!onBoardsOnly) return [...lists.values()].some((l) => l.served.has(id));
  return pictureWidgets().some(({ w }) => {
    const ask = askOf(w.config);
    return !!ask && !!lists.get(keyOf(ask, now))?.served.has(id);
  });
}

/** For tests. */
export const forgetLists = (): void => lists.clear();
