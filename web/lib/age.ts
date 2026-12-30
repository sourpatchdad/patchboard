// When what's on screen stops being current: 60 seconds without a word from
// the server. One timer, set for that moment, since a screen that redraws
// once a minute would notice late. A phone that wakes gets 5 seconds to
// reconnect first: its line died in its pocket, and that isn't news.
//
// Pure, with its browser parts passed in, so server/test can run it.

export const OLD_AFTER = 60_000;
export const WAKE_FOR = 5_000;

export interface AgeDeps {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(t: unknown): void;
  visible(): boolean;
  /** When the server was last heard, once that is too long ago; null when it's current again. */
  onOld(at: number | null): void;
}

export interface Age {
  /** A word from the server on an open line. */
  heard(): void;
  /** The line dropped: from here only a fresh snapshot is current. */
  lost(): void;
  /** A fresh snapshot arrived. */
  loaded(): void;
  /** The page came to the front. */
  shown(): void;
  stop(): void;
}

export function startAge(d: AgeDeps): Age {
  let last = d.now();
  let old = false;
  let gap = false;
  let timer: unknown = null;
  let due = 0;
  const arm = (ms: number) => {
    if (timer !== null) d.clearTimeout(timer);
    due = d.now() + ms;
    timer = d.setTimeout(look, ms);
  };
  const look = () => {
    timer = null;
    // Nobody is looking: decide when they are.
    if (old || !d.visible()) return;
    // Fired late: the device slept. Give the line a moment to come back.
    if (d.now() - due > WAKE_FOR) return arm(WAKE_FOR);
    old = true;
    d.onOld(last);
  };
  const current = () => {
    last = d.now();
    if (old) d.onOld(null);
    old = false;
    arm(OLD_AFTER);
  };
  arm(OLD_AFTER);
  return {
    heard: () => {
      if (!gap) current();
    },
    lost: () => {
      gap = true;
    },
    loaded: () => {
      gap = false;
      current();
    },
    shown: () => {
      const left = last + OLD_AFTER - d.now();
      if (!old) arm(Math.max(WAKE_FOR, left));
    },
    stop: () => {
      if (timer !== null) d.clearTimeout(timer);
    },
  };
}
