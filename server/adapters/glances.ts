// Glances: CPU, memory, disks, network and temperatures for any machine that
// runs it, from a mini PC or a Pi to a rack server. GLANCES_URL takes one
// address or several, comma-separated, so one widget covers every host.
// Each major version serves only its own path, /api/3, /api/4 or /api/5, with
// different fields, and all three work. toHost reads the first two; fromV5
// turns 5's answers into 4's shape first.
// https://glances.readthedocs.io/en/latest/api/restful.html

import type { GlancesData, GlancesDisk, GlancesHost } from '../../shared/types.ts';
import { config } from '../config.ts';
import { getJson, HttpError } from '../http.ts';
import { type Adapter, SECOND } from './adapter.ts';

type Json = Record<string, unknown>;
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Filesystems worth showing: real mounts, each device once, no snap or boot noise. */
export function toDisks(fs: Json[]): GlancesDisk[] {
  const seen = new Set<string>();
  return fs
    .filter((f) => num(f.size) > 0 && !/^\/(boot|snap|run|dev|sys|proc)(\/|$)/.test(String(f.mnt_point ?? '')) && !/squashfs|tmpfs|overlay/.test(String(f.fs_type ?? '')))
    .filter((f) => {
      const key = String(f.device_name ?? f.mnt_point);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((f) => ({ mount: String(f.mnt_point ?? ''), used: num(f.used), size: num(f.size), pct: num(f.percent) }))
    .sort((a, b) => b.pct - a.pct);
}

/** One host from the plugins Glances serves. v3 network counters are per refresh, v4 are per second. */
export function toHost(url: string, v: 3 | 4, p: { system: Json; quicklook: Json; mem: Json; load: Json; fs: Json[]; network: Json[]; sensors: Json[]; uptime: unknown }): GlancesHost {
  const nics = p.network.filter((n) => !/^(lo|docker|veth|br-|virbr|tailscale|vmbr|tap|fwbr|fwln|fwpr)/.test(String(n.interface_name ?? '')));
  const rate = (n: Json, k4: string, k3: string) => (v === 4 ? num(n[k4]) : num(n[k3]) / Math.max(1, num(n.time_since_update)));
  const temps = p.sensors.filter((s) => s.type === 'temperature_core' || (s.unit === 'C' && s.type !== 'fan_speed')).map((s) => num(s.value)).filter((t) => t > 0 && t < 150);
  return {
    url,
    ok: true,
    name: String(p.system.hostname ?? new URL(url).hostname),
    os: String(p.system.hr_name ?? p.system.os_name ?? ''),
    cpuPct: num(p.quicklook.cpu),
    cores: num(p.load.cpucore) || undefined,
    load: num(p.load.min5) || undefined,
    memPct: num(p.mem.percent),
    memUsed: num(p.mem.used),
    memTotal: num(p.mem.total),
    disks: toDisks(p.fs),
    rx: nics.reduce((t, n) => t + rate(n, 'bytes_recv_rate_per_sec', 'rx'), 0),
    tx: nics.reduce((t, n) => t + rate(n, 'bytes_sent_rate_per_sec', 'tx'), 0),
    tempC: temps.length ? Math.max(...temps) : undefined,
    uptime: typeof p.uptime === 'string' ? p.uptime : undefined,
  };
}

/** The versions of the API Patchboard reads, newest first. */
const VERSIONS = [5, 4, 3] as const;
type Version = (typeof VERSIONS)[number];

type Plugins = Parameters<typeof toHost>[2];

/** Glances 5 wraps a list as {data: [...]}. An entry its settings hide stays in, marked. */
const listIn = (v: unknown): Json[] => {
  const data = (v as { data?: unknown } | null)?.data;
  return Array.isArray(data) ? (data as Json[]).filter((x) => x.hidden !== true) : [];
};

/** Seconds as Glances 3 and 4 write them: "18 days, 4:12:09". */
export function uptimeText(seconds: number): string {
  const s = Math.floor(seconds);
  const two = (n: number) => String(n).padStart(2, '0');
  const days = Math.floor(s / 86400);
  return `${days ? `${days} day${days === 1 ? '' : 's'}, ` : ''}${Math.floor((s % 86400) / 3600)}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;
}

/** What Glances 5 answers, in Glances 4's shape. Its network counters are already per second. */
export function fromV5(p: Record<keyof Plugins, unknown>): Plugins {
  const up = (p.uptime as { seconds?: unknown } | undefined)?.seconds;
  return {
    system: p.system as Json,
    quicklook: p.quicklook as Json,
    mem: p.mem as Json,
    load: p.load as Json,
    fs: listIn(p.fs),
    network: listIn(p.network).map((n) => ({ ...n, bytes_recv_rate_per_sec: n.bytes_recv, bytes_sent_rate_per_sec: n.bytes_sent })),
    sensors: listIn(p.sensors),
    uptime: typeof up === 'number' && Number.isFinite(up) && up >= 0 ? uptimeText(up) : undefined,
  };
}

const notFound = (err: unknown) => err instanceof HttpError && err.status === 404;

/**
 * Which API a host serves. Only a 404 means "not this one": a host that is
 * off, slow or wants a password is reported as that, after one request.
 */
async function versionOf(url: string): Promise<Version> {
  for (const v of VERSIONS) {
    try {
      await getJson(`${url}/api/${v}/pluginslist`);
      return v;
    } catch (err) {
      if (!notFound(err)) throw err;
    }
  }
  throw new Error('No Glances API here. Patchboard reads Glances 3, 4 and 5');
}

async function readPlugins(url: string, v: Version): Promise<GlancesHost> {
  const get = <T>(plugin: string) => getJson<T>(`${url}/api/${v}/${plugin}`);
  const [system, quicklook, mem, load, fs, network, sensors, uptime] = await Promise.all([
    get<Json>('system'),
    get<Json>('quicklook'),
    get<Json>('mem'),
    get<Json>('load').catch(() => ({})),
    get<Json[]>('fs').catch(() => null),
    get<Json[]>('network').catch(() => []),
    get<Json[]>('sensors').catch(() => []),
    get<unknown>('uptime').catch(() => undefined),
  ]);
  const plugins = { system, quicklook, mem, load, fs: fs ?? [], network, sensors, uptime };
  const host = v === 5 ? toHost(url, 4, fromV5(plugins)) : toHost(url, v, plugins);
  return fs ? host : { ...host, disksUnread: true };
}

/**
 * One host's reading. `known` remembers each host's version, so a poll asks
 * only for data; a 404 from a version that used to answer means Glances was
 * upgraded, and it is looked up again.
 */
async function readHost(url: string, known: Map<string, Version>): Promise<GlancesHost> {
  const before = known.get(url);
  if (before) {
    try {
      return await readPlugins(url, before);
    } catch (err) {
      if (!notFound(err)) throw err;
      known.delete(url);
    }
  }
  const v = await versionOf(url);
  known.set(url, v);
  return readPlugins(url, v);
}

export function glancesAdapter(): Adapter<GlancesData> {
  const { urls } = config.glances!;
  const known = new Map<string, Version>();
  return {
    id: 'glances',
    label: 'Glances',
    intervalMs: 15 * SECOND,
    async fetch() {
      const results = await Promise.allSettled(urls.map((url) => readHost(url, known)));
      const hosts = results.map((r, i): GlancesHost =>
        r.status === 'fulfilled' ? r.value : { url: urls[i], ok: false, error: (r.reason as Error).message, name: new URL(urls[i]).hostname, os: '', cpuPct: 0, memPct: 0, memUsed: 0, memTotal: 0, disks: [], rx: 0, tx: 0 },
      );
      // One host and it's down: the integration is down. Several: the rest still show.
      if (hosts.every((h) => !h.ok)) throw new Error(hosts[0]?.error ?? 'Unreachable');
      return { hosts };
    },
  };
}
