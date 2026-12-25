import './isolate.ts';
import { strict as assert } from 'node:assert';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { withConfig } from '../config.ts';
import { frigateAdapter } from '../adapters/frigate.ts';

test('Open Frigate goes to the web address when one is set, and camera calls stay on Frigate’s address', async () => {
  const asked: string[] = [];
  const server = createServer((req, res) => {
    asked.push(req.url ?? '');
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/stats') return res.end(JSON.stringify({ cameras: { porch: { camera_fps: 5 } } }));
    if (req.url === '/api/config') return res.end(JSON.stringify({ cameras: { porch: {} } }));
    res.writeHead(404).end('{}');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const inside = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    await withConfig({ FRIGATE_URL: inside, FRIGATE_WEB_URL: 'https://192.168.4.150:8971/' }, async () => {
      const data = await frigateAdapter().fetch();
      assert.equal(data.webUrl, 'https://192.168.4.150:8971');
      assert.deepEqual(data.cameras.map((c) => c.name), ['porch']);
    });
    assert.ok(asked.includes('/api/stats'), 'the cameras were read from FRIGATE_URL');
    await withConfig({ FRIGATE_URL: inside }, async () => {
      assert.equal((await frigateAdapter().fetch()).webUrl, inside, 'without a web address, the one address serves both');
    });
  } finally {
    server.close();
  }
});
