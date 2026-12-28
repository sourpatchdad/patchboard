// Start, stop and restart. Stop and restart take a press and hold, so a
// stray click or a pocket tap can't take an app down; start is one click.

import { sendOr, sendOrThrow, SLOW_MS } from '../lib/send.ts';
import { t } from '../lib/i18n.ts';
import { useEffect, useRef, useState } from 'react';
import { HoldButton } from './Hold.tsx';

export type Action = 'start' | 'stop' | 'restart';

export const VERB: Record<Action, [string, string]> = {
  start: ['Start', 'Starting'],
  stop: ['Stop', 'Stopping'],
  restart: ['Restart', 'Restarting'],
};

export function ContainerActions({ name, running, self, onSent, locked }: { name: string; running: boolean; self?: boolean; onSent?: (action: Action) => void; locked?: boolean }) {
  const [busy, setBusy] = useState<Action | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!result) return;
    const t = setTimeout(() => setResult(null), 6000);
    return () => clearTimeout(t);
  }, [result]);

  const run = async (action: Action) => {
    setBusy(action);
    setResult(null);
    try {
      await sendOrThrow(`/api/containers/${encodeURIComponent(name)}/action`, { body: { action }, act: true, ms: SLOW_MS });
      if (onSent) onSent(action);
      else setResult({ ok: true, text: `${VERB[action][0]} sent.` });
    } catch (err) {
      // Restarting Patchboard itself drops this request; the page reconnects.
      if (self && action !== 'start') setResult({ ok: true, text: 'Patchboard is restarting. This page reconnects on its own.' });
      else setResult({ ok: false, text: `${VERB[action][0]} failed: ${(err as Error).message}` });
    } finally {
      setBusy(null);
    }
  };

  const actions: Action[] = running ? ['restart', 'stop'] : ['start'];
  return (
    <div className="ctr-actions">
      {actions.map((a) =>
        a === 'start' ? (
          <button key={a} type="button" className="button button-quiet" disabled={locked} aria-disabled={!!busy || undefined} onClick={() => !busy && void run(a)} aria-live="polite">
            {busy === a ? `${VERB[a][1]}...` : VERB[a][0]}
          </button>
        ) : (
          <HoldButton key={a} danger={a === 'stop'} disabled={!!busy || locked} hint={`Hold to ${VERB[a][0].toLowerCase()}`} onConfirm={() => void run(a)}>
            {busy === a ? `${VERB[a][1]}...` : VERB[a][0]}
          </HoldButton>
        ),
      )}
      {result && <span className={`ctr-actions-result ${result.ok ? '' : 'crit-text'}`}>{result.text}</span>}
    </div>
  );
}

/** Start, beside a stopped container's line in Needs attention: one click, as on its page. */
export function StartButton({ name }: { name: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await sendOrThrow(`/api/containers/${encodeURIComponent(name)}/action`, { body: { action: 'start' }, act: true, ms: SLOW_MS });
      // Stays busy: the line leaves the list when the container is up.
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="text-button alert-ignore alert-start" aria-label={`${VERB.start[0]} ${name}`} aria-disabled={busy || undefined} onClick={() => !busy && void send()} aria-live="polite">
        {busy ? `${VERB.start[1]}...` : VERB.start[0]}
      </button>
      {error && <span className="crit-text" role="alert">{error}</span>}
    </>
  );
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
      <HoldButton className="text-button alert-ignore" danger hint={`Hold to stop ${name}`} onConfirm={() => void send()}>
        {busy ? `${VERB.stop[1]}...` : VERB.stop[0]}
      </HoldButton>
      {error && <span className="crit-text" role="alert">{error}</span>}
    </>
  );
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
        title={ignored ? `Report ${name} again while it is offline` : 'Off on purpose: no alert until it is online again'}
        onClick={() => void send({ ignore: !ignored })}
      >
        {ignored ? t('Report again') : t('Ignore')}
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
