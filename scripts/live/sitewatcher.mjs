// SiteWatcher for scripts/check-live.mjs: its main branch, built from source
// (it publishes no image). The compose file seeds a public page at /live with
// three sites of known fate: one up, one with nothing listening, and one that
// has never been checked.
import assert from 'node:assert/strict';

export const targets = [{ name: 'SiteWatcher main', url: 'http://127.0.0.1:38260/live' }];

const data = async (target) => {
  const res = await fetch(`${target.url}/data?days=1`, { signal: AbortSignal.timeout(4000) });
  assert(res.ok, `GET /live/data answered ${res.status}`);
  return res.json();
};

export async function ready(target) {
  await data(target);
  return true;
}

export async function check(target, { until, withSettings }) {
  const { siteWatcherAdapter } = await import('../../server/adapters/monitors.ts');
  const read = (url = target.url) => withSettings({ SITEWATCHER_URL: url }, () => siteWatcherAdapter().fetch());

  // The seed runs one HTTP check each for two of the sites before the web server starts.
  await until(async () => {
    const d = await data(target);
    return d.domains?.length === 3 && d.totals?.sample_count >= 2;
  }, 'a check each for up.live.test and down.live.test', 60);

  const { link, monitors } = await read();
  assert.equal(link, target.url);
  assert.deepEqual(monitors.map((m) => [m.id, m.name, m.group, m.status, m.uptime24, m.msg]).sort(), [
    ['sitewatcher-down.live.test', 'down.live.test', 'SiteWatcher', 'down', 0, undefined],
    ['sitewatcher-quiet.live.test', 'quiet.live.test', 'SiteWatcher', 'unknown', undefined, 'No recent data'],
    ['sitewatcher-up.live.test', 'up.live.test', 'SiteWatcher', 'up', 100, undefined],
  ]);
  const by = Object.fromEntries(monitors.map((m) => [m.name, m]));
  assert.deepEqual(by['up.live.test'].beats, ['up']);
  assert.deepEqual(by['down.live.test'].beats, ['down']);
  assert.deepEqual(by['quiet.live.test'].beats, []);
  assert(Number.isInteger(by['up.live.test'].ping) && by['up.live.test'].ping < 5000, `up.live.test took ${by['up.live.test'].ping} ms`);
  for (const name of ['up.live.test', 'down.live.test']) {
    const m = by[name];
    assert(m.since > Date.now() - 86_400_000 && m.since <= Date.now(), `${name} has been ${m.status} since ${new Date(m.since).toISOString()}`);
  }

  // A pasted /data address reads the same page.
  assert.equal((await read(`${target.url}/data`)).monitors.length, 3);

  // A page that doesn't exist fails without the address in the message.
  const err = await read('http://127.0.0.1:38260/no-such-page').then(() => null, (e) => e);
  assert(err, 'a missing page read as SiteWatcher');
  assert(!err.message.includes('127.0.0.1'), `the error names the address: ${err.message}`);

  return `${monitors.filter((m) => m.status === 'up').length} up, ${monitors.filter((m) => m.status === 'down').length} down, ${monitors.filter((m) => m.status === 'unknown').length} not yet checked of ${monitors.length} sites`;
}
