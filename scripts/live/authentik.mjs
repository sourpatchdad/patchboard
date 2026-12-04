// authentik for scripts/check-live.mjs. Each server comes up with its
// embedded outpost connected and one worker. The check adds an outpost that
// nothing runs, and reads both back through the adapter with an
// administrator's API token. Two releases, because the workers moved.
import assert from 'node:assert/strict';

export const targets = [
  { name: 'authentik 2025.6', url: 'http://127.0.0.1:38322' },
  { name: 'authentik 2026.11', url: 'http://127.0.0.1:38321' },
];

// Nothing listens here.
const DEAD = 'http://127.0.0.1:38329';
// A throwaway, set in authentik.yml.
const TOKEN = 'patchboard-live-check-token';

export async function ready(target) {
  const res = await fetch(`${target.url}/api/v3/admin/version/`, { headers: { Authorization: `Bearer ${TOKEN}` }, signal: AbortSignal.timeout(4000) });
  return res.ok;
}

export async function check(target, { until, withSettings }) {
  const { authentikAdapter } = await import('../../server/adapters/monitors.ts');
  const api = async (path, body, method = body ? 'POST' : 'GET') => {
    const res = await fetch(`${target.url}/api/v3${path}`, { method, headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/json', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
    const text = await res.text();
    assert(res.ok, `${method} ${path} answered ${res.status}: ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : {};
  };
  const read = (values = {}) => withSettings({ AUTHENTIK_URL: `${target.url}/`, AUTHENTIK_TOKEN: TOKEN, ...values }, () => authentikAdapter().fetch());
  const rows = (data) => data.monitors.map((m) => [m.name, m.status, m.msg]);

  // A run leaves its outpost behind when --keep holds the server up: start clean.
  for (const o of (await api('/outposts/instances/')).results) if (o.name === 'Nobody runs this') await api(`/outposts/instances/${o.pk}/`, undefined, 'DELETE');
  // An outpost has to serve something: a proxy provider for an address that isn't there.
  const flow = async (designation) => (await api(`/flows/instances/?designation=${designation}`)).results[0]?.pk;
  // A new server's worker is still writing its stock flows when the API first answers.
  await until(async () => Boolean((await flow('authorization')) && (await flow('invalidation'))), 'the stock flows', 240);
  const provider =
    (await api('/providers/proxy/?search=Live%20check')).results.find((x) => x.name === 'Live check') ??
    (await api('/providers/proxy/', { name: 'Live check', authorization_flow: await flow('authorization'), invalidation_flow: await flow('invalidation'), external_host: 'http://nothing.test', mode: 'forward_single' }));
  await api('/outposts/instances/', { name: 'Nobody runs this', type: 'proxy', providers: [provider.pk], config: {} });

  // The embedded outpost and the worker take a moment after the API is up.
  const expected = [
    ['Embedded Outpost', 'up', undefined],
    ['Nobody runs this', 'down', 'Not connected'],
    ['Workers', 'up', undefined],
  ];
  await until(async () => JSON.stringify(rows(await read())) === JSON.stringify(expected), 'the embedded outpost and a worker reporting in', 180);
  const data = await read();
  assert.equal(data.link, `${target.url}/if/admin/`);
  assert.deepEqual(rows(data), expected);
  assert(data.monitors.every((m) => m.group === 'authentik' && String(m.id).startsWith('authentik-')));

  // A wrong token and a wrong address each say what is wrong, without the address.
  const denied = await read({ AUTHENTIK_TOKEN: 'wrong' }).then(() => null, (err) => err);
  assert(denied && /401|403|Unauthorized|Forbidden|Token/i.test(denied.message) && !denied.message.includes('127.0.0.1'), `a wrong token answered: ${denied?.message}`);
  const dead = await read({ AUTHENTIK_URL: DEAD }).then(() => null, (err) => err);
  assert.equal(dead?.message, 'Unreachable (ECONNREFUSED)');

  const { version_current } = await api('/admin/version/');
  return `2 outposts and the workers read exactly, the one nothing runs as down (it reports ${version_current})`;
}
