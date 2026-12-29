// Widgets for the house and the network: Home Assistant entities, the car,
// Wake-on-LAN, Uptime Kuma monitors, ad blocking, internet speed, and
// Overseerr requests and ReadMeABook audiobooks.

import { hoursMinutes } from '../../shared/duration.ts';
import { send, sendOrThrow, SLOW_MS } from '../lib/send.ts';
import { HoldButton } from '../components/Hold.tsx';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { haActionFor, HA_WIDGETS, parseEntities } from '../../shared/ha.ts';
import { isQuiet } from '../../shared/sync.ts';
import type { WidgetType } from '../../shared/board.ts';
import { NAS_SOURCES } from '../../shared/types.ts';
import type { BookRequest, BooksData, CalendarData, CarData, DnsData, GlancesData, NasSystem, NutData, PortainerData, TailnetData, UnifiData, HaEntity, ImmichData, ProxmoxData, ReadMeABookData, ScrutinyData, SeerrData, SpeedData, SyncDevice, SyncFolder, SyncthingData, HomeAssistantData, KumaMonitor, KumaState, SourceState, UptimeKumaData } from '../../shared/types.ts';
import { Spark } from '../components/Spark.tsx';
import { Button } from '../components/Button.tsx';
import { Result } from '../components/Result.tsx';
import { Figure, Figures, Gauge, Gauges, More, Note, Row, Rows, RowsHead, Silent, Unread } from '../components/Rows.tsx';
import { Empty, Section } from '../components/ui.tsx';
import { ConnectOne } from '../components/ConnectOne.tsx';
import { msg, t as tr, tc, tn } from '../lib/i18n.ts';
import { useAppearance } from '../lib/appearance.ts';
import { ago, agoLong, dayLabel, dec, deg, pct, size, speed, uptime } from '../lib/format.ts';
import { storageLevel, useLimits, useSource, useStore } from '../lib/store.tsx';
import { SetupLink } from './SetupLink.tsx';
import { useWidget } from './widget-context.ts';
import { locale } from '../lib/region.ts';
import { useUnsaved } from '../lib/leave.ts';

const post = (url: string): Promise<unknown> => sendOrThrow(url, { act: true, ms: SLOW_MS });

// ---------- Home Assistant ----------

const OPENING = new Set(['door', 'window', 'garage_door', 'opening', 'garage']);

/** An entity's state in words, and whether it deserves a look. */
export function haDisplay(e: HaEntity): { text: string; tone?: 'warn' | 'muted'; on?: boolean } {
  const domain = e.id.split('.')[0];
  const s = e.state;
  if (s === 'unavailable' || s === 'unknown') return { text: tr('Unavailable'), tone: 'muted' };
  switch (domain) {
    case 'binary_sensor':
      if (OPENING.has(e.deviceClass ?? '')) return s === 'on' ? { text: tc('Open', 'state'), tone: 'warn' } : { text: tr('Closed') };
      if (e.deviceClass === 'motion' || e.deviceClass === 'occupancy') return { text: s === 'on' ? tr('Motion') : tc('Clear', 'motion') };
      if (e.deviceClass === 'moisture') return s === 'on' ? { text: tr('Wet'), tone: 'warn' } : { text: tr('Dry') };
      return { text: s === 'on' ? tr('On') : tr('Off') };
    case 'sensor': {
      const n = Number(s);
      const value = Number.isFinite(n) ? String(Math.round(n * 10) / 10) : s;
      return { text: e.unit ? `${value}${e.unit === '%' || e.unit.startsWith('°') ? '' : ' '}${e.unit}` : value };
    }
    case 'lock':
      return s === 'locked' ? { text: tr('Locked') } : { text: s === 'unlocked' ? tr('Unlocked') : cap(s), tone: 'warn' };
    case 'cover':
      return s === 'closed' ? { text: tr('Closed') } : { text: cap(s), tone: 'warn' };
    case 'person':
    case 'device_tracker':
      return { text: s === 'home' ? tc('Home', 'person') : s === 'not_home' ? tr('Away') : cap(s) };
    case 'scene':
      return { text: '' };
    case 'script':
      return { text: s === 'on' ? tr('Running') : '' };
    case 'automation':
      return { text: s === 'on' ? tr('Enabled') : tr('Disabled'), on: s === 'on' };
    case 'light':
    case 'switch':
    case 'fan':
    case 'input_boolean':
      return { text: s === 'on' ? tr('On') : tr('Off'), on: s === 'on' };
  }
  return { text: cap(s) };
}

const num = (n: number) => n.toLocaleString(locale());
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ');

export function HomeAssistantWidget({ entities: list }: { entities?: string }) {
  const { state, data } = useSource<HomeAssistantData>('homeassistant');
  const { snap } = useStore();
  const ids = parseEntities(list);
  const byId = new Map((data?.entities ?? []).map((e) => [e.id, e]));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!state) return null;
  if (!data && ids.length) return <Unread title="Home" source={state} />;
  async function act(id: string, action: 'toggle' | 'run') {
    setBusy(id);
    setError(null);
    try {
      await post(`/api/ha/${encodeURIComponent(id)}/${action}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }
  return (
    <Section title="Home" source={state} className="ha">
      {ids.length === 0 ? (
        <Empty>
          {tr('Nothing picked yet.')} <SetupLink>{tr('Pick lights, switches and scenes')}</SetupLink>
        </Empty>
      ) : (
        <ul className="ha-grid">
          {ids.map((id) => {
            const e = byId.get(id);
            if (!e) {
              return (
                <li key={id} className="ha-tile is-muted">
                  <span className="ha-name">{id}</span>
                  <span className="ha-state">{tr('Save the board to load it.')}</span>
                </li>
              );
            }
            const d = haDisplay(e);
            // A household device may still switch what's pinned here.
            const action = snap?.readOnly && !snap.household?.lights ? null : haActionFor(id);
            const body = (
              <>
                <span className="ha-name">{e.name}</span>
                {action === 'run' ? (
                  <span className="ha-state ha-run">{busy === id ? tr('Running') : d.text || tr('Run')}</span>
                ) : (
                  <span className={`ha-state ${d.tone ? `is-${d.tone}` : ''}`}>
                    {d.text}
                    {d.tone === 'warn' && <span className="ha-since"> {ago(e.changedAt)}</span>}
                  </span>
                )}
              </>
            );
            return (
              <li key={id} className={`ha-tile ${d.on ? 'is-on' : ''} ${d.tone === 'muted' ? 'is-muted' : ''}`}>
                {action ? (
                  <button
                    type="button"
                    className="ha-act"
                    disabled={busy === id}
                    aria-pressed={action === 'toggle' ? !!d.on : undefined}
                    title={action === 'toggle' ? (d.on ? tr('Turn off') : tr('Turn on')) : tr('Run')}
                    onClick={() => void act(id, action)}
                  >
                    {body}
                  </button>
                ) : (
                  <div className="ha-act">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Result failed={error ?? undefined} />
    </Section>
  );
}

const HA_KINDS: [string, string][] = [
  ['light', msg('Lights')],
  ['switch', msg('Switches')],
  ['scene', msg('Scenes')],
  ['script', msg('Scripts')],
  ['climate', msg('Climate')],
  ['fan', msg('Fans')],
  ['cover', msg('Covers')],
  ['lock', msg('Locks')],
  ['sensor', msg('Sensors')],
  ['binary_sensor', msg('Binary sensors')],
  ['automation', msg('Automations')],
];

/** The widget's settings: search every entity and tick the ones to show. */
export function HaPicker({ value, onChange, type = 'homeassistant' }: { value: string | undefined; onChange: (v: string) => void; type?: WidgetType }) {
  const rule = HA_WIDGETS[type] ?? HA_WIDGETS.homeassistant!;
  const [all, setAll] = useState<HaEntity[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const picked = parseEntities(value, type);
  useEffect(() => {
    fetch('/api/ha/entities')
      .then(async (r) => {
        const body = (await r.json()) as { entities?: HaEntity[]; error?: string };
        if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
        setAll((body.entities ?? []).filter((e) => !rule.domains.length || rule.domains.includes(e.id.split('.')[0])));
      })
      .catch((e: Error) => setError(e.message));
  }, []);
  // Kinds this house has, in the order people look for them.
  const kinds = useMemo(() => HA_KINDS.filter(([d]) => (all ?? []).some((e) => e.id.startsWith(`${d}.`))), [all]);
  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (all ?? []).filter((e) => (!kind || e.id.startsWith(`${kind}.`)) && (!t || e.id.includes(t) || e.name.toLowerCase().includes(t)));
  }, [all, q, kind]);
  // What's ticked stays in view at the top, whatever the search.
  const shown = useMemo(() => {
    const mine = picked.map((id) => (all ?? []).find((e) => e.id === id)).filter((e): e is HaEntity => !!e);
    return [...mine, ...matches.filter((e) => !picked.includes(e.id)).slice(0, 80)];
  }, [all, matches, value]);
  // A widget that takes one entity swaps it; the others add up to their limit.
  const toggle = (id: string) => onChange((picked.includes(id) ? picked.filter((x) => x !== id) : rule.max === 1 ? [id] : [...picked, id].slice(0, rule.max)).join(','));
  return (
    <div className="ha-picker">
      <span>
        {rule.max === 1 ? tr('Pick one') : tr('Entities, {n} of {max}', { n: picked.length, max: rule.max })}
      </span>
      {error ? (
        <p className="settings-note crit-text">{error}</p>
      ) : (
        <>
          <input className="field" type="search" placeholder={tr('Search lights, sensors, scenes')} value={q} onChange={(e) => setQ(e.target.value)} />
          {kinds.length > 1 && (
            <div className="hide-chips ha-kinds" role="group" aria-label={tr('Kind')}>
              {kinds.map(([d, label]) => (
                <button key={d} type="button" className="chip" aria-pressed={kind === d} onClick={() => setKind(kind === d ? '' : d)}>
                  {tr(label)}
                </button>
              ))}
            </div>
          )}
          <ul className="ha-pick-list">
            {!all && <li className="settings-note">{tr('Loading entities')}</li>}
            {shown.map((e) => (
              <li key={e.id}>
                <label>
                  <input type="checkbox" checked={picked.includes(e.id)} onChange={() => toggle(e.id)} />
                  <span>{e.name}</span>
                  <span className="mono ha-pick-id">{e.id}</span>
                </label>
              </li>
            ))}
          </ul>
          {matches.length > 80 && <p className="settings-note">{tr('Showing 80 of {n}. Search or pick a kind to narrow it.', { n: num(matches.length) })}</p>}
          {type === 'homeassistant' && <p className="settings-note">{tr('Lights, switches, fans and automations toggle; scenes and scripts run. Locks, garage doors and alarms show their state only.')}</p>}
          {type === 'shades' && <p className="settings-note">{tr('Blinds, shades, curtains, awnings and shutters open, stop and close. Garage doors, gates and doors show their state only.')}</p>}
          {type === 'rooms' && <p className="settings-note">{tr('Pick a temperature sensor for each room. Humidity and other number sensors work too.')}</p>}
        </>
      )}
    </div>
  );
}

// ---------- Wake-on-LAN ----------

export function WakeWidget() {
  const { snap } = useStore();
  const [sent, setSent] = useState<Record<string, { state: 'sending' | 'sent' | 'failed'; why?: string }>>({});
  const names = snap?.wake ?? [];
  if (!snap?.features?.includes('wake')) return null;
  async function wake(name: string) {
    setSent((s) => ({ ...s, [name]: { state: 'sending' } }));
    try {
      await post(`/api/wake/${encodeURIComponent(name)}`);
      setSent((s) => ({ ...s, [name]: { state: 'sent' } }));
    } catch (err) {
      setSent((s) => ({ ...s, [name]: { state: 'failed', why: (err as Error).message } }));
    }
  }
  return (
    <Section title="Wake">
      {names.length === 0 ? (
        <Empty>{tr('No machines to wake yet.')} <ConnectOne sources={['wake']} label={tr('Add one')} /></Empty>
      ) : (
        <Rows>
          {names.map((n) => {
            const s = sent[n];
            return (
              <Row
                key={n}
                name={n}
                why={s?.state === 'failed' ? s.why : undefined}
                tone={s?.state === 'failed' ? 'crit' : undefined}
                // A packet sent says nothing about the machine waking: "Sent", never "Awake".
                sub={s?.state === 'sent' ? tr('Wake signal sent') : undefined}
                end={
                  snap.readOnly ? undefined : (
                    <Button kind="word" busy={s?.state === 'sending'} aria-label={tr('Wake {name}', { name: n })} onClick={() => void wake(n)}>
                      {tr('Wake')}
                    </Button>
                  )
                }
              />
            );
          })}
        </Rows>
      )}
      <p className="sr-only" role="status">{names.filter((n) => sent[n]?.state === 'sent').map((n) => `${n}: ${tr('Wake signal sent')}`).join('. ')}</p>
    </Section>
  );
}

// ---------- Uptime Kuma ----------

const KUMA_ORDER: Record<KumaState, number> = { down: 0, pending: 1, maintenance: 2, unknown: 3, up: 4 };
const KUMA_WORDS: Record<KumaState, string> = { up: msg('Up'), down: msg('Down'), pending: msg('Retrying'), maintenance: msg('Maintenance'), unknown: msg('No checks yet') };

function Beats({ m }: { m: KumaMonitor }) {
  const bad = m.beats.filter((b) => b === 'down').length;
  return (
    <span className="beats" role="img" aria-label={`${m.name}, ${tr('last {n} checks', { n: m.beats.length })}: ${bad ? tr('{n} down', { n: bad }) : tr('all up')}`}>
      {m.beats.map((b, i) => (
        <i key={i} className={`beat beat-${b}`} />
      ))}
    </span>
  );
}

/** Uptime Kuma, Gatus and Healthchecks.io in one list; a link out only when there's one of them. */
const MONITOR_SOURCES = ['uptimekuma', 'gatus', 'healthchecks', 'mailcow', 'traefik', 'npm', 'pbs', 'authentik', 'backrest', 'sitewatcher'] as const;

export function UptimeWidget({ now }: { now: number }) {
  const { snap } = useStore();
  const { limit = 8 } = useWidget();
  const asked = MONITOR_SOURCES.map((id) => snap?.sources[id] as SourceState<UptimeKumaData> | undefined).filter((s): s is SourceState<UptimeKumaData> => !!s);
  if (!asked.length) return null;
  const parts = asked.filter((s) => s.data);
  const state = asked.find((s) => !s.ok && s.error) ?? asked[0];
  if (!parts.length) return <Unread title="Uptime" source={state} />;
  const data = { link: parts.length === 1 ? parts[0].data!.link : '', monitors: parts.flatMap((s) => s.data!.monitors) };
  const sorted = [...data.monitors].sort((a, b) => KUMA_ORDER[a.status] - KUMA_ORDER[b.status] || a.name.localeCompare(b.name));
  const down = sorted.filter((m) => m.status === 'down').length;
  const up = sorted.filter((m) => m.status === 'up').length;
  const rest = sorted.slice(limit);
  const restDown = rest.filter((m) => m.status !== 'up').length;
  const restSaid = restDown ? tr('{n} more, {down} not up', { n: rest.length, down: restDown }) : tr('{n} more, all up', { n: rest.length });
  const word = (m: KumaMonitor) =>
    m.status === 'up' ? (m.uptime24 != null ? `${m.uptime24 % 1 ? dec(m.uptime24, 1) : m.uptime24}%` : m.ping != null ? `${m.ping} ms` : tr('Up')) : String(m.id).startsWith('hc-') && m.status === 'pending' ? tr('Late') : tr(KUMA_WORDS[m.status]);
  return (
    <Section title="Uptime" count={down ? tr('{n} down', { n: down }) : sorted.length ? tr('{n} of {total} up', { n: up, total: sorted.length }) : undefined} source={state} action={data.link ? { label: 'Open', href: data.link } : undefined}>
      {sorted.length === 0 ? (
        <Empty>{tr('No monitors yet. Add some in Uptime Kuma, Gatus or Healthchecks.')}</Empty>
      ) : (
        <Rows>
          {sorted.slice(0, limit).map((m) => (
            <Row
              key={m.id}
              className="has-beats"
              name={m.name}
              title={m.group}
              value={
                <>
                  <Beats m={m} />
                  <span className="beats-word">{word(m)}</span>
                </>
              }
              tone={m.status === 'down' ? 'crit' : m.status === 'pending' ? 'warn' : undefined}
              why={m.status !== 'up' && (m.msg || m.since) ? [m.msg, m.since ? agoLong(m.since, now) : ''].filter(Boolean).join(', ') : undefined}
            />
          ))}
        </Rows>
      )}
      {rest.length > 0 && (
        <Note>
          {data.link ? (
            <a href={data.link} target="_blank" rel="noreferrer">
              {restSaid}
            </a>
          ) : (
            restSaid
          )}
        </Note>
      )}
    </Section>
  );
}

// ---------- Ad blocking ----------

const BLOCKERS = [
  { id: 'pihole', label: 'Pi-hole' },
  { id: 'adguard', label: 'AdGuard Home' },
] as const;

function Blocker({ id, label, showName, now }: { id: 'pihole' | 'adguard'; label: string; showName: boolean; now: number }) {
  const { state, data } = useSource<DnsData>(id);
  const { snap } = useStore();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!state) return null;
  // Of two, the one that hasn't answered says so in its own part.
  if (!data)
    return showName ? (
      <>
        <RowsHead>{label}</RowsHead>
        <Empty>{state.error ? tr("{name} isn't answering.", { name: label }) : tr('Waiting for {name}.', { name: label })}</Empty>
      </>
    ) : null;
  async function act(action: string) {
    setBusy(true);
    setError(null);
    try {
      await post(`/api/dns/${id}/${action}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  // The board clock ticks once a minute; the later of the two keeps "30 min" from reading 31.
  const left = data.resumesAt ? Math.max(1, Math.ceil((data.resumesAt - Math.max(now, Date.now())) / 60_000)) : 0;
  return (
    <>
      {showName && <RowsHead>{label}</RowsHead>}
      <Figures>
        <Figure lead value={`${dec(data.pct, data.pct % 1 ? 1 : 0)}%`} unit={tr('blocked')} />
        <Figure value={data.blocked.toLocaleString(locale())} unit={tr('of {n} queries today', { n: num(data.queries) })} />
      </Figures>
      {data.protecting ? (
        data.listSize ? <Note>{tr('On, {n} domains on the lists', { n: num(data.listSize) })}</Note> : <Note>{tr('On')}</Note>
      ) : (
        <Note tone="warn">{data.resumesAt ? tr('Paused, back on in {time}', { time: left >= 60 ? `${Math.round(left / 60)} h` : `${left} min` }) : tr('Off, with no timer')}</Note>
      )}
      {!snap?.readOnly && (
        <div className="row-actions dns-actions">
          {data.protecting ? (
            <>
              <span className="row-aside">{tr('Pause')}</span>
              {([['pause-5', '5 min', tr('Pause {name} for 5 minutes', { name: label })], ['pause-30', '30 min', tr('Pause {name} for 30 minutes', { name: label })], ['pause-60', '1 h', tr('Pause {name} for an hour', { name: label })]] as const).map(([action, word, long]) => (
                <Button key={action} kind="word" disabled={busy} aria-label={long} onClick={() => void act(action)}>
                  {word}
                </Button>
              ))}
            </>
          ) : (
            <Button kind="word" disabled={busy} onClick={() => void act('resume')}>
              {tr('Turn back on')}
            </Button>
          )}
        </div>
      )}
      <Result failed={error ?? undefined} />
    </>
  );
}

export function DnsWidget({ now }: { now: number }) {
  const pihole = useSource<DnsData>('pihole');
  const adguard = useSource<DnsData>('adguard');
  const { snap } = useStore();
  const from = { pihole, adguard };
  const on = BLOCKERS.filter((b) => from[b.id].state);
  if (!on.length) return null;
  const source = on.map((b) => from[b.id].state!).find((s) => !s.ok && s.error) ?? (on.length === 1 ? from[on[0].id].state : undefined);
  if (on.length === 1 && !from[on[0].id].data) return <Unread title="Ad blocking" source={from[on[0].id].state!} />;
  return (
    <Section title="Ad blocking" source={source} action={snap?.household ? undefined : { label: 'Query log', to: '/blocking' }}>
      {on.map((b) => (
        <Blocker key={b.id} id={b.id} label={b.label} showName={on.length > 1} now={now} />
      ))}
    </Section>
  );
}

// ---------- Internet speed ----------

export function SpeedWidget({ now }: { now: number }) {
  const { state, data } = useSource<SpeedData>('speedtest');
  if (!state) return null;
  if (!data) return <Unread title="Internet" source={state} />;
  const l = data.latest;
  const failed = !!data.lastFailed && (!l || data.lastFailed > l.at);
  return (
    <Section title="Internet" source={state}>
      {!l ? (
        <Empty>{failed ? tr('The first speed test failed. Speedtest Tracker tries again on its schedule.') : tr('No speed tests yet. Speedtest Tracker runs them on its schedule.')}</Empty>
      ) : (
        <>
          <Figures>
            <Figure lead value={Math.round(l.down)} unit={tr('Mbps down')} tone={l.healthy === false ? 'warn' : undefined} />
            <Figure value={Math.round(l.up)} unit={tc('up', 'speed')} />
            {l.ping != null && <Figure value={Math.round(l.ping)} unit="ms ping" />}
          </Figures>
          <Spark data={data.runs.map((r) => [r.at, r.down] as [number, number])} height={28} format={(v) => `${Math.round(v)} Mbps`} label={tr('Download speed, last 24 hours')} />
          {failed && <Note tone="warn">{tr('The last test failed.')}</Note>}
          <Note>
            {[l.server ? tr('Tested {ago} against {server}', { ago: agoLong(l.at, now), server: l.server }) : tr('Tested {ago}', { ago: agoLong(l.at, now) }), l.loss ? tr('{n}% packet loss', { n: l.loss }) : ''].filter(Boolean).join(', ')}
          </Note>
        </>
      )}
    </Section>
  );
}

// ---------- Calendar ----------

/** The days ahead, grouped by day; all-day events first in each. */
export function CalendarWidget({ now }: { now: number }) {
  const { state, data } = useSource<CalendarData>('calendar');
  const { limit = 8 } = useWidget();
  const { clock24 } = useAppearance();
  if (!state) return null;
  if (!data) return <Unread title="Calendar" source={state} />;
  const upcoming = data.events.filter((e) => (e.end ?? e.start + (e.allDay ? 86_400_000 : 0)) > now || e.start > now).slice(0, limit);
  const calendars = new Set(data.events.map((e) => e.calendar).filter(Boolean));
  const dayKey = (t: number) => new Date(t).toDateString();
  // An event already under way (a trip, a conference) files under today, the
  // day it's showing in; the grouping below uses the same day, so it can't vanish.
  const shownDay = (e: (typeof upcoming)[number]) => dayKey(Math.max(e.start, now));
  const days = [...new Set(upcoming.map(shownDay))];
  // "7 PM" on the hour, but always "19:00" on a 24-hour clock: a bare 19 isn't a time.
  const time = (t: number) => new Date(t).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit', hour12: !clock24 }).replace(clock24 ? '' : ':00', '');
  return (
    <Section title="Calendar" source={state} className="cal-widget">
      {!upcoming.length ? (
        <Empty>{data.failed ? tr("Nothing in the calendars that loaded.") : tr('Nothing on the calendar.')}</Empty>
      ) : (
        <div className="calw-days">
          {days.map((k) => (
            <div key={k} className="calw-day">
              <RowsHead>{dayLabel(new Date(k).getTime(), now)}</RowsHead>
              <ul>
                {upcoming
                  .filter((e) => shownDay(e) === k)
                  .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start)
                  .map((e) => (
                    <li key={e.id}>
                      <span className="calw-time">{e.allDay ? tr('All day') : time(e.start)}</span>
                      <span className="calw-main">
                        <span className="calw-title">{e.title}</span>
                        {(e.location || (calendars.size > 1 && e.calendar)) && <span className="calw-where">{[e.location, calendars.size > 1 ? e.calendar : ''].filter(Boolean).join(', ')}</span>}
                      </span>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      {!!data.failed && <Note tone="warn">{tn(data.failed, "{n} calendar isn't answering.", "{n} calendars aren't answering.")}</Note>}
    </Section>
  );
}

// ---------- Books ----------

/** Hardcover or Goodreads, Kavita and Komga in one widget; a heading for each only when there is more than one. */
const BOOK_SOURCES = ['books', 'kavita', 'komga'] as const;

export function BooksWidget() {
  const books = useSource<BooksData>(BOOK_SOURCES[0]);
  const kavita = useSource<BooksData>(BOOK_SOURCES[1]);
  const komga = useSource<BooksData>(BOOK_SOURCES[2]);
  const { limit = 4 } = useWidget();
  const set = [books, kavita, komga].filter((x) => x.state);
  if (!set.length) return null;
  const lists = set.flatMap((x) => (x.data ? [x.data] : []));
  if (set.length === 1 && !lists.length) return <Unread title="Books" source={set[0].state!} />;
  const one = set.length === 1 ? lists[0] : undefined;
  return (
    <Section title="Books" source={set.length === 1 ? set[0].state : undefined} count={lists.some((d) => d.books.length) ? tr('reading now') : undefined} action={one ? { label: tr('Open {name}', { name: one.source }), href: one.webUrl } : undefined}>
      {lists.length > 0 && lists.every((d) => !d.books.length) && <Empty>{one && one.source !== 'Kavita' && one.source !== 'Komga' ? tr('Nothing on the currently-reading shelf.') : tr('Nothing in progress.')}</Empty>}
      {lists.map(
        (d) =>
          d.books.length > 0 && (
            <Fragment key={d.source}>
              {!one && <RowsHead href={d.webUrl}>{d.source}</RowsHead>}
              <Rows>
                {d.books.slice(0, limit).map((b, i) => (
                  <Row
                    key={`${b.title}-${i}`}
                    name={b.title}
                    sub={b.author}
                    stacked
                    lead={
                      b.cover ? (
                        <img className="book-cover" src={b.cover} alt="" loading="lazy" />
                      ) : (
                        <span className="book-cover book-blank" aria-hidden>
                          {b.title.trim().charAt(0)}
                        </span>
                      )
                    }
                    value={b.progress !== undefined ? `${Math.round(b.progress * 100)}%` : undefined}
                    meter={b.progress !== undefined ? { value: b.progress * 100, label: `${b.title}, ${Math.round(b.progress * 100)}%` } : undefined}
                  />
                ))}
              </Rows>
              <More n={d.books.length - limit} where={d.source} href={d.webUrl} />
            </Fragment>
          ),
      )}
      {set.length > 1 && <Silent states={set.map((x) => x.state)} />}
    </Section>
  );
}

// ---------- Notes ----------

/** What a note looks like, in the reader's language. */
const sampleNote = () => [tr('Groceries'), `- [ ] ${tr('Milk')}`, `- [x] ${tr('Coffee')}`, `- [ ] ${tr('Furnace filter')}`, tr('Guest Wi-Fi: on the fridge')].join('\n');

/** A shared note. Lines starting "- [ ]" or "- [x]" are checkboxes you can tick. */
export function NotesWidget({ id }: { id: string }) {
  const readOnly = !!useStore().snap?.readOnly;
  const [text, setText] = useState<string | null>(null);
  /** When the copy shown was saved, 0 for a note not written yet. A save names it, so another device's save isn't overwritten. */
  const [at, setAt] = useState(0);
  /** The last load failed: before any copy arrived, or a refresh of the one shown. */
  const [unreached, setUnreached] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [err, setErr] = useState('');
  useUnsaved(editing && draft !== text);
  const { preview } = useWidget();
  // A preview with nothing written yet shows what a note looks like, not an empty one.
  const own = (text: string) => text || (preview ? sampleNote() : '');
  const show = (n: { text: string; at: number } | undefined) => {
    setText(own(n?.text ?? ''));
    setAt(n?.at ?? 0);
  };
  // A failed load keeps what's shown: a network blip never looks like an emptied note.
  const load = () =>
    void fetch('/api/notes')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((all: Record<string, { text: string; at: number }>) => (show(all[id]), setUnreached(false)))
      .catch(() => setUnreached(true));
  useEffect(() => {
    load();
    const t = setInterval(() => !editing && load(), 30_000);
    return () => clearInterval(t);
  }, [id, editing]);
  type Note = { text: string; at: number };
  const put = (next: string, base: number) => send<Note>(`/api/notes/${encodeURIComponent(id)}`, { method: 'PUT', body: { text: next, base } });
  /** True once saved. A failure keeps the draft open with the reason beside it; another device's save since shows theirs and keeps the draft. */
  const save = async (next: string): Promise<boolean> => {
    setErr('');
    const res = await put(next, at);
    if (!res.ok && res.status === 409) {
      show(res.body?.note as Note | undefined);
      setErr(tr('Changed on another device while you wrote. Save again to replace it with yours, or Cancel to see it.'));
      return false;
    }
    if (!res.ok) {
      setErr(res.error);
      return false;
    }
    show(res.data);
    return true;
  };
  if (text === null)
    return unreached ? (
      <Section title="Notes" className="notes" action={{ label: 'Try again', onClick: load }}>
        <p className="note warn-text" role="status">{tr("Can't load this note right now. Nothing in it has changed.")}</p>
      </Section>
    ) : (
      <Section title="Notes" className="notes">
        <Empty>{tr('Loading')}</Empty>
      </Section>
    );
  /** Tick one box. Another device saved first: tick the same line in their copy, so both changes stay. */
  const toggle = async (i: number) => {
    const flip = (lines: string[], n: number) => {
      lines[n] = lines[n].replace(/^(\s*- \[)( |x)(\])/i, (_, a, b, c) => `${a}${b === ' ' ? 'x' : ' '}${c}`);
      return lines.join('\n');
    };
    setErr('');
    const line = text.split('\n')[i];
    const res = await put(flip(text.split('\n'), i), at);
    if (!res.ok && res.status === 409) {
      const theirs = (res.body?.note as Note | undefined) ?? { text: '', at: 0 };
      const lines = theirs.text.split('\n');
      const n = lines.indexOf(line);
      const again = n < 0 ? null : await put(flip(lines, n), theirs.at);
      if (again?.ok) return show(again.data);
      show(theirs);
      return setErr(tr("Changed on another device, so that tick didn't save. Tick it again."));
    }
    if (!res.ok) return setErr(res.error);
    show(res.data);
  };
  return (
    <Section title="Notes" className="notes" action={readOnly || editing ? undefined : { label: text ? tr('Edit') : tr('Write'), onClick: () => (setDraft(text), setEditing(true)) }}>
      {editing ? (
        <div className="notes-edit">
          <textarea className="field" value={draft} rows={Math.min(14, Math.max(4, draft.split('\n').length + 1))} onChange={(e) => setDraft(e.target.value)} placeholder={`${tr('Groceries')}\n- [ ] ${tr('Milk')}\n- [ ] ${tr('Coffee')}`} autoFocus />
          <div className="notes-actions">
            <Button onClick={() => void save(draft).then((ok) => ok && setEditing(false))}>{tr('Save')}</Button>
            <Button kind="word" onClick={() => setEditing(false)}>
              {tr('Cancel')}
            </Button>
            {err && <span className="warn-text" role="alert">{err}</span>}
          </div>
        </div>
      ) : !text.trim() ? (
        <Empty>{tr('Nothing here yet. A shopping list, the Wi-Fi password for guests, who feeds the cat.')}</Empty>
      ) : (
        <ul className="ticks">
          {text.split('\n').map((l, i) => {
            const box = /^\s*- \[( |x)\]\s?(.*)$/i.exec(l);
            if (box)
              return (
                <li key={i} className={box[1].toLowerCase() === 'x' ? 'is-done' : undefined}>
                  <label>
                    <input type="checkbox" checked={box[1].toLowerCase() === 'x'} disabled={readOnly} onChange={() => void toggle(i)} />
                    <span>{box[2]}</span>
                  </label>
                </li>
              );
            return <li key={i}>{l.replace(/^\s*[-*]\s/, '• ') || '\u00a0'}</li>;
          })}
        </ul>
      )}
      {!editing && err && <p className="note warn-text" role="alert">{err}</p>}
      {!editing && !err && unreached && <p className="note warn-text" role="status">{tr("Can't reach Patchboard. This is the last copy it had.")}</p>}
    </Section>
  );
}

// ---------- Network: UniFi, Tailscale ----------

/** Clients and devices from UniFi, machines from Tailscale; trouble first. */
export function NetworkWidget({ now }: { now: number }) {
  const unifi = useSource<UnifiData>('unifi');
  const ts = useSource<TailnetData>('tailscale');
  const { limit = 6 } = useWidget();
  const quiet = useStore().snap?.ignoredAlerts ?? [];
  const states = [unifi.state, ts.state].filter((s) => !!s);
  if (!states.length) return null;
  // The one in trouble has the header; with none, the first.
  const state = states.find((s) => !s.ok && s.error) ?? states[0];
  if (!unifi.data && !ts.data) return <Unread title="Network" source={state} />;
  const off = unifi.data?.devices.filter((d) => !d.online) ?? [];
  const soon = (d: TailnetData['devices'][number]) => d.keyExpires != null && d.keyExpires - now < 7 * 86_400_000;
  const machines = [...(ts.data?.devices ?? [])].sort((a, b) => Number(soon(b)) - Number(soon(a)) || Number(b.online) - Number(a.online));
  // A household device is told how many are online, not whose they are.
  const named = machines.filter((d) => d.name);
  return (
    <Section title="Network" source={state}>
      {unifi.data && (
        <>
          <Figures>
            <Figure lead value={unifi.data.clients} unit={unifi.data.clients === 1 ? tr('client') : tr('clients')} />
            <Figure value={`${unifi.data.devices.length - off.length}/${unifi.data.devices.length}`} unit={tr('devices online')} tone={off.some((d) => !quiet.includes(`unifi-${d.id}`)) ? 'warn' : undefined} />
          </Figures>
          <Rows>
            {off.slice(0, limit).map((d) => {
              const ignored = quiet.includes(`unifi-${d.id}`);
              return <Row key={d.id} name={d.name} value={ignored ? tr('Offline, ignored') : tr('Offline')} tone={ignored ? undefined : 'warn'} muted={ignored} />;
            })}
            {unifi.data.health && <UnifiHealthRows h={unifi.data.health} now={now} />}
          </Rows>
        </>
      )}
      {ts.data && (
        <>
          <RowsHead aside={tr('{n} of {of} online', { n: ts.data.devices.filter((d) => d.online).length, of: ts.data.devices.length })}>Tailscale</RowsHead>
          <Rows>
            {named.slice(0, limit).map((d) => {
              const days = d.keyExpires != null ? Math.round((d.keyExpires - now) / 86_400_000) : null;
              const expired = days != null && days < 0;
              return (
                <Row
                  key={d.id}
                  name={d.name}
                  sub={d.online && d.update ? tr('Update available') : undefined}
                  title={d.os}
                  value={expired ? tr('Key expired') : soon(d) ? tn(Math.max(1, days!), 'Key expires in {n} day', 'Key expires in {n} days') : d.online ? tr('Online') : d.lastSeen ? tr('Seen {ago}', { ago: agoLong(d.lastSeen, now) }) : tr('Offline')}
                  tone={expired ? 'crit' : soon(d) ? 'warn' : undefined}
                  muted={!d.online && !expired && !soon(d)}
                />
              );
            })}
          </Rows>
          <More n={named.length - limit} />
        </>
      )}
    </Section>
  );
}

/** The gateway's own view of the line out: is the internet up, how fast is it now, and its last speed test. */
function UnifiHealthRows({ h, now }: { h: NonNullable<UnifiData['health']>; now: number }) {
  const mbps = (bytesPerSec?: number) => {
    if (bytesPerSec == null) return '?';
    const m = (bytesPerSec * 8) / 1e6;
    return m >= 10 ? String(Math.round(m)) : dec(m, 1);
  };
  const PARTS: Record<string, string> = { www: tr('Internet'), wan: 'WAN', wlan: 'Wi-Fi', lan: 'LAN', vpn: 'VPN' };
  const www = h.status.find((s) => s.part === 'www')?.status;
  const bad = h.status.filter((s) => s.status !== 'ok' && s.part !== 'www');
  return (
    <>
      <Row
        name={tr('Internet')}
        sub={[h.latencyMs != null ? `${h.latencyMs} ms` : '', h.uptimeSec != null ? tr('up {time}', { time: uptime(h.uptimeSec) }) : ''].filter(Boolean).join(', ')}
        value={www === 'ok' ? tr('Online') : www === 'error' ? tr('Down') : www === 'warning' ? tr('Trouble') : tr('No reading')}
        tone={www === 'error' ? 'crit' : www === 'warning' ? 'warn' : undefined}
      />
      {(h.isp || h.wanIp) && <Row name={h.isp ?? tr('Address')} value={h.wanIp} />}
      {(h.downBps != null || h.upBps != null) && <Row name={tr('Right now')} value={tr('{down} down, {up} up Mbps', { down: mbps(h.downBps), up: mbps(h.upBps) })} />}
      {h.speedtest && <Row name={tr('Speed test')} sub={h.speedtest.at ? agoLong(h.speedtest.at, now) : undefined} value={tr('{down} down, {up} up Mbps', { down: Math.round(h.speedtest.down), up: Math.round(h.speedtest.up) })} />}
      {bad.map((s) => (
        <Row key={s.part} name={PARTS[s.part] ?? s.part} value={s.status === 'error' ? tr('Down') : s.status === 'warning' ? tr('Trouble') : cap(s.status)} tone={s.status === 'error' ? 'crit' : 'warn'} />
      ))}
    </>
  );
}

// ---------- Portainer ----------

/** Every Docker environment: down and unhealthy first, then counts. */
export function DockerHostsWidget() {
  const { state, data } = useSource<PortainerData>('portainer');
  const { limit = 8 } = useWidget();
  if (!state) return null;
  if (!data) return <Unread title="Docker hosts" source={state} />;
  const total = data.envs.reduce((n, e) => n + e.running, 0);
  const rank = (e: PortainerData['envs'][number]) => (!e.up ? 0 : e.unhealthy ? 1 : 2);
  const envs = [...data.envs].sort((a, b) => rank(a) - rank(b));
  return (
    <Section title="Docker hosts" source={state} count={tr('{n} running', { n: total })} action={{ label: 'Open Portainer', href: data.webUrl }}>
      {!envs.length && <Empty>{tr('Portainer has no environments yet.')}</Empty>}
      <Rows>
        {envs.slice(0, limit).map((e) => (
          <Row
            key={e.id}
            name={e.name}
            title={e.docker ? `Docker ${e.docker}` : undefined}
            sub={e.up ? [tn(e.stacks, '{n} stack', '{n} stacks'), e.stopped ? tr('{n} stopped', { n: e.stopped }) : ''].filter(Boolean).join(', ') : undefined}
            value={!e.up ? tr('Down') : e.unhealthy ? tr('{n} unhealthy', { n: e.unhealthy }) : tr('{n} running', { n: e.running })}
            tone={!e.up ? 'crit' : e.unhealthy ? 'warn' : undefined}
          />
        ))}
      </Rows>
      <More n={envs.length - limit} where="Portainer" href={data.webUrl} />
    </Section>
  );
}

// ---------- Storage: Unraid, Synology, QNAP ----------

/** Every storage system: volumes as meters, then disks, trouble first. */
export function StorageWidget() {
  const { snap } = useStore();
  const { limit = 10 } = useWidget();
  const { temp: unit } = useAppearance();
  const limits = useLimits();
  if (!snap) return null;
  const systems = NAS_SOURCES.map((id) => ({ id, state: snap.sources[id] })).filter((x) => x.state);
  if (!systems.length) return null;
  const rank = { failed: 0, warn: 1, ok: 2 } as const;
  return (
    <Section title="Storage" source={systems.find((x) => !x.state!.ok && x.state!.error)?.state ?? systems[0].state}>
      {systems.map(({ id, state }) => {
        const n = state!.data as NasSystem | null;
        if (!n) return state!.error && systems.length === 1 ? null : <Empty key={id}>{state!.error ? tr("{name} isn't answering.", { name: state!.label }) : tr('Waiting for {name}.', { name: state!.label })}</Empty>;
        const level = (p: number) => storageLevel(p, limits);
        const disks = [...n.disks].sort((a, b) => rank[a.status] - rank[b.status]);
        return (
          <Fragment key={id}>
            {systems.length > 1 && (
              <RowsHead href={n.webUrl} aside={n.platform}>
                {n.name}
              </RowsHead>
            )}
            {n.state && <Note tone="crit">{n.state}.</Note>}
            <Rows label={tr('Volumes')}>
              {n.volumes.map((v) => {
                const used = v.total ? (v.used / v.total) * 100 : 0;
                const bad = v.status === 'failed' ? 'crit' : v.status === 'warn' ? 'warn' : level(used);
                return (
                  <Row
                    key={v.name}
                    name={v.name}
                    sub={tr('{free} free of {total}', { free: size(Math.max(0, v.total - v.used)), total: size(v.total) })}
                    value={`${Math.round(used)}%`}
                    tone={bad === 'ok' ? undefined : bad}
                    meter={{ value: used, level: bad, label: `${n.name}: ${tr('{name} storage used', { name: v.name })}` }}
                  />
                );
              })}
            </Rows>
            {/* Disks are many and mostly fine: small, side by side, trouble first. */}
            <ul className="nas-disks" aria-label={tr('Disks')}>
              {disks.slice(0, limit).map((d) => (
                <li key={d.name} title={[d.model, d.detail].filter(Boolean).join(', ')}>
                  <span className="nas-disk">{d.name}</span>
                  <span className={d.status === 'failed' ? 'crit-text' : d.status === 'warn' ? 'warn-text' : undefined}>{d.status !== 'ok' ? (d.detail ?? tr('Trouble')) : d.tempC != null ? `${deg(d.tempC, unit)}°` : tr('Asleep')}</span>
                </li>
              ))}
            </ul>
            <More n={disks.length - limit} href={n.webUrl} />
          </Fragment>
        );
      })}
    </Section>
  );
}

// ---------- NUT ----------

/** Each UPS: on mains or on battery, then charge, runtime and load. */
export function PowerWidget() {
  const { state, data } = useSource<NutData>('nut');
  if (!state) return null;
  if (!data) return <Unread title="Power" source={state} />;
  const out = data.ups.some((u) => u.onBattery);
  const mins = (s: number) => {
    const { h, m } = hoursMinutes(s / 60);
    return h ? tr('{h} h {m} min', { h, m }) : `${m} min`;
  };
  return (
    <Section title="Power" source={state} count={data.ups.length ? (out ? tr('On battery') : tr('On mains')) : undefined}>
      {!data.ups.length ? (
        <Empty>{tr('NUT knows no UPS yet.')}</Empty>
      ) : (
        <Rows>
          {data.ups.map((u) => {
            const low = u.charge != null && u.charge < 30 ? 'crit' : u.charge != null && u.charge < 60 ? 'warn' : 'ok';
            const word = u.lowBattery ? tr('Battery nearly empty') : u.onBattery ? tr('On battery') : u.replaceBattery ? tr('Replace battery') : '';
            const charge = u.charge != null ? `${Math.round(u.charge)}%` : '';
            return (
              <Row
                key={u.name}
                name={u.name}
                title={u.model}
                sub={[word ? charge : u.charging ? tr('Charging') : '', u.runtimeSec != null ? tr('{time} left', { time: mins(u.runtimeSec) }) : '', u.loadPct != null ? `${tr('{n}% load', { n: Math.round(u.loadPct) })}${u.watts ? `, ${u.watts} W` : ''}` : ''].filter(Boolean).join(', ')}
                value={word || charge}
                tone={u.onBattery || u.lowBattery ? 'crit' : u.replaceBattery ? 'warn' : undefined}
                meter={u.charge != null ? { value: u.charge, level: low, label: tr('{name} battery charge', { name: u.name }) } : undefined}
              />
            );
          })}
        </Rows>
      )}
    </Section>
  );
}

// ---------- Glances ----------

/** Every host: CPU and memory meters, the fullest disk, network, the hottest sensor. Trouble first. */
export function HostsWidget() {
  const { snap } = useStore();
  const { limit = 6 } = useWidget();
  const { temp: unit } = useAppearance();
  // Glances and Beszel hosts in one list.
  const asked = (['glances', 'beszel'] as const).map((id) => snap?.sources[id] as SourceState<GlancesData> | undefined).filter((s): s is SourceState<GlancesData> => !!s);
  const parts = asked.filter((s) => s.data);
  if (!asked.length) return null;
  const state = asked.find((s) => !s.ok && s.error) ?? asked[0];
  if (!parts.length) return <Unread title="Hosts" source={state} />;
  const hosts = parts.flatMap((s) => s.data!.hosts);
  const level = (p: number) => (p >= 90 ? 'crit' : p >= 75 ? 'warn' : 'ok');
  const worst = (h: GlancesData['hosts'][number]) => (h.ok ? Math.max(h.cpuPct, h.memPct, h.disks[0]?.pct ?? 0) : 999);
  const list = [...hosts].sort((a, b) => worst(b) - worst(a));
  const down = hosts.filter((h) => !h.ok).length;
  return (
    <Section title="Hosts" source={state} count={down ? tr('{n} not answering', { n: down }) : tn(hosts.length, '{n} host', '{n} hosts')}>
      {!hosts.length && <Empty>{tr('No hosts yet.')}</Empty>}
      <Rows>
        {list.slice(0, limit).map((h) => (
          <Row
            key={h.url}
            name={h.name}
            href={h.url}
            title={[h.os, h.uptime ? tr('up {time}', { time: h.uptime }) : ''].filter(Boolean).join(', ')}
            value={h.ok ? [`↓ ${speed(h.rx)}`, h.tempC != null ? `${deg(h.tempC, unit)}°` : ''].filter(Boolean).join('  ') : tr('Not answering')}
            tone={h.ok ? undefined : 'crit'}
          >
            {h.ok && (
              <Gauges>
                <Gauge label="CPU" value={`${Math.round(h.cpuPct)}%`} at={h.cpuPct} level={level(h.cpuPct)} name={tr('{name} CPU usage', { name: h.name })} />
                <Gauge label={tr('Memory')} value={`${Math.round(h.memPct)}%`} at={h.memPct} level={level(h.memPct)} name={tr('{name} memory usage', { name: h.name })} />
                {h.disks[0] && (
                  <Gauge
                    label={h.disks[0].mount === '/' ? tr('Disk') : h.disks[0].mount.split('/').pop()!}
                    value={`${Math.round(h.disks[0].pct)}%`}
                    at={h.disks[0].pct}
                    level={level(h.disks[0].pct)}
                    name={`${h.name}: ${tr('{name} storage used', { name: h.disks[0].mount })}`}
                  />
                )}
              </Gauges>
            )}
          </Row>
        ))}
      </Rows>
      <More n={hosts.length - limit} />
    </Section>
  );
}

// ---------- Scrutiny ----------

/** Drives: trouble first, then by name, each with temperature and age. */
export function DrivesWidget({ now }: { now: number }) {
  const { state, data } = useSource<ScrutinyData>('scrutiny');
  const { limit = 8 } = useWidget();
  const { temp: unit } = useAppearance();
  if (!state) return null;
  if (!data) return <Unread title="Drives" source={state} />;
  const rank = { failed: 0, warn: 1, ok: 2 } as const;
  const list = [...data.drives].sort((a, b) => rank[a.status] - rank[b.status]);
  const bad = data.drives.filter((d) => d.status !== 'ok').length;
  const last = Math.max(0, ...data.drives.map((d) => d.checkedAt ?? 0));
  const years = (h: number) => (h >= 8766 ? tr('{n} years', { n: (h / 8766).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }) : tn(Math.round(h / 24), '{n} day', '{n} days'));
  return (
    <Section title="Drives" source={state} count={bad ? tn(bad, '{n} needs you', '{n} need you') : data.drives.length ? tr('{n} healthy', { n: data.drives.length }) : undefined} action={{ label: 'Open Scrutiny', href: data.webUrl }}>
      {!list.length && <Empty>{tr('Scrutiny has no drives yet.')}</Empty>}
      <Rows>
        {list.slice(0, limit).map((d) => (
          <Row
            key={d.id}
            name={d.name}
            title={[d.model, d.host].filter(Boolean).join(', ')}
            sub={[d.model, d.hours != null ? years(d.hours) : '', d.status !== 'ok' && d.temp != null ? `${deg(d.temp, unit)}°` : ''].filter(Boolean).join(', ')}
            value={d.status === 'failed' ? tr('SMART failed') : d.status === 'warn' ? tr('Wearing out') : d.temp != null ? `${deg(d.temp, unit)}°` : undefined}
            tone={d.status === 'failed' ? 'crit' : d.status === 'warn' ? 'warn' : undefined}
          />
        ))}
      </Rows>
      <More n={list.length - limit} where="Scrutiny" href={data.webUrl} />
      {last > 0 && <Note>{tr('Checked {ago}', { ago: agoLong(last, now) })}</Note>}
    </Section>
  );
}

// ---------- Syncthing ----------

const SYNC_RANK = { error: 0, failing: 1, syncing: 2, paused: 3, idle: 4 } as const;

/** Folders, trouble first, then devices with their last contact. */
export function SyncWidget({ now }: { now: number }) {
  const { state, data } = useSource<SyncthingData>('syncthing');
  const { limit = 8 } = useWidget();
  const limits = useLimits();
  if (!state) return null;
  if (!data) return <Unread title="Sync" source={state} />;
  const folders = [...data.folders].sort((a, b) => SYNC_RANK[a.state] - SYNC_RANK[b.state] || a.label.localeCompare(b.label));
  // Without names there is a count and no list: a household device isn't told whose device is whose.
  const nameless = data.devices.some((d) => !d.name);
  const quiet = (d: SyncDevice) => !nameless && isQuiet(d, now, limits);
  const devices = [...data.devices].sort((a, b) => Number(quiet(b)) - Number(quiet(a)) || Number(b.connected) - Number(a.connected) || a.name.localeCompare(b.name));
  const bad = folders.filter((f) => f.state === 'error' || f.state === 'failing').length + devices.filter(quiet).length;
  const syncing = folders.filter((f) => f.state === 'syncing').length;
  const word = (f: SyncFolder) =>
    f.state === 'error' ? tr('Stopped') : f.state === 'failing' ? tr("{n} can't sync", { n: f.failing }) : f.state === 'syncing' ? `${f.pct}%` : f.state === 'paused' ? tr('Paused') : tr('Up to date');
  const on = devices.filter((d) => d.connected).length;
  return (
    <Section
      title="Sync"
      source={state}
      count={bad ? tn(bad, '{n} needs you', '{n} need you') : syncing ? tr('{n} syncing', { n: syncing }) : folders.length ? tr('All in sync') : undefined}
      action={{ label: 'Open Syncthing', href: data.webUrl }}
    >
      {!folders.length && <Empty>{tr('Syncthing shares no folders yet.')}</Empty>}
      <Rows label={tr('Folders')}>
        {folders.slice(0, limit).map((f) => (
          <Row
            key={f.id}
            name={f.label}
            sub={f.bytes ? size(f.bytes) : undefined}
            value={word(f)}
            tone={f.state === 'error' ? 'crit' : f.state === 'failing' ? 'warn' : undefined}
            why={f.state === 'error' || f.state === 'failing' ? f.error : undefined}
            muted={f.state === 'paused'}
            meter={f.state === 'syncing' ? { value: f.pct, label: tr('{name}, {n}% synced', { name: f.label, n: f.pct }) } : undefined}
          />
        ))}
      </Rows>
      <More n={folders.length - limit} where="Syncthing" href={data.webUrl} />
      {nameless && <Note>{tr('{n} of {of} devices connected', { n: on, of: devices.length })}</Note>}
      {devices.length > 0 && !nameless && (
        <>
          <RowsHead aside={tr('{n} of {of} connected', { n: on, of: devices.length })}>{tr('Devices')}</RowsHead>
          <Rows>
            {devices.slice(0, limit).map((d) => (
              <Row
                key={d.id}
                name={d.name}
                value={d.paused ? tr('Paused') : d.connected ? tr('Connected') : d.lastSeen ? tr('Seen {ago}', { ago: agoLong(d.lastSeen, now) }) : tr('Never connected')}
                tone={quiet(d) ? 'warn' : undefined}
                muted={!quiet(d) && !d.connected}
              />
            ))}
          </Rows>
          <More n={devices.length - limit} where="Syncthing" href={data.webUrl} />
        </>
      )}
    </Section>
  );
}

// ---------- Proxmox ----------

/** Nodes as meters, then guests: running ones busiest first, stopped ones after. */
export function ProxmoxWidget({ now: _now }: { now: number }) {
  const { state, data } = useSource<ProxmoxData>('proxmox');
  const { limit = 8 } = useWidget();
  const readOnly = !!useStore().snap?.readOnly;
  // One guest open at a time; shut down and reboot take a press and hold.
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ vmid: number; text: string; bad?: boolean; was?: boolean } | null>(null);
  if (!state) return null;
  if (!data) return <Unread title="Proxmox" source={state} />;
  const act = async (vmid: number, name: string, was: boolean, action: 'start' | 'shutdown' | 'reboot') => {
    setBusy(true);
    setMsg(null);
    try {
      await post(`/api/proxmox/${vmid}/${action}`);
      setMsg({ vmid, was: action === 'reboot' ? undefined : was, text: action === 'start' ? tr('Starting {name}.', { name }) : action === 'reboot' ? tr('Rebooting {name}.', { name }) : tr('Shutting {name} down.', { name }) });
    } catch (e) {
      setMsg({ vmid, text: (e as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  };
  // Guests keep their place (by ID) so a row never moves under your finger.
  const running = data.guests.filter((g) => g.running);
  const stopped = data.guests.filter((g) => !g.running);
  const shown = [...running, ...stopped].slice(0, limit);
  const guestSaid = (g: (typeof data.guests)[number]) => (g.running ? tr('Up {time} on {node}', { time: uptime(g.uptime), node: g.node }) : tr('Stopped, on {node}', { node: g.node }));
  const level = (v: number) => (v >= 0.9 ? 'crit' : v >= 0.75 ? 'warn' : 'ok');
  return (
    <Section
      title="Proxmox"
      source={state}
      className="pve"
      count={[tr('{n} running', { n: running.length }), stopped.length ? tr('{n} stopped', { n: stopped.length }) : ''].filter(Boolean).join(', ')}
      action={{ label: 'Open Proxmox', href: data.webUrl }}
    >
      <Rows label={tr('Nodes')}>
        {data.nodes.map((n) => (
          <Row key={n.name} name={n.name} value={n.online ? undefined : tr('Offline')} tone={n.online ? undefined : 'crit'}>
            {n.online && (
              <Gauges>
                <Gauge label="CPU" value={pct(n.cpu * 100)} at={n.cpu * 100} level={level(n.cpu)} name={tr('{name} CPU usage', { name: n.name })} />
                <Gauge label={tr('of {n}', { n: size(n.maxmem) })} value={size(n.mem)} at={n.maxmem ? (n.mem / n.maxmem) * 100 : 0} level={level(n.maxmem ? n.mem / n.maxmem : 0)} name={tr('{name} memory usage', { name: n.name })} />
              </Gauges>
            )}
          </Row>
        ))}
      </Rows>
      <RowsHead>{tr('Guests')}</RowsHead>
      {!shown.length && <Empty>{tr('No containers or virtual machines yet.')}</Empty>}
      <Rows>
        {shown.map((g) => {
          const said = msg?.vmid === g.vmid && (msg.bad || msg.was === undefined || msg.was === g.running) ? msg : null;
          return (
            <Row
              key={g.vmid}
              name={g.name}
              sub={`${g.kind === 'lxc' ? 'CT' : 'VM'} ${g.vmid}`}
              title={guestSaid(g)}
              value={g.running ? `${size(g.mem)}  ${pct(g.cpu * 100)}` : tr('Stopped')}
              muted={!g.running}
              open={open === g.vmid}
              onPress={readOnly ? undefined : () => (setOpen(open === g.vmid ? null : g.vmid), setMsg(null))}
            >
              {open === g.vmid && (
                <>
                  <div className="row-actions">
                    <span className="row-sub">
                      {guestSaid(g)}
                    </span>
                    {!g.running ? (
                      <Button kind="word" disabled={busy} onClick={() => void act(g.vmid, g.name, g.running, 'start')}>
                        {tr('Start')}
                      </Button>
                    ) : (
                      <>
                        <HoldButton className="text-button" disabled={busy} hint={tr('Hold to reboot')} onConfirm={() => void act(g.vmid, g.name, g.running, 'reboot')}>
                          {tr('Reboot')}
                        </HoldButton>
                        <HoldButton className="text-button" danger disabled={busy} hint={tr('Hold to shut down')} onConfirm={() => void act(g.vmid, g.name, g.running, 'shutdown')}>
                          {tr('Shut down')}
                        </HoldButton>
                      </>
                    )}
                  </div>
                  {/* The note goes once Proxmox reports the new state. */}
                  <Result done={said && !said.bad ? said.text : undefined} failed={said?.bad ? said.text : undefined} />
                </>
              )}
            </Row>
          );
        })}
      </Rows>
      <More n={data.guests.length - shown.length} where="Proxmox" href={data.webUrl} />
    </Section>
  );
}

// ---------- Immich ----------

/** Immich's queue names, as people say them. */
export const QUEUE_NAMES: Record<string, string> = {
  thumbnailGeneration: msg('thumbnails'),
  metadataExtraction: msg('metadata'),
  videoConversion: msg('video encoding'),
  faceDetection: msg('face detection'),
  facialRecognition: msg('face recognition'),
  smartSearch: msg('smart search'),
  duplicateDetection: msg('duplicate check'),
  storageTemplateMigration: msg('storage moves'),
  library: msg('library scan'),
  sidecar: msg('sidecar files'),
  migration: msg('migration'),
  backgroundTask: msg('cleanup'),
  search: msg('search index'),
  notifications: msg('notifications'),
  ocr: msg('text recognition'),
};

export function PhotosWidget() {
  const { state, data } = useSource<ImmichData>('immich');
  if (!state) return null;
  if (!data) return <Unread title="Photos" source={state} />;
  const busy = data.queues.filter((q) => q.active + q.waiting > 0).sort((a, b) => b.active + b.waiting - (a.active + a.waiting));
  const failed = data.queues.reduce((n, q) => n + q.failed, 0);
  const paused = data.queues.filter((q) => q.paused);
  const name = (q: string) => cap(QUEUE_NAMES[q] ? tr(QUEUE_NAMES[q]) : q);
  return (
    <Section title="Photos" source={state} action={{ label: 'Open Immich', href: data.webUrl }}>
      <Figures>
        <Figure lead value={data.photos.toLocaleString(locale())} unit={tr('photos')} />
        <Figure value={data.videos.toLocaleString(locale())} unit={tr('videos')} />
        <Figure value={size(data.usage)} />
      </Figures>
      {(busy.length > 0 || failed > 0 || paused.length > 0) && (
        <Rows>
          {failed > 0 && <Row name={tr('Failed jobs')} value={failed.toLocaleString(locale())} tone="warn" href={`${data.webUrl}/admin/jobs-status`} />}
          {busy.slice(0, 3).map((q) => (
            <Row key={q.name} name={name(q.name)} value={tr('{n} to go', { n: num(q.active + q.waiting) })} />
          ))}
          {paused.length > 0 && <Row name={tr('Paused')} sub={paused.map((q) => (QUEUE_NAMES[q.name] ? tr(QUEUE_NAMES[q.name]) : q.name)).join(', ')} muted />}
        </Rows>
      )}
      <Note>
        {[busy.length ? '' : tr('Nothing processing'), data.version ? `Immich ${data.version}` : ''].filter(Boolean).join('. ')}
      </Note>
    </Section>
  );
}

// ---------- Overseerr and Jellyseerr requests, and ReadMeABook's audiobooks ----------

function seasonsText(s: number[]): string {
  if (s.length === 1) return tr('Season {n}', { n: s[0] });
  const sorted = [...s].sort((a, b) => a - b);
  const run = sorted.every((n, i) => i === 0 || n === sorted[i - 1] + 1);
  return run ? tr('Seasons {from} to {to}', { from: sorted[0], to: sorted[sorted.length - 1] }) : tr('{n} seasons', { n: s.length });
}

/** A request's poster, small; a plain block where there is none, so the names line up. */
function Art({ src }: { src?: string }) {
  const [broken, setBroken] = useState(false);
  return src && !broken ? <img className="req-art" src={src} alt="" loading="lazy" onError={() => setBroken(true)} /> : <span className="req-art" aria-hidden />;
}

/** Where an audiobook request stands, in a few words. */
function bookState(b: BookRequest): string {
  if (b.status === 'awaiting_approval') return tr('waiting for approval');
  if (b.progress != null) return tr('{n}% downloaded', { n: b.progress });
  return b.status === 'downloading' ? tr('downloading') : b.status === 'searching' || b.status === 'awaiting_search' ? tr('searching') : b.status === 'processing' ? tr('processing') : tr('waiting');
}

export function RequestsWidget({ now }: { now: number }) {
  const { state, data } = useSource<SeerrData>('overseerr');
  const rmab = useSource<ReadMeABookData>('readmeabook');
  const { snap } = useStore();
  const { limit = 5, editing } = useWidget();
  const [busy, setBusy] = useState<number | string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // Where the line goes: under the audiobooks when a book was approved, so it shows where you tapped.
  const [doneBook, setDoneBook] = useState(false);
  // Books approved here lose Approve at once, before ReadMeABook's next poll moves them.
  const [approved, setApproved] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!done) return;
    // The row you acted on is gone: focus lands on what happened, once.
    document.getElementById('req-done')?.focus({ preventScroll: true });
    const t = setTimeout(() => setDone(null), 6000);
    return () => clearTimeout(t);
  }, [done]);
  if (!state && !rmab.state) return null;
  const requests = data?.requests ?? [];
  const coming = data?.coming ?? [];
  // ReadMeABook's audiobooks: waiting first, then downloading. Its failures
  // go to Needs attention, which already names them.
  const books = rmab.data ? [...rmab.data.waitingList, ...rmab.data.activeList] : [];
  const bookTotal = rmab.data ? rmab.data.waiting + rmab.data.active : 0;
  const states = [state, rmab.state].filter((s) => !!s);
  // Nothing to approve and nothing on the way: the widget steps aside.
  if (!requests.length && !coming.length && !books.length && !editing && states.every((s) => s.ok)) return null;
  async function act(id: number, action: 'approve' | 'decline') {
    setBusy(id);
    setError(null);
    const title = data?.requests.find((r) => r.id === id)?.title ?? tr('The request');
    try {
      await post(`/api/requests/${id}/${action}`);
      setDoneBook(false);
      setDone(action === 'approve' ? tr('Approved {title}. It’s on the way.', { title }) : tr('Declined {title}.', { title }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }
  async function approveBook(b: BookRequest) {
    setBusy(b.id);
    setError(null);
    try {
      await post(`/api/books/${encodeURIComponent(b.id)}/approve`);
      setApproved((prev) => new Set(prev).add(b.id));
      setDoneBook(true);
      setDone(tr('Approved {title}. It’s on the way.', { title: b.title }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }
  const shown = requests.slice(0, limit);
  const comingShown = coming.slice(0, Math.max(2, limit - shown.length));
  const booksShown = books.slice(0, Math.max(2, limit - shown.length - comingShown.length));
  const approvable = (b: BookRequest) => !!rmab.data?.canApprove && !snap?.readOnly && !approved.has(b.id) && !!rmab.data.waitingList.some((w) => w.id === b.id);
  const bookAsks = booksShown.filter(approvable);
  const booksRest = booksShown.filter((b) => !approvable(b));
  // Waiting counts what you can approve here: Seerr's. ReadMeABook alone counts its own.
  const pending = data ? data.pending : (rmab.data?.waiting ?? 0);
  // One light: the integration in trouble, or the only one connected.
  const source = states.find((s) => !s.ok) ?? (states.length === 1 ? states[0] : undefined);
  const booksUrl = rmab.data ? `${rmab.data.webUrl}/requests` : '';
  return (
    <Section
      title="Requests"
      count={pending ? tr('{n} waiting', { n: pending }) : undefined}
      source={source}
      className="requests"
      action={data ? (snap?.household ? undefined : { label: 'All requests', to: '/requests' }) : rmab.data ? { label: 'Open ReadMeABook', href: booksUrl } : undefined}
    >
      {shown.length === 0 && coming.length === 0 && books.length === 0 ? (
        (data || rmab.data) && <Empty>{tr('Nothing waiting for approval.')}</Empty>
      ) : shown.length === 0 ? null : (
        <Rows>
          {shown.map((r) => (
            <Row
              key={r.id}
              lead={<Art src={r.art} />}
              name={r.title}
              aside={r.year}
              href={r.href}
              sub={[r.by, agoLong(r.at, now), r.seasons ? seasonsText(r.seasons) : null, r.is4k ? '4K' : null].filter(Boolean).join(', ')}
              stacked
              actions={
                snap?.readOnly ? undefined : (
                  <>
                    <Button kind="word" disabled={busy === r.id} aria-label={tr('Approve {title}', { title: r.title })} onClick={() => void act(r.id, 'approve')}>
                      {tr('Approve')}
                    </Button>
                    <HoldButton className="text-button" danger disabled={busy === r.id} label={tr('Decline {title}', { title: r.title })} hint={tr('Hold to decline')} onConfirm={() => void act(r.id, 'decline')}>
                      {tr('Decline')}
                    </HoldButton>
                  </>
                )
              }
            />
          ))}
        </Rows>
      )}
      {data && data.pending > shown.length && (
        <Note>
          {snap?.household ? tr('{n} more waiting in Overseerr', { n: data.pending - shown.length }) : <Link to="/requests">{tr('{n} more waiting', { n: data.pending - shown.length })}</Link>}
        </Note>
      )}
      {done && !(doneBook && booksShown.length > 0) && (
        <p className="req-done" role="status" tabIndex={-1} id="req-done">
          {done}
        </p>
      )}
      {coming.length > 0 && (
        <>
          <RowsHead aside={data && data.processing > coming.length ? data.processing : undefined}>{tr('On the way')}</RowsHead>
          <Rows>
            {comingShown.map((r) => (
              <Row key={r.id} name={r.title} aside={r.year} href={r.href} stacked sub={[r.by, agoLong(r.at, now), r.seasons ? seasonsText(r.seasons) : null].filter(Boolean).join(', ')} />
            ))}
          </Rows>
        </>
      )}
      {booksShown.length > 0 && (
        <>
          {/* With Seerr's count up top, the audiobooks waiting for approval get their own. Its rows open ReadMeABook; with Seerr's link up top, this says so. */}
          <RowsHead
            aside={data && rmab.data?.waiting ? tr('{n} waiting', { n: rmab.data.waiting }) : bookTotal > booksShown.length ? bookTotal : undefined}
            actions={
              data && (
                <a className="text-button" href={booksUrl} target="_blank" rel="noreferrer">
                  {tr('Open ReadMeABook')}
                </a>
              )
            }
          >
            {tr('Audiobooks')}
          </RowsHead>
          {done && doneBook && (
            <p className="req-done" role="status" tabIndex={-1} id="req-done">
              {done}
            </p>
          )}
          <Rows>
            {/* With an approval token, a waiting audiobook gets Seerr's buttons. ReadMeABook lets no token decline, so Decline opens it. */}
            {bookAsks.map((b) => (
              <Row
                key={b.id}
                name={b.title}
                aside={b.author ? tr('by {name}', { name: b.author }) : undefined}
                href={booksUrl}
                sub={[b.by, agoLong(b.at, now), b.ebook ? tr('ebook') : null].filter(Boolean).join(', ')}
                stacked
                actions={
                  <>
                    <Button kind="word" disabled={busy === b.id} aria-label={tr('Approve {title}', { title: b.title })} onClick={() => void approveBook(b)}>
                      {tr('Approve')}
                    </Button>
                    <a className="text-button" href={booksUrl} target="_blank" rel="noreferrer" aria-label={tr('Decline {title} in ReadMeABook', { title: b.title })}>
                      {tr('Decline')}
                    </a>
                  </>
                }
              />
            ))}
            {booksRest.map((b) => (
              <Row
                key={b.id}
                name={b.title}
                aside={b.author ? tr('by {name}', { name: b.author }) : undefined}
                href={booksUrl}
                sub={[b.by, agoLong(b.at, now), b.ebook ? tr('ebook') : null, bookState(b)].filter(Boolean).join(', ')}
                stacked
              />
            ))}
          </Rows>
        </>
      )}
      <Result failed={error ?? undefined} />
      {states.length > 1 && <Silent states={states} />}
    </Section>
  );
}
