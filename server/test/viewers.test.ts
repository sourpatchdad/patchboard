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
function line(base: string, cookie: string): Promise<{ text: () => string; close: () => void }> {
  return new Promise((ready, fail) => {
    let text = '';
    const req = http.get(`${base}/api/events`, { agent: false, headers: { Cookie: cookie } }, (res) => {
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
    const reads = [...READS].filter((p) => p !== '/api/events' && p !== '/api/monitor/feed' && p !== '/api/self/releases');
    for (const p of [...reads, '/api/boards/home', ...home.board.widgets.map((w: { id: string }) => `/api/widgets/home/${w.id}`)]) {
      assert.deepEqual(told(await (await call('GET', p, device)).text()), [], p);
    }
    // The pages that do say it turn the device away.
    for (const p of ['/api/security', '/api/v1/alerts', '/api/v1/status', '/api/setup', '/api/auth/settings', '/api/audit']) {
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
