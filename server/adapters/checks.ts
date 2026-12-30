// Reachability: does each app answer? A container can be "running"
// while the app inside serves 502s or hangs, and only a request finds that.
// Every minute, one GET per service link, redirects not followed. Any HTTP
// answer below 500 counts as up (a login redirect or 401 still means the app
// is alive); 5xx, timeouts and refused connections count as down.
//
// Which links get checked: hrefs on private or tailnet addresses, and hrefs
// on CHECK_DOMAINS. Public sites (GitHub, the Cloudflare dashboard) are left
// alone. So is localhost when Patchboard has a network of its own: from inside
// its container that is Patchboard, not the app. A service can opt out with `check: false` or point elsewhere with
// `check: http://...`.
//
// On a private or tailnet address, a self-signed certificate is trusted the
// way SSH trusts a host key: on first use. Proxmox, TrueNAS, UniFi and Frigate
// ship one. The first time an address shows a certificate no public authority
// signed, one TLS handshake reads it and closes (nothing is sent over it) and
// Patchboard keeps its SHA-256 fingerprint. Every check after that is a fully
// verified connection that trusts that one certificate and nothing else, so a
// different certificate at the same address fails as "Certificate changed"
// until you trust the new one. Links on CHECK_DOMAINS, and every public
// address, keep the ordinary certificate check.

import { createHash } from 'node:crypto';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';
import { connect as tlsConnect } from 'node:tls';
import type { ChecksData, Service, ServiceCheck } from '../../shared/types.ts';
import { loopbackHost } from '../../shared/loopback.ts';
import { getCatalog } from '../catalog.ts';
import { config } from '../config.ts';
import { kvGet, kvSet } from '../db.ts';
import { type Adapter, MINUTE } from './adapter.ts';

const TIMEOUT = 8000;

function isPrivateHost(host: string): boolean {
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.ts.net')) return true;
  const m = /^(\d+)\.(\d+)\.\d+\.\d+$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127);
}

/** Where a self-signed certificate can be trusted on first use: a private or tailnet address, or a name without a dot (a container such as frigate). */
export function trustsAnyCertificate(host: string): boolean {
  return !host.includes('.') || isPrivateHost(host);
}

let ownNetwork = false;
/** Patchboard runs in a container with its own network, so localhost is only itself (server/updater.ts). */
export function setOwnNetwork(own: boolean): void {
  ownNetwork = own;
}

/** The URL to check for a service, or null if it shouldn't be checked. */
export function checkUrl(s: Service): URL | null {
  if (s.check === false) return null;
  const raw = typeof s.check === 'string' ? s.check : s.href;
  if (!raw || !/^https?:\/\//.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (s.check === true || typeof s.check === 'string') return url;
  if (ownNetwork && loopbackHost(url.href)) return null;
  const host = url.hostname.toLowerCase();
  if (isPrivateHost(host)) return url;
  if (config.checkDomains.some((d) => host === d || host.endsWith(`.${d}`))) return url;
  return null;
}

export function reason(err: unknown): string {
  const e = err as Error & { code?: string; cause?: { code?: string } };
  if (e.name === 'TimeoutError' || e.name === 'AbortError') return `No answer in ${TIMEOUT / 1000} s`;
  const code = e.cause?.code ?? e.code;
  if (code === 'ECONNREFUSED') return 'Connection refused';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'Name not found';
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') return 'Host unreachable';
  if (code === 'ECONNRESET') return 'Connection reset';
  if (code === 'CERT_CHANGED') return 'Certificate changed';
  if (code === 'CERT_HAS_EXPIRED') return 'Certificate expired';
  if (code?.startsWith('ERR_TLS') || code?.includes('CERT')) return 'TLS certificate problem';
  return code ?? 'Request failed';
}

const HEADERS = { 'User-Agent': 'Patchboard/1 (health check)' };

/** A certificate trusted on first use: its fingerprint, the certificate itself, and when it was first seen. */
export type Pin = { fp: string; pem: string; at: number };
const PINS = 'checks.pins';

/** Trusted certificates by host:port. */
export const pins = (): Record<string, Pin> => kvGet<Record<string, Pin>>(PINS) ?? {};

/** Forget the certificate trusted for an address, so the next check trusts what it finds there. */
export function forgetPin(target: string): boolean {
  const all = pins();
  if (!all[target]) return false;
  delete all[target];
  kvSet(PINS, all);
  return true;
}

/** "AB:CD:EF:12", enough of a fingerprint to tell two certificates apart by eye. */
export const shortPrint = (fp: string) => fp.split(':').slice(0, 4).join(':');

const toPem = (der: Buffer) => `-----BEGIN CERTIFICATE-----\n${der.toString('base64').replace(/(.{64})/g, '$1\n').replace(/\n$/, '')}\n-----END CERTIFICATE-----\n`;

/**
 * First sight of an address's own certificate. Trust on first use needs to
 * see the certificate once before deciding to trust it, so this handshake
 * reads it without judging it, then closes. No request and no byte of data
 * travel over it; the check itself only ever runs on a verified connection.
 */
function firstSight(url: URL): Promise<Pin> {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    // The one place a certificate is read unverified: deciding whether to trust it is the point.
    const socket = tlsConnect({ host, port: Number(url.port) || 443, servername: isIP(host) ? undefined : host, rejectUnauthorized: false }, () => {
      const der = socket.getPeerCertificate()?.raw;
      socket.destroy();
      if (!der?.length) return reject(Object.assign(new Error('No certificate'), { code: 'ERR_TLS_NO_CERT' }));
      const fp = createHash('sha256').update(der).digest('hex').toUpperCase().replace(/(..)(?!$)/g, '$1:');
      resolve({ fp, pem: toPem(der), at: Date.now() });
    });
    socket.setTimeout(TIMEOUT, () => socket.destroy(Object.assign(new Error('No answer'), { name: 'TimeoutError' })));
    socket.on('error', reject);
  });
}

/** One verified GET that trusts only the pinned certificate. A different one, even a valid one, fails as changed. */
function statusPinned(url: URL, pin: Pin): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      url,
      {
        method: 'GET',
        headers: HEADERS,
        agent: false,
        // The pinned certificate is the only authority, and it may sit anywhere in its chain.
        ca: pin.pem,
        allowPartialTrustChain: true,
        // An IP address or container name won't match the name inside a self-signed
        // certificate; the fingerprint is the identity instead.
        checkServerIdentity: (_host, cert) => (cert.fingerprint256 === pin.fp ? undefined : Object.assign(new Error('The certificate changed'), { code: 'CERT_CHANGED' })),
        signal: AbortSignal.timeout(TIMEOUT),
      },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on('error', (err: Error & { code?: string }) => {
      // Verification against the pin fails before the identity check when the certificate is a different one.
      if (err.code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' || err.code === 'DEPTH_ZERO_SELF_SIGNED_CERT' || err.code === 'SELF_SIGNED_CERT_IN_CHAIN' || err.code === 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY') {
        return reject(Object.assign(new Error('The certificate changed'), { code: 'CERT_CHANGED' }));
      }
      reject(err);
    });
    req.end();
  });
}

/** The status of one GET, and the certificate it trusted on first use, if it needed one. */
async function statusOf(url: URL): Promise<{ status: number; pinned?: string }> {
  try {
    const res = await fetch(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT), headers: HEADERS });
    void res.body?.cancel();
    return { status: res.status };
  } catch (err) {
    // A link carrying a user name or password never takes this path: fetch refuses those before any certificate is seen.
    if (url.protocol !== 'https:' || url.username || url.password || !trustsAnyCertificate(url.hostname.toLowerCase()) || reason(err) !== 'TLS certificate problem') throw err;
    const target = url.host;
    let pin = pins()[target];
    if (!pin) {
      pin = await firstSight(url);
      kvSet(PINS, { ...pins(), [target]: pin });
    }
    return { status: await statusPinned(url, pin), pinned: shortPrint(pin.fp) };
  }
}

export async function probe(name: string, url: URL, prev?: ServiceCheck): Promise<ServiceCheck> {
  const target = url.host;
  const start = performance.now();
  try {
    const { status, pinned } = await statusOf(url);
    const ms = Math.round(performance.now() - start);
    const ok = status < 500;
    return { name, target, ok, status, ms, at: Date.now(), fails: ok ? 0 : (prev?.fails ?? 0) + 1, error: ok ? undefined : `HTTP ${status}`, ...(pinned ? { pinned } : {}) };
  } catch (err) {
    const error = reason(err);
    return { name, target, ok: false, status: null, ms: null, at: Date.now(), fails: (prev?.fails ?? 0) + 1, error, ...(error === 'Certificate changed' ? { certChanged: true } : {}) };
  }
}

export function checksAdapter(): Adapter<ChecksData> {
  let last: Record<string, ServiceCheck> = {};
  return {
    id: 'checks',
    label: 'Service checks',
    intervalMs: MINUTE,
    async fetch() {
      const services = getCatalog().groups.flatMap((g) => g.services);
      const results = await Promise.all(
        services.map((s) => {
          const url = checkUrl(s);
          return url ? probe(s.name, url, last[s.name]) : null;
        }),
      );
      last = Object.fromEntries(results.filter((r): r is ServiceCheck => !!r).map((r) => [r.name, r]));
      return { services: last };
    },
  };
}
