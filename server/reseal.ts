// What the server seals again at each start, after the sign-in check has
// passed (index.ts) and before anything else runs. A value saved in plain
// text by an older Patchboard, or sealed with a secret.key that
// PATCHBOARD_SECRET_KEY has since replaced, is sealed with the key in use.
//
// Each store is one row, written whole, so a start cut off part way leaves
// that row as it was or as it will be, and the next start carries on. While
// any value no key opens is there, nothing is sealed at all (server/vault.ts),
// so putting the right key back still brings every value back. Logs name
// stores and saved keys, never values.

import { envValue } from './config.ts';
import { resealSecrets, storedSecretValues, unreadableSecrets } from './secrets.ts';
import { resealSettings, storedSettingValues, unreadableSettings } from './setup.ts';
import { resealTraktTokens, storedTraktValues, traktUnreadable } from './trakt-auth.ts';
import { holdSealing, keepKeyFile, openedBy } from './vault.ts';

/**
 * PATCHBOARD_SECRET_KEY set, saved values sealed, none of them opening with
 * it, and secret.key opening some: a new key, or a mistyped one. Saved
 * values move to it only when CHANGE_SECRET_KEY=1 asks; otherwise secret.key
 * stays in use and nothing changes, so correcting the variable is enough.
 * Once any saved value opens with the variable, it is the key in use, and a
 * change cut off part way finishes on the next start.
 */
function chooseKey(): void {
  if (!envValue('PATCHBOARD_SECRET_KEY')?.trim()) return;
  const by = [...storedSettingValues(), ...storedSecretValues(), ...storedTraktValues()].map(openedBy);
  if (by.includes('current') || !by.includes('old')) return;
  if (envValue('CHANGE_SECRET_KEY') === '1') {
    console.log('vault: moving saved values to PATCHBOARD_SECRET_KEY, as CHANGE_SECRET_KEY asks; keep secret.key until the log says they are all moved');
    return;
  }
  keepKeyFile();
  console.warn("vault: PATCHBOARD_SECRET_KEY opens none of the saved values, and secret.key does, so Patchboard keeps using secret.key and changes nothing. Check the variable for a typo. To move saved values to the new key, set CHANGE_SECRET_KEY=1 for one start.");
}

/** Seal again whatever wants it. Safe to run on every start. */
export function resealAtStart(): void {
  chooseKey();
  // A value sealed with a key Patchboard doesn't have means the right key may
  // still come back. Sealing anything now would write a new secret.key that
  // the original, put back, can't replace, so nothing is sealed until then.
  const settings = unreadableSettings();
  const keys = unreadableSecrets();
  const trakt = traktUnreadable();
  if (settings.length || keys.length || trakt) {
    holdSealing();
    if (keys.length) console.warn(`keys: ${keys.join(', ')} can't be read with this secret key; put the key back, or save them again in Settings`);
    if (trakt) console.warn("trakt: the saved sign-in can't be read with this secret key; put the key back, or connect Trakt again");
    console.warn('vault: some saved values need the secret key they were saved with, so nothing else is encrypted again until that key is back, or until those values are saved again or removed in Settings');
    return;
  }
  if (resealSettings()) console.log('settings: sealed saved settings with the current key');
  const sealed = resealSecrets().sealed;
  if (sealed) console.log(`keys: sealed ${sealed} saved ${sealed === 1 ? 'key' : 'keys'} with the current key`);
  if (resealTraktTokens() === 'sealed') console.log('trakt: sealed the saved sign-in with the current key');
  if (envValue('CHANGE_SECRET_KEY') === '1') {
    if (envValue('PATCHBOARD_SECRET_KEY')?.trim()) console.log('vault: every saved value opens with PATCHBOARD_SECRET_KEY now. Take CHANGE_SECRET_KEY out; secret.key can go once you have a backup.');
    else console.warn('vault: CHANGE_SECRET_KEY moves saved values to PATCHBOARD_SECRET_KEY, and that is not set, so nothing moved. Take CHANGE_SECRET_KEY out.');
  }
}
