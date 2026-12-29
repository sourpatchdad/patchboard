import './isolate.ts';
import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { cleanVars, startServer } from '../../scripts/start-server.ts';
import { NUMBERS, WIDGET_INFO, type WidgetType } from '../../shared/board.ts';
import { readingOf } from '../../shared/reading.ts';
import type { Alert, ServerEvent, Snapshot, SourceState } from '../../shared/types.ts';
import { judge } from '../alerts.ts';
import { READS } from '../household.ts';
import { demoAdapters, demoCatalog } from '../demo.ts';
import { drawPanel, PANEL_FORMAT, png } from '../panel.ts';
import { panelReading } from '../routes/public.ts';
import { forgetNames, householdEvent, householdSnapshot, meetNames, nameless } from '../viewers.ts';

// How this server is guarded is for whoever runs it. A real server raises
// those warnings here, and every answer and live update a household device
// gets is searched for them.

const PASSWORD = 'viewers synthetic passphrase';
const dir = mkdtempSync(join(tmpdir(), 'pb-viewers-'));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));

/** Every administrator warning a test server can be made to raise, by id and by its words. */
const RAISED = ['proxy-unnamed', 'hook-turned-away'];
const TELLS = [...RAISED, 'open-to-internet', 'oidc-open', 'key-not-used', 'TRUSTED_PROXIES', 'PATCHBOARD_SECRET_KEY', 'turned away a webhook', 'know the proxy in front'];
const told = (text: string) => TELLS.filter((t) => text.includes(t));

/** Keeps everything a live line sends. */
function line(base: string, cookie: string, path = '/api/events'): Promise<{ text: () => string; close: () => void }> {
  return new Promise((ready, fail) => {
    let text = '';
    const req = http.get(base + path, { agent: false, headers: { Cookie: cookie } }, (res) => {
      res.setEncoding('utf8');
      res.on('data', (d) => {
        text += d;
        ready({ text: () => text, close: () => req.destroy() });
      });
      res.on('error', () => {});
    });
    req.on('error', fail);
  });
}

test('a household device is never told how the server is guarded, in any answer or live update', { timeout: 90_000 }, async () => {
  const web = join(dir, 'web');
  mkdirSync(web);
  writeFileSync(join(web, 'index.html'), '<!doctype html><title>Patchboard</title>');
  const s = await startServer({ dir, only: cleanVars(), vars: { PATCHBOARD_PASSWORD: PASSWORD, STATIC_DIR: web } });
  const lines: { close: () => void }[] = [];
  try {
    const call = (method: string, path: string, cookie = '', body?: unknown, more: Record<string, string> = {}) =>
      fetch(s.base + path, { method, redirect: 'manual', headers: { 'X-Patchboard': 'action', 'Content-Type': 'application/json', Cookie: cookie, ...more }, body: body === undefined ? undefined : JSON.stringify(body) });
    const admin = ((await call('POST', '/api/login', '', { password: PASSWORD })).headers.get('set-cookie') ?? '').split(';')[0];
    const { id, path } = await (await call('POST', '/api/household', admin, { name: 'Kitchen tablet' })).json();
    const device = ((await fetch(s.base + path, { redirect: 'manual', headers: { 'Sec-Fetch-Site': 'none' } })).headers.get('set-cookie') ?? '').split(';')[0];
    assert.match(device, /^pb_household=/);
    const mine = await line(s.base, admin);
    const theirs = await line(s.base, device);
    lines.push(mine, theirs);

    // Raised while both watch: a proxy nobody named, then a webhook with no token.
    await call('GET', '/api/session', admin, undefined, { 'X-Forwarded-For': '203.0.113.7' });
    assert.equal((await call('POST', '/api/hooks/diun', '', { image: 'example/app' })).status, 401);
    // Saving thresholds looks at the alerts again, so the test needn't wait for a poll.
    const saved = await call('PUT', '/api/setup/thresholds', admin, {});
    assert.equal(saved.status, 200, await saved.text());
    for (let i = 0; i < 100 && RAISED.some((r) => !mine.text().includes(r)); i++) await new Promise((r) => setTimeout(r, 100));

    for (const r of RAISED) assert.ok(mine.text().includes(r), `the administrator's live line says ${r}`);
    const snap: Snapshot = await (await call('GET', '/api/snapshot', admin)).json();
    for (const r of RAISED) assert.ok(snap.alerts.some((a) => a.id === r && a.admin), `the administrator's snapshot says ${r}`);
    assert.ok(theirs.text().includes('"type":"alerts"'), 'the device was sent the same update');
    assert.deepEqual(told(theirs.text()), [], 'its live line');

    const home = await (await call('GET', '/api/boards/home', admin)).json();
    const reads = [...READS].filter((p) => p !== '/api/events' && p !== '/api/monitor/feed');
    for (const p of [...reads, '/api/boards/home', ...home.board.widgets.map((w: { id: string }) => `/api/widgets/home/${w.id}`)]) {
      const said = told(await (await call('GET', p, device)).text());
      // Release notes are public and name settings; which warnings this server has is not in them.
      assert.deepEqual(p === '/api/self/releases' ? said.filter((x) => RAISED.includes(x)) : said, [], p);
    }
    // The pages that do say it turn the device away.
    for (const p of ['/api/containers/photos', '/api/containers/photos/history', '/api/logs/photos', '/api/security', '/api/v1/alerts', '/api/v1/status', '/api/setup', '/api/auth/settings', '/api/audit']) {
      const r = await call('GET', p, device);
      assert.equal(r.status, 403, p);
      assert.deepEqual(told(await r.text()), [], p);
    }
    // Coming back on a new line, as after a restart or a nap.
    const again = await line(s.base, device);
    lines.push(again);
    await call('PUT', `/api/household/${id}`, admin, { name: 'Hall tablet' });
    await new Promise((r) => setTimeout(r, 500));
    assert.deepEqual(told(again.text()), []);
  } finally {
    for (const l of lines) l.close();
    await s.stop();
  }
});

/** A Docker with three containers, two of them Patchboard: the one asking, built here, and another from its image. */
function docker(log: Record<string, string>): Promise<{ port: number; close: () => void }> {
  const s = http.createServer((req, res) => {
    const path = new URL(req.url!, 'http://x').pathname.replace(/^\/v[\d.]+/, '');
    const send = (body: unknown, code = 200) => void res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    if (path === '/containers/json') return send(Object.keys(log).map((n) => ({ Id: `${n}-id`, Names: [`/${n}`], Image: n === 'twin' ? 'ghcr.io/sourpatchdad/patchboard:latest' : `local/${n}`, State: 'running', Status: 'Up 2 hours', Created: 1, Labels: {} })));
    const [, name, what] = /^\/containers\/([^/]+)\/(\w+)$/.exec(path) ?? [];
    if (what === 'logs') return void res.writeHead(200).write(`${new Date().toISOString()} ${log[name]}\n`);
    // Any other name it asks about is its own host name.
    if (what === 'json') return send({ Id: 'x', Name: `/${log[name] ? name : 'dash'}`, Image: 'sha256:0', Created: new Date().toISOString(), State: { Status: 'running', StartedAt: new Date().toISOString() }, Config: { Image: 'local/x', Tty: true } });
    send({}, 404);
  });
  return new Promise((ready) => s.listen(0, '127.0.0.1', () => ready({ port: (s.address() as { port: number }).port, close: () => (s.closeAllConnections(), s.close()) })));
}

test("the Monitor's feed gives a household device other apps' problems, and none of Patchboard's own", { timeout: 60_000 }, async () => {
  const own = mkdtempSync(join(tmpdir(), 'pb-feed-'));
  const mine = "sign-in: requests arrive through a proxy TRUSTED_PROXIES doesn't name, so failed sign-ins through it count as one visitor";
  const d = await docker({ dash: mine, twin: `WARN ${mine}`, notes: 'ERROR disk full' });
  const s = await startServer({ dir: own, only: cleanVars(), vars: { PATCHBOARD_PASSWORD: PASSWORD, DOCKER_HOST: `tcp://127.0.0.1:${d.port}` } });
  const lines: { close: () => void }[] = [];
  try {
    const post = (path: string, cookie: string, body: unknown) => fetch(s.base + path, { method: 'POST', headers: { 'X-Patchboard': 'action', 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(body) });
    const admin = ((await post('/api/login', '', { password: PASSWORD })).headers.get('set-cookie') ?? '').split(';')[0];
    const { path } = await (await post('/api/household', admin, { name: 'Hall tablet' })).json();
    const device = ((await fetch(s.base + path, { redirect: 'manual', headers: { 'Sec-Fetch-Site': 'none' } })).headers.get('set-cookie') ?? '').split(';')[0];
    for (let i = 0; i < 100 && !(await (await fetch(`${s.base}/api/snapshot`, { headers: { Cookie: admin } })).text()).includes('"notes"'); i++) await new Promise((r) => setTimeout(r, 100));
    // The device is there as the lines come in, and again for the ones kept.
    const theirs = await line(s.base, device, '/api/monitor/feed');
    const full = await line(s.base, admin, '/api/monitor/feed');
    lines.push(theirs, full);
    for (let i = 0; i < 100 && !(full.text().includes('"dash"') && full.text().includes('"twin"') && theirs.text().includes('disk full')); i++) await new Promise((r) => setTimeout(r, 100));
    for (const n of ['"dash"', '"twin"', 'disk full']) assert.ok(full.text().includes(n), `the administrator's feed has ${n}`);
    const late = await line(s.base, device, '/api/monitor/feed');
    lines.push(late);
    for (let i = 0; i < 50 && !late.text().includes('disk full'); i++) await new Promise((r) => setTimeout(r, 100));
    for (const l of [theirs, late]) {
      assert.match(l.text(), /disk full/);
      assert.deepEqual(told(l.text()), []);
      assert.doesNotMatch(l.text(), /"(?:dash|twin)"/);
    }
  } finally {
    for (const l of lines) l.close();
    await s.stop();
    d.close();
    rmSync(own, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test("a panel's picture and its numbers are drawn as if no administrator's warning were there", async () => {
  const a = (id: string, admin?: true): Alert => ({ id, level: 'critical', title: id, source: 'patchboard', since: 1, ...(admin ? { admin } : {}) });
  const snap = (alerts: Alert[]) => ({ sources: {}, catalog: { groups: [] }, changes: [], updates: {}, alerts }) as unknown as Snapshot;
  const o = { w: 800, h: 480, f: false, clock24: true, invert: false, now: 1_760_000_000_000 };
  const draw = (alerts: Alert[]) => png(drawPanel(householdSnapshot(snap(alerts)), o));
  assert.deepEqual(draw([a('app-down'), a('open-to-internet', true), a('oidc-open', true)]), draw([a('app-down')]));
  assert.notDeepEqual(draw([a('app-down')]), draw([]), 'an open one is drawn');
  const count = async (alerts: Alert[]) => panelReading({ snapshot: () => snap(alerts) } as never, { id: 'x', type: 'attention' } as never, 'c');
  assert.deepEqual(await count([a('app-down'), a('open-to-internet', true)]), await count([a('app-down')]));
});

test("the owner's API still reads the numbers a household device never gets", { timeout: 60_000 }, async () => {
  const own = mkdtempSync(join(tmpdir(), 'pb-owner-api-'));
  const s = await startServer({ dir: own, only: cleanVars(), vars: { DEMO: '1' } });
  try {
    const board = { version: 1, name: 'Mine', columns: 3, widgets: [{ id: 'mail', type: 'inbox', size: 'm' }] };
    const put = await fetch(`${s.base}/api/boards/home`, { method: 'PUT', headers: { 'X-Patchboard': 'action', 'Content-Type': 'application/json' }, body: JSON.stringify(board) });
    assert.equal(put.status, 200);
    const read = (await (await fetch(`${s.base}/api/v1/boards/home/widgets/mail`)).json()) as { value?: string };
    assert.match(String(read.value), /\d/, JSON.stringify(read));
  } finally {
    await s.stop();
    rmSync(own, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test('each kind of live update passes through the same filter as the snapshot', () => {
  const alert = (id: string, admin?: true): Alert => ({ id, level: 'warn', title: id, source: 'patchboard', ...(admin ? { admin } : {}) });
  const alerts = [alert('ctr-down-app'), alert('oidc-open', true)];
  const mail = { id: 'fastmail', label: 'Fastmail', ok: true, updatedAt: 1, data: {} };
  const docker = { id: 'docker', label: 'Docker', ok: true, updatedAt: 1, data: {} };
  const e = (x: unknown) => householdEvent(x as ServerEvent, 'me');
  assert.deepEqual((e({ type: 'alerts', alerts }) as { alerts: Alert[] }).alerts.map((a) => a.id), ['ctr-down-app']);
  assert.equal(e({ type: 'source', state: mail }), null);
  assert.ok(e({ type: 'source', state: docker }));
  const tracearr = { id: 'tracearr', label: 'Tracearr', ok: true, updatedAt: 1, data: { webUrl: 'http://tracearr.example', servers: [], violations: [{ id: 'v1', rule: 'Shared account', user: 'someone', severity: 'high', server: 'Jellyfin', at: 1 }] } };
  for (const sent of [e({ type: 'source', state: tracearr }), e({ type: 'sources', sources: { tracearr } }), householdSnapshot({ sources: { tracearr }, alerts: [] } as unknown as Snapshot)]) {
    assert.match(JSON.stringify(sent), /"violations":\[\]/);
    assert.doesNotMatch(JSON.stringify(sent), /someone/);
  }
  const demo = judge({ tracearr } as never, { groups: [] } as never).alerts;
  assert.ok(demo.some((a) => a.subject === 'someone'), 'whoever runs the server is told');
  assert.doesNotMatch(JSON.stringify(householdSnapshot({ sources: {}, alerts: demo } as unknown as Snapshot)), /someone/);
  assert.deepEqual(Object.keys((e({ type: 'sources', sources: { docker, fastmail: mail } }) as { sources: object }).sources), ['docker']);
  assert.equal(e({ type: 'household', id: 'other' }), null);
  assert.ok(e({ type: 'household', id: 'me' }));
  const snap = householdSnapshot({ sources: { docker, fastmail: mail }, alerts } as unknown as Snapshot);
  assert.deepEqual([Object.keys(snap.sources), snap.alerts.map((a) => a.id)], [['docker'], ['ctr-down-app']]);
});

// Nobody's name goes to a household device until Settings says it may. These
// names are in nothing but the made-up people below, so one anywhere in an
// answer got there from them.

const PERSON = 'Zebulon Quist';
const LOGIN = 'zebquist';
const PHONE = 'Zebulon iPhone 88';
const NAMED = /zebulon|zebquist/i;
const named = (text: string) => text.match(/.{0,80}(?:zebulon|zebquist).{0,20}/gi) ?? [];

/** Jellyfin and Emby with someone watching, a last play, and nobody called what the settings say. */
function mediaServer(): Promise<{ url: string; close: () => void }> {
  const film = { Id: 'f1', Name: 'A Quiet Harbor', Type: 'Movie', RunTimeTicks: 6e10, UserData: { LastPlayedDate: new Date().toISOString() }, DateCreated: new Date().toISOString() };
  const s = http.createServer((req, res) => {
    const path = new URL(req.url!, 'http://x').pathname;
    const body = path === '/Sessions' ? [{ Id: 's-1', DeviceName: PHONE, UserName: PERSON, NowPlayingItem: film, PlayState: { PositionTicks: 1e10 } }]
      : path === '/Users' ? [{ Id: 'u1', Name: PERSON, Policy: { IsAdministrator: true } }]
      : path.endsWith('/Counts') ? { MovieCount: 1 }
      : path.includes('Items') || path.includes('NextUp') ? { Items: [film] } : null;
    res.writeHead(body ? 200 : 404, { 'Content-Type': 'application/json' }).end(JSON.stringify(body ?? {}));
  });
  return new Promise((ready) => s.listen(0, '127.0.0.1', () => ready({ url: `http://127.0.0.1:${(s.address() as { port: number }).port}`, close: () => (s.closeAllConnections(), s.close()) })));
}

test('who is watching is in no answer, live update or picture a household device gets, until the setting shows it', { timeout: 120_000 }, async () => {
  const media = await mediaServer();
  const own = mkdtempSync(join(tmpdir(), 'pb-names-'));
  const web = join(own, 'web');
  mkdirSync(web);
  writeFileSync(join(web, 'index.html'), '<!doctype html><title>Patchboard</title>');
  // Emby is set up for a person who isn't there, so its error names them.
  const s = await startServer({ dir: own, only: cleanVars(), vars: { PATCHBOARD_PASSWORD: PASSWORD, STATIC_DIR: web, JELLYFIN_URL: media.url, JELLYFIN_KEY: 'made-up', EMBY_URL: media.url, EMBY_KEY: 'made-up', EMBY_USER: LOGIN } });
  const lines: { close: () => void }[] = [];
  try {
    const call = (method: string, path: string, cookie = '', body?: unknown) =>
      fetch(s.base + path, { method, redirect: 'manual', headers: { 'X-Patchboard': 'action', 'Content-Type': 'application/json', Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const admin = ((await call('POST', '/api/login', '', { password: PASSWORD })).headers.get('set-cookie') ?? '').split(';')[0];
    const made = await (await call('POST', '/api/household', admin, { name: 'Kitchen tablet' })).json();
    const device = ((await fetch(s.base + made.path, { redirect: 'manual', headers: { 'Sec-Fetch-Site': 'none' } })).headers.get('set-cookie') ?? '').split(';')[0];
    const theirs = await line(s.base, device);
    lines.push(theirs);

    // Whoever runs the server sees both people, once the first answers are in.
    let mine = '';
    for (let i = 0; i < 200 && !(mine.includes(PERSON) && mine.includes(LOGIN) && mine.includes(PHONE)); i++) {
      if (i) await new Promise((r) => setTimeout(r, 100));
      mine = await (await call('GET', '/api/snapshot', admin)).text();
    }
    for (const n of [PERSON, LOGIN, PHONE]) assert.ok(mine.includes(n), `the administrator's snapshot has ${n}`);

    const everyRead = async () => {
      const boards: { id: string }[] = JSON.parse(await (await call('GET', '/api/snapshot', admin)).text()).boards;
      const out: [string, string][] = [];
      const reads = [...READS].filter((p) => p !== '/api/events' && p !== '/api/monitor/feed' && p !== '/api/self/releases');
      for (const b of boards) {
        reads.push(`/api/boards/${b.id}`);
        const { board } = await (await call('GET', `/api/boards/${b.id}`, admin)).json();
        for (const w of board.widgets as { id: string }[]) for (const kind of ['widgets', 'rss', 'releases', 'bookmarks', 'markets', 'chores']) reads.push(`/api/${kind}/${b.id}/${w.id}`);
      }
      for (const p of reads) out.push([p, await (await call('GET', p, device)).text()]);
      return out;
    };
    for (const [path, body] of await everyRead()) assert.deepEqual(named(body), [], path);
    const snap = JSON.parse(await (await call('GET', '/api/snapshot', device)).text()) as Snapshot;
    const jellyfin = snap.sources.jellyfin!.data as { streams: { title: string; user: string }[] };
    assert.deepEqual(jellyfin.streams.map((x) => [x.title, x.user]), [['A Quiet Harbor', '']], 'what is playing stays');
    assert.ok(snap.sources.emby!.error, 'that Emby has a problem stays');
    assert.equal((await call('GET', made.panel)).status, 200);

    // The device's own setting: a new one gets the house's words, and none means none.
    assert.equal(snap.household!.trouble, 'here');
    assert.equal((await (await call('PUT', `/api/household/${made.id}`, admin, { trouble: 'none' })).json()).trouble, 'none');
    assert.deepEqual((JSON.parse(await (await call('GET', '/api/snapshot', device)).text()) as Snapshot).alerts, []);
    assert.equal((await (await call('PUT', `/api/household/${made.id}`, admin, { trouble: '' })).json()).trouble, undefined, 'back to all of them');

    // Only someone who runs the server changes it, and an open device follows both ways.
    assert.equal((await call('GET', '/api/household-settings', device)).status, 403);
    assert.equal((await call('PUT', '/api/household-settings', device, { names: true })).status, 403);
    assert.equal((await call('PUT', '/api/household-settings', admin, { names: 'yes' })).status, 400);
    await call('PUT', '/api/household-settings', admin, { names: false });
    for (let i = 0; i < 50 && !theirs.text().includes('A Quiet Harbor'); i++) await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(named(theirs.text()), [], 'the live line, all along');
    assert.match(theirs.text(), /A Quiet Harbor/, 'the live line did send something');
    assert.deepEqual(await (await call('PUT', '/api/household-settings', admin, { names: true })).json(), { names: true });
    assert.match(await (await call('GET', '/api/snapshot', device)).text(), NAMED);
    for (let i = 0; i < 50 && !NAMED.test(theirs.text()); i++) await new Promise((r) => setTimeout(r, 100));
    assert.match(theirs.text(), NAMED, 'an open device is told at once');
    await call('PUT', '/api/household-settings', admin, { names: false });
    const later = await line(s.base, device);
    lines.push(later);
    await call('PUT', '/api/household-settings', admin, { names: false });
    for (let i = 0; i < 50 && !later.text().includes('A Quiet Harbor'); i++) await new Promise((r) => setTimeout(r, 100));
    assert.match(later.text(), /A Quiet Harbor/);
    assert.deepEqual(named(later.text()), []);
    const audit = await (await call('GET', '/api/audit', admin)).text();
    assert.match(audit, /household\.names/);
  } finally {
    for (const l of lines) l.close();
    await s.stop();
    media.close();
    rmSync(own, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

/** Fields that say who, wherever an adapter puts one. A new adapter with one of these fails here until server/viewers.ts knows it. */
const WHO = new Set(['user', 'by', 'device', 'username', 'displayName', 'email']);
function plant(value: unknown, source: string, key = '', parent = ''): unknown {
  if (Array.isArray(value)) return value.map((v) => plant(v, source, '', key));
  if (value && typeof value === 'object') {
    const out = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plant(v, source, k, parent || key)]));
    if (source === 'frigate' && parent === 'events') out.name = PERSON;
    if ((source === 'tailscale' || source === 'syncthing') && parent === 'devices') out.name = PHONE;
    return out;
  }
  return typeof value === 'string' && WHO.has(key) ? (key === 'device' ? PHONE : PERSON) : value;
}

test('every integration loses its names on the way to a household device, and its panel numbers with them', async () => {
  forgetNames();
  const sources: Record<string, SourceState> = {};
  const planted: string[] = [];
  for (const a of demoAdapters()) {
    const data = plant(await a.fetch(), a.id);
    if (NAMED.test(JSON.stringify(data))) planted.push(a.id);
    sources[a.id] = { id: a.id, label: a.label, ok: true, updatedAt: Date.now(), data } as SourceState;
  }
  for (const id of ['tautulli', 'jellyfin', 'audiobookshelf', 'navidrome', 'overseerr', 'readmeabook', 'frigate', 'tailscale', 'syncthing']) assert.ok(planted.includes(id), `${id} had somebody in it`);
  // An error can name them too, and so can an alert made from it.
  sources.emby = { id: 'emby', label: 'Emby', ok: false, failures: 9, failingSince: 1, updatedAt: null, error: `No user named ${PERSON}` } as unknown as SourceState;
  const alerts = [...judge(sources as never, demoCatalog).alerts, { id: 'src-emby', level: 'info', title: "Can't reach Emby", detail: `No user named ${PERSON}`, source: 'emby' } as Alert];
  assert.match(JSON.stringify(alerts), NAMED);
  const snap = { sources, alerts, catalog: demoCatalog, feedMutes: [{ who: 'jellyfin', shape: `login failed for ${PERSON.toLowerCase()}`, sample: `Login failed for ${PERSON}`, at: 1 }] } as unknown as Snapshot;

  const sent = householdSnapshot(snap);
  assert.deepEqual(named(JSON.stringify(sent)), [], 'the snapshot');
  assert.match(JSON.stringify(householdSnapshot(snap, { names: true })), NAMED, 'with the setting on');
  const events: ServerEvent[] = [
    { type: 'sources', sources: snap.sources },
    ...Object.values(sources).map((state) => ({ type: 'source', state }) as ServerEvent),
    { type: 'alerts', alerts },
    { type: 'feedMutes', mutes: snap.feedMutes! },
  ];
  for (const e of events) assert.deepEqual(named(JSON.stringify(householdEvent(e, 'me'))), [], `${e.type} ${e.type === 'source' ? e.state.id : ''}`);
  for (const type of Object.keys(WIDGET_INFO).filter((t) => NUMBERS[t as WidgetType]) as WidgetType[]) {
    const r = readingOf({ id: 'one', type, size: 's' } as never, { sources: sent.sources, alerts: sent.alerts, unit: 'f', now: Date.now(), history: {}, f: PANEL_FORMAT } as never);
    assert.deepEqual(named(JSON.stringify(r ?? null)), [], `${type} as one number`);
  }
  forgetNames();
});

test('a log line loses the person it is about and keeps the rest', () => {
  forgetNames();
  meetNames({ id: 'docker', label: 'Docker', ok: true, updatedAt: 1, data: { containers: [{ name: 'jellyfin' }] } } as never);
  // Somebody whose account is called what the app is called is not told apart from the app.
  meetNames({ id: 'jellyfin', label: 'Jellyfin', ok: true, updatedAt: 1, data: { streams: [{ user: 'jellyfin' }, { user: PERSON }] } } as never);
  assert.equal(nameless(`jellyfin: playback error for ${PERSON}, retrying`, true), 'jellyfin: playback error for ••••, retrying');
  assert.equal(nameless('Login failed for user marlow: bad password', true), 'Login failed for user ••••: bad password');
  assert.equal(nameless("Error: user 'marlow' is locked", true), "Error: user '••••' is locked");
  assert.equal(nameless('level=error user=marlow msg="denied"', true), 'level=error user=•••• msg="denied"');
  assert.equal(nameless('{"username":"marlow","error":"denied"}', true), '{"username":"••••","error":"denied"}');
  assert.equal(nameless('error sending to marlow@example.com', true), 'error sending to ••••');
  assert.equal(nameless('user authentication failed after 3 tries', true), 'user authentication failed after 3 tries', 'words about users stay');
  forgetNames();
});
