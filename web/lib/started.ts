// What a press of Start came to. Docker takes the request at once, and an app
// that can't run is gone again a few seconds later. So "running" is said only
// once it has stayed up for a moment, and "stopped" as soon as it has.

import { HOLD_MS } from '../../shared/stopped.ts';
import type { Container } from '../../shared/types.ts';

export type Came = 'starting' | 'running' | 'stopped';

export interface Try {
  /** When it had last stopped, going by Docker's words at the press. The server's clock. */
  before: number;
  /** Running since, and last seen running. The server's clock too: hearing nothing for a while is no proof that it still runs. */
  up?: number;
  seen?: number;
  /** It ran, or tried to, and is down again. */
  down?: boolean;
}

type Seen = Pick<Container, 'state' | 'status'> | undefined;

const seconds = (n: string | undefined) => (n === undefined ? 0 : Number(n));
/** "Exited (2) 3 seconds ago": when that was. Only a stop within the last minute says it this closely. */
function stoppedAt(c: Seen, at: number): number | undefined {
  const m = /^(?:Exited|Restarting) \(\d+\) (?:Less than a|(\d+)) seconds? ago/i.exec(c?.status ?? '');
  return m ? at - seconds(m[1]) * 1000 : undefined;
}

/** Start was pressed on this container. `at`: when the server last asked Docker. */
export const begin = (c: Seen, at: number): Try => ({ before: stoppedAt(c, at) ?? at - 60_000 });

/** Docker was asked again, at `at`. */
export function look(t: Try, c: Seen, at: number): Try {
  if (!c || c.state === 'created') return { before: t.before };
  if (c.state === 'running') {
    const m = /^Up (?:Less than a|(\d+)) seconds?/i.exec(c.status);
    // Past the first minute Docker counts in longer words.
    const since = m ? at - seconds(m[1]) * 1000 : /^Up \S/i.test(c.status) ? at - 60_000 : at;
    // Younger than it was: it stopped and Docker started it again, so the wait begins again.
    const up = t.up === undefined || (m && since > t.up + 2000) ? since : Math.min(t.up, since);
    return { before: t.before, up, seen: at };
  }
  const stopped = stoppedAt(c, at);
  // Docker counts in whole seconds, so the same stop can look a second newer.
  const again = t.up !== undefined || (stopped !== undefined && stopped > t.before + 2000);
  return again || t.down ? { before: t.before, down: true } : t;
}

export const cameTo = (t: Try): Came => (t.down ? 'stopped' : t.up !== undefined && t.seen! - t.up >= HOLD_MS ? 'running' : 'starting');
