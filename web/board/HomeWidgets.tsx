// Widgets for the house and the network: Home Assistant entities, the car,
// Wake-on-LAN, Uptime Kuma monitors, ad blocking, internet speed, and
// Overseerr requests and ReadMeABook audiobooks.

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
import { Figure, Figures, Gauge, Gauges, More, Note, Row, Rows, RowsHead, Unread } from '../components/Rows.tsx';
import { Empty, Meter, Section } from '../components/ui.tsx';
import { ConnectOne } from '../components/ConnectOne.tsx';
import { t as tr } from '../lib/i18n.ts';
import { useAppearance } from '../lib/appearance.ts';
import { ago, agoLong, deg, pct, plural, size, uptime } from '../lib/format.ts';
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
  if (s === 'unavailable' || s === 'unknown') return { text: 'Unavailable', tone: 'muted' };
  switch (domain) {
    case 'binary_sensor':
      if (OPENING.has(e.deviceClass ?? '')) return s === 'on' ? { text: 'Open', tone: 'warn' } : { text: 'Closed' };
      if (e.deviceClass === 'motion' || e.deviceClass === 'occupancy') return { text: s === 'on' ? 'Motion' : 'Clear' };
      if (e.deviceClass === 'moisture') return s === 'on' ? { text: 'Wet', tone: 'warn' } : { text: 'Dry' };
      return { text: s === 'on' ? 'On' : 'Off' };
    case 'sensor': {
      const n = Number(s);
      const value = Number.isFinite(n) ? String(Math.round(n * 10) / 10) : s;
      return { text: e.unit ? `${value}${e.unit === '%' || e.unit.startsWith('°') ? '' : ' '}${e.unit}` : value };
    }
    case 'lock':
      return s === 'locked' ? { text: 'Locked' } : { text: s === 'unlocked' ? 'Unlocked' : cap(s), tone: 'warn' };
    case 'cover':
      return s === 'closed' ? { text: 'Closed' } : { text: cap(s), tone: 'warn' };
    case 'person':
    case 'device_tracker':
      return { text: s === 'home' ? 'Home' : s === 'not_home' ? 'Away' : cap(s) };
    case 'scene':
      return { text: '' };
    case 'script':
      return { text: s === 'on' ? 'Running' : '' };
    case 'automation':
      return { text: s === 'on' ? 'Enabled' : 'Disabled', on: s === 'on' };
    case 'light':
    case 'switch':
    case 'fan':
    case 'input_boolean':
      return { text: s === 'on' ? 'On' : 'Off', on: s === 'on' };
  }
  return { text: cap(s) };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ');

export function HomeAssistantWidget({ entities: list }: { entities?: string }) {
  const { state, data } = useSource<HomeAssistantData>('homeassistant');
  const { snap } = useStore();
  const ids = parseEntities(list);
  const byId = new Map((data?.entities ?? []).map((e) => [e.id, e]));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!state) return null;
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
    <Section title="Home" count={ids.length ? undefined : 'Home Assistant'} source={state} className="ha">
      {ids.length === 0 ? (
        <Empty>
          Nothing picked yet. <SetupLink>Pick lights, switches and scenes</SetupLink>
        </Empty>
      ) : (
        <ul className="ha-grid">
          {ids.map((id) => {
            const e = byId.get(id);
            if (!e) {
              return (
                <li key={id} className="ha-tile is-muted">
                  <span className="ha-name mono">{id}</span>
                  <span className="ha-state">{data ? 'Save the board to load it' : 'Loading'}</span>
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
                  <span className="ha-state ha-run">{busy === id ? 'Running' : d.text || 'Run'}</span>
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
                    title={action === 'toggle' ? `Turn ${d.on ? 'off' : 'on'}` : 'Run'}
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
      {error && <p className="settings-note crit-text">{error}</p>}
    </Section>
  );
}

const HA_KINDS: [string, string][] = [
  ['light', 'Lights'],
  ['switch', 'Switches'],
  ['scene', 'Scenes'],
  ['script', 'Scripts'],
  ['climate', 'Climate'],
  ['fan', 'Fans'],
  ['cover', 'Covers'],
  ['lock', 'Locks'],
  ['sensor', 'Sensors'],
  ['binary_sensor', 'Binary sensors'],
  ['automation', 'Automations'],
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
        {rule.max === 1 ? 'Pick one' : `Entities, ${picked.length} of ${rule.max}`}
      </span>
      {error ? (
        <p className="settings-note crit-text">{error}</p>
      ) : (
        <>
          <input className="field" type="search" placeholder="Search lights, sensors, scenes" value={q} onChange={(e) => setQ(e.target.value)} />
          {kinds.length > 1 && (
            <div className="hide-chips ha-kinds" role="group" aria-label="Kind">
              {kinds.map(([d, label]) => (
                <button key={d} type="button" className="chip" aria-pressed={kind === d} onClick={() => setKind(kind === d ? '' : d)}>
                  {label}
                </button>
              ))}
            </div>
          )}
          <ul className="ha-pick-list">
            {!all && <li className="settings-note">Loading entities</li>}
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
          {matches.length > 80 && <p className="settings-note">Showing 80 of {matches.length.toLocaleString(locale())}. Search or pick a kind to narrow it.</p>}
          {type === 'homeassistant' && <p className="settings-note">Lights, switches, fans and automations toggle; scenes and scripts run. Locks, garage doors and alarms show their state only.</p>}
          {type === 'shades' && <p className="settings-note">Blinds, shades, curtains, awnings and shutters open, stop and close. Garage doors, gates and doors show their state only.</p>}
          {type === 'rooms' && <p className="settings-note">Pick a temperature sensor for each room. Humidity and other number sensors work too.</p>}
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
const KUMA_WORDS: Record<KumaState, string> = { up: 'Up', down: 'Down', pending: 'Retrying', maintenance: 'Maintenance', unknown: 'No checks yet' };

function Beats({ m }: { m: KumaMonitor }) {
  const bad = m.beats.filter((b) => b === 'down').length;
  return (
    <span className="beats" role="img" aria-label={`${m.name}, last ${m.beats.length} checks: ${bad ? `${bad} down` : 'all up'}`}>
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
  const word = (m: KumaMonitor) =>
    m.status === 'up' ? (m.uptime24 != null ? `${m.uptime24 % 1 ? m.uptime24.toFixed(1) : m.uptime24}%` : m.ping != null ? `${m.ping} ms` : 'Up') : String(m.id).startsWith('hc-') && m.status === 'pending' ? 'Late' : KUMA_WORDS[m.status];
  return (
    <Section title="Uptime" count={down ? `${down} down` : sorted.length ? `${up} of ${sorted.length} up` : undefined} source={state} action={data.link ? { label: 'Open', href: data.link } : undefined}>
      {sorted.length === 0 ? (
        <Empty>No monitors yet. Add some in Uptime Kuma, Gatus or Healthchecks.</Empty>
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
              why={m.status !== 'up' && (m.msg || m.since) ? [m.msg, m.since ? `since ${ago(m.since, now)}` : ''].filter(Boolean).join(', ') : undefined}
            />
          ))}
        </Rows>
      )}
      {rest.length > 0 && (
        <Note>
          {data.link ? (
            <a href={data.link} target="_blank" rel="noreferrer">
              {rest.length} more{restDown ? `, ${restDown} not up` : ', all up'}
            </a>
          ) : (
            `${rest.length} more${restDown ? `, ${restDown} not up` : ', all up'}`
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
        <Figure lead value={`${data.pct}%`} unit="blocked" />
        <Figure value={data.blocked.toLocaleString(locale())} unit={`of ${data.queries.toLocaleString(locale())} queries today`} />
      </Figures>
      {data.protecting ? (
        data.listSize ? <Note>On, {data.listSize.toLocaleString(locale())} domains on the lists</Note> : <Note>On</Note>
      ) : (
        <Note tone="warn">{data.resumesAt ? `Paused, back on in ${left >= 60 ? `${Math.round(left / 60)} h` : `${left} min`}` : 'Off, with no timer'}</Note>
      )}
      {!snap?.readOnly && (
        <div className="row-actions dns-actions">
          {data.protecting ? (
            <>
              <span className="row-aside">Pause</span>
              {([['pause-5', '5 min', '5 minutes'], ['pause-30', '30 min', '30 minutes'], ['pause-60', '1 h', 'an hour']] as const).map(([action, word, long]) => (
                <Button key={action} kind="word" disabled={busy} aria-label={`Pause ${label} for ${long}`} onClick={() => void act(action)}>
                  {word}
                </Button>
              ))}
            </>
          ) : (
            <Button kind="word" disabled={busy} onClick={() => void act('resume')}>
              Turn back on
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
        <Empty>{failed ? tr('The first speed test failed. Speedtest Tracker tries again on its schedule.') : 'No speed tests yet. Speedtest Tracker runs them on its schedule.'}</Empty>
      ) : (
        <>
          <Figures>
            <Figure lead value={Math.round(l.down)} unit="Mbps down" tone={l.healthy === false ? 'warn' : undefined} />
            <Figure value={Math.round(l.up)} unit="up" />
            {l.ping != null && <Figure value={Math.round(l.ping)} unit="ms ping" />}
          </Figures>
          <Spark data={data.runs.map((r) => [r.at, r.down] as [number, number])} height={28} format={(v) => `${Math.round(v)} Mbps`} label="Download speed, last 24 hours" />
          {failed && <Note tone="warn">The last test failed.</Note>}
          <Note>
            Tested {agoLong(l.at, now)}{l.server ? ` against ${l.server}` : ''}
            {l.loss ? `, ${l.loss}% packet loss` : ''}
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
  if (!state || !data) return null;
  const upcoming = data.events.filter((e) => (e.end ?? e.start + (e.allDay ? 86_400_000 : 0)) > now || e.start > now).slice(0, limit);
  const calendars = new Set(data.events.map((e) => e.calendar).filter(Boolean));
  const dayKey = (t: number) => new Date(t).toDateString();
  // An event already under way (a trip, a conference) files under today, the
  // day it's showing in; the grouping below uses the same day, so it can't vanish.
  const shownDay = (e: (typeof upcoming)[number]) => dayKey(Math.max(e.start, now));
  const days = [...new Set(upcoming.map(shownDay))];
  const time = (t: number) => new Date(t).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit', hour12: !clock24 }).replace(':00', '');
  const label = (k: string) => {
    const d = new Date(k);
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    const diff = Math.round((d.getTime() - today.getTime()) / 86_400_000);
    return diff <= 0 ? 'Today' : diff === 1 ? 'Tomorrow' : d.toLocaleDateString(locale(), { weekday: 'long', month: 'short', day: 'numeric' });
  };
  return (
    <Section title="Calendar" source={state} className="cal-widget" count={data.failed ? `${data.failed} calendar${data.failed === 1 ? '' : 's'} unreachable` : undefined}>
      {!upcoming.length ? (
        <Empty>Nothing on the calendar.</Empty>
      ) : (
        <div className="calw-days">
        {days.map((k) => (
          <div key={k} className="calw-day">
            <h3>{label(k)}</h3>
            <ul>
              {upcoming
                .filter((e) => shownDay(e) === k)
                .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start)
                .map((e) => (
                  <li key={e.id}>
                    <span className="calw-time num">{e.allDay ? 'All day' : time(e.start)}</span>
                    <span className="calw-title">
                      {e.title}
                      {e.location && <span className="calw-where"> {e.location}</span>}
                    </span>
                    {calendars.size > 1 && e.calendar && <span className="calw-cal">{e.calendar}</span>}
                  </li>
                ))}
            </ul>
          </div>
        ))}
        </div>
      )}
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
  const lists = set.flatMap((x) => (x.data ? [x.data] : []));
  if (!set.length || !lists.length) return null;
  const one = lists.length === 1 ? lists[0] : undefined;
  return (
    <Section title="Books" source={set.length === 1 ? set[0].state : undefined} className="books" count="reading now" action={one ? { label: `Open ${one.source}`, href: one.webUrl } : undefined}>
      {lists.every((d) => !d.books.length) && <Empty>{one && one.source !== 'Kavita' && one.source !== 'Komga' ? 'Nothing on the currently-reading shelf.' : 'Nothing in progress.'}</Empty>}
      {lists.map(
        (d) =>
          d.books.length > 0 && (
            <Fragment key={d.source}>
              {!one && (
                <h3 className="listen-sub">
                  <a href={d.webUrl} target="_blank" rel="noreferrer">
                    {d.source}
                  </a>
                </h3>
              )}
              <ul className="book-list">
                {d.books.slice(0, limit).map((b, i) => (
                  <li key={`${b.title}-${i}`}>
                    {b.cover ? (
                      <img className="book-cover" src={b.cover} alt="" />
                    ) : (
                      <span className="book-cover book-blank" aria-hidden>
                        {b.title.trim().charAt(0)}
                      </span>
                    )}
                    <span className="book-text">
                      <span className="book-title">{b.title}</span>
                      {(b.author || b.progress !== undefined) && <span className="book-author">{[b.author, b.progress !== undefined ? `${Math.round(b.progress * 100)}%` : ''].filter(Boolean).join(' · ')}</span>}
                      {b.progress !== undefined && <Meter value={b.progress * 100} label={`${b.title}, ${Math.round(b.progress * 100)}%`} />}
                    </span>
                  </li>
                ))}
              </ul>
            </Fragment>
          ),
      )}
    </Section>
  );
}

// ---------- Notes ----------

const SAMPLE_NOTE = ['Groceries', '- [ ] Milk', '- [x] Coffee', '- [ ] Furnace filter', 'Guest Wi-Fi: on the fridge'].join('\n');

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
  const own = (text: string) => text || (preview ? SAMPLE_NOTE : '');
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
        <p className="warn-text" role="status">{tr("Can't load this note right now. Nothing in it has changed.")}</p>
      </Section>
    ) : null;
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
    <Section title="Notes" className="notes" action={readOnly || editing ? undefined : { label: text ? 'Edit' : 'Write', onClick: () => (setDraft(text), setEditing(true)) }}>
      {editing ? (
        <div className="notes-edit">
          <textarea className="field" value={draft} rows={Math.min(14, Math.max(4, draft.split('\n').length + 1))} onChange={(e) => setDraft(e.target.value)} placeholder={'Groceries\n- [ ] milk\n- [ ] coffee'} autoFocus />
          <div className="notes-actions">
            <button type="button" className="button" onClick={() => void save(draft).then((ok) => ok && setEditing(false))}>
              Save
            </button>
            <button type="button" className="text-button" onClick={() => setEditing(false)}>
              Cancel
            </button>
            {err && <span className="warn-text" role="alert">{err}</span>}
          </div>
        </div>
      ) : !text.trim() ? (
        <Empty>Nothing here yet. A shopping list, the Wi-Fi password for guests, who feeds the cat.</Empty>
      ) : (
        <ul className="notes-lines">
          {text.split('\n').map((l, i) => {
            const box = /^\s*- \[( |x)\]\s?(.*)$/i.exec(l);
            if (box)
              return (
                <li key={i} className={`notes-check ${box[1].toLowerCase() === 'x' ? 'is-done' : ''}`}>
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
      {!editing && err && <p className="warn-text" role="alert">{err}</p>}
      {!editing && !err && unreached && <p className="warn-text" role="status">{tr("Can't reach Patchboard. This is the last copy it had.")}</p>}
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
            <Figure lead value={unifi.data.clients} unit={unifi.data.clients === 1 ? 'client' : 'clients'} />
            <Figure value={`${unifi.data.devices.length - off.length}/${unifi.data.devices.length}`} unit="devices online" tone={off.some((d) => !quiet.includes(`unifi-${d.id}`)) ? 'warn' : undefined} />
          </Figures>
          <Rows>
            {off.slice(0, limit).map((d) => {
              const ignored = quiet.includes(`unifi-${d.id}`);
              return <Row key={d.id} name={d.name} value={ignored ? 'Offline, ignored' : 'Offline'} tone={ignored ? undefined : 'warn'} muted={ignored} />;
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
                  sub={d.online && d.update ? 'Update available' : undefined}
                  title={d.os}
                  value={expired ? 'Key expired' : soon(d) ? `Key expires in ${plural(Math.max(1, days!), 'day')}` : d.online ? 'Online' : d.lastSeen ? `Seen ${agoLong(d.lastSeen, now)}` : 'Offline'}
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
    return m >= 10 ? String(Math.round(m)) : m.toFixed(1);
  };
  const PARTS: Record<string, string> = { www: 'Internet', wan: 'WAN', wlan: 'Wi-Fi', lan: 'LAN', vpn: 'VPN' };
  const www = h.status.find((s) => s.part === 'www')?.status;
  const bad = h.status.filter((s) => s.status !== 'ok' && s.part !== 'www');
  return (
    <>
      <Row
        name="Internet"
        sub={[h.latencyMs != null ? `${h.latencyMs} ms` : '', h.uptimeSec != null ? `up ${uptime(h.uptimeSec)}` : ''].filter(Boolean).join(', ')}
        value={www === 'ok' ? 'Online' : www === 'error' ? 'Down' : www === 'warning' ? 'Trouble' : 'No reading'}
        tone={www === 'error' ? 'crit' : www === 'warning' ? 'warn' : undefined}
      />
      {(h.isp || h.wanIp) && <Row name={h.isp ?? 'Address'} value={h.wanIp} />}
      {(h.downBps != null || h.upBps != null) && <Row name="Right now" value={`${mbps(h.downBps)} down, ${mbps(h.upBps)} up Mbps`} />}
      {h.speedtest && <Row name="Speed test" sub={h.speedtest.at ? agoLong(h.speedtest.at, now) : undefined} value={`${Math.round(h.speedtest.down)} down, ${Math.round(h.speedtest.up)} up Mbps`} />}
      {bad.map((s) => (
        <Row key={s.part} name={PARTS[s.part] ?? s.part} value={s.status === 'error' ? 'Down' : s.status === 'warning' ? 'Trouble' : cap(s.status)} tone={s.status === 'error' ? 'crit' : 'warn'} />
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
    <Section title="Docker hosts" source={state} count={`${total} running`} action={{ label: 'Open Portainer', href: data.webUrl }}>
      {!envs.length && <Empty>{tr('Portainer has no environments yet.')}</Empty>}
      <Rows>
        {envs.slice(0, limit).map((e) => (
          <Row
            key={e.id}
            name={e.name}
            title={e.docker ? `Docker ${e.docker}` : undefined}
            sub={e.up ? [plural(e.stacks, 'stack'), e.stopped ? `${e.stopped} stopped` : ''].filter(Boolean).join(', ') : undefined}
            value={!e.up ? 'Down' : e.unhealthy ? `${e.unhealthy} unhealthy` : `${e.running} running`}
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
                    sub={`${size(Math.max(0, v.total - v.used))} free of ${size(v.total)}`}
                    value={`${Math.round(used)}%`}
                    tone={bad === 'ok' ? undefined : bad}
                    meter={{ value: used, level: bad, label: `${n.name}: ${v.name} storage used` }}
                  />
                );
              })}
            </Rows>
            {/* Disks are many and mostly fine: small, side by side, trouble first. */}
            <ul className="nas-disks" aria-label={tr('Disks')}>
              {disks.slice(0, limit).map((d) => (
                <li key={d.name} title={[d.model, d.detail].filter(Boolean).join(', ')}>
                  <span className="nas-disk">{d.name}</span>
                  <span className={d.status === 'failed' ? 'crit-text' : d.status === 'warn' ? 'warn-text' : undefined}>{d.status !== 'ok' ? (d.detail ?? 'Trouble') : d.tempC != null ? `${deg(d.tempC, unit)}°` : 'Asleep'}</span>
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
  const mins = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} m` : `${Math.round(s / 60)} min`);
  return (
    <Section title="Power" source={state} count={data.ups.length ? (out ? 'On battery' : 'On mains') : undefined}>
      {!data.ups.length ? (
        <Empty>NUT knows no UPS yet.</Empty>
      ) : (
        <Rows>
          {data.ups.map((u) => {
            const low = u.charge != null && u.charge < 30 ? 'crit' : u.charge != null && u.charge < 60 ? 'warn' : 'ok';
            const word = u.lowBattery ? 'Battery nearly empty' : u.onBattery ? 'On battery' : u.replaceBattery ? 'Replace battery' : '';
            const charge = u.charge != null ? `${Math.round(u.charge)}%` : '';
            return (
              <Row
                key={u.name}
                name={u.name}
                title={u.model}
                sub={[word ? charge : u.charging ? 'Charging' : '', u.runtimeSec != null ? `${mins(u.runtimeSec)} left` : '', u.loadPct != null ? `${Math.round(u.loadPct)}% load${u.watts ? `, ${u.watts} W` : ''}` : ''].filter(Boolean).join(', ')}
                value={word || charge}
                tone={u.onBattery || u.lowBattery ? 'crit' : u.replaceBattery ? 'warn' : undefined}
                meter={u.charge != null ? { value: u.charge, level: low, label: `${u.name} battery charge` } : undefined}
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
  const rate = (b: number) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB/s` : `${Math.round(b / 1e3)} KB/s`);
  const down = hosts.filter((h) => !h.ok).length;
  return (
    <Section title="Hosts" source={state} count={down ? `${down} not answering` : plural(hosts.length, 'host')}>
      <Rows>
        {list.slice(0, limit).map((h) => (
          <Row
            key={h.url}
            name={h.name}
            href={h.url}
            title={[h.os, h.uptime ? `up ${h.uptime}` : ''].filter(Boolean).join(', ')}
            value={h.ok ? [`↓ ${rate(h.rx)}`, h.tempC != null ? `${deg(h.tempC, unit)}°` : ''].filter(Boolean).join('  ') : 'Not answering'}
            tone={h.ok ? undefined : 'crit'}
          >
            {h.ok && (
              <Gauges>
                <Gauge label="CPU" value={`${Math.round(h.cpuPct)}%`} at={h.cpuPct} level={level(h.cpuPct)} name={`${h.name} CPU usage`} />
                <Gauge label={tr('Memory')} value={`${Math.round(h.memPct)}%`} at={h.memPct} level={level(h.memPct)} name={`${h.name} memory usage`} />
                {h.disks[0] && (
                  <Gauge
                    label={h.disks[0].mount === '/' ? tr('Disk') : h.disks[0].mount.split('/').pop()!}
                    value={`${Math.round(h.disks[0].pct)}%`}
                    at={h.disks[0].pct}
                    level={level(h.disks[0].pct)}
                    name={`${h.name}: ${h.disks[0].mount} storage used`}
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
  const years = (h: number) => (h >= 8766 ? `${(h / 8766).toFixed(1)} years` : plural(Math.round(h / 24), 'day'));
  return (
    <Section title="Drives" source={state} count={bad ? `${bad} need${bad === 1 ? 's' : ''} you` : data.drives.length ? `${data.drives.length} healthy` : undefined} action={{ label: 'Open Scrutiny', href: data.webUrl }}>
      {!list.length && <Empty>{tr('Scrutiny has no drives yet.')}</Empty>}
      <Rows>
        {list.slice(0, limit).map((d) => (
          <Row
            key={d.id}
            name={d.name}
            title={[d.model, d.host].filter(Boolean).join(', ')}
            sub={[d.model, d.hours != null ? years(d.hours) : '', d.status !== 'ok' && d.temp != null ? `${deg(d.temp, unit)}°` : ''].filter(Boolean).join(', ')}
            value={d.status === 'failed' ? 'SMART failed' : d.status === 'warn' ? 'Wearing out' : d.temp != null ? `${deg(d.temp, unit)}°` : undefined}
            tone={d.status === 'failed' ? 'crit' : d.status === 'warn' ? 'warn' : undefined}
          />
        ))}
      </Rows>
      <More n={list.length - limit} where="Scrutiny" href={data.webUrl} />
      {last > 0 && <Note>Checked {agoLong(last, now)}</Note>}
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
    f.state === 'error' ? 'Stopped' : f.state === 'failing' ? `${f.failing} can't sync` : f.state === 'syncing' ? `${f.pct}%` : f.state === 'paused' ? 'Paused' : 'Up to date';
  const on = devices.filter((d) => d.connected).length;
  return (
    <Section
      title="Sync"
      source={state}
      count={bad ? `${bad} need${bad === 1 ? 's' : ''} you` : syncing ? `${syncing} syncing` : folders.length ? 'All in sync' : undefined}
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
            meter={f.state === 'syncing' ? { value: f.pct, label: `${f.label}, ${f.pct}% synced` } : undefined}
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
                value={d.paused ? 'Paused' : d.connected ? 'Connected' : d.lastSeen ? `Seen ${agoLong(d.lastSeen, now)}` : 'Never connected'}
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
      setMsg({ vmid, was: action === 'reboot' ? undefined : was, text: action === 'start' ? `Starting ${name}.` : action === 'reboot' ? `Rebooting ${name}.` : `Shutting ${name} down.` });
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
  const level = (v: number) => (v >= 0.9 ? 'crit' : v >= 0.75 ? 'warn' : 'ok');
  return (
    <Section
      title="Proxmox"
      source={state}
      className="pve"
      count={`${running.length} running${stopped.length ? `, ${stopped.length} stopped` : ''}`}
      action={{ label: 'Open Proxmox', href: data.webUrl }}
    >
      <Rows label={tr('Nodes')}>
        {data.nodes.map((n) => (
          <Row key={n.name} name={n.name} value={n.online ? undefined : 'Offline'} tone={n.online ? undefined : 'crit'}>
            {n.online && (
              <Gauges>
                <Gauge label="CPU" value={pct(n.cpu * 100)} at={n.cpu * 100} level={level(n.cpu)} name={`${n.name} CPU usage`} />
                <Gauge label={`of ${size(n.maxmem)}`} value={size(n.mem)} at={n.maxmem ? (n.mem / n.maxmem) * 100 : 0} level={level(n.maxmem ? n.mem / n.maxmem : 0)} name={`${n.name} memory usage`} />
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
              title={g.running ? `Up ${uptime(g.uptime)} on ${g.node}` : `Stopped, on ${g.node}`}
              value={g.running ? `${size(g.mem)}  ${pct(g.cpu * 100)}` : 'Stopped'}
              muted={!g.running}
              open={open === g.vmid}
              onPress={readOnly ? undefined : () => (setOpen(open === g.vmid ? null : g.vmid), setMsg(null))}
            >
              {open === g.vmid && (
                <>
                  <div className="row-actions">
                    <span className="row-sub">
                      {g.running ? `Up ${uptime(g.uptime)}` : 'Stopped'} on {g.node}
                    </span>
                    {!g.running ? (
                      <Button kind="word" disabled={busy} onClick={() => void act(g.vmid, g.name, g.running, 'start')}>
                        Start
                      </Button>
                    ) : (
                      <>
                        <HoldButton className="text-button" disabled={busy} hint="Hold to reboot" onConfirm={() => void act(g.vmid, g.name, g.running, 'reboot')}>
                          Reboot
                        </HoldButton>
                        <HoldButton className="text-button" danger disabled={busy} hint="Hold to shut down" onConfirm={() => void act(g.vmid, g.name, g.running, 'shutdown')}>
                          Shut down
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
  thumbnailGeneration: 'thumbnails',
  metadataExtraction: 'metadata',
  videoConversion: 'video encoding',
  faceDetection: 'face detection',
  facialRecognition: 'face recognition',
  smartSearch: 'smart search',
  duplicateDetection: 'duplicate check',
  storageTemplateMigration: 'storage moves',
  library: 'library scan',
  sidecar: 'sidecar files',
  migration: 'migration',
  backgroundTask: 'cleanup',
  search: 'search index',
  notifications: 'notifications',
  ocr: 'text recognition',
};

export function PhotosWidget() {
  const { state, data } = useSource<ImmichData>('immich');
  if (!state) return null;
  if (!data) return <Unread title="Photos" source={state} />;
  const busy = data.queues.filter((q) => q.active + q.waiting > 0).sort((a, b) => b.active + b.waiting - (a.active + a.waiting));
  const failed = data.queues.reduce((n, q) => n + q.failed, 0);
  const paused = data.queues.filter((q) => q.paused);
  const name = (q: string) => cap(QUEUE_NAMES[q] ?? q);
  return (
    <Section title="Photos" source={state} action={{ label: 'Open Immich', href: data.webUrl }}>
      <Figures>
        <Figure lead value={data.photos.toLocaleString(locale())} unit="photos" />
        <Figure value={data.videos.toLocaleString(locale())} unit="videos" />
        <Figure value={size(data.usage)} />
      </Figures>
      {(busy.length > 0 || failed > 0 || paused.length > 0) && (
        <Rows>
          {failed > 0 && <Row name={tr('Failed jobs')} value={failed.toLocaleString(locale())} tone="warn" href={`${data.webUrl}/admin/jobs-status`} />}
          {busy.slice(0, 3).map((q) => (
            <Row key={q.name} name={name(q.name)} value={`${(q.active + q.waiting).toLocaleString(locale())} to go`} />
          ))}
          {paused.length > 0 && <Row name="Paused" sub={paused.map((q) => QUEUE_NAMES[q.name] ?? q.name).join(', ')} muted />}
        </Rows>
      )}
      <Note>
        {[busy.length ? '' : 'Nothing processing', data.version ? `Immich ${data.version}` : ''].filter(Boolean).join('. ')}
      </Note>
    </Section>
  );
}

// ---------- Overseerr and Jellyseerr requests, and ReadMeABook's audiobooks ----------

function seasonsText(s: number[]): string {
  if (s.length === 1) return `Season ${s[0]}`;
  const sorted = [...s].sort((a, b) => a - b);
  const run = sorted.every((n, i) => i === 0 || n === sorted[i - 1] + 1);
  return run ? `Seasons ${sorted[0]} to ${sorted[sorted.length - 1]}` : `${s.length} seasons`;
}

/** Where an audiobook request stands, in a few words. */
function bookState(b: BookRequest): string {
  if (b.status === 'awaiting_approval') return 'waiting for approval';
  if (b.progress != null) return `${b.progress}% downloaded`;
  return b.status === 'downloading' ? 'downloading' : b.status === 'searching' || b.status === 'awaiting_search' ? 'searching' : b.status === 'processing' ? 'processing' : 'waiting';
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
  if (!data && !rmab.data) return null;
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
    const title = data?.requests.find((r) => r.id === id)?.title ?? 'The request';
    try {
      await post(`/api/requests/${id}/${action}`);
      setDoneBook(false);
      setDone(action === 'approve' ? `Approved ${title}. It's on the way.` : `Declined ${title}.`);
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
      count={pending ? `${pending} waiting` : undefined}
      source={source}
      className="requests"
      action={data ? (snap?.household ? undefined : { label: 'All requests', to: '/requests' }) : rmab.data ? { label: 'Open ReadMeABook', href: booksUrl } : undefined}
    >
      {shown.length === 0 && coming.length === 0 && books.length === 0 ? (
        <Empty>Nothing waiting for approval.</Empty>
      ) : shown.length === 0 ? null : (
        <ul className="req-list">
          {shown.map((r) => (
            <li key={r.id} className="req">
              {r.art ? <img className="req-art" src={r.art} alt="" loading="lazy" /> : <span className="req-art req-art-none" aria-hidden />}
              <div className="req-main">
                {r.href && r.href !== '#' ? (
                  <a className="req-title" href={r.href} target="_blank" rel="noreferrer">
                    {r.title}
                    {r.year ? <span className="req-year"> {r.year}</span> : null}
                  </a>
                ) : (
                  <span className="req-title">
                    {r.title}
                    {r.year ? <span className="req-year"> {r.year}</span> : null}
                  </span>
                )}
                <span className="req-sub">
                  {[r.by, ago(r.at, now), r.seasons ? seasonsText(r.seasons) : null, r.is4k ? '4K' : null].filter(Boolean).join(', ')}
                </span>
              </div>
              {!snap?.readOnly && (
                <span className="req-actions">
                  <button type="button" className="text-button" disabled={busy === r.id} aria-label={`Approve ${r.title}`} onClick={() => void act(r.id, 'approve')}>
                    Approve
                  </button>
                  <HoldButton className="text-button req-quiet" danger disabled={busy === r.id} label={`Decline ${r.title}`} hint="Hold to decline" onConfirm={() => void act(r.id, 'decline')}>
                    Decline
                  </HoldButton>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {data && data.pending > shown.length && (
        <p className="req-more">
          {snap?.household ? (
            `${data.pending - shown.length} more waiting in Overseerr.`
          ) : (
            <Link to="/requests">{data.pending - shown.length} more waiting</Link>
          )}
        </p>
      )}
      {done && !(doneBook && booksShown.length > 0) && (
        <p className="req-done" role="status" tabIndex={-1} id="req-done">
          {done}
        </p>
      )}
      {coming.length > 0 && (
        <>
          <h3 className="req-head">On the way{data && data.processing > coming.length ? <span className="req-year"> {data.processing}</span> : null}</h3>
          <ul className="req-coming">
            {comingShown.map((r) => {
              const body = (
                <>
                  <span className="req-title">
                    {r.title}
                    {r.year ? <span className="req-year"> {r.year}</span> : null}
                  </span>
                  <span className="req-sub">{[r.by, ago(r.at, now), r.seasons ? seasonsText(r.seasons) : null].filter(Boolean).join(', ')}</span>
                </>
              );
              return (
                <li key={r.id}>
                  {r.href && r.href !== '#' ? (
                    <a href={r.href} target="_blank" rel="noreferrer" className="req-come">
                      {body}
                    </a>
                  ) : (
                    <span className="req-come">{body}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {booksShown.length > 0 && (
        <>
          <h3 className="req-head">
            {/* With Seerr's count up top, the audiobooks waiting for approval get their own. */}
            <span>
              Audiobooks
              {data && rmab.data?.waiting ? (
                <span className="req-year"> {tr('{n} waiting', { n: rmab.data.waiting })}</span>
              ) : bookTotal > booksShown.length ? (
                <span className="req-year"> {bookTotal}</span>
              ) : null}
            </span>
            {/* Its rows open ReadMeABook; with Seerr's link up top, this says so. */}
            {data && (
              <a className="req-head-link" href={booksUrl} target="_blank" rel="noreferrer">
                {tr('Open ReadMeABook')}
              </a>
            )}
          </h3>
          {done && doneBook && (
            <p className="req-done" role="status" tabIndex={-1} id="req-done">
              {done}
            </p>
          )}
          {/* With an approval token, a waiting audiobook gets Seerr's buttons. ReadMeABook lets no token decline, so Decline opens it. */}
          {bookAsks.length > 0 && (
            <ul className="req-list">
              {bookAsks.map((b) => (
                <li key={b.id} className="req req-book">
                  <div className="req-main">
                    <a className="req-title" href={booksUrl} target="_blank" rel="noreferrer">
                      {b.title}
                      {b.author ? <span className="req-year"> by {b.author}</span> : null}
                    </a>
                    <span className="req-sub">{[b.by, ago(b.at, now), b.ebook ? 'ebook' : null].filter(Boolean).join(', ')}</span>
                  </div>
                  <span className="req-actions">
                    <button type="button" className="text-button" disabled={busy === b.id} aria-label={tr('Approve {title}', { title: b.title })} onClick={() => void approveBook(b)}>
                      {tr('Approve')}
                    </button>
                    <a className="text-button req-quiet" href={booksUrl} target="_blank" rel="noreferrer" aria-label={tr('Decline {title} in ReadMeABook', { title: b.title })}>
                      {tr('Decline')}
                    </a>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <ul className="req-coming">
            {booksRest.map((b) => (
              <li key={b.id}>
                <a href={booksUrl} target="_blank" rel="noreferrer" className="req-come">
                  <span className="req-title">
                    {b.title}
                    {b.author ? <span className="req-year"> by {b.author}</span> : null}
                  </span>
                  <span className="req-sub">{[b.by, ago(b.at, now), b.ebook ? 'ebook' : null, bookState(b)].filter(Boolean).join(', ')}</span>
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
      {error && <p className="dns-error warn-text">{error}</p>}
    </Section>
  );
}
