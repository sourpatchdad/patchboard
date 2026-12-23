// Pictures from other services, fetched with their keys so the browser never
// holds one: posters, camera frames and streams, printer previews, favicons
// and covers.

import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import { config } from '../config.ts';
import { headOnly, openLine } from './util.ts';
import { mediaImage } from '../adapters/mediaserver.ts';
import { demoFrigateImage, DEMO_PRINT_SVG } from '../demo.ts';
import { frigateImage, frigateLive, LIVE_MAX } from '../adapters/frigate.ts';
import { tautulliImage } from '../adapters/tautulli.ts';
import { plexImage } from '../adapters/plex.ts';
import { haPrinterCover } from '../adapters/homeassistant.ts';
import { linkdingFavicon } from '../adapters/linkding.ts';
import { audiobookshelfCover } from '../adapters/listening.ts';
import { kavitaCover, komgaCover } from '../adapters/comics.ts';

export function registerImages(app: Hono, { hub }: RouteDeps): void {
  app.get('/api/img/:kind{jellyfin|emby}', async (c) => {
    const kind = c.req.param('kind') as 'jellyfin' | 'emby';
    if (config.demo || !config[kind]) return c.body(null, 404);
    try {
      const res = await mediaImage(kind, c.req.query('id') ?? '');
      return new Response(res.body, {
        headers: {
          'Content-Type': res.headers.get('content-type') ?? 'image/jpeg',
          'Cache-Control': 'private, max-age=86400',
        },
      });
    } catch {
      return c.body(null, 404);
    }
  });

  // Frigate pictures: a camera's newest frame (?camera=) or an event's
  // thumbnail (?event=). Frames stream straight through, never held in memory.
  app.get('/api/img/frigate', async (c) => {
    const q = { camera: c.req.query('camera'), event: c.req.query('event') };
    if (config.demo) {
      const svg = demoFrigateImage(q);
      return svg ? c.body(svg, 200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' }) : c.body(null, 404);
    }
    if (!config.frigate) return c.body(null, 404);
    try {
      const res = await frigateImage(q);
      return new Response(res.body, {
        headers: {
          'Content-Type': res.headers.get('content-type') ?? 'image/jpeg',
          // A camera's frame is new every few seconds; an event's thumbnail never changes.
          'Cache-Control': q.camera ? 'no-store' : 'private, max-age=86400',
        },
      });
    } catch {
      return c.body(null, 404);
    }
  });

  // A camera live, while a viewer is open. Frigate's motion-JPEG stream passes
  // straight through (see frigateLive): no buffering, closed with the viewer.
  app.get('/api/live/frigate', async (c) => {
    if (config.demo) return c.json({ error: 'The demo has no cameras to stream.' }, 404);
    if (!config.frigate) return c.body(null, 404);
    if (headOnly(c)) return c.body(null, 200);
    const line = openLine(c);
    try {
      const res = await frigateLive(c.req.query('camera') ?? '', AbortSignal.any([c.req.raw.signal, line.signal]), line.close);
      if (res === 'busy') return c.json({ error: `${LIVE_MAX} live views are open already. Close one to watch this camera.` }, 429);
      return res;
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  });

  app.get('/api/img/tautulli', async (c) => {
    if (config.demo || !config.tautulli) return c.body(null, 404);
    try {
      const res = await tautulliImage(c.req.query('path') ?? '');
      return new Response(res.body, {
        headers: {
          'Content-Type': res.headers.get('content-type') ?? 'image/jpeg',
          'Cache-Control': 'private, max-age=86400',
        },
      });
    } catch {
      return c.body(null, 404);
    }
  });

  app.get('/api/img/plex', async (c) => {
    if (config.demo || !config.plex) return c.body(null, 404);
    try {
      const res = await plexImage(c.req.query('path') ?? '');
      return new Response(res.body, {
        headers: {
          'Content-Type': res.headers.get('content-type') ?? 'image/jpeg',
          'Cache-Control': 'private, max-age=86400',
        },
      });
    } catch {
      return c.body(null, 404);
    }
  });

  // A 3D printer's preview of the print on it, from Home Assistant.
  app.get('/api/img/ha-printer', async (c) => {
    if (config.demo) return c.body(DEMO_PRINT_SVG, 200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'private, max-age=86400' });
    if (!config.homeassistant) return c.body(null, 404);
    try {
      const res = await haPrinterCover(c.req.query('id') ?? '');
      return new Response(res.body, {
        headers: {
          'Content-Type': res.headers.get('content-type') ?? 'image/png',
          'Cache-Control': 'private, max-age=86400',
        },
      });
    } catch {
      return c.body(null, 404);
    }
  });

  // Linkding's own copy of a site's favicon: the browser asks Patchboard, never the site.
  app.get('/api/img/linkding', async (c) => {
    if (config.demo || !config.linkding) return c.body(null, 404);
    try {
      const res = await linkdingFavicon(c.req.query('f') ?? '');
      const type = res.headers.get('content-type') ?? '';
      // An image, and never SVG: a picture can't carry script here.
      if (!/^image\/(png|x-icon|vnd\.microsoft\.icon|jpeg|gif|webp)/.test(type)) return c.body(null, 404);
      return new Response(res.body, { headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' } });
    } catch {
      return c.body(null, 404);
    }
  });

  app.get('/api/img/audiobookshelf', async (c) => {
    if (config.demo || !config.audiobookshelf) return c.body(null, 404);
    try {
      const res = await audiobookshelfCover(c.req.query('id') ?? '');
      return new Response(res.body, {
        headers: {
          'Content-Type': res.headers.get('content-type') ?? 'image/jpeg',
          'Cache-Control': 'private, max-age=86400',
        },
      });
    } catch {
      return c.body(null, 404);
    }
  });

  // Kavita and Komga covers, fetched with the key so the browser never holds it.
  for (const [name, cover] of [['kavita', kavitaCover], ['komga', komgaCover]] as const) {
    app.get(`/api/img/${name}`, async (c) => {
      if (config.demo || !config[name]) return c.body(null, 404);
      try {
        const res = await cover(c.req.query('id') ?? '');
        return new Response(res.body, { headers: { 'Content-Type': res.headers.get('content-type') ?? 'image/jpeg', 'Cache-Control': 'private, max-age=86400' } });
      } catch {
        return c.body(null, 404);
      }
    });
  }
}
