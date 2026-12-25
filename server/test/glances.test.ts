import './isolate.ts';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type TestContext, test } from 'node:test';
import { fromV5, glancesAdapter, toDisks, toHost, uptimeText } from '../adapters/glances.ts';
import { withConfig } from '../config.ts';

const base = {
  system: { hostname: 'beelink', hr_name: 'Ubuntu 24.04 64bit' },
  quicklook: { cpu: 12.5 },
  mem: { percent: 58, used: 9e9, total: 16e9 },
  load: { min5: 1.2, cpucore: 8 },
  sensors: [
    { label: 'Package id 0', value: 54, unit: 'C', type: 'temperature_core' },
    { label: 'fan1', value: 1200, unit: 'R', type: 'fan_speed' },
  ],
  uptime: '18 days, 4:12:09',
};

test('Glances: real disks only, each device once, fullest first', () => {
  const disks = toDisks([
    { mnt_point: '/', device_name: '/dev/sda1', fs_type: 'ext4', size: 500, used: 300, percent: 60 },
    { mnt_point: '/etc/hosts', device_name: '/dev/sda1', fs_type: 'ext4', size: 500, used: 300, percent: 60 },
    { mnt_point: '/mnt/data', device_name: '/dev/sdb1', fs_type: 'xfs', size: 4000, used: 3600, percent: 90 },
    { mnt_point: '/boot/efi', device_name: '/dev/sda2', fs_type: 'vfat', size: 1, used: 0.1, percent: 10 },
    { mnt_point: '/snap/core', device_name: '/dev/loop0', fs_type: 'squashfs', size: 1, used: 1, percent: 100 },
  ]);
  assert.deepEqual(disks.map((d) => d.mount), ['/mnt/data', '/']);
});

test('Glances 4: network rates per second from physical interfaces; the hottest sensor wins', () => {
  const h = toHost('http://b:61208', 4, {
    ...base,
    fs: [],
    network: [
      { interface_name: 'eth0', bytes_recv_rate_per_sec: 2000, bytes_sent_rate_per_sec: 500 },
      { interface_name: 'docker0', bytes_recv_rate_per_sec: 99999, bytes_sent_rate_per_sec: 99999 },
    ],
  });
  assert.equal(h.name, 'beelink');
  assert.equal(h.cores, 8);
  assert.equal(h.rx, 2000);
  assert.equal(h.tx, 500);
  assert.equal(h.tempC, 54);
});

test('Glances 3: counters per refresh become rates', () => {
  const h = toHost('http://b:61208', 3, { ...base, fs: [], network: [{ interface_name: 'enp3s0', rx: 6000, tx: 3000, time_since_update: 3 }] });
  assert.equal(h.rx, 2000);
  assert.equal(h.tx, 1000);
});

/** Recorded from the real images (3.4.0.5, 4.5.10, 5.0.0.1), with host names and sizes made up. */
const recorded = JSON.parse(readFileSync(new URL('./fixtures/glances/versions.json', import.meta.url), 'utf8')) as Record<'3' | '4' | '5', Record<string, unknown>>;

/** A stand-in Glances that serves one version's API, as the real one does: any other path is a 404. */
async function glances(t: TestContext, version: '3' | '4' | '5') {
  const state = { version, asked: [] as string[], answer: undefined as number | undefined, without: '' };
  const server = createServer((req, res) => {
    state.asked.push(req.url!);
    const [, , v, plugin] = req.url!.split('/');
    const plugins = recorded[state.version];
    const status = state.answer ?? (v !== state.version || plugin === state.without || !(plugin === 'pluginslist' || plugin in plugins) ? 404 : 200);
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(status === 200 ? (plugin === 'pluginslist' ? Object.keys(plugins) : plugins[plugin]) : { detail: status === 401 ? 'Not authenticated' : 'Not Found' }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  return { state, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

const adapterFor = (urls: string) => withConfig({ GLANCES_URL: urls }, async () => glancesAdapter());

for (const version of ['3', '4', '5'] as const) {
  test(`Glances ${version}: the same machine reads the same, and later polls ask only for data`, async (t) => {
    const { state, url } = await glances(t, version);
    const adapter = await adapterFor(url);
    const { hosts } = await adapter.fetch();
    assert.deepEqual(hosts, [{
      url, ok: true, name: 'beelink', os: 'Ubuntu 24.04 64bit', cpuPct: 12.5, cores: 8, load: 1.2,
      memPct: 58, memUsed: 9_280_000_000, memTotal: 16_000_000_000,
      disks: [{ mount: '/mnt/data', used: 3600, size: 4000, pct: 90 }, { mount: '/', used: 300, size: 500, pct: 60 }],
      rx: 2000, tx: 500, tempC: 54, uptime: '18 days, 4:12:09',
    }]);
    state.asked.length = 0;
    await adapter.fetch();
    assert.equal(state.asked.length, 8, 'one request per plugin, none to find the version');
    assert(state.asked.every((p) => p.startsWith(`/api/${version}/`)));
  });
}

test('Glances: an upgrade is noticed on the next poll', async (t) => {
  const { state, url } = await glances(t, '4');
  const adapter = await adapterFor(url);
  await adapter.fetch();
  state.version = '5';
  const { hosts } = await adapter.fetch();
  assert.equal(hosts[0].ok, true);
  assert.equal(hosts[0].rx, 2000);
});

test('Glances: a password, an error or a missing plugin is reported as what it is', async (t) => {
  const { state, url } = await glances(t, '5');
  const adapter = await adapterFor(url);
  state.answer = 401;
  await assert.rejects(adapter.fetch(), /^Error: HTTP 401 Unauthorized: Not authenticated$/);
  assert.equal(state.asked.length, 1, 'a refusal is not taken for another version');
  state.answer = 500;
  await assert.rejects(adapter.fetch(), /HTTP 500/);
  state.answer = 404;
  await assert.rejects(adapter.fetch(), /^Error: No Glances API here\. Patchboard reads Glances 3, 4 and 5$/);
  state.answer = undefined;
  // Without sensors the rest still reads; without memory it can't.
  state.without = 'sensors';
  assert.equal((await adapter.fetch()).hosts[0].tempC, undefined);
  state.without = 'mem';
  await assert.rejects(adapter.fetch(), /HTTP 404/);
});

test('Glances 5: hidden entries stay out, and answers with nothing in them are no crash', () => {
  const empty = { system: {}, quicklook: {}, mem: {}, load: {}, fs: null, network: { data: null }, sensors: {}, uptime: {} };
  const h = toHost('http://b:61208', 4, fromV5({ ...empty, network: { data: [{ interface_name: 'eth0', bytes_recv: 5, bytes_sent: 6, hidden: false }, { interface_name: 'eth1', bytes_recv: 50, bytes_sent: 60, hidden: true }] } }));
  assert.deepEqual([h.rx, h.tx, h.disks, h.uptime], [5, 6, [], undefined]);
  assert.equal(toHost('http://b:61208', 4, fromV5(empty)).name, 'b');
});

test('Glances 5: uptime in seconds reads as it does in 3 and 4', () => {
  assert.deepEqual([59, 86_400 + 61, 18 * 86_400 + 15_129].map(uptimeText), ['0:00:59', '1 day, 0:01:01', '18 days, 4:12:09']);
});
