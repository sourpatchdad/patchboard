// Is this container down, or stopped on purpose? One answer for alerts, every
// page, the API and the health strips. When nobody said it was meant, it's down.

import type { Catalog, Container } from './types.ts';

/** Why a stop is meant: ignored by hand, stopped from Patchboard, or a job that runs on a schedule. */
export type Why = 'ignored' | 'parked' | 'scheduled';
/** `created` is the moment between making a container and starting it. */
export type Standing = 'running' | 'created' | 'down' | Why;

export type Purposes = Record<Why, ReadonlySet<string>>;

export function purposes(catalog: Catalog | undefined, ignored: Iterable<string> = [], parked: Iterable<string> = []): Purposes {
  const jobs = (catalog?.groups ?? []).flatMap((g) => g.services.filter((s) => s.expectStopped && s.container).map((s) => s.container!));
  return { ignored: new Set(ignored), parked: new Set(parked), scheduled: new Set(jobs) };
}

export function standing(c: Pick<Container, 'name' | 'state'>, p: Purposes): Standing {
  if (c.state === 'running' || c.state === 'created') return c.state;
  if (p.ignored.has(c.name)) return 'ignored';
  if (p.scheduled.has(c.name)) return 'scheduled';
  // Stopped from here, yet trying to start: someone started it since, and it fails.
  if (p.parked.has(c.name) && c.state !== 'restarting') return 'parked';
  return 'down';
}

/** Stopped, and meant to be. */
export const isMeant = (s: Standing): s is Why => s === 'ignored' || s === 'parked' || s === 'scheduled';

/** How many run, of those that should, and how many are stopped on purpose. */
export function tally(list: Container[], p: Purposes): { running: number; of: number; meant: number } {
  const all = list.map((c) => standing(c, p));
  const meant = all.filter(isMeant).length;
  return { running: all.filter((s) => s === 'running').length, of: list.length - meant, meant };
}
