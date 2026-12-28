// What the places outside the app say when Docker can't be read: the e-paper
// panel, the API and the weekly summary. "All quiet" there would describe
// containers nobody has looked at.

import type { SourceState } from '../shared/types.ts';

/** "Can't see Docker since 2:41 PM.", or null while it can be read. In the server's time zone, with the day once it isn't today. */
export function dockerBlind(docker: SourceState | undefined, now = Date.now(), clock24 = false): string | null {
  if (!docker || docker.ok !== false) return null;
  if (!docker.failingSince) return "Can't see Docker.";
  const at = new Date(docker.failingSince);
  const day = at.toDateString() === new Date(now).toDateString() ? {} : ({ weekday: 'short' } as const);
  return `Can't see Docker since ${at.toLocaleString('en-US', { ...day, hour: 'numeric', minute: '2-digit', hour12: !clock24 }).replace(/\u202f/g, ' ')}.`;
}
