// The page's live line to the server (/api/events), kept open across a
// dropped network, a server restart, a proxy's error page, and a tablet
// that slept. One EventSource at a time, and one timer of each kind.
//
// When the line fails, it is closed and opened again after a wait that
// starts at 2 seconds and doubles to a minute, with some randomness so a
// house full of walls doesn't come back in step. Before opening again it
// asks /api/session whether the server is there and still lets this page
// in; if sign-in is needed, it stops and lets the page say so. The server
// sends a ping every 25 seconds, so a line silent for 70 seconds is taken
// as dead even when the browser hasn't noticed. Coming back online, or to
// the front after a while away, tries at once. The wait starts over only
// once a word gets through, not when the line opens: a proxy that holds the
// stream back lets it open and then starves it, and that should wait longer
// each time like any other failure.
//
// Pure, with its browser parts passed in, so server/test can run it.

/** The parts of EventSource this uses. */
export interface LineLike {
  readonly readyState: number;
  onopen: ((e: Event) => void) | null;
  onerror: ((e: Event) => void) | null;
  onmessage: ((e: MessageEvent) => void) | null;
  addEventListener(type: string, fn: () => void): void;
  close(): void;
}

export interface LiveDeps {
  open(): LineLike;
  /** Whether the server answers and lets this page in. */
  check(): Promise<'ok' | 'auth' | 'down'>;
  onOpen(): void;
  onDown(): void;
  /** Sign-in is needed: the line stays closed until the page reloads. */
  onAuth(): void;
  onMessage(data: string): void;
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(t: unknown): void;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(t: unknown): void;
  random(): number;
}

export const FIRST_WAIT = 2_000;
export const LONGEST_WAIT = 60_000;
/** The server pings every 25 s; two missed and some slack. */
export const SILENT_FOR = 70_000;
/** Back to the front after this long without a word: check now. */
export const STALE_AFTER = 35_000;
const WATCH_EVERY = 10_000;
/** A check that hasn't answered by now counts as the server being down. */
export const CHECK_FOR = 15_000;
const OPEN = 1;

export interface Live {
  /** The network came back, or the page came to the front. */
  nudge(): void;
  stop(): void;
}

export function startLive(d: LiveDeps): Live {
  let line: LineLike | null = null;
  let wait: unknown = null;
  let tries = 0;
  let heard = d.now();
  let checking = false;
  let stopped = false;

  const close = () => {
    if (!line) return;
    line.onopen = line.onerror = line.onmessage = null;
    line.close();
    line = null;
  };

  const open = () => {
    close();
    heard = d.now();
    const l = d.open();
    line = l;
    l.onopen = () => {
      if (line !== l) return;
      heard = d.now();
      d.onOpen();
    };
    l.onmessage = (m) => {
      if (line !== l) return;
      tries = 0;
      heard = d.now();
      d.onMessage(m.data as string);
    };
    l.addEventListener('ping', () => {
      if (line !== l) return;
      tries = 0;
      heard = d.now();
    });
    // Any failure: the browser's own retry would keep trying every few
    // seconds for as long as the server is gone. Close it and wait instead.
    l.onerror = () => {
      if (line !== l) return;
      drop();
    };
  };

  const drop = () => {
    close();
    d.onDown();
    later();
  };

  const later = () => {
    if (stopped || wait !== null || checking) return;
    const full = Math.min(LONGEST_WAIT, FIRST_WAIT * 2 ** tries);
    tries++;
    wait = d.setTimeout(() => {
      wait = null;
      void again();
    }, Math.round(full * (0.5 + d.random() / 2)));
  };

  const again = async () => {
    if (stopped || checking) return;
    checking = true;
    // A check can hang on a dead connection after sleep; it never holds the line closed for good.
    let gaveUp: unknown = null;
    const r = await Promise.race([
      d.check().catch(() => 'down' as const),
      new Promise<'down'>((done) => (gaveUp = d.setTimeout(() => done('down'), CHECK_FOR))),
    ]);
    d.clearTimeout(gaveUp);
    checking = false;
    if (stopped) return;
    if (r === 'auth') {
      stopped = true;
      d.clearInterval(watch);
      return d.onAuth();
    }
    if (r === 'down') return later();
    open();
  };

  const watch = d.setInterval(() => {
    if (line && d.now() - heard > SILENT_FOR) drop();
  }, WATCH_EVERY);

  open();

  return {
    nudge() {
      if (stopped || checking) return;
      if (line && line.readyState === OPEN && d.now() - heard < STALE_AFTER) return;
      if (wait !== null) {
        d.clearTimeout(wait);
        wait = null;
      }
      if (line) {
        close();
        d.onDown();
      }
      tries = 0;
      void again();
    },
    stop() {
      stopped = true;
      close();
      if (wait !== null) d.clearTimeout(wait);
      wait = null;
      d.clearInterval(watch);
    },
  };
}
