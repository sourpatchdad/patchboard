// What Settings shows under Security: how this server is set up, from what
// Patchboard can tell for sure. It reads settings and its own process, never
// guesses at the network, and names environment variables without their
// values. GET /api/security serves it, to a full session only: a household
// device is turned away like any other route it isn't given.

import { authLocked, config, envHas } from './config.ts';
import { openToInternetAt, unnamedProxySeenAt } from './security.ts';
import { keyFileKept } from './vault.ts';

/** Variables that decide who gets in and what they can do, in the order Settings lists them. */
const DECIDING = ['AUTH', 'PATCHBOARD_PASSWORD', 'TRUSTED_USER_HEADER', 'OIDC_ISSUER', 'ALLOWED_HOSTS', 'TRUSTED_PROXIES', 'READ_ONLY', 'DOCKER_HOST', 'DOCKER_HOSTS', 'PATCHBOARD_SECRET_KEY', 'CHANGE_SECRET_KEY'];

export interface Posture {
  signIn: 'none' | 'password' | 'forward' | 'oidc';
  /** The OIDC provider's name, as Settings and the sign-in page show it. */
  provider?: string;
  /** Sign-in is set in the environment, so Settings can't change it. */
  signInFromEnv: boolean;
  readOnly: boolean;
  /** How Patchboard reaches Docker: its socket, an address in DOCKER_HOST, or not at all right now. */
  docker: 'socket' | 'address' | 'unreached';
  /** Other Docker hosts in DOCKER_HOSTS. */
  moreHosts: number;
  /** Whether the process runs as root, where the system says. */
  root: boolean | null;
  /** Where the key that encrypts saved keys comes from. */
  keys: 'file' | 'environment';
  /** Which of DECIDING are set in the environment. Names only. */
  fromEnv: string[];
  /** Sign-in is off and someone reached Patchboard from a public address in the last day. */
  openToInternet: boolean;
  /**
   * Sign-in is on, a proxy forwarded requests in the last day, and
   * TRUSTED_PROXIES doesn't name it, so sign-in attempts count per proxy.
   */
  proxyUnnamed: boolean;
  /** PATCHBOARD_SECRET_KEY is set but opens nothing saved, so secret.key is still in use. */
  keyNotUsed: boolean;
}

export interface PostureInput {
  mode: Posture['signIn'];
  provider?: string;
  locked: boolean;
  readOnly: boolean;
  demo: boolean;
  dockerHost?: string;
  dockerReached: boolean;
  moreHosts: number;
  uid: number | null;
  has: (name: string) => boolean;
  openAt: number;
  /** When a proxy TRUSTED_PROXIES doesn't name last forwarded a request, or 0. */
  proxyAt: number;
  proxiesNamed: boolean;
  keyFileKept?: boolean;
  now: number;
}

export function posture(i: PostureInput): Posture {
  return {
    signIn: i.mode,
    provider: i.mode === 'oidc' ? i.provider : undefined,
    signInFromEnv: i.locked,
    readOnly: i.readOnly,
    docker: !i.dockerReached ? 'unreached' : i.dockerHost && /^tcp:\/\//.test(i.dockerHost) ? 'address' : 'socket',
    moreHosts: i.moreHosts,
    root: i.uid === null ? null : i.uid === 0,
    keys: i.has('PATCHBOARD_SECRET_KEY') && !i.keyFileKept ? 'environment' : 'file',
    fromEnv: DECIDING.filter(i.has),
    openToInternet: i.mode === 'none' && !i.demo && i.openAt > 0 && i.now - i.openAt < 24 * 3_600_000,
    proxyUnnamed: i.mode === 'password' && !i.demo && !i.proxiesNamed && i.proxyAt > 0 && i.now - i.proxyAt < 24 * 3_600_000,
    keyNotUsed: !!i.keyFileKept,
  };
}

/** This server's posture. dockerReached comes from the hub's last look. */
export function currentPosture(dockerReached: boolean): Posture {
  return posture({
    mode: config.auth.mode,
    provider: config.auth.oidc.name,
    locked: authLocked(),
    readOnly: config.readOnly,
    demo: config.demo,
    dockerHost: config.dockerHost,
    dockerReached,
    moreHosts: config.dockerHosts.length,
    uid: typeof process.getuid === 'function' ? process.getuid() : null,
    has: envHas,
    openAt: openToInternetAt(),
    proxyAt: unnamedProxySeenAt(),
    proxiesNamed: config.auth.trustedProxies.length > 0,
    keyFileKept: keyFileKept(),
    now: Date.now(),
  });
}
