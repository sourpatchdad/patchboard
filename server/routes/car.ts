// The car: sending it a command, and the built-in drawings of each model.

import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import { config } from '../config.ts';
import { isCarCommand, OPENS_CAR, checkLimit } from '../../shared/car-commands.ts';
import type { CarData } from '../../shared/types.ts';
import { demoCarCommand } from '../demo.ts';
import { tessieCommand } from '../adapters/tessie.ts';
import { recordAudit } from '../db.ts';
import { who } from './util.ts';
import { CAR_ART } from '../../shared/car-art.ts';
import { readFileSync } from 'node:fs';

export function registerCar(app: Hono, { hub }: RouteDeps): void {
  // Ask the car to do something: lock, open the frunk, start charging. Only a
  // car Tessie listed in its last poll, only from a full session (household
  // devices never reach here), and every command is audited.
  app.post('/api/car/:vin/command/:cmd', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (config.readOnly) return c.json({ error: 'Read-only' }, 403);
    const vin = c.req.param('vin');
    const cmd = c.req.param('cmd');
    if (!isCarCommand(cmd)) return c.json({ error: 'Unknown command' }, 400);
    // Unlocking or opening the car needs sign-in: an address anyone can reach never opens it.
    if (OPENS_CAR.includes(cmd) && config.auth.mode === 'none') return c.json({ error: 'Turn on sign-in to unlock or open the car from here' }, 403);
    const cars = (hub.snapshot().sources.tessie?.data as CarData | null)?.cars ?? [];
    if (!cars.some((x) => x.vin === vin)) return c.json({ error: 'No such car' }, 404);
    let percent: number | undefined;
    if (cmd === 'limit') {
      const body = (await c.req.json().catch(() => null)) as { percent?: unknown } | null;
      const p = checkLimit(body?.percent);
      if (p == null) return c.json({ error: 'A charge limit is 50 to 100%' }, 400);
      percent = p;
    }
    try {
      await (config.demo ? demoCarCommand(cmd, percent) : tessieCommand(vin, cmd, percent));
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
    recordAudit(who(c), `car.${cmd}`, percent != null ? `${vin}: ${percent}%` : vin);
    void hub.pollNow('tessie');
    return c.json({ ok: true });
  });

  // The built-in drawings of each car (shared/car-art.ts). Only names the
  // catalog lists are served, so the path never leaves server/car-art.
  app.get('/api/car-art/:car/:file', (c) => {
    const art = CAR_ART.find((a) => a.id === c.req.param('car'));
    const view = /^([a-z0-9]+)\.webp$/.exec(c.req.param('file'))?.[1];
    if (!art || !view || !art.views.some((v) => v.view === view)) return c.json({ error: 'No such drawing' }, 404);
    try {
      const data = readFileSync(new URL(`../car-art/${art.id}/${view}.webp`, import.meta.url));
      return c.body(data, 200, { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=86400' });
    } catch {
      return c.json({ error: 'No such drawing' }, 404);
    }
  });
}
