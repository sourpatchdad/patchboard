import './isolate.ts';
import { strict as assert } from 'node:assert';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdirSync, existsSync, mkdtempSync } from 'node:fs';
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

// A database back without the key its sign-in was sealed with, next to
// values an older Patchboard left plain. Until that key is back, nothing is
// sealed on its own, and a save made on purpose touches only what it sets,
// so the original key, put back, still opens everything. Synthetic values.

const dir = mkdtempSync(join(testRoot(), 'pb-hold-'));
process.env.DATA_DIR = dir;
delete process.env.PATCHBOARD_SECRET_KEY;
const { kvGet, kvSet } = await import('../db.ts');
const vault = await import('../vault.ts');
const setup = await import('../setup.ts');
const secrets = await import('../secrets.ts');
const trakt = await import('../trakt-auth.ts');
const { resealAtStart } = await import('../reseal.ts');

type Stored = Record<string, { value: string; at: number }>;
const lostKey = randomBytes(32).toString('base64');
function sealWith(keyText: string, plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', createHash('sha256').update(keyText).digest(), iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return 'enc1:' + [iv, c.getAuthTag(), body].map((b) => b.toString('base64')).join('.');
}

test('an unreadable value holds sealing; deliberate saves change only what they set', () => {
  kvSet('integration-settings', {
    AUTH: { value: sealWith(lostKey, 'password'), at: 1 },
    SONARR_URL: { value: 'http://sonarr.test:8989', at: 1 },
    RADARR_URL: { value: 'http://radarr.test:7878', at: 1 },
  } satisfies Stored);
  kvSet('secrets', { FIRST: { value: 'synthetic-first', at: 1 }, SECOND: { value: 'synthetic-second', at: 1 } } satisfies Stored);
  kvSet('trakt-tokens', { access: 'synthetic-access', refresh: 'synthetic-refresh', expiresAt: Date.now() + 5 * 86_400_000 });
  vault.resetVaultForTests();
  setup.loadSavedSettings();

  resealAtStart();
  assert.equal(vault.sealingHeld(), true);
  assert.equal(existsSync(join(dir, 'secret.key')), false, 'nothing sealed, so no key written');
  assert.equal(kvGet<Stored>('secrets')!.FIRST.value, 'synthetic-first');
  assert.equal(kvGet<{ access: string }>('trakt-tokens')!.access, 'synthetic-access');

  // Saving one key on purpose seals that one and leaves the other as it was.
  secrets.setSecret('SECOND', 'synthetic-second-new');
  const keys = kvGet<Stored>('secrets')!;
  assert.equal(keys.FIRST.value, 'synthetic-first');
  assert.ok(vault.isSealed(keys.SECOND.value));
  assert.equal(secrets.getSecret('SECOND'), 'synthetic-second-new');

  // A settings save keeps the unreadable sign-in and the untouched setting as stored.
  setup.saveValues({ RADARR_URL: 'http://radarr.test:7879' });
  const settings = kvGet<Stored>('integration-settings')!;
  assert.equal(settings.SONARR_URL.value, 'http://sonarr.test:8989');
  assert.ok(vault.isSealed(settings.RADARR_URL.value));
  assert.ok(settings.AUTH.value.startsWith('enc1:'), 'the sign-in is kept for its key');

  assert.equal(trakt.traktUnreadable(), false, 'plain Trakt still reads');
});
