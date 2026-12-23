// Unraid: the array, its parity and data disks, and the cache pools, from the
// Unraid API (built in from Unraid 7.2; on older versions, the Unraid Connect
// plugin). Create a key under Settings, Management Access, API Keys with
// read access. https://docs.unraid.net/API/

import type { NasDisk, NasSystem, NasVolume } from '../../shared/types.ts';
import { config } from '../config.ts';
import { request } from '../http.ts';
import { type Adapter, MINUTE } from './adapter.ts';

// rotational and transport say whether a disk is an SSD. They arrived in Unraid
// API 4.8; an older API refuses the whole query over a field it doesn't know,
// so the adapter falls back to the query without them.
const query = (kind: boolean) => {
  const k = kind ? ' rotational transport' : '';
  return `query {
  info { os { hostname } }
  array {
    state
    capacity { kilobytes { free used total } }
    parities { name status temp${k} }
    disks { name status temp fsSize fsUsed${k} }
    caches { name status temp fsSize fsUsed${k} }
  }
}`;
};

type RawDisk = { name?: string; status?: string; temp?: number | null; fsSize?: number | string | null; fsUsed?: number | string | null; rotational?: boolean | null; transport?: string | null };
export interface UnraidResult {
  info?: { os?: { hostname?: string } };
  array?: {
    state?: string;
    capacity?: { kilobytes?: { free?: number | string; used?: number | string; total?: number | string } };
    parities?: RawDisk[];
    disks?: RawDisk[];
    caches?: RawDisk[];
  };
}

const kb = (v: unknown) => (v == null || v === '' ? 0 : Number(v) * 1024);

/** Unraid's disk states in plain words. */
const WORDS: Record<string, string> = {
  DISK_DSBL: 'disabled',
  DISK_DSBL_NEW: 'disabled',
  DISK_INVALID: 'invalid',
  DISK_WRONG: 'the wrong disk',
  DISK_NP_MISSING: 'missing',
  DISK_EMULATED: 'emulated',
};

/** DISK_OK is healthy; DISK_NP (no disk) and DISK_NP_DSBL mean an empty slot; anything else needs a look. */
function diskStatus(s?: string): NasDisk['status'] {
  if (!s || s === 'DISK_OK' || s === 'DISK_NEW') return 'ok';
  if (/DSBL|INVALID|WRONG|NP_MISSING|EMULATED/.test(s)) return 'failed';
  return 'warn';
}

export function toUnraid(r: UnraidResult, url: string): NasSystem {
  const a = r.array ?? {};
  const present = (d: RawDisk) => d.status !== 'DISK_NP' && d.status !== 'DISK_NP_DSBL';
  const disk = (role: NasDisk['role']) => (d: RawDisk): NasDisk => ({
    name: d.name ?? '?',
    role,
    status: diskStatus(d.status),
    detail: d.status && d.status !== 'DISK_OK' ? (WORDS[d.status] ?? d.status.replace(/^DISK_/, '').toLowerCase().replace(/_/g, ' ')) : undefined,
    tempC: d.temp ?? undefined,
    solid: d.transport?.toLowerCase() === 'nvme' || d.rotational === false ? true : d.rotational === true ? false : undefined,
  });
  const cap = a.capacity?.kilobytes;
  const volumes: NasVolume[] = [];
  if (cap && kb(cap.total)) volumes.push({ name: 'Array', used: kb(cap.used), total: kb(cap.total) });
  for (const c of a.caches ?? []) if (present(c) && kb(c.fsSize)) volumes.push({ name: c.name ?? 'cache', used: kb(c.fsUsed), total: kb(c.fsSize) });
  const started = !a.state || a.state === 'STARTED';
  // Nothing said is not a clean bill of health.
  const drives = [...(a.parities ?? []), ...(a.disks ?? []), ...(a.caches ?? [])].filter((d) => !d.status).map((d) => `nas-disk-unraid-${d.name ?? '?'}`);
  // A stopped array has no size, and neither do its caches.
  const sizes = [...(kb(cap?.total) ? [] : ['Array']), ...(a.caches ?? []).filter((c) => present(c) && !kb(c.fsSize)).map((c) => c.name ?? 'cache')].map((n) => `nas-full-unraid-${n}`);
  const unread = [...(a.state ? [] : ['nas-state-unraid']), ...drives, ...sizes];
  return {
    platform: 'Unraid',
    name: r.info?.os?.hostname ?? new URL(url).hostname,
    webUrl: url,
    state: started ? undefined : `The array is ${String(a.state).toLowerCase().replace(/_/g, ' ')}`,
    volumes,
    disks: [...(a.parities ?? []).filter(present).map(disk('parity')), ...(a.disks ?? []).filter(present).map(disk('data')), ...(a.caches ?? []).filter(present).map(disk('cache'))],
    ...(unread.length ? { unreadAlerts: unread } : {}),
  };
}

export function unraidAdapter(): Adapter<NasSystem> {
  const { url, key } = config.unraid!;
  return {
    id: 'unraid',
    label: 'Unraid',
    intervalMs: MINUTE,
    async fetch() {
      const ask = async (kind: boolean) => {
        const res = await request(`${url}/graphql`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-api-key': key, Accept: 'application/json' },
          body: JSON.stringify({ query: query(kind) }),
        });
        return (await res.json()) as { data?: UnraidResult; errors?: { message: string }[] };
      };
      let body = await ask(true);
      if (body.errors?.some((e) => /rotational|transport/.test(e.message))) body = await ask(false);
      if (body.errors?.length) throw new Error(`Unraid API: ${body.errors[0].message}`);
      return toUnraid(body.data ?? {}, url);
    },
  };
}
