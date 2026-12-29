// Security middleware: response headers, optional sign-in, read-only mode.
//
// Sign-in (AUTH):
// - none (default): the network is the gate (Tailscale, a firewalled LAN).
// - forward: a reverse proxy (Authelia, Authentik, Cloudflare Access...)
//   authenticates and passes the user in a header (TRUSTED_USER_HEADER,
//   default Remote-User). Only safe when Patchboard is reachable solely
//   through that proxy; SECURITY.md says how.
// - password: one shared password (PATCHBOARD_PASSWORD). Sessions are random
//   tokens in an HttpOnly, SameSite=Strict cookie, stored hashed. Attempts
//   are rate-limited per address with backoff.
//
// READ_ONLY=1 refuses every change to the server (actions, updates, board
// edits, sign-ins to integrations) no matter who asks.
//
// Household devices (household.ts) are signed in by a link and limited to
// viewing, in every mode.

import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { BlockList, isIP } from 'node:net';
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { config } from './config.ts';
import { kvGet, kvSet, recordAudit } from './db.ts';
import { deviceIdNow, householdOf } from './household.ts';
import { recheckLines } from './lines.ts';
import { checkKey, looksLikeKey } from './apikeys.ts';
import { allowedClaims } from './oidc.ts';

const COOKIE = 'pb_session';
const SESSION_DAYS = 30;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/** A connection from this machine or the home network: where a reverse proxy or tunnel sits. */
export function privatePeer(ip: string): boolean {
  const v = ip.replace(/^::ffff:/, '');
  return /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|169\.254\.)/.test(v) || v === '::1' || /^f[cd][0-9a-f]{2}:/i.test(v);
}

/** An address as written in a header or a socket: brackets, a port and the IPv4-in-IPv6 form taken off. */
const bare = (ip: string): string => {
  let v = ip.trim();
  const bracketed = v.match(/^\[([^\]]*)\](?::\d+)?$/);
  if (bracketed) v = bracketed[1];
  else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(v)) v = v.slice(0, v.lastIndexOf(':'));
  return v.replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i, '$1');
};

/** The connection's own address, as the socket has it. */
export function peerOf(c: Context): string {
  const env = c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined;
  return bare(env?.incoming?.socket?.remoteAddress ?? 'unknown');
}

/** TRUSTED_PROXIES as a list to check addresses against. A malformed entry is left out, with a warning. */
export function proxyList(entries: string[], warn: (bad: string) => void = () => {}): BlockList {
  const list = new BlockList();
  for (const raw of entries) {
    const [addr, bits, extra] = raw.split('/');
    const ip = bare(addr ?? '');
    const kind = isIP(ip);
    const max = kind === 6 ? 128 : 32;
    if (!kind || extra !== undefined || (bits !== undefined && (!/^\d+$/.test(bits) || Number(bits) > max))) {
      warn(raw);
      continue;
    }
    list.addSubnet(ip, bits === undefined ? max : Number(bits), kind === 6 ? 'ipv6' : 'ipv4');
  }
  return list;
}

let proxies: { from: string; list: BlockList } | null = null;
function trusted(): BlockList {
  const from = config.auth.trustedProxies.join(',');
  if (proxies?.from !== from) {
    proxies = { from, list: proxyList(config.auth.trustedProxies, (bad) => console.warn(`TRUSTED_PROXIES: ${bad} isn't an address or a range like 172.18.0.0/16, so it's left out`)) };
  }
  return proxies.list;
}

const isTrusted = (list: BlockList, ip: string): boolean => {
  const kind = isIP(ip);
  return kind !== 0 && list.check(ip, kind === 6 ? 'ipv6' : 'ipv4');
};

/**
 * The visitor's address, given the connection's own address, the proxies to
 * believe, and the headers that came with the request. A forwarded address
 * counts only when the connection comes from a trusted proxy. In
 * X-Forwarded-For each proxy adds the address it heard from at the end, so
 * it's read from the right, past the trusted proxies: anything further left
 * is what the visitor wrote themselves.
 */
export function visitorAddress(peer: string, list: BlockList, header: (name: string) => string | undefined): string {
  if (!isTrusted(list, peer)) return peer;
  const chain = (header('x-forwarded-for') ?? '').split(',').map(bare).filter(Boolean);
  for (let i = chain.length - 1; i >= 0; i--) {
    if (!isIP(chain[i])) return peer;
    if (!isTrusted(list, chain[i])) return chain[i];
  }
  if (chain.length) return chain[0];
  for (const name of ['x-real-ip', 'cf-connecting-ip']) {
    const v = bare(header(name) ?? '');
    if (isIP(v)) return v;
  }
  return peer;
}

/**
 * Who is asking, for counting sign-in attempts and for the audit log. Behind
 * a reverse proxy or tunnel every visitor arrives from the proxy's address;
 * name it in TRUSTED_PROXIES and the address it passes along counts instead.
 */
export function clientIp(c: Context): string {
  return visitorAddress(peerOf(c), trusted(), (n) => c.req.header(n));
}

/**
 * Where a request seems to come from, for the "open to the internet" note
 * only: from a private address, what a proxy or tunnel passes along. It
 * decides nothing about access.
 */
function apparentClient(c: Context): string {
  const peer = peerOf(c);
  if (!privatePeer(peer)) return peer;
  const passed = c.req.header('cf-connecting-ip') ?? c.req.header('x-real-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0];
  return passed?.trim() || peer;
}

// A request that came through a proxy nobody named: sign-in attempts through
// it all count as one visitor until TRUSTED_PROXIES names it.
let unnamedProxyAt = 0;

/** When a request last arrived through a reverse proxy that TRUSTED_PROXIES doesn't name, or 0. */
export const unnamedProxySeenAt = (): number => unnamedProxyAt;

// With sign-in off, a visitor from the internet means Patchboard is open to
// anyone: a tunnel or a forwarded port nobody meant to leave unguarded.
let openSince = 0;

/** Note a visitor; with sign-in off, one from a public address raises an alert. */
export function noteVisitor(c: Context): void {
  if (config.demo) return;
  const forwarded = c.req.header('x-forwarded-for') || c.req.header('x-real-ip') || c.req.header('cf-connecting-ip');
  const peer = peerOf(c);
  if (config.auth.mode === 'password' && forwarded && privatePeer(peer) && !isTrusted(trusted(), peer)) {
    if (!unnamedProxyAt) console.warn("sign-in: requests arrive through a proxy TRUSTED_PROXIES doesn't name, so failed sign-ins through it count as one visitor; docs/CONFIGURATION.md says how to name it");
    unnamedProxyAt = Date.now();
  }
  if (config.auth.mode !== 'none') return;
  // Signed in at the door already: Cloudflare Access, or Authelia and its kind passing the user along.
  if (c.req.header('cf-access-jwt-assertion') || c.req.header(config.auth.userHeader)) return;
  if (!privatePeer(apparentClient(c))) openSince = Date.now();
}

/** When someone last reached Patchboard from the internet with sign-in off, or 0. */
export const openToInternetAt = (): number => openSince;

/** The last webhook turned away for its token, until one gets in. Kept across restarts: Diun calls once a day. */
export interface HookTurnedAway {
  hook: string;
  at: number;
  token: 'missing' | 'wrong';
}
export const hookTurnedAway = (): HookTurnedAway | undefined => kvGet<HookTurnedAway>('hook-turned-away') ?? undefined;

/** The bucket an address counts in: one per IPv4 address, one per IPv6 network (/64). */
export function attemptKey(ip: string): string {
  const v = ip.replace(/^::ffff:/, '');
  if (!v.includes(':')) return v;
  const [head, tail = ''] = v.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const full = [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${full.slice(0, 4).map((g) => g.padStart(4, '0')).join(':')}::/64`;
}

// ---------- Security headers ----------

/**
 * A strict Content-Security-Policy. The page's one inline script (the theme
 * painter in index.html) is allowed by its hash, computed at startup from the
 * built file, so no 'unsafe-inline' for scripts.
 */
export function securityHeaders(indexHtml: string | null, frames: () => string[] = () => []): MiddlewareHandler {
  const inline = indexHtml ? [...indexHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`) : [];
  const base = [
    "default-src 'self'",
    `script-src 'self' ${inline.join(' ')}`.trim(),
    // React writes some style attributes; nothing executes from them.
    "style-src 'self' 'unsafe-inline'",
    // Named app icons come from Patchboard; an icon given as a full address loads from there.
    // blob: is the page's own copy of a camera frame it already fetched from
    // Patchboard, swapped in whole so the picture never flickers.
    "img-src 'self' data: blob: https: http:",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ');
  // Other sites can be framed only where a board's Web page widget names them.
  const policy = () => {
    const sites = frames();
    return sites.length ? `${base}; frame-src 'self' ${sites.join(' ')}` : base;
  };
  return async (c, next) => {
    await next();
    // A route may set a stricter policy of its own (uploaded icons do).
    if (!c.res.headers.has('Content-Security-Policy')) c.header('Content-Security-Policy', policy());
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    // Links out to your apps shouldn't carry Patchboard's address with them.
    // The household question keeps its own: it has a form to answer, and no link out.
    if (!c.res.headers.has('Referrer-Policy')) c.header('Referrer-Policy', 'no-referrer');
    // A dashboard is private to its owner, so search engines are asked to leave
    // every page out, the hosted demo included.
    c.header('X-Robots-Tag', 'noindex');
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    // Browsers honor this only on a secure origin; over plain http on a LAN
    // address it does nothing but print a warning in every console.
    const host = (c.req.header('host') ?? '').replace(/:\d+$/, '');
    if (c.req.url.startsWith('https:') || c.req.header('x-forwarded-proto') === 'https' || host === 'localhost' || host === '127.0.0.1') {
      c.header('Cross-Origin-Opener-Policy', 'same-origin');
    }
  };
}

// ---------- Sessions (password mode) ----------

interface Session {
  user: string;
  expires: number;
}

function sessions(): Record<string, Session> {
  const all = kvGet<Record<string, Session>>('sessions') ?? {};
  const now = Date.now();
  let changed = false;
  for (const [k, s] of Object.entries(all)) {
    if (s.expires < now) {
      delete all[k];
      changed = true;
    }
  }
  if (changed) kvSet('sessions', all);
  return all;
}

/** A password set in Settings is kept as scrypt$salt$hash. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('base64url')}$${scryptSync(password, salt, 32).toString('base64url')}`;
}

export function passwordMatches(given: string): boolean {
  const plain = config.auth.password;
  if (plain) return timingSafeEqual(Buffer.from(sha(given)), Buffer.from(sha(plain)));
  return hashMatches(given, config.auth.passwordHash ?? '');
}

function hashMatches(given: string, saved: string): boolean {
  const [kind, salt, hash] = saved.split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const want = Buffer.from(hash, 'base64url');
  const got = scryptSync(given, Buffer.from(salt, 'base64url'), want.length);
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Sign everyone out, for a new password, and forget the browsers that knew the old one. */
export function endAllSessions(): void {
  kvSet('sessions', {});
  kvSet('known-devices', {});
  kvSet('sign-in-mark', signInMark());
  recheckLines();
}

/** What the sign-in in use is, to tell later whether it changed: never the password itself. */
function signInMark(): string {
  const { mode, password, passwordHash, oidc } = config.auth;
  // The provider, then who it may let in: a session was only checked against the list it signed in under.
  if (mode === 'oidc') return `oidc:${sha(JSON.stringify([oidc.issuer.replace(/\/+$/, ''), oidc.clientId]))}:${sha(JSON.stringify(allowedClaims(oidc.allowed)))}`;
  if (mode !== 'password') return mode;
  // The same password in both places is one sign-in: taking it out of the
  // environment once Settings holds it signs nobody out.
  if (password && !hashMatches(password, passwordHash ?? '')) return `env:${hashPassword(password)}`;
  return `saved:${sha(passwordHash ?? '')}`;
}

/**
 * At start: a password, a provider or its list of who may sign in, changed
 * in the environment, signs everyone out, as a password changed in Settings
 * does. The first start that finds no mark, or one from before the list was
 * part of it, leaves one and signs nobody out.
 */
export function endSessionsOfOldSignIn(): boolean {
  const now = signInMark();
  const was = kvGet<string>('sign-in-mark');
  const same = was?.startsWith('env:') && config.auth.mode === 'password' && config.auth.password ? hashMatches(config.auth.password, was.slice(4)) : was === now;
  if (same) return false;
  if (!was || (/^oidc:[0-9a-f]+$/.test(was) && now.startsWith(`${was}:`))) {
    kvSet('sign-in-mark', now);
    return false;
  }
  endAllSessions();
  return true;
}

// Attempts per address: 5 free, then a doubling wait up to 15 minutes. And
// across every address, recent failures slow each new try a little, so
// guessing from many addresses at once stays slow. Checks run one at a time,
// so the slowdown holds however many arrive at once; a short line waits, a
// long one is turned away for now, and one address can hold only two places
// in it. A device that signed in before skips all of that (knownDevice).
const attempts = new Map<string, { fails: number; until: number }>();
let recentFails: number[] = [];
const SLOW_WINDOW = 10 * 60_000;
const MAX_ADDRESSES = 10_000;
const MAX_WAITING = 8;
const MAX_WAITING_EACH = 2;
let line: Promise<unknown> = Promise.resolve();
let waiting = 0;
const waitingFrom = new Map<string, number>();

/** Past the cap, forget the oldest counts first, keeping addresses still waiting out a lockout while any other can go. */
export function forgetOldest(map: Map<string, { fails: number; until: number }>, max: number, now: number): void {
  for (const [k, v] of map) {
    if (map.size <= max) return;
    if (v.until <= now) map.delete(k);
  }
  for (const k of map.keys()) {
    if (map.size <= max) return;
    map.delete(k);
  }
}

/** Keep an address's count, newest last. */
function remember(key: string, a: { fails: number; until: number }): void {
  attempts.delete(key);
  attempts.set(key, a);
  forgetOldest(attempts, MAX_ADDRESSES, Date.now());
}

// Devices that signed in before, the device cookies OWASP describes: a
// browser that got the password right keeps a random token, stored here
// hashed. With it, its attempts count against that device alone, outside
// the line and the address counts, so strangers filling the line or failing
// through a shared proxy can't keep the owner's own devices out. Five wrong
// tries lock the device out like an address, and it then waits with
// everyone else. It only spares the waiting; the password is still checked.
const DEVICE_COOKIE = 'pb_device';
const DEVICE_DAYS = 365;
const MAX_DEVICES = 50;
interface Device {
  at: number;
  fails: number;
  until: number;
}
const devices = (): Record<string, Device> => kvGet<Record<string, Device>>('known-devices') ?? {};

/** This request's device, by its hashed token, if it signed in before and isn't locked out. */
function knownDevice(c: Context): string | null {
  const token = getCookie(c, DEVICE_COOKIE);
  if (!token) return null;
  const id = sha(token);
  const d = devices()[id];
  return d && Date.now() - d.at < DEVICE_DAYS * 86_400_000 && Date.now() >= d.until ? id : null;
}

function saveDevice(id: string, d: Device): void {
  const all = devices();
  delete all[id];
  all[id] = d;
  const ids = Object.keys(all).sort((a, b) => all[a].at - all[b].at);
  for (const old of ids.slice(0, Math.max(0, ids.length - MAX_DEVICES))) delete all[old];
  kvSet('known-devices', all);
}

/** Remember this browser after a right password, for its next sign-in. */
function rememberDevice(c: Context): void {
  const token = getCookie(c, DEVICE_COOKIE);
  const was = token ? devices()[sha(token)] : undefined;
  const fresh = was ? token! : randomBytes(32).toString('base64url');
  saveDevice(sha(fresh), { at: Date.now(), fails: 0, until: 0 });
  setCookie(c, DEVICE_COOKIE, fresh, {
    httpOnly: true,
    sameSite: 'Strict',
    secure: c.req.url.startsWith('https:') || c.req.header('x-forwarded-proto') === 'https',
    path: '/',
    maxAge: DEVICE_DAYS * 86_400,
  });
}

/** A password check that counts: refused while this address waits, slowed while many have failed. */
export async function checkPassword(c: Context, password: string): Promise<{ ok: true } | { ok: false; error: string; status: 401 | 429 }> {
  const ip = clientIp(c);
  const device = knownDevice(c);
  if (device) {
    const d = devices()[device];
    if (passwordMatches(password)) {
      saveDevice(device, { ...d, fails: 0, until: 0 });
      return { ok: true };
    }
    const fails = d.fails + 1;
    saveDevice(device, { ...d, fails, until: fails >= 5 ? Date.now() + Math.min(15 * 60_000, 2 ** (fails - 5) * 30_000) : 0 });
    recentFails.push(Date.now());
    recordAudit('?', 'auth.failed', '', ip);
    return { ok: false, status: 401, error: 'Wrong password.' };
  }
  const key = attemptKey(ip);
  const early = attempts.get(key);
  if (early && Date.now() < early.until) {
    return { ok: false, status: 429, error: `Too many attempts. Try again in ${Math.ceil((early.until - Date.now()) / 1000)} seconds.` };
  }
  const mine = waitingFrom.get(key) ?? 0;
  if (waiting >= MAX_WAITING || mine >= MAX_WAITING_EACH) return { ok: false, status: 429, error: 'Too many sign-in attempts at once. Try again in a minute.' };
  waiting++;
  waitingFrom.set(key, mine + 1);
  const turn = line.then(async () => {
    recentFails = recentFails.filter((t) => Date.now() - t < SLOW_WINDOW);
    if (recentFails.length) await new Promise((r) => setTimeout(r, Math.min(5000, recentFails.length * 250)));
    const a = attempts.get(key) ?? { fails: 0, until: 0 };
    if (Date.now() < a.until) {
      return { ok: false as const, status: 429 as const, error: `Too many attempts. Try again in ${Math.ceil((a.until - Date.now()) / 1000)} seconds.` };
    }
    if (!passwordMatches(password)) {
      a.fails++;
      if (a.fails >= 5) a.until = Date.now() + Math.min(15 * 60_000, 2 ** (a.fails - 5) * 30_000);
      remember(key, a);
      recentFails.push(Date.now());
      recordAudit('?', 'auth.failed', '', ip);
      return { ok: false as const, status: 401 as const, error: 'Wrong password.' };
    }
    attempts.delete(key);
    return { ok: true as const };
  });
  line = turn.catch(() => {});
  try {
    return await turn;
  } finally {
    waiting--;
    const left = (waitingFrom.get(key) ?? 1) - 1;
    if (left > 0) waitingFrom.set(key, left);
    else waitingFrom.delete(key);
  }
}

/** For tests: forget every count and the line. */
export function resetAttemptsForTests(): void {
  attempts.clear();
  recentFails = [];
  line = Promise.resolve();
  waiting = 0;
  waitingFrom.clear();
}

export async function login(c: Context, password: string): Promise<{ ok: true } | { ok: false; error: string; status: 401 | 429 }> {
  const r = await checkPassword(c, password);
  if (r.ok) {
    // The session cookie first: a client that reads only the first one still signs in.
    startSession(c, 'admin');
    rememberDevice(c);
  }
  return r;
}

/** Sign someone in: a random token in an HttpOnly cookie, stored hashed. */
export function startSession(c: Context, user: string): void {
  const token = randomBytes(32).toString('base64url');
  const all = sessions();
  all[sha(token)] = { user, expires: Date.now() + SESSION_DAYS * 86_400_000 };
  kvSet('sessions', all);
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    // Lax, so the cookie arrives on the redirect back from an OIDC provider.
    // Changes still need the X-Patchboard header, which no other site can send.
    sameSite: config.auth.mode === 'oidc' ? 'Lax' : 'Strict',
    secure: c.req.url.startsWith('https:') || c.req.header('x-forwarded-proto') === 'https',
    path: '/',
    maxAge: SESSION_DAYS * 86_400,
  });
  recordAudit(user, 'auth.signin', '', clientIp(c));
}

export function logout(c: Context): void {
  const token = getCookie(c, COOKIE);
  if (token) {
    const all = sessions();
    delete all[sha(token)];
    kvSet('sessions', all);
  }
  deleteCookie(c, COOKIE, { path: '/' });
  recheckLines();
}

/**
 * The signed-in user, or null. A household device is signed in by its link,
 * in every mode; otherwise in 'none' mode everyone is "local".
 */
/** This browser holds a live sign-in session (password or OIDC). */
export function hasSession(c: Context): boolean {
  const token = getCookie(c, COOKIE);
  return !!token && !!sessions()[sha(token)];
}

export function currentUser(c: Context): string | null {
  const device = householdOf(c);
  if (device) return `household: ${device.name}`;
  return signedIn(c);
}

/**
 * Who a request already under way counts as now: a household device by its
 * id, "signed in", or null. Looked up fresh each time, unlike householdOf,
 * which keeps one answer for the whole request.
 */
export function accessNow(c: Context): string | null {
  const id = deviceIdNow(c);
  if (id) return `household ${id}`;
  return signedIn(c) === null ? null : 'signed in';
}

function signedIn(c: Context): string | null {
  if (config.auth.mode === 'none') return 'local';
  if (config.auth.mode === 'forward') {
    const v = c.req.header(config.auth.userHeader);
    return v && v.length <= 200 ? v : null;
  }
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  return sessions()[sha(token)]?.user ?? null;
}

/** Routes that work without signing in. */
const OPEN = new Set(['/api/session', '/api/login', '/api/logout', '/api/oidc/login', '/api/oidc/callback']);

export function requireAuth(): MiddlewareHandler {
  return async (c, next) => {
    // The read-only API takes a key from Settings, whatever sign-in is set to.
    // A key opens nothing else.
    if (/^\/api\/v1(\/|$)/.test(c.req.path)) {
      const given = c.req.header('authorization')?.replace(/^Bearer\s+/i, '');
      if (looksLikeKey(given)) return checkKey(given) ? next() : c.json({ error: "That API key isn't valid. Make one in Settings, Connections, Sign-in and keys." }, 401);
    }
    if (config.auth.mode === 'none' || OPEN.has(c.req.path)) return next();
    // Webhooks (Diun) can't sign in; they carry HOOK_TOKEN instead.
    if (c.req.path.startsWith('/api/hooks/')) {
      const given = c.req.header('authorization')?.replace(/^Bearer\s+/i, '') ?? c.req.query('token') ?? '';
      const want = config.auth.hookToken ?? '';
      const hook = c.req.path.slice('/api/hooks/'.length);
      if (want && given.length === want.length && timingSafeEqual(Buffer.from(given), Buffer.from(want))) {
        if (hookTurnedAway()) kvSet('hook-turned-away', null);
        return next();
      }
      kvSet('hook-turned-away', { hook, at: Date.now(), token: given ? 'wrong' : 'missing' } satisfies HookTurnedAway);
      return c.json({ error: 'Webhooks need HOOK_TOKEN when sign-in is on' }, 401);
    }
    if (!currentUser(c)) return c.json({ error: 'Sign in required', auth: config.auth.mode }, 401);
    await next();
  };
}

/** Changes that read-only mode still allows: marking articles read, signing in and out, inbound webhooks, MCP's read-only questions. */
const READ_ONLY_ALLOWED = new Set(['/api/feeds/read', '/api/login', '/api/logout', '/api/v1/mcp']);

/**
 * Taking a household device's access away is the one change to the setup that
 * read-only mode allows, so a lost tablet doesn't wait for a restart. It takes
 * a sign-in: without one, anybody who can open the page could do it.
 */
const removesDevice = (c: Context) => config.auth.mode !== 'none' && c.req.method === 'DELETE' && /^\/api\/household\/[\w-]+$/.test(c.req.path);

export function readOnlyGuard(): MiddlewareHandler {
  return async (c, next) => {
    if (!config.readOnly || c.req.method === 'GET' || c.req.method === 'HEAD') return next();
    if (READ_ONLY_ALLOWED.has(c.req.path) || c.req.path.startsWith('/api/hooks/') || removesDevice(c)) return next();
    return c.json({ error: 'Patchboard is in read-only mode (READ_ONLY=1)' }, 403);
  };
}
