import { strict as assert } from 'node:assert';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

// A database of its own: these settings are this test's.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'pb-keyloss-'));
const { kvSet } = await import('../db.ts');
const { forgetUnreadableSignIn, loadSavedSettings, saveValues, signInUnreadable } = await import('../setup.ts');
const { kvGet } = await import('../db.ts');

/** A value sealed with a key this server doesn't have, as after restoring patchboard.db without secret.key. */
const foreign = { value: 'enc1:AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA==.AAAA', at: 1 };

test('sign-in saved with another key stops the server instead of starting open', () => {
  kvSet('integration-settings', { AUTH: foreign, PATCHBOARD_PASSWORD_HASH: foreign });
  loadSavedSettings();
  assert.match(signInUnreadable(false) ?? '', /won't start without sign-in/);
  assert.match(signInUnreadable(false) ?? '', /secret\.key/);
  // The environment decides sign-in by itself, so it starts.
  assert.equal(signInUnreadable(true), null);
});

test('other unreadable values only ask to be set again; readable sign-in starts', () => {
  kvSet('integration-settings', { SONARR_KEY: foreign });
  loadSavedSettings();
  assert.equal(signInUnreadable(false), null);
  kvSet('integration-settings', {});
  saveValues({ AUTH: 'password', PATCHBOARD_PASSWORD_HASH: 'scrypt$x' });
  loadSavedSettings();
  assert.equal(signInUnreadable(false), null);
});

test('once the environment decides sign-in, the unreadable saved one is dropped, so taking the variable out later starts', () => {
  kvSet('integration-settings', { AUTH: foreign, PATCHBOARD_PASSWORD_HASH: foreign, SONARR_KEY: foreign });
  loadSavedSettings();
  assert.equal(forgetUnreadableSignIn(), true);
  assert.deepEqual(Object.keys(kvGet<object>('integration-settings') ?? {}), ['SONARR_KEY'], 'only sign-in goes; other values wait to be set again');
  loadSavedSettings();
  assert.equal(signInUnreadable(false), null);
  assert.equal(forgetUnreadableSignIn(), false);
});
