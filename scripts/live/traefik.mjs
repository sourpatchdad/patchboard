// Traefik for scripts/check-live.mjs. traefik.yml gives each proxy three
// routes: one healthy, one naming a service that doesn't exist, one whose only
// server fails its health check. The check reads them back through the adapter,
// open on the API port and again behind a name and password.
import assert from 'node:assert/strict';

export const targets = [
  { name: 'Traefik 2.11', url: 'http://127.0.0.1:38291', behindLogin: 'http://127.0.0.1:38293' },
  { name: 'Traefik latest', url: 'http://127.0.0.1:38292', behindLogin: 'http://127.0.0.1:38294' },
];

// Nothing listens here.
const DEAD = 'http://127.0.0.1:38299';

export async function ready(target) {
  const res = await fetch(`${target.url}/api/version`, { signal: AbortSignal.timeout(4000) });
  return res.ok;
}

export async function check(target, { until, withSettings }) {
  const { traefikAdapter } = await import('../../server/adapters/monitors.ts');
  const read = (values) => withSettings(values, () => traefikAdapter().fetch());
  const rows = (data) => data.monitors.map((m) => [m.name, m.status, m.msg]);
  const expected = [
    // The route to Traefik's own API, defined in the file, is one of yours.
    ['api', 'up', undefined],
    ['broken', 'down', 'the service "missing@file" does not exist'],
    ['dead', 'down', 'Its server is down'],
    ['good', 'up', undefined],
  ];

  // The health check needs a round or two to call the dead server down.
  await until(async () => (await read({ TRAEFIK_URL: `${target.url}/` })).monitors.find((m) => m.name === 'dead')?.status === 'down', 'the dead server marked down', 60);
  const data = await read({ TRAEFIK_URL: `${target.url}/` });
  assert.equal(data.link, `${target.url}/dashboard/`);
  assert.deepEqual(rows(data), expected);
  assert(data.monitors.every((m) => m.group === 'Traefik' && String(m.id).startsWith('traefik-')));

  // Behind a login: the same answer with the name and password, a plain refusal without.
  assert.deepEqual(rows(await read({ TRAEFIK_URL: target.behindLogin, TRAEFIK_USERNAME: 'check', TRAEFIK_PASSWORD: 'patchboard-live-check' })), expected);
  for (const values of [{ TRAEFIK_URL: target.behindLogin }, { TRAEFIK_URL: target.behindLogin, TRAEFIK_USERNAME: 'check', TRAEFIK_PASSWORD: 'wrong' }]) {
    const denied = await read(values).then(() => null, (err) => err);
    assert(denied && /401|Unauthorized/i.test(denied.message) && !denied.message.includes('127.0.0.1'), `a missing or wrong login answered: ${denied?.message}`);
  }
  const dead = await read({ TRAEFIK_URL: DEAD }).then(() => null, (err) => err);
  assert.equal(dead?.message, 'Unreachable (ECONNREFUSED)');

  const { Version } = await (await fetch(`${target.url}/api/version`)).json();
  return `4 routes read exactly, open and behind a login: one refused, one with its server down (it reports ${Version})`;
}
