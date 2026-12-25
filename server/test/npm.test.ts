import './isolate.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromNpm } from '../adapters/monitors.ts';

test('nginx proxy manager: hosts switched on and the certificates they use become monitors', () => {
  const now = Date.parse('2026-12-04T12:00:00Z');
  const m = fromNpm(
    {
      proxy: [
        { id: 1, domain_names: ['good.test', 'www.good.test'], enabled: true, certificate_id: 1, meta: { nginx_online: true, nginx_err: null } },
        { id: 2, domain_names: ['off.test'], enabled: false, certificate_id: 4, meta: { nginx_online: false, nginx_err: 'ignored' } },
        { id: 3, domain_names: ['broken.test'], enabled: 1, certificate_id: 0, meta: { nginx_online: false, nginx_err: 'nginx: [emerg] unknown directive "x" in /data/nginx/proxy_host/3.conf:40\nnginx: configuration file /etc/nginx/nginx.conf test failed\n' } },
      ],
      redirection: [{ id: 1, domain_names: ['old.test'], enabled: true, certificate_id: '2', meta: {} }],
      dead: [],
      stream: [{ id: 1, incoming_port: 2222, enabled: true, certificate_id: 3, meta: { nginx_online: false } }],
    },
    [
      { id: 1, nice_name: 'Wildcard', expires_on: '2027-02-01 00:00:00' },
      { id: 2, nice_name: '', domain_names: ['old.test'], expires_on: '2026-12-07 21:08:36' },
      { id: 3, nice_name: 'Gone', expires_on: '2026-12-01T00:00:00.000Z' },
      // In use only by a host that is switched off: not a problem to raise.
      { id: 4, nice_name: 'Unused', expires_on: '2026-01-01 00:00:00' },
    ],
    now,
  );
  assert.deepEqual(
    m.map((x) => [x.id, x.name, x.status, x.msg]),
    [
      ['npm-proxy-3', 'broken.test', 'down', 'unknown directive "x" in /data/nginx/proxy_host/3.conf:40'],
      ['npm-proxy-1', 'good.test', 'up', undefined],
      ['npm-redirection-1', 'old.test', 'up', undefined],
      ['npm-stream-1', 'Port 2222', 'down', 'nginx could not load it'],
      ['npm-certificate-3', 'Certificate Gone', 'down', 'Expired'],
      ['npm-certificate-2', 'Certificate old.test', 'down', 'Expires in 3 days'],
      ['npm-certificate-1', 'Certificate Wildcard', 'up', undefined],
    ],
  );
  assert(m.every((x) => x.group === 'Nginx Proxy Manager'));
  const tight = (expires_on: string) => fromNpm({ proxy: [{ id: 1, enabled: true, certificate_id: 1 }], redirection: [], dead: [], stream: [] }, [{ id: 1, nice_name: 'A', expires_on }], now)[1];
  assert.equal(tight('2026-12-04 20:00:00').msg, 'Expires today');
  assert.equal(tight('2026-12-06 11:00:00').msg, 'Expires in 1 day');
  assert.equal(tight('2026-12-11 13:00:00').status, 'up');
});
