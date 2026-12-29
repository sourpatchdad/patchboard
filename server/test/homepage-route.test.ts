import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { cleanVars, startServer } from '../../scripts/start-server.ts';

const data = mkdtempSync(join(tmpdir(), 'pb-homepage-'));
after(() => rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
const act = { 'X-Patchboard': 'action', 'Content-Type': 'application/json' };

test('a Homepage setup with tabs saves its apps, links and boards together', { timeout: 60_000 }, async () => {
  const server = await startServer({ dir: data, only: cleanVars() });
  try {
    const ask = async (path: string, method = 'GET', body?: unknown) => {
      const r = await fetch(server.base + path, { method, headers: act, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: r.status, body: await r.json() };
    };
    const files = {
      services: '- Media:\n    - Made up player:\n        href: http://192.168.1.10:8096\n- Tools:\n    - Made up wiki:\n        href: http://192.168.1.10:3000\n',
      settings: 'title: Made up home\nlayout:\n  Media:\n    tab: Watching\n  Tools:\n    tab: Working\n',
    };
    const seen = await ask('/api/catalog/import-homepage', 'POST', files);
    assert.equal(seen.status, 200);
    assert.deepEqual(seen.body.boards, ['Watching', 'Working']);
    assert.equal((await ask('/api/boards')).body.boards.length, 1, 'looking saves nothing');

    const saved = await ask('/api/catalog/import-homepage', 'POST', { ...files, apply: true, name: true });
    assert.deepEqual([saved.status, saved.body.error, saved.body.saved], [200, undefined, true]);
    const names = (await ask('/api/boards')).body.boards.map((b: { name: string }) => b.name);
    assert.ok(names.includes('Watching') && names.includes('Working'), names.join());
    const again = await ask('/api/catalog/import-homepage', 'POST', files);
    assert.deepEqual(again.body.boards, [], 'and a second time changes nothing');
    assert.deepEqual(again.body.apps.flatMap((g: { apps: string[] }) => g.apps), []);
  } finally {
    await server.stop();
  }
});
