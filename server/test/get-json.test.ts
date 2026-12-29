import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { getJson } from '../../web/lib/get-json.ts';

// Settings sections read through getJson (web/lib/get-json.ts): an answer,
// the server's own refusal, or null for "couldn't reach it", never a throw
// and never an error body taken for data.

const answer = (status: number, body: string, type = 'application/json') => (async () => new Response(body, { status, headers: { 'Content-Type': type } })) as unknown as typeof fetch;

test('a good answer is data', async () => {
  assert.deepEqual(await getJson('/x', answer(200, '[{"name":"A"}]')), { data: [{ name: 'A' }] });
});

test("a refusal carries the server's message; a server error or a proxy page doesn't", async () => {
  assert.deepEqual(await getJson('/x', answer(403, '{"error":"Read-only"}')), { error: 'Read-only' });
  assert.deepEqual(await getJson('/x', answer(500, '{"error":"Something went wrong in Patchboard."}')), { error: null });
  assert.deepEqual(await getJson('/x', answer(502, '<h1>Bad gateway</h1>', 'text/html')), { error: null });
  assert.deepEqual(await getJson('/x', answer(200, '<html>login</html>', 'text/html')), { error: null }, 'a sign-in page from a proxy is not data');
  assert.deepEqual(await getJson('/x', answer(404, '{"nope":1}')), { error: null });
});

test('no connection at all is null, not a throw', async () => {
  const down = (async () => {
    throw new TypeError('fetch failed');
  }) as unknown as typeof fetch;
  assert.deepEqual(await getJson('/x', down), { error: null });
});
