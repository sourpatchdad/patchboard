// How things are arranged and named, shared by every device: the saved look,
// boards, app order, pages, notes, alert thresholds and the brand name.

import type { Context, Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import { getSecret } from '../secrets.ts';
import { kvGet, kvSet, recordAudit } from '../db.ts';
import { boardList, boardRev, getBoard, isSaved, putBoard, removeBoard, revOf, UNREADABLE } from '../boards.ts';
import { COPY, copyKept, versionOf, versionsOf } from '../versions.ts';
import { householdOf } from '../household.ts';
import { type Board, noteKey, validateBoard, boardId, DEFAULT_BOARD } from '../../shared/board.ts';
import { who } from './util.ts';
import { pinnedEntities } from '../../shared/ha.ts';
import { config } from '../config.ts';
import { carryUnknown, validateOrder, type AppOrder } from '../../shared/order.ts';
import { sealOrder } from '../sealwidgets.ts';
import { setCatalogOrder, getCatalog } from '../catalog.ts';
import { validatePages, type Pages } from '../../shared/pages.ts';
import { validateMenu } from '../../shared/menu.ts';
import { catalogYaml } from '../../shared/catalog-yaml.ts';
import { NOTE_KEY } from '../restore.ts';
import { saveBoardNote } from '../board-notes.ts';
import { describeThresholds, saveThresholds } from '../setup.ts';
import { cleanBrand } from '../../shared/brand.ts';

export function registerLayout(app: Hono, { hub }: RouteDeps): void {
  // The last look saved on any device. A browser or home-screen app with no
  // saved look of its own starts from it (iOS keeps a home-screen app's
  // storage apart from Safari's, so without this a fresh install forgets).
  app.get('/api/appearance', (c) => c.json({ appearance: kvGet<unknown>('appearance') ?? null }));

  app.put('/api/appearance', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const text = await c.req.text();
    if (text.length > 16_000) return c.json({ error: 'The saved look is over 16,000 characters.' }, 413);
    let v: unknown;
    try {
      v = JSON.parse(text);
    } catch {
      return c.json({ error: 'Not JSON' }, 400);
    }
    if (!v || typeof v !== 'object' || Array.isArray(v)) return c.json({ error: 'Expected an object' }, 400);
    kvSet('appearance', v);
    return c.json({ ok: true });
  });

  // The Home board. Stored on the server so every device shows the same one.
  app.get('/api/boards', (c) => c.json({ boards: boardList() }));

  // `?base=` names the version a change began from. Someone else saved since:
  // nothing is written, and the answer carries theirs. Without it a save
  // writes as it always did, for scripts and tabs from before.
  const clash = (id: string, base: string | undefined) => {
    if (base === undefined || base === boardRev(id)) return null;
    const theirs = getBoard(id);
    return theirs ? { error: 'Changed on another device', clash: true, ...theirs, rev: boardRev(id) } : { error: 'Deleted on another device', clash: true, gone: true };
  };

  app.get('/api/boards/:id', (c) => {
    const found = getBoard(c.req.param('id'));
    if (!found) return c.json({ error: 'No such board' }, 404);
    if (found.unreadable) return c.json({ error: UNREADABLE, unreadable: true }, 409);
    if (!householdOf(c)) return c.json({ ...found, rev: boardRev(c.req.param('id')) });
    // What this version doesn't know may hold a key, so a household device doesn't get it.
    const plain = validateBoard(found.board, false);
    return 'board' in plain ? c.json({ ...found, board: plain.board }) : c.json({ error: UNREADABLE, unreadable: true }, 409);
  });

  // Boards made lately, by the name each request gave itself: one sent again
  // because its answer got lost opens the board it made instead of a second.
  const madeLately = new Map<string, string>();

  // Add a board. The server picks its address from its name. `?from=` is the
  // board it is a copy of: the text of its Notes widgets comes along.
  app.post('/api/boards', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const v = validateBoard(await c.req.json().catch(() => null));
    if ('error' in v) return c.json({ error: v.error }, 400);
    if (!v.board.name) return c.json({ error: 'Give it a name' }, 400);
    const once = c.req.query('once')?.slice(0, 80);
    const made = once ? madeLately.get(once) : undefined;
    const there = made ? getBoard(made) : null;
    if (made && there) return c.json({ id: made, board: there.board });
    const id = boardId(v.board.name, boardList().map((b) => b.id));
    const put = putBoard(id, v.board);
    if ('error' in put) return c.json({ error: put.error }, 400);
    if (once) {
      madeLately.set(once, id);
      if (madeLately.size > 100) madeLately.delete(madeLately.keys().next().value!);
    }
    const from = c.req.query('from');
    const notes = from ? (kvGet<Record<string, unknown>>('board-notes') ?? {}) : {};
    const copied = v.board.widgets.flatMap((w) => (notes[noteKey(from!, w.id)] ? [[noteKey(id, w.id), notes[noteKey(from!, w.id)]] as const] : []));
    if (copied.length) kvSet('board-notes', { ...notes, ...Object.fromEntries(copied) });
    recordAudit(who(c), 'board.add', id, v.board.name);
    // Entities pinned just now show at once, not at Home Assistant's next poll.
    if (pinnedEntities(v.board).size) void hub.pollNow('homeassistant');
    hub.emitBoards();
    return c.json({ id, board: put.board });
  });

  // Save a board.
  app.put('/api/boards/:id', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const id = c.req.param('id');
    const v = validateBoard(await c.req.json().catch(() => null));
    if ('error' in v) return c.json({ error: v.error }, 400);
    const now = getBoard(id);
    const base = c.req.query('base');
    if (!now) return base === undefined ? c.json({ error: 'No such board' }, 404) : c.json(clash(id, base), 409);
    if (now.unreadable) return c.json({ error: UNREADABLE, unreadable: true }, 409);
    const other = clash(id, base);
    if (other) return isSaved(id, v.board) ? c.json({ ...now, rev: boardRev(id) }) : c.json(other, 409);
    const put = putBoard(id, v.board, { who: who(c) });
    if ('error' in put) return c.json({ error: put.error }, 400);
    recordAudit(who(c), 'board.save', id, `${v.board.widgets.length} widgets`);
    // Entities pinned just now show at once, not at Home Assistant's next poll.
    if (pinnedEntities(v.board).size) void hub.pollNow('homeassistant');
    hub.emitBoards(id);
    // Newly pinned Home Assistant entities show up without waiting for the next poll.
    if (config.homeassistant || config.demo) void hub.pollNow('homeassistant');
    return c.json({ board: put.board, custom: true, rev: boardRev(id) });
  });

  // Home goes back to the default; any other board is deleted. One that can't be
  // read goes only when the page that says so asks (`?unreadable=1`).
  app.delete('/api/boards/:id', (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const id = c.req.param('id');
    if (getBoard(id)?.unreadable && c.req.query('unreadable') !== '1') return c.json({ error: UNREADABLE, unreadable: true }, 409);
    const other = getBoard(id) ? clash(id, c.req.query('base')) : null;
    if (other) return c.json(other, 409);
    if (!removeBoard(id, { who: who(c) })) return c.json({ error: 'No such board' }, 404);
    recordAudit(who(c), id === 'home' ? 'board.reset' : 'board.delete', id);
    hub.emitBoards(id);
    const now = getBoard(id);
    return c.json(now ? { ...now, rev: boardRev(id) } : { deleted: true });
  });

  // The last versions of a board. Their own address, since a household device
  // reads everything under /api/boards/ and nothing here is for it.
  app.get('/api/board-versions/:id', (c) => {
    const id = c.req.param('id');
    const now = getBoard(id);
    if (!now) return c.json({ error: 'No such board' }, 404);
    return c.json({ versions: versionsOf(id, now.custom && !now.unreadable ? now.board : null), ...(copyKept() ? { copy: COPY } : {}) });
  });

  const oldVersion = (id: string, version: string): { at: number; board: Board; custom: boolean } | { error: string; status: 404 | 409 } => {
    const kept = getBoard(id) && /^\d{1,15}$/.test(version) ? versionOf(id, Number(version)) : undefined;
    if (!kept) return { error: "That version isn't kept any more.", status: 404 };
    if (kept.data === null) return { at: kept.at, board: DEFAULT_BOARD, custom: false };
    const v = validateBoard(kept.data);
    return 'board' in v ? { at: kept.at, board: v.board, custom: true } : { error: "This Patchboard can't read that version.", status: 409 };
  };

  app.get('/api/board-versions/:id/:version', (c) => {
    const old = oldVersion(c.req.param('id'), c.req.param('version'));
    return 'error' in old ? c.json({ error: old.error }, old.status) : c.json(old);
  });
}

export function registerLayoutSettings(app: Hono, { hub }: RouteDeps): void {
  /** Names the app layout saved now. `?base=` names the one a change began from, as for a board. */
  const orderRev = () => revOf(kvGet<AppOrder>('app-order') ?? null);
  const changedSince = (c: Context) => c.req.query('base') !== undefined && c.req.query('base') !== orderRev();

  // The order apps appear in, when rearranged in the UI. Applied to the catalog
  // on the server so every view and every device agrees.
  app.put('/api/app-order', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const v = validateOrder(await c.req.json().catch(() => null));
    if ('error' in v) return c.json({ error: v.error }, 400);
    const saved = kvGet<AppOrder>('app-order');
    // Saved by a newer version, or damaged: replacing it would lose it. Starting over (DELETE) is a choice someone makes.
    if (saved && 'error' in validateOrder(saved)) return c.json({ error: "This Patchboard can't read the saved apps. A newer version saved them, or the saved copy is damaged. Nothing has changed." }, 409);
    const order = carryUnknown(v.order, saved);
    const whole = validateOrder(order);
    if ('error' in whole) return c.json({ error: whole.error }, 400);
    if (changedSince(c)) {
      // The same save sent again because its answer got lost, or someone else's in between.
      let keys = true;
      const as = saved && sealOrder(order, (name, value) => {
        if (getSecret(name) !== value) keys = false;
      });
      if (as && keys && JSON.stringify(as) === JSON.stringify(saved)) return c.json({ ok: true });
      return c.json({ error: 'Changed on another device', clash: true, rev: orderRev() }, 409);
    }
    kvSet('app-order', sealOrder(order));
    setCatalogOrder(v.order);
    hub.emitCatalog();
    recordAudit(who(c), 'apps.order', 'apps', `${v.order.added?.length ?? 0} added, ${v.order.hidden?.length ?? 0} hidden`);
    return c.json({ ok: true });
  });

  // Its version goes in a header, since the answer is the layout itself.
  app.get('/api/app-order', (c) => {
    const saved = kvGet<AppOrder>('app-order') ?? null;
    if (!householdOf(c)) return c.json(saved, 200, { 'X-Patchboard-Rev': orderRev(), 'Cache-Control': 'no-store' });
    if (!saved) return c.json(null);
    // As for a board: a household device gets only what this version knows.
    const plain = validateOrder(saved, false);
    return c.json('order' in plain ? plain.order : null);
  });

  app.delete('/api/app-order', (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (changedSince(c)) return c.json({ error: 'Changed on another device', clash: true, rev: orderRev() }, 409);
    kvSet('app-order', null);
    setCatalogOrder(null);
    hub.emitCatalog();
    recordAudit(who(c), 'apps.order.reset', 'apps');
    return c.json({ ok: true });
  })

  // What each page shows. One page at a time, so two tabs editing different
  // pages don't overwrite each other.
  app.put('/api/pages/:id', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const id = c.req.param('id');
    const v = validatePages({ [id]: await c.req.json().catch(() => null) });
    if ('error' in v) return c.json({ error: v.error }, 400);
    const pages = { ...(kvGet<Pages>('pages') ?? {}), ...v.pages };
    kvSet('pages', pages);
    hub.emitPages(pages);
    recordAudit(who(c), 'pages.save', id);
    return c.json({ ok: true });
  });

  // The menu's order and what it leaves out, for every device (shared/menu.ts).
  app.put('/api/menu', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const v = validateMenu(await c.req.json().catch(() => null));
    if ('error' in v) return c.json({ error: v.error }, 400);
    kvSet('menu', v.menu);
    hub.emitMenu(v.menu);
    recordAudit(who(c), 'menu.save', 'menu');
    return c.json({ menu: v.menu });
  });

  // The catalog as arranged in the UI, as a services.yaml to keep in git.
  app.get('/api/catalog/yaml', (c) =>
    c.body(catalogYaml(getCatalog()), 200, {
      'Content-Type': 'text/yaml; charset=utf-8',
      'Content-Disposition': 'attachment; filename="services.yaml"',
    }),
  );

  // The whole setup as one file: board, app layout, page settings. Keys stay
  // out; setups refer to them by name, so you paste them again after a move.
  app.get('/api/notes', (c) => c.json(kvGet<Record<string, { text: string; at: number }>>('board-notes') ?? {}));

  app.put('/api/notes/:id', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const id = c.req.param('id');
    if (!NOTE_KEY.test(id)) return c.json({ error: 'Bad note id' }, 400);
    const body = await c.req.json<{ text?: unknown; base?: unknown }>().catch(() => ({}) as { text?: unknown; base?: unknown });
    if (typeof body.text !== 'string' || body.text.length > 20_000) return c.json({ error: 'A note is text, up to 20,000 characters' }, 400);
    const r = saveBoardNote(id, body.text, typeof body.base === 'number' ? body.base : undefined);
    if ('conflict' in r) return c.json({ error: 'Changed on another device', note: r.conflict }, 409);
    return c.json(r.note);
  });

  // Alert thresholds, shared by every device.
  app.get('/api/setup/thresholds', (c) => c.json({ thresholds: describeThresholds() }));

  app.put('/api/setup/thresholds', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (config.demo) return c.json({ error: "Demo mode doesn't save settings." }, 400);
    const r = saveThresholds(await c.req.json().catch(() => null));
    if ('error' in r) return c.json({ error: r.error }, 400);
    recordAudit(who(c), 'setup.thresholds', 'alerts');
    hub.refreshAlerts();
    return c.json({ thresholds: describeThresholds() });
  });

  // The name in the header and tab, for every device.
  app.put('/api/brand', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const b = cleanBrand(await c.req.json().catch(() => null));
    if ('error' in b) return c.json({ error: b.error }, 400);
    kvSet('brand', b);
    hub.emitBrand(b);
    recordAudit(who(c), 'brand.save', 'look', b.name ?? 'Patchboard');
    return c.json({ brand: b });
  });
}
