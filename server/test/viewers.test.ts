import './isolate.ts';
import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { cleanVars, startServer } from '../../scripts/start-server.ts';
import type { Alert, ServerEvent, Snapshot } from '../../shared/types.ts';
import { judge } from '../alerts.ts';
import { READS } from '../household.ts';
import { drawPanel, png } from '../panel.ts';
import { panelReading } from '../routes/public.ts';
import { householdEvent, householdSnapshot } from '../viewers.ts';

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
