// What board widgets read through the server: feeds, releases, bookmarks,
// prices, API numbers and web pages, by board and widget id, so a browser
// never names an address itself. Also the widget preview and sample data.

import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import { demoFeedItems, demoReleases, demoFindBookmarks, demoTagged } from '../demo.ts';
import { getBoard } from '../boards.ts';
import { config } from '../config.ts';
import { readFeeds, latestReleases } from '../outside.ts';
import { findBookmarks, taggedBookmarks } from '../adapters/linkding.ts';
import { quotes, demoQuotes } from '../markets.ts';
import { request } from '../http.ts';
import { validateJsonConfig } from '../../shared/jsonwidget.ts';
import { demoJson, demoAppStat } from '../demo-ops.ts';
import { cachedJsonWidget, fetchJsonWidget } from '../jsonwidget.ts';
import { frameUrl, framingAllowed } from '../../shared/fields.ts';
import { PRESETS } from '../../shared/presets.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { widgetInfo, widgetTitle } from '../../shared/board.ts';
import { kvGet } from '../db.ts';
import { samples } from '../samples.ts';

export function registerWidgetData(app: Hono, { hub }: RouteDeps): void {
  // Feeds and Releases widgets: the server reads the addresses saved in the
  // board; the browser names only the board and the widget.
  app.get('/api/rss/:board/:id', async (c) => {
    if (c.req.param('board') === SAMPLE_BOARD) return c.json(demoFeedItems());
    const found = getBoard(c.req.param('board'));
    const w = found?.custom ? found.board.widgets.find((x) => x.id === c.req.param('id') && x.type === 'rss') : undefined;
    const feeds = w?.config?.feeds?.split('\n').filter(Boolean) ?? [];
    // Nothing saved yet: the widget says to save the board, not that the feeds are quiet.
    if (!feeds.length) return c.json({ items: [], failed: [], unsaved: true });
    if (config.demo) return c.json(demoFeedItems());
    return c.json(await readFeeds(feeds));
  });

  app.get('/api/releases/:board/:id', async (c) => {
    if (c.req.param('board') === SAMPLE_BOARD) return c.json({ releases: demoReleases(['immich-app/immich', 'home-assistant/core', 'jellyfin/jellyfin']) });
    const found = getBoard(c.req.param('board'));
    const w = found?.custom ? found.board.widgets.find((x) => x.id === c.req.param('id') && x.type === 'releases') : undefined;
    const repos = w?.config?.repos?.split('\n').filter(Boolean) ?? [];
    if (!repos.length) return c.json({ releases: [], unsaved: true });
    if (config.demo) return c.json({ releases: demoReleases(repos) });
    return c.json({ releases: await latestReleases(repos) });
  });

  /** The widget gallery's previews ask for this board: they get made-up items. */
  const SAMPLE_BOARD = 'sample';

  // Linkding. Jump to asks its search as you type; a Bookmarks widget set to
  // one tag asks for that tag, read from the saved board as the feeds are.
  // Both only read. A household device gets the widget, not the search.
  app.get('/api/linkding/search', async (c) => {
    const words = (c.req.query('q') ?? '').trim().slice(0, 100);
    if (config.demo) return c.json({ bookmarks: words ? demoFindBookmarks(words) : [] });
    if (!config.linkding) return c.json({ error: 'Linkding is not set up' }, 404);
    try {
      return c.json({ bookmarks: await findBookmarks(words) });
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  });

  app.get('/api/bookmarks/:board/:id', async (c) => {
    if (c.req.param('board') === SAMPLE_BOARD) return c.json({ bookmarks: demoTagged('homelab') });
    const found = getBoard(c.req.param('board'));
    const w = found?.custom ? found.board.widgets.find((x) => x.id === c.req.param('id') && x.type === 'linkding') : undefined;
    const tag = w?.config?.tag;
    if (!tag) return c.json({ bookmarks: [], unsaved: true });
    if (config.demo) return c.json({ bookmarks: demoTagged(tag) });
    if (!config.linkding) return c.json({ error: 'Linkding is not set up' }, 404);
    try {
      return c.json({ bookmarks: await taggedBookmarks(tag) });
    } catch (err) {
      return c.json({ error: (err as Error).message }, 502);
    }
  });

  const CURRENCY_CODES = new Set(Intl.supportedValuesOf('currency'));
  // Markets widgets: prices for the lines saved in the board, never for a
  // symbol the browser names. Coins are priced in the currency asked for.
  app.get('/api/markets/:board/:id', async (c) => {
    if (c.req.param('board') === SAMPLE_BOARD) return c.json({ quotes: demoQuotes(['AAPL', 'VTI', 'BTC'], 'USD') });
    const found = getBoard(c.req.param('board'));
    const w = found?.custom ? found.board.widgets.find((x) => x.id === c.req.param('id') && x.type === 'markets') : undefined;
    const lines = w?.config?.symbols?.split('\n').filter(Boolean) ?? [];
    const asked = (c.req.query('currency') ?? '').toUpperCase();
    // A real currency only: each one is its own request to CoinGecko.
    const currency = CURRENCY_CODES.has(asked) ? asked : 'USD';
    if (!lines.length) return c.json({ quotes: [], unsaved: true });
    return c.json({ quotes: config.demo ? demoQuotes(lines, currency) : await quotes(lines, currency) });
  });

  // API numbers widgets. The server only ever fetches URLs saved in a board:
  // the browser asks for a widget by board and id, never for a URL.
  app.get('/api/widgets/:board/:id', async (c) => {
    const board = c.req.param('board');
    const found = getBoard(board);
    const w = found?.custom ? found.board.widgets.find((x) => x.id === c.req.param('id') && x.type === 'json') : undefined;
    if (!w?.config?.json) return c.json({ error: 'No such widget' }, 404);
    const v = validateJsonConfig(JSON.parse(w.config.json));
    if ('error' in v) return c.json({ error: v.error }, 400);
    return c.json(config.demo ? demoJson(v.config) : await cachedJsonWidget(`${board}/${w.id}`, v.config));
  });

  // Web page widgets: whether the site lets itself be shown in a frame, asked
  // here because a browser won't tell the page that framed it. As with API
  // numbers, the browser names a saved widget, never an address.
  const frameChecks = new Map<string, { at: number; allowed: boolean | null }>();
  app.get('/api/frames/:board/:id', async (c) => {
    const w = getBoard(c.req.param('board'))?.board.widgets.find((x) => x.id === c.req.param('id') && x.type === 'frame');
    const url = w?.config?.url ? frameUrl(w.config.url) : null;
    if (!url) return c.json({ error: 'No such widget' }, 404);
    let from: string | undefined;
    try {
      from = new URL(c.req.query('from') ?? '').origin;
    } catch {
      from = undefined;
    }
    const key = `${url} ${from ?? ''}`;
    const known = frameChecks.get(key);
    if (known && Date.now() - known.at < 10 * 60_000) return c.json({ allowed: known.allowed });
    // A page that can't be reached from here may still open in the browser: say nothing either way.
    const allowed = config.demo
      ? true
      : await request(url, { headers: { Accept: 'text/html,*/*' } }, 6000).then(
          (res) => framingAllowed({ xfo: res.headers.get('x-frame-options'), csp: res.headers.get('content-security-policy') }, url, from),
          () => null,
        );
    if (frameChecks.size > 200) frameChecks.clear();
    frameChecks.set(key, { at: Date.now(), allowed });
    return c.json({ allowed });
  });

  // Try a configuration before saving it. A change-level request: it needs the
  // action header and is refused in read-only mode, like saving the board.
  app.post('/api/widgets/preview', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const v = validateJsonConfig(await c.req.json().catch(() => null));
    if ('error' in v) return c.json({ error: v.error }, 400);
    // Demo: app live numbers (presets) get made-up values; widgets map the demo document.
    if (config.demo) return c.json(v.config.title === 'custom' || PRESETS.some((p) => p.id === v.config.title) ? demoAppStat('preview', v.config) : demoJson(v.config, true));
    return c.json(await fetchJsonWidget(v.config, true));
  });

  // One widget as its own app on a phone's home screen: the install manifest
  // for /w/<board>/<widget>, named after the widget, opening it and nothing
  // else. Behind sign-in like the rest of the API (the page asks for it with
  // credentials), and built from one of the four shipped manifests, so the
  // icon matches the one picked in Look.
  const MANIFESTS = new Set(['manifest', 'manifest-light', 'manifest-mono', 'manifest-mono-dark']);
  app.get('/api/manifest/w/:board/:widget', (c) => {
    const found = getBoard(c.req.param('board'));
    const w = found?.board.widgets.find((x) => x.id === c.req.param('widget'));
    if (!found || !w) return c.json({ error: 'No such widget' }, 404);
    const base = MANIFESTS.has(c.req.query('base') ?? '') ? c.req.query('base')! : 'manifest';
    let shipped: Record<string, unknown> = {};
    try {
      shipped = JSON.parse(readFileSync(join(config.staticDir, `${base}.webmanifest`), 'utf8'));
    } catch {
      // Not built yet (dev): the fields below are enough to install.
    }
    const name = (widgetTitle(w) || widgetInfo(w.type).name || 'Widget').slice(0, 40);
    const at = `/w/${encodeURIComponent(c.req.param('board'))}/${encodeURIComponent(w.id)}`;
    const brand = kvGet<{ name?: string }>('brand')?.name || 'Patchboard';
    return c.body(JSON.stringify({ ...shipped, id: at, name: `${name}, ${brand}`, short_name: name, description: widgetInfo(w.type).about ?? '', start_url: at, scope: at }), 200, {
      'Content-Type': 'application/manifest+json',
      'Cache-Control': 'no-cache',
    });
  });

  // The widget gallery's previews: what a widget looks like before its app is
  // connected. Made-up data, the same demo mode shows, and never a request to
  // anything real; the gallery labels it Sample.
  app.get('/api/samples', async (c) => c.json({ sources: await samples((c.req.query('sources') ?? '').split(',').filter(Boolean)) }));
}
