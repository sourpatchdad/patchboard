// The "Live number" part of an app's edit form: pick the app's preset (or any
// JSON API), choose the value, test it. When the app's integration is set up
// in Settings, Connections, the number uses that address and key, referenced
// as ${setup:SONARR_URL} and ${setup:SONARR_KEY}, so nothing is typed twice.
// Otherwise the key is pasted once, goes to the server's key store and is
// referenced as ${secret:APP_NAME}. Either way the browser never gets it back.

import { send, sendOr } from '../lib/send.ts';
import { useEffect, useRef, useState } from 'react';
import { FORMATS, type FieldFormat, type JsonWidgetConfig, SETUP_BASE } from '../../shared/jsonwidget.ts';
import { PRESETS, presetFor, presetRequest, secretName } from '../../shared/presets.ts';
import type { SetupIntegration } from '../../shared/setup.ts';
import type { Service } from '../../shared/types.ts';
import { formatValue, WAYS } from '../board/JsonWidget.tsx';
import { integrationOf, isConnected } from '../lib/connect.ts';
import { t, tx } from '../lib/i18n.ts';
import { useStore } from '../lib/store.tsx';
import { Button } from './Button.tsx';
import { LocalhostNote } from './LocalhostNote.tsx';

export interface LiveDraft {
  mode: string;
  base: string;
  key: string;
  valueIdx: number;
  url: string;
  header: string;
  path: string;
  format: FieldFormat;
  label: string;
  /** The app's integration, when its address and key are saved: their variable names. */
  conn?: { name: string; preset: string; url: string; key?: string };
  /** False when this tile should use its own address and key instead. */
  useConn?: boolean;
}

/** A preset sends its key as one plain value the integration's key can fill. */
const takesSetupKey = (p: (typeof PRESETS)[number]) => !p.auth || p.auth.kind === 'header' || p.auth.kind === 'query';


/** Start from a saved setup, or suggest the app's preset. */
export function liveDraft(app: { name: string; href?: string; container?: string; icon?: string }, cfg?: JsonWidgetConfig): LiveDraft {
  const base = /^https?:\/\//.test(app.href ?? '') ? app.href!.replace(/\/+$/, '') : '';
  const empty: LiveDraft = { mode: '', base, key: '', valueIdx: 0, url: '', header: '', path: '', format: 'number', label: '' };
  if (!cfg) return { ...empty, mode: '' };
  const p = PRESETS.find((x) => x.id === cfg.title);
  const f = cfg.fields[0];
  if (p) {
    const valueIdx = Math.max(0, p.values.findIndex((v) => v.path === f?.path));
    // Saved to use the integration's own address and key.
    if (SETUP_BASE.test(cfg.url)) return { ...empty, mode: p.id, valueIdx, useConn: true };
    const at = cfg.url.indexOf(p.path.split('?')[0]);
    return { ...empty, mode: p.id, base: at > 0 ? cfg.url.slice(0, at) : base, valueIdx, useConn: false };
  }
  const sec = `\${secret:${secretName(app.name)}}`;
  const [h, v] = Object.entries(cfg.headers)[0] ?? [];
  return {
    ...empty,
    mode: 'custom',
    url: cfg.url.replace(sec, '{key}'),
    header: h ? `${h}: ${v.replace(sec, '{key}')}` : '',
    path: f?.path ?? '',
    format: f?.format ?? 'number',
    label: f?.label ?? '',
  };
}

/** The number goes through the app's integration: it's set up, this is its preset, and the tile hasn't opted out. */
export function usesConn(d: LiveDraft, p: (typeof PRESETS)[number]): boolean {
  return !!d.conn && d.conn.preset === p.id && d.useConn !== false && takesSetupKey(p) && (!p.auth || !!d.conn.key);
}

/** The setup to save, or null for none. Throws a plain-words message when incomplete. */
export function liveConfig(appName: string, d: LiveDraft): JsonWidgetConfig | null {
  if (!d.mode) return null;
  const secret = secretName(appName);
  const ref = `\${secret:${secret}}`;
  if (d.mode === 'custom') {
    if (!/^https?:\/\//.test(d.url)) throw new Error(t('The API address needs to start with http:// or https://'));
    if (!d.path.trim()) throw new Error(t('Say where the number is in the response, like {path}', { path: 'data.count' }));
    const headers: Record<string, string> = {};
    const i = d.header.indexOf(':');
    if (i > 0) headers[d.header.slice(0, i).trim()] = d.header.slice(i + 1).trim().replace('{key}', ref);
    return { title: 'custom', url: d.url.trim().replace('{key}', ref), headers, interval: 60, fields: [{ label: d.label.trim() || d.path.trim().split('.').pop() || 'value', path: d.path.trim(), format: d.format }] };
  }
  const p = PRESETS.find((x) => x.id === d.mode);
  if (!p) return null;
  const v = p.values[d.valueIdx] ?? p.values[0];
  const fields = [{ label: v.label, path: v.path, format: v.format, scale: v.scale }];
  if (usesConn(d, p)) {
    const c = d.conn!;
    return { title: p.id, ...presetRequest(p, `\${setup:${c.url}}`, secret, c.key ? `\${setup:${c.key}}` : undefined), interval: 60, fields };
  }
  if (!/^https?:\/\//.test(d.base)) throw new Error(t('Give the address of {app}, like {url}', { app: p.name, url: 'http://192.168.1.10:8096' }));
  return { title: p.id, ...presetRequest(p, d.base.trim(), secret), interval: 60, fields };
}

/** Save a typed key. Resolves to an error message, or null. */
export async function saveKey(appName: string, key: string): Promise<string | null> {
  if (!key.trim()) return null;
  return sendOr(`/api/secrets/${secretName(appName)}`, { method: 'PUT', body: { value: key } });
}

export function LiveNumberFields({ app, d, onChange }: { app: { name: string; href?: string; container?: string; icon?: string }; d: LiveDraft; onChange: (d: LiveDraft) => void }) {
  const [hasKey, setHasKey] = useState(false);
  const [test, setTest] = useState<{ text?: string; error?: string; sample?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const suggested = presetFor(app);
  // A connected app's tile already shows its own number, so the first choice says so.
  const { snap } = useStore();
  const ownIntegration = integrationOf(app as Service);
  const own = snap && ownIntegration && isConnected(snap, ownIntegration) ? ownIntegration.name : '';
  const preset = PRESETS.find((x) => x.id === d.mode);
  const linked = !!preset && usesConn(d, preset);
  // Its integration's connection would fit this preset, whether or not the tile uses it.
  const canLink = !!preset && !!d.conn && d.conn.preset === preset.id && takesSetupKey(preset);
  const needsKey = d.mode === 'custom' ? /\{key\}/.test(d.url + d.header) : !!preset?.auth && !linked;
  const latest = useRef(d);
  latest.current = d;

  useEffect(() => {
    void (async () => {
      try {
        const list = (await (await fetch('/api/secrets')).json()) as { name: string }[];
        setHasKey(list.some((s) => s.name === secretName(app.name)));
      } catch {
        /* unknown; the field won't say "saved" */
      }
    })();
  }, [app.name]);

  // The app's integration, when Settings, Connections has its address and
  // key: the number can use them instead of asking again. Only names come
  // back from the server, never the values.
  useEffect(() => {
    const integration = integrationOf(app as Service);
    if (!integration || !suggested || !takesSetupKey(suggested)) return;
    void (async () => {
      try {
        const { integrations } = (await (await fetch('/api/setup/integrations')).json()) as { integrations: SetupIntegration[] };
        const fields = integrations.find((i) => i.id === integration.id)?.fields ?? [];
        const url = fields.find((f) => f.name.endsWith('_URL') && f.set)?.name;
        const key = fields.find((f) => f.kind === 'secret' && f.required && f.set)?.name;
        if (url && (key || !suggested.auth)) onChange({ ...latest.current, conn: { name: integration.name, preset: suggested.id, url, ...(key ? { key } : {}) } });
      } catch {
        /* unknown; the tile asks for its own address and key */
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [app.name]);

  const run = async () => {
    setTest(null);
    let cfg: JsonWidgetConfig | null;
    try {
      cfg = liveConfig(app.name, d);
    } catch (e) {
      return setTest({ error: (e as Error).message });
    }
    if (!cfg) return;
    setBusy(true);
    const keyErr = await saveKey(app.name, d.key);
    if (keyErr) {
      setBusy(false);
      return setTest({ error: keyErr });
    }
    if (d.key) {
      setHasKey(true);
      onChange({ ...d, key: '' });
    }
    const sent = await send<{ values?: { value: unknown }[]; error?: string; sample?: string }>('/api/widgets/preview', { body: cfg, act: true, ms: 30_000 });
    setBusy(false);
    if (!sent.ok) return setTest({ error: sent.error, sample: typeof sent.body?.sample === 'string' ? sent.body.sample : undefined });
    const body = sent.data;
    if (body.error) return setTest({ error: body.error, sample: body.sample });
    const value = body.values?.[0]?.value;
    setTest({
      text: value == null ? t('Connected, but nothing at that path') : `${formatValue(value, cfg.fields[0])} ${cfg.fields[0].label}`.trim(),
      sample: d.mode === 'custom' ? body.sample : undefined,
    });
  };

  return (
    <div className="ws-row live-number">
      <span id="live-number-label">{t('Live number on its tile')}</span>
      <select className="field" aria-labelledby="live-number-label" value={d.mode} onChange={(e) => (setTest(null), onChange({ ...d, mode: e.target.value, valueIdx: 0 }))}>
        <option value="">{own ? t('The number {app} shows itself', { app: own }) : t('Status only: up, and how fast it answers')}</option>
        {suggested && <option value={suggested.id}>{t('{app} (suggested)', { app: suggested.name })}</option>}
        {PRESETS.filter((p) => p.id !== suggested?.id).map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
        <option value="custom">{t('Any JSON API')}</option>
      </select>

      {preset && (
        <>
          {linked ? (
            <p className="live-conn">
              {t('Uses the {app} connection.', { app: d.conn!.name })}{' '}
              <button type="button" className="text-button" onClick={() => (setTest(null), onChange({ ...d, useConn: false }))}>
                {t('Use another address')}
              </button>
            </p>
          ) : (
            <>
              <label>
                <span>{t('{app} address', { app: preset.name })}</span>
                <input className="field mono" value={d.base} placeholder="http://192.168.1.10:8096" onChange={(e) => onChange({ ...d, base: e.target.value })} />
                <LocalhostNote address={d.base} />
              </label>
              {canLink && (
                <button type="button" className="text-button live-conn-use" onClick={() => (setTest(null), onChange({ ...d, useConn: true }))}>
                  {t('Use the {app} connection instead', { app: d.conn!.name })}
                </button>
              )}
            </>
          )}
          <label>
            <span>{t('Show')}</span>
            <select className="field" value={d.valueIdx} onChange={(e) => onChange({ ...d, valueIdx: Number(e.target.value) })}>
              {preset.values.map((v, i) => (
                <option key={v.path} value={i}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
        </>
      )}

      {d.mode === 'custom' && (
        <>
          <label>
            <span>{t('API address that returns JSON. Put {key} where the key goes, if it goes in the address.', { key: '{key}' })}</span>
            <input className="field mono" value={d.url} placeholder="http://192.168.1.10/api/stats?token={key}" onChange={(e) => onChange({ ...d, url: e.target.value })} />
            <LocalhostNote address={d.url} />
          </label>
          <label>
            <span>{t('Header, if the key goes in one')}</span>
            <input className="field mono" value={d.header} placeholder="X-Api-Key: {key}" onChange={(e) => onChange({ ...d, header: e.target.value })} />
          </label>
          <div className="live-grid">
            <label>
              <span>{t('Where the number is')}</span>
              <input className="field mono" value={d.path} placeholder="data.count" onChange={(e) => onChange({ ...d, path: e.target.value })} />
            </label>
            <label>
              <span>{t('Shown as')}</span>
              <select className="field" value={d.format} onChange={(e) => onChange({ ...d, format: e.target.value as FieldFormat })}>
                {FORMATS.map((f) => (
                  <option key={f} value={f}>
                    {t(WAYS[f])}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{tx('Followed by {optional}', { optional: <em>{t('optional')}</em> })}</span>
              <input className="field" value={d.label} placeholder="users" maxLength={40} onChange={(e) => onChange({ ...d, label: e.target.value })} />
            </label>
          </div>
        </>
      )}

      {d.mode && needsKey && (
        <label>
          <span>
            {preset?.keyHelp ? t('Key. Where to find it: {where}.', { where: preset.keyHelp }) : t('Key')}
            {hasKey && !d.key ? ` ${t('One is saved; paste a new one to replace it.')}` : ''}
          </span>
          <input className="field mono" type="password" autoComplete="off" value={d.key} placeholder={hasKey ? `••••••••  ${t('saved')}` : t('Paste it here')} onChange={(e) => onChange({ ...d, key: e.target.value })} />
        </label>
      )}

      {d.mode && (
        <div className="live-test">
          <Button kind="quiet" busy={busy} working={t('Testing...')} onClick={() => void run()}>
            {t('Test')}
          </Button>
          {test?.text && <span className="ok-text">{test.text}</span>}
          {test?.error && <span className="crit-text" role="alert">{test.error}</span>}
        </div>
      )}
      {test?.sample && <pre className="jw-sample">{test.sample}</pre>}
    </div>
  );
}
