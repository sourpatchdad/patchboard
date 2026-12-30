// Saving a board against the version it began from, so a save never replaces
// one that someone else saved in between.

import type { Board } from '../../shared/board.ts';
import { t } from './i18n.ts';
import { send } from './send.ts';

/** A board as the server has it. `rev` names this version of it; a household device gets none. */
export interface Loaded {
  board: Board;
  custom: boolean;
  rev?: string;
}

/** What someone else saved since: their version, or null when they deleted the board. */
export interface Clash {
  theirs: Loaded | null;
}

const at = (id: string, base?: string) => `/api/boards/${encodeURIComponent(id)}${base ? `?base=${encodeURIComponent(base)}` : ''}`;

/** Save a board, or with null reset Home or delete another one. `base`: the version it began from. */
export async function putBoard(id: string, board: Board | null, base?: string): Promise<{ saved: Loaded | null } | { clash: Clash } | { error: string }> {
  const sent = await send<Partial<Loaded>>(at(id, base), { method: board ? 'PUT' : 'DELETE', body: board ?? undefined });
  if (sent.ok) return { saved: sent.data.board ? { board: sent.data.board, custom: !!sent.data.custom, rev: sent.data.rev } : null };
  if (sent.status === 409 && sent.body?.clash) return { clash: { theirs: sent.body.gone ? null : (sent.body as unknown as Loaded) } };
  return { error: sent.error };
}

/** Changes to one board go one after another, so a quick run of them ends on the last. */
const line = new Map<string, Promise<unknown>>();

/**
 * One small change to a board as it is on the server now, such as a widget
 * added or its colors: read it, change it, save it. Someone saving in between
 * gets the change on top of theirs. Null from `change` means there is nothing to do.
 */
export function changeBoard(id: string, change: (b: Board) => Board | null): Promise<{ board: Board } | { error: string }> {
  const run = async (): Promise<{ board: Board } | { error: string }> => {
    let now: Loaded;
    try {
      const res = await fetch(at(id), { signal: AbortSignal.timeout(20_000) });
      const body = (await res.json()) as Loaded & { error?: string };
      if (!res.ok || !Array.isArray(body.board?.widgets)) return { error: body.error ?? t("Couldn't load that board.") };
      now = body;
    } catch {
      return { error: t("Couldn't load that board.") };
    }
    for (let left = 3; left > 0; left--) {
      const next = change(now.board);
      if (!next) return { board: now.board };
      const put = await putBoard(id, next, now.rev);
      if ('saved' in put) return { board: put.saved?.board ?? next };
      if ('error' in put) return put;
      if (!put.clash.theirs) return { error: t('Someone deleted that board.') };
      now = put.clash.theirs;
    }
    return { error: t('That board keeps changing on another device. Try again.') };
  };
  const mine = (line.get(id) ?? Promise.resolve()).then(run, run);
  line.set(id, mine);
  return mine;
}

/** A try to add a board that may have worked: what it sent, and the name it gave itself. */
export type Tried = { current: { sent: string; once: string } | null };

/**
 * Add a board. Sent again with nothing changed, it carries the same name for
 * itself, so a try whose answer got lost is found and never made twice. With
 * anything changed it is a board of its own. `from`: the board it copies, for
 * the text of its notes.
 */
export async function addBoard(name: string, board: Board, tried: Tried, from?: string): Promise<{ id: string } | { error: string }> {
  const body = { ...board, name };
  const sent = JSON.stringify(body);
  if (tried.current?.sent !== sent) tried.current = { sent, once: Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('') };
  const r = await send<{ id: string }>(`/api/boards?once=${tried.current.once}${from ? `&from=${encodeURIComponent(from)}` : ''}`, { body });
  if (!r.ok) return { error: r.error };
  tried.current = null;
  return { id: r.data.id };
}
