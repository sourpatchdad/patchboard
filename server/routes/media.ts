// The Media page: libraries on Plex, Jellyfin and Emby, stopping a stream
// and scanning a library.

import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import type { MediaServerId, MediaLibraries, Stream } from '../../shared/types.ts';
import { config } from '../config.ts';
import { demoMediaControl } from '../demo.ts';
import { mediaControl } from '../adapters/media-control.ts';
import { recordAudit } from '../db.ts';
import { who } from './util.ts';

export function registerMedia(app: Hono, { hub }: RouteDeps): void {
  // The Media page: stop a stream, scan a library. Streams are the ones Home's
  // Right now shows (Tautulli for Plex, Jellyfin, Emby), so both always agree;
  // libraries are read live while the page is open.
  const MEDIA_SERVERS: MediaServerId[] = ['plex', 'jellyfin', 'emby'];
  const MEDIA_NAME: Record<MediaServerId, string> = { plex: 'Plex', jellyfin: 'Jellyfin', emby: 'Emby' };
  const mediaSource = (s: MediaServerId) => (s === 'plex' ? 'tautulli' : s);
  const controlOf = (s: MediaServerId) => (config.demo ? demoMediaControl(s) : mediaControl(s));
  const librarySeen = new Map<string, { at: number; name: string }>();

  app.get('/api/media/libraries', async (c) => {
    const servers = await Promise.all(
      MEDIA_SERVERS.flatMap((id) => {
        const ctl = controlOf(id);
        if (!ctl) return [];
        return [
          (async (): Promise<MediaLibraries['servers'][number]> => {
            try {
              const libraries = await ctl.libraries();
              for (const l of libraries) librarySeen.set(`${id}:${l.id}`, { at: Date.now(), name: l.name });
              return { id, name: MEDIA_NAME[id], libraries, canScan: !!ctl.scan, canOpen: !!ctl.library };
            } catch (err) {
              return { id, name: MEDIA_NAME[id], libraries: [], error: (err as Error).message, canScan: !!ctl.scan, canOpen: !!ctl.library };
            }
          })(),
        ];
      }),
    );
    return c.json({ servers } satisfies MediaLibraries);
  });

  // One library opened: only one the page was just shown.
  app.get('/api/media/:server/library/:library', async (c) => {
    const server = c.req.param('server') as MediaServerId;
    if (!MEDIA_SERVERS.includes(server)) return c.json({ error: 'Unknown server' }, 404);
    const ctl = controlOf(server);
    if (!ctl?.library) return c.json({ error: server === 'plex' ? 'To open a library, add Plex’s address and token: Settings, Connections, Plex.' : `${MEDIA_NAME[server]} is not set up` }, 404);
    const id = c.req.param('library');
    const seen = librarySeen.get(`${server}:${id}`);
    if (!seen || Date.now() - seen.at > 600_000) return c.json({ error: 'Reload the page, then open it.' }, 404);
    try {
      return c.json(await ctl.library(id));
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  });

  app.post('/api/media/:server/stop/:session', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const server = c.req.param('server') as MediaServerId;
    if (!MEDIA_SERVERS.includes(server)) return c.json({ error: 'Unknown server' }, 404);
    const ctl = controlOf(server);
    if (!ctl) return c.json({ error: `${MEDIA_NAME[server]} is not set up` }, 404);
    const session = c.req.param('session');
    // Only a stream Right now shows: nothing else can be stopped from here.
    const stream = ((hub.snapshot().sources[mediaSource(server)]?.data as { streams?: Stream[] } | null)?.streams ?? []).find((s) => s.session === session);
    if (!stream) return c.json({ error: 'That stream has already ended.' }, 404);
    try {
      await ctl.stop(session);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
    recordAudit(who(c), 'media.stop', server, `${stream.user}: ${[stream.title, stream.subtitle].filter(Boolean).join(' ')}`);
    void hub.pollNow(mediaSource(server));
    return c.json({ ok: true });
  });

  app.post('/api/media/:server/scan/:library', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const server = c.req.param('server') as MediaServerId;
    if (!MEDIA_SERVERS.includes(server)) return c.json({ error: 'Unknown server' }, 404);
    const ctl = controlOf(server);
    if (!ctl?.scan) return c.json({ error: server === 'plex' ? 'Scanning needs Plex’s address and token: Settings, Connections, Plex.' : `${MEDIA_NAME[server]} is not set up` }, 404);
    const id = c.req.param('library');
    const seen = librarySeen.get(`${server}:${id}`);
    if (!seen || Date.now() - seen.at > 600_000) return c.json({ error: 'Reload the page, then scan.' }, 404);
    try {
      await ctl.scan(id);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
    recordAudit(who(c), 'media.scan', server, seen.name);
    return c.json({ ok: true });
  });
}
