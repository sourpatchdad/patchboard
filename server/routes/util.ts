// Helpers the route modules share.

import { currentUser } from '../security.ts';

export const who = (c: Parameters<typeof currentUser>[0]) => currentUser(c) ?? '?';

// A container, or one on another Docker host: pihole@pi.
export const NAME = /^[\w.-]{1,128}(@[a-z0-9][a-z0-9-]{0,29})?$/;

/**
 * Settles when a streamed answer's client goes away. A stream announces
 * that once, to whoever is listening then, so a listener added after an
 * await can miss it and wait forever; this also settles at once if the
 * client is gone already. Call it before the first await.
 */
export function untilClosed(stream: { aborted: boolean; onAbort(fn: () => void): void }): Promise<void> {
  return new Promise((resolve) => {
    if (stream.aborted) return resolve();
    stream.onAbort(resolve);
  });
}
