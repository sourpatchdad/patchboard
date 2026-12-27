import './isolate.ts';
import { strict as assert } from 'node:assert';
import net from 'node:net';
import { test } from 'node:test';
import { cleanVars, startServer } from '../../scripts/start-server.ts';

// A proxy may let some paths through without a sign-in. Patchboard has to read a
// path the way the proxy did, so an address that spells its dots as %2e is refused
// before any route sees it. fetch() tidies such an address, so this writes to the socket.

/** The status of a request sent exactly as written. */
const status = (port: number, line: string, headers: string[] = []): Promise<number> =>
  new Promise((done, fail) => {
    let got = '';
    const s = net.connect(port, '127.0.0.1', () => s.write([line, 'Host: 127.0.0.1', 'Connection: close', ...headers, '', ''].join('\r\n')));
    s.setTimeout(10_000, () => s.destroy(new Error(`${line}: no answer`)));
    s.on('data', (d) => (got += d));
    s.on('error', fail);
    s.on('close', () => done(Number(got.split(' ')[1])));
  });

test('an address with encoded dots reaches no route', async () => {
  const s = await startServer({ only: cleanVars(), vars: { DEMO: '1', AUTH: 'forward' } });
  try {
    const port = Number(new URL(s.base).port);
    const user = ['Remote-User: sam'];
    assert.equal(await status(port, 'GET /api/audit HTTP/1.1', user), 200, 'the plain address works for someone the proxy signed in');
    assert.equal(await status(port, 'GET /api/audit HTTP/1.1'), 401, 'and for nobody else');
    for (const path of ['/panel/%2e%2e/api/audit', '/panel/%2E%2E/api/audit', '/panel/.%2e/api/audit', '/api/hooks/%2e%2e/audit']) {
      assert.equal(await status(port, `GET ${path} HTTP/1.1`, user), 400, path);
      assert.equal(await status(port, `POST ${path} HTTP/1.1`, [...user, 'X-Patchboard: action', 'Content-Length: 0']), 400, `POST ${path}`);
    }
    assert.equal(await status(port, 'GET /panel/not-a-panel.png HTTP/1.1'), 404, 'a panel address is still read as one');
  } finally {
    await s.stop();
  }
});
