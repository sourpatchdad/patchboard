// Leaving: the session ends on the server, and nothing of the boards stays in
// this browser. Every sign-out goes through here (server/test/signout.test.ts).

import { dropDrafts } from './draft.ts';
import { sendOr } from './send.ts';

/** Signs this browser out and opens the sign-in page. Returns why it couldn't. */
export async function signOut(): Promise<string | null> {
  const failed = await sendOr('/api/logout', { act: true });
  if (failed) return failed;
  dropDrafts();
  location.assign('/');
  return null;
}
