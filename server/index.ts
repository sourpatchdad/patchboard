import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import type { CarData, ContainerDetail } from '../shared/types.ts';
import { appIconFor, clearAppIcon, saveAppIcon } from './appicon.ts';
import { apiRoutes } from './api.ts';
import { markExistingInstall } from './firstrun.ts';
import { inspectContainer } from './adapters/docker.ts';
import { frigateImage, frigateLive, LIVE_MAX } from './adapters/frigate.ts';
import { haPrinterCover } from './adapters/homeassistant.ts';
import { frameSources, getBoard, sealSavedBoards } from './boards.ts';
import { tessieCommand } from './adapters/tessie.ts';
import { checkLimit, isCarCommand, OPENS_CAR } from '../shared/car-commands.ts';
import { beszelHostDetail } from './adapters/beszel.ts';
import { linkdingFavicon } from './adapters/linkding.ts';
import { audiobookshelfCover } from './adapters/listening.ts';
import { kavitaCover, komgaCover } from './adapters/comics.ts';
import { loadSavedSettings, signInUnreadable, signInLost, replaceLostSignIn } from './setup.ts';
import { authProblem, envValue } from './config.ts';
import { tautulliImage } from './adapters/tautulli.ts';
import { plexImage } from './adapters/plex.ts';
import { mediaImage } from './adapters/mediaserver.ts';
import { initCatalog } from './catalog.ts';
import { config } from './config.ts';
import { series } from './db.ts';
import { demoAdapters, demoInspect, demoRunbook, demoFrigateImage, demoHostDetail, demoCarCommand, DEMO_PRINT_SVG } from './demo.ts';
import { Hub, seedDemoHistory, seedDemoSamples } from './hub.ts';
import { seedDemoCar } from './demo-car.ts';
import { runbookFor } from './notes.ts';
import { uptimeDays } from './uptime.ts';
import { NUMBERS, type Widget, WIDGET_INFO } from '../shared/board.ts';
import { type JsonField } from '../shared/jsonwidget.ts';
import { cachedJsonWidget } from './jsonwidget.ts';
import { sealOrder } from './sealwidgets.ts';
import { demoAppStat } from './demo-ops.ts';
import { kvGet, kvSet } from './db.ts';
import { recordAudit } from './db.ts';
import { demoQuotes, quotes } from './markets.ts';
import { bmp, drawPanel, png, drawNumberPanel, PANEL_FORMAT } from './panel.ts';
import { historyFor, type Reading, readingOf } from '../shared/reading.ts';
import { deviceByPanelToken, householdGuard, joinHousehold } from './household.ts';
import { noteVisitor, hashPassword, hasSession, logout, readOnlyGuard, requireAuth, securityHeaders } from './security.ts';
import { whenTraktConnects } from './trakt-auth.ts';
import { getCatalog, getYamlCatalog, setCatalogOrder } from './catalog.ts';
import { poster } from './art.ts';
import { type AppOrder, validateOrder } from '../shared/order.ts';
import { auditCatalog, draftYaml, visitorHost } from './catalog-audit.ts';
import { CAR_ART } from '../shared/car-art.ts';
import { realAdapters } from './adapter-registry.ts';
import { ICON_TYPES, ICON_MIME, iconDir, ICON_MAX, icons, selfhstIcons, iconIdx, urlIcons } from './icon-store.ts';
import { who, NAME } from './routes/util.ts';
import type { RouteDeps } from './routes/deps.ts';
import { registerFirstRun } from './routes/first-run.ts';
import { registerAuth } from './routes/auth.ts';
import { registerHousehold } from './routes/household.ts';
import { registerWidgetData } from './routes/widget-data.ts';
import { registerLive } from './routes/live.ts';
import { registerFeeds } from './routes/feeds.ts';
import { registerContainers } from './routes/containers.ts';
import { registerDownloads } from './routes/downloads.ts';
import { registerLibrary } from './routes/library.ts';
import { registerDns } from './routes/dns.ts';
import { registerRequests } from './routes/requests.ts';
import { registerMedia } from './routes/media.ts';
import { registerHomeControl } from './routes/home-control.ts';
import { registerConnections } from './routes/connections.ts';
import { registerUpdates, registerUpdateMarks } from './routes/updates.ts';
import { registerLayout, registerLayoutSettings } from './routes/layout.ts';
import { registerBackup } from './routes/backup.ts';

loadSavedSettings();
if (config.demo) {
  seedDemoHistory();
  seedDemoSamples();
  seedDemoCar();
}
const adapters = config.demo ? demoAdapters() : realAdapters();
const hub = new Hub(adapters);
{
  const saved = kvGet<AppOrder>('app-order');
  const v = saved ? validateOrder(saved) : null;
  // Keys typed into an app's live number before they moved to the key store.
  const order = v && 'order' in v ? sealOrder(v.order) : null;
  if (order && v && 'order' in v && order !== v.order) kvSet('app-order', order);
  setCatalogOrder(order);
}
initCatalog(() => hub.refreshAlerts());
hub.start();
whenTraktConnects(() => void hub.pollNow('trakt'));
// Keys typed into API widgets before they moved to the key store.
sealSavedBoards();
markExistingInstall();
console.log(`patchboard: ${config.demo ? 'DEMO mode, ' : ''}${adapters.map((a) => a.id).join(', ')}`);

const app = new Hono();
const indexPathForCsp = join(config.staticDir, 'index.html');
app.use('*', securityHeaders(existsSync(indexPathForCsp) ? readFileSync(indexPathForCsp, 'utf8') : null, frameSources));

// DNS rebinding: a hostile page can point its own hostname at this server's
// address and then call the API from a visitor's browser as same-origin. The
// attacker's hostname still arrives in the Host header, so the API only
// answers requests addressed to an IP literal, localhost, or a hostname listed
// in ALLOWED_HOSTS. Changes must also carry a matching Origin when one is sent.
// (CVE-2024-42364 describes this attack.)
// Names nobody can register on the public internet, so a hostile page can't
// point one at Patchboard: nas, nas.local, server.lan, box.home.arpa.
const HOME_NAME = /^(localhost|[a-z0-9-]+|[a-z0-9.-]+\.(local|lan|home|home\.arpa|internal|localdomain|localhost))$/;
function hostAllowed(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  const host = hostHeader.replace(/:\d+$/, '').replace(/^\[|\]$/g, '').toLowerCase();
  return isIP(host) !== 0 || HOME_NAME.test(host) || config.allowedHosts.includes(host);
}
app.use('/api/*', async (c, next) => {
  const host = c.req.header('host');
  if (!hostAllowed(host)) {
    return c.json({ error: `Patchboard refuses requests addressed to ${host ?? 'an unknown host'}. Open Patchboard by its IP address and add the name in Settings, Connections, Sign-in and keys.` }, 403);
  }
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    const origin = c.req.header('origin');
    if (origin) {
      let originHost = '';
      try {
        originHost = new URL(origin).host.toLowerCase();
      } catch {
        // fall through to the refusal
      }
      if (originHost !== (host ?? '').toLowerCase()) return c.json({ error: 'Cross-origin request refused' }, 403);
    }
  }
  await next();
});

app.use('/api/*', async (c, next) => {
  noteVisitor(c);
  await next();
});
app.use('/api/*', householdGuard());
app.use('/api/*', requireAuth());
app.use('/api/*', readOnlyGuard());

const deps: RouteDeps = { hub };
registerFirstRun(app, deps);
// The read-only API for scripts and AI tools (server/api.ts), and its keys.
app.route('/api/v1', apiRoutes({ snapshot: () => hub.snapshot(), reading: (w, unit) => panelReading(w, unit) }));
registerAuth(app, deps);
registerHousehold(app, deps);
registerWidgetData(app, deps);
registerLive(app, deps);
registerFeeds(app, deps);
registerContainers(app, deps);
registerDownloads(app, deps);
registerLibrary(app, deps);
registerDns(app, deps);
registerRequests(app, deps);
registerMedia(app, deps);
registerHomeControl(app, deps);
registerConnections(app, deps);
registerUpdates(app, deps);
registerLayout(app, deps);
registerUpdateMarks(app, deps);
registerLayoutSettings(app, deps);
registerBackup(app, deps);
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
    const data = readFileSync(new URL(`./car-art/${art.id}/${view}.webp`, import.meta.url));
    return c.body(data, 200, { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=86400' });
  } catch {
    return c.json({ error: 'No such drawing' }, 404);
  }
});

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

// Catalog audit: entries pointing at nothing, and running apps not listed.
app.get('/api/catalog/audit', async (c) => {
  const containers = hub.containers();
  // Hidden apps still count as listed: hiding one shouldn't make it "new".
  const full = getCatalog();
  const catalog = { ...full, groups: [...full.groups, { name: 'Hidden', services: (full.hiddenApps ?? []).map((h) => h.service) }] };
  const hrefHost = catalog.groups
    .flatMap((g) => g.services)
    .map((s) => (s.href ? /^https?:\/\/(\d+\.\d+\.\d+\.\d+)/.exec(s.href)?.[1] : undefined))
    .find(Boolean);
  // With no app addresses yet, the address this browser used to reach
  // Patchboard is the server's: links built from it work from a phone too.
  const hostGuess = hrefHost ?? visitorHost(c.req.header('host'));
  // Ports need an inspect per container; only fetch them for candidates.
  const first = auditCatalog(catalog, containers, () => undefined, hostGuess);
  const ports = new Map<string, ContainerDetail['ports']>();
  await Promise.all(
    first.discovered.map(async (d) => {
      try {
        const detail = config.demo ? demoInspect(d.container, containers) : await inspectContainer(d.container, containers);
        if (detail) ports.set(d.container, detail.ports);
      } catch {
        // Gone since the list was taken.
      }
    }),
  );
  const audit = auditCatalog(catalog, containers, (n) => ports.get(n), hostGuess);
  // Each found app's icon: the first of its image, container and service names either icon set draws.
  await Promise.all(
    audit.discovered.map(async (d) => {
      const ctr = containers.find((x) => x.name === d.container);
      const repo = ctr?.image.replace(/@sha256:.*/, '').replace(/:[^/]+$/, '').split('/').pop();
      const r = await iconIdx.resolve([d.icon.replace(/\.png$/, ''), repo ?? '', d.container, ctr?.service ?? '', d.name].filter(Boolean));
      if (r) d.icon = `${r.ref}.png`;
    }),
  );
  // What services.yaml still holds that Patchboard hasn't copied in.
  const saved = kvGet<AppOrder>('app-order');
  const savedApps = new Set((saved?.added ?? []).map((a) => a.name));
  const savedLinks = new Set((saved?.addedLinks ?? []).map((b) => b.name));
  const yamlCat = getYamlCatalog();
  const yamlApps = yamlCat.groups.flatMap((g) => g.services).filter((s) => !savedApps.has(s.name)).length;
  const yamlLinks = yamlCat.dock.filter((b) => !savedLinks.has(b.name)).length;
  return c.json({ ...audit, yaml: draftYaml(audit.discovered), yamlApps, yamlLinks });
});

// Runbook sections that name this container's app or compose stack.
app.get('/api/runbook/:name', async (c) => {
  const name = c.req.param('name');
  if (!NAME.test(name)) return c.json({ error: 'Bad container name' }, 400);
  if (config.demo) return c.json({ available: true, sections: demoRunbook(name) });
  const ctr = hub.containers().find((x) => x.name === name);
  const svc = hub.snapshot().catalog.groups.flatMap((g) => g.services).find((s) => s.container === name);
  return c.json({ available: !!config.docsPath, sections: await runbookFor([name, ctr?.project, svc?.name]) });
});

// Daily health squares per container: /api/uptime?days=30
app.get('/api/uptime', (c) => {
  const days = Math.min(Math.max(Number(c.req.query('days') ?? 30) || 30, 1), 30);
  const snap = hub.snapshot();
  const expect = new Set(snap.catalog.groups.flatMap((g) => g.services.filter((s) => s.expectStopped && s.container).map((s) => s.container!)));
  return c.json(uptimeDays(hub.containers(), days, expect));
});

// Another Docker host's CPU by hour, busiest containers and disks, from Beszel (Server page, ?host=).
app.get('/api/hosts/:name/beszel', async (c) => {
  const name = c.req.param('name');
  if (!NAME.test(name)) return c.json({ error: 'Bad host name' }, 400);
  try {
    const detail = config.demo ? demoHostDetail(name) : await beszelHostDetail(name);
    return detail ? c.json(detail) : c.json({ error: 'Beszel has no system by this name' }, 404);
  } catch (err) {
    return c.json({ error: (err as Error).message }, 502);
  }
});

// Time series for charts: /api/history?key=cpu&key=ctr.mem:plex&hours=24
app.get('/api/history', (c) => {
  const keys = c.req.queries('key') ?? [];
  const hours = Math.min(Math.max(Number(c.req.query('hours') ?? 24) || 24, 1), 24 * 120);
  const points = Math.min(Math.max(Number(c.req.query('points') ?? 240) || 240, 10), 1000);
  const out: Record<string, [number, number][]> = {};
  for (const k of keys.slice(0, 12)) {
    if (/^[\w.:-]+$/.test(k)) out[k] = series(k, hours * 3_600_000, points);
  }
  return c.json(out);
});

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
  try {
    const res = await frigateLive(c.req.query('camera') ?? '', c.req.raw.signal);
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

app.get('/healthz', (c) => c.text('ok'));

// Opening a household link: keep it in this browser, then show Home.
// A signed-in browser that opens a household link asks first: otherwise
// anyone holding a link could send it to you and turn your browser into a
// household device, signed out. The answer comes back as a POST from this
// page only.
const joinPage = (body: string) =>
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Patchboard</title><body style="font:16px system-ui;margin:2rem;max-width:32rem">${body}</body>`;
app.get('/join/:token', (c) => {
  c.header('Cache-Control', 'no-store');
  if (hasSession(c)) {
    const token = c.req.param('token').replace(/[^\w-]/g, '');
    return c.html(
      joinPage(
        `<h1 style="font-size:1.4rem">Make this browser a household device?</h1><p>This browser is signed in to Patchboard. As a household device it sees the boards and can't change anything, and it signs out here. Open the link on the tablet or phone it was made for instead.</p><form method="post" action="/join/${token}"><button type="submit" style="font:inherit;padding:.5rem 1rem">Make it a household device</button></form><p><a href="/">Keep this browser as it is</a></p>`,
      ),
    );
  }
  if (!joinHousehold(c, c.req.param('token'))) {
    return c.html('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Patchboard</title><body style="font:16px system-ui;margin:2rem;max-width:32rem"><h1 style="font-size:1.4rem">This link no longer works</h1><p>Whoever runs Patchboard removed it or made a new one. Ask them for a fresh link.</p></body>', 404);
  }
  // A household device keeps no password session: removing it later can't
  // leave the browser signed in with full access.
  logout(c);
  return c.redirect('/', 302);
});

app.post('/join/:token', (c) => {
  c.header('Cache-Control', 'no-store');
  // Only the question page above may answer it.
  const origin = c.req.header('origin');
  if (!origin || new URL(origin).host !== c.req.header('host')) return c.text('Open the link again to join', 403);
  if (!joinHousehold(c, c.req.param('token'))) return c.text('This link no longer works', 404);
  logout(c);
  return c.redirect('/', 302);
});

// The server as a picture for an e-paper panel (TRMNL, Inky, an ESP32): a
// household device's link token opens it, since such a screen keeps no
// cookie. /panel/<token>.png or .bmp; ?w= and ?h= for the panel's size,
// ?units=c or f, ?clock=24, ?invert=1.
app.get('/panel/:file', async (c) => {
  c.header('Cache-Control', 'no-store');
  const m = /^([\w-]{20,100})\.(png|bmp)$/.exec(c.req.param('file'));
  const device = m ? deviceByPanelToken(m[1]) : null;
  if (!m || !device) return c.text('No such panel', 404);
  const num = (v: string | undefined, lo: number, hi: number, d: number) => Math.min(hi, Math.max(lo, Math.round(Number(v) || d)));
  const w = num(c.req.query('w'), 200, 2560, 800);
  const h = num(c.req.query('h'), 120, 2560, 480);
  const american = (process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? '').startsWith('America/');
  const o = {
    w,
    h,
    f: (c.req.query('units') ?? (american ? 'f' : 'c')) === 'f',
    clock24: (c.req.query('clock') ?? (american ? '12' : '24')) === '24',
    invert: c.req.query('invert') === '1',
  };
  // ?widget=<board>/<widget>: that widget as one number, in place of the server summary.
  const pick = /^([\w-]+)\/([\w-]+)$/.exec(c.req.query('widget') ?? '');
  const widget = pick ? getBoard(pick[1])?.board.widgets.find((x) => x.id === pick[2] && (NUMBERS[x.type] || x.type === 'markets')) : undefined;
  if (pick && !widget) return c.text('No such widget with a number on that board', 404);
  const pic = widget ? drawNumberPanel(await panelReading(widget, o.f ? 'f' : 'c'), widget.config?.title || WIDGET_INFO[widget.type].name, o) : drawPanel(hub.snapshot(), o);
  const body = m[2] === 'png' ? png(pic) : bmp(pic);
  return c.body(new Uint8Array(body), 200, { 'Content-Type': m[2] === 'png' ? 'image/png' : 'image/bmp' });
});

/** A widget's number for a panel: shared/reading.ts with English words, or the first price for Markets. */
async function panelReading(w: Widget, unit: 'f' | 'c'): Promise<Reading | null | undefined> {
  if (w.type === 'markets') {
    const line = (w.config?.symbols ?? '').split('\n').filter(Boolean)[0];
    if (!line) return null;
    const q = (config.demo ? demoQuotes([line], 'USD') : await quotes([line], 'USD'))[0];
    if (!q || q.failed || q.price === undefined) return { value: '-', sub: `${q?.label ?? q?.symbol ?? line}: ${q?.failed ?? 'no price'}`, tone: 'warn' };
    const name = q.label ?? q.name ?? q.symbol;
    const price = q.currency ? new Intl.NumberFormat('en-US', { style: 'currency', currency: q.currency, maximumFractionDigits: q.price >= 1000 ? 0 : 2 }).format(q.price) : String(q.price);
    return { value: price, sub: q.change === undefined ? name : `${name} ${q.change >= 0 ? '▲' : '▼'} ${q.change.toFixed(2)}%`, line: q.line && q.line.length > 1 ? { data: q.line.map((v, i) => [i, v] as [number, number]), label: name } : undefined };
  }
  const snap = hub.snapshot();
  const need = historyFor(w, snap.sources);
  const history = Object.fromEntries(need.keys.map((k) => [k, series(k, need.hours * 3_600_000, 96)]));
  return readingOf(w, { sources: snap.sources, alerts: snap.alerts, limits: snap.limits, unit, now: Date.now(), history, f: PANEL_FORMAT });
}

// Static client and SPA fallback.
const indexPath = join(config.staticDir, 'index.html');
// Built files carry a hash in their name, so they keep forever. Everything
// else (icons, manifests, the page) keeps its name across releases, so the
// browser fetches it again rather than showing last release's copy.
app.use('/*', async (c, next) => {
  await next();
  if (c.req.path.startsWith('/api/') || c.res.headers.has('Cache-Control')) return;
  c.res.headers.set('Cache-Control', c.req.path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
});
// An uploaded app icon answers at the P's addresses.
app.use('/*', async (c, next) => {
  const icon = c.req.method === 'GET' ? appIconFor(c.req.path) : null;
  if (!icon) return next();
  return c.body(new Uint8Array(icon), 200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-cache' });
});
app.use('/*', serveStatic({ root: config.staticDir }));
app.get('*', (c) => {
  if (c.req.path.startsWith('/api/')) return c.json({ error: 'Not found' }, 404);
  // A build file that's gone (a tab older than the last update) is a 404, never
  // the page: a browser can't run HTML as a script, and must not keep it as one.
  if (c.req.path.startsWith('/assets/')) return c.text('Not found', 404, { 'Cache-Control': 'no-store' });
  if (!existsSync(indexPath)) return c.text('Client not built. Run `npm run build`, or use `npm run dev`.', 503);
  return c.html(readFileSync(indexPath, 'utf8'));
});

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: err.message }, 500);
});

// Sign-in settings that can't be trusted stop the server, rather than leave
// it open: AUTH=Password once meant no sign-in at all, and a database
// restored without its secret.key can't read the password it holds.
// The environment's sign-in is checked before anything saved changes.
// Saved sign-in this key can't read is kept while PATCHBOARD_PASSWORD or AUTH
// stands in for it, so putting the key back brings it back. It is replaced
// only when asked: REPLACE_LOST_SIGN_IN=1 with PATCHBOARD_PASSWORD.
function lostSignInTrouble(): string | null {
  const asked = envValue('REPLACE_LOST_SIGN_IN');
  if (asked !== '1' && asked !== 'true') return null;
  if (!signInLost()) {
    console.log('REPLACE_LOST_SIGN_IN: the saved sign-in reads with this key, so nothing was replaced. Take the variable out.');
    return null;
  }
  const password = envValue('PATCHBOARD_PASSWORD');
  if (!password) return "REPLACE_LOST_SIGN_IN replaces the lost sign-in with PATCHBOARD_PASSWORD, and that isn't set. Set it, or take REPLACE_LOST_SIGN_IN out.";
  replaceLostSignIn(hashPassword(password), randomBytes(24).toString('base64url'));
  recordAudit('patchboard', 'auth.replaced', 'sign-in', 'Lost sign-in replaced with PATCHBOARD_PASSWORD');
  console.warn('settings: the sign-in saved with a lost secret key now uses PATCHBOARD_PASSWORD, sealed with this key. Take PATCHBOARD_PASSWORD and REPLACE_LOST_SIGN_IN out and restart: Settings keeps password sign-in on.');
  return null;
}
const authTrouble = authProblem() ?? lostSignInTrouble() ?? signInUnreadable();
if (authTrouble) {
  console.error(`Patchboard won't start: ${authTrouble}`);
  process.exit(1);
}
console.log(`Sign-in: ${config.auth.mode}${config.auth.mode === 'none' ? ' (anyone who can reach this port gets in)' : ''}`);
if (config.auth.mode === 'oidc' && !config.auth.oidc.allowed.length && !config.auth.oidc.allowAnyone) {
  console.warn('OIDC_ALLOWED is empty: anyone your provider signs in gets in. List who may, or set OIDC_ALLOW_ANYONE=1 if the provider already decides.');
}

const httpServer = serve({ fetch: app.fetch, port: config.port, ...(config.listenHost ? { hostname: config.listenHost } : {}) }, (info) => {
  console.log(`patchboard: listening on :${info.port}`);
});

// A public demo starts over on a schedule. The image starts server/start.ts,
// which runs this file as a child and resets it in place (DEMO_RESET_MINUTES
// is 0 here then). Started directly, the demo leaves instead, and Docker's
// restart policy brings it back on an empty tmpfs.
if (config.demo && config.demoResetMinutes > 0) {
  setTimeout(() => {
    console.log('patchboard: demo reset');
    httpServer.close();
    setTimeout(() => process.exit(0), 500).unref();
  }, config.demoResetMinutes * 60_000);
}

// Docker stops a container with SIGTERM. Node running as the container's
// first process ignores it unless told otherwise, so every update used to
// wait out Docker's 10 seconds and end in a kill. Close the push lines and
// the port, give requests already under way 2 seconds to finish, then
// close what's left and leave. Every write is on disk by the time its
// request answers. A camera stream never finishes on its own, so it is
// closed at the 2 seconds instead of holding the stop until Docker kills it.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    console.log(`patchboard: ${signal}, stopping`);
    hub.closeLines();
    const http = httpServer as import('node:http').Server;
    http.close(() => process.exit(0));
    setTimeout(() => http.closeAllConnections(), 2000).unref();
    setTimeout(() => {
      console.warn('patchboard: still stopping after 5 s, leaving anyway');
      process.exit(0);
    }, 5000).unref();
  });
}
