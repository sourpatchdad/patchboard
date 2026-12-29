// ReadMeABook: audiobook requests, from its API with a token made under
// Profile, API tokens (it starts with rmab_). Patchboard only reads: what
// waits for approval, what is downloading, what failed, and what arrived.
// A second token, one allowed to approve requests, lets Home approve one too;
// ReadMeABook lets no token decline.
// Its downloads already show through qBittorrent or SABnzbd, so they aren't
// listed twice. An admin's token also brings ReadMeABook's own health check.
// https://github.com/kikootwo/readmeabook

import type { BookRequest, ReadMeABookData } from '../../shared/types.ts';
import { config } from '../config.ts';
import { getJson, HttpError, request } from '../http.ts';
import { type Adapter, SECOND } from './adapter.ts';

export interface RmabRequest {
  id: string;
  status: string;
  type?: string;
  progress?: number;
  errorMessage?: string | null;
  createdAt: string;
  updatedAt?: string;
  completedAt?: string | null;
  audiobook?: { title?: string; author?: string };
  user?: { plexUsername?: string };
}
export interface RmabList {
  requests?: RmabRequest[];
  counts?: { waiting?: number; active?: number; failed?: number; completed?: number };
}
export interface RmabMetrics {
  systemHealth?: { status?: 'healthy' | 'degraded' | 'unhealthy'; issues?: string[] };
}

/** Its own words for a failure, without any link it quotes. */
const plain = (s: string): string => s.replace(/\bhttps?:\/\/\S+/gi, 'a link').replace(/\s+/g, ' ').trim().slice(0, 300);

export function toBook(r: RmabRequest): BookRequest {
  const at = Date.parse(r.completedAt ?? '') || Date.parse(r.updatedAt ?? '') || Date.parse(r.createdAt) || 0;
  return {
    id: r.id,
    title: r.audiobook?.title || 'An audiobook',
    author: r.audiobook?.author || undefined,
    by: r.user?.plexUsername || undefined,
    status: r.status,
    ebook: r.type === 'ebook' || undefined,
    at,
    progress: r.status === 'downloading' && typeof r.progress === 'number' ? r.progress : undefined,
    error: r.errorMessage ? plain(r.errorMessage) : undefined,
  };
}

export function toReadMeABook(webUrl: string, lists: { waiting: RmabList; active: RmabList; failed: RmabList; arrived: RmabList }, metrics?: RmabMetrics): ReadMeABookData {
  const counts = lists.waiting.counts ?? lists.active.counts ?? {};
  const health = metrics?.systemHealth?.status;
  return {
    webUrl,
    waiting: counts.waiting ?? lists.waiting.requests?.length ?? 0,
    active: counts.active ?? lists.active.requests?.length ?? 0,
    failed: counts.failed ?? lists.failed.requests?.length ?? 0,
    completed: counts.completed ?? 0,
    waitingList: (lists.waiting.requests ?? []).map(toBook),
    activeList: (lists.active.requests ?? []).map(toBook),
    failedList: (lists.failed.requests ?? []).map(toBook),
    arrived: (lists.arrived.requests ?? []).map(toBook).sort((a, b) => b.at - a.at),
    ...(health ? { health, issues: (metrics?.systemHealth?.issues ?? []).map(plain) } : {}),
  };
}

export function readmeabookAdapter(): Adapter<ReadMeABookData> {
  const { url, key } = config.readmeabook!;
  const headers = { Authorization: `Bearer ${key}` };
  const list = (status: string, take: number) => getJson<RmabList>(`${url}/api/requests?status=${status}&take=${take}`, { headers });
  return {
    id: 'readmeabook',
    label: 'ReadMeABook',
    intervalMs: 60 * SECOND,
    async fetch() {
      const [waiting, active, failed, arrived, metrics] = await Promise.all([
        list('waiting', 20),
        list('active', 20),
        list('failed', 20),
        list('completed', 5),
        // Admin only: a user's token is turned away here, and that's fine.
        getJson<RmabMetrics>(`${url}/api/admin/metrics`, { headers }).catch(() => undefined),
      ]);
      if (!Array.isArray(failed.requests)) throw new Error("ReadMeABook didn't list its requests");
      return { ...toReadMeABook(url, { waiting, active, failed, arrived }, metrics), ...(config.readmeabook!.approveKey ? { canApprove: true } : {}), ...(metrics?.systemHealth?.status ? {} : { unreadAlerts: ['readmeabook-health'] }) };
    },
  };
}

/** Approves one waiting request with the approval token. */
export async function approveBook(id: string): Promise<void> {
  const { url, approveKey } = config.readmeabook!;
  if (!approveKey) throw new Error('Save an approval token for ReadMeABook in Settings first.');
  try {
    await request(`${url}/api/admin/requests/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${approveKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'approve' }),
    });
  } catch (err) {
    if (err instanceof HttpError && (err.status === 401 || err.status === 403)) {
      throw new Error('ReadMeABook refused the approval token. It may have expired. Make a new one there and save it in Settings.');
    }
    // Its own reason for a request it won't take; anything else is one plain sentence.
    if (err instanceof HttpError && err.status < 500) throw err;
    throw new Error('ReadMeABook could not approve it just now. Try again in a moment.');
  }
}
