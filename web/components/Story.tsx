// What happened to a container, from what Docker, its log and Patchboard's
// own record say and nothing more. No cause is given: a log's last lines and
// an exit code are facts, and "the database was restarting" would be a guess.

import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Container, ContainerDetail, ContainerHistory, HistoryEntry } from '../../shared/types.ts';
import { useAppearance } from '../lib/appearance.ts';
import { clock, dayOffset, duration, shortDate } from '../lib/format.ts';
import { msg, t, tn, tx } from '../lib/i18n.ts';
import { LEVEL_ERROR, lineClass, logTime, useLogStream } from '../lib/logs.ts';
import { ctrState } from '../lib/services.ts';
import { DayStrip } from './Squares.tsx';
import { Empty, Section } from './ui.tsx';

/** "9:14 AM" today, "Dec 19, 3:12 AM" before that. */
const when = (at: number, now: number) => (dayOffset(at, now) === 0 ? clock(at) : `${shortDate(at)}, ${clock(at)}`);

/** Docker's "Exited (1) 2 hours ago": the code. */
export const codeIn = (status?: string): number | null => {
  const m = /\((\d+)\)/.exec(status ?? '');
  return m ? Number(m[1]) : null;
};

/** How it ended, by its exit code. 143 is Docker's own stop, 137 a kill, from whoever sent it. */
export function stopText(code: number | null | undefined, oom?: boolean): string {
  if (oom) return t('Stopped for using too much memory (exit code {code})', { code: code ?? 137 });
  if (code == null) return t('Stopped');
  if (code === 0 || code === 143) return t('Stopped cleanly');
  if (code === 137) return t('Killed (exit code 137)');
  return t('Stopped with exit code {code}', { code });
}

const ASKED: Record<string, string> = {
  restart: msg('Restarted from Patchboard'),
  stop: msg('Stopped from Patchboard'),
  start: msg('Started from Patchboard'),
  update: msg('Updated from Patchboard'),
  rollback: msg('Rolled back from Patchboard'),
  'auto-rollback': msg('Rolled back on its own after a failed update'),
};

function entryText(e: HistoryEntry): string {
  if (e.what === 'unwatched') return t("Patchboard wasn't watching");
  if (e.what === 'asked') return t(ASKED[e.detail ?? ''] ?? msg('Command sent'));
  if (e.what === 'restarted') return e.detail === 'updated' ? t('Updated') : t('Restarted');
  if (e.what === 'sick') return t('Failed its health check');
  if (e.what === 'looping') return t('Kept restarting');
  if (e.already) return t('Already stopped');
  if (e.byHand) return t('Stopped from Patchboard');
  return e.what === 'meant' ? t('Stopped on purpose') : stopText(codeIn(e.detail));
}

/** The trouble the page is about: what is wrong now, or was when it opened. */
export const troubleIn = (h: ContainerHistory | null): HistoryEntry | undefined => h?.entries.find((e) => e.what === 'down' || e.what === 'looping' || e.what === 'sick');

function Names({ names, all }: { names: string[]; all: Map<string, Container> }) {
  return (
    <>
      {names.map((n, i) => (
        <span key={n}>
          {i > 0 && ', '}
          <Link to={`/c/${encodeURIComponent(n)}`} data-state={all.get(n) ? ctrState(all.get(n)!) : 'none'}>{n}</Link>
        </span>
      ))}
    </>
  );
}

function Step({ at, now, tone, children }: { at?: number; now: number; tone?: 'crit' | 'warn'; children: ReactNode }) {
  return (
    <li className={tone ? `story-step tone-${tone}` : 'story-step'}>
      <span className="story-at">{at ? <time dateTime={new Date(at).toISOString()}>{when(at, now)}</time> : null}</span>
      <div className="story-what">{children}</div>
    </li>
  );
}

/** The container stopped, fails its health check or keeps restarting: what is known, in order, with its last log lines in place. */
export function WhatHappened({ ctr, detail, history, noticed, now, all }: {
  ctr: Container;
  detail: ContainerDetail | null;
  history: ContainerHistory | null;
  noticed?: number;
  now: number;
  all: Map<string, Container>;
}) {
  const e = troubleIn(history);
  const at = e?.at ?? (ctr.state === 'running' ? undefined : (detail?.finishedAt ?? undefined));
  // What came just before it is often the why, and the reader can judge that.
  const prior = e && history?.entries.find((x) => x.at < e.at && e.at - x.at < 24 * 3_600_000 && x.what !== 'unwatched');
  const what = e?.what ?? (ctrState(ctr) === 'warn' ? 'sick' : 'down');
  const over = !!e?.to;
  const code = over ? codeIn(e?.detail) : (detail?.exitCode ?? codeIn(ctr.status));
  const output = what === 'sick' && !over ? detail?.healthLog.findLast((l) => l.exitCode)?.output : undefined;
  const needs = detail?.dependsOn ?? [];
  const down = needs.filter((n) => !all.get(n) || all.get(n)!.state !== 'running');
  const up = needs.filter((n) => !down.includes(n));
  return (
    <Section title="What happened" action={{ label: msg('Full log'), to: `/logs/${encodeURIComponent(ctr.name)}` }} className="story-sec">
      <ol className="story">
        {prior && <Step at={prior.at} now={now}>{entryText(prior)}</Step>}
        <Step at={at} now={now} tone={over ? undefined : what === 'sick' ? 'warn' : 'crit'}>
          <strong>{what === 'sick' ? t('Started failing its health check') : what === 'looping' ? t('Started crashing and restarting') : e?.already ? t('Already stopped') : stopText(code, !over && detail?.oomKilled)}</strong>
          {output && <span className="story-output">{output}</span>}
          <LastLines key={ctr.state} name={ctr.name} running={ctr.state === 'running'} />
        </Step>
        {noticed && <Step at={noticed} now={now}>{t('Patchboard noticed.')}</Step>}
        {over && <Step at={e!.to} now={now}>{what === 'sick' ? t('Its health check passes again.') : t('Running again.')}</Step>}
        {needs.length > 0 && (
          <Step now={now}>
            {down.length > 0 && <span className="story-need">{tx('It needs {names}, not running now.', { names: <Names names={down} all={all} /> })}</span>}
            {up.length > 0 && <span className="story-need">{tx('It needs {names}, running now.', { names: <Names names={up} all={all} /> })}</span>}
          </Step>
        )}
      </ol>
    </Section>
  );
}

/** Its last lines, newest in view, in a box that never changes size. The rest is a scroll away. */
function LastLines({ name, running }: { name: string; running: boolean }) {
  const { lines, status, failure } = useLogStream(name, 150, 400, running);
  const { clock24 } = useAppearance();
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useEffect(() => {
    if (stick.current && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [lines]);
  const quiet = status === 'ended' && lines.length > 0 && !lines.some((l) => LEVEL_ERROR.test(l.text));
  return (
    <>
      <div
        className="logs-out wrap story-log"
        role="log"
        aria-live="off"
        aria-label={t('{name}, last log lines', { name })}
        tabIndex={0}
        ref={ref}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        {lines.map((l) => (
          <div key={l.n} className={lineClass(l)}>
            {l.at && <time className="ll-time" dateTime={new Date(l.at).toISOString()} title={l.own}>{logTime(l.at, clock24)}</time>}
            {l.text || ' '}
          </div>
        ))}
        {status === 'failed' && <p className="logs-note">{t("Couldn't read its log: {error}", { error: failure })}</p>}
        {status === 'ended' && !lines.length && <p className="logs-note">{t('Its log is empty.')}</p>}
        {status === 'streaming' && !lines.length && <p className="logs-note">{t('Reading its log...')}</p>}
      </div>
      {quiet && <span className="story-note">{tn(lines.length, 'Its only line has no error in it.', 'Its last {n} lines have no error in them.')}</span>}
    </>
  );
}

const FEW = 6;

/** The last 30 days: a mark for every day, a sentence that sums them up, and what happened, newest first. */
export function Days30({ name, history, error }: { name: string; history: ContainerHistory | null; error: string | null }) {
  const [whole, setWhole] = useState(false);
  if (!history)
    return (
      <Section title="Last 30 days" className="days30">
        <Empty>{error ? t("Couldn't read its history: {error}", { error }) : t('Loading.')}</Empty>
      </Section>
    );
  const { days, states, entries, now } = history;
  const shown = whole ? entries : entries.slice(0, FEW);
  const long = (e: HistoryEntry) => {
    if (e.what === 'restarted' || e.what === 'asked') return '';
    const time = duration((e.to ?? now) - e.at);
    return e.to ? time : t('{time} so far', { time });
  };
  return (
    <Section title="Last 30 days" className="days30">
      <DayStrip states={states} days={days} label={t('{name}, last 30 days', { name })} />
      <p className="days30-sum">{summary(history)}</p>
      {entries.length > 0 && (
        <ul className="days30-list">
          {shown.map((e) => (
            <li key={`${e.at}:${e.what}`} className={e.to ? undefined : ['down', 'looping'].includes(e.what) ? 'tone-crit' : e.what === 'sick' ? 'tone-warn' : undefined}>
              <time dateTime={new Date(e.at).toISOString()}>{when(e.at, now)}</time>
              <span>{entryText(e)}</span>
              <span className="days30-long">{long(e)}</span>
            </li>
          ))}
        </ul>
      )}
      {entries.length > FEW && !whole && (
        <button type="button" className="text-button" onClick={() => setWhole(true)}>
          {t('Show {n} more', { n: entries.length - FEW })}
        </button>
      )}
    </Section>
  );
}

/** Whole sentences, each only when it's true: trouble first, then what nobody saw. */
function summary({ states, entries, now, since, days }: ContainerHistory): string {
  const total = (...what: HistoryEntry['what'][]) => entries.filter((e) => what.includes(e.what)).reduce((n, e) => n + (e.to ?? now) - e.at, 0);
  const n = (s: string) => states.filter((x) => x === s).length;
  const down = total('down', 'looping');
  const gone = total('unwatched');
  const seen = states.length - n('none');
  if (!seen) return t('Patchboard started watching today.');
  const said: string[] = [];
  if (down) said.push(tn(n('down') || 1, 'Down for {time} in all, on {n} day.', 'Down for {time} in all, on {n} days.', { time: duration(down) }));
  if (n('warn')) said.push(tn(n('warn'), 'Failed its health check on {n} day.', 'Failed its health check on {n} days.'));
  if (!said.length) said.push(gone || since > days[0] ? t('No problems while Patchboard was watching.') : t('No problems.'));
  if (gone) said.push(t("Patchboard wasn't watching for {time}.", { time: duration(gone) }));
  if (since > days[0]) said.push(t('Watched since {day}.', { day: shortDate(since) }));
  return said.join(' ');
}
