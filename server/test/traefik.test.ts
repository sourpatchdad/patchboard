import './isolate.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromTraefik } from '../adapters/monitors.ts';

test('traefik: your routers become monitors, down when refused or with no server up', () => {
  const m = fromTraefik(
    [
      { name: 'good@file', status: 'enabled', service: 'good', provider: 'file' },
      { name: 'broken@file', status: 'disabled', error: ['the service "missing@file" does not exist'], service: 'missing', provider: 'file' },
      { name: 'dead@docker', status: 'enabled', service: 'dead', provider: 'docker' },
      { name: 'half@file', status: 'enabled', service: 'half@docker', provider: 'file' },
      { name: 'nocheck@file', status: 'enabled', service: 'api@internal', provider: 'file' },
      { name: 'leaky@file', status: 'disabled', error: ['cannot reach http://10.0.0.5:8080/x today'], provider: 'file' },
      { name: 'dashboard@internal', status: 'enabled', service: 'dashboard@internal', provider: 'internal' },
    ],
    [
      { name: 'good@file', serverStatus: { 'http://10.0.0.2:80': 'UP' } },
      { name: 'dead@docker', serverStatus: { 'http://10.0.0.3:80': 'DOWN', 'http://10.0.0.4:80': 'DOWN' } },
      // A service of the same name from another provider is not this router's.
      { name: 'dead@file', serverStatus: { 'http://10.0.0.9:80': 'UP' } },
      { name: 'half@docker', serverStatus: { 'http://10.0.0.3:80': 'DOWN', 'http://10.0.0.4:80': 'UP' } },
      { name: 'api@internal' },
    ],
  );
  assert.deepEqual(
    m.map((x) => [x.id, x.name, x.status, x.msg]),
    [
      ['traefik-broken@file', 'broken', 'down', 'the service "missing@file" does not exist'],
      ['traefik-dead@docker', 'dead', 'down', 'All 2 servers are down'],
      ['traefik-good@file', 'good', 'up', undefined],
      ['traefik-half@file', 'half', 'up', undefined],
      ['traefik-leaky@file', 'leaky', 'down', 'cannot reach (address) today'],
      ['traefik-nocheck@file', 'nocheck', 'up', undefined],
    ],
  );
  assert(m.every((x) => x.group === 'Traefik'));
  assert.equal(fromTraefik([{ name: 'one@file', status: 'enabled', service: 'one', provider: 'file' }], [{ name: 'one@file', serverStatus: { a: 'DOWN' } }])[0].msg, 'Its server is down');
});
