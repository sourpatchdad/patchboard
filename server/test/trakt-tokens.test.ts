import './isolate.ts';
import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

// Under npm test, inside its data folder, which the next run clears: the
// database stays open until the process ends, so it cannot go sooner.
function testRoot(): string {
  const root = process.env.DATA_DIR ?? tmpdir();
  mkdirSync(root, { recursive: true });
  return root;
}

// Trakt's saved sign-in, sealed at rest: an older plain row keeps working
// and is sealed once, and one this key can't open reads as disconnected
// with the reason, without being dropped. Synthetic tokens; no request
// reaches Trakt, since none of them is near expiry.

process.env.DATA_DIR = mkdtempSync(join(testRoot(), 'pb-trakt-'));
process.env.TRAKT_CLIENT_ID = 'synthetic-client-id';
delete process.env.TRAKT_ACCESS_TOKEN;
delete process.env.PATCHBOARD_SECRET_KEY;
const { kvGet, kvSet } = await import('../db.ts');
const trakt = await import('../trakt-auth.ts');

const plain = { access: 'synthetic-access', refresh: 'synthetic-refresh', expiresAt: Date.now() + 5 * 86_400_000, user: 'synthetic-user' };

test('a plain row from an older Patchboard reads, then is sealed once with the same tokens', async () => {
  kvSet('trakt-tokens', plain);
  assert.equal(await trakt.traktToken(), 'synthetic-access');
  assert.equal(trakt.resealTraktTokens(), 'sealed');
  const row = kvGet<typeof plain>('trakt-tokens')!;
  assert.match(row.access, /^enc1:/);
  assert.match(row.refresh, /^enc1:/);
  assert.equal(row.user, 'synthetic-user');
  assert.equal(await trakt.traktToken(), 'synthetic-access', 'no reconnect');
  assert.equal(trakt.resealTraktTokens(), null, 'nothing left to do');
  assert.deepEqual(kvGet('trakt-tokens'), row);
  const s = trakt.traktStatus();
  assert.deepEqual([s.connected, s.user, s.error], [true, 'synthetic-user', undefined]);
  assert.ok(!JSON.stringify(s).includes('synthetic-access'), 'status never carries a token');
});

test('a row this key cannot open reads as disconnected, says why, and stays', async () => {
  const foreign = { ...plain, access: 'enc1:AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA==.AAAA', refresh: 'enc1:AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA==.AAAA' };
  kvSet('trakt-tokens', foreign);
  const s = trakt.traktStatus();
  assert.equal(s.connected, false);
  assert.match(s.error ?? '', /can't be read with this secret key/);
  await assert.rejects(trakt.traktToken(), /can't be read with this secret key/);
  assert.equal(trakt.resealTraktTokens(), 'unreadable');
  assert.deepEqual(kvGet('trakt-tokens'), foreign, 'kept for the key to come back');
  trakt.traktDisconnect();
  assert.equal(kvGet('trakt-tokens'), null, 'disconnecting clears it on purpose');
  assert.equal(trakt.traktStatus().error, undefined);
});

test('a malformed row is treated as unreadable, never as a token', async () => {
  kvSet('trakt-tokens', { access: 42, refresh: null, expiresAt: Date.now() + 86_400_000 * 5 });
  assert.equal(trakt.traktStatus().connected, false);
  await assert.rejects(trakt.traktToken());
  trakt.traktDisconnect();
});
