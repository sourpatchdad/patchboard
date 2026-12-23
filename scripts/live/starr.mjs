// What the checks of Sonarr, Radarr and Lidarr share: a new install with
// nothing set up, whose health page complains about exactly that. The adapter
// has to pass those complaints on, drop one when its cause is fixed, and
// report an empty queue.
import assert from 'node:assert/strict';

const NO_CLIENT = 'No download client is available';

/** `api` is the version in its paths; `extra` what this adapter reports on top, empty on a new install. */
export function starr({ id, name, api: v, extra = {} }) {
  const NO_RSS = `No indexers available with RSS sync enabled, ${name} will not grab new releases automatically`;
  const NO_SEARCH = `No indexers available with Automatic Search enabled, ${name} will not provide any automatic search results`;

  /** Up once the API answers at all: 401 without a key is an answer. */
  async function ready(target) {
    const res = await fetch(`${target.url}/api/${v}/system/status`, { signal: AbortSignal.timeout(4000) });
    return res.status < 500;
  }

  async function check(target, { until, withSettings, exec }) {
    // The key it made up on its first start.
    const KEY = /<ApiKey>(\w+)</.exec(exec(target.service, 'cat', '/config/config.xml'))?.[1];
    assert(KEY, `${name} wrote its API key`);
    const { FACTORIES } = await import('../../server/adapter-registry.ts');
    const make = () => FACTORIES[id]().adapter;
    const api = async (path, init = {}) => {
      const res = await fetch(`${target.url}/api/${v}${path}`, { ...init, headers: { 'X-Api-Key': KEY, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20_000) });
      const text = await res.text();
      assert(res.ok, `${init.method ?? 'GET'} ${path} answered ${res.status}: ${text.slice(0, 200)}`);
      return JSON.parse(text);
    };
    const read = (key = KEY) => withSettings({ [`${id.toUpperCase()}_URL`]: target.url, [`${id.toUpperCase()}_KEY`]: key }, () => make().fetch());
    /** What the app's own health page lists, in the adapter's words, in a fixed order. */
    const sorted = (list) => [...list].sort((a, b) => a.message.localeCompare(b.message));
    const health = async () => sorted((await api('/health')).map((h) => ({ level: h.type, message: h.message })));
    const has = (list, level, message) => list.some((h) => h.level === level && h.message === message);

    // Health checks run a few seconds after the API starts answering.
    await until(async () => has(await health(), 'warning', NO_CLIENT), `${name} noticing it has no download client`, 90);

    const first = await read();
    assert.deepEqual({ ...first, health: sorted(first.health) }, { upcoming: [], queueTotal: 0, problems: [], ...extra, health: await health() });
    // Spelled out, so the comparison above cannot pass on two empty lists.
    assert(has(first.health, 'warning', NO_CLIENT), 'the missing download client is a warning');
    assert(has(first.health, 'error', NO_RSS), 'no indexer for RSS is an error');
    assert(has(first.health, 'warning', NO_SEARCH), 'no indexer for searching is a warning');

    // Give it a download client (a watched folder, saved without testing it):
    // that warning has to leave the adapter's list too.
    const blackhole = (await api('/downloadclient/schema')).find((s) => s.implementation === 'TorrentBlackhole');
    assert(blackhole, `${name} offers a Torrent Blackhole download client`);
    for (const f of blackhole.fields) if (f.name === 'torrentFolder' || f.name === 'watchFolder') f.value = '/tmp';
    await api('/downloadclient?forceSave=true', { method: 'POST', body: JSON.stringify({ ...blackhole, name: 'Live check', enable: true }) });
    await until(async () => !has(await health(), 'warning', NO_CLIENT), 'the download client warning clearing', 90);

    const second = await read();
    assert.deepEqual({ ...second, health: sorted(second.health) }, { upcoming: [], queueTotal: 0, problems: [], ...extra, health: await health() });
    assert(!second.health.some((h) => h.message === NO_CLIENT), 'the download client warning is gone');
    assert(has(second.health, 'error', NO_RSS), 'no indexer for RSS is still an error');

    await assert.rejects(read('not-the-key'), (err) => {
      assert.match(err.message, /^HTTP 401\b/);
      assert(!err.message.includes('127.0.0.1'), `the error names the address: ${err.message}`);
      return true;
    });

    const { version } = await api('/system/status');
    return `empty queue, ${second.health.length} health messages after fixing one of ${first.health.length} (it reports ${version})`;
  }

  return { ready, check };
}
