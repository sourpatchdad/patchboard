// A container that keeps crashing, as one thing that begins and ends. Docker
// restarts it within a second, so its state at each poll says little: what
// counts is how often it died. Three times in 30 minutes, or seen waiting for
// its next restart, and the loop is on. Five minutes of running without a
// break, or of staying down, and it is over.

import type { Container } from '../shared/types.ts';

export const LOOP_CRASHES = 3;
export const LOOP_WINDOW_MS = 30 * 60_000;
export const LOOP_CALM_MS = 5 * 60_000;
/** A kill this long before a stop is what stopped it. Docker allows a container minutes to end by itself. */
const KILL_MS = 5 * 60_000;

export interface Loop {
  /** When it crashed, in the last 30 minutes. */
  crashes: number[];
  /** Since when it keeps restarting. Missing: not enough crashes yet. */
  open?: number;
  /** Running without a break since, or stopped since. */
  up?: number;
  off?: number;
  /** How long Docker said it had been up at the last look, in seconds. */
  age?: number;
}

export interface Crash {
  name: string;
  at: number;
}

/** What Docker's event stream tells: a container that died without being asked to. */
export class CrashLog {
  private kills = new Map<string, number>();
  private seen: Crash[] = [];

  hear(e: { action: string; name: string; exitCode?: string }, now = Date.now()): void {
    // Any stop or restart by hand, by Compose or by an update sends a kill first.
    if (e.action === 'kill') this.kills.set(e.name, now);
    else if (e.action === 'start') this.kills.delete(e.name);
    // Ending with 0 is finishing: something may run it on a schedule.
    else if (e.action === 'die' && e.exitCode !== '0' && now - (this.kills.get(e.name) ?? 0) > KILL_MS) this.seen.push({ name: e.name, at: now });
  }

  take(): Crash[] {
    return this.seen.splice(0);
  }
}

const UNIT: Record<string, number> = { second: 1, minute: 60, hour: 3600, day: 86_400, week: 604_800, month: 2_592_000, year: 31_536_000 };
/** "Up 3 minutes (healthy)" is 180. Undefined when it isn't up. */
export function upSeconds(status: string): number | undefined {
  const m = /^Up (?:(\d+)|About an?|Less than a) (second|minute|hour|day|week|month|year)/i.exec(status);
  return m ? (/^Up Less/i.test(status) ? 0 : Number(m[1] ?? 1) * UNIT[m[2].toLowerCase()]) : undefined;
}

/**
 * One container at one look. `crashes`: when it died since the last one, from
 * Docker's events. Without those (another host), pass null: an "Up" time that
 * went backward is then a crash, unless `asked`, for a restart that was meant.
 */
export function follow(prev: Loop | undefined, c: Pick<Container, 'state' | 'status'>, crashes: number[] | null, now: number, asked = false): { loop?: Loop; began?: boolean; ended?: boolean } {
  const age = c.state === 'running' ? upSeconds(c.status) : undefined;
  const guessed = crashes === null && !asked && c.state === 'running' && prev?.age !== undefined && age !== undefined && age < prev.age;
  const fresh = crashes ?? (guessed ? [now] : []);
  const list = [...(prev?.crashes ?? []), ...fresh].filter((t) => now - t < LOOP_WINDOW_MS).slice(-500);
  const steady = fresh.length === 0;
  const up = c.state === 'running' ? (steady && prev?.up !== undefined ? prev.up : now) : undefined;
  const off = c.state !== 'running' && c.state !== 'restarting' && c.state !== 'created' ? (steady && prev?.off !== undefined ? prev.off : now) : undefined;
  const calm = (up !== undefined && now - up >= LOOP_CALM_MS) || (off !== undefined && now - off >= LOOP_CALM_MS);
  // Only what a later look needs. Its age is kept as last seen, so one caught between two runs still counts.
  const rest = crashes === null ? { age: age ?? prev?.age } : {};
  if (prev?.open !== undefined && calm) return { ended: true, ...(rest.age === undefined ? {} : { loop: { crashes: [], ...rest } }) };
  const open = prev?.open ?? (c.state === 'restarting' || list.length >= LOOP_CRASHES ? (list[0] ?? now) : undefined);
  if (open === undefined && !list.length && rest.age === undefined) return {};
  return {
    loop: { crashes: list, ...(open === undefined ? {} : { open }), ...(up === undefined ? {} : { up }), ...(off === undefined ? {} : { off }), ...(rest.age === undefined ? {} : rest) },
    ...(prev?.open === undefined && open !== undefined ? { began: true } : {}),
  };
}
