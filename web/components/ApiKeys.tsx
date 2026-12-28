// Settings, Connections, Sign-in and keys: keys for the read-only API, one per
// script or AI tool. A new key shows once, with the lines that use it.

import { send, sendOr } from '../lib/send.ts';
import { useEffect, useState } from 'react';
import { getJson } from '../lib/get-json.ts';
import type { ApiKeyInfo } from '../../shared/types.ts';
import { agoLong } from '../lib/format.ts';
import { HELP } from '../lib/docs.ts';
import { useStore } from '../lib/store.tsx';
import { HoldButton } from './Hold.tsx';
import { Section } from './ui.tsx';
import { t as tr, tx } from '../lib/i18n.ts';
import { copyText } from '../lib/copy.ts';
import { LoadFailed } from './LoadFailed.tsx';


function Copyable({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="device-copy">
      <input className="field mono" readOnly value={text} aria-label={label} onFocus={(e) => e.currentTarget.select()} />
      <button
        type="button"
        className="button button-quiet"
        onClick={async (e) => {
          if (await copyText(text)) return setCopied(true);
          // Refused: select the field so it copies by hand.
          (e.currentTarget.previousElementSibling as HTMLInputElement | null)?.select();
        }}
      >
        {copied ? tr('Copied') : tr('Copy')}
      </button>
    </div>
  );
}

export function ApiKeys() {
  const readOnly = !!useStore().snap?.readOnly;
  const [list, setList] = useState<ApiKeyInfo[] | null>(null);
  const [name, setName] = useState('');
  const [made, setMade] = useState<{ key: string; name: string } | null>(null);
  const [err, setErr] = useState('');
  const [loadErr, setLoadErr] = useState('');
  const load = async () => {
    const r = await getJson<{ keys?: ApiKeyInfo[] }>('/api/keys');
    if ('data' in r && Array.isArray(r.data.keys)) {
      setList(r.data.keys);
      setLoadErr('');
    } else setLoadErr(('error' in r && r.error) || tr("Can't reach Patchboard."));
  };
  useEffect(() => {
    void load();
  }, []);
  const add = async () => {
    setErr('');
    const sent = await send<{ key: string }>('/api/keys', { body: { name } });
    if (!sent.ok) {
      // It may be there after all, without its key on screen: show the list, so it can be removed.
      if (sent.late) void load();
      return setErr(sent.error);
    }
    setMade({ key: sent.data.key, name: name.trim() });
    setName('');
    await load();
  };
  const revoke = async (id: string) => {
    const failed = await sendOr(`/api/keys/${id}`, { method: 'DELETE' });
    if (failed) setLoadErr(failed);
    else await load();
  };
  if (!list)
    return loadErr ? (
      <Section title="API keys">
        <LoadFailed text={loadErr} retry={load} />
      </Section>
    ) : null;
  const mcp = `${location.origin}/api/v1/mcp`;

  return (
    <Section title="API keys" count={list.length ? String(list.length) : undefined}>
      {loadErr && <LoadFailed text={loadErr} retry={load} />}
      <p className="settings-note">
        {tr("For scripts and AI tools: a key reads what needs you, the containers, the server and any widget's number, and changes nothing.")}{' '}
        <a href={HELP.api} target="_blank" rel="noreferrer">
          {tr('The API and MCP')}
        </a>
      </p>
      {made && (
        <div className="api-key-made" role="status">
          <p>
            {tx('The key for {name}. Patchboard shows it only now.', { name: <strong>{made.name}</strong> })}
          </p>
          <Copyable text={made.key} label={tr('API key for {name}', { name: made.name })} />
          <p className="settings-note">{tr('Claude Code, as an MCP server:')}</p>
          <Copyable text={`claude mcp add --transport http patchboard ${mcp} --header "Authorization: Bearer ${made.key}"`} label={tr('Command to add Patchboard to Claude Code')} />
        </div>
      )}
      {list.length > 0 && (
        <ul className="audit keys">
          {list.map((k) => (
            <li key={k.id}>
              <span>{k.name}</span>
              <time>{k.lastUsed ? tr('Used {when}', { when: agoLong(k.lastUsed) }) : tr('Not used yet')}</time>
              {!readOnly && (
                <HoldButton className="text-button" danger hint={tr('Hold to revoke. Anything using it stops working.')} onConfirm={() => void revoke(k.id)}>
                  {tr('Revoke')}
                </HoldButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <form
          className="api-key-add"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <input className="field" value={name} maxLength={40} placeholder={tr('What will use it')} aria-label={tr('API key name')} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="button button-quiet" disabled={!name.trim()}>
            {tr('Make a key')}
          </button>
          {err && (
            <span className="crit-text" role="alert">
              {err}
            </span>
          )}
        </form>
      )}
    </Section>
  );
}
