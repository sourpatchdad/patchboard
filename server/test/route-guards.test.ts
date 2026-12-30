import { strict as assert } from 'node:assert';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, test } from 'node:test';
import { cleanVars, startServer, type RunningServer } from '../../scripts/start-server.ts';

// What the guards in front of every route answer: sign-in, the household
// device limits, read-only mode, the action header and the Host and Origin
// checks. ROUTE_TABLE is the server's own route table, middleware included,
// in registration order (Hono tries them in that order), read from the
// running server by route-table/index.mjs. Moving a route between files must
// not change a line here. A new route goes in ROUTE_TABLE where it is
// registered, and in an exception list only if a guard lets it through.
const ROUTE_TABLE = [
  'ALL /*',
  'ALL /api/*',
  'ALL /api/*',
  'ALL /api/*',
  'ALL /api/*',
  'ALL /api/*',
  'ALL /api/*',
  'GET /api/places',
  'POST /api/first-run/done',
  'GET /api/v1',
  'GET /api/v1/status',
  'GET /api/v1/alerts',
  'GET /api/v1/containers',
  'GET /api/v1/containers/:name',
  'GET /api/v1/server',
  'GET /api/v1/boards',
  'GET /api/v1/boards/:board/widgets/:widget',
  'GET /api/v1/mcp',
  'DELETE /api/v1/mcp',
  'POST /api/v1/mcp',
  'GET /api/keys',
  'POST /api/keys',
  'DELETE /api/keys/:id',
  'GET /api/session',
  'GET /api/oidc/login',
  'GET /api/oidc/callback',
  'POST /api/login',
  'GET /api/auth/settings',
  'GET /api/security',
  'PUT /api/auth/hosts',
  'PUT /api/auth/settings',
  'POST /api/logout',
  'GET /api/audit',
  'GET /api/household',
  'GET /api/household-settings',
  'PUT /api/household-settings',
  'POST /api/household',
  'POST /api/household/:id/link',
  'POST /api/household/:id/panel',
  'PUT /api/household/:id',
  'DELETE /api/household/:id',
  'GET /api/rss/:board/:id',
  'GET /api/releases/:board/:id',
  'GET /api/linkding/search',
  'GET /api/bookmarks/:board/:id',
  'GET /api/markets/:board/:id',
  'GET /api/widgets/:board/:id',
  'GET /api/frames/:board/:id',
  'POST /api/widgets/preview',
  'GET /api/manifest/w/:board/:widget',
  'GET /api/samples',
  'GET /api/snapshot',
  'GET /api/events',
  'GET /api/feeds',
  'GET /api/feed-img/:entry/:n',
  'POST /api/feeds/read-all',
  'POST /api/feeds/read',
  'GET /api/logs/:name',
  'GET /api/monitor/feed',
  'GET /api/containers/:name/updates',
  'GET /api/containers/:name/history',
  'GET /api/containers/:name/notes',
  'GET /api/containers/:name',
  'POST /api/containers/:name/ignore',
  'POST /api/monitor/mutes',
  'POST /api/alerts/:id/ignore',
  'POST /api/containers/:name/action',
  'POST /api/downloads/:id/altspeed',
  'GET /api/downloads/:id/list',
  'POST /api/downloads/:id/entries/:entry/:action',
  'GET /api/downloads/:id/entries/:entry/detail',
  'POST /api/downloads/:id/entries/:entry/set/:what',
  'POST /api/downloads/:id/add',
  'POST /api/downloads/:id/:action',
  'POST /api/downloads/:id/items/:item/:action',
  'POST /api/arr/:id/:action/:item?',
  'GET /api/library/:app/items',
  'GET /api/library/:app/wanted',
  'GET /api/library/:app/queue',
  'GET /api/library/:app/options',
  'GET /api/library/:app/find',
  'POST /api/library/:app/:part/:id/:action',
  'GET /api/library/:app/history',
  'GET /api/library/:app/items/:id/show',
  'POST /api/library/:app/items/:id/season/:season/:action',
  'POST /api/library/:app/search-all',
  'GET /api/indexers',
  'POST /api/indexers/test-all',
  'POST /api/indexers/:id/:action',
  'GET /api/subtitles/:kind',
  'POST /api/subtitles/:kind/search-all',
  'POST /api/subtitles/:kind/:id/search',
  'POST /api/library/:app/add',
  'POST /api/dns/:id/:action',
  'GET /api/dns/:id/log',
  'GET /api/dns/:id/domains',
  'POST /api/dns/:id/domains/:action',
  'GET /api/requests/find',
  'GET /api/requests/:which',
  'POST /api/requests/ask',
  'POST /api/requests/:id/:action',
  'POST /api/books/:id/approve',
  'GET /api/media/libraries',
  'GET /api/media/:server/library/:library',
  'POST /api/media/:server/stop/:session',
  'POST /api/media/:server/scan/:library',
  'POST /api/proxmox/:vmid/:action',
  'GET /api/ha/entities',
  'GET /api/chores/:board/:id',
  'POST /api/chores/:board/:id',
  'GET /api/ha/history',
  'GET /api/ha/todo/:entity',
  'POST /api/ha/todo/:entity',
  'POST /api/ha/:entity/:action',
  'POST /api/wake/:name',
  'GET /api/setup/integrations',
  'POST /api/setup/integrations/:id/test',
  'PUT /api/setup/integrations/:id',
  'GET /api/digest',
  'PUT /api/digest',
  'POST /api/digest/send',
  'POST /api/setup/integrations/:id/find-key',
  'POST /api/setup/adopt-env',
  'POST /api/catalog/adopt',
  'POST /api/catalog/import-homepage',
  'DELETE /api/setup/integrations/:id',
  'GET /api/trakt',
  'POST /api/trakt/connect',
  'POST /api/trakt/disconnect',
  'POST /api/checks/trust',
  'POST /api/containers/:name/update',
  'GET /api/updates/batch',
  'GET /api/updates/registry',
  'POST /api/updates/all',
  'POST /api/updates/batch/stop',
  'POST /api/jobs/:id/rollback',
  'GET /api/containers/:name/job',
  'GET /api/jobs/:id',
  'GET /api/self/releases',
  'POST /api/self/check',
  'POST /api/hooks/diun',
  'GET /api/appearance',
  'PUT /api/appearance',
  'GET /api/boards',
  'GET /api/boards/:id',
  'POST /api/boards',
  'PUT /api/boards/:id',
  'DELETE /api/boards/:id',
  'GET /api/board-versions/:id',
  'GET /api/board-versions/:id/:version',
  'POST /api/updates/:name/hold',
  'DELETE /api/updates/:name',
  'PUT /api/app-order',
  'GET /api/app-order',
  'DELETE /api/app-order',
  'PUT /api/pages/:id',
  'PUT /api/menu',
  'GET /api/catalog/yaml',
  'GET /api/notes',
  'PUT /api/notes/:id',
  'GET /api/setup/thresholds',
  'PUT /api/setup/thresholds',
  'PUT /api/brand',
  'GET /api/backup',
  'POST /api/backup',
  'POST /api/backup/upload',
  'DELETE /api/backup/upload',
  'POST /api/backup/open',
  'POST /api/backup/restore',
  'POST /api/backup/previous',
  'DELETE /api/backup/previous/:id',
  'GET /api/setup',
  'POST /api/setup/preview',
  'PUT /api/setup',
  'GET /api/secrets',
  'PUT /api/secrets/:name',
  'DELETE /api/secrets/:name',
  'GET /api/appstats',
  'GET /api/art/:src/:id',
  'PUT /api/app-icon',
  'DELETE /api/app-icon',
  'POST /api/icons',
  'POST /api/car/:vin/command/:cmd',
  'GET /api/car-art/:car/:file',
  'GET /api/icons/:file',
  'GET /api/icon-names',
  'GET /api/icon/:kind/:file',
  'GET /api/icon-url',
  'GET /api/catalog/audit',
  'GET /api/runbook/:name',
  'GET /api/uptime',
  'GET /api/hosts/:name/beszel',
  'GET /api/history',
  'GET /api/img/:kind{jellyfin|emby}',
  'GET /api/img/frigate',
  'GET /api/live/frigate',
  'GET /api/img/tautulli',
  'GET /api/img/plex',
  'GET /api/img/ha-printer',
  'GET /api/img/linkding',
  'GET /api/img/audiobookshelf',
  'GET /api/img/kavita',
  'GET /api/img/komga',
  'GET /api/pictures',
  'POST /api/pictures',
  'DELETE /api/pictures/:file',
  'GET /api/pictures/albums',
  'GET /api/pictures/try',
  'GET /api/pictures/of/:board/:widget',
  'GET /api/img/own/:file',
  'GET /api/img/immich/:id',
  'GET /healthz',
  'GET /join/:token',
  'POST /join/:token',
  'GET /panel/:file',
  'ALL /*',
  'ALL /*',
  'ALL /*',
  'GET /*',
];

/** Signed out: everything says "Sign in required" (401) but these. */
const SIGNED_OUT: Record<string, number> = {
  'POST /api/logout': 200,
  'GET /api/session': 200,
  'GET /api/oidc/login': 400,
  'GET /api/oidc/callback': 400,
  'POST /api/login': 401,
  'POST /api/hooks/diun': 401,
  'GET /healthz': 200,
  'GET /join/:token': 404,
  'POST /join/:token': 403,
  'GET /panel/:file': 404,
  'GET /*': 200,
};

/** A household device: everything is refused (403) but these. */
const HOUSEHOLD: Record<string, number> = {
  'GET /api/session': 200,
  'GET /api/rss/:board/:id': 200,
  'GET /api/releases/:board/:id': 200,
  'GET /api/bookmarks/:board/:id': 200,
  'GET /api/markets/:board/:id': 200,
  'GET /api/widgets/:board/:id': 404,
  'GET /api/manifest/w/:board/:widget': 404,
  'GET /api/snapshot': 200,
  'GET /api/events': 200,
  'GET /api/feeds': 404,
  'GET /api/feed-img/:entry/:n': 404,
  'GET /api/monitor/feed': 200,
  'GET /api/chores/:board/:id': 404,
  'POST /api/chores/:board/:id': 404,
  'GET /api/ha/history': 200,
  'GET /api/ha/todo/:entity': 403,
  'POST /api/ha/todo/:entity': 403,
  'GET /api/self/releases': 200,
  'GET /api/appearance': 200,
  'GET /api/boards': 200,
  'GET /api/boards/:id': 404,
  'GET /api/app-order': 200,
  'GET /api/notes': 200,
  'GET /api/appstats': 200,
  'GET /api/art/:src/:id': 404,
  'GET /api/car-art/:car/:file': 404,
  'GET /api/icons/:file': 404,
  'GET /api/icon/:kind/:file': 404,
  'GET /api/uptime': 200,
  'GET /api/history': 200,
  'GET /api/img/:kind{jellyfin|emby}': 404,
  'GET /api/img/frigate': 404,
  'GET /api/live/frigate': 404,
  'GET /api/img/tautulli': 404,
  'GET /api/img/plex': 404,
  'GET /api/img/ha-printer': 404,
  'GET /api/img/linkding': 404,
  'GET /api/img/audiobookshelf': 404,
  'GET /api/img/kavita': 404,
  'GET /api/img/komga': 404,
  'GET /api/pictures/of/:board/:widget': 404,
  'GET /api/img/own/:file': 404,
  'GET /api/img/immich/:id': 404,
  'GET /healthz': 200,
  'GET /join/:token': 404,
  'POST /join/:token': 403,
  'GET /panel/:file': 404,
  'GET /*': 200,
};

/** Signed in under READ_ONLY=1: every change is refused (403) but these. */
const READ_ONLY: Record<string, number> = {
  // No such device; one that exists is removed (open-lines.test.ts).
  'DELETE /api/household/:id': 404,
  'POST /api/logout': 200,
  'DELETE /api/v1/mcp': 405,
  'POST /api/v1/mcp': 202,
  'POST /api/login': 401,
  'POST /api/feeds/read': 200,
  'POST /api/hooks/diun': 401,
  'POST /join/:token': 403,
};

/**
 * Signed in, a change without the action header is refused (403), except
 * by these: sign-in and the household link can't send one, webhooks carry a
 * token instead, and the MCP endpoint only reads (202 is its answer to a
 * notification; it takes no DELETE). Signing out works without it too: another
 * site's request carries no session cookie, so it has nobody to sign out.
 */
const NO_HEADER: Record<string, number> = {
  'POST /api/logout': 200,
  'POST /api/login': 401,
  'POST /join/:token': 403,
  'POST /api/hooks/diun': 401,
  'POST /api/v1/mcp': 202,
  'DELETE /api/v1/mcp': 405,
};

/** Paths for the header check that get past a route's own checks of its parameters, which come first. */
const ASKED_AS: Record<string, string> = {
  'POST /api/alerts/:id/ignore': '/api/alerts/unifi-x/ignore',
  'POST /api/downloads/:id/:action': '/api/downloads/qbit/pause',
  'POST /api/dns/:id/:action': '/api/dns/pihole/resume',
  'POST /api/requests/:id/:action': '/api/requests/1/approve',
};

/** Signed in, on an install with nothing connected and no Docker to reach: what each read answers. */
const ADMIN_READS: Record<string, number> = {
  'GET /api/v1': 200,
  'GET /api/v1/status': 200,
  'GET /api/v1/alerts': 200,
  'GET /api/v1/containers': 200,
  'GET /api/v1/boards': 200,
  'GET /api/v1/boards/:board/widgets/:widget': 404,
  'GET /api/v1/mcp': 405,
  'GET /api/keys': 200,
  'GET /api/session': 200,
  'GET /api/auth/settings': 200,
  'GET /api/security': 200,
  'GET /api/audit': 200,
  'GET /api/household': 200,
  'GET /api/household-settings': 200,
  'GET /api/rss/:board/:id': 200,
  'GET /api/linkding/search': 404,
  'GET /api/bookmarks/:board/:id': 200,
  'GET /api/widgets/:board/:id': 404,
  'GET /api/manifest/w/:board/:widget': 404,
  'GET /api/samples': 200,
  'GET /api/snapshot': 200,
  'GET /api/events': 200,
  'GET /api/containers/:name/updates': 200,
  'GET /api/containers/:name/history': 404,
  'GET /api/containers/:name/notes': 404,
  'GET /api/downloads/:id/list': 404,
  'GET /api/downloads/:id/entries/:entry/detail': 404,
  'GET /api/library/:app/items': 404,
  'GET /api/library/:app/wanted': 404,
  'GET /api/library/:app/queue': 404,
  'GET /api/library/:app/options': 404,
  'GET /api/library/:app/find': 404,
  'GET /api/library/:app/history': 404,
  'GET /api/library/:app/items/:id/show': 404,
  'GET /api/indexers': 404,
  'GET /api/subtitles/:kind': 404,
  'GET /api/dns/:id/log': 404,
  'GET /api/dns/:id/domains': 404,
  'GET /api/requests/find': 404,
  'GET /api/requests/:which': 404,
  'GET /api/media/libraries': 200,
  'GET /api/media/:server/library/:library': 404,
  'GET /api/ha/entities': 404,
  'GET /api/chores/:board/:id': 404,
  'GET /api/ha/history': 200,
  'GET /api/ha/todo/:entity': 403,
  'GET /api/setup/integrations': 200,
  'GET /api/digest': 200,
  'GET /api/updates/batch': 200,
  'GET /api/updates/registry': 200,
  'GET /api/containers/:name/job': 200,
  'GET /api/jobs/:id': 404,
  'GET /api/appearance': 200,
  'GET /api/boards': 200,
  'GET /api/boards/:id': 404,
  'GET /api/board-versions/:id': 404,
  'GET /api/board-versions/:id/:version': 404,
  'GET /api/app-order': 200,
  'GET /api/catalog/yaml': 200,
  'GET /api/notes': 200,
  'GET /api/setup/thresholds': 200,
  'GET /api/backup': 200,
  'GET /api/setup': 200,
  'GET /api/secrets': 200,
  'GET /api/catalog/audit': 200,
  'GET /api/runbook/:name': 200,
  'GET /api/hosts/:name/beszel': 404,
  'GET /api/img/:kind{jellyfin|emby}': 404,
  'GET /api/img/frigate': 404,
  'GET /api/img/tautulli': 404,
  'GET /api/img/plex': 404,
  'GET /api/img/linkding': 404,
  'GET /api/img/audiobookshelf': 404,
  'GET /api/img/kavita': 404,
  'GET /api/img/komga': 404,
  'GET /api/pictures': 200,
  'GET /api/pictures/albums': 404,
  'GET /api/pictures/try': 200,
  'GET /api/pictures/of/:board/:widget': 404,
  'GET /api/img/own/:file': 404,
  'GET /api/img/immich/:id': 404,
  'GET /healthz': 200,
  'GET /join/:token': 200,
  'GET /*': 200,
  // Asks GitHub, and answers with an empty list when it can't.
  'GET /api/self/releases': 200,
  'GET /api/places': 200,
  'GET /api/v1/containers/:name': 404,
  'GET /api/v1/server': 200,
  'GET /api/oidc/login': 400,
  'GET /api/oidc/callback': 400,
  'GET /api/releases/:board/:id': 200,
  'GET /api/markets/:board/:id': 200,
  'GET /api/frames/:board/:id': 404,
  'GET /api/feeds': 404,
  'GET /api/feed-img/:entry/:n': 404,
  'GET /api/logs/:name': 200,
  'GET /api/monitor/feed': 200,
  'GET /api/containers/:name': 502,
  'GET /api/trakt': 200,
  'GET /api/appstats': 200,
  'GET /api/art/:src/:id': 404,
  'GET /api/car-art/:car/:file': 404,
  'GET /api/icons/:file': 404,
  'GET /api/icon-names': 200,
  'GET /api/icon/:kind/:file': 404,
  'GET /api/icon-url': 404,
  'GET /api/uptime': 200,
  'GET /api/history': 200,
  'GET /api/live/frigate': 404,
  'GET /api/img/ha-printer': 404,
  'GET /panel/:file': 404,
};

const SIGN_OUT = 'POST /api/logout';
const PASSWORD = 'route guard synthetic passphrase';
// Set by start(): the server under test, on a port the system picked.
let base = '';
let port = 0;
const data = mkdtempSync(join(tmpdir(), 'pb-guards-'));
after(() => rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
const tableFile = join(data, 'routes.txt');
// The page the fallback serves, so the test doesn't depend on a client build (CI's test job has none).
const staticDir = join(data, 'web');
mkdirSync(staticDir);
writeFileSync(join(staticDir, 'index.html'), '<!doctype html><title>Patchboard</title>');
const hook = pathToFileURL(join(import.meta.dirname, 'route-table', 'index.mjs')).href;

/** Nothing from this machine but Node itself, so the answers are the same on a developer's computer, in CI and in a fresh clone. */
async function start(extra: Record<string, string>): Promise<RunningServer> {
  const server = await startServer({ dir: data, only: cleanVars(), node: ['--import', hook], vars: { PATCHBOARD_PASSWORD: PASSWORD, ROUTE_TABLE_OUT: tableFile, STATIC_DIR: staticDir, ...extra } });
  ({ base, port } = server);
  return server;
}
const fill = (p: string) => p.replace(/:([A-Za-z_]+)(\{[^}]*\})?/g, (_, n) => (n === 'file' ? 'x.png' : 'x'));
/** The routes to ask, sign-out last: it ends the session the others are asked with. */
const routes = (filter: (r: string) => boolean) => {
  const list = ROUTE_TABLE.filter((r) => !r.startsWith('ALL ') && filter(r));
  return [...list.filter((r) => r !== SIGN_OUT), ...list.filter((r) => r === SIGN_OUT)];
};

/** Status, and the error text when the answer is JSON; a stream is closed at once. */
async function hit(route: string, cookie: string, headers: Record<string, string> = { 'X-Patchboard': 'action' }, asked?: string) {
  const [method, path] = route.split(' ');
  const ac = new AbortController();
  // Past the 8 seconds GET /api/self/releases gives GitHub, for a machine with no way out.
  const timer = setTimeout(() => ac.abort(), 12_000);
  try {
    const r = await fetch(base + (asked ?? fill(path)), { method, redirect: 'manual', signal: ac.signal, headers: { 'Content-Type': 'application/json', ...headers, ...(cookie ? { cookie } : {}) }, body: method === 'GET' ? undefined : '{}' });
    const type = r.headers.get('content-type') ?? '';
    if (type.startsWith('text/event-stream')) { ac.abort(); return { status: r.status, error: '' }; }
    const text = await r.text();
    let error = '';
    if (type.startsWith('application/json')) { try { error = String(JSON.parse(text)?.error ?? ''); } catch {} }
    return { status: r.status, error };
  } finally { clearTimeout(timer); }
}
async function signIn() {
  const r = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'X-Patchboard': 'action', 'Content-Type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }) });
  assert.equal(r.status, 200, 'signs in');
  return (r.headers.get('set-cookie') ?? '').split(';')[0];
}
/** Each route's answer, against what the guard says by default and the listed exceptions. */
async function check(list: string[], fallback: number, says: RegExp, exceptions: Record<string, number>, ask: (route: string) => ReturnType<typeof hit>) {
  const wrong: string[] = [];
  for (const route of list) {
    const got = await ask(route);
    const want = exceptions[route] ?? fallback;
    if (got.status !== want || (!(route in exceptions) && !says.test(got.error))) wrong.push(`${route}: ${got.status} ${got.error}, expected ${want}`);
  }
  assert.deepEqual(wrong, []);
  for (const route of Object.keys(exceptions)) assert.ok(ROUTE_TABLE.includes(route), `${route} is a listed route`);
}

test('the server registers these routes and middleware, in this order', { timeout: 60_000 }, async () => {
  const server = await start({});
  try {
    // Written by a 25 ms timer in the server (route-table/hono.mjs), so it can come a moment after the port opens.
    for (let i = 0; i < 100 && !existsSync(tableFile); i++) await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(readFileSync(tableFile, 'utf8').split('\n'), ROUTE_TABLE);
  } finally {
    await server.stop();
  }
});

test('sign-in, the household device limits, the action header and the host checks guard every route as before', { timeout: 180_000 }, async () => {
  const server = await start({});
  try {
    await check(routes(() => true), 401, /^Sign in required$/, SIGNED_OUT, (r) => hit(r, ''));
    let admin = await signIn();

    // Every change needs the action header, which a page on another site can't send.
    await check(routes((r) => !r.startsWith('GET ')), 403, /^Missing action header$/, NO_HEADER, (r) => hit(r, admin, {}, ASKED_AS[r]));
    assert.equal((await hit('GET /api/setup', admin)).status, 401, 'signing out ended the session');
    admin = await signIn();

    // Reads answer a signed-in admin as before.
    const unlisted = routes((r) => r.startsWith('GET ') && !(r in ADMIN_READS));
    assert.deepEqual(unlisted, [], 'each read has its answer in ADMIN_READS');
    const wrong: string[] = [];
    for (const [route, want] of Object.entries(ADMIN_READS)) {
      const got = await hit(route, admin);
      if (got.status !== want) wrong.push(`${route}: ${got.status} ${got.error}, expected ${want}`);
    }
    assert.deepEqual(wrong, []);

    // DNS rebinding: another name in Host, or a change from another origin.
    // fetch won't send another Host, so this one goes by node:http.
    const foreignHost = await new Promise<number | undefined>((ok, fail) => request({ port, path: '/api/snapshot', headers: { host: 'patchboard.attacker.example', cookie: admin } }, (r) => { r.resume(); ok(r.statusCode); }).on('error', fail).end());
    assert.equal(foreignHost, 403);
    const foreignOrigin = await fetch(`${base}/api/boards`, { method: 'POST', headers: { origin: 'http://attacker.example', 'X-Patchboard': 'action', 'Content-Type': 'application/json', cookie: admin }, body: '{}' });
    assert.equal(foreignOrigin.status, 403);
    assert.equal((await foreignOrigin.json()).error, 'Cross-origin request refused');

    // An API key reads /api/v1 and opens nothing else.
    const made = await (await fetch(`${base}/api/keys`, { method: 'POST', headers: { 'X-Patchboard': 'action', 'Content-Type': 'application/json', cookie: admin }, body: JSON.stringify({ name: 'Guard check' }) })).json();
    const bearer = { authorization: `Bearer ${made.key}` };
    assert.equal((await fetch(`${base}/api/v1/status`, { headers: bearer })).status, 200);
    assert.equal((await fetch(`${base}/api/setup`, { headers: bearer })).status, 401);
    assert.equal((await fetch(`${base}/api/secrets`, { headers: bearer })).status, 401);

    // Typed or scanned, as on a new tablet: a browser that doesn't say so is asked again first (join.test.ts).
    const joined = await fetch(base + (await (await fetch(`${base}/api/household`, { method: 'POST', headers: { 'X-Patchboard': 'action', 'Content-Type': 'application/json', cookie: admin }, body: JSON.stringify({ name: 'Guard check' }) })).json()).path, { redirect: 'manual', headers: { 'Sec-Fetch-Site': 'none' } });
    const device = (joined.headers.get('set-cookie') ?? '').split(';')[0];
    assert.match(device, /^pb_household=/);
    await check(routes(() => true), 403, /^This is a household device/, HOUSEHOLD, (r) => hit(r, device));
  } finally {
    await server.stop();
  }
});

test('read-only mode refuses every change as before', { timeout: 120_000 }, async () => {
  const server = await start({ READ_ONLY: '1' });
  try {
    const cookie = await signIn();
    await check(routes((r) => !r.startsWith('GET ')), 403, /^Patchboard is in read-only mode/, READ_ONLY, (r) => hit(r, cookie));
    assert.equal((await hit('GET /api/setup', cookie)).status, 401, 'and signing out works there too');
  } finally {
    await server.stop();
  }
});
