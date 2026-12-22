// The Reading page: articles from Miniflux, their pictures, and marking read.

import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import { config } from '../config.ts';
import { demoFeedsResponse, demoFeeds, demoReadIds } from '../demo.ts';
import { listEntries, markAllRead, markRead } from '../adapters/miniflux.ts';
import { feedPicture } from '../feed-images.ts';
import { recordAudit } from '../db.ts';
import { who } from './util.ts';

export function registerFeeds(app: Hono, { hub }: RouteDeps): void {
  // Feeds: the reader needs full content, which the snapshot leaves out.
  app.get('/api/feeds', async (c) => {
    const status = c.req.query('status') === 'all' ? 'all' : 'unread';
    const categoryId = Number(c.req.query('cat')) || undefined;
    const filter = {
      feedId: Number(c.req.query('feed')) || undefined,
      withinHours: ({ day: 24, week: 168 } as Record<string, number>)[c.req.query('since') ?? ''],
      search: (c.req.query('q') ?? '').trim().slice(0, 100) || undefined,
    };
    if (config.demo) return c.json(demoFeedsResponse(status, categoryId, filter));
    if (!config.miniflux) return c.json({ error: 'Miniflux is not configured' }, 404);
    try {
      const r = await listEntries({ status, limit: 150, categoryId, ...filter });
      // The reader sees Miniflux as it is now: if the badge's count differs, fetch it again.
      const unread = r.categories.reduce((n, cat) => n + cat.unread, 0);
      if ((hub.snapshot().sources.miniflux?.data as { unread?: number } | null)?.unread !== unread) void hub.pollNow('miniflux');
      return c.json(r);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  });

  // A picture from an article Patchboard handed out; see feed-images.ts.
  app.get('/api/feed-img/:entry/:n', async (c) => {
    const got = await feedPicture(c.req.param('entry'), c.req.param('n'));
    if (!got) return c.body(null, 404);
    return c.body(got.body, 200, {
      'Content-Type': got.type,
      'Cache-Control': 'private, max-age=86400',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    });
  });

  // Mark a whole category read, or everything. The header guards it like any action.
  app.post('/api/feeds/read-all', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const { category } = await c.req.json<{ category?: unknown }>().catch(() => ({ category: undefined }));
    const categoryId = Number.isInteger(category) && (category as number) > 0 ? (category as number) : undefined;
    try {
      if (config.demo) demoFeeds.filter((e) => !categoryId || e.categoryId === categoryId).forEach((e) => demoReadIds.add(e.id));
      else if (config.miniflux) await markAllRead(categoryId);
      else return c.json({ error: 'Miniflux is not configured' }, 404);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
    recordAudit(who(c), 'feeds.read-all', categoryId ? `category ${categoryId}` : 'all');
    void hub.pollNow('miniflux');
    return c.json({ ok: true });
  });

  app.post('/api/feeds/read', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const body = await c.req.json<{ ids: unknown; unread?: unknown }>();
    const ids = Array.isArray(body.ids) ? body.ids.filter((n): n is number => Number.isInteger(n)) : [];
    if (!ids.length) return c.json({ ok: true });
    // { unread: true } puts them back: Keep unread in the reader.
    const unread = body.unread === true;
    if (config.demo) ids.forEach((id) => (unread ? demoReadIds.delete(id) : demoReadIds.add(id)));
    else if (config.miniflux) await markRead(ids, unread ? 'unread' : 'read');
    // Refresh the unread count on Home and in the nav without waiting 5 minutes.
    void hub.pollNow('miniflux');
    return c.json({ ok: true });
  });
}
