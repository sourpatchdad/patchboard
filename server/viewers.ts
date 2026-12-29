// What each viewer may be sent. A household device sees the live picture
// without the inbox, which is yours and not the family's, without how this
// server is guarded, and without Tracearr's notes on who shared an account:
// those are for whoever runs it. It isn't told who is watching, who asked for
// a title or whose phone a phone is either, unless Settings, Devices says it
// may. The snapshot, the event stream, the panel pictures and the Monitor's
// lines all pass through here, so none can say more than the others.

import type { Alert, Catalog, Container, DeviceView, DockerData, FeedMute, FrigateData, ListeningData, ReadMeABookData, SeerrData, ServerEvent, Snapshot, SourceState, SyncthingData, TailnetData, TracearrData } from '../shared/types.ts';
import { config } from './config.ts';
import { houseAlerts } from './house-alerts.ts';

const HIDDEN_SOURCES = new Set<string>(['fastmail']);
const MASK = '••••';

/** The alerts anyone looking may see. */
export const openAlerts = (alerts: Alert[]): Alert[] => alerts.filter((a) => !a.admin);

/**
 * Is this container Patchboard, this one or another? By its own name, and by
 * its image for when it can't tell which container it is. One that is gone is
 * taken for Patchboard: nothing says it isn't.
 */
export const isPatchboard = (c: Pick<Container, 'name' | 'image'> | undefined, self?: string | null): boolean => !c || c.name === self || /(?:^|\/)patchboard(?:[:@]|$)/.test(c.image);

// ---------- Names ----------

// Names met so far, to take out of text that carries them: an error, a log
// line. In memory only, and never more than this many. Something of the
// server's own (a container, an app) is never taken for a person.
const MAX_NAMES = 1000;
let met = new Set<string>();
let things = new Set<string>();
let metRe: RegExp | null = null;
/** Too common to be a name in a log line, and nobody's. */
const NOBODY = new Set(['someone', 'admin', 'administrator', 'root', 'user', 'users', 'guest', 'local', 'unknown', 'server', 'default', 'system', 'home', 'household', 'family']);

function meet(name: unknown): void {
  const n = typeof name === 'string' ? name.trim().toLowerCase() : '';
  if (n.length < 3 || met.has(n) || NOBODY.has(n) || met.size >= MAX_NAMES) return;
  met.add(n);
  metRe = null;
}

function thing(name: string | undefined): void {
  const n = name?.trim().toLowerCase();
  if (!n || things.has(n)) return;
  things.add(n);
  if (met.has(n)) metRe = null;
}

/** Tests only. */
export function forgetNames(): void {
  met = new Set();
  things = new Set();
  metRe = null;
}

type Named = { streams?: { user?: string; device?: string }[]; watched?: { user?: string }[] };

/** Note the people and devices one source names. */
export function meetNames(s: SourceState | undefined): void {
  if (!s?.data) return;
  if (s.id === 'docker') for (const c of (s.data as DockerData).containers ?? []) thing(c.name);
  const d = s.data as Named & Partial<SeerrData & ReadMeABookData & TracearrData & FrigateData & TailnetData & SyncthingData>;
  for (const x of d.streams ?? []) (meet(x.user), meet(x.device));
  for (const x of d.watched ?? []) meet(x.user);
  if (s.id === 'overseerr') for (const r of [...(d.requests ?? []), ...(d.coming ?? [])]) meet(r.by);
  if (s.id === 'readmeabook') for (const r of [...(d.waitingList ?? []), ...(d.activeList ?? []), ...(d.failedList ?? []), ...(d.arrived ?? [])]) meet(r.by);
  if (s.id === 'tracearr') for (const v of d.violations ?? []) meet(v.user);
  if (s.id === 'frigate') for (const e of d.events ?? []) meet(e.name);
  if (s.id === 'tailscale' || s.id === 'syncthing') for (const x of d.devices ?? []) meet(x.name);
}

/** What the server's own things are called, from the app list. */
export function meetThings(catalog: Catalog | undefined): void {
  for (const g of catalog?.groups ?? []) for (const x of g.services) (thing(x.name), thing(x.container));
}

/** Everything the server holds now: the app list, then the people its sources name. */
export function meetAll(snap: Pick<Snapshot, 'sources' | 'catalog'>): void {
  meetThings(snap.catalog);
  for (const s of Object.values(snap.sources)) meetNames(s);
}

// How logs name the person they are about: user=x, for user 'x', username: x.
const KEYED = /(\b(?:user(?:[_-]?name)?|account|login|email|friendly_?name|display_?name)\b\\?["']?\s*[:=]\s*\\?["']?)([^\s"',;)\]}\\&]+)/gi;
const QUOTED = /(\b(?:user(?:name)?|account)\s+)(["'`])([^"'`]+)\2/gi;
const FOR = /(\b(?:for|by|from)\s+(?:user|account)\s+)([^\s"',;:)\]}]+)/gi;
const MAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

const pattern = (names: string[]): RegExp | null =>
  names.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}])`, 'giu') : null;

/** Text without the names it carries, as far as Patchboard can tell. `log` also takes out whoever a log line says it is about. */
export function nameless(text: string, log = false): string {
  // The accounts Patchboard itself signs in with, or reads for: an error can name one.
  for (const a of [config.jellyfin?.user, config.emby?.user, config.navidrome?.username, config.nextcloud?.username]) meet(a);
  metRe ??= pattern([...met].filter((n) => !things.has(n)));
  let out = text.replace(MAIL, MASK);
  if (metRe) out = out.replace(metRe, MASK);
  return log ? out.replace(KEYED, `$1${MASK}`).replace(QUOTED, `$1$2${MASK}$2`).replace(FOR, `$1${MASK}`) : out;
}

const without = <T extends { by?: string }>(list: T[] | undefined): T[] | undefined => list?.map((r) => ({ ...r, by: '' }));

/** A source's data with nobody in it. What is playing, asked for or seen stays. */
function namelessData(s: SourceState): unknown {
  const d = s.data as Record<string, unknown>;
  const out = { ...d };
  const { streams, watched } = d as unknown as Partial<ListeningData> & Named;
  // The session goes too: it only serves Stop, which a household device never has.
  if (Array.isArray(streams)) out.streams = streams.map(({ device: _device, session: _session, ...x }: { user?: string; device?: string; session?: string }) => ({ ...x, user: '' }));
  if (Array.isArray(watched)) out.watched = watched.map((x) => ({ ...x, user: '' }));
  if (s.id === 'overseerr') for (const k of ['requests', 'coming']) if (d[k]) out[k] = without(d[k] as { by?: string }[]);
  if (s.id === 'readmeabook') for (const k of ['waitingList', 'activeList', 'failedList', 'arrived']) if (d[k]) out[k] = without(d[k] as { by?: string }[]);
  // A face or a plate Frigate knows by name.
  if (s.id === 'frigate' && Array.isArray(d.events)) out.events = (d as unknown as FrigateData).events!.map(({ name: _name, ...e }) => e);
  // "Sam's iPhone": the device stays, without whose it is.
  if ((s.id === 'tailscale' || s.id === 'syncthing') && Array.isArray(d.devices)) out.devices = (d.devices as { name: string }[]).map((x) => ({ ...x, name: '' }));
  return out;
}

/** Alerts about somebody's own phone or computer: they say whose, and only whoever runs the server can act on them. */
const PERSONAL = /^(?:ts-exp-|ts-soon-|sync-device-)/;

const namelessAlert = (a: Alert): Alert => {
  const said = { ...a, ...(a.detail ? { detail: nameless(a.detail) } : {}) };
  // A container is called what it is called, on every page that lists it.
  if (a.subject && things.has(a.subject.toLowerCase())) return said;
  return {
    ...said,
    title: nameless(a.title),
    ...(a.subject ? { subject: nameless(a.subject) } : {}),
    ...(a.say?.vars ? { say: { ...a.say, vars: Object.fromEntries(Object.entries(a.say.vars).map(([k, v]) => [k, typeof v === 'string' ? nameless(v) : v])) } } : {}),
  };
};

/** What a household device is to be told: who, and which problems. */
export interface Told {
  /** Settings, Devices says it may see who. */
  names?: boolean;
  /** The device's own setting (DeviceView). */
  trouble?: DeviceView['trouble'];
  /** The ids of alerts that reached somebody. */
  sent?: () => Iterable<string>;
}

function alertsFor(alerts: Alert[], snap: Pick<Snapshot, 'catalog' | 'sources'>, { names, trouble, sent }: Told): Alert[] {
  if (trouble === 'none') return [];
  const open = trouble === 'here' ? houseAlerts(openAlerts(alerts), snap, new Set(sent?.() ?? [])) : openAlerts(alerts);
  return names ? open : open.filter((a) => !PERSONAL.test(a.id)).map(namelessAlert);
}

/** A mute as a household device needs it: enough to leave the line out, without the line itself. */
const muteFor = ({ sample: _sample, ...m }: FeedMute): FeedMute => (m.shape ? { ...m, shape: nameless(m.shape, true) } : m);

// ---------- What is sent ----------

/** One source's state, or null for one a household device never gets. */
function openSource(s: SourceState, names: boolean): SourceState | null {
  if (HIDDEN_SOURCES.has(s.id)) return null;
  const open = s.id === 'tracearr' && s.data ? { ...s, data: { ...(s.data as TracearrData), violations: [] } } : s;
  if (names) return open;
  meetNames(s);
  return { ...open, ...(open.error ? { error: nameless(open.error) } : {}), ...(open.data ? { data: namelessData(open) } : {}) };
}

const openSources = (sources: Snapshot['sources'], names: boolean): Snapshot['sources'] => {
  if (!names) for (const s of Object.values(sources)) meetNames(s);
  return Object.fromEntries(Object.entries(sources).flatMap(([id, s]) => ((s = openSource(s, names)!) ? [[id, s]] : [])));
};

/** A snapshot as a household device gets it. */
export function householdSnapshot(snap: Snapshot, told: Told = {}): Snapshot {
  const names = !!told.names;
  // The sources first: they are where names are met.
  if (!names) meetThings(snap.catalog);
  const sources = openSources(snap.sources, names);
  return { ...snap, sources, alerts: alertsFor(snap.alerts, snap, told), ...(!names && snap.feedMutes ? { feedMutes: snap.feedMutes.map(muteFor) } : {}) };
}

/** A live update as a household device gets it, or null when it gets none. `now` is what the server holds, for alerts that name an app. */
export function householdEvent(e: ServerEvent, device: string, told: Told = {}, now: () => Pick<Snapshot, 'catalog' | 'sources'> = () => ({ sources: {}, catalog: { groups: [], dock: [] } })): ServerEvent | null {
  const names = !!told.names;
  if (e.type === 'household') return e.id === device ? e : null;
  if (e.type === 'source') {
    const state = openSource(e.state, names);
    return state && { ...e, state };
  }
  if (e.type === 'sources') return { ...e, sources: openSources(e.sources, names) };
  if (e.type === 'alerts') return { ...e, alerts: alertsFor(e.alerts, told.trouble === 'here' ? now() : { sources: {}, catalog: { groups: [], dock: [] } }, told) };
  if (e.type === 'feedMutes' && !names) return { ...e, mutes: e.mutes.map(muteFor) };
  return e;
}
