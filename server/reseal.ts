// What the server seals again at each start, after the sign-in check has
// passed (index.ts) and before anything else runs. A value saved in plain
// text by an older Patchboard, or sealed with a secret.key that
// PATCHBOARD_SECRET_KEY has since replaced, is sealed with the key in use.
//
// Each store is one row, written whole, so a start cut off part way leaves
// that row as it was or as it will be, and the next start carries on. A
// value no key opens is kept as it is, so putting the right key back still
// brings it back. Logs name stores and saved keys, never values.

import { resealSecrets } from './secrets.ts';
import { resealSettings } from './setup.ts';
import { resealTraktTokens } from './trakt-auth.ts';

/** Seal again whatever wants it. Safe to run on every start. */
export function resealAtStart(): void {
  if (resealSettings()) console.log('settings: sealed saved settings with the current key');
  const keys = resealSecrets();
  if (keys.sealed) console.log(`keys: sealed ${keys.sealed} saved ${keys.sealed === 1 ? 'key' : 'keys'} with the current key`);
  if (keys.unreadable.length) console.warn(`keys: ${keys.unreadable.join(', ')} can't be read with this secret key; put the key back, or save them again in Settings`);
  const trakt = resealTraktTokens();
  if (trakt === 'sealed') console.log('trakt: sealed the saved sign-in with the current key');
  if (trakt === 'unreadable') console.warn("trakt: the saved sign-in can't be read with this secret key; put the key back, or connect Trakt again");
}
