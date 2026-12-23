// The streamed answers open right now: live updates, logs, the Monitor feed,
// an update's progress and camera pictures. Sign-in is checked when one
// opens, and it can then stay open for days, so each is asked about again
// whenever access changes (a sign-out, a new password, a household device
// removed) and every half minute, for a session that runs out by itself.
//
// Behind a proxy that signs people in (AUTH=forward) only the proxy knows
// whether someone still may, and it is asked once, when a stream opens. So a
// stream there has a longest life: the page is told to open a new one, which
// goes past the proxy, and the old one ends whether it did or not.

interface Line {
  /** Whether whoever opened it may still have it. */
  allowed: () => boolean;
  end: AbortController;
  /** The timers of a stream with a longest life. */
  timers: ReturnType<typeof setTimeout>[];
}

export interface HeldLine {
  /** Fires when the stream has to end. */
  signal: AbortSignal;
  /** Call it when the stream is over. */
  close: () => void;
  /** For a stream whose page can open the next before this one ends: called at a random point well before that. */
  onRenew: (ask: () => void) => void;
}

const RECHECK_MS = 30_000;
const open = new Set<Line>();
let timer: ReturnType<typeof setInterval> | undefined;

/**
 * Hold a stream open for as long as `allowed` says so, and no longer than
 * `longest` milliseconds when it's above 0. Each stream's moments are its
 * own, so screens that all connected together don't come back together.
 */
export function holdLine(allowed: () => boolean, longest = 0): HeldLine {
  const line: Line = { allowed, end: new AbortController(), timers: [] };
  const after = (ms: number, fn: () => void) => line.timers.push(setTimeout(fn, ms).unref());
  if (longest > 0) after(longest * (0.8 + Math.random() * 0.2), () => drop(line));
  open.add(line);
  timer ??= setInterval(recheckLines, RECHECK_MS).unref();
  return {
    signal: line.end.signal,
    onRenew: (ask) => {
      if (longest > 0) after(longest * (0.4 + Math.random() * 0.35), ask);
    },
    close: () => {
      open.delete(line);
      line.timers.forEach(clearTimeout);
      if (!open.size) {
        clearInterval(timer);
        timer = undefined;
      }
    },
  };
}

function drop(line: Line): void {
  open.delete(line);
  line.timers.forEach(clearTimeout);
  line.end.abort();
}

/** Ends every stream whose opener lost access. Call it after anything that takes access away. */
export function recheckLines(): void {
  for (const line of [...open]) if (!line.allowed()) drop(line);
}

/** For tests: how many are held. */
export const openLines = (): number => open.size;
