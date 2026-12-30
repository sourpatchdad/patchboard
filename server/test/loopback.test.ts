import './isolate.ts';
import { strict as assert } from 'node:assert';
import { afterEach, test } from 'node:test';
import { loopbackHost } from '../../shared/loopback.ts';
import { fakeDocker } from '../../scripts/fake-docker.ts';
import { cleanVars, startServer } from '../../scripts/start-server.ts';
import type { Service, Snapshot } from '../../shared/types.ts';
import { checkUrl, setOwnNetwork } from '../adapters/checks.ts';

afterEach(() => setOwnNetwork(false));

test('an address that means this same machine, however it is written', () => {
  for (const [address, host] of [['http://localhost:8989', 'localhost'], ['LOCALHOST', 'localhost'], ['127.0.0.1:80/x', '127.0.0.1'], ['http://127.1.2.3', '127.1.2.3'], ['http://[::1]:80/', '[::1]'], ['https://app.localhost/', 'app.localhost'], ['http://0.0.0.0:80', '0.0.0.0'], ['http://me:pw@localhost/', 'localhost']])
    assert.equal(loopbackHost(address), host, address);
  for (const address of [undefined, '', 'http://192.168.1.10:8989', 'http://sonarr:8989', 'https://localhost.example.com', 'http://notlocalhost:80', 'http://host.docker.internal:80', 'https://example.com/?u=http://localhost', 'http://localhost@example.com/', '/local'])
    assert.equal(loopbackHost(address), null, address);
});

test('localhost is not checked from a container with its own network, where it is Patchboard itself', () => {
  const app = (href: string, check?: Service['check']) => ({ name: 'Sonarr', href, ...(check === undefined ? {} : { check }) }) as Service;
  // Outside Docker, or on the host's network, localhost reaches the app.
  assert.equal(checkUrl(app('http://localhost:8989'))?.host, 'localhost:8989');
  setOwnNetwork(true);
  for (const href of ['http://localhost:8989', 'http://127.0.0.1:8989']) assert.equal(checkUrl(app(href)), null, href);
  // Every other address is checked as before, and so is one asked for by name.
  assert.equal(checkUrl(app('http://192.168.1.10:8989'))?.host, '192.168.1.10:8989');
  assert.equal(checkUrl(app('http://localhost:8989', 'http://192.168.1.10:8989'))?.host, '192.168.1.10:8989');
  assert.equal(checkUrl(app('http://localhost:8989', true))?.host, 'localhost:8989');
});

test('its own network is not one it shares with the host or another container', async () => {
  const cases: [string, { mode: string; joined?: boolean }, boolean][] = [
    ['a network of its own', { mode: 'patchboard_default' }, true],
    ["the host's", { mode: 'host' }, false],
    ["another container's", { mode: 'container:abc' }, false],
    // A sidecar's: Docker gives both the same hostname, so the one found by it is the sidecar.
    ['one another container joined', { mode: 'bridge', joined: true }, false],
  ];
  await Promise.all(
    cases.map(async ([what, self, own]) => {
      const d = await fakeDocker({ web: 0 }, { self });
      const s = await startServer({ only: cleanVars(), vars: { DOCKER_HOST: `tcp://127.0.0.1:${d.port}` } });
      try {
        let me: Snapshot['self'];
        for (let i = 0; i < 50 && !me?.container; i++) {
          me = ((await (await fetch(`${s.base}/api/snapshot`)).json()) as Snapshot).self;
          await new Promise((r) => setTimeout(r, 100));
        }
        await new Promise((r) => setTimeout(r, 300));
        me = ((await (await fetch(`${s.base}/api/snapshot`)).json()) as Snapshot).self;
        assert.equal(me?.container, 'me', what);
        assert.equal(!!me?.ownNetwork, own, what);
      } finally {
        await s.stop();
        d.close();
      }
    }),
  );
});
