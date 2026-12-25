import './isolate.ts';
import { strict as assert } from 'node:assert';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { toTailnet, toUnifiDevices, toUnifiHealth, unifiAdapter, type UnifiHealthRow } from '../adapters/network.ts';
import { withConfig } from '../config.ts';

// One row per part of the network, as the Network app's stat/health sends them.
const HEALTH: UnifiHealthRow[] = [
  { subsystem: 'wlan', status: 'warning', num_user: 21 },
  { subsystem: 'wan', status: 'ok', wan_ip: '203.0.113.24', isp_name: 'Fiberline', 'rx_bytes-r': 525_000, 'tx_bytes-r': 75_000 },
  { subsystem: 'www', status: 'ok', latency: 6, uptime: 90_000, xput_down: 912.4, xput_up: 884.1, speedtest_lastrun: 1_796_000_000 },
  { subsystem: 'lan', status: 'ok', num_user: 9 },
  { subsystem: 'vpn', status: 'unknown' },
];

test('UniFi health: the internet, the WAN and the last speed test in one summary', () => {
  const h = toUnifiHealth(HEALTH)!;
  assert.deepEqual([h.isp, h.wanIp, h.latencyMs, h.uptimeSec, h.downBps, h.upBps], ['Fiberline', '203.0.113.24', 6, 90_000, 525_000, 75_000]);
  assert.deepEqual(h.speedtest, { down: 912.4, up: 884.1, at: 1_796_000_000_000 });
  assert.deepEqual([h.wlanClients, h.lanClients], [21, 9]);
  // A part the gateway doesn't have (no VPN set up) says "unknown" and is left out.
  assert.deepEqual(h.status, [{ part: 'wlan', status: 'warning' }, { part: 'wan', status: 'ok' }, { part: 'www', status: 'ok' }, { part: 'lan', status: 'ok' }]);
});

test('UniFi health: no gateway, no summary; a gateway that never ran a speed test, no speed test', () => {
  assert.equal(toUnifiHealth([{ subsystem: 'wlan', status: 'ok', num_user: 3 }]), undefined);
  assert.equal(toUnifiHealth([]), undefined);
  const h = toUnifiHealth([{ subsystem: 'www', status: 'ok', xput_down: 0, xput_up: 0, latency: 'n/a' as unknown as number }])!;
  assert.equal(h.speedtest, undefined);
  assert.equal(h.latencyMs, undefined);
});

test('UniFi: health comes from the first site by its own name, and a console without it still lists its devices', async () => {
  let health: 'ok' | 'missing' | 'garbage' = 'ok';
  const asked: string[] = [];
  const server = createServer((req, res) => {
    const json = (v: unknown, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(v));
    if (req.headers['x-api-key'] !== 'k') return json({}, 401);
    const path = req.url!.replace('/proxy/network', '');
    asked.push(path);
    if (path === '/integration/v1/sites') return json({ data: [{ id: 's1', name: 'Home', internalReference: 'abc123' }] });
    if (path.startsWith('/integration/v1/sites/s1/devices')) return json({ data: [{ id: 'd1', name: 'AP', state: 'ONLINE' }] });
    if (path.startsWith('/integration/v1/sites/s1/clients')) return json({ data: [], totalCount: 30 });
    if (path === '/api/s/abc123/stat/health') return health === 'ok' ? json({ meta: { rc: 'ok' }, data: HEALTH }) : health === 'missing' ? json({ error: 'not found' }, 404) : res.end('<html>');
    return json({}, 404);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    const run = () => withConfig({ UNIFI_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, UNIFI_KEY: 'k' }, () => unifiAdapter().fetch());
    const full = await run();
    assert.equal(full.health?.isp, 'Fiberline');
    assert.ok(asked.includes('/api/s/abc123/stat/health'));
    for (const state of ['missing', 'garbage'] as const) {
      health = state;
      const bare = await run();
      assert.equal(bare.health, undefined, state);
      assert.deepEqual([bare.clients, bare.devices.length], [30, 1], state);
    }
  } finally {
    server.close();
  }
});

test('UniFi: devices online unless their state says otherwise', () => {
  const d = toUnifiDevices([{ id: '1', name: 'AP', model: 'U6-Lite', state: 'ONLINE' }, { id: '2', model: 'USW-8', state: 'OFFLINE' }], 'Default');
  assert.deepEqual(d.map((x) => [x.name, x.online]), [['AP', true], ['USW-8', false]]);
});

test('Tailscale: short names, online first, no expiry when it is off or unset', () => {
  const now = Date.parse('2026-11-06T00:00:00Z');
  const d = toTailnet(
    [
      { id: 'a', name: 'pi.tail1234.ts.net', connectedToControl: false, expires: '2026-11-08T00:00:00Z' },
      { id: 'b', name: 'nas.tail1234.ts.net', connectedToControl: true, keyExpiryDisabled: true, expires: '2027-01-01T00:00:00Z' },
      { id: 'c', name: 'old.tail1234.ts.net', lastSeen: '2026-11-05T23:58:00Z', expires: '0001-01-01T00:00:00Z' },
    ],
    now,
  );
  assert.deepEqual(d.map((x) => [x.name, x.online, x.keyExpires]), [['nas', true, undefined], ['old', true, undefined], ['pi', false, Date.parse('2026-11-08T00:00:00Z')]]);
});
