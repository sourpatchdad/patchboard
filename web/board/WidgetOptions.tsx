// A widget's options: what it shows, how much, its name and its size, in that
// order. The rest waits under More. Drawn in the editor beside the card, which
// follows every change.

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { NUMBERS, spanOf, viewsOf, type Widget, widgetInfo, widthsOf } from '../../shared/board.ts';
import { pastMost, type WidgetField } from '../../shared/fields.ts';
import { HA_WIDGETS } from '../../shared/ha.ts';
import type { FrigateData } from '../../shared/types.ts';
import { useAppearance } from '../lib/appearance.ts';
import { t, tx } from '../lib/i18n.ts';
import { containerMap } from '../lib/services.ts';
import { useStore } from '../lib/store.tsx';
import { HaPicker } from './HomeWidgets.tsx';
import { Field } from '../components/Field.tsx';
import { AlbumField, OwnPictures } from '../components/OwnPictures.tsx';
import { Segmented } from '../components/Segmented.tsx';
import { Stepper } from '../components/Stepper.tsx';
import { ClockList } from './ClockList.tsx';
import { JsonOptions } from './JsonWidget.tsx';

/** Width on the board, in columns: "1", "2", or "Full" for every column. */
export const spanLabel = (n: number, cols: number) => (n >= cols ? t('Full width') : String(n));

export function PickField({ label, hint, names, value, onChange }: { label: string; hint?: string; names: string[]; value: string; onChange: (v: string) => void }) {
  const picked = value.split('\n').map((x) => x.trim()).filter(Boolean);
  const all = [...names, ...picked.filter((p) => !names.includes(p))];
  const toggle = (n: string, on: boolean) => onChange((on ? [...picked, n] : picked.filter((p) => p !== n)).join('\n'));
  return (
    <fieldset className="ws-pick">
      <legend>{label}</legend>
      {all.length === 0 ? (
        <p className="ws-hint">{t('Nothing to pick from yet.')}</p>
      ) : (
        <div className="ws-pick-list">
          {all.map((n) => (
            <label key={n} className="check">
              <input type="checkbox" checked={picked.includes(n)} onChange={(e) => toggle(n, e.target.checked)} />
              {n}
              {!names.includes(n) && <small className="ws-hint"> {t('(not found)')}</small>}
            </label>
          ))}
        </div>
      )}
      {hint && <small className="ws-hint">{hint}</small>}
    </fieldset>
  );
}

/** A field with its label, hint and choices in the reader's language. */
export const inWords = (f: WidgetField): WidgetField => ({ ...f, label: t(f.label), hint: f.hint && t(f.hint), choices: f.choices?.map(([v, label]) => [v, t(label)]) });

/** The line of a text box the cursor is on. */
const lineAt = (el: HTMLTextAreaElement) => el.value.slice(0, el.selectionStart).split('\n').length - 1;

/**
 * One entry per line, where an entry can be wrong. The line being typed is
 * left alone until the cursor leaves it; every other one that can't be used
 * is named.
 */
export function EntriesField({ field: f, value, onChange }: { field: WidgetField; value: string; onChange: (v: string) => void }) {
  const [typing, setTyping] = useState<number | null>(null);
  const settled = value.split('\n').filter((_, i) => i !== typing).join('\n');
  const named = (list: string[]) => list.map((x) => `"${x}"`).join(', ');
  const wrong = f.unusable!(settled);
  const extra = pastMost(f, settled);
  return (
    <Field label={f.label} hint={f.hint} error={(wrong.length > 0 || extra.length > 0) && <>{wrong.length > 0 && t("Can't use {entries}.", { entries: named(wrong) })} {extra.length > 0 && t('{n} is the most here. Take out {entries}, or others.', { n: f.most!, entries: named(extra) })} {f.hint}</>}>
      {(input) => (
        <textarea
          {...input}
          rows={4}
          value={value}
          placeholder={f.placeholder}
          onChange={(e) => (setTyping(lineAt(e.target)), onChange(e.target.value))}
          onSelect={(e) => {
            const line = lineAt(e.currentTarget);
            setTyping((was) => (was === line ? was : null));
          }}
          onBlur={() => setTyping(null)}
        />
      )}
    </Field>
  );
}

/** How wide the card is on this screen, out of how many columns, and what changes it. */
export interface SizeHere {
  span: number;
  of: number;
  /** This screen's own arrangement: the wide layout has its own width and column. */
  own?: boolean;
  onSpan: (n: number) => void;
  /** The column it has in that arrangement; null while it flows into the shortest. Not set where there is no choice. */
  column?: number | null;
  onColumn?: (n: number) => void;
}

/** Entries this widget has that saving would drop. */
export const unusableIn = (w: Widget): boolean =>
  !!widgetInfo(w.type).options.fields?.some((f) => {
    const typed = w.config?.[f.key] ?? '';
    return (!f.when || f.when(w.config ?? {})) && !!(f.unusable?.(typed).length || pastMost(f, typed).length);
  });

export function WidgetOptions({ w, columns, size, phone, fitShows, onChange }: {
  w: Widget;
  columns: number;
  size: SizeHere;
  phone: boolean;
  /** Fit the window is showing fewer than the setting right now. */
  fitShows?: number;
  onChange: (w: Widget) => void;
}) {
  const { snap } = useStore();
  const info = widgetInfo(w.type);
  const o = info.options;
  const cfg = w.config ?? {};
  // Apps: the look in effect, this widget's own or the Settings default it follows.
  const { homeApps } = useAppearance();
  const appsLook = cfg.style || homeApps;
  const set = (k: string, v: string) => {
    const next = { ...cfg, [k]: v };
    if (!v) delete next[k];
    onChange({ ...w, config: Object.keys(next).length ? next : undefined });
  };
  const containers = [...containerMap(snap ?? null).values()].sort((a, b) => a.name.localeCompare(b.name));
  const names = (pick: 'groups' | 'cameras') => (pick === 'groups' ? (snap?.catalog.groups.map((g) => g.name) ?? []) : ((snap?.sources.frigate?.data as FrigateData | null)?.cameras.map((c) => c.name) ?? []));
  const width = (
    <div className="ws-row">
      <span>{t('Width')}</span>
      <Segmented
        label={t('Width')}
        options={widthsOf(w, size.of).map((n) => [n, spanLabel(n, size.of), n === size.of ? t('Full width') : t('{n} of {total} columns wide', { n, total: size.of })] as const)}
        value={size.span}
        onChange={size.onSpan}
      />
    </div>
  );
  const column = size.own ? size.column !== undefined && size.of > size.span && (
    <label>
      <span>{t('Column')}</span>
      <select className="field" value={size.column ?? ''} onChange={(e) => size.onColumn?.(Number(e.target.value))}>
        {size.column === null && <option value="" disabled>{t('Automatic')}</option>}
        {Array.from({ length: size.of - size.span + 1 }, (_, i) => (
          <option key={i + 1} value={i + 1}>
            {i + 1}
          </option>
        ))}
      </select>
    </label>
  ) : (
    <label>
      <span>{t('Column')}</span>
      <select className="field" value={w.column ?? ''} onChange={(e) => onChange({ ...w, column: e.target.value ? Number(e.target.value) : undefined })}>
        <option value="">{t('Automatic')}</option>
        {Array.from({ length: Math.max(1, columns - spanOf(w, columns) + 1) }, (_, i) => (
          <option key={i + 1} value={i + 1}>
            {i + 1}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="ws-form">
      {w.type === 'container' && (
        <label>
          <span>{t('Container')}</span>
          <select className="field" value={cfg.container ?? ''} onChange={(e) => set('container', e.target.value)}>
            {!cfg.container && <option value="">{t('Pick one')}</option>}
            {containers.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {w.type === 'json' && <JsonOptions json={cfg.json} onChange={(json) => set('json', json)} />}
      {/* Icons always take the room they need: how many tiles stand side by side is only for tiles. */}
      {(o.fields ?? []).filter((f) => (f.key !== 'across' || appsLook === 'tiles') && (!f.when || f.when(cfg))).map(inWords).map((f) =>
        f.pick === 'pictures' ? (
          <OwnPictures key={f.key} label={f.label} hint={f.hint} picked={(cfg[f.key] ?? '').split('\n').filter(Boolean)} onPick={(files) => set(f.key, files.join('\n'))} />
        ) : f.pick === 'album' ? (
          <AlbumField key={f.key} label={f.label} value={cfg[f.key] ?? ''} onChange={(v) => set(f.key, v)} />
        ) : f.pick ? (
          <PickField key={f.key} label={f.label} hint={f.hint} names={names(f.pick)} value={cfg[f.key] ?? ''} onChange={(v) => set(f.key, v)} />
        ) : f.choices ? (
          <label key={f.key}>
            <span>{f.label}</span>
            <select className="field" value={cfg[f.key] ?? f.choices[0][0]} onChange={(e) => set(f.key, e.target.value)}>
              {f.choices.map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        ) : f.key === 'zones' ? (
          <ClockList key={f.key} value={cfg.zones ?? ''} onChange={(v) => set('zones', v)} />
        ) : f.unusable && f.multiline ? (
          <EntriesField key={f.key} field={f} value={cfg[f.key] ?? ''} onChange={(v) => set(f.key, v)} />
        ) : (
          <Field key={f.key} label={f.label} hint={f.hint} error={cfg[f.key]?.trim() && f.check(cfg[f.key]) === null && <>{t('Nothing here can be used yet.')} {f.hint}</>}>
            {(input) => (f.multiline ? <textarea {...input} rows={4} value={cfg[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} /> : <input {...input} value={cfg[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} />)}
          </Field>
        ),
      )}
      {HA_WIDGETS[w.type] && <HaPicker type={w.type} value={cfg.entities} onChange={(v) => set('entities', v)} />}
      {viewsOf(w.type).length > 0 && (
        <div className="ws-row">
          <span>{t('Show as')}</span>
          <Segmented label={t('Show as')} options={viewsOf(w.type).map(([v, label]) => [v, t(label)] as const)} value={cfg.view ?? ''} onChange={(v) => set('view', v)} />
        </div>
      )}
      {cfg.view === 'number' && (NUMBERS[w.type]?.length ?? 0) > 1 && (
        <label>
          <span>{t('Which number')}</span>
          <select className="field" value={cfg.number ?? NUMBERS[w.type]![0][0]} onChange={(e) => set('number', e.target.value)}>
            {NUMBERS[w.type]!.map(([v, label]) => (
              <option key={v} value={v}>
                {t(label)}
              </option>
            ))}
          </select>
        </label>
      )}
      {o.styles && cfg.view !== 'number' && (
        <div className="ws-row">
          <span>{t('Look')}</span>
          <Segmented
            label={t('Look')}
            options={o.styles.map(([v, label]) => [v, v === '' && w.type === 'apps' ? `${t(label)} (${homeApps === 'patchbay' ? t('icons') : t('tiles')})` : t(label)] as const)}
            value={cfg.style ?? ''}
            onChange={(v) => set('style', v)}
          />
        </div>
      )}
      {o.names && appsLook === 'patchbay' && (
        <div className="ws-row">
          <span>{t('Names under icons')}</span>
          <Segmented label={t('Names under icons')} options={[['', t('On hover')], ['show', t('Always')]]} value={cfg.names ?? ''} onChange={(v) => set('names', v)} />
        </div>
      )}
      {o.days && (
        <div className="ws-row">
          <span>{t('Look ahead')}</span>
          <Segmented label={t('Look ahead')} options={[['', t('One week')], ['14', t('Two weeks')]]} value={cfg.days === '7' ? '' : (cfg.days ?? '')} onChange={(v) => set('days', v)} />
        </div>
      )}
      {o.limit && cfg.view !== 'number' && (
        <Stepper
          label={t('Items to show')}
          value={cfg.limit ?? ''}
          usual={o.limit[0]}
          min={o.limit[1]}
          max={o.limit[2]}
          hint={!!fitShows && fitShows < Number(cfg.limit || o.limit[0]) && t('Fit the window shows {n} right now, to keep the board on one screen.', { n: String(fitShows) })}
          onChange={(v) => set('limit', v)}
        />
      )}
      {o.title !== false && (
        <label>
          <span>{t('Name')}</span>
          <input className="field" value={cfg.title ?? ''} maxLength={40} placeholder={t(info.name)} onChange={(e) => set('title', e.target.value)} />
        </label>
      )}
      {!phone && width}
      {(phone || column) && (
        <details className="ws-more">
          <summary>{t('More')}</summary>
          {phone && width}
          {column}
          {phone && <p className="ws-hint">{t('Width and Column apply on wide screens.')}</p>}
        </details>
      )}
      {w.type === 'apps' && (
        <p className="settings-note">
          {tx('Change the apps themselves in {link}.', { link: <Link to="/apps?arrange=1">{t('Edit apps')}</Link> })}
        </p>
      )}
    </div>
  );
}
