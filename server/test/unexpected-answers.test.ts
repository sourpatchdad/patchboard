import { strict as assert } from 'node:assert';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { WebSocketServer } from 'ws';
import type { Catalog, SourceId, SourceState } from '../../shared/types.ts';
import type { Adapter } from '../adapters/adapter.ts';
import { computeAlerts } from '../alerts.ts';
import { plan } from '../notify.ts';
import { adguardClient } from '../adapters/dns.ts';
import { grafanaAdapter, netdataAdapter, prometheusAdapter } from '../adapters/monitoring.ts';
import { mailcowAdapter, pbsAdapter } from '../adapters/monitors.ts';
import { scrutinyAdapter } from '../adapters/scrutiny.ts';
import { truenasAdapter } from '../adapters/truenas.ts';
import { config, withConfig } from '../config.ts';

// An app that changes its answer must not read as a healthy app with nothing
// to report: no failing drive, no firing alert, every backup fine. The
// adapter fails instead, and the hub keeps the last good reading.

let answer: (path: string) => unknown = () => ({});
const posted: string[] = [];
const server = http.createServer((req, res) => {
  if (req.method === 'POST') {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      posted.push(body);
      res.end('{}');
    });
    return;
  }
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(answer(req.url ?? '')));
});
let url = '';
before(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const APPS: { name: string; make: () => Adapter; vars: () => Record<string, string>; empty: (path: string) => unknown; reads: unknown }[] = [
  { name: 'Scrutiny', make: scrutinyAdapter, vars: () => ({ SCRUTINY_URL: url }), empty: () => ({ success: true, data: { summary: {} } }), reads: { drives: [] } },
  { name: 'Netdata', make: netdataAdapter, vars: () => ({ NETDATA_URL: url }), empty: () => ({ hostname: 'nas', alarms: {} }), reads: { alerts: [] } },
  { name: 'Prometheus', make: prometheusAdapter, vars: () => ({ PROMETHEUS_URL: url }), empty: () => ({ status: 'success', data: { alerts: [] } }), reads: { alerts: [] } },
  { name: 'Grafana', make: grafanaAdapter, vars: () => ({ GRAFANA_URL: url, GRAFANA_TOKEN: 'synthetic' }), empty: () => [], reads: { alerts: [] } },
  { name: 'Proxmox Backup Server', make: pbsAdapter, vars: () => ({ PBS_URL: url, PBS_TOKEN_ID: 'a@pbs!t', PBS_SECRET: 'synthetic' }), empty: () => ({ data: [] }), reads: { monitors: 1 } },
  { name: 'Mailcow', make: mailcowAdapter, vars: () => ({ MAILCOW_URL: url, MAILCOW_KEY: 'synthetic' }), empty: (p) => (p.includes('mailq') ? {} : { 'postfix-mailcow': { container: 'postfix-mailcow', state: 'running' } }), reads: { monitors: 2 } },
];

for (const app of APPS) {
  test(`${app.name}: an answer without its list is an error, and an empty list is not`, async () => {
    await withConfig(app.vars(), async () => {
      for (const strange of [{}, { type: 'error', msg: 'moved' }, []]) {
        // Grafana's own answer is a list, so an empty one is an answer.
        if (app.name === 'Grafana' && Array.isArray(strange)) continue;
        answer = () => strange;
        if (app.name === 'Prometheus' && Array.isArray(strange)) continue; // Alertmanager's empty list.
        await assert.rejects(app.make().fetch(), (e: Error) => {
          assert.match(e.message, /didn't (list|say)/, JSON.stringify(strange));
          assert.ok(!e.message.includes('127.0.0.1'), 'no address in the error');
          return true;
        });
      }
      answer = app.empty;
      const got = (await app.make().fetch()) as Record<string, unknown[]>;
      for (const [k, v] of Object.entries(app.reads as Record<string, unknown>)) {
        if (typeof v === 'number') assert.equal(got[k].length, v, k);
        else assert.deepEqual(got[k], v, k);
      }
    });
  });
}

test('Scrutiny: a drive without a verdict is an error, never a healthy drive', async () => {
  await withConfig({ SCRUTINY_URL: url }, async () => {
    answer = () => ({ data: { summary: { w1: { device: { wwn: 'w1', device_name: 'sda', status: 1 } } } } });
    await assert.rejects(scrutinyAdapter().fetch(), /didn't say whether its drives are healthy/);
  });
});

test('AdGuard: blocking a domain changes nothing when the rules can not be read, and keeps them when they can', async () => {
  await withConfig({ ADGUARD_URL: url }, async () => {
    const { domains } = adguardClient();
    answer = () => ({ enabled: true, custom_rules: ['||kept.example^'] });
    await assert.rejects(domains!.put('ads.example', 'deny'), /can't be shown or changed/);
    assert.deepEqual(posted, [], 'no list was sent');
    answer = () => ({ user_rules: null });
    await domains!.put('ads.example', 'deny');
    assert.deepEqual(JSON.parse(posted.pop()!), { rules: ['||ads.example^'] }, "null is AdGuard's empty list");
    answer = () => ({ user_rules: ['! mine', '||kept.example^'] });
    await domains!.put('ads.example', 'deny');
    assert.deepEqual(JSON.parse(posted.pop()!).rules, ['! mine', '||kept.example^', '||ads.example^']);
  });
});

test('TrueNAS: pools, disks and alerts that stop answering keep their last reading; a narrow key still works', async () => {
  let refuse: (method: string) => boolean = () => false;
  let strange = '';
  const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise((r) => wss.once('listening', r));
  wss.on('connection', (ws) => ws.on('message', (raw) => {
    const { id, method } = JSON.parse(String(raw));
    const results: Record<string, unknown> = {
      'auth.login_with_api_key': true, 'core.subscribe': 'x', 'system.info': { hostname: 'nas', version: '25.10' },
      'pool.query': [{ name: 'tank', status: 'DEGRADED', healthy: false }], 'alert.list': [{ uuid: 'a', level: 'CRITICAL', formatted: 'Pool tank is DEGRADED' }],
    };
    ws.send(JSON.stringify({ jsonrpc: '2.0', id, ...(refuse(method) ? { error: { message: 'Method does not exist' } } : { result: method === strange ? { moved: true } : (results[method] ?? []) }) }));
  }));
  const optional = (m: string) => !/^(auth|core|system)\./.test(m);
  try {
    await withConfig({ TRUENAS_API_KEY: 'synthetic' }, async () => {
      // Settings turn ws:// into wss://, so a key never goes out in the clear; this stand-in has no certificate.
      config.truenas!.url = `ws://127.0.0.1:${(wss.address() as AddressInfo).port}/api/current`;
      const a = truenasAdapter();
      const first = await a.fetch();
      assert.equal(first.pools[0].name, 'tank');
      assert.equal(first.alerts.length, 1);
      refuse = (m) => m === 'cloudsync.query';
      assert.equal((await a.fetch()).alerts.length, 1, 'a panel of its own going quiet costs only itself');
      for (const gone of ['pool.query', 'disk.query', 'alert.list']) {
        refuse = (m) => m === gone;
        await assert.rejects(a.fetch(), /Method does not exist/, gone);
      }
      const narrow = truenasAdapter();
      refuse = (m) => m === 'pool.query' || m === 'alert.list';
      assert.deepEqual((await narrow.fetch()).pools, [], 'a key that never could read pools keeps the rest');
      strange = 'pool.query';
      refuse = () => false;
      await assert.rejects(truenasAdapter().fetch(), /pool\.query didn't answer with a list/, 'a changed answer is an error from the first poll');
      strange = '';
      refuse = optional;
      await assert.rejects(truenasAdapter().fetch(), /none of what Patchboard asks for/);
    });
  } finally {
    for (const c of wss.clients) c.terminate();
    wss.close();
  }
});

test('trouble already reported stays while its source cannot be read, and no "Fixed" goes out', () => {
  const source = (id: SourceId, data: unknown, ok: boolean): SourceState => ({ id, label: id, ok, updatedAt: Date.now(), data, ...(ok ? {} : { error: "didn't answer with a list", failingSince: Date.now() - 60 * 60_000 }) });
  const nas = { hostname: 'nas', version: '25.10', pools: [{ name: 'tank', status: 'DEGRADED', healthy: false, usedPct: 10, freeBytes: 1, disks: [], scan: null }], disks: [], datasets: [], snapshots: null, alerts: [], cloudSync: [], net: null };
  const drives = { drives: [{ id: 'w1', name: 'sda', model: 'Synthetic', capacity: 1, status: 'failed' }], webUrl: '' };
  const alerts = (ok: boolean) => computeAlerts({ truenas: source('truenas', nas, ok), scrutiny: source('scrutiny', drives, ok) }, { groups: [] } as unknown as Catalog);
  const trouble = alerts(true).filter((a) => a.level === 'critical');
  assert.equal(trouble.length, 2, 'the pool and the drive');
  const failing = alerts(false);
  for (const t of trouble) assert.ok(failing.some((a) => a.id === t.id), `${t.title} is still listed`);
  assert.equal(failing.filter((a) => a.id.startsWith('src-')).length, 2, "beside the line that says it can't be reached");
  const sent = Object.fromEntries(trouble.map((a) => [a.id, a.title]));
  assert.deepEqual(plan(failing, Date.now(), { seen: new Map(), sent }, 'critical'), [], 'nothing is called fixed');
});
