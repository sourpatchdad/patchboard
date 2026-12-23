// Glances for scripts/check-live.mjs: versions 3, 4 and 5, each with its own
// API path and fields, and the latest release. A
// container has no data to seed, so the check compares the adapter with what
// the same Glances says when asked directly.
import assert from 'node:assert/strict';

export const targets = [
  { name: 'Glances 3.4.0.5', url: 'http://127.0.0.1:38263', api: 3, hostname: 'live-check-three' },
  { name: 'Glances 4.5.10', url: 'http://127.0.0.1:38295', api: 4, hostname: 'live-check-four' },
  { name: 'Glances 5.0.0.1', url: 'http://127.0.0.1:38296', api: 5, hostname: 'live-check-five' },
  { name: 'Glances latest', url: 'http://127.0.0.1:38262', api: 5, hostname: 'live-check-latest' },
];

// Nothing listens here: the host that is switched off.
const DEAD = 'http://127.0.0.1:38289';

const raw = async (target, plugin) => {
  const res = await fetch(`${target.url}/api/${target.api}/${plugin}`, { signal: AbortSignal.timeout(8000) });
  assert(res.ok, `GET /api/${target.api}/${plugin} answered ${res.status}`);
  const body = await res.json();
  // Glances 5 wraps a list as {data: [...]}.
  return Array.isArray(body.data) ? body.data : body;
};

/** Up once the memory plugin has a reading; the web server answers before the first refresh. */
export async function ready(target) {
  return (await raw(target, 'mem')).total > 0;
}

export async function check(target, { withSettings }) {
  const { glancesAdapter } = await import('../../server/adapters/glances.ts');
  const read = (urls) => withSettings({ GLANCES_URL: urls }, () => glancesAdapter().fetch());

  const [system, mem, load, fs] = await Promise.all(['system', 'mem', 'load', 'fs'].map((p) => raw(target, p)));
  const { hosts } = await read(target.url);
  assert.equal(hosts.length, 1);
  const host = hosts[0];
  assert.equal(host.ok, true);
  assert.equal(host.url, target.url);
  assert.equal(host.name, target.hostname);
  assert.equal(host.os, system.hr_name);
  assert.match(host.os, /^Alpine Linux \d/);
  assert.equal(host.memTotal, mem.total);
  assert(host.memTotal > 256 * 2 ** 20, `memory total ${host.memTotal} is under 256 MB`);
  assert(host.memUsed > 0 && host.memUsed < host.memTotal, `memory used ${host.memUsed} is not between 0 and the total`);
  assert(host.memPct > 0 && host.memPct < 100, `memory percent ${host.memPct}`);
  assert(Math.abs(host.memPct - (host.memUsed / host.memTotal) * 100) < 2, `memory percent ${host.memPct} does not match used over total`);
  assert(host.cpuPct >= 0 && host.cpuPct <= 100, `CPU percent ${host.cpuPct}`);
  assert.equal(host.cores, load.cpucore);
  assert(host.cores >= 1);
  assert(host.load === undefined || (host.load > 0 && host.load < 1000), `load ${host.load}`);
  // Docker binds three files from one device into the container; the adapter shows the device once.
  assert(fs.length > 1 && new Set(fs.map((f) => f.device_name)).size === 1, 'expected several mounts of one device');
  assert.equal(host.disks.length, 1);
  assert.equal(host.disks[0].size, fs[0].size);
  assert(host.disks[0].used > 0 && host.disks[0].used < host.disks[0].size);
  assert(Math.abs(host.disks[0].pct - (host.disks[0].used / host.disks[0].size) * 100) < 6, `disk percent ${host.disks[0].pct} does not match used over size`);
  // An idle container on a private network: bytes a second, not megabytes.
  for (const k of ['rx', 'tx']) assert(Number.isFinite(host[k]) && host[k] >= 0 && host[k] < 1e6, `${k} is ${host[k]}`);
  assert.equal(host.tempC, undefined);
  assert.match(host.uptime, /^(\d+ days?, )?\d+:\d\d:\d\d$/);

  // One of two hosts down: the other still shows, and the error names no address.
  const mixed = (await read(`${target.url}, ${DEAD}/`)).hosts;
  assert.deepEqual(mixed.map((h) => [h.url, h.ok]), [[target.url, true], [DEAD, false]]);
  assert.equal(mixed[1].error, 'Unreachable (ECONNREFUSED)');
  // The only host down: the integration is down.
  const alone = await read(DEAD).then(() => null, (err) => err);
  assert.equal(alone?.message, 'Unreachable (ECONNREFUSED)');

  return `${host.name}, ${host.os}, ${host.cores} cores, ${Math.round(host.memTotal / 2 ** 30)} GB memory, 1 disk, read from /api/${target.api}`;
}
