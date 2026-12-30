import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { cleanVars, startServer } from '../../scripts/start-server.ts';

const data = mkdtempSync(join(tmpdir(), 'pb-versions-'));
after(() => rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
const PASSWORD = 'versions synthetic passphrase';
const act = { 'X-Patchboard': 'action', 'Content-Type': 'application/json' };
const board = (name: string, ...ids: string[]) => ({ version: 1, name, columns: 3, widgets: [{ id: 'attention', type: 'attention', size: 'm' }, ...ids.map((id) => ({ id, type: id, size: 'm' }))] });

test('saved versions: listed, looked at, gone back to, and nothing for a household device', { timeout: 60_000 }, async () => {
  const server = await startServer({ dir: data, only: cleanVars(), vars: { PATCHBOARD_PASSWORD: PASSWORD } });
  try {
    const { base } = server;
    const signed = await fetch(`${base}/api/login`, { method: 'POST', headers: act, body: JSON.stringify({ password: PASSWORD }) });
    const cookie = (signed.headers.get('set-cookie') ?? '').split(';')[0];
    const ask = async (path: string, method = 'GET', body?: unknown, as = cookie) => {
      const r = await fetch(base + path, { method, headers: { ...act, cookie: as }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: r.status, body: await r.json() };
    };
    await ask('/api/boards/home', 'PUT', board('Mine', 'weather'));
    const two = await ask('/api/boards/home', 'PUT', board('Mine', 'weather', 'uptime'));
    const { versions } = (await ask('/api/board-versions/home')).body;
    const [now, one, first] = versions;
    assert.deepEqual(now.changes, [{ kind: 'added', widgets: [{ type: 'uptime' }] }]);
    assert.deepEqual(first.changes, [{ kind: 'first' }]);
    assert.equal(now.now, true);

    const seen = await ask(`/api/board-versions/home/${one.id}`);
    assert.deepEqual(seen.body.board.widgets.map((w: { id: string }) => w.id), ['attention', 'weather']);
    assert.equal((await ask('/api/boards/home')).body.rev, two.body.rev, 'looking changes nothing');

    // Going back is a save like any other, so someone else's save in between is never lost to it.
    assert.equal((await ask('/api/boards/home?base=0000', 'PUT', seen.body.board)).status, 409);
    const back = await ask(`/api/boards/home?base=${two.body.rev}`, 'PUT', seen.body.board);
    assert.deepEqual(back.body.board.widgets.map((w: { id: string }) => w.id), ['attention', 'weather']);
    const after = (await ask('/api/board-versions/home')).body.versions;
    assert.deepEqual(after[0].changes, [{ kind: 'restored', at: one.at }]);
    // And what it replaced is there to go back to in turn.
    assert.deepEqual((await ask(`/api/board-versions/home/${after[1].id}`)).body.board, two.body.board);
    // Home's default is a version too: there was no board of its own before.
    assert.equal((await ask(`/api/board-versions/home/${first.id}`)).body.custom, false);

    assert.equal((await ask('/api/board-versions/home/999999')).status, 404);
    assert.equal((await ask('/api/board-versions/nowhere')).status, 404);

    const made = (await ask('/api/household', 'POST', { name: 'Kitchen' })).body;
    const joined = await fetch(base + made.path, { redirect: 'manual', headers: { 'Sec-Fetch-Site': 'none' } });
    const device = (joined.headers.get('set-cookie') ?? '').split(';')[0];
    assert.equal((await ask('/api/boards/home', 'GET', undefined, device)).status, 200, 'it reads the board');
    for (const [path, method] of [['/api/board-versions/home', 'GET'], [`/api/board-versions/home/${one.id}`, 'GET']]) {
      const r = await ask(path, method, undefined, device);
      assert.equal(r.status, 403, `${method} ${path}`);
    }
  } finally {
    await server.stop();
  }
});
