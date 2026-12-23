// The Monitor page's log feed: warning and error lines from every running
// container, masked, as one stream. One set of log followers serves every
// screen watching; it starts with the first and stops a minute after the
// last leaves. Household devices may read this feed and no other logs, so
// only lines that say something went wrong ever leave the server this way.

import { redact } from './redact.ts';
import { jsonMessage } from '../shared/feed.ts';

export interface ProblemLine {
  at: number;
  container: string;
  level: 'warn' | 'error';
  text: string;
}

type LogLine = { stream: 'out' | 'err'; text: string; at?: number };
type Follow = (name: string, tail: number, onLine: (l: LogLine) => void, signal: AbortSignal) => Promise<void>;

// Words that mean trouble, as whole words, and the ways apps say "no trouble".
const ERROR = /\b(?:error|err|fatal|panic|exception|critical|crit|failed|failure)\b|level=(?:error|fatal|crit)/i;
const WARN = /\b(?:warn|warning|wrn)\b|level=warn/i;
// "0 failed" is Unpackerr's status line every half minute, not a failure.
const FINE = /\b(?:no|0|zero) (?:errors?|warnings?|failures?|failed)\b|\b(?:errors?|warnings?|failures?|failed)[=:]\s*0\b/i;

// A Python traceback's frame lines name files, not problems; its last line
// ("ValueError: ...") is the one that counts.
const FRAME = /^\s*(?:File "[^"]+", line \d+|Traceback \(most recent call last\)|\^+\s*$|at [\w$.<>]+ \()/;

// The level an app states for its own line, near the start: [WRN], level=warn,
// "level":"warn". It wins over words in the message, so Jellyfin's
// "[WRN] … error receiving data" is a warning, as Jellyfin says.
const TAG = /\[(inf|info|dbg|debug|trc|trace|wrn|warn|warning|err|error|ftl|fatal|crit)\]|level=(info|debug|trace|warn|warning|error|fatal|crit)|"level":\s*"(info|debug|trace|warn|warning|error|fatal|crit)"/i;

function stated(text: string): ProblemLine['level'] | null | undefined {
  const m = TAG.exec(text.slice(0, 120));
  if (!m) return undefined;
  const tag = (m[1] ?? m[2] ?? m[3]).toLowerCase();
  if (/^(?:wrn|warn|warning)$/.test(tag)) return 'warn';
  if (/^(?:err|error|ftl|fatal|crit)$/.test(tag)) return 'error';
  return null;
}

export function classify(text: string): ProblemLine['level'] | null {
  if (FRAME.test(text.replace(/^\s*\[?\d{4}[-/]\d\d[-/]\d\d[ T][\d:.,]+\]?\s*/, ''))) return null;
  const own = stated(text);
  if (own !== undefined) return own;
  if (FINE.test(text) && !/\b(?:fatal|panic|exception)\b/i.test(text)) return null;
  // Python and Java name the error itself: ConnectionError, IOException. Case-sensitive, so "terror" isn't one.
  if (ERROR.test(text) || /\b\w+(?:Error|Exception)\b/.test(text)) return 'error';
  if (WARN.test(text)) return 'warn';
  return null;
}

const KEEP = 150;
// A container that floods (a crash loop, a chatty warning) gets this many lines a minute.
const PER_MINUTE = 12;
const LINGER_MS = 60_000;
const RESCAN_MS = 60_000;
// A line older than this is no longer news: a quiet container's last 40 lines
// can be weeks old.
const MAX_AGE = 24 * 60 * 60_000;

export class ProblemFeed {
  private lines: ProblemLine[] = [];
  private listeners = new Set<(l: ProblemLine) => void>();
  private followers = new Map<string, AbortController>();
  private counts = new Map<string, { minute: number; n: number }>();
  /**
   * The newest line taken from each container, and every line at that same
   * moment. A container followed again (after a restart, or when the feed
   * starts back up) sends its last 40 lines once more; only what comes after
   * these is new. Kept when the feed stops, for the same reason.
   */
  private last = new Map<string, { at: number; texts: Set<string> }>();
  private rescan?: ReturnType<typeof setInterval>;
  private stopTimer?: ReturnType<typeof setTimeout>;

  private running: () => string[];
  private follow: Follow;
  private now: () => number;

  constructor(running: () => string[], follow: Follow, now: () => number = Date.now) {
    this.running = running;
    this.follow = follow;
    this.now = now;
  }

  /** The lines so far, oldest first, then each new one as it arrives. */
  subscribe(onLine: (l: ProblemLine) => void): { backlog: ProblemLine[]; unsubscribe: () => void } {
    clearTimeout(this.stopTimer);
    this.listeners.add(onLine);
    if (!this.rescan) this.start();
    return {
      backlog: this.lines.filter((l) => l.at >= this.now() - MAX_AGE),
      unsubscribe: () => {
        this.listeners.delete(onLine);
        if (!this.listeners.size) this.stopTimer = setTimeout(() => this.stop(), LINGER_MS).unref();
      },
    };
  }

  private start(): void {
    this.scan();
    this.rescan = setInterval(() => this.scan(), RESCAN_MS).unref();
  }

  stop(): void {
    clearTimeout(this.stopTimer);
    clearInterval(this.rescan);
    this.rescan = undefined;
    for (const ac of this.followers.values()) ac.abort();
    this.followers.clear();
  }

  /** Follow every running container not followed yet; a stopped one's stream ends by itself. */
  private scan(): void {
    const old = this.now() - MAX_AGE;
    this.lines = this.lines.filter((l) => l.at >= old);
    for (const [name, l] of this.last) if (l.at < old) this.last.delete(name);
    for (const name of this.running()) {
      if (this.followers.has(name)) continue;
      const ac = new AbortController();
      this.followers.set(name, ac);
      // A little history on first sight, so the feed isn't empty when it opens.
      void this.follow(name, 40, (l) => this.take(name, l), ac.signal)
        .catch(() => undefined)
        .finally(() => {
          if (this.followers.get(name) === ac) this.followers.delete(name);
        });
    }
  }

  private take(container: string, l: LogLine): void {
    const at = l.at ?? this.now();
    if (at < this.now() - MAX_AGE) return;
    const prev = this.last.get(container);
    if (prev && (at < prev.at || (at === prev.at && prev.texts.has(l.text)))) return;
    if (prev && at === prev.at) prev.texts.add(l.text);
    else this.last.set(container, { at, texts: new Set([l.text]) });
    const level = classify(l.text);
    if (!level) return;
    const minute = Math.floor(this.now() / 60_000);
    const c = this.counts.get(container);
    if (c && c.minute === minute) {
      if (++c.n > PER_MINUTE) return;
    } else this.counts.set(container, { minute, n: 1 });
    // A JSON line keeps its message, which often comes last, before the line is cut to length.
    const full = redact(l.text);
    const text = (full.length > 300 && jsonMessage(full)) || full;
    const line: ProblemLine = { at, container, level, text: text.slice(0, 300) };
    // Kept in time order, so lines from a container followed late don't push
    // newer ones out of the backlog.
    let i = this.lines.length;
    while (i > 0 && this.lines[i - 1].at > at) i--;
    this.lines.splice(i, 0, line);
    if (this.lines.length > KEEP) this.lines.splice(0, this.lines.length - KEEP);
    // Older than all of a full backlog: trimmed at once, so not news either.
    if (!this.lines.includes(line)) return;
    for (const fn of this.listeners) fn(line);
  }
}
