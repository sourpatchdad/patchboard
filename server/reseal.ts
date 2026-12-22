// What the server seals again at each start, after the sign-in check has
// passed (index.ts) and before anything else runs. A value saved in plain
// text by an older Patchboard, or sealed with a secret.key that
// PATCHBOARD_SECRET_KEY has since replaced, is sealed with the key in use.
//
// Each store is one row, written whole, so a start cut off part way leaves
// that row as it was or as it will be, and the next start carries on. A
// value no key opens is kept as it is, so putting the right key back still
// brings it back. Logs name stores, never values.

import { resealSettings } from './setup.ts';

/** Seal again whatever wants it. Safe to run on every start. */
export function resealAtStart(): void {
  if (resealSettings()) console.log('settings: sealed saved settings with the current key');
}
