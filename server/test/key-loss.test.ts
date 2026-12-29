import './isolate.ts';
import { strict as assert } from 'node:assert';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

// A database of its own: these settings are this test's.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'pb-keyloss-'));
const { kvGet, kvSet } = await import('../db.ts');
const { settingValue } = await import('../config.ts');
const { clearIntegration, loadSavedSettings, replaceLostSignIn, saveValues, setupIntegration, signInLost, signInUnreadable } = await import('../setup.ts');

/** A value sealed with a key this server doesn't have, as after restoring patchboard.db without secret.key. */
const foreign = { value: 'enc1:AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA==.AAAA', at: 1 };
type Stored = Record<string, { value: string; at: number }>;
const stored = () => kvGet<Stored>('integration-settings') ?? {};

test('sign-in saved with another key stops the server instead of starting open', () => {
  kvSet('integration-settings', { AUTH: foreign, PATCHBOARD_PASSWORD_HASH: foreign });
  loadSavedSettings();
  assert.equal(signInLost(), true);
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

test('saving something else keeps unreadable values exactly as they were, so the right key brings them back', () => {
  kvSet('integration-settings', { AUTH: foreign, PATCHBOARD_PASSWORD_HASH: foreign, HOOK_TOKEN: foreign, SONARR_KEY: foreign });
  loadSavedSettings();
  // What a person does in Settings while PATCHBOARD_PASSWORD stands in for the lost sign-in.
  saveValues({ RADARR_URL: 'http://radarr:7878' });
  saveValues({ POOL_WARN_PCT: '75' });
  clearIntegration(setupIntegration('radarr')!);
  const s = stored();
  for (const k of ['AUTH', 'PATCHBOARD_PASSWORD_HASH', 'HOOK_TOKEN', 'SONARR_KEY']) assert.deepEqual(s[k], foreign, `${k} kept as it was`);
  loadSavedSettings();
  assert.equal(signInLost(), true, 'taking the variable out still refuses to start');
  assert.match(signInUnreadable(false) ?? '', /won't start/);
});

test('an unreadable value goes only when it is set again or cleared on purpose', () => {
  kvSet('integration-settings', { SONARR_URL: foreign, SONARR_KEY: foreign });
  loadSavedSettings();
  saveValues({ SONARR_KEY: 'new' });
  assert.notDeepEqual(stored().SONARR_KEY, foreign, 'set again: the new value, sealed with this key');
  assert.deepEqual(stored().SONARR_URL, foreign);
  saveValues({ SONARR_URL: null });
  assert.equal('SONARR_URL' in stored(), false, 'cleared on purpose');
});

test('replacing a lost sign-in writes a readable password sign-in and keeps everything else', () => {
  kvSet('integration-settings', { AUTH: foreign, PATCHBOARD_PASSWORD_HASH: foreign, HOOK_TOKEN: foreign, SONARR_KEY: foreign });
  loadSavedSettings();
  replaceLostSignIn('scrypt$new', 'fresh-token');
  loadSavedSettings();
  assert.equal(signInLost(), false);
  assert.equal(signInUnreadable(false), null, 'starts with no variables, and sign-in stays on');
  const s = stored();
  for (const k of ['AUTH', 'PATCHBOARD_PASSWORD_HASH', 'HOOK_TOKEN']) assert.notDeepEqual(s[k], foreign, `${k} replaced`);
  assert.deepEqual(s.SONARR_KEY, foreign, 'other values wait to be set again');
});

test('replacing keeps a webhook token that still reads', () => {
  kvSet('integration-settings', { AUTH: foreign, PATCHBOARD_PASSWORD_HASH: foreign });
  saveValues({ HOOK_TOKEN: 'kept' });
  loadSavedSettings();
  replaceLostSignIn('scrypt$new', 'fresh-token');
  loadSavedSettings();
  assert.equal(settingValue('HOOK_TOKEN'), 'kept');
});
