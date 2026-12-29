// How each container has been: a state for every day, for the square grids,
// and one container's last 30 days in full for its own page. Both are read from
// the state changes the hub records. Days before Patchboard started watching
// are "none", so a new install doesn't claim a perfect month, and time while it
// was off, or couldn't reach Docker, is nobody's to vouch for.

import type { Container, ContainerHistory, DayState, HistoryEntry, HistoryState, UptimeData } from '../shared/types.ts';
import { changesFor, kvGet, stateChangesSince } from './db.ts';
import type { Span } from './meant.ts';
import { LOOP_DETAIL } from './transitions.ts';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
/** Shorter blips (a recreate during an update) don't mark the day. */
const GRACE = 5 * MIN;

type S = 'running' | 'stopped' | 'unhealthy';
type Change = { at: number; kind: string; detail?: string };

const after: Record<string, S> = {
  'container.stopped': 'stopped',
  'container.started': 'running',
  'container.unhealthy': 'unhealthy',
  'container.recovered': 'running',
};
const before: Record<string, S> = {
  'container.stopped': 'running',
  'container.started': 'stopped',
  'container.unhealthy': 'running',
  'container.recovered': 'unhealthy',
};

function localMidnight(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Local midnight of the last `days` days, oldest first. */
function daysTo(now: number, days: number): number[] {
  const today = localMidnight(now);
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(today);
    d.setDate(d.getDate() - (days - 1 - i));
    return d.getTime();
  });
}

/** One stretch in one state. `detail` is what Docker said as it began. */
interface Stretch {
  from: number;
  to: number;
  state: HistoryState;
  detail?: string;
}

/** What shapes one container's line, apart from its own changes. */
interface Around {
  start: number;
  now: number;
  /** When Patchboard started watching. */
  since: number;
  /** Stopped on purpose (server/meant.ts). */
  meant: Span[];
  /** Nobody looked (server/watched.ts). */
  gaps: Span[];
  /** A stop seen but not settled yet: still a stop from that moment, not a stop for all time. */
  unsettled?: { at: number };
}

/** The container's state from `start` to `now`, without holes. */
function stretches(c: Container, changes: Change[], prior: Change | undefined, a: Around): Stretch[] {
  const list = [...changes];
  if (c.state !== 'running' && a.unsettled && !list.some((e) => e.at >= a.unsettled!.at) && !(prior && prior.at >= a.unsettled.at)) {
    // From before the window, it decides how the window opens.
    if (a.unsettled.at < a.start) list.unshift({ at: a.unsettled.at, kind: 'container.stopped' });
    else list.push({ at: a.unsettled.at, kind: 'container.stopped' });
  }
  const current: S = c.state !== 'running' ? 'stopped' : c.health === 'unhealthy' ? 'unhealthy' : 'running';
  // State at the start of the window: the last event before it, else what
  // the first event in the window implies, else the current state.
  const opening = list[0] && list[0].at < a.start ? list[0] : prior;
  const inside = list.filter((e) => e.at >= a.start);
  let state: S = opening ? after[opening.kind] : inside[0] ? before[inside[0].kind] : current;
  let detail = opening?.detail;
  let from = a.start;
  const raw: { from: number; to: number; s: S; detail?: string }[] = [];
  for (const e of inside) {
    raw.push({ from, to: e.at, s: state, detail });
    state = after[e.kind];
    detail = e.detail;
    from = e.at;
  }
  raw.push({ from, to: a.now, s: state, detail });

  // What was on top of that: nobody looking beats everything, and a stop that was meant isn't down.
  const inSpan = (spans: Span[], t: number) => spans.some(([x, y = a.now]) => t >= x && t < y);
  const edges = [a.since, ...[...a.meant, ...a.gaps].flatMap(([x, y]) => (y === undefined ? [x] : [x, y]))].filter((t) => t > a.start && t < a.now).sort((x, y) => x - y);
  const out: Stretch[] = [];
  for (const r of raw) {
    let lo = r.from;
    for (const hi of [...edges.filter((t) => t > r.from && t < r.to), r.to]) {
      if (hi <= lo) continue;
      const is: HistoryState =
        lo < a.since || inSpan(a.gaps, lo) ? 'unwatched'
        : r.s === 'running' ? 'up'
        : r.s === 'unhealthy' ? 'sick'
        : inSpan(a.meant, lo) ? 'meant'
        : r.detail === LOOP_DETAIL ? 'looping'
        : 'down';
      const last = out.at(-1);
      // Seen stopped a moment before it was known to be meant: one stop, meant from the start.
      if (is === 'meant' && last?.state === 'down' && last.to === lo && last.from === r.from && lo - last.from < GRACE) last.state = 'meant';
      // The same stop, cut in two by an edge that changed nothing. Two stops in a row stay two.
      if (last && last.to === lo && last.state === is && (is === 'unwatched' || lo !== r.from)) last.to = hi;
      else out.push({ from: lo, to: hi, state: is, ...(is === 'unwatched' || is === 'up' || r.detail === undefined ? {} : { detail: r.detail }) });
      lo = hi;
    }
  }
  return out;
}

/** One day's state: the worst thing that lasted, then what can't be vouched for. */
function dayOf(line: Stretch[], start: number, end: number, since: number, scheduled: boolean): DayState {
  if (end <= Math.max(start, since)) return 'none';
  const t: Record<HistoryState, number> = { up: 0, sick: 0, down: 0, looping: 0, meant: 0, unwatched: 0 };
  for (const s of line) t[s.state] += Math.max(0, Math.min(s.to, end) - Math.max(s.from, start, since));
  const seen = t.up + t.sick + t.down + t.looping + t.meant;
  if (t.unwatched >= GRACE && seen < GRACE) return 'none';
  // A job that runs on a schedule is stopped most of the day, and that is what it should be.
  if (!scheduled) {
    if (t.down + t.looping >= GRACE) return 'down';
    if (t.sick >= GRACE) return 'warn';
  }
  if (t.unwatched >= GRACE) return 'part';
  return !scheduled && t.meant >= GRACE && t.up + t.sick < GRACE ? 'off' : 'up';
}

export function uptimeDays(containers: Container[], days: number, expectStopped: ReadonlySet<string>, now = Date.now(), meant: Record<string, Span[]> = {}, gapsOf: (host?: string) => Span[] = () => []): UptimeData {
  const starts = daysTo(now, days);
  const since = kvGet<number>('tracking-since') ?? now;
  // Only state changes shape the timeline; recorded actions ("restart")
  // don't. What came before the window matters only as each container's
  // last change, so only that is read.
  const { from, lastBefore } = stateChangesSince(starts[0]);
  const bySubject = new Map<string, Change[]>();
  for (const e of from) {
    const list = bySubject.get(e.subject);
    if (list) list.push(e);
    else bySubject.set(e.subject, [e]);
  }
  const priorOf = new Map(lastBefore.map((e) => [e.subject, e]));
  const pending = kvGet<{ pending?: Record<string, { at: number }> }>('container-track')?.pending ?? {};
  const out: Record<string, DayState[]> = {};
  for (const c of containers) {
    const line = stretches(c, bySubject.get(c.name) ?? [], priorOf.get(c.name), { start: starts[0], now, since, meant: meant[c.name] ?? [], gaps: gapsOf(c.host), unsettled: pending[c.name] });
    out[c.name] = starts.map((start) => dayOf(line, start, Math.min(start + DAY, now), since, expectStopped.has(c.name)));
  }
  return { days: starts, since, containers: out };
}

/**
 * One container's last 30 days, whole: each day's state, and everything that
 * happened, newest first, with how long it lasted.
 */
export function containerHistory(c: Container, scheduled: boolean, now = Date.now(), meant: Span[] = [], gaps: Span[] = [], days = 30): ContainerHistory {
  const starts = daysTo(now, days);
  const since = kvGet<number>('tracking-since') ?? now;
  const { from, before: prior } = changesFor(c.name, starts[0]);
  const track = kvGet<{ pending?: Record<string, { at: number }> }>('container-track');
  const states = from.filter((e) => e.kind in after);
  const line = stretches(c, states, prior, { start: starts[0], now, since, meant, gaps, unsettled: track?.pending?.[c.name] });
  const entries: HistoryEntry[] = [];
  line.forEach((s, i) => {
    // The time before the first look isn't an event, and running is what's left when nothing else was.
    if (s.state === 'up' || s.to <= since) return;
    // A scheduled job's rest isn't news.
    if (scheduled && s.state !== 'unwatched' && s.state !== 'sick') return;
    entries.push({
      at: s.from,
      ...(s.to < now ? { to: s.to } : {}),
      what: s.state,
      ...(s.detail ? { detail: s.detail } : {}),
      // It was like this when the first day began, or on the far side of a time nobody looked: not when it happened.
      ...(s.from <= starts[0] || line[i - 1]?.state === 'unwatched' ? { already: true } : {}),
    });
  });
  // A stop or start asked for here is one piece of news with what it caused.
  for (const e of from) {
    if (e.kind === 'container.restarted') entries.push({ at: e.at, what: 'restarted', ...(e.detail ? { detail: e.detail } : {}) });
    if (e.kind !== 'container.action') continue;
    const soon = (t?: number) => t !== undefined && t >= e.at && t - e.at < GRACE;
    const caused = entries.find((x) => (e.detail === 'stop' ? ['down', 'meant'].includes(x.what) && soon(x.at) : e.detail === 'start' && ['down', 'meant', 'looping'].includes(x.what) && soon(x.to)));
    if (caused) caused[e.detail === 'stop' ? 'byHand' : 'endedByHand'] = true;
    else entries.push({ at: e.at, what: 'asked', ...(e.detail ? { detail: e.detail } : {}) });
  }
  entries.sort((a, b) => b.at - a.at);
  return { days: starts, states: starts.map((start, i) => dayOf(line, start, Math.min(starts[i + 1] ?? now, now), since, scheduled)), since, now, entries };
}
