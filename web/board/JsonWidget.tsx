// "API numbers": up to four values from any JSON API. The view asks the
// server for its widget by id (never by URL). Test, in its settings, tries an
// unsaved one through the server, and the card shows what came back.

import { send } from '../lib/send.ts';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { FORMATS, type FieldFormat, type JsonField, type JsonWidgetConfig, toneFor } from '../../shared/jsonwidget.ts';
import { ago, agoLong, duration, size } from '../lib/format.ts';
import { Note } from '../components/Rows.tsx';
import { Empty, Section } from '../components/ui.tsx';
import { locale } from '../lib/region.ts';
import { Button } from '../components/Button.tsx';
import { Field } from '../components/Field.tsx';
import { Stepper } from '../components/Stepper.tsx';
import { msg, t, tx } from '../lib/i18n.ts';

interface Result {
  values: { label: string; value: unknown }[];
  at: number;
  error?: string;
  sample?: string;
}

export function formatValue(v: unknown, f: JsonField): string {
  if (v == null) return t('no value');
  if (f.format === 'text' || typeof v !== 'number') return `${String(v)}${f.suffix ?? ''}`;
  const n = v * (f.scale ?? 1);
  switch (f.format) {
    case 'percent':
      return `${n < 10 ? n.toFixed(1) : Math.round(n)}%`;
    case 'bytes':
      return size(n);
    case 'duration':
      return duration(n * 1000);
    case 'relative':
      return ago(n < 1e12 ? n * 1000 : n);
    default:
      return `${Math.abs(n) >= 1000 ? Math.round(n).toLocaleString(locale()) : Number.isInteger(n) ? n : n.toFixed(2)}${f.suffix ?? ''}`;
  }
}

export function parseConfig(json?: string): JsonWidgetConfig | null {
  try {
    return json ? (JSON.parse(json) as JsonWidgetConfig) : null;
  } catch {
    return null;
  }
}

// The last test of each unsaved request, for its card. Labels and limits can change after it; what is asked for can't.
const tested = new Map<string, Result>();
const watching = new Set<() => void>();
const asks = (c: JsonWidgetConfig) => JSON.stringify([c.url, c.headers, c.fields.map((f) => f.path)]);
const watch = (f: () => void) => (watching.add(f), () => void watching.delete(f));

/** The widget on the board. The server reads a saved one; an unsaved one shows its last test. */
export function JsonWidgetView({ board, id, json, saved }: { board: string; id: string; json?: string; saved: boolean }) {
  const cfg = parseConfig(json);
  const [live, setR] = useState<Result | null>(null);
  const trial = useSyncExternalStore(watch, () => (cfg && !saved ? tested.get(asks(cfg)) : undefined));
  const r = saved ? live : (trial ?? null);
  useEffect(() => {
    if (!cfg || !saved) return;
    let gone = false;
    // A failed read keeps the last values and their time, and says why it failed.
    const fail = (error: string) => !gone && setR((was) => ({ values: was?.values ?? [], at: was?.at ?? 0, error }));
    const load = async () => {
      try {
        const res = await fetch(`/api/widgets/${encodeURIComponent(board)}/${encodeURIComponent(id)}`);
        const body = (await res.json()) as Result & { error?: string };
        if (!res.ok || body.error) fail(body.error ?? t('No answer'));
        else if (!gone) setR(body);
      } catch {
        fail(t("Can't reach Patchboard"));
      }
    };
    void load();
    const timer = setInterval(load, Math.max(15, cfg.interval) * 1000);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [id, json, saved]);
  if (!cfg)
    return (
      <Section title={t('API numbers')} className="jw">
        <Empty>{t('Shows up to four numbers once it has an address.')}</Empty>
      </Section>
    );

  const have = !!r?.values.length;
  return (
    <Section title={cfg.title || t('API numbers')} count={!saved && r && !r.error ? t('Tested') : undefined} className="jw" action={cfg.href ? { label: 'Open', href: cfg.href } : undefined}>
      {!r ? (
        <Empty>{saved ? t('Loading') : t('Save the board to start')}</Empty>
      ) : (
        <>
          {have && (
            <div className="jw-values">
              {cfg.fields.map((f, i) => (
                <div className="jw-value" key={f.label + i} data-tone={toneFor(f, r.values[i]?.value)}>
                  <span className="jw-num">{formatValue(r.values[i]?.value, f)}</span>
                  <span className="jw-label">{f.label}</span>
                </div>
              ))}
            </div>
          )}
          {r.error && (
            <Note tone="warn">
              {r.error.replace(/\.$/, '')}
              {have && r.at ? `. ${t('Last answered {ago}', { ago: agoLong(r.at) })}` : ''}
            </Note>
          )}
        </>
      )}
    </Section>
  );
}

const EMPTY_FIELD: JsonField = { label: '', path: '', format: 'number' };

const NEW: JsonWidgetConfig = { title: '', url: '', headers: {}, interval: 60, fields: [EMPTY_FIELD] };
export const WAYS: Record<FieldFormat, string> = { number: msg('Number'), percent: msg('Percent'), bytes: msg('File size'), duration: msg('Length of time'), relative: msg('Time ago'), text: msg('Text') };
const linesOf = (headers?: Record<string, string>) => Object.entries(headers ?? {}).map(([k, v]) => `${k}: ${v}`).join('\n');
const headersIn = (text: string) =>
  Object.fromEntries(
    text
      .split('\n')
      .filter((l) => l.indexOf(':') > 0)
      .map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]),
  );

/** Its settings: where to ask, what to pick out of the answer, and a test. Every change reaches the card. */
export function JsonOptions({ json, onChange }: { json?: string; onChange: (json: string) => void }) {
  const start = parseConfig(json) ?? NEW;
  const [cfg, setCfg] = useState<JsonWidgetConfig>(start.fields.length ? start : { ...start, fields: [EMPTY_FIELD] });
  const [headers, setHeaders] = useState(linesOf(start.headers));
  const [answer, setAnswer] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Half a header or a value with no name yet stays here, so the form is read again only when the
  // change came from somewhere else, such as Undo.
  const mine = useRef(json);
  useEffect(() => {
    if (json === mine.current) return;
    mine.current = json;
    const now = parseConfig(json) ?? NEW;
    setCfg(now.fields.length ? now : { ...now, fields: [EMPTY_FIELD] });
    setHeaders(linesOf(now.headers));
  }, [json]);
  const full = (c: JsonWidgetConfig, text: string): JsonWidgetConfig => ({ ...c, headers: headersIn(text), fields: c.fields.filter((f) => f.label || f.path) });
  const put = (next: JsonWidgetConfig, text = headers) => {
    setCfg(next);
    setHeaders(text);
    mine.current = JSON.stringify(full(next, text));
    onChange(mine.current);
  };
  const setField = (i: number, patch: Partial<JsonField>) => put({ ...cfg, fields: cfg.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) });

  const test = async () => {
    setBusy(true);
    setError('');
    const what = full(cfg, headers);
    const sent = await send<Result>('/api/widgets/preview', { body: what, act: true, ms: 30_000 });
    setBusy(false);
    if (!sent.ok) return (setError(sent.error), setAnswer(null));
    setAnswer(sent.data);
    tested.set(asks(what), sent.data);
    watching.forEach((f) => f());
  };

  return (
    <>
      <Field label={t('Address that returns JSON')}>{(input) => <input {...input} className="field mono" inputMode="url" value={cfg.url} placeholder="http://192.168.1.10/api/stats" onChange={(e) => put({ ...cfg, url: e.target.value })} />}</Field>
      <Field label={t('Headers')} hint={tx('One per line. Paste a key as it is: Save moves it to Settings, Keys and leaves {name} here.', { name: <code>{'${secret:NAME}'}</code> })}>
        {(input) => <textarea {...input} className="field mono" rows={2} value={headers} placeholder="X-Api-Key: ..." onChange={(e) => put(cfg, e.target.value)} />}
      </Field>
      <fieldset className="jw-fields">
        <legend>{t('Values to show')}</legend>
        {cfg.fields.map((f, i) => (
          <ValueRow key={i} n={i + 1} f={f} onChange={(p) => setField(i, p)} onRemove={() => put({ ...cfg, fields: cfg.fields.length > 1 ? cfg.fields.filter((_, j) => j !== i) : [EMPTY_FIELD] })} />
        ))}
        {cfg.fields.length < 4 && <Button kind="word" onClick={() => setCfg({ ...cfg, fields: [...cfg.fields, { ...EMPTY_FIELD }] })}>{t('Add a value')}</Button>}
        <small className="ws-hint">
          {tx('A path reads into the answer with dots: {one} or {two}. Red above amber means higher is worse; below it, lower is worse.', { one: <code>queries.blocked</code>, two: <code>items[0].count</code> })}
        </small>
      </fieldset>
      <div className="jw-actions">
        <Button busy={busy || !cfg.url} working={busy ? t('Testing...') : undefined} onClick={() => void test()}>
          {t('Test')}
        </Button>
        {error && <span className="crit-text" role="alert">{error}</span>}
        {answer?.error && <span className="crit-text" role="alert">{answer.error}</span>}
      </div>
      {answer && !answer.error && (
        <details className="ws-more" open>
          <summary>{t('What came back')}</summary>
          <pre className="jw-sample" tabIndex={0}>{answer.sample}</pre>
        </details>
      )}
      <Field label={t('Name')}>{(input) => <input {...input} value={cfg.title} maxLength={60} placeholder="Pi-hole" onChange={(e) => put({ ...cfg, title: e.target.value })} />}</Field>
      <details className="ws-more">
        <summary>{t('Link and refresh')}</summary>
        <Field label={t('Its name opens')}>{(input) => <input {...input} className="field mono" inputMode="url" value={cfg.href ?? ''} placeholder="http://192.168.1.10/admin" onChange={(e) => put({ ...cfg, href: e.target.value || undefined })} />}</Field>
        <Stepper label={t('Seconds between refreshes')} value={String(cfg.interval)} usual={60} min={15} max={86_400} onChange={(v) => put({ ...cfg, interval: Number.isInteger(Number(v)) && Number(v) >= 15 && Number(v) <= 86_400 ? Number(v) : 60 })} />
      </details>
    </>
  );
}

/** A number that may be empty, or half typed. */
function Limit({ label, value, onChange }: { label: string; value?: number; onChange: (n: number | undefined) => void }) {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  const read = (s: string) => (s.trim() === '' || !Number.isFinite(Number(s)) ? undefined : Number(s));
  useEffect(() => {
    if (read(text) !== value) setText(value === undefined ? '' : String(value));
  }, [value]);
  return <Field label={label}>{(input) => <input {...input} inputMode="decimal" value={text} onChange={(e) => (setText(e.target.value), onChange(read(e.target.value)))} />}</Field>;
}

function ValueRow({ n, f, onChange, onRemove }: { n: number; f: JsonField; onChange: (p: Partial<JsonField>) => void; onRemove: () => void }) {
  return (
    <div className="jw-row" role="group" aria-label={f.label || t('Value {n}', { n })}>
      <Field label={t('Label')}>{(input) => <input {...input} value={f.label} placeholder={t('Blocked')} onChange={(e) => onChange({ label: e.target.value })} />}</Field>
      <Field label={t('Path')}>{(input) => <input {...input} className="field mono" autoCapitalize="none" value={f.path} placeholder="queries.blocked" onChange={(e) => onChange({ path: e.target.value })} />}</Field>
      <Field label={t('Format')}>
        {(input) => (
          <select {...input} value={f.format} onChange={(e) => onChange({ format: e.target.value as FieldFormat })}>
            {FORMATS.map((x) => (
              <option key={x} value={x}>
                {t(WAYS[x])}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Limit label={t('Amber at')} value={f.warn} onChange={(warn) => onChange({ warn })} />
      <Limit label={t('Red at')} value={f.crit} onChange={(crit) => onChange({ crit })} />
      <Button kind="word" onClick={onRemove} aria-label={t('Remove {name}', { name: f.label || t('Value {n}', { n }) })}>{t('Remove')}</Button>
    </div>
  );
}
