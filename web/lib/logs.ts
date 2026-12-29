import { useEffect, useRef, useState } from 'react';
import { locale } from './region.ts';

export interface LogLine {
  n: number;
  stream: 'out' | 'err';
  text: string;
  /** When Docker received the line; shown in the viewer's own time. */
  at?: number;
  /** The app's own timestamp, cut from the front of the text. */
  own?: string;
}

// An app's own timestamp at the start of a line: 2026-11-09 01:17:45,
// [2026-11-09T01:17:45.123Z], 2026/11/09 01:17:45 +0000 and the like.
const OWN_STAMP = /^\[?\d{4}[-/]\d{2}[-/]\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?: ?(?:Z|UTC|[+-]\d{2}:?\d{2}))?\]?\s+/;

/** Local time for a log line, with seconds: the zone the reader is in. */
export const logTime = (at: number, clock24 = true) => new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: !clock24 });

export type LogStatus = 'idle' | 'streaming' | 'ended' | 'failed';

export const LEVEL_ERROR = /\b(ERROR|ERR|FATAL|CRIT(ICAL)?|PANIC)\b|\[(error|fatal)\]/i;
export const LEVEL_WARN = /\b(WARN(ING)?)\b|\[warn\]/i;

export function lineClass(l: LogLine): string {
  return `ll ${l.stream === 'err' ? 'll-err' : ''} ${LEVEL_ERROR.test(l.text) ? 'll-error' : LEVEL_WARN.test(l.text) ? 'll-warn' : ''}`;
}

/**
 * Follow a container's logs over SSE. Lines arrive in bursts, so they're
 * batched per animation frame and capped at `max` to keep the DOM small.
 *
 * With `running` known, a stream that ends while the container still runs (it
 * restarted, or the connection dropped) opens again from its last line, so the
 * log carries on as it does in a terminal. Tries that bring nothing new wait
 * longer each time, up to half a minute.
 */
export function useLogStream(name: string | undefined, tail = 400, max = 3000, running?: boolean) {
  const [lines, setLines] = useState<LogLine[]>([]);
  const [status, setStatus] = useState<LogStatus>('idle');
  const [failure, setFailure] = useState('');
  const [opened, setOpened] = useState(0);
  /** The stream never opened: there is no telling what the log holds. */
  const [lost, setLost] = useState(false);
  const state = useRef<{ name?: string; n: number; at: number; texts: Set<string>; empty: number }>({ n: 0, at: 0, texts: new Set(), empty: 0 });

  useEffect(() => {
    if (!name) return;
    const s = state.current;
    if (s.name !== name) {
      state.current = { name, n: 0, at: 0, texts: new Set(), empty: 0 };
      setLines([]);
      setLost(false);
    }
    const again = state.current.at > 0;
    setStatus('streaming');
    setFailure('');
    let pending: LogLine[] = [];
    let raf = 0;
    const flush = () => {
      raf = 0;
      const batch = pending;
      pending = [];
      setLines((prev) => {
        const next = prev.concat(batch);
        return next.length > max ? next.slice(next.length - max) : next;
      });
    };
    // Docker's since is in whole seconds, so lines in that second come again; they're skipped below.
    const since = again ? `&since=${Math.floor(state.current.at / 1000)}` : '';
    const es = new EventSource(`/api/logs/${encodeURIComponent(name)}?tail=${again ? max : tail}${since}`);
    let heard = false;
    es.onopen = () => ((heard = true), setLost(false));
    es.onmessage = (m) => {
      const l = JSON.parse(m.data as string) as { stream: 'out' | 'err'; text: string; at?: number };
      const s = state.current;
      if (l.at) {
        if (l.at < s.at || (l.at === s.at && s.texts.has(l.text))) return;
        if (l.at > s.at) {
          s.at = l.at;
          s.texts = new Set();
        }
        s.texts.add(l.text);
      }
      s.empty = 0;
      // With Docker's time to show, the app's own copy (often in UTC or the
      // container's zone) only repeats it; it stays on hover.
      const own = l.at ? OWN_STAMP.exec(l.text)?.[0] : undefined;
      pending.push({ n: s.n++, ...l, text: own ? l.text.slice(own.length) : l.text, own: own?.trim() });
      if (!raf) raf = requestAnimationFrame(flush);
    };
    es.addEventListener('failure', (m) => {
      setStatus('failed');
      setFailure((JSON.parse((m as MessageEvent).data as string) as { message: string }).message);
      es.close();
    });
    es.onerror = () => {
      state.current.empty++;
      if (!heard) setLost(true);
      setStatus((s) => (s === 'failed' ? s : 'ended'));
      es.close();
    };
    return () => {
      es.close();
      cancelAnimationFrame(raf);
    };
  }, [name, tail, max, opened]);

  // Ended while the container runs: open again after a pause.
  useEffect(() => {
    if (status !== 'ended' || !running) return;
    const wait = Math.min(2000 * 2 ** Math.max(0, state.current.empty - 1), 30_000);
    const t = setTimeout(() => setOpened((o) => o + 1), wait);
    return () => clearTimeout(t);
  }, [status, running]);

  // A reopen on its way is still following, not stopped.
  return { lines, status: lost && status !== 'failed' && !lines.length ? 'lost' as const : status === 'ended' && running ? 'streaming' as const : status, failure, retry: () => setOpened((o) => o + 1) };
}
