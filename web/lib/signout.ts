// Leaving: the session ends on the server, and nothing of the boards stays in
// this browser. Every sign-out goes through here (server/test/signout.test.ts).

import { dropDrafts } from './draft.ts';
import { sendOr } from './send.ts';

/** What was opened from Jump to, the menu's pages, and each car's angle, which is kept under its VIN. */
function forget(): void {
  try {
    for (const key of Object.keys(localStorage)) if (key === 'pb-jump-recent' || key === 'pb-pages' || key.startsWith('pb-car-view:')) localStorage.removeItem(key);
  } catch {}
}

/** Signs this browser out and opens the sign-in page. Returns why it couldn't. */
export async function signOut(): Promise<string | null> {
  const failed = await sendOr('/api/logout', { act: true });
  if (failed) return failed;
  dropDrafts();
  forget();
  location.assign('/');
  return null;
}
