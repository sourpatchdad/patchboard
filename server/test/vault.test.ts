import './isolate.ts';
import { strict as assert } from 'node:assert';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

// A data folder of its own, so the generated secret.key is this test's.
const dir = mkdtempSync(join(tmpdir(), 'pb-vault-'));
process.env.DATA_DIR = dir;
delete process.env.PATCHBOARD_SECRET_KEY;
const v = await import('../vault.ts');

test('setting PATCHBOARD_SECRET_KEY later keeps saved keys readable, then seals them with the new one', () => {
  v.resetVaultForTests();
  const old = v.seal('sonarr-key');
  assert.deepEqual(v.unsealOr(old), { value: 'sonarr-key', stale: false });

  process.env.PATCHBOARD_SECRET_KEY = 'a long phrase from the environment';
  v.resetVaultForTests();
  assert.deepEqual(v.unsealOr(old), { value: 'sonarr-key', stale: true }, 'opens with secret.key, wants sealing again');
  const fresh = v.seal('sonarr-key');
  assert.deepEqual(v.unsealOr(fresh), { value: 'sonarr-key', stale: false });

  // secret.key gone and a value only it could open: skipped, not a crash.
  rmSync(join(dir, 'secret.key'));
  v.resetVaultForTests();
  assert.equal(v.unsealOr(old), null);
  assert.throws(() => v.unseal(old));
  assert.equal(v.unsealOr(fresh)?.value, 'sonarr-key');
  delete process.env.PATCHBOARD_SECRET_KEY;
  rmSync(dir, { recursive: true, force: true });
});

test('values saved before encryption pass through and ask to be sealed', () => {
  assert.deepEqual(v.unsealOr('plain-old-value'), { value: 'plain-old-value', stale: true });
});

test('opening a value never writes secret.key; sealing one does, once', () => {
  // config read DATA_DIR once, at import: the same folder, emptied.
  const fresh = dir;
  rmSync(fresh, { recursive: true, force: true });
  delete process.env.PATCHBOARD_SECRET_KEY;
  v.resetVaultForTests();
  const foreign = 'enc1:AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA==.AAAA';
  assert.equal(v.unsealOr(foreign), null, 'no key, nothing sealed opens');
  assert.deepEqual(v.unsealOr('plain'), { value: 'plain', stale: true });
  assert.equal(existsSync(join(fresh, 'secret.key')), false, 'reading created no key');
  const sealed = v.seal('synthetic');
  assert.equal(existsSync(join(fresh, 'secret.key')), true);
  const k = readFileSync(join(fresh, 'secret.key'), 'utf8');
  v.resetVaultForTests();
  assert.deepEqual(v.unsealOr(sealed), { value: 'synthetic', stale: false }, 'the written key opens it after a restart');
  v.seal('again');
  assert.equal(readFileSync(join(fresh, 'secret.key'), 'utf8'), k, 'the key is written once');
  rmSync(fresh, { recursive: true, force: true });
});
