// Speedtest Tracker: the latest internet speed test and the last day of them.
// Speeds come from Ookla's raw result (`data.download.bandwidth`, bytes per
// second) when present, since that unit is fixed by Ookla's CLI; the
// top-level fields are the fallback. https://docs.speedtest-tracker.dev

import type { SpeedData, SpeedRun } from '../../shared/types.ts';
import { config } from '../config.ts';
import { getJson } from '../http.ts';
import { type Adapter, MINUTE } from './adapter.ts';

export interface StResult {
  id: number;
  ping?: number | null;
  download?: number | null;
  upload?: number | null;
  healthy?: boolean | null;
  status?: string;
  created_at: string;
  data?: {
    isp?: string;
    packetLoss?: number;
    ping?: { latency?: number; jitter?: number };
    download?: { bandwidth?: number };
    upload?: { bandwidth?: number };
    server?: { name?: string; location?: string };
  } | null;
}

/**
 * Speedtest Tracker writes times as "2026-12-04 01:14:33": UTC with no zone.
 * Date.parse reads that in this machine's zone, hours off wherever TZ is set.
 */
export function stTime(t: string): number {
  return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t : `${t.replace(' ', 'T')}Z`);
}

/**
 * Two days of hourly tests. The page size goes under both names because
 * releases differ: 1.15 takes `page[size]`, 1.1 only the two together, and
 * any of them given a name it does not know sends its default of 25 or 30.
 */
export const ST_RESULTS = '/api/v1/results?per_page=48&page[size]=48&sort=-created_at';

/** Bytes per second to megabits per second, one decimal. */
const mbps = (bytesPerSec: number) => Math.round((bytesPerSec * 8) / 100_000) / 10;

export function toRun(r: StResult): SpeedRun | null {
  const down = r.data?.download?.bandwidth ?? r.download;
  const up = r.data?.upload?.bandwidth ?? r.upload;
  if (down == null || up == null) return null;
  const ping = r.data?.ping?.latency ?? r.ping;
  return {
    at: stTime(r.created_at),
    down: mbps(down),
    up: mbps(up),
    ping: ping != null ? Math.round(ping * 10) / 10 : undefined,
    jitter: r.data?.ping?.jitter != null ? Math.round(r.data.ping.jitter * 10) / 10 : undefined,
    loss: r.data?.packetLoss != null ? Math.round(r.data.packetLoss * 10) / 10 : undefined,
    healthy: r.healthy ?? undefined,
    server: [r.data?.server?.name, r.data?.server?.location].filter(Boolean).join(', ') || undefined,
    isp: r.data?.isp,
  };
}

export function speedtestAdapter(): Adapter<SpeedData> {
  const { url, key: token } = config.speedtest!;
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
  return {
    id: 'speedtest',
    label: 'Speedtest Tracker',
    intervalMs: 5 * MINUTE,
    async fetch() {
      const list = await getJson<{ data: StResult[] }>(`${url}${ST_RESULTS}`, { headers });
      // Failed runs have no speeds; they count as a failure, not a zero.
      const all = list.data.filter((r) => r.status !== 'failed');
      const runs = all.map(toRun).filter((r): r is SpeedRun => r !== null).sort((a, b) => a.at - b.at);
      // The newest failed one, whatever has been queued or skipped since.
      const failed = list.data.filter((r) => r.status === 'failed').map((r) => stTime(r.created_at));
      return {
        latest: runs[runs.length - 1] ?? null,
        lastFailed: failed.length ? Math.max(...failed) : undefined,
        runs: runs.filter((r) => r.at > Date.now() - 86_400_000),
      };
    },
  };
}
