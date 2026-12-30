// Start, stop and restart. Stop and restart take a press and hold, so a
// stray click or a pocket tap can't take an app down; start is one click.

import { sendOr, sendOrThrow, SLOW_MS } from '../lib/send.ts';
import { msg, t } from '../lib/i18n.ts';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { LOOP_TITLE } from '../../shared/stopped.ts';
import type { Alert } from '../../shared/types.ts';
import { containerMap } from '../lib/services.ts';
import { begin, type Came, cameTo, look, type Try } from '../lib/started.ts';
import { useStore } from '../lib/store.tsx';
import { Button } from './Button.tsx';
import { HoldButton } from './Hold.tsx';

export type Action = 'start' | 'stop' | 'restart';

export const VERB: Record<Action, [string, string]> = {
  start: [msg('Start'), msg('Starting')],
  stop: [msg('Stop'), msg('Stopping')],
  restart: [msg('Restart'), msg('Restarting')],
};

export function ContainerActions({ name, running, self, onSent, locked, lead, sent }: { name: string; running: boolean; self?: boolean; onSent?: (action: Action) => void; locked?: boolean; /** Start is what the page is for. */ lead?: boolean; /** Sent, and Docker hasn't said it's done. */ sent?: Action }) {
  const [busy, setBusy] = useState<Action | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const run = async (action: Action) => {
    setBusy(action);
    setResult(null);
    try {
      await sendOrThrow(`/api/containers/${encodeURIComponent(name)}/action`, { body: { action }, act: true, ms: SLOW_MS });
      if (onSent) onSent(action);
      else setResult({ ok: true, text: t('Sent.') });
    } catch (err) {
      // Restarting Patchboard itself drops this request; the page reconnects.
      if (self && action !== 'start') setResult({ ok: true, text: t('Patchboard is restarting. This page reconnects on its own.') });
      else setResult({ ok: false, text: t('Nothing changed: {error}', { error: (err as Error).message }) });
    } finally {
      setBusy(null);
    }
  };

  const actions: Action[] = running ? ['restart', 'stop'] : ['start'];
  return (
    <div className="ctr-actions">
      {actions.map((a) =>
        a === 'start' ? (
          <Button key={a} kind={lead ? 'solid' : 'quiet'} busy={busy === a || sent === a} disabled={locked && sent !== a} working={`${t(VERB[a][1])}...`} onClick={() => void run(a)}>
            {t(VERB[a][0])}
          </Button>
        ) : (
          <HoldButton key={a} danger={a === 'stop'} disabled={!!busy || locked} hint={a === 'stop' ? t('Hold to stop') : t('Hold to restart')} onConfirm={() => void run(a)}>
            {t(VERB[a][busy === a ? 1 : 0])}{busy === a && '...'}
          </HoldButton>
        ),
      )}
      {result && <span className={`ctr-actions-result ${result.ok ? '' : 'crit-text'}`} role={result.ok ? 'status' : 'alert'}>{result.text}</span>}
    </div>
  );
}

/** Starts pressed here, by container, each followed until it has come to something. */
export function useStarts(): { press: (name: string) => Try; sent: (name: string, t: Try) => void; drop: (name: string) => void; came: (name: string) => Came | undefined } {
  const { snap } = useStore();
  const docker = snap?.sources.docker;
  const [tries, setTries] = useState<Record<string, Try>>({});
  // The answer to a press can come in while it is still being sent.
  const latest = useRef({ all: containerMap(snap), at: docker?.updatedAt ?? 0 });
  latest.current = { all: containerMap(snap), at: docker?.updatedAt ?? 0 };
  const seen = (name: string, t: Try) => look(t, latest.current.all.get(name), latest.current.at);
  useEffect(() => setTries((all) => (Object.keys(all).length ? Object.fromEntries(Object.entries(all).map(([n, t]) => [n, seen(n, t)])) : all)), [docker]);
  return {
    press: (name) => begin(latest.current.all.get(name), latest.current.at),
    sent: (name, t) => setTries((all) => ({ ...all, [name]: seen(name, t) })),
    drop: (name) => setTries(({ [name]: _, ...rest }) => rest),
    came: (name) => (tries[name] ? cameTo(tries[name]) : undefined),
  };
}

type Starts = ReturnType<typeof useStarts>;

/** Start, beside a stopped container's line in Needs attention: one click, as on its page. */
function StartButton({ name, starts, onStarted, solid }: { name: string; starts: Starts; onStarted?: () => void; solid?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setError(null);
    const pressed = starts.press(name);
    // What the last press came to is not the answer to this one.
    starts.drop(name);
    try {
      await sendOrThrow(`/api/containers/${encodeURIComponent(name)}/action`, { body: { action: 'start' }, act: true, ms: SLOW_MS });
      // Stays busy: the line says what it came to.
      starts.sent(name, pressed);
      onStarted?.();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  const fell = starts.came(name) === 'stopped';
  useEffect(() => {
    if (!fell) return;
    setBusy(false);
    setError(t('It stopped again.'));
  }, [fell]);
  // Still listed long after: it never came up.
  useEffect(() => {
    if (!busy) return;
    const late = setTimeout(() => {
      setBusy(false);
      setError(t('Still not running.'));
    }, 40_000);
    return () => clearTimeout(late);
  }, [busy]);
  return (
    <>
      <Button kind={solid ? 'solid' : 'word'} className={solid ? undefined : 'alert-ignore alert-start'} aria-label={t('Start {name}', { name })} busy={busy} working={`${t(VERB.start[1])}...`} onClick={() => void send()}>
        {t(VERB.start[0])}
      </Button>
      {error && <span className="crit-text" role="alert">{error}</span>}
    </>
  );
}

/** Start for a container down in a list or over its log. It stays when the container is up, to say so where it was pressed. */
export function StartHere({ name, up, solid }: { name: string; up: boolean; solid?: boolean }) {
  const starts = useStarts();
  if (!up) return <StartButton name={name} solid={solid} starts={starts} />;
  const came = starts.came(name);
  return came ? <span className="row-update-note" role="status">{came === 'running' ? t('Started.') : `${t(VERB.start[1])}...`}</span> : null;
}

/** Stop, beside one that keeps restarting: held, as on its page. */
export function StopButton({ name }: { name: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setError(await sendOr(`/api/containers/${encodeURIComponent(name)}/action`, { body: { action: 'stop' }, act: true, ms: SLOW_MS }));
    setBusy(false);
  };
  return (
    <>
      <HoldButton className="text-button alert-ignore" danger hint={t('Hold to stop {name}', { name })} onConfirm={() => void send()}>
        {t(VERB.stop[busy ? 1 : 0])}{busy && '...'}
      </HoldButton>
      {error && <span className="crit-text" role="alert">{error}</span>}
    </>
  );
}

/** What can be done about an alert, beside it: the fix first, then the way to be told no more. */
export function AlertActions({ alert: a, starts, onStarted }: { alert: Alert; starts: Starts; onStarted: (a: Alert) => void }) {
  const readOnly = !!useStore().snap?.readOnly;
  const name = a.subject;
  if (!name) return null;
  return (
    <>
      {!readOnly && a.source === 'unifi' && <IgnoreDevice name={name} id={a.id} ignored={false} />}
      {/* A stopped container's fix is Start, so it sits in the sentence. One that keeps restarting needs its logs instead. */}
      {!readOnly && a.id === `ctr-down-${name}` && a.say?.key === '{name} is not running' && <StartButton name={name} starts={starts} onStarted={() => onStarted(a)} />}
      {a.say?.key === LOOP_TITLE && (
        <>
          {!readOnly && <StopButton name={name} />}
          <Link className="text-button alert-ignore" to={`/logs/${encodeURIComponent(name)}`} aria-label={t('{name} logs', { name })}>{t('Logs')}</Link>
        </>
      )}
      {!readOnly && /^ctr-(down|parked)-/.test(a.id) && <IgnoreAlert name={name} />}
    </>
  );
}

/** How long a line that was fixed stays to say so, and how long one waits for a container that never shows up. */
const SAID_MS = 12_000;
// Stopped again is said on its own line in the list. Ignored there, it goes too.
const FELL_MS = 3000;
const LOST_MS = 45_000;

/** The list with the ones started from it kept in their place until they came to something, so a press is answered where it was made. */
export function useStarted(list: Alert[]): { rows: Alert[]; starts: Starts; started: (a: Alert) => void; said: (a: Alert) => string | null } {
  const starts = useStarts();
  const [sent, setSent] = useState<{ alert: Alert; at: number }[]>([]);
  const listed = new Set(list.map((a) => a.id));
  const left = sent.filter((s) => !listed.has(s.alert.id));
  const came = (a: Alert) => (listed.has(a.id) ? undefined : starts.came(a.subject!));
  const key = left.map((s) => `${came(s.alert)} ${s.alert.id}`).join('\n');
  useEffect(() => {
    if (!key) return;
    const timers = key.split('\n').map((k) => {
      const [state, id] = [k.slice(0, k.indexOf(' ')), k.slice(k.indexOf(' ') + 1)];
      return setTimeout(() => setSent((all) => all.filter((s) => s.alert.id !== id)), state === 'starting' ? LOST_MS : state === 'stopped' ? FELL_MS : SAID_MS);
    });
    return () => timers.forEach(clearTimeout);
  }, [key]);
  const rows = [...list];
  for (const s of left) rows.splice(s.at, 0, s.alert);
  return {
    rows,
    starts,
    started: (a) => setSent((all) => [...all.filter((s) => s.alert.id !== a.id), { alert: a, at: Math.max(0, list.findIndex((x) => x.id === a.id)) }]),
    // One that stopped again keeps its own line, with Start and why.
    said: (a) => (came(a) === 'running' ? t('{name} is running again.', { name: a.subject! }) : came(a) === 'starting' ? t('Starting {name}.', { name: a.subject! }) : null),
  };
}

/** Ignore, or take it back. */
function useIgnore(url: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (body: { ignore: boolean; always?: boolean }) => {
    setBusy(true);
    setError(null);
    setError(await sendOr(url, { body }));
    setBusy(false);
  };
  return { busy, send, error: error && <span className="ctr-actions-result crit-text" role="alert">{error}</span> };
}

/** An offline network device: no alert until it is online again, or take it back. */
export function IgnoreDevice({ name, id, ignored }: { name: string; id: string; ignored: boolean }) {
  const { busy, send, error } = useIgnore(`/api/alerts/${encodeURIComponent(id)}/ignore`);
  return (
    <>
      <button
        type="button"
        className="text-button alert-ignore"
        disabled={busy}
        title={ignored ? t('Report {name} again while it is offline', { name }) : t('Off on purpose: no alert until it is online again')}
        onClick={() => void send({ ignore: !ignored })}
      >
        {ignored ? t('Stop ignoring') : t('Ignore')}
      </button>
      {error}
    </>
  );
}

const ignoreUrl = (name: string) => `/api/containers/${encodeURIComponent(name)}/ignore`;

/** Ignore on a stopped container's alert: asks for how long, in the same place. */
export function IgnoreAlert({ name }: { name: string }) {
  const { busy, send, error } = useIgnore(ignoreUrl(name));
  const [asking, setAsking] = useState(false);
  const ask = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asking) first.current?.focus();
  }, [asking]);
  return (
    <span
      className="ignore-ask"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !asking) return;
        e.stopPropagation();
        setAsking(false);
        ask.current?.focus();
      }}
    >
      <button ref={ask} type="button" className="text-button alert-ignore" aria-expanded={asking} disabled={busy} onClick={() => setAsking(!asking)}>
        {t('Ignore')}
      </button>
      {asking && (
        <span className="ignore-how" role="group" aria-label={t('Ignore {name}', { name })}>
          <button ref={first} type="button" className="text-button" disabled={busy} onClick={() => void send({ ignore: true })}>
            {t('Until it runs again')}
          </button>
          <button type="button" className="text-button" disabled={busy} onClick={() => void send({ ignore: true, always: true })}>
            {t('Always')}
          </button>
        </span>
      )}
      {error}
    </span>
  );
}

/** On a container's own page, and in Settings: both ways to ignore it, or the way back. */
export function IgnoreButtons({ name, ignored, stopped, quiet = false }: { name: string; ignored: boolean; stopped: boolean; quiet?: boolean }) {
  const { busy, send, error } = useIgnore(ignoreUrl(name));
  const look = quiet ? 'text-button' : 'button button-quiet';
  return (
    <>
      {ignored ? (
        <button type="button" className={look} disabled={busy} aria-label={quiet ? t('Stop ignoring {name}', { name }) : undefined} onClick={() => void send({ ignore: false })}>
          {t('Stop ignoring')}
        </button>
      ) : (
        stopped && (
          <>
            <button type="button" className={look} disabled={busy} title={t('No alert until it runs again')} onClick={() => void send({ ignore: true })}>
              {t('Ignore')}
            </button>
            <button type="button" className={look} disabled={busy} title={t('No alert whenever it is stopped')} onClick={() => void send({ ignore: true, always: true })}>
              {t('Always ignore')}
            </button>
          </>
        )
      )}
      {error}
    </>
  );
}
