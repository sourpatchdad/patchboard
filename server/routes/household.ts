// Household devices: making, renaming and removing each device's link, and
// what a device shows. Joining by link is in public.ts.

import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import { householdDevices, householdNames, setHouseholdNames, addHouseholdDevice, newPanelToken, newJoinToken, cleanLook, setHouseholdView, removeHouseholdDevice } from '../household.ts';
import { recordAudit } from '../db.ts';
import { who } from './util.ts';
import { getBoard } from '../boards.ts';
import { MAX_PAGES } from '../../shared/wall.ts';

export function registerHousehold(app: Hono, { hub }: RouteDeps): void {
  // Household devices: a link per device, made and removed here.
  app.get('/api/household', (c) => c.json(householdDevices()));
  // What every household device may be told. Off: the server leaves out who
  // watches, listens and asks before anything is sent.
  app.get('/api/household-settings', (c) => c.json({ names: householdNames() }));
  app.put('/api/household-settings', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const { names } = (await c.req.json().catch(() => ({}))) as { names?: unknown };
    if (typeof names !== 'boolean') return c.json({ error: 'Send names as true or false' }, 400);
    setHouseholdNames(names);
    recordAudit(who(c), 'household.names', 'household', names ? 'shown' : 'hidden');
    hub.resend();
    return c.json({ names });
  });

  app.post('/api/household', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const body = (await c.req.json().catch(() => ({}))) as { name?: unknown };
    const made = addHouseholdDevice(typeof body.name === 'string' ? body.name : '');
    if ('error' in made) return c.json(made, 400);
    recordAudit(who(c), 'household.add', made.id, typeof body.name === 'string' ? body.name.trim().slice(0, 40) : '');
    return c.json({ id: made.id, path: `/join/${made.token}`, panel: `/panel/${newPanelToken(made.id)}.png` });
  });

  // A fresh link for a device; the old one stops working at once.
  app.post('/api/household/:id/link', (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const token = newJoinToken(c.req.param('id'));
    if (!token) return c.json({ error: 'No such device' }, 404);
    recordAudit(who(c), 'household.link', c.req.param('id'), '');
    return c.json({ path: `/join/${token}` });
  });

  // A fresh panel address for a device; the old one stops working.
  app.post('/api/household/:id/panel', (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const token = newPanelToken(c.req.param('id'));
    if (!token) return c.json({ error: 'No such device' }, 404);
    recordAudit(who(c), 'household.panel', c.req.param('id'), '');
    return c.json({ panel: `/panel/${token}.png` });
  });
  // Where a device opens, the pages it swipes through, the Monitor's color and
  // its night hours, from Settings; the device follows at once.
  const OPENS = new Set(['/', '/server', '/monitor', '/upcoming', '/reading', '/weather']);
  const isPlace = (v: unknown): v is string => {
    if (typeof v !== 'string') return false;
    if (OPENS.has(v) || (/^\/b\/[\w-]+$/.test(v) && !!getBoard(v.slice(3)))) return true;
    // One widget on its own: /w/<board>/<widget>, for a widget that's on that board.
    const one = /^\/w\/([\w-]+)\/([\w-]+)$/.exec(v);
    return !!one && !!getBoard(one[1])?.board.widgets.some((w) => w.id === one[2]);
  };
  app.put('/api/household/:id', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const body = (await c.req.json().catch(() => ({}))) as { name?: unknown; opens?: unknown; pages?: unknown; rotate?: unknown; tint?: unknown; dim?: unknown; screen?: unknown; trouble?: unknown; look?: unknown };
    let name: string | undefined;
    if (body.name !== undefined) {
      name = typeof body.name === 'string' ? body.name.replace(/\s+/g, ' ').trim() : '';
      if (!name || name.length > 40) return c.json({ error: 'Give the device a name of up to 40 characters.' }, 400);
    }
    let opens: string | null | undefined;
    if (body.opens !== undefined) {
      if (body.opens === null || body.opens === '') opens = null;
      else if (isPlace(body.opens)) opens = body.opens;
      else return c.json({ error: 'Pick a page or a board that exists' }, 400);
    }
    const tint = body.tint === undefined ? undefined : body.tint === 'blue' || body.tint === 'color' ? body.tint : null;
    let pages: string[] | null | undefined;
    if (body.pages !== undefined) {
      if (body.pages === null) pages = null;
      else if (Array.isArray(body.pages) && body.pages.length <= MAX_PAGES && body.pages.every(isPlace)) pages = body.pages;
      else return c.json({ error: 'Pick pages and boards that exist' }, 400);
    }
    const rotate = body.rotate === undefined ? undefined : typeof body.rotate === 'number' ? body.rotate : null;
    const dim = body.dim === undefined ? undefined : typeof body.dim === 'string' ? body.dim : null;
    const screen = body.screen === undefined ? undefined : body.screen === 'eink' || body.screen === 'eink-color' ? body.screen : null;
    const trouble = body.trouble === undefined ? undefined : body.trouble === 'here' || body.trouble === 'none' ? body.trouble : null;
    const look = body.look === undefined ? undefined : (cleanLook(body.look) ?? null);
    const view = setHouseholdView(c.req.param('id'), { name, opens, pages, rotate, tint, dim, screen, trouble, look });
    if (!view) return c.json({ error: 'No such device' }, 404);
    recordAudit(who(c), 'household.view', c.req.param('id'), [[view.opens ?? 'wherever', ...(view.pages ?? [])].join(' > '), view.rotate ? `turns every ${view.rotate}s` : '', view.tint ?? 'gray', view.dim ? `dims ${view.dim}` : 'never dims', view.screen === 'eink' ? 'e-ink' : '', view.trouble === 'here' ? 'problems with what the house uses' : view.trouble === 'none' ? 'no problems shown' : '', name ? `named ${name}` : '', view.look ? `look ${Object.entries(view.look).map(([k, v]) => `${k} ${v}`).join(' ')}` : ''].filter(Boolean).join(', '));
    hub.emitHousehold(c.req.param('id'), view);
    // What it shows of the problems changed: the right ones follow at once.
    if (trouble !== undefined) hub.refreshAlerts(true);
    return c.json(view);
  });
  app.delete('/api/household/:id', (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (!removeHouseholdDevice(c.req.param('id'))) return c.json({ error: 'No such device' }, 404);
    recordAudit(who(c), 'household.remove', c.req.param('id'), '');
    return c.json({ ok: true });
  });
}
