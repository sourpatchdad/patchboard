// The server's starting point. In order: read saved settings, check sign-in
// before anything is written, seal saved values again (server/reseal.ts),
// start the hub that polls every integration, add the middleware every
// request passes through, register the routes (server/routes, one file per
// area), add the static client and its fallback, listen, and stop cleanly.
//
// Hono answers with the first route that matches, so the order of the
// register calls below is part of how requests are answered. Keep it, and
// keep the middleware above them. server/test/route-guards.test.ts holds the
// whole route table and fails on any change to it.

// First: it puts a restored data folder in place before anything opens the database.
import { confirmRestore, justRestored, tidyWork } from './swap.ts';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { join } from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { appIconFor } from './appicon.ts';
import { apiRoutes } from './api.ts';
import { markExistingInstall } from './firstrun.ts';
import { frameSources, sealSavedBoards } from './boards.ts';
import { copyBeforeChange } from './versions.ts';
import { exportSetup } from './restore.ts';
import { loadSavedSettings, signInUnreadable, signInLost, replaceLostSignIn } from './setup.ts';
import { resealAtStart } from './reseal.ts';
import { limitBodies, onUncaught } from './limits.ts';
import { authProblem, config, envValue } from './config.ts';
import { initCatalog, setCatalogOrder } from './catalog.ts';
import { demoAdapters } from './demo.ts';
import { Hub, seedDemoHistory, seedDemoSamples } from './hub.ts';
import { seedDemoCar } from './demo-car.ts';
import { sealOrder } from './sealwidgets.ts';
import { sealingHeld } from './vault.ts';
import { kvGet, kvSet, recordAudit } from './db.ts';
import { householdGuard } from './household.ts';
import { endAllSessions, endSessionsOfOldSignIn, noteVisitor, hashPassword, readOnlyGuard, requireAuth, securityHeaders } from './security.ts';
import { whenTraktConnects } from './trakt-auth.ts';
import { type AppOrder, validateOrder } from '../shared/order.ts';
import { realAdapters } from './adapter-registry.ts';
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
import { registerAssets, registerIcons } from './routes/assets.ts';
import { registerCar } from './routes/car.ts';
import { registerServerInfo } from './routes/server-info.ts';
import { registerImages } from './routes/images.ts';
import { registerPictures } from './routes/pictures.ts';
import { registerPublic, panelReading } from './routes/public.ts';

loadSavedSettings();

// Sign-in settings that can't be trusted stop the server, rather than leave
// it open: AUTH=Password once meant no sign-in at all, and a database
// restored without its secret.key can't read the password it holds.
// The environment's sign-in is checked first, and all of it runs before
// anything is written: no reseal, no demo data, no secret.key.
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
  endAllSessions();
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
// Only now, with sign-in sound, is anything sealed again.
resealAtStart();
// Whoever was signed in when a backup was made, or before one was restored, signs in again.
if (justRestored()) endAllSessions();
if (endSessionsOfOldSignIn()) {
  recordAudit('patchboard', 'auth.changed', 'sign-in', 'Changed in the environment: every browser signs in again');
  console.log('Sign-in changed since the last start, so every browser signed in before signs in again. Household devices stay.');
}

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
  const order = v && 'order' in v ? (sealingHeld() ? v.order : sealOrder(v.order)) : null;
  if (order && v && 'order' in v && order !== v.order) kvSet('app-order', order);
  setCatalogOrder(order);
}
initCatalog(() => hub.refreshAlerts());
hub.start();
whenTraktConnects(() => void hub.pollNow('trakt'));
// Keys typed into API widgets before they moved to the key store.
sealSavedBoards();
// Before this version saves a board for the first time: the boards as an older one left them.
if (!config.demo) {
  try {
    const copy = copyBeforeChange(exportSetup);
    if (copy) console.log(`patchboard: boards, apps, pages and notes as they were before 2.0 are copied to ${copy}. Any Patchboard can restore that file in Settings, Connections, Backup.`);
  } catch (err) {
    console.error(`patchboard: couldn't copy the boards to the data folder before changing them: ${(err as Error).message}. Each board's own first version is still kept.`);
  }
}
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
// After sign-in, so a request that will be refused is never read; sign-in
// itself and the other open routes still get the limit (server/limits.ts).
app.use('/api/*', limitBodies());

const deps: RouteDeps = { hub, restart: () => setTimeout(() => stop('restoring, so stopping for Docker to start it again', 75), 500) };
registerFirstRun(app, deps);
// The read-only API for scripts and AI tools (server/api.ts), and its keys.
app.route('/api/v1', apiRoutes({ snapshot: () => hub.snapshot(), reading: (w, unit) => panelReading(hub, w, unit, null) }));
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
registerAssets(app, deps);
registerCar(app, deps);
registerIcons(app, deps);
registerServerInfo(app, deps);
registerImages(app, deps);
registerPictures(app, deps);
registerPublic(app, deps);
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

app.onError(onUncaught);

const httpServer = serve({ fetch: app.fetch, port: config.port, ...(config.listenHost ? { hostname: config.listenHost } : {}) }, (info) => {
  console.log(`patchboard: listening on :${info.port}`);
  // Up on the restored data, so it stays.
  const restored = confirmRestore();
  try {
    if (restored) recordAudit(restored.who, restored.kind === 'backup' ? 'backup.restored' : 'backup.put-back', 'patchboard', restored.made);
  } catch (e) {
    console.error("restore: it's done, but couldn't be noted in Activity:", (e as Error).name);
  }
  if (!config.demo) tidyWork();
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
function stop(why: string, code: number): void {
  console.log(`patchboard: ${why}`);
  hub.closeLines();
  const http = httpServer as import('node:http').Server;
  http.close(() => process.exit(code));
  setTimeout(() => http.closeAllConnections(), 2000).unref();
  setTimeout(() => {
    console.warn('patchboard: still stopping after 5 s, leaving anyway');
    process.exit(code);
  }, 5000).unref();
}
for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => stop(`${signal}, stopping`, 0));
