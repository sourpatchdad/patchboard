// The places on a Clocks widget: type a city, press it to add it, then name,
// move or remove each. It is all kept as the lines it always was, one place a
// line, and those can still be typed.

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { findCities, type Land, landsOf, placeLine } from '../../shared/cities.ts';
import { clockPlaces, zonesField } from '../../shared/fields.ts';
import { Button } from '../components/Button.tsx';
import { Arrow, Grip } from '../components/ui.tsx';
import { useAppearance } from '../lib/appearance.ts';
import { t } from '../lib/i18n.ts';
import { placeOf, useLift } from '../lib/lift.ts';
import { locale } from '../lib/region.ts';
import { useNow } from '../lib/store.tsx';
import { EntriesField, inWords } from './WidgetOptions.tsx';

const MOST = 8;
const linesOf = (value: string) => value.split(/[\n,]+/).map((l) => l.trim()).filter(Boolean);
let made = 0;
interface Row { key: string; line: string }
const rowsOf = (value: string): Row[] => linesOf(value).map((line) => ({ key: `c${++made}`, line }));

export function ClockList({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const id = useId();
  const [rows, setRows] = useState(() => rowsOf(value));
  // Each row keeps its key through a move or a new name. Undo, or the text below, starts them over.
  const mine = useRef(value);
  useEffect(() => {
    if (value === mine.current) return;
    mine.current = value;
    setRows(rowsOf(value));
  }, [value]);
  const put = (next: Row[]) => {
    setRows(next);
    mine.current = next.map((r) => r.line).join('\n');
    onChange(mine.current);
  };
  const [said, setSaid] = useState('');
  const now = useNow(15_000);
  const { clock24 } = useAppearance();
  const timeIn = (zone: string) => new Date(now).toLocaleTimeString(locale(), { timeZone: zone, hour: 'numeric', minute: '2-digit', hour12: !clock24 });

  // ---------- Finding a city
  const [words, setWords] = useState('');
  const [at, setAt] = useState(0);
  const zones = useMemo(() => (typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []), []);
  // Read once someone types: a slow phone takes a moment over it.
  const lands = useRef<Map<string, Land>>(undefined);
  const found = useMemo(() => (words.trim() ? findCities(words, zones, 6, (lands.current ??= landsOf(locale()))) : []), [words, zones]);
  const full = rows.length >= MOST;
  const search = useRef<HTMLInputElement>(null);
  const add = (i: number) => {
    const c = found[i];
    if (!c) return;
    put([...rows, { key: `c${++made}`, line: placeLine(c.name, c.zone) }]);
    setSaid(t('{name} added.', { name: c.name }));
    setWords('');
    search.current?.focus();
  };

  // ---------- The places
  const [open, setOpen] = useState('');
  const [box, setBox] = useState<HTMLUListElement | null>(null);
  const before = useRef(rows);
  const live = useRef(rows);
  live.current = rows;
  const to = (key: string, index: number) => {
    const list = live.current.filter((r) => r.key !== key);
    const row = live.current.find((r) => r.key === key);
    if (!row || index < 0 || index > list.length) return;
    list.splice(index, 0, row);
    if (list.map((r) => r.key).join() !== live.current.map((r) => r.key).join()) put(list);
  };
  const lift = useLift(box, {
    onStart: () => (before.current = live.current),
    onCancel: () => put(before.current),
    onPoint: (key, card) => {
      if (!box) return;
      const all = [...box.querySelectorAll<HTMLElement>(':scope > li')].map((el) => placeOf(el, box));
      const slot = all.find((p) => p.id === key)!;
      const rest = all.filter((p) => p.id !== key);
      const next = rest.findIndex((p) => (p.top >= slot.top ? card.top + slot.height : card.top) < p.top + p.height / 2);
      to(key, next < 0 ? rest.length : next);
    },
  });
  const step = (row: Row, by: number) => {
    const from = rows.indexOf(row);
    if (from + by < 0 || from + by >= rows.length) return;
    to(row.key, from + by);
    setSaid(t('{name} moved to {n} of {count}.', { name: clockPlaces(row.line)[0]?.label ?? row.line, n: from + by + 1, count: rows.length }));
  };

  return (
    <div className="clock-edit">
      <div className="ws-row">
        <label htmlFor={`${id}-find`}>{t('Add a city')}</label>
        <input
          ref={search}
          id={`${id}-find`}
          className="field"
          type="search"
          role="combobox"
          aria-expanded={found.length > 0}
          aria-controls={`${id}-found`}
          aria-autocomplete="list"
          aria-activedescendant={found.length ? `${id}-${at}` : undefined}
          aria-describedby={full ? `${id}-full` : undefined}
          autoComplete="off"
          disabled={full}
          placeholder={t('City or country')}
          value={words}
          onChange={(e) => (setWords(e.target.value), setAt(0))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault();
            if (e.key === 'Escape' && words) {
              // Only the search closes, not the settings around it.
              e.preventDefault();
              e.stopPropagation();
              return setWords('');
            }
            if (!found.length) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setAt((n) => (n + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length);
            } else if (e.key === 'Enter') add(at);
          }}
        />
        {full && <small id={`${id}-full`} className="ws-hint">{t('Eight is the most. Remove one to add another.')}</small>}
        {found.length > 0 && (
          <ul className="clock-found" id={`${id}-found`} role="listbox" aria-label={t('Cities')}>
            {found.map((c, i) => (
              <li key={`${c.name}${c.where}${c.zone}`} id={`${id}-${i}`} role="option" aria-selected={i === at} onMouseDown={(e) => e.preventDefault()} onClick={() => add(i)}>
                <span>
                  {c.name} <small>{c.where}</small>
                </span>
                <span className="clock-now">{timeIn(c.zone)}</span>
              </li>
            ))}
          </ul>
        )}
        {words.trim().length > 1 && !found.length && <p className="ws-hint" role="status">{t('No city by that name. Try a larger one nearby, or its country.')}</p>}
      </div>
      {rows.length > 0 && (
        <ul className="clock-rows" ref={setBox} aria-label={t('Clocks')}>
          {rows.map((row, i) => {
            const p = clockPlaces(row.line)[0] ?? { label: row.line, zone: null, line: row.line };
            const editing = open === row.key;
            return (
              <li key={row.key} data-lift={row.key} className={lift.lifted === row.key ? 'is-lifted' : ''}>
                <div className="clock-row">
                  <Button
                    kind="word"
                    className="clock-grip"
                    aria-label={t('Move {name}', { name: p.label })}
                    aria-description={t('Up and down arrows move it.')}
                    onPointerDown={(e) => e.button === 0 && lift.take(row.key, e)}
                    onKeyDown={(e) => {
                      const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
                      if (!by) return;
                      e.preventDefault();
                      step(row, by);
                      const el = e.currentTarget;
                      requestAnimationFrame(() => el.focus());
                    }}
                  >
                    <Grip />
                  </Button>
                  <span className="clock-what">
                    <strong>{p.label}</strong>
                    {p.zone ? <span className="clock-now">{timeIn(p.zone)}</span> : <span className="warn-text">{t('Unknown time zone')}</span>}
                  </span>
                  <Button kind="word" aria-expanded={editing} aria-label={t('Edit {name}', { name: p.label })} onClick={() => setOpen(editing ? '' : row.key)}>{editing ? t('Done') : t('Edit')}</Button>
                </div>
                {editing && (
                  <div className="clock-more">
                    {p.zone && <ClockName name={p.label} zone={p.zone} onName={(name) => put(rows.map((r) => (r === row ? { ...r, line: placeLine(name, p.zone!) } : r)))} />}
                    <span className="clock-acts">
                      <Button className="cell-btn" busy={i === 0} aria-label={t('Move earlier')} onClick={() => step(row, -1)}><Arrow to="up" /></Button>
                      <Button className="cell-btn" busy={i === rows.length - 1} aria-label={t('Move later')} onClick={() => step(row, 1)}><Arrow to="down" /></Button>
                      <Button kind="word" aria-label={t('Remove {name}', { name: p.label })} onClick={() => {
                        put(rows.filter((r) => r !== row));
                        setSaid(t('{name} removed.', { name: p.label }));
                        setTimeout(() => search.current?.focus({ preventScroll: true }), 30);
                      }}>{t('Remove')}</Button>
                    </span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <details className="ws-more">
        <summary>{t('Edit as text')}</summary>
        <EntriesField field={inWords(zonesField)} value={value} onChange={onChange} />
      </details>
      <span className="sr-only" role="status">{said}</span>
    </div>
  );
}

/** What a clock is called. Emptied, it goes by its city. */
function ClockName({ name, zone, onName }: { name: string; zone: string; onName: (name: string) => void }) {
  const [text, setText] = useState(name);
  const id = useId();
  return (
    <div className="ws-row">
      <label htmlFor={id}>{t('Name')}</label>
      <input id={id} className="field" value={text} maxLength={40} placeholder={clockPlaces(zone)[0]?.label} onChange={(e) => (setText(e.target.value), onName(e.target.value))} />
    </div>
  );
}
