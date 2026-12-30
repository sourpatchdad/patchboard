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
// Behind a proxy that signs people in, the server asks for a new line now
// and then ("renew"), so the proxy is asked again whether this page may
// stay. The new line opens beside the old one and takes over at its first
// word, so nothing on the page moves. If it can't open, that counts as a
// dropped line, and the check says why. A proxy that wants a sign-in has to
// say so twice in a row before the page gives up what it shows, and the page
// goes on asking, less and less often: a wall comes back by itself once
// someone signs it in.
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
  check(): Promise<'ok' | 'auth' | 'proxy' | 'down'>;
  onOpen(): void;
  onDown(): void;
  /** Sign-in is needed: the line stays closed until the page reloads. */
  onAuth(): void;
  /** The proxy in front wants a sign-in. It is asked again later. */
  onProxy(): void;
  onMessage(data: string): void;
  /** Any word on the line, pings included. */
  onHeard?(): void;
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(t: unknown): void;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(t: unknown): void;
  random(): number;
}

/**
 * What an answer from /api/session means. Patchboard gives it to anybody, in
 * JSON, and never redirects it. So a redirect, a page in its place or a
 * refusal in other words comes from a proxy that wants a sign-in.
 */
export async function readSession(res: Pick<Response, 'type' | 'status' | 'ok' | 'text'>): Promise<'ok' | 'auth' | 'proxy' | 'down'> {
  if (res.type === 'opaqueredirect') return 'proxy';
  // An answer cut off halfway throws here, which is a dropped network and no sign-in.
  const body = await res.text();
  let s: { auth?: string; user?: string | null; household?: string; error?: string } | null = null;
  try {
    s = JSON.parse(body);
  } catch {
    // A page, in place of an answer.
  }
  // Its own two: a household device that was removed, and an address it isn't told about.
  if (res.status === 401) return s?.auth ? 'auth' : 'proxy';
  if (res.status === 403) return s?.error?.startsWith('Patchboard refuses') ? 'down' : 'proxy';
  if (!res.ok) return 'down';
  if (!s) return 'proxy';
  if (!s.auth || s.auth === 'none' || s.user || s.household) return 'ok';
  return s.auth === 'forward' ? 'proxy' : 'auth';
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
  /** The line meant to take over, until it says something. */
  let next: LineLike | null = null;
  let wait: unknown = null;
  let tries = 0;
  let heard = d.now();
  let checking = false;
  let refused = 0;
  let stopped = false;

  const end = (l: LineLike | null) => {
    if (!l) return;
    l.onopen = l.onerror = l.onmessage = null;
    l.close();
  };

  const close = () => {
    end(next);
    end(line);
    line = next = null;
  };

  const open = () => {
    close();
    heard = d.now();
    const l = d.open();
    line = l;
    follow(l);
  };

  /** Hear a line: the one in use, or the next one, which takes over at its first word. */
  const follow = (l: LineLike) => {
    const takeOver = () => {
      if (next !== l) return;
      end(line);
      line = l;
      next = null;
      // What changed between the two lines comes with a fresh snapshot.
      d.onOpen();
    };
    l.onopen = () => {
      if (line !== l) return;
      heard = d.now();
      d.onOpen();
    };
    l.onmessage = (m) => {
      takeOver();
      if (line !== l) return;
      tries = 0;
      heard = d.now();
      d.onHeard?.();
      d.onMessage(m.data as string);
    };
    l.addEventListener('ping', () => {
      takeOver();
      if (line !== l) return;
      tries = 0;
      heard = d.now();
      d.onHeard?.();
    });
    l.addEventListener('renew', () => {
      if (line !== l || next || stopped) return;
      next = d.open();
      follow(next);
    });
    // Any failure: the browser's own retry would keep trying every few
    // seconds for as long as the server is gone. Close it and wait instead.
    l.onerror = () => {
      if (line !== l && next !== l) return;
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
    if (r === 'proxy') {
      if (++refused >= 2) d.onProxy();
      return later();
    }
    refused = 0;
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
