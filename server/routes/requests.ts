// The Requests page: Seerr's lists, asking for something, approving and
// declining, and audiobook requests.

import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import { config } from '../config.ts';
import { demoRequestsApi, demoApproveBook } from '../demo.ts';
import { seerr } from '../adapter-registry.ts';
import { libSeen, libFail, libName } from './seen.ts';
import { recordAudit } from '../db.ts';
import { who } from './util.ts';
import { pendingIds } from '../adapters/seerr.ts';
import type { SeerrData, ReadMeABookData } from '../../shared/types.ts';
import { approveBook } from '../adapters/readmeabook.ts';

export function registerRequests(app: Hono, { hub }: RouteDeps): void {
  // Overseerr or Jellyseerr. The Requests page reads its lists straight from
  // the app while open, and acts only on what it was last sent.
  const requestsApi = () => (config.demo ? demoRequestsApi : seerr());
  const NO_SEERR = 'Seerr is not set up';

  app.get('/api/requests/find', async (c) => {
    const api = requestsApi();
    if (!api) return c.json({ error: NO_SEERR }, 404);
    const term = (c.req.query('q') ?? '').trim().slice(0, 100);
    if (!term) return c.json([]);
    try {
      const found = await api.find(term);
      for (const kind of ['movie', 'tv'] as const) libSeen.set(`requests:found-${kind}`, { at: Date.now(), ids: new Map(found.filter((f) => f.kind === kind).map((f) => [f.key, f.title])) });
      return c.json(found);
    } catch (err) {
      return libFail(c, err);
    }
  });

  app.get('/api/requests/:which', async (c) => {
    const which = c.req.param('which');
    if (which !== 'waiting' && which !== 'coming') return c.json({ error: 'Unknown list' }, 404);
    const api = requestsApi();
    if (!api) return c.json({ error: NO_SEERR }, 404);
    try {
      const got = await api.list(which);
      libSeen.set(`requests:${which}`, { at: Date.now(), ids: new Map(got.items.map((r) => [r.id, r.title])) });
      return c.json(got);
    } catch (err) {
      return libFail(c, err);
    }
  });

  // Ask for a film or show just found. Seerr files it as the API key's user,
  // usually the admin, so it is approved and sent on at once.
  app.post('/api/requests/ask', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const api = requestsApi();
    if (!api) return c.json({ error: NO_SEERR }, 404);
    const b = (await c.req.json().catch(() => ({}))) as { kind?: unknown; key?: unknown };
    const kind = b.kind === 'tv' ? 'tv' : b.kind === 'movie' ? 'movie' : null;
    const key = Number(b.key);
    const title = kind ? libName('requests', `found-${kind}`, key) : undefined;
    if (!kind || !title) return c.json({ error: 'Find it again, then ask.' }, 404);
    try {
      await api.ask(kind, key);
    } catch (err) {
      return libFail(c, err);
    }
    recordAudit(who(c), 'requests.ask', kind, title);
    void hub.pollNow('overseerr');
    return c.json({ ok: true });
  });

  // Approve or decline a request: one the Home widget or the Requests page was
  // shown as waiting, so the route can't touch anything else.
  app.post('/api/requests/:id/:action', async (c) => {
    const id = Number(c.req.param('id'));
    const action = c.req.param('action');
    if (action !== 'approve' && action !== 'decline') return c.json({ error: 'Unknown action' }, 400);
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const api = requestsApi();
    if (!api) return c.json({ error: NO_SEERR }, 404);
    const listed = libName('requests', 'waiting', id);
    if (!config.demo && !pendingIds.has(id) && !listed) return c.json({ error: 'That request is not waiting for approval' }, 404);
    try {
      await api.act(id, action);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
    pendingIds.delete(id);
    libSeen.get('requests:waiting')?.ids.delete(id);
    const asked = listed ?? (hub.snapshot().sources.overseerr?.data as SeerrData | null)?.requests.find((r) => r.id === id)?.title;
    recordAudit(who(c), `requests.${action}`, String(id), asked);
    void hub.pollNow('overseerr');
    return c.json({ ok: true });
  });

  // Approve an audiobook: one ReadMeABook listed as waiting, with its second
  // token. No token can decline, so Decline opens ReadMeABook instead.
  app.post('/api/books/:id/approve', async (c) => {
    const id = c.req.param('id');
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const books = hub.snapshot().sources.readmeabook?.data as ReadMeABookData | null | undefined;
    if (!books?.canApprove) return c.json({ error: 'Save an approval token for ReadMeABook in Settings first.' }, 404);
    const book = books.waitingList.find((b) => b.id === id);
    if (!book) return c.json({ error: 'That audiobook is not waiting for approval' }, 404);
    try {
      await (config.demo ? demoApproveBook(id) : approveBook(id));
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
    recordAudit(who(c), 'requests.approve', id, book.title);
    void hub.pollNow('readmeabook');
    return c.json({ ok: true });
  });
}
