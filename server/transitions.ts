// Container state changes, settled. Updating or restarting a container stops
// it for a few seconds; that isn't an outage. A stop is held for two minutes:
// if the container is running again by then it becomes one "restarted" event
// ("updated" when its image changed), and only a stop that lasts becomes
// "stopped", dated from when it began. A crash loop is reported without the wait, and
// is one stop and one start however often it restarts (crashes.ts).
// A failing health check is held the same way, for three minutes: a check
// that fails once under load and passes again leaves no line at all.

import type { ChangeEvent, Container } from '../shared/types.ts';
import { type Crash, follow, type Loop } from './crashes.ts';

export const STOP_GRACE_MS = 2 * 60_000;
export const HEALTH_GRACE_MS = 3 * 60_000;

/** What the stop that opens a crash loop says, so its history can tell a loop from a stop. */
export const LOOP_DETAIL = 'Keeps restarting';

export type Seen = 'running' | 'stopped' | 'unhealthy';

export interface Track {
  /** Last state per container. */
  states: Record<string, Seen>;
  /** Last image id per container, kept while a container is briefly gone. */
  images: Record<string, string>;
  /** Stops not yet reported: when they began and Docker's status line. */
  pending: Record<string, { at: number; status: string }>;
  /** Failing health checks not yet reported: when they began and Docker's status line. */
  sick?: Record<string, { at: number; status: string }>;
  /** Containers that crashed lately, or keep crashing. Older versions leave it alone. */
  loops?: Record<string, Loop>;
}

export interface Event {
  kind: ChangeEvent['kind'];
  subject: string;
  detail?: string;
  at: number;
}

export const emptyTrack = (): Track => ({ states: {}, images: {}, pending: {}, sick: {}, loops: {} });

/**
 * The events this poll settles, and the state to keep for the next one.
 * `crashes`: who died since the last one, from Docker's events. `heard` says
 * whose events those are: for any other container only the polls tell, and
 * `asked` names the ones someone just restarted.
 */
export function settle(prev: Track, containers: Container[], now: number, crashes: Crash[] = [], heard: (c: Container) => boolean = () => true, asked: (name: string) => boolean = () => false): { track: Track; events: Event[] } {
  const events: Event[] = [];
  const states: Record<string, Seen> = {};
  const images = { ...prev.images };
  const pending = { ...prev.pending };
  const sick = { ...(prev.sick ?? {}) };
  const loops: Record<string, Loop> = {};

  for (const c of containers) {
    // "Created" is the moment between compose making a container and starting
    // it, every recreate passes through it. It isn't a stop: keep what we knew.
    if (c.state === 'created') {
      if (prev.states[c.name] !== undefined) states[c.name] = prev.states[c.name];
      if (prev.loops?.[c.name]) loops[c.name] = prev.loops[c.name];
      continue;
    }
    const state: Seen = c.state === 'running' ? (c.health === 'unhealthy' ? 'unhealthy' : 'running') : 'stopped';
    states[c.name] = state;
    const before = prev.states[c.name];
    const imageChanged = !!c.imageId && !!images[c.name] && images[c.name] !== c.imageId;
    if (c.imageId) images[c.name] = c.imageId;

    const { loop, began, ended } = follow(prev.loops?.[c.name], c, heard(c) ? crashes.filter((x) => x.name === c.name).map((x) => x.at) : null, now, imageChanged || asked(c.name));
    if (loop) loops[c.name] = loop;
    if (loop?.open !== undefined) {
      // One stop as it begins, and nothing for each restart after that.
      if (began && (before !== 'stopped' || pending[c.name])) events.push({ kind: 'container.stopped', subject: c.name, detail: LOOP_DETAIL, at: Math.max(loop.open, pending[c.name]?.at ?? 0) });
      states[c.name] = 'stopped';
      delete pending[c.name];
      delete sick[c.name];
      continue;
    }
    // Over: it ran for long enough, or it is simply down now.
    if (ended && state === 'stopped') continue;

    if (state === 'stopped') {
      if (before !== undefined && before !== 'stopped') {
        pending[c.name] = { at: now, status: c.status };
      }
      continue;
    }

    // Running (or unhealthy) again.
    const held = pending[c.name];
    if (held) {
      delete pending[c.name];
      events.push({ kind: 'container.restarted', subject: c.name, detail: imageChanged ? 'updated' : 'restarted', at: now });
      if (state === 'unhealthy') sick[c.name] = { at: now, status: c.status };
      continue;
    }
    if (before === undefined) {
      // Back after being recreated (we knew its image): one line, updated when
      // the image changed. Brand new containers say nothing.
      if (prev.images[c.name]) events.push({ kind: 'container.restarted', subject: c.name, detail: imageChanged ? 'updated' : 'restarted', at: now });
      continue;
    }
    if (before === state) continue;
    if (before === 'stopped') events.push({ kind: 'container.started', subject: c.name, detail: c.status, at: now });
    if (state === 'unhealthy') sick[c.name] = { at: now, status: c.status };
    else if (before === 'unhealthy') {
      // Passing again: a blip still being held leaves nothing; one already
      // reported gets its "recovered".
      if (sick[c.name]) delete sick[c.name];
      else events.push({ kind: 'container.recovered', subject: c.name, at: now });
    }
  }

  // Health checks still failing after the grace: report them, dated from when they began.
  for (const [name, held] of Object.entries(sick)) {
    if (states[name] !== 'unhealthy') delete sick[name];
    else if (now - held.at >= HEALTH_GRACE_MS) {
      events.push({ kind: 'container.unhealthy', subject: name, detail: held.status, at: held.at });
      delete sick[name];
    }
  }

  // Stops that lasted: report them, dated from when they began.
  for (const [name, held] of Object.entries(pending)) {
    const gone = !(name in states);
    if (now - held.at >= STOP_GRACE_MS) {
      if (!gone) events.push({ kind: 'container.stopped', subject: name, detail: held.status, at: held.at });
      delete pending[name];
    }
  }
  // Gone for a moment, as during an update: what it did before still counts.
  for (const [name, l] of Object.entries(prev.loops ?? {})) if (!(name in loops) && !containers.some((c) => c.name === name) && now - Math.max(l.open ?? 0, ...l.crashes) < STOP_GRACE_MS) loops[name] = l;
  return { track: { states, images, pending, sick, loops }, events };
}

/** Crashing again and again right now. */
export const looping = (t: Track | null | undefined): string[] => Object.entries(t?.loops ?? {}).filter(([, l]) => l.open !== undefined).map(([name]) => name);

/** A health check that started failing moments ago, still inside its grace. */
export const sickening = (t: Track | undefined, name: string): boolean => !!t?.sick?.[name];

/** A container stopped moments ago, still inside the grace window. */
export const settling = (t: Track, name: string, now: number): boolean => !!t.pending[name] && now - t.pending[name].at < STOP_GRACE_MS;
