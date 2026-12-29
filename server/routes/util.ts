// Helpers the route modules share.

import type { Context } from 'hono';
import { config } from '../config.ts';
import { type HeldLine, holdLine } from '../lines.ts';
import { accessNow, currentUser } from '../security.ts';

export const who = (c: Parameters<typeof currentUser>[0]) => currentUser(c) ?? '?';

// A container, or one on another Docker host: pihole@pi.
export const NAME = /^[\w.-]{1,128}(@[a-z0-9][a-z0-9-]{0,29})?$/;

/**
 * Settles when a streamed answer's client goes away. A stream announces
 * that once, to whoever is listening then, so a listener added after an
 * await can miss it and wait forever; this also settles at once if the
 * client is gone already, or when `ended` fires. Call it before the first
 * await.
 */
export function untilClosed(stream: { aborted: boolean; onAbort(fn: () => void): void }, ended?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (stream.aborted || ended?.aborted) return resolve();
    stream.onAbort(resolve);
    ended?.addEventListener('abort', () => resolve(), { once: true });
  });
}

/**
 * HEAD asks for the headers alone, and Hono answers it by running the GET
 * route: a stream opened that way would never be read or closed.
 */
export const headOnly = (c: Context): boolean => c.req.method === 'HEAD';

/**
 * Every streamed answer takes one of these before it starts and ends when
 * `signal` fires: whoever opened it signed out, or is no longer who they
 * were. Behind a proxy that signs people in it also fires within the hour,
 * so the proxy is asked again. Close it when the stream is over.
 */
export function openLine(c: Context): HeldLine {
  const who = accessNow(c);
  return holdLine(() => who !== null && accessNow(c) === who, config.auth.mode === 'forward' ? config.auth.forwardRecheckMs : 0);
}
