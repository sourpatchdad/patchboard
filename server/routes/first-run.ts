// What the first-run sheet asks of the server.

import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import { findPlaces, openChoiceNeeded, finishRefusal, finishFirstRun } from '../firstrun.ts';
import { config } from '../config.ts';
import { kvGet, recordAudit } from '../db.ts';
import { who } from './util.ts';

export function registerFirstRun(app: Hono, { hub }: RouteDeps): void {
  // First run (server/firstrun.ts): towns for the place search, and the sheet done.
  app.get('/api/places', async (c) => {
    try {
      return c.json({ places: await findPlaces(c.req.query('q') ?? '', c.req.query('lang') ?? 'en', config.demo) });
    } catch {
      return c.json({ error: "Can't search places right now. Try again, or set it later in Settings." }, 502);
    }
  });
  app.post('/api/first-run/done', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    // Sign-in off on a new install: finishing needs the choice made on the sheet (server/firstrun.ts).
    const needed = openChoiceNeeded();
    const refused = finishRefusal(await c.req.json().catch(() => null), needed);
    if (refused) return c.json({ error: refused, needs: 'open' }, 400);
    finishFirstRun();
    hub.emitBrand(kvGet('brand') ?? {});
    recordAudit(who(c), 'setup.first-run', 'patchboard', needed ? 'Chose no sign-in' : undefined);
    return c.json({ ok: true });
  });
}
