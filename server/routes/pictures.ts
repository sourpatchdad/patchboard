// The Pictures widget: what it shows, the pictures themselves, and keeping,
// listing and deleting the person's own. A household device may ask only what
// a widget on a saved board shows, and gets only those pictures.

import type { Context, Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import { who } from './util.ts';
import { config } from '../config.ts';
import { recordAudit } from '../db.ts';
import { householdOf } from '../household.ts';
import { immichAlbums, IMMICH_ID, immichPicture } from '../adapters/immich.ts';
import { DEMO_PICTURES } from '../demo-pictures.ts';
import { boardsShowing, immichHanded, ownOnBoard, picturesFor, savedPictures } from '../picture-lists.ts';
import { dropPicture, keepPicture, ownPictures, readPicture } from '../pictures.ts';
import type { OwnPictures } from '../../shared/pictures.ts';

const DEMO_ALBUMS = [
  { id: '00000000-0000-4000-8000-000000000001', name: 'Holidays', count: 214 },
  { id: '00000000-0000-4000-8000-000000000002', name: 'The garden', count: 58 },
];

/** A day in this browser and nowhere between. A picture taken off a board isn't kept for long. */
const picture = (c: Context, data: Buffer | string, type: string) =>
  c.body(typeof data === 'string' ? data : new Uint8Array(data), 200, {
    'Content-Type': type,
    'Cache-Control': 'private, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    'Cross-Origin-Resource-Policy': 'same-origin',
  });

export function registerPictures(app: Hono, _deps: RouteDeps): void {
  const listed = (): OwnPictures => {
    const kept = ownPictures();
    const on = boardsShowing(kept.map((k) => k.file));
    return { pictures: kept.map((k) => ({ ...k, boards: on.get(k.file) ?? [] })), used: kept.reduce((n, k) => n + k.size, 0), ...(config.demo ? { demo: true as const } : {}) };
  };

  app.get('/api/pictures', (c) => c.json(listed()));

  app.post('/api/pictures', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (config.demo) return c.json({ error: "Demo mode doesn't keep pictures." }, 400);
    const r = keepPicture(Buffer.from(await c.req.arrayBuffer()));
    if ('error' in r) return c.json({ error: r.error }, r.status);
    recordAudit(who(c), 'picture.add', 'pictures');
    return c.json(r);
  });

  app.delete('/api/pictures/:file', (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (!dropPicture(c.req.param('file'))) return c.json({ error: 'No such picture' }, 404);
    recordAudit(who(c), 'picture.delete', 'pictures');
    return c.json(listed());
  });

  app.get('/api/pictures/albums', async (c) => {
    if (config.demo) return c.json({ albums: DEMO_ALBUMS });
    if (!config.immich) return c.json({ error: 'Immich is not connected.' }, 404);
    try {
      return c.json({ albums: await immichAlbums() });
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  });

  const answer = async (c: Context, list: Promise<unknown>) => {
    try {
      return c.json(await list);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  };

  // A widget not saved yet, by its settings: for whoever arranges the board, never a household device (server/household.ts).
  app.get('/api/pictures/try', (c) => answer(c, picturesFor({ from: c.req.query('from') ?? '', album: c.req.query('album') ?? '', pictures: c.req.query('pictures') ?? '' })));

  app.get('/api/pictures/of/:board/:widget', (c) => {
    const list = savedPictures(c.req.param('board'), c.req.param('widget'));
    return list ? answer(c, list) : c.json({ error: 'No such widget' }, 404);
  });

  app.get('/api/img/own/:file', (c) => {
    const file = c.req.param('file');
    // Drawn by us and shown by the gallery too, so every server has them.
    const demo = DEMO_PICTURES[Number(/^demo-(\d)\.svg$/.exec(file)?.[1]) - 1];
    if (demo) return picture(c, demo, 'image/svg+xml');
    if (householdOf(c) && !ownOnBoard(file)) return c.body(null, 404);
    const p = readPicture(file);
    return p ? picture(c, p.data, p.type) : c.body(null, 404);
  });

  app.get('/api/img/immich/:id', async (c) => {
    const id = c.req.param('id').toLowerCase();
    if (config.demo || !config.immich || !IMMICH_ID.test(id) || !immichHanded(id, !!householdOf(c))) return c.body(null, 404);
    try {
      const p = await immichPicture(id);
      return picture(c, p.data, p.type);
    } catch {
      return c.body(null, 404);
    }
  });
}
