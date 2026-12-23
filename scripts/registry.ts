// The few things the image workflows ask a container registry: what a tag
// points at, what an image says about itself, and pointing a tag at an image
// that is already there. A tag moves by sending the same manifest again, byte
// for byte, so every tag of a release serves one digest. Anything but a clear
// answer is an error: "not found" is the only failure read as "not there".

import { createHash } from 'node:crypto';

const INDEX = ['application/vnd.oci.image.index.v1+json', 'application/vnd.docker.distribution.manifest.list.v2+json'];
const IMAGE = ['application/vnd.oci.image.manifest.v1+json', 'application/vnd.docker.distribution.manifest.v2+json'];
export const PLATFORMS = ['linux/amd64', 'linux/arm64'];

interface Part { digest: string; platform?: { os: string; architecture: string } }
export interface Manifest { digest: string; type: string; raw: string; parts: Part[]; config?: string }
/** What an image index holds, by platform: the labels of each. */
export interface Described { digest: string; platforms: Record<string, Record<string, string>> }

/** A question asked up to three times while the answer is "not now": 429, 5xx, or none at all. Everything asked here can be asked twice. */
export async function patiently(send: () => Promise<Response>): Promise<Response> {
  for (let left = 2; ; left--) {
    const res = await send().catch((e: Error) => e);
    const busy = res instanceof Error || res.status === 429 || res.status >= 500;
    if (!busy || !left) {
      if (res instanceof Error) throw res;
      return res;
    }
    const asked = res instanceof Error ? 0 : Number(res.headers.get('retry-after')) * 1000 || 0;
    await new Promise((r) => setTimeout(r, Math.min(30_000, Math.max(asked, Registry.pause * (3 - left)))));
  }
}

export class Registry {
  /** Milliseconds before the second try. */
  static pause = 2000;
  base: string;
  repo: string;
  auth: string;
  tokens = new Map<string, string>();

  /** `image` as Docker writes it: ghcr.io/owner/name. A registry on this machine is spoken to without TLS. */
  constructor(image: string, user = process.env.REGISTRY_USER ?? '', password = process.env.REGISTRY_TOKEN ?? '') {
    const at = image.indexOf('/');
    const host = image.slice(0, at);
    this.base = `${/^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? 'http' : 'https'}://${host}`;
    this.repo = image.slice(at + 1).toLowerCase();
    this.auth = password ? `Basic ${Buffer.from(`${user || 'token'}:${password}`).toString('base64')}` : '';
  }

  async ask(path: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<Response> {
    const scope = `repository:${this.repo}:${init.method === 'PUT' ? 'pull,push' : 'pull'}`;
    const send = () => {
      const token = this.tokens.get(scope);
      return patiently(() => fetch(`${this.base}/v2/${this.repo}/${path}`, { ...init, headers: { ...init.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, signal: AbortSignal.timeout(30_000) }));
    };
    const res = await send();
    const wants = /^Bearer realm="([^"]+)"(?:,service="([^"]+)")?/i.exec(res.headers.get('www-authenticate') ?? '');
    if (res.status !== 401 || !wants) return res;
    const url = new URL(wants[1]);
    if (wants[2]) url.searchParams.set('service', wants[2]);
    url.searchParams.set('scope', scope);
    const got = await patiently(() => fetch(url, { headers: this.auth ? { Authorization: this.auth } : {}, signal: AbortSignal.timeout(30_000) }));
    if (!got.ok) throw new Error(`The registry gave no token for ${scope}: HTTP ${got.status}`);
    const body = (await got.json()) as { token?: string; access_token?: string };
    this.tokens.set(scope, body.token ?? body.access_token ?? '');
    return send();
  }

  /** Every tag there is. */
  async tags(): Promise<string[]> {
    const all: string[] = [];
    for (let last = ''; ; ) {
      const res = await this.ask(`tags/list?n=1000${last ? `&last=${encodeURIComponent(last)}` : ''}`);
      if (!res.ok) throw new Error(`Listing the registry's tags: HTTP ${res.status}`);
      const batch = ((await res.json()) as { tags: string[] | null }).tags ?? [];
      all.push(...batch);
      if (!batch.length || !/rel="?next/.test(res.headers.get('link') ?? '')) return all;
      last = batch.at(-1)!;
    }
  }

  /** The manifest behind a tag or digest, or null when the registry says there is none. */
  async manifest(ref: string): Promise<Manifest | null> {
    const res = await this.ask(`manifests/${ref}`, { headers: { Accept: [...INDEX, ...IMAGE].join(', ') } });
    if (res.status === 404) return null;
    const raw = await res.text();
    if (!res.ok) throw new Error(`Reading ${ref} from the registry: HTTP ${res.status}`);
    const digest = `sha256:${createHash('sha256').update(raw).digest('hex')}`;
    if (ref.startsWith('sha256:') && ref !== digest) throw new Error(`The registry sent something else for ${ref}.`);
    const m = JSON.parse(raw) as { mediaType?: string; manifests?: Part[]; config?: { digest: string } };
    const type = m.mediaType ?? res.headers.get('content-type')?.split(';')[0] ?? '';
    if (![...INDEX, ...IMAGE].includes(type)) throw new Error(`${ref} is not an image (${type || 'no type'}).`);
    return { digest, type, raw, parts: m.manifests ?? [], config: m.config?.digest };
  }

  /** An image index's platforms and their labels. Null when there is no such tag. */
  async describe(ref: string): Promise<Described | null> {
    const top = await this.manifest(ref);
    if (!top) return null;
    const platforms: Described['platforms'] = {};
    for (const p of top.parts) {
      if (!p.platform || p.platform.os === 'unknown') continue;
      const name = `${p.platform.os}/${p.platform.architecture}`;
      const image = await this.manifest(p.digest);
      if (!image?.config) throw new Error(`${ref}: its ${name} image is missing.`);
      const res = await this.ask(`blobs/${image.config}`);
      if (!res.ok) throw new Error(`Reading the ${name} image of ${ref}: HTTP ${res.status}`);
      platforms[name] = ((await res.json()) as { config?: { Labels?: Record<string, string> } }).config?.Labels ?? {};
    }
    return { digest: top.digest, platforms };
  }

  /** Point a tag at an image that is already here, and read it back. */
  async tag(digest: string, tag: string): Promise<void> {
    const m = await this.manifest(digest);
    if (!m) throw new Error(`${digest} is not in the registry. Run every job again to build it.`);
    const res = await this.ask(`manifests/${tag}`, { method: 'PUT', headers: { 'Content-Type': m.type }, body: m.raw });
    if (!res.ok) throw new Error(`Pointing ${tag} at ${digest}: HTTP ${res.status}`);
    const now = (await this.manifest(tag))?.digest;
    if (now !== digest) throw new Error(`${tag} reads ${now ?? 'nothing'} after pointing it at ${digest}.`);
  }
}

/** Refuse an image that lacks a platform, or whose labels don't say what they should. */
export function mustBe(image: Described | null, name: string, labels: Record<string, string>): Described {
  if (!image) throw new Error(`${name} is not in the registry.`);
  const has = Object.keys(image.platforms).sort();
  if (has.join() !== PLATFORMS.join()) throw new Error(`${name} holds ${has.join(', ') || 'no platforms'}; it needs ${PLATFORMS.join(' and ')}.`);
  for (const [platform, says] of Object.entries(image.platforms)) {
    for (const [k, v] of Object.entries(labels)) {
      const is = says[`org.opencontainers.image.${k}`];
      if (is !== v) throw new Error(`${name} for ${platform} says ${k} ${is ?? 'nothing'}; expected ${v}.`);
    }
  }
  return image;
}
