// Four Home Assistant widgets beside the general one: a to-do list to tick
// off and add to (Shopping list, Chores), a thermostat, blinds and shades,
// and who's home. Each pins its own entities, so the server reads and
// changes only those, and only in the ways shared/ha.ts allows. Patchboard
// doesn't stand in for Home Assistant: these are the things a family reaches
// for on the fridge tablet.

import { sendOrThrow } from '../lib/send.ts';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { parseEntities, roomCells } from '../../shared/ha.ts';
import { parseChores } from '../../shared/fields.ts';
import type { HaEntity, HomeAssistantData, TodoItem } from '../../shared/types.ts';
import { Button } from '../components/Button.tsx';
import { Result } from '../components/Result.tsx';
import { Figure, Figures, More, Row, Rows, Unread } from '../components/Rows.tsx';
import { Arrow, Empty, Section } from '../components/ui.tsx';
import { agoLong } from '../lib/format.ts';
import { msg, t, tc } from '../lib/i18n.ts';
import { useSource, useStore } from '../lib/store.tsx';
import { SetupLink } from './SetupLink.tsx';
import { useWidget } from './widget-context.ts';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const send = (url: string, body?: unknown): Promise<unknown> => sendOrThrow(url, { body, act: true, ms: 30_000 });

/** The pinned entities this widget shows, in its order, and whether this screen may change them. */
function usePinned(list: string | undefined, type: 'halist' | 'climate' | 'shades' | 'people' | 'rooms') {
  const { state, data } = useSource<HomeAssistantData>('homeassistant');
  const { snap } = useStore();
  const ids = parseEntities(list, type);
  const byId = new Map((data?.entities ?? []).map((e) => [e.id, e]));
  // A household device may still change what's pinned; a read-only server may not.
  const canAct = !(snap?.readOnly && !snap.household?.lights);
  return { state, ids, entities: ids.map((id) => byId.get(id)).filter((e): e is HaEntity => !!e), canAct, loaded: !!data };
}

// ---------- List ----------

/** A Home Assistant to-do list: open items to tick off, a box to add one, and the last few done. */
export function ListWidget({ entities }: { entities?: string }) {
  const { state, ids, entities: found, canAct } = usePinned(entities, 'halist');
  const { limit = 12 } = useWidget();
  const id = ids[0];
  const [items, setItems] = useState<TodoItem[] | null>(null);
  const [error, setError] = useState('');
  /** A change that wasn't made. It stays until the next one: the list loading again doesn't answer it. */
  const [failed, setFailed] = useState('');
  const [text, setText] = useState('');
  const load = useCallback(async () => {
    if (!id) return;
    const res = await fetch(`/api/ha/todo/${encodeURIComponent(id)}`).catch(() => null);
    const body = res ? ((await res.json().catch(() => ({}))) as { items?: TodoItem[]; error?: string }) : { error: t("Can't reach Patchboard") };
    if (res?.ok) {
      setItems(body.items ?? []);
      setError('');
    } else setError(body.error ?? t("The list didn't load"));
  }, [id]);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 30_000);
    return () => clearInterval(t);
  }, [load]);
  const change = async (body: { add?: string; done?: string; undo?: string }) => {
    // Shown at once; the list as Home Assistant has it follows.
    setItems((l) => l && (body.add ? [{ uid: `new-${Date.now()}`, summary: body.add, done: false }, ...l] : l.map((i) => (i.uid === body.done ? { ...i, done: true } : i.uid === body.undo ? { ...i, done: false } : i))));
    try {
      await send(`/api/ha/todo/${encodeURIComponent(id!)}`, body);
      setFailed('');
    } catch (err) {
      setFailed((err as Error).message);
      if (body.add) setText((now) => now || body.add!);
    }
    void load();
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    const v = text.trim();
    if (!v) return;
    setText('');
    void change({ add: v });
  };
  if (!state) return null;
  const name = found[0]?.name ?? t('List');
  const open = (items ?? []).filter((i) => !i.done);
  const done = (items ?? []).filter((i) => i.done);
  return (
    <Section title={name} className="ha-list" count={items ? (open.length ? t('{n} to go', { n: open.length }) : t('all done')) : undefined}>
      {!id ? (
        <Empty>
          {t('No list picked yet.')} <SetupLink>{t('Pick a Home Assistant list')}</SetupLink>
        </Empty>
      ) : (
        <>
          {canAct && (
            <form className="ha-list-add" onSubmit={add}>
              <input className="field" value={text} maxLength={200} placeholder={t('Add to {name}', { name })} aria-label={t('Add to {name}', { name })} onChange={(e) => setText(e.target.value)} />
              <Button type="submit" disabled={!text.trim()}>
                {t('Add')}
              </Button>
            </form>
          )}
          {!items && !error && <Empty>{t('Loading')}</Empty>}
          {items && open.length === 0 && <Empty>{t('Nothing left on it.')}</Empty>}
          <ul className="ticks">
            {open.slice(0, limit).map((i) => (
              <li key={i.uid}>
                <label>
                  <input type="checkbox" checked={false} disabled={!canAct || i.uid.startsWith('new-')} onChange={() => void change({ done: i.uid })} />
                  <span>{i.summary}</span>
                </label>
              </li>
            ))}
          </ul>
          <More n={open.length - limit} where="Home Assistant" />
          {done.length > 0 && (
            <details className="ha-list-done">
              <summary>{t('{n} done', { n: done.length })}</summary>
              <ul className="ticks">
                {done.slice(0, 8).map((i) => (
                  <li key={i.uid} className="is-done">
                    <label>
                      <input type="checkbox" checked disabled={!canAct} onChange={() => void change({ undo: i.uid })} />
                      <span>{i.summary}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      <Result failed={failed || error} />
    </Section>
  );
}

// ---------- Thermostat ----------

const MODE_WORDS: Record<string, string> = { heat: msg('Heat'), cool: msg('Cool'), heat_cool: msg('Heat and cool'), auto: msg('Auto'), dry: msg('Dry'), fan_only: msg('Fan'), off: msg('Off') };
const ACTION_WORDS: Record<string, string> = { heating: msg('Heating'), cooling: msg('Cooling'), idle: msg('Idle'), drying: msg('Drying'), fan: msg('Fan running'), off: msg('Off'), preheating: msg('Preheating') };

/** One thermostat: the temperature inside, what it's set to with minus and plus, and what it's doing. */
export function ThermostatWidget({ entities }: { entities?: string }) {
  const { state, ids, entities: found, canAct, loaded } = usePinned(entities, 'climate');
  const e = found[0];
  const [pending, setPending] = useState<number | null>(null);
  const [error, setError] = useState('');
  // A burst of taps settles into one change, a moment after the last.
  useEffect(() => {
    if (pending == null || !e) return;
    const t = setTimeout(() => {
      send(`/api/ha/${encodeURIComponent(e.id)}/set`, { temperature: pending })
        .then(() => setError(''))
        .catch((err: Error) => setError(err.message))
        .finally(() => setTimeout(() => setPending(null), 4000));
    }, 900);
    return () => clearTimeout(t);
  }, [pending]);
  if (!state) return null;
  if (ids.length && !loaded) return <Unread title="Thermostat" source={state} />;
  if (!ids.length || !e || e.state === 'unavailable' || e.state === 'unknown') {
    return (
      <Section title={e?.name ?? t('Thermostat')} source={state} className="thermostat">
        <Empty>{e ? t("{name} isn't answering.", { name: e.name }) : ids.length ? t('Save the board to load it.') : <>{t('No thermostat picked yet.')} <SetupLink>{t('Pick one')}</SetupLink></>}</Empty>
      </Section>
    );
  }
  const a = e.attrs ?? {};
  const step = a.step ?? 1;
  const target = pending ?? a.target;
  const unit = '°';
  const off = e.state === 'off';
  const nudge = (by: number) => {
    if (target == null) return;
    const next = Math.round((target + by) / step) * step;
    if (next < (a.min ?? -Infinity) || next > (a.max ?? Infinity)) return;
    setPending(next);
  };
  return (
    <Section title={e.name} source={state} className="thermostat">
      <div className="thermo">
        <Figures>
          <Figure lead value={a.current != null ? `${Math.round(a.current)}${unit}` : '–'} unit={a.action ? t(ACTION_WORDS[a.action] ?? a.action) : t('inside')} />
        </Figures>
        <div className="thermo-set">
          <span className="thermo-mode">{off || target == null ? t(MODE_WORDS[e.state] ?? e.state) : t('{mode} to', { mode: t(MODE_WORDS[e.state] ?? e.state) })}</span>
          {!off && target != null && (
            <div className="thermo-target" role="group" aria-label={t('{name} set to', { name: e.name })}>
              {canAct && (
                <button type="button" className="thermo-btn" aria-label={t('Lower')} onClick={() => nudge(-step)}>
                  −
                </button>
              )}
              <span className="thermo-value" aria-live="polite">
                {target}
                {unit}
              </span>
              {canAct && (
                <button type="button" className="thermo-btn" aria-label={t('Raise')} onClick={() => nudge(step)}>
                  +
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      <Result failed={error} />
    </Section>
  );
}

// ---------- Shades ----------

/** Blinds and shades: how far open each is, and open, stop or close. Anything else pinned shows its state only. */
export function ShadesWidget({ entities }: { entities?: string }) {
  const { state, ids, entities: found, canAct, loaded } = usePinned(entities, 'shades');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  if (!state) return null;
  if (ids.length && !loaded) return <Unread title="Shades" source={state} />;
  const act = async (id: string, action: 'open' | 'close' | 'stop') => {
    setBusy(id);
    try {
      await send(`/api/ha/${encodeURIComponent(id)}/${action}`);
      setError('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy('');
    }
  };
  const SHADES = new Set(['shade', 'blind', 'curtain', 'awning', 'shutter']);
  return (
    <Section title="Shades" source={state} className="shades">
      {!ids.length ? (
        <Empty>
          {t('No shades picked yet.')} <SetupLink>{t('Pick blinds and shades')}</SetupLink>
        </Empty>
      ) : !found.length ? (
        <Empty>{t('Save the board to load it.')}</Empty>
      ) : (
        <Rows>
          {found.map((e) => {
            const gone = e.state === 'unavailable' || e.state === 'unknown';
            const pos = gone ? undefined : (e.attrs?.position ?? (e.state === 'open' ? 100 : e.state === 'closed' ? 0 : undefined));
            const movable = canAct && !gone && SHADES.has(e.deviceClass ?? '');
            const words = gone ? t('Unavailable') : pos === 0 ? t('Closed') : pos === 100 ? tc('Open', 'state') : pos != null ? t('{n}% open', { n: pos }) : cap(e.state);
            return (
              <Row
                key={e.id}
                name={e.name}
                muted={gone}
                // Moving: what it's doing leads, and how far it is follows.
                value={e.state === 'opening' || e.state === 'closing' ? `${e.state === 'opening' ? t('Opening') : t('Closing')}${pos != null ? `, ${pos}%` : ''}` : words}
                meter={pos != null ? { value: pos, label: `${e.name}, ${t('{n}% open', { n: pos })}` } : undefined}
                end={
                  movable ? (
                    <>
                      <button type="button" className="step-btn" disabled={busy === e.id || pos === 100} aria-label={t('Open {name}', { name: e.name })} onClick={() => void act(e.id, 'open')}>
                        <Arrow to="up" />
                      </button>
                      <button type="button" className="step-btn" disabled={busy === e.id} aria-label={t('Stop {name}', { name: e.name })} onClick={() => void act(e.id, 'stop')}>
                        <i className="stop-mark" aria-hidden />
                      </button>
                      <button type="button" className="step-btn" disabled={busy === e.id || pos === 0} aria-label={t('Close {name}', { name: e.name })} onClick={() => void act(e.id, 'close')}>
                        <Arrow to="down" />
                      </button>
                    </>
                  ) : undefined
                }
              />
            );
          })}
        </Rows>
      )}
      <Result failed={error} />
    </Section>
  );
}

// ---------- Rooms ----------

/** Cool blue to warm orange across the widget's own range; e-ink gets gray steps instead. */
function warmth(v: number, lo: number, hi: number): string {
  const f = hi > lo ? Math.min(1, Math.max(0, (v - lo) / (hi - lo))) : 0.5;
  // Blue, then sand, then orange: never through a status green or red.
  return f < 0.5 ? `color-mix(in oklab, #4c8fe6 ${Math.round((1 - f * 2) * 100)}%, #c9b07c)` : `color-mix(in oklab, #c9b07c ${Math.round((2 - f * 2) * 100)}%, #ef8a2e)`;
}

/** Each room's temperature now, and its last day as a strip of half-hour cells. */
export function RoomsWidget({ entities }: { entities?: string }) {
  const { state, ids, entities: found, loaded } = usePinned(entities, 'rooms');
  const [history, setHistory] = useState<Record<string, [number, number][]> | null>(null);
  const key = ids.join(',');
  useEffect(() => {
    if (!key) return;
    let gone = false;
    const load = () =>
      fetch(`/api/ha/history?ids=${encodeURIComponent(key)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((b: { history?: Record<string, [number, number][]> } | null) => !gone && b?.history && setHistory(b.history))
        .catch(() => {});
    void load();
    const t = setInterval(load, 5 * 60_000);
    return () => {
      gone = true;
      clearInterval(t);
    };
  }, [key]);
  if (!state) return null;
  if (ids.length && !loaded) return <Unread title="Rooms" source={state} />;
  const now = Date.now();
  const cells = Object.fromEntries(found.map((e) => [e.id, roomCells(history?.[e.id] ?? [], now)]));
  const all = Object.values(cells).flat().filter((v): v is number => v != null);
  const lo = all.length ? Math.min(...all) : 0;
  const hi = all.length ? Math.max(...all) : 1;
  return (
    <Section title="Rooms" source={state} className="rooms" count={all.length ? t('last 24 hours') : undefined}>
      {!ids.length ? (
        <Empty>
          {t('No rooms picked yet.')} <SetupLink>{t('Pick temperature sensors')}</SetupLink>
        </Empty>
      ) : !found.length ? (
        <Empty>{t('Save the board to load it.')}</Empty>
      ) : (
        <Rows>
          {found.map((e) => {
            const reading = Number(e.state);
            const known = e.state !== '' && Number.isFinite(reading);
            const day = cells[e.id].filter((v): v is number => v != null);
            return (
              <Row key={e.id} name={e.name} value={known ? `${Math.round(reading * 10) / 10}${e.unit ?? ''}` : t('Unavailable')} muted={!known}>
                {day.length > 0 && (
                  <span className="room-strip" role="img" aria-label={t('{name}, last 24 hours: from {low} to {high}', { name: e.name, low: Math.min(...day), high: `${Math.max(...day)}${e.unit ?? ''}` })}>
                    {cells[e.id].map((v, i) => (
                      <i key={i} style={v == null ? undefined : { background: warmth(v, lo, hi) }} title={v == null ? undefined : `${v}${e.unit ?? ''}`} />
                    ))}
                  </span>
                )}
              </Row>
            );
          })}
        </Rows>
      )}
    </Section>
  );
}

// ---------- Chores ----------

const DAY = 86_400_000;

/** Chores: the days since each was done, due ones first and amber, and Done to start over, with a moment to undo. */
export function ChoresWidget({ board, id, config, now }: { board: string; id: string; config?: Record<string, string>; now: number }) {
  const list = parseChores(config?.chores);
  const { snap } = useStore();
  const canAct = !(snap?.readOnly && !snap.household?.lights);
  const [done, setDone] = useState<Record<string, number> | null>(null);
  const [undo, setUndo] = useState<{ name: string; at: number | null } | null>(null);
  const [error, setError] = useState('');
  const url = `/api/chores/${encodeURIComponent(board)}/${encodeURIComponent(id)}`;
  const load = useCallback(async () => {
    const res = await fetch(url).catch(() => null);
    const body = res ? ((await res.json().catch(() => ({}))) as { done?: Record<string, number>; error?: string }) : {};
    if (res?.ok) setDone(body.done ?? {});
    else if (res?.status === 404) setDone({});
  }, [url]);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
  }, [load, config?.chores]);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 10_000);
    return () => clearTimeout(t);
  }, [undo]);
  const mark = async (name: string, at?: number | null) => {
    const before = done?.[name] ?? null;
    try {
      const body = await sendOrThrow<{ done?: Record<string, number> }>(url, { body: { name, at } });
      setDone(body.done ?? {});
      setError('');
      setUndo(at === undefined ? { name, at: before } : null);
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const rows = list
    .map((c) => {
      const last = done?.[c.name];
      const days = last ? Math.floor((now - last) / DAY) : null;
      const due = c.every != null && (days == null || days >= c.every);
      return { ...c, last, days, due };
    })
    // Due first, the longest waiting at the top; then the rest by how soon they come due.
    .sort((a, b) => Number(b.due) - Number(a.due) || (b.days ?? 1e9) - (a.days ?? 1e9));
  const dueCount = rows.filter((r) => r.due).length;
  return (
    <Section title="Chores" className="chores" count={list.length ? (dueCount ? t('{n} due', { n: dueCount }) : t('all done')) : undefined}>
      {!list.length ? (
        <Empty>
          {t('No chores yet.')} <SetupLink>{t('Add chores')}</SetupLink>
        </Empty>
      ) : (
        <Rows>
          {rows.map((r) => {
            const when = r.days == null ? t('Not done yet') : r.days === 0 ? t('Done today') : r.days === 1 ? t('Done yesterday') : t('Done {n} days ago', { n: r.days });
            const every = !r.every ? '' : r.every === 1 ? t('every day') : r.every === 7 ? t('every week') : t('every {n} days', { n: r.every });
            return (
              <Row
                key={r.name}
                name={r.name}
                stacked
                sub={
                  <>
                    <span className={r.due && done ? 'warn-text' : undefined}>{done == null ? '' : when}</span>
                    {done != null && every ? `, ${every}` : cap(every)}
                  </>
                }
                end={
                  canAct && r.days !== 0 ? (
                    <Button disabled={done == null} aria-label={t('Mark {name} done', { name: r.name })} onClick={() => void mark(r.name)}>
                      {tc('Done', 'chore')}
                    </Button>
                  ) : undefined
                }
              />
            );
          })}
        </Rows>
      )}
      <div className="result" role="status">
        {undo && (
          <p className="note">
            {t('{name} marked done.', { name: undo.name })}{' '}
            <Button kind="word" onClick={() => void mark(undo.name, undo.at)}>
              {t('Undo')}
            </Button>
          </p>
        )}
      </div>
      <Result failed={error} />
    </Section>
  );
}

// ---------- People ----------

/** Who's home and who's out, and since when. */
export function PeopleWidget({ entities, now }: { entities?: string; now: number }) {
  const { state, ids, entities: found, loaded } = usePinned(entities, 'people');
  if (!state) return null;
  if (ids.length && !loaded) return <Unread title="People" source={state} />;
  const home = found.filter((p) => p.state === 'home').length;
  return (
    <Section title="People" source={state} className="people" count={found.length ? t('{n} of {total} home', { n: home, total: found.length }) : undefined}>
      {!ids.length ? (
        <Empty>
          {t('No one picked yet.')} <SetupLink>{t('Pick people from Home Assistant')}</SetupLink>
        </Empty>
      ) : !found.length ? (
        <Empty>{t('Save the board to load it.')}</Empty>
      ) : (
        <ul className="people-list">
          {found.map((p) => {
            const at = p.state === 'home' ? tc('Home', 'person') : p.state === 'not_home' ? t('Away') : p.state === 'unknown' || p.state === 'unavailable' ? t('Unknown') : p.state;
            return (
              <li key={p.id} className={p.state === 'home' ? 'is-home' : undefined}>
                <span className="person-badge" aria-hidden="true">
                  {p.name
                    .split(/\s+/)
                    .map((w) => w[0])
                    .join('')
                    .slice(0, 2)
                    .toUpperCase()}
                </span>
                <span className="person-name">{p.name}</span>
                <span className="person-at">
                  {at}
                  <span className="person-since">, {agoLong(p.changedAt, now)}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
