import { strict as assert } from 'node:assert';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

// Every API route the server registers, and what the guards in front of them
// answer: sign-in, the household device limits and read-only mode. Moving a
// route between files must not change a line here. A new route goes in
// ROUTES, and in an exception list only if a guard lets it through.
const ROUTES = [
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
  'POST /api/updates/:name/hold',
  'DELETE /api/updates/:name',
  'PUT /api/app-order',
  'GET /api/app-order',
  'DELETE /api/app-order',
  'PUT /api/pages/:id',
  'GET /api/catalog/yaml',
  'GET /api/notes',
  'PUT /api/notes/:id',
  'GET /api/setup/thresholds',
  'PUT /api/setup/thresholds',
  'PUT /api/brand',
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
  'GET /healthz',
  'GET /join/:token',
  'POST /join/:token',
  'GET /panel/:file',
  'GET /*',
];

/** Signed out: everything says "Sign in required" (401) but these. */
const SIGNED_OUT: Record<string, number> = {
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
  'GET /healthz': 200,
  'GET /join/:token': 404,
  'POST /join/:token': 403,
  'GET /panel/:file': 404,
  'GET /*': 200,
};

/** Signed in under READ_ONLY=1: every change is refused (403) but these. */
const READ_ONLY: Record<string, number> = {
  'DELETE /api/v1/mcp': 405,
  'POST /api/v1/mcp': 202,
  'POST /api/login': 401,
  'POST /api/feeds/read': 200,
  'POST /api/hooks/diun': 401,
  'POST /join/:token': 403,
};

const PASSWORD = 'route guard synthetic passphrase';
const port = 3350 + Math.floor(Math.random() * 20);
const base = `http://127.0.0.1:${port}`;
const data = mkdtempSync(join(tmpdir(), 'pb-guards-'));

async function start(extra: Record<string, string>) {
  const env: Record<string, string | undefined> = { ...process.env, DATA_DIR: data, PORT: String(port), PATCHBOARD_PASSWORD: PASSWORD, ...extra };
  for (const k of ['AUTH', 'DEMO', ...(extra.READ_ONLY ? [] : ['READ_ONLY'])]) delete env[k];
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.ts'], { env, stdio: 'ignore' });
  for (let i = 0; i < 150; i++) {
    if (await fetch(`${base}/api/session`).then((r) => r.status < 500, () => false)) return child;
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill();
  throw new Error('server did not start');
}
const stop = (child: ChildProcess) => new Promise((r) => { child.once('exit', r); child.kill(); });
const fill = (p: string) => p.replace(/:([A-Za-z_]+)(\{[^}]*\})?/g, (_, n) => (n === 'file' ? 'x.png' : 'x'));

/** Status, and the error text when the answer is JSON; a stream is closed at once. */
async function hit(route: string, cookie: string) {
  const [method, path] = route.split(' ');
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 5000);
  try {
    const r = await fetch(base + fill(path), { method, redirect: 'manual', signal: ac.signal, headers: { 'X-Patchboard': 'action', 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) }, body: method === 'GET' ? undefined : '{}' });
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
async function check(routes: string[], cookie: string, fallback: number, says: RegExp, exceptions: Record<string, number>) {
  const wrong: string[] = [];
  for (const route of routes) {
    const got = await hit(route, cookie);
    const want = exceptions[route] ?? fallback;
    if (got.status !== want || (!(route in exceptions) && !says.test(got.error))) wrong.push(`${route}: ${got.status} ${got.error}, expected ${want}`);
  }
  assert.deepEqual(wrong, []);
  for (const route of Object.keys(exceptions)) assert.ok(routes.includes(route), `${route} is a listed route`);
}

test('sign-in and the household device limits guard every route as before', { timeout: 120_000 }, async () => {
  const child = await start({});
  try {
    const routes = ROUTES.filter((r) => r !== 'POST /api/logout');
    await check(routes, '', 401, /^Sign in required$/, SIGNED_OUT);
    const admin = await signIn();
    const made = await (await fetch(`${base}/api/household`, { method: 'POST', headers: { 'X-Patchboard': 'action', 'Content-Type': 'application/json', cookie: admin }, body: JSON.stringify({ name: 'Guard check' }) })).json();
    const joined = await fetch(base + made.path, { redirect: 'manual' });
    const device = (joined.headers.get('set-cookie') ?? '').split(';')[0];
    assert.match(device, /^pb_household=/);
    await check(routes, device, 403, /^This is a household device/, HOUSEHOLD);
  } finally {
    await stop(child);
  }
});

test('read-only mode refuses every change as before', { timeout: 120_000 }, async () => {
  const child = await start({ READ_ONLY: '1' });
  try {
    const cookie = await signIn();
    const writes = ROUTES.filter((r) => !r.startsWith('GET ') && r !== 'POST /api/logout');
    await check(writes, cookie, 403, /^Patchboard is in read-only mode/, READ_ONLY);
  } finally {
    await stop(child);
  }
});
