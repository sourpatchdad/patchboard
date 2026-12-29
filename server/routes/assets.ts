// Pictures Patchboard serves or keeps for apps: live app numbers, calendar
// posters, uploaded app icons, and icons by name or address, fetched once and
// cached so a browser never asks another site.

import type { Hono } from 'hono';
import type { RouteDeps } from './deps.ts';
import { kvGet, recordAudit } from '../db.ts';
import { type AppOrder, validateOrder } from '../../shared/order.ts';
import type { JsonField } from '../../shared/jsonwidget.ts';
import { config } from '../config.ts';
import { demoAppStat } from '../demo-ops.ts';
import { cachedJsonWidget } from '../jsonwidget.ts';
import { poster } from '../art.ts';
import { saveAppIcon, clearAppIcon } from '../appicon.ts';
import { who } from './util.ts';
import { icons, ICON_TYPES, ICON_MAX, iconDir, ICON_MIME, iconIdx, selfhstIcons, urlIcons } from '../icon-store.ts';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getCatalog } from '../catalog.ts';

export function registerAssets(app: Hono, { hub }: RouteDeps): void {
  // Live numbers for apps, set up in Edit apps. Only configurations saved in
  // the layout are fetched; each is cached for its own interval.
  app.get('/api/appstats', async (c) => {
    const saved = kvGet<AppOrder>('app-order');
    const v = saved ? validateOrder(saved) : null;
    const stats = v && 'order' in v ? (v.order.stats ?? {}) : {};
    const out: Record<string, { value: unknown; field: JsonField; at: number; error?: string }> = {};
    await Promise.all(
      Object.entries(stats).map(async ([name, cfg]) => {
        const r = config.demo ? demoAppStat(name, cfg) : await cachedJsonWidget(`app:${name}`, cfg);
        out[name] = { value: r.values[0]?.value ?? null, field: cfg.fields[0], at: r.at, ...(r.error ? { error: r.error } : {}) };
      }),
    );
    return c.json(out);
  });

  // Posters for the calendar (see server/art.ts).
  app.get('/api/art/:src/:id', async (c) => {
    if (config.demo) return c.body(null, 404);
    const got = await poster(c.req.param('src'), c.req.param('id'));
    return got ? c.body(got.body, 200, { 'Content-Type': got.type, 'Cache-Control': 'private, max-age=86400' }) : c.body(null, 404);
  });

  // Your own app icon, drawn at every size by the browser that uploads it.
  app.put('/api/app-icon', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    if (Number(c.req.header('content-length') ?? 0) > 3 * 1024 * 1024) return c.json({ error: 'The icon came out over 2 MB. Try a simpler image.' }, 413);
    const r = saveAppIcon(await c.req.json().catch(() => null));
    if ('error' in r) return c.json({ error: r.error }, 400);
    recordAudit(who(c), 'app-icon.set', 'look', r.icon);
    hub.emitBrand(kvGet('brand') ?? {});
    return c.json(r);
  });

  app.delete('/api/app-icon', (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    clearAppIcon();
    recordAudit(who(c), 'app-icon.clear', 'look');
    hub.emitBrand(kvGet('brand') ?? {});
    return c.json({ ok: true });
  });

  app.post('/api/icons', async (c) => {
    if (c.req.header('x-patchboard') !== 'action') return c.json({ error: 'Missing action header' }, 403);
    const ext = ICON_TYPES[(c.req.header('content-type') ?? '').split(';')[0].trim().toLowerCase()];
    if (!ext) return c.json({ error: 'Use a PNG, JPEG, WebP, SVG, GIF or ICO image' }, 415);
    if (Number(c.req.header('content-length') ?? 0) > ICON_MAX) return c.json({ error: 'Icons can be up to 10 MB' }, 413);
    const body = Buffer.from(await c.req.arrayBuffer());
    if (!body.length || body.length > ICON_MAX) return c.json({ error: 'Icons can be up to 10 MB' }, 413);
    const name = `${createHash('sha256').update(body).digest('hex').slice(0, 16)}.${ext}`;
    mkdirSync(iconDir, { recursive: true });
    writeFileSync(join(iconDir, name), body);
    recordAudit(who(c), 'icon.upload', name);
    return c.json({ icon: `/api/icons/${name}` });
  });
}

export function registerIcons(app: Hono, { hub }: RouteDeps): void {
  app.get('/api/icons/:file', (c) => {
    const m = /^([a-f0-9]{16})\.(png|jpg|webp|svg|gif|ico)$/.exec(c.req.param('file'));
    if (!m) return c.json({ error: 'No such icon' }, 404);
    try {
      const data = readFileSync(join(iconDir, m[0]));
      return c.body(data, 200, {
        'Content-Type': ICON_MIME[m[2]],
        'Cache-Control': 'private, max-age=31536000, immutable',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      });
    } catch {
      return c.json({ error: 'No such icon' }, 404);
    }
  });

  // App icons by name, from the dashboard-icons set, fetched once and kept in
  // the data folder. Sandboxed like uploads: an SVG opened directly can't run script.
  // Which of these names either icon set draws, by name or alias: a page asks
  // once for the containers with no icon of their own, and draws the lettered
  // mark for the rest instead of asking for each and getting a 404. With
  // strict=1 a name's first word alone doesn't count (see variants).
  app.get('/api/icon-names', async (c) => {
    const names = [...new Set((c.req.query('names') ?? '').split(','))].filter((n) => /^[a-z0-9][a-z0-9._-]{0,80}$/.test(n)).slice(0, 200);
    const strict = c.req.query('strict') === '1';
    const known: string[] = [];
    for (const n of names) if (await iconIdx.resolve([n], strict)) known.push(n);
    return c.json({ known });
  });

  app.get('/api/icon/:kind/:file', async (c) => {
    const kind = c.req.param('kind');
    const file = c.req.param('file');
    let got = await icons.get(kind, file);
    if (!got && /^(png|svg|webp)$/.test(kind)) {
      const base = file.replace(/\.(png|svg|webp)$/, '');
      const r = await iconIdx.resolve([base]);
      if (r?.set === 'dash' && r.ref !== base) got = await icons.get(kind, `${r.ref}.${kind}`);
      else if (r?.set === 'selfhst') got = await selfhstIcons.get(kind, `${r.ref}.${kind}`);
    }
    if (!got) return c.json({ error: 'No such icon' }, 404);
    return c.body(got.body, 200, {
      'Content-Type': got.type,
      'Cache-Control': 'private, max-age=604800',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    });
  });

  // An icon given as a full address, fetched and served by Patchboard: a
  // plain-HTTP LAN image can't load into a page served over HTTPS, and the
  // browser never calls another site. Only addresses an app, link or hidden
  // app in the catalog uses as its icon, so this can't fetch anything else.
  function catalogIconUrls(): Set<string> {
    const out = new Set<string>();
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object')
        for (const [k, x] of Object.entries(v)) {
          if (k === 'icon' && typeof x === 'string' && /^https?:\/\//.test(x)) out.add(x);
          else walk(x);
        }
    };
    walk(getCatalog());
    return out;
  }
  app.get('/api/icon-url', async (c) => {
    const url = c.req.query('u') ?? '';
    // A demo anyone can open never fetches an address a visitor typed.
    if (config.demo) return c.json({ error: 'No such icon' }, 404);
    if (!catalogIconUrls().has(url)) return c.json({ error: 'No such icon' }, 404);
    const got = await urlIcons.get(url);
    if (!got) return c.json({ error: 'No such icon' }, 404);
    return c.body(got.body, 200, {
      'Content-Type': got.type,
      'Cache-Control': 'private, max-age=86400',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    });
  });
}
