// Update all: every waiting update, one after another. One card says where
// the run is, each row says where its container is, and a pill in the top
// bar follows the run to any page. The server keeps the run; this file only
// asks about it, so a reload or a second device picks it up where it is.

import { useEffect, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import type { UpdateBatch, UpdateBatchItem } from '../../shared/types.ts';
import { duration } from '../lib/format.ts';
import { msg, t as tr, tn } from '../lib/i18n.ts';
import { useNow } from '../lib/store.tsx';
import { HoldButton } from './Hold.tsx';

const ACTION = { 'Content-Type': 'application/json', 'X-Patchboard': 'action' };
const DISMISSED = 'pb-batch-dismissed';
/** A finished run stays on the page this long, then steps aside on its own. */
const KEEP_MS = 30 * 60_000;

// One copy for every component that shows the run.
let cur: UpdateBatch | null = null;
/** How far this browser's clock is from the server's. */
let skew = 0;
let error = '';
let dismissed = (() => {
  try {
    return localStorage.getItem(DISMISSED) ?? '';
  } catch {
    return '';
  }
})();
let fast: number | undefined;
let slow: number | undefined;
let users = 0;
const subs = new Set<() => void>();
let version = 0;
const tell = () => {
  version++;
  for (const f of subs) f();
};

function take(b: UpdateBatch | null): void {
  cur = b;
  if (b) skew = b.serverNow - Date.now();
  // Followed every second while it runs.
  if (b?.active && !fast) fast = window.setInterval(() => void load(), 1000);
  if (!b?.active && fast) {
    window.clearInterval(fast);
    fast = undefined;
  }
  tell();
}

async function load(): Promise<void> {
  try {
    const res = await fetch('/api/updates/batch');
    if (res.ok) take((await res.json()) as UpdateBatch | null);
  } catch {
    // The server is restarting (Patchboard updating itself, say): keep what we have.
  }
}

async function post(url: string): Promise<void> {
  error = '';
  try {
    const res = await fetch(url, { method: 'POST', headers: ACTION });
    const body = (await res.json()) as (UpdateBatch & { error?: string }) | null;
    if (!res.ok) error = body?.error ?? `HTTP ${res.status}`;
    else take(body);
  } catch (err) {
    error = (err as Error).message;
  }
  tell();
}

const subscribe = (fn: () => void) => {
  subs.add(fn);
  return () => subs.delete(fn);
};

/** The Update all run, if one is going or just ended and wasn't dismissed. */
export function useUpdateBatch() {
  useSyncExternalStore(subscribe, () => version);
  useEffect(() => {
    // Another device may start one: look now and then while anything shows it.
    if (users++ === 0) {
      void load();
      slow = window.setInterval(() => !fast && document.visibilityState === 'visible' && void load(), 8000);
    }
    return () => {
      if (--users === 0) window.clearInterval(slow);
    };
  }, []);
  const now = useNow(60_000);
  const old = !!cur && !cur.active && (cur.id === dismissed || now + skew - (cur.finishedAt ?? cur.startedAt) > KEEP_MS);
  return {
    batch: old ? null : cur,
    error,
    start: () => void post('/api/updates/all'),
    stop: () => void post('/api/updates/batch/stop'),
    dismiss: () => {
      if (!cur) return;
      dismissed = cur.id;
      try {
        localStorage.setItem(DISMISSED, cur.id);
      } catch {
        // Private mode: dismissed for this visit.
      }
      tell();
    },
  };
}

const STEP: Record<string, string> = { pull: msg('Pulling'), recreate: msg('Recreating'), healthy: msg('Checking health') };
/** How much of its segment a running update has filled, by step. */
const FILL: Record<string, number> = { pull: 0.3, recreate: 0.62, healthy: 0.88 };

const clock = (ms: number) => {
  const secs = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
};

/** How long a run took: a run of a minute or more keeps its seconds ("1 m 38 s"). */
const took = (ms: number) => {
  const secs = Math.round(ms / 1000);
  return secs < 60 || secs >= 3600 || secs % 60 === 0 ? duration(ms) : `${duration(ms)} ${duration((secs % 60) * 1000)}`;
};

/** The step a running item is on, with that step's clock. */
function Step({ item }: { item: UpdateBatchItem }) {
  const now = useNow(1000);
  return (
    <>
      {tr(STEP[item.step ?? ''] ?? 'Updating')} <span className="num">{clock(now + skew - (item.stepStartedAt ?? now + skew))}</span>
    </>
  );
}

const Check = () => (
  <svg className="check-draw" viewBox="0 0 16 16" width="15" height="15" aria-hidden>
    <path d="M3.5 8.4l3 3 6-6.6" />
  </svg>
);

/** Those that take a turn: one that can't be updated from here never joins the line. */
const inLine = (b: UpdateBatch) => b.items.filter((i) => i.status !== 'skipped');
const count = (b: UpdateBatch, ...s: UpdateBatchItem['status'][]) => b.items.filter((i) => s.includes(i.status)).length;

/** "Updating 3 of 5", for the card and the pill. */
function runningTitle(b: UpdateBatch): string {
  // Once stopped, those left as they were no longer count: "3 of 3", not "3 of 5".
  const line = inLine(b).filter((i) => i.status !== 'cancelled');
  const at = line.findIndex((i) => i.status === 'running');
  const n = at >= 0 ? at + 1 : Math.min(line.length, count(b, 'done', 'current', 'failed') + 1);
  return tr('Updating {n} of {total}', { n, total: line.length });
}

/** The button that starts it: a hold, since each update takes its container down for a moment. */
export function UpdateAllButton({ onStart }: { onStart: () => void }) {
  return (
    <HoldButton className="button board-save" hint={tr('Hold to update all')} onConfirm={onStart}>
      {tr('Update all')}
    </HoldButton>
  );
}

/** The run in one card: a title, one segment of track per container, one line of status. */
export function UpdateAllCard({ batch, error, onStop, onDismiss }: { batch: UpdateBatch; error: string; onStop: () => void; onDismiss: () => void }) {
  const line = inLine(batch);
  const running = batch.items.find((i) => i.status === 'running');
  const done = count(batch, 'done');
  const failed = batch.items.filter((i) => i.status === 'failed');
  const skipped = batch.items.filter((i) => i.status === 'skipped');
  const current = count(batch, 'current');
  const left = count(batch, 'cancelled');
  const title = batch.active ? runningTitle(batch) : left ? tr('Stopped') : failed.length + skipped.length && !done ? tr('Nothing updated') : done ? tr('{n} updated', { n: done }) : tr('Already up to date');
  const facts = [
    left > 0 && done > 0 && tr('{n} updated', { n: done }),
    failed.length > 0 && tr('{n} failed', { n: failed.length }),
    skipped.length > 0 && tr('{n} refused', { n: skipped.length }),
    left > 0 && tn(left, '{n} left as it was', '{n} left as they were'),
    current > 0 && done + failed.length + skipped.length + left > 0 && tr('{n} already newest', { n: current }),
  ].filter(Boolean);
  return (
    <section className={`batch${batch.active ? ' is-active' : ''}`} aria-label={tr('Update all')}>
      <div className="batch-head">
        <h2 className="batch-title" role="status">
          {title}
          {!batch.active && batch.finishedAt && <small>{tr('in {time}', { time: took(batch.finishedAt - batch.startedAt) })}</small>}
        </h2>
        {batch.active ? (
          batch.stopping ? (
            <span className="batch-aside">{tr('Stopping after this one')}</span>
          ) : (
            line.some((i) => i.status === 'queued') && (
              <button type="button" className="text-button is-quiet" onClick={onStop}>
                {tr('Stop after this one')}
              </button>
            )
          )
        ) : (
          <button type="button" className="text-button is-quiet" onClick={onDismiss}>
            {tr('Dismiss')}
          </button>
        )}
      </div>
      <div className="batch-track" role="progressbar" aria-valuemin={0} aria-valuemax={line.length} aria-valuenow={count(batch, 'done', 'current', 'failed')} aria-label={tr('Update all')}>
        {line.map((i) => (
          <span key={i.container} className="batch-seg" data-status={i.status} title={i.container}>
            <i style={{ width: `${(i.status === 'running' ? (FILL[i.step ?? ''] ?? 0.15) : i.status === 'done' || i.status === 'current' || i.status === 'failed' ? 1 : 0) * 100}%` }} />
          </span>
        ))}
      </div>
      <p className="batch-line" key={batch.active ? (running?.container ?? 'start') : 'end'}>
        {running ? (
          <>
            <b>{running.container}</b> <Step item={running} />
          </>
        ) : batch.active ? (
          tr('Starting')
        ) : (
          facts.join(', ') || (done ? tr('Every one came back healthy.') : '')
        )}
      </p>
      {(failed.length > 0 || skipped.length > 0) && (
        <ul className="batch-notes">
          {failed.map((i) => (
            <li key={i.container} className="crit-text">
              <Link to={`/c/${encodeURIComponent(i.container)}`}>{i.container}</Link> {i.reason}
            </li>
          ))}
          {skipped.map((i) => (
            <li key={i.container}>
              <Link to={`/c/${encodeURIComponent(i.container)}`}>{i.container}</Link> {i.reason}
            </li>
          ))}
        </ul>
      )}
      {error && <p className="crit-text" role="alert">{error}</p>}
    </section>
  );
}

/** One container's place in the run, for its row. */
export function BatchRowStatus({ item }: { item: UpdateBatchItem }) {
  const to = `/c/${encodeURIComponent(item.container)}`;
  if (item.status === 'running')
    return (
      <span className="row-update-note is-now" role="status" key="now">
        <span className="spin" aria-hidden />
        <span className="note-wide"><Step item={item} /></span>
        <span className="note-narrow">{tr('Updating')}</span>
      </span>
    );
  if (item.status === 'queued') return <span className="row-update-note" key="queued">{tr('Waiting')}</span>;
  if (item.status === 'done')
    return (
      <span className="row-update-note is-done" key="done">
        <Check />
        {tr('Updated')}
      </span>
    );
  if (item.status === 'current') return <span className="row-update-note">{tr('Already newest')}</span>;
  if (item.status === 'failed')
    return (
      <Link to={to} className="row-update-note crit-text">
        {tr('Failed. Open it')}
      </Link>
    );
  if (item.status === 'skipped')
    return (
      <Link to={to} className="row-update-note" title={item.reason}>
        {tr("Can't update from here")}
      </Link>
    );
  return <span className="row-update-note">{tr('Left as it was')}</span>;
}

/** In the top bar while a run is going, on any page: where it is, and the way back to it. */
export function UpdatePill() {
  const { batch } = useUpdateBatch();
  const now = useNow(1000);
  if (!batch) return null;
  // A moment of "done" as it ends, then it goes.
  const justEnded = !batch.active && now + skew - (batch.finishedAt ?? 0) < 6000;
  if (!batch.active && !justEnded) return null;
  const stopped = count(batch, 'cancelled') > 0;
  return (
    <Link to="/stacks?updates=1" className="pill update-pill" role="status">
      {batch.active ? <span className="spin" aria-hidden /> : !stopped && <Check />}
      {batch.active ? runningTitle(batch) : stopped ? tr('Stopped') : tr('Updates done')}
    </Link>
  );
}
