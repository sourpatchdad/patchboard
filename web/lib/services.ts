import { useEffect, useState } from 'react';
import { isMeant, loopingIn, type Purposes, purposes, type Standing, standing, tally, type Why } from '../../shared/stopped.ts';
import type { ChecksData, Container, Service, ServiceCheck, Snapshot } from '../../shared/types.ts';
import { lang, msg, t, tc } from './i18n.ts';
import { locale } from './region.ts';

export type JackState = 'up' | 'warn' | 'down' | 'idle' | 'none';

/** Patchboard keeps its own copy of each dashboard-icons file it shows. */
const ICONS = '/api/icon';

/**
 * Accepts the same icon forms as Homepage: a full URL, a site path, or a
 * dashboard-icons name like "plex.png".
 */
export function iconUrl(icon?: string): string | undefined {
  if (!icon) return undefined;
  // A full address goes through Patchboard: the browser never calls another
  // site, and a plain-HTTP LAN icon still loads on an HTTPS page.
  if (/^https?:\/\//.test(icon)) return `/api/icon-url?u=${encodeURIComponent(icon)}`;
  if (/^\/\//.test(icon) || icon.startsWith('/')) return icon;
  const m = /^(.+)\.(png|svg|webp)$/.exec(icon);
  if (m) return `${ICONS}/${m[2]}/${m[1]}.${m[2]}`;
  if (/^(si|mdi)-/.test(icon)) return undefined;
  return `${ICONS}/svg/${icon}.svg`;
}

/** A container's stack on Stacks: its compose project, and its host when it's another machine's. */
export function stackKey(project: string | undefined, host?: string): string {
  const p = project ?? 'Standalone';
  return host ? `${p} on ${host}` : p;
}

/** The same in the reader's language. The key itself stays English: it is saved, and it is the address. */
export function stackLabel(key: string): string {
  const [, name, host] = /^(\S+)(?: on (.+))?$/.exec(key) ?? [, key];
  const said = name === 'Standalone' ? t('Standalone') : name!;
  return host ? t('{name} on {host}', { name: said, host }) : said;
}

export function containerMap(snap: Snapshot | null): Map<string, Container> {
  const list = (snap?.sources.docker?.data as { containers: Container[] } | null)?.containers ?? [];
  return new Map(list.map((c) => [c.name, c]));
}

/**
 * The container an integration's app runs in: the one its app in the
 * catalog names, else one called the usual name, else one whose image is the
 * app's (plexinc/pms-docker, lscr.io/linuxserver/qbittorrent). Undefined when
 * nothing here runs it, so a heading stays plain text instead of a dead link.
 */
export function findContainer(snap: Snapshot | null, usual: string, label: string): string | undefined {
  const ctrs = containerMap(snap);
  const apps = snap?.catalog.groups.flatMap((g) => g.services) ?? [];
  const app = apps.find((a) => a.container && ctrs.has(a.container) && (a.name.toLowerCase() === label.toLowerCase() || a.container === usual));
  if (app?.container) return app.container;
  if (ctrs.has(usual)) return usual;
  const word = new RegExp(`(^|[/_.-])${usual.replace(/[^a-z0-9]/gi, '')}([/:_.-]|$)`, 'i');
  return [...ctrs.values()].find((c) => word.test(c.image) || word.test(c.name))?.name;
}

export function checkFor(snap: Snapshot | null, name: string): ServiceCheck | undefined {
  return (snap?.sources.checks?.data as ChecksData | null)?.services[name];
}

/** "answers in 23 ms", "not answering (HTTP 502)". */
export function checkText(ck?: ServiceCheck): string {
  if (!ck) return '';
  return ck.ok ? t('answers in {n} ms', { n: ck.ms ?? 0 }) : ck.error ? t('not answering ({why})', { why: ck.error }) : t('not answering');
}

/** Which containers are stopped on purpose, and why. The store keeps it current. */
let meant: Purposes = purposes(undefined);

export function setMeant(snap: Pick<Snapshot, 'catalog' | 'ignored' | 'parked' | 'alerts'>): void {
  meant = purposes(snap.catalog, snap.ignored, snap.parked, loopingIn(snap.alerts));
}

/** Running, down, or stopped on purpose and why: the same answer Needs attention goes by. */
export const standingOf = (c: Pick<Container, 'name' | 'state'>): Standing => standing(c, meant);
/** Crashing again and again, whatever it is doing this second. */
export const keepsRestarting = (c: Pick<Container, 'name' | 'state'>): boolean => standingOf(c) === 'down' && (c.state === 'restarting' || c.state === 'running' || meant.looping.has(c.name));
export const fleet = (list: Container[]) => tally(list, meant);
/** What a container did by itself, after its name. The plain words are about a person: "Sam stopped sonarr". */
export function containerDid(text: string): string {
  if (text === 'stopped') return tc('stopped', 'container');
  if (text === 'started') return tc('started', 'container');
  if (text === 'restarted') return tc('restarted', 'container');
  return text === 'updated' ? tc('updated', 'container') : t(text);
}

/** "2 stopped on purpose": its own words for one, which most languages change with the count. */
export const stoppedText = (n: number): string => (n === 1 ? tc('{n} stopped on purpose', 'one').replace('{n}', '1') : t('{n} stopped on purpose', { n }));
/** "12 of 13 running, 2 stopped on purpose". Those stopped on purpose aren't missing from the 13. */
export function fleetText(list: Container[]): string {
  const { running, of, meant: off } = fleet(list);
  return [running === of ? t('{n} running', { n: running }) : t('{n} of {total} running', { n: running, total: of }), off ? stoppedText(off) : ''].filter(Boolean).join(', ');
}

/** One word for each kind of stop that was meant, in English: t() where it shows. */
export const MEANT_TEXT: Record<Why, string> = { ignored: msg('Ignored'), parked: msg('Stopped by you'), scheduled: msg('Finished') };
/** That word where it shows. One container is finished in the singular; Downloads' list of them has the plural. */
export const meantText = (why: Why): string => (why === 'scheduled' ? tc('Finished', 'container') : t(MEANT_TEXT[why]));

export function jackState(s: Service, containers: Map<string, Container>, ck?: ServiceCheck): JackState {
  const failing = !!ck && !ck.ok && ck.fails >= 2;
  if (!s.container) return failing ? 'warn' : ck?.ok ? 'up' : 'none';
  const c = containers.get(s.container);
  if (!c) return failing ? 'warn' : 'none';
  if (keepsRestarting(c)) return 'down';
  if (c.state === 'running') return c.health === 'unhealthy' || failing ? 'warn' : 'up';
  return standingOf(c) === 'down' ? 'down' : 'idle';
}

export const jackStateText: Record<JackState, string> = {
  up: msg('running'),
  warn: msg('unhealthy'),
  down: msg('not running'),
  idle: msg('finished (runs on a schedule)'),
  none: msg('no container tracked'),
};

/** Docker's word for its state, or why it was stopped. */
export function stateWord(c: Container): string {
  const how = standingOf(c);
  return isMeant(how) ? meantText(how).toLowerCase() : c.state;
}

/** Why a light is gray. */
export function idleText(c: Container): string {
  const how = standingOf(c);
  return how === 'scheduled' ? t(jackStateText.idle) : isMeant(how) ? meantText(how).toLowerCase() : t('not started yet');
}

/** What fits on a jack's tape: an explicit label, else the name if short, else its first word. */
export function tapeLabel(s: Service): string {
  if (s.label) return s.label;
  if (s.name.length <= 9) return s.name;
  const first = s.name.split(/\s+/)[0];
  return first.length <= 9 ? first : s.name;
}

/** The catalog entry that tracks this container, if any. */
export function serviceFor(snap: Snapshot | null, container: string): Service | undefined {
  return snap?.catalog.groups.flatMap((g) => g.services).find((s) => s.container === container);
}

/** A container's state as a jack would show it: gray when its stop was meant. */
export function ctrState(c: Container): JackState {
  if (c.state === 'running' && !keepsRestarting(c)) return c.health === 'unhealthy' ? 'warn' : 'up';
  return standingOf(c) === 'down' ? 'down' : 'idle';
}

/**
 * Docker's own wording, tidied into one style: "About an hour" becomes
 * "1 hour", "Less than a second" becomes "seconds", and health notes drop off
 * (health has its own signal). Another language gets its own words for it.
 */
export function tidyDuration(s: string): string {
  const tidy = s
    .replace(/\s*\((healthy|unhealthy|health: starting)\)$/, '')
    .replace(/\bAbout an? /i, '1 ')
    .replace(/\bLess than a second\b/i, 'under a minute')
    // Docker's "Exited (1)" in plain words: a clean exit is just stopped.
    .replace(/^Exited \(0\)/, 'Stopped')
    .replace(/^Exited \((\d+)\)/, 'Stopped, exit code $1,')
    .trim()
    .replace(/,$/, '');
  if (lang() === 'en') return tidy;
  return dockerTime(tidy)
    .replace(/^Stopped, exit code (\d+),?/, (_, n: string) => t('Stopped, exit code {n}', { n }) + ',')
    .replace(/^\w+\b/, (w) => (DOCKER_WORDS.includes(w) ? t(w) : w))
    .replace(/^Up (.+)$/, (_, time: string) => t('Up {time}', { time }))
    .replace(/,$/, '');
}

/** The words a status starts with when it isn't running. */
const DOCKER_WORDS = [msg('Stopped'), msg('Created'), msg('Paused'), msg('Restarting')];

/** "3 days" and "2 hours ago" in Docker's status, said in the page's language. */
export function dockerTime(s: string, short = false): string {
  return s
    .replace(/(\d+) (second|minute|hour|day|week|month|year)s?( ago)?/i, (_, n: string, unit: string, ago?: string) => {
      const u = unit.toLowerCase() as 'second' | 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year';
      return ago
        ? new Intl.RelativeTimeFormat(locale(), { numeric: 'always', style: short ? 'short' : 'long' }).format(-Number(n), u)
        : new Intl.NumberFormat(locale(), { style: 'unit', unit: u, unitDisplay: short ? 'short' : 'long' }).format(Number(n));
    })
    .replace('under a minute', t('under a minute'));
}

/** "Up 6 days (healthy)" -> "6 days"; problems keep Docker's wording, tidied. */
export function shortStatus(c: Container): string {
  if (c.state === 'running' && c.health !== 'unhealthy') return tidyDuration(c.status.replace(/^Up\s+/, ''));
  return tidyDuration(c.status);
}

/** One wording for a container's state in every list: Stacks, Logs, a board card. */
export function statusLine(c: Container): string {
  const how = standingOf(c);
  if (isMeant(how)) return meantText(how);
  if (keepsRestarting(c)) return t('Keeps restarting');
  return c.state === 'running' && c.health !== 'unhealthy' ? t('Up {time}', { time: shortStatus(c) }) : shortStatus(c);
}

export function isExternal(href?: string): boolean {
  return !!href && /^https?:\/\//.test(href);
}

/** The name an icon is asked for by: "Photo Frame" and "photo_frame" are "photo-frame". */
export const iconName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

const knownIcons = new Map<string, boolean>();

/**
 * Which of these names the icon sets draw, asked once and remembered for the
 * session: an unknown one gets the lettered mark without a request that fails.
 * Until the answer arrives, nothing is asked for at all. A name counts only
 * whole, never by its first word (see shared/container-icon.ts).
 */
export function useKnownIcons(names: string[]): (name: string) => boolean | undefined {
  const want = [...new Set(names.map(iconName))].filter((n) => n.length > 1 && !knownIcons.has(n)).sort();
  const [, redraw] = useState(0);
  const key = want.join(',');
  useEffect(() => {
    if (!key) return;
    let gone = false;
    fetch(`/api/icon-names?strict=1&names=${encodeURIComponent(key)}`)
      .then((r) => (r.ok ? r.json() : { known: [] }))
      .then((b: { known: string[] }) => {
        const yes = new Set(b.known);
        for (const n of key.split(',')) knownIcons.set(n, yes.has(n));
        if (!gone) redraw((x) => x + 1);
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [key]);
  return (name) => knownIcons.get(iconName(name));
}
