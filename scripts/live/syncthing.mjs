// Syncthing for scripts/check-live.mjs: version 1 and the latest release,
// paired with each other, each with three folders in known states and three
// devices: connected, never met and paused.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

export const targets = [
  { name: 'Syncthing 1.30.0', url: 'http://127.0.0.1:38270', service: 'old', peer: { url: 'http://127.0.0.1:38269', service: 'latest' } },
  { name: 'Syncthing latest', url: 'http://127.0.0.1:38269', service: 'latest', peer: { url: 'http://127.0.0.1:38270', service: 'old' } },
];

// A throwaway, set in syncthing.yml.
const KEY = 'patchboard-live-check';
// Syncthing only takes a device ID whose four check letters add up, so the
// check builds two that belong to no machine from fixed text.
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function deviceId(seed) {
  let bits = '';
  for (const byte of createHash('sha256').update(seed).digest()) bits += byte.toString(2).padStart(8, '0');
  const letters = bits.padEnd(260, '0').match(/.{5}/g).map((b) => ALPHABET[parseInt(b, 2)]).join('');
  // Luhn mod 32 over each 13 letters, as in Syncthing's lib/protocol/luhn.go.
  const checked = letters.match(/.{13}/g).map((group) => {
    let sum = 0;
    [...group].forEach((ch, i) => {
      const addend = (i % 2 ? 2 : 1) * ALPHABET.indexOf(ch);
      sum += Math.floor(addend / 32) + (addend % 32);
    });
    return group + ALPHABET[(32 - (sum % 32)) % 32];
  });
  return checked.join('').match(/.{7}/g).join('-');
}
const NEVER_MET = deviceId('patchboard-live-check never met');
const PAUSED = deviceId('patchboard-live-check paused');

const api = async (url, path, init = {}) => {
  const res = await fetch(`${url}${path}`, { ...init, headers: { 'X-API-Key': KEY, ...(init.body ? { 'Content-Type': 'application/json' } : {}) }, signal: AbortSignal.timeout(15_000) });
  const text = await res.text();
  assert(res.ok, `${init.method ?? 'GET'} ${path} answered ${res.status}: ${text.slice(0, 200)}`);
  return /^\s*[[{]/.test(text) ? JSON.parse(text) : text;
};
const send = (method, body) => ({ method, body: JSON.stringify(body) });

/** Up once the REST API answers with the key, on this node and the one it pairs with. */
export async function ready(target) {
  for (const url of [target.url, target.peer.url]) await api(url, '/rest/system/status');
  return true;
}

export async function check(target, { until, withSettings, exec }) {
  const { syncthingAdapter } = await import('../../server/adapters/syncthing.ts');
  const read = (key = KEY) => withSettings({ SYNCTHING_URL: `${target.url}/`, SYNCTHING_KEY: key }, () => syncthingAdapter().fetch());

  // Keep both nodes to themselves, and introduce each to the other.
  const ids = {};
  for (const node of [target, target.peer]) {
    await api(node.url, '/rest/config/options', send('PATCH', { globalAnnounceEnabled: false, relaysEnabled: false, natEnabled: false, urAccepted: -1, crashReportingEnabled: false }));
    ids[node.service] = (await api(node.url, '/rest/system/status')).myID;
  }
  const peerId = ids[target.peer.service];
  await api(target.url, '/rest/config/devices', send('POST', { deviceID: peerId, name: 'Peer', addresses: [`tcp://${target.peer.service}:22000`] }));
  await api(target.peer.url, '/rest/config/devices', send('POST', { deviceID: ids[target.service], name: 'Peer', addresses: [`tcp://${target.service}:22000`] }));
  // No name: the adapter falls back to the first seven characters of the ID.
  await api(target.url, '/rest/config/devices', send('POST', { deviceID: NEVER_MET, addresses: ['tcp://gone.invalid:22000'] }));
  await api(target.url, '/rest/config/devices', send('POST', { deviceID: PAUSED, name: 'Paused laptop', paused: true, addresses: ['tcp://gone.invalid:22000'] }));

  // Start from no folders (some releases make a default one), then three in known states.
  for (const f of await api(target.url, '/rest/config/folders')) await api(target.url, `/rest/config/folders/${encodeURIComponent(f.id)}`, { method: 'DELETE' });
  exec(target.service, 'sh', '-c', 'mkdir -p /var/syncthing/live-check /var/syncthing/live-paused && head -c 4096 /dev/zero > /var/syncthing/live-check/four-kilobytes.bin && chown -R 1000:1000 /var/syncthing/live-check /var/syncthing/live-paused');
  await api(target.url, '/rest/config/folders', send('POST', { id: 'live-check', label: 'Live check', path: '/var/syncthing/live-check', type: 'sendreceive', fsWatcherEnabled: false }));
  await api(target.url, '/rest/config/folders', send('POST', { id: 'live-paused', path: '/var/syncthing/live-paused', type: 'sendreceive', paused: true }));
  // A regular file is in the way, so Syncthing can neither find nor create this folder.
  await api(target.url, '/rest/config/folders', send('POST', { id: 'live-broken', label: 'Broken', path: '/etc/hostname/live-broken', type: 'sendreceive' }));

  await until(
    async () => {
      await api(target.url, '/rest/db/scan?folder=live-check', { method: 'POST' }).catch(() => {});
      const d = await read();
      const scanned = d.folders.find((f) => f.id === 'live-check');
      return scanned?.bytes === 4096 && scanned.state === 'idle' && d.devices.find((x) => x.id === peerId)?.connected;
    },
    'the scanned folder and the connected peer',
    120,
  );
  const before = Date.now();
  const data = await read();
  assert.equal(data.webUrl, target.url);
  const folders = Object.fromEntries(data.folders.map((f) => [f.id, f]));
  assert.deepEqual(Object.keys(folders).sort(), ['live-broken', 'live-check', 'live-paused']);
  assert.deepEqual(folders['live-check'], { id: 'live-check', label: 'Live check', state: 'idle', bytes: 4096, pct: 100, failing: 0, error: undefined, clean: true });
  assert.deepEqual(folders['live-paused'], { id: 'live-paused', label: 'live-paused', state: 'paused', bytes: 0, pct: 100, failing: 0, error: undefined });
  const { error, ...broken } = folders['live-broken'];
  assert.deepEqual(broken, { id: 'live-broken', label: 'Broken', state: 'error', bytes: 0, pct: 100, failing: 0 });
  assert.match(error ?? '', /\S/, 'the broken folder carries no reason');

  // This node itself is left out.
  const devices = Object.fromEntries(data.devices.map((d) => [d.id, d]));
  assert.deepEqual(Object.keys(devices).sort(), [peerId, NEVER_MET, PAUSED].sort());
  const { lastSeen, ...peer } = devices[peerId];
  assert.deepEqual(peer, { id: peerId, name: 'Peer', connected: true, paused: false });
  assert(lastSeen > before - 10 * 60_000 && lastSeen <= before + 5000, `the peer was last seen at ${lastSeen}, not in the last ten minutes`);
  assert.deepEqual(devices[NEVER_MET], { id: NEVER_MET, name: NEVER_MET.slice(0, 7), connected: false, paused: false, lastSeen: undefined });
  assert.deepEqual(devices[PAUSED], { id: PAUSED, name: 'Paused laptop', connected: false, paused: true, lastSeen: undefined });

  const wrong = await read('not-the-key').then(() => null, (err) => err);
  assert(wrong, 'a wrong API key was accepted');
  assert.match(wrong.message, /^HTTP 40[13]\b/);
  assert(!wrong.message.includes('127.0.0.1'), `the error names the address: ${wrong.message}`);

  const { version } = await api(target.url, '/rest/system/version');
  return `3 folders (idle with 4096 bytes, paused, error: ${error}), 3 devices (connected, never met, paused) (it reports ${version})`;
}
