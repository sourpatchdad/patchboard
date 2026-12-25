import './isolate.ts';
import { strict as assert } from 'node:assert';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { withConfig } from '../config.ts';
import { dockerStamp, followLogs } from '../adapters/docker.ts';

// One frame of Docker's multiplexed log stream: stdout, then the length, then the text.
const frame = (text: string) => {
  const body = Buffer.from(text);
  const head = Buffer.alloc(8);
  head[0] = 1;
  head.writeUInt32BE(body.length, 4);
  return Buffer.concat([head, body]);
};

test('a container that goes quiet for longer than the request timeout keeps its log stream open', async () => {
  const server = createServer((req, res) => {
    if (req.url === '/containers/unpackerr/json') return res.end(JSON.stringify({ Config: { Tty: false } }));
    if (req.url?.startsWith('/containers/unpackerr/logs')) {
      res.writeHead(200, { 'Content-Type': 'application/vnd.docker.raw-stream' });
      res.write(frame('2026-12-14T22:50:16.000000000Z Queue: 17 waiting\n'));
      // Docker's request timeout is 8 seconds; the next line comes after it.
      setTimeout(() => res.write(frame('2026-12-14T22:50:26.000000000Z Totals: 0 retries\n')), 9_000);
      return;
    }
    res.writeHead(404).end('{}');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const ac = new AbortController();
  try {
    await withConfig({ DOCKER_HOST: `tcp://127.0.0.1:${(server.address() as AddressInfo).port}` }, async () => {
      const lines: string[] = [];
      const follow = followLogs('unpackerr', 10, (l) => {
        lines.push(l.text);
        if (lines.length === 2) ac.abort();
      }, ac.signal);
      await follow;
      assert.deepEqual(lines, ['Queue: 17 waiting', 'Totals: 0 retries']);
    });
  } finally {
    ac.abort();
    server.closeAllConnections();
    server.close();
  }
});

test("Docker's stamp comes off the front of a line as a time; a line without one stays whole", () => {
  assert.deepEqual(dockerStamp('2026-11-09T01:17:45.123456789Z [jellyfin] INFO Import complete'), {
    text: '[jellyfin] INFO Import complete',
    at: Date.parse('2026-11-09T01:17:45.123Z'),
  });
  assert.deepEqual(dockerStamp('2026-11-09T01:17:45Z '), { text: '', at: Date.parse('2026-11-09T01:17:45Z') });
  assert.deepEqual(dockerStamp('INFO no stamp here'), { text: 'INFO no stamp here' });
  assert.deepEqual(dockerStamp(''), { text: '' });
});
