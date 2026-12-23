// Autobrr: watches IRC announce channels and RSS feeds and sends matching
// releases to download clients. When its IRC connection drops it quietly stops
// grabbing, and that is what Patchboard is here to catch. Only GET requests,
// with a key from Settings, API keys, sent as X-API-Token. A key that may only
// read IRC, feeds, filters and releases is enough.
// https://github.com/autobrr/autobrr

import type { AutobrrData, AutobrrNetwork, AutobrrPush } from '../../shared/types.ts';
import { config } from '../config.ts';
import { getJson } from '../http.ts';
import { type Adapter, SECOND } from './adapter.ts';

export interface AbChannel {
  name: string;
  enabled?: boolean;
  state?: string;
  monitoring?: boolean;
  connection_errors?: string[] | null;
}
export interface AbNetwork {
  id: number;
  name: string;
  enabled: boolean;
  connected?: boolean;
  connected_since?: string;
  healthy?: boolean;
  connection_errors?: string[] | null;
  channels?: AbChannel[] | null;
}
export interface AbFilter {
  id: number;
  enabled: boolean;
}
export interface AbFeed {
  id: number;
  name: string;
  enabled: boolean;
  /** Minutes. */
  interval: number;
  last_run?: string;
  next_run?: string;
  created_at?: string;
}
export interface AbActionStatus {
  status: string;
  action?: string;
  client?: string;
  filter?: string;
  timestamp?: string;
}
export interface AbRelease {
  id: number;
  name?: string;
  title?: string;
  filter?: string;
  timestamp?: string;
  indexer?: { name?: string; identifier_external?: string };
  action_status?: AbActionStatus[] | null;
}
export interface AbReleases {
  data?: AbRelease[] | null;
  count?: number;
}

const MINUTE = 60_000;
const DAY = 86_400_000;
/** How long a network may be unhealthy before Patchboard says so: Autobrr retries a dropped connection within seconds. */
export const AUTOBRR_GRACE_MS = 3 * MINUTE;
/** Releases asked for at once, to count the last day's grabs. */
export const PAGE = 50;

/** Go's zero time, and anything unparseable, is no time at all. */
const when = (s?: string): number | undefined => {
  const t = Date.parse(s ?? '');
  return t > 0 && !s?.startsWith('0001-') ? t : undefined;
};

/**
 * Autobrr's own words, safe to show: no links, server names, addresses or
 * anything that looks like a key or passkey.
 */
export const plain = (s: string): string =>
  s
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, 'a link')
    .replace(/\bmagnet:\S+/gi, 'a link')
    .replace(/\b(pass(?:key|word)?|key|token|apikey|auth)\s*[=:]\s*\S+/gi, '$1 hidden')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, 'a server')
    .replace(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?\b/gi, 'a server')
    .replace(/\b(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{16,}\b/g, 'a key')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);

/** When each network was first seen unhealthy, kept between polls. */
const unhealthySince = new Map<number, number>();

export function toNetwork(n: AbNetwork, now: number, seen: Map<number, number> = unhealthySince): AutobrrNetwork {
  const channels = (n.channels ?? []).filter((c) => c.enabled !== false).map((c) => ({ name: c.name, state: c.state ?? '', monitoring: !!c.monitoring }));
  const connected = !!n.connected;
  // Older Autobrr may not say healthy: then connected with every channel watched.
  const healthy = n.healthy ?? (connected && channels.every((c) => c.monitoring));
  if (healthy) seen.delete(n.id);
  else if (!seen.has(n.id)) seen.set(n.id, now);
  const firstBad = seen.get(n.id);
  const errors = [...(n.connection_errors ?? []), ...(n.channels ?? []).filter((c) => c.enabled !== false).flatMap((c) => c.connection_errors ?? [])].map(plain).filter(Boolean);
  return {
    id: n.id,
    name: n.name,
    connected,
    healthy,
    down: !healthy && firstBad !== undefined && now - firstBad >= AUTOBRR_GRACE_MS,
    since: healthy ? when(n.connected_since) : firstBad,
    channels,
    errors: [...new Set(errors)],
  };
}

/** A release's latest push a client took, if any. */
export function toPush(r: AbRelease): AutobrrPush | null {
  const ok = (r.action_status ?? []).filter((a) => a.status === 'PUSH_APPROVED').sort((a, b) => (when(b.timestamp) ?? 0) - (when(a.timestamp) ?? 0))[0];
  if (!ok) return null;
  return {
    id: r.id,
    name: r.name || r.title || 'A release',
    client: ok.client || ok.action || undefined,
    filter: ok.filter || r.filter || undefined,
    indexer: r.indexer?.name || r.indexer?.identifier_external || undefined,
    at: when(ok.timestamp) ?? when(r.timestamp) ?? 0,
  };
}

/**
 * A feed that Autobrr runs (it has a next run, so its indexer is on) but hasn't
 * read for three intervals, and at least an hour. Autobrr notes only a good
 * read, so that is how a failing feed shows.
 */
export function isStale(f: AbFeed, now: number): boolean {
  if (!f.enabled || !when(f.next_run)) return false;
  const last = when(f.last_run) ?? when(f.created_at);
  if (!last) return false;
  return now - last > Math.max(3 * (f.interval || 15) * MINUTE, 60 * MINUTE);
}

export function toAutobrr(webUrl: string, input: { networks: AbNetwork[]; filters: AbFilter[]; feeds: AbFeed[]; releases: AbReleases }, now = Date.now(), seen?: Map<number, number>): AutobrrData {
  const pushes: AutobrrPush[] = [];
  const ids = new Set<number>();
  for (const r of input.releases.data ?? []) {
    if (ids.has(r.id)) continue;
    ids.add(r.id);
    const p = toPush(r);
    if (p) pushes.push(p);
  }
  pushes.sort((a, b) => b.at - a.at);
  const today = pushes.filter((p) => now - p.at < DAY).length;
  // Two days for Changes, which lists the last 48 hours.
  const twoDays = pushes.filter((p) => now - p.at < 2 * DAY).length;
  const fullPage = (input.releases.data?.length ?? 0) >= PAGE;
  const running = input.feeds.filter((f) => f.enabled && when(f.next_run));
  return {
    webUrl,
    networks: input.networks.filter((n) => n.enabled).map((n) => toNetwork(n, now, seen)),
    filters: input.filters.filter((f) => f.enabled).length,
    feeds: running.length,
    goodFeeds: running.filter((f) => !isStale(f, now)).map((f) => f.id),
    staleFeeds: running.filter((f) => isStale(f, now)).map((f) => ({ id: f.id, name: f.name, intervalMin: f.interval, lastRun: when(f.last_run) })),
    grabbedToday: today,
    ...(today >= PAGE && fullPage ? { grabbedMore: true } : {}),
    grabbedTwoDays: twoDays,
    ...(twoDays >= PAGE && fullPage ? { grabbedTwoDaysMore: true } : {}),
    recent: pushes.slice(0, 5),
  };
}

export function autobrrAdapter(): Adapter<AutobrrData> {
  const { url, key } = config.autobrr!;
  const headers = { 'X-API-Token': key };
  const get = <T>(path: string) => getJson<T>(`${url}/api/${path}`, { headers });
  return {
    id: 'autobrr',
    label: 'Autobrr',
    intervalMs: 60 * SECOND,
    async fetch() {
      const [networks, filters, feeds, releases] = await Promise.all([
        get<AbNetwork[]>('irc'),
        get<AbFilter[]>('filters'),
        get<AbFeed[] | null>('feeds'),
        get<AbReleases>(`release?limit=${PAGE}&push_status=PUSH_APPROVED`),
      ]);
      return toAutobrr(url, { networks: networks ?? [], filters: filters ?? [], feeds: feeds ?? [], releases: releases ?? {} });
    },
  };
}
