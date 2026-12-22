import { useEffect, useState } from 'react';
import { getJson } from '../../lib/get-json.ts';
import { THRESHOLDS, type ThresholdState } from '../../../shared/setup.ts';
import { useStore } from '../../lib/store.tsx';
import { useAppearance } from '../../lib/appearance.ts';
import { t as tr } from '../../lib/i18n.ts';
import { Section } from '../../components/ui.tsx';
import { Busy } from '../../components/Busy.tsx';
import { LoadFailed } from '../../components/LoadFailed.tsx';

// Numbers typed but not saved, kept while you look at another tab.
let alertsDraft: Record<string, string> | null = null;

/** Settings, Alerts: thresholds with sensible defaults, one form, saved together. */
export function Thresholds() {
  const { snap } = useStore();
  const readOnly = !!snap?.readOnly;
  const { temp: unit } = useAppearance();
  const [state, setState] = useState<ThresholdState[] | null>(null);
  const [values, setValuesNow] = useState<Record<string, string>>({});
  const setValues = (v: Record<string, string>) => {
    alertsDraft = v;
    setValuesNow(v);
  };
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const take = (list: ThresholdState[], keep?: Record<string, string> | null) => {
    setState(list);
    alertsDraft = null;
    setValuesNow({ ...Object.fromEntries(list.map((t) => [t.name, t.value])), ...keep });
    if (keep) alertsDraft = keep;
  };
  const [loadErr, setLoadErr] = useState('');
  const load = () =>
    getJson<{ thresholds?: ThresholdState[] }>('/api/setup/thresholds').then((r) =>
      'data' in r && Array.isArray(r.data.thresholds) ? take(r.data.thresholds, alertsDraft) : setLoadErr(('error' in r && r.error) || tr("Can't reach Patchboard.")),
    );
  useEffect(() => {
    void load();
  }, []);
  if (!state)
    return loadErr ? (
      <Section title={THRESHOLDS[0].group}>
        <LoadFailed text={loadErr} retry={load} />
      </Section>
    ) : null;
  const changed = state.some((t) => !t.locked && (values[t.name] ?? '') !== t.value);
  // A number outside its range is caught at the field, before Save.
  const outside = (t: (typeof THRESHOLDS)[number]) => {
    const v = (values[t.name] ?? '').trim();
    if (t.kind !== 'number' || !v || state.find((x) => x.name === t.name)?.locked) return false;
    const n = Number(v);
    return !Number.isFinite(n) || (t.min !== undefined && n < t.min) || (t.max !== undefined && n > t.max);
  };
  // A warning at or above its alarm would never show: say so at the warning.
  const above = (t: (typeof THRESHOLDS)[number]) => {
    if (!t.name.includes('_WARN')) return false;
    const pair = THRESHOLDS.find((x) => x.name === t.name.replace('_WARN', '_CRIT'));
    if (!pair || outside(t) || outside(pair)) return false;
    const num = (x: (typeof THRESHOLDS)[number]) => Number((values[x.name] ?? '').trim() || x.default);
    return num(t) >= num(pair);
  };
  const invalid = THRESHOLDS.some((t) => outside(t) || above(t));
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const body = Object.fromEntries(state.filter((t) => !t.locked).map((t) => [t.name, values[t.name] ?? '']));
      const res = await fetch('/api/setup/thresholds', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-patchboard': 'action' }, body: JSON.stringify(body) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
      take(j.thresholds);
      setMsg({ ok: true, text: tr('Saved. Needs attention uses the new numbers now.') });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  // Drive temperatures are stored in °C; show the °F equivalent beside them.
  const asF = (c: string) => (c && Number.isFinite(Number(c)) ? `${Math.round(Number(c) * 1.8 + 32)}°F` : '');
  // Thresholds for things this server has: no tire pressures without a car.
  const has = (ids: string[]) => ids.some((id) => !!snap?.sources[id as keyof NonNullable<typeof snap>['sources']]);
  const shown = (g: string) => (g === 'Car' ? has(['tessie']) : g === 'Sync' ? has(['syncthing']) : g === 'Drives' ? has(['truenas', 'scrutiny', 'unraid', 'synology', 'qnap']) : true);
  const groups = [...new Set(THRESHOLDS.map((t) => t.group))].filter(shown);
  return (
    <>
      {groups.map((g) => (
        <Section key={g} title={g}>
          <div className="thresholds">
            {THRESHOLDS.filter((t) => t.group === g).map((t) => {
              const st = state.find((x) => x.name === t.name)!;
              return (
                <label key={t.name} className="threshold">
                  <span className="threshold-label">{tr(t.label)}</span>
                  <span className="threshold-input">
                    {st.locked ? (
                      <span className="setup-locked">
                        {tr('{value} (set in the environment, {name})', { value: `${st.value || tr('none')} ${t.unit ?? ''}`.trim(), name: t.name })}
                      </span>
                    ) : (
                      <>
                        <input
                          className={`field ${t.kind === 'number' ? 'field-num' : ''}`}
                          type={t.kind === 'number' ? 'number' : 'text'}
                          inputMode={t.kind === 'number' ? 'numeric' : undefined}
                          min={t.min}
                          max={t.max}
                          placeholder={t.kind === 'list' ? 'example.com' : t.kind === 'pairs' ? 'Laptop=7' : t.default}
                          value={values[t.name] ?? ''}
                          disabled={readOnly}
                          aria-invalid={outside(t) || above(t) || undefined}
                          aria-describedby={`hint-${t.name}`}
                          onChange={(e) => setValues({ ...values, [t.name]: e.target.value })}
                        />
                        {t.unit && <span className="threshold-unit">{tr(t.unit)}</span>}
                        {t.unit === '°C' && unit === 'f' && <span className="threshold-unit">{asF(values[t.name] ?? '')}</span>}
                      </>
                    )}
                  </span>
                  <small className="threshold-hint" id={`hint-${t.name}`}>
                    {outside(t) && <span className="crit-text" role="alert">{tr('Between {min} and {max}.', { min: String(t.min), max: String(t.max) })} </span>}
                    {above(t) && <span className="crit-text" role="alert">{tr('Lower than the alarm.')} </span>}
                    {tr(t.hint)}
                    {t.kind === 'number' && !st.locked && ` ${tr('Default {value}.', { value: `${t.default}${t.unit === '°C' ? '°C' : t.unit?.startsWith('%') ? '%' : t.unit === 'days' && t.default === '1' ? ` ${tr('day')}` : t.unit ? ` ${tr(t.unit)}` : ''}` })}`}
                  </small>
                </label>
              );
            })}
          </div>
        </Section>
      ))}
      {!readOnly && (
        <div className={`thresholds-save${changed ? ' is-changed' : ''}`}>
          <button type="button" className="button" disabled={!changed || invalid} aria-disabled={busy || undefined} onClick={() => !busy && void save()}>
            <Busy on={!!(busy)} word={tr('Saving...')}>{tr('Save')}</Busy>
          </button>
          {changed && (
            <button type="button" className="text-button" onClick={() => take(state)}>
              {tr('Undo changes')}
            </button>
          )}
          {/* A problem is announced and reads as one; a confirmation is a quiet note. */}
          {msg && <span className={msg.ok ? 'settings-note' : 'crit-text'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</span>}
        </div>
      )}
    </>
  );
}
