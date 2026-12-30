// Start, stop and restart. Stop and restart take a press and hold, so a
// stray click or a pocket tap can't take an app down; start is one click.

import { sendOr, sendOrThrow, SLOW_MS } from '../lib/send.ts';
import { msg, t } from '../lib/i18n.ts';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { LOOP_TITLE } from '../../shared/stopped.ts';
import type { Alert } from '../../shared/types.ts';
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

/** Start, beside a stopped container's line in Needs attention: one click, as on its page. */
function StartButton({ name, onStarted, solid }: { name: string; onStarted?: () => void; solid?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await sendOrThrow(`/api/containers/${encodeURIComponent(name)}/action`, { body: { action: 'start' }, act: true, ms: SLOW_MS });
      // Stays busy: the line says so when the container is up.
      onStarted?.();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  // Still listed long after: it came up and fell over, or never came up.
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
  const [sent, setSent] = useState(false);
  if (!up) return <StartButton name={name} solid={solid} onStarted={() => setSent(true)} />;
  return sent ? <span className="row-update-note" role="status">{t('Started.')}</span> : null;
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
export function AlertActions({ alert: a, onStarted }: { alert: Alert; onStarted: (a: Alert) => void }) {
  const readOnly = !!useStore().snap?.readOnly;
  const name = a.subject;
  if (!name) return null;
  return (
    <>
      {!readOnly && a.source === 'unifi' && <IgnoreDevice name={name} id={a.id} ignored={false} />}
      {/* A stopped container's fix is Start, so it sits in the sentence. One that keeps restarting needs its logs instead. */}
      {!readOnly && a.id === `ctr-down-${name}` && a.say?.key === '{name} is not running' && <StartButton name={name} onStarted={() => onStarted(a)} />}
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

/** How long a line that was fixed stays to say so. */
const SAID_MS = 12_000;

/** The list with the ones started from it kept in their place for a moment, so a press is answered where it was made. */
export function useStarted(list: Alert[]): { rows: Alert[]; started: (a: Alert) => void; up: (a: Alert) => boolean } {
  const [sent, setSent] = useState<{ alert: Alert; at: number }[]>([]);
  const listed = new Set(list.map((a) => a.id));
  const left = sent.filter((s) => !listed.has(s.alert.id));
  const key = left.map((s) => s.alert.id).join();
  useEffect(() => {
    if (!key) return;
    const read = setTimeout(() => setSent((all) => all.filter((s) => !key.split(',').includes(s.alert.id))), SAID_MS);
    return () => clearTimeout(read);
  }, [key]);
  const rows = [...list];
  for (const s of left) rows.splice(s.at, 0, s.alert);
  return {
    rows,
    started: (a) => setSent((all) => [...all.filter((s) => s.alert.id !== a.id), { alert: a, at: Math.max(0, list.findIndex((x) => x.id === a.id)) }]),
    up: (a) => !listed.has(a.id),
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
