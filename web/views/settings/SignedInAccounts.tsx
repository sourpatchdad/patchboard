import { useEffect, useState } from 'react';
import { send, sendOr } from '../../lib/send.ts';
import { getJson } from '../../lib/get-json.ts';
import { locale } from '../../lib/region.ts';
import { useStore } from '../../lib/store.tsx';
import { t as tr, tn, tx } from '../../lib/i18n.ts';
import { ConnectOne } from '../../components/ConnectOne.tsx';
import { Section } from '../../components/ui.tsx';
import { LoadFailed } from '../../components/LoadFailed.tsx';

interface TraktStatus {
  configured: boolean;
  canConnect: boolean;
  connected: boolean;
  user?: string;
  expiresAt?: number;
  pending?: { userCode: string; verifyUrl: string; expiresAt: number };
  error?: string;
}

/** Trakt sign-in: shows the code to type at trakt.tv/activate and waits. */
export function SignedInAccounts() {
  const readOnly = !!useStore().snap?.readOnly;
  const [s, setS] = useState<TraktStatus | null>(null);
  const [err, setErr] = useState('');
  const [loadErr, setLoadErr] = useState('');
  const load = async () => {
    const r = await getJson<TraktStatus>('/api/trakt');
    if ('data' in r) {
      setS(r.data);
      setLoadErr('');
    } else setLoadErr(r.error ?? tr("Can't reach Patchboard."));
  };

  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (!s?.pending) return;
    const t = setInterval(() => void load(), 3000);
    return () => clearInterval(t);
  }, [s?.pending?.userCode]);

  const connect = async () => {
    setErr('');
    const sent = await send('/api/trakt/connect', { act: true, ms: 30_000 });
    if (!sent.ok) setErr(typeof sent.body?.error === 'string' ? sent.error : tr("Couldn't start the Trakt sign-in. Try again."));
    await load();
  };
  const disconnect = async () => {
    setErr('');
    const failed = await sendOr('/api/trakt/disconnect', { act: true });
    if (failed) setErr(failed);
    await load();
  };

  if (!s)
    return loadErr ? (
      <Section title="Signed-in accounts">
        <LoadFailed text={loadErr} retry={load} />
      </Section>
    ) : null;
  return (
    <Section title="Signed-in accounts">
      {loadErr && <LoadFailed text={loadErr} retry={load} />}
      <dl className="ledger">
        <div className="ledger-row">
          <dt>Trakt</dt>
          <dd>
            {!s.configured ? (
              <span className="ledger-aside">
                {tr('Add your Trakt app\'s Client ID first.')} <ConnectOne sources={['trakt']} label={tr('Add it')} />
              </span>
            ) : s.pending ? (
              <span className="trakt-code">
                {tx('Go to {link} and enter {code}', {
                  link: (
                    <a href={s.pending.verifyUrl} target="_blank" rel="noreferrer">
                      {s.pending.verifyUrl.replace(/^https?:\/\//, '')}
                    </a>
                  ),
                  code: <code className="big-code">{s.pending.userCode}</code>,
                })}
                <span className="ledger-aside">
                  {tn(Math.max(0, Math.round((s.pending.expiresAt - Date.now()) / 60_000)), 'Waiting. The code works for {n} more minute.', 'Waiting. The code works for {n} more minutes.')}
                </span>
              </span>
            ) : s.connected ? (
              <>
                <span>{s.user ? tx('Connected as {user}', { user: <span className="mono">{s.user}</span> }) : tr('Connected')}</span>
                {s.expiresAt && <span className="ledger-aside">{tr('renews on its own, next by {date}', { date: new Date(s.expiresAt).toLocaleDateString(locale()) })}</span>}
                {s.canConnect && !readOnly && (
                  <button type="button" className="text-button" onClick={() => void disconnect()}>
                    {tr('Disconnect')}
                  </button>
                )}
              </>
            ) : (
              <>
                <span className="ledger-aside">{tr('Not connected.')}</span>
                {s.canConnect && !readOnly && (
                  <button type="button" className="button button-quiet" onClick={() => void connect()}>
                    {tr('Connect Trakt')}
                  </button>
                )}
              </>
            )}
            {(err || s.error) && <span className="ledger-note">{err || s.error}</span>}
          </dd>
        </div>
      </dl>
    </Section>
  );
}
