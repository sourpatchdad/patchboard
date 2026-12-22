import { useEffect, useState } from 'react';
import { getJson } from '../../lib/get-json.ts';
import { useStore } from '../../lib/store.tsx';
import { agoLong } from '../../lib/format.ts';
import { t as tr, tx } from '../../lib/i18n.ts';
import { HoldButton } from '../../components/Hold.tsx';
import { Section } from '../../components/ui.tsx';
import { ACTION } from './action.ts';
import { LoadFailed } from '../../components/LoadFailed.tsx';

/**
 * Keys pasted for live numbers and API numbers widgets. Names and dates only:
 * the server never sends a value back, so this list is safe to show.
 */
export function SavedSecrets() {
  const readOnly = !!useStore().snap?.readOnly;
  const [list, setList] = useState<{ name: string; at: number }[] | null>(null);
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [err, setErr] = useState('');
  const [loadErr, setLoadErr] = useState('');
  const load = async () => {
    const r = await getJson<{ name: string; at: number }[]>('/api/secrets');
    if ('data' in r && Array.isArray(r.data)) {
      setList(r.data);
      setLoadErr('');
    } else setLoadErr(('error' in r && r.error) || tr("Can't reach Patchboard."));
  };
  useEffect(() => {
    void load();
  }, []);
  const add = async () => {
    setErr('');
    const n = name.trim().toUpperCase().replace(/[^A-Z0-9_]+/g, '_');
    const res = await fetch(`/api/secrets/${n}`, { method: 'PUT', headers: ACTION, body: JSON.stringify({ value }) }).catch(() => null);
    if (!res?.ok) return setErr(((await res?.json().catch(() => ({}))) as { error?: string } | undefined)?.error ?? tr("Can't reach Patchboard. Try again."));
    setName('');
    setValue('');
    await load();
  };
  const remove = async (n: string) => {
    const res = await fetch(`/api/secrets/${n}`, { method: 'DELETE', headers: ACTION }).catch(() => null);
    if (!res?.ok) setLoadErr(((await res?.json().catch(() => ({}))) as { error?: string } | undefined)?.error ?? tr("Can't reach Patchboard. Try again."));
    else await load();
  };
  if (!list)
    return loadErr ? (
      <Section title="Saved secrets">
        <LoadFailed text={loadErr} retry={load} />
      </Section>
    ) : null;
  return (
    <Section title="Saved secrets" count={list.length ? String(list.length) : undefined}>
      {loadErr && <LoadFailed text={loadErr} retry={load} />}
      <p className="settings-note">
        {tx('Keys you pasted for live numbers. Patchboard keeps them on the server and never shows them again. An API numbers widget can use one as {ref}.', {
          ref: <code>{'${secret:NAME}'}</code>,
        })}
      </p>
      {list.length > 0 && (
        <ul className="audit keys">
          {list.map((k) => (
            <li key={k.name}>
              <span className="mono">{k.name}</span>
              <time>{agoLong(k.at)}</time>
              {!readOnly && (
                <HoldButton className="text-button" danger hint={tr('Hold to remove. Anything using it stops working.')} onConfirm={() => void remove(k.name)}>
                  {tr('Remove')}
                </HoldButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <div className="key-add">
          <input className="field mono" value={name} placeholder="NAME" aria-label={tr('Key name')} onChange={(e) => setName(e.target.value)} />
          <input className="field mono" type="password" autoComplete="off" value={value} placeholder={tr('Paste the key')} aria-label={tr('Key')} onChange={(e) => setValue(e.target.value)} />
          <button type="button" className="button button-quiet" disabled={!name.trim() || !value.trim()} onClick={() => void add()}>
            {tr('Save key')}
          </button>
          {err && <span className="crit-text" role="alert">{err}</span>}
        </div>
      )}
    </Section>
  );
}
