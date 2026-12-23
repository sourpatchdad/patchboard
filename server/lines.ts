// The streamed answers open right now: live updates, logs, the Monitor feed,
// an update's progress and camera pictures. Sign-in is checked when one
// opens, and it can then stay open for days, so each is asked about again
// whenever access changes (a sign-out, a new password, a household device
// removed) and every half minute, for a session that runs out by itself.

interface Line {
  /** Whether whoever opened it may still have it. */
  allowed: () => boolean;
  end: AbortController;
}

const RECHECK_MS = 30_000;
const open = new Set<Line>();
let timer: ReturnType<typeof setInterval> | undefined;

/** Hold a stream open for as long as `allowed` says so. `signal` fires when it no longer does; `close` when the stream is over. */
export function holdLine(allowed: () => boolean): { signal: AbortSignal; close: () => void } {
  const line: Line = { allowed, end: new AbortController() };
  open.add(line);
  timer ??= setInterval(recheckLines, RECHECK_MS).unref();
  return {
    signal: line.end.signal,
    close: () => {
      open.delete(line);
      if (!open.size) {
        clearInterval(timer);
        timer = undefined;
      }
    },
  };
}

/** Ends every stream whose opener lost access. Call it after anything that takes access away. */
export function recheckLines(): void {
  for (const line of [...open]) {
    if (line.allowed()) continue;
    open.delete(line);
    line.end.abort();
  }
}

/** For tests: how many are held. */
export const openLines = (): number => open.size;
