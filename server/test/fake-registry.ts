// A container registry small enough to read: tags, manifests and configs in
// memory, over HTTP, with every write in order. For the publishing tests.
import { createHash } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Registry } from '../../scripts/registry.ts';

const sha = (s: string) => `sha256:${createHash('sha256').update(s).digest('hex')}`;
const INDEX = 'application/vnd.oci.image.index.v1+json';
const IMAGE = 'application/vnd.oci.image.manifest.v1+json';

export interface FakeRegistry {
  /** The image name to give Registry. */
  name: string;
  tags: Map<string, string>;
  manifests: Map<string, { type: string; raw: string }>;
  /** Tags written, in order. */
  writes: string[];
  /** Answer this request with this status instead. */
  fail: (method: string, path: string) => number | undefined;
  /** Add an image without a tag and return its digest. */
  add(version: string, revision: string, platforms?: string[], salt?: string): string;
  close(): void;
}

export async function fakeRegistry(): Promise<FakeRegistry> {
  Registry.pause = 1;
  const blobs = new Map<string, string>();
  const reg: FakeRegistry = {
    name: '',
    tags: new Map(),
    manifests: new Map(),
    writes: [],
    fail: () => undefined,
    add(version, revision, platforms = ['linux/amd64', 'linux/arm64'], salt = '') {
      const put = (type: string, o: object) => {
        const raw = JSON.stringify({ mediaType: type, ...o });
        reg.manifests.set(sha(raw), { type, raw });
        return sha(raw);
      };
      const parts = platforms.map((p) => {
        const config = JSON.stringify({ p, salt, config: { Labels: { 'org.opencontainers.image.version': version, 'org.opencontainers.image.revision': revision } } });
        blobs.set(sha(config), config);
        const [os, architecture] = p.split('/');
        return { digest: put(IMAGE, { config: { digest: sha(config) } }), platform: { os, architecture } };
      });
      const about = { digest: put(IMAGE, { config: { digest: sha('{}') }, about: parts }), platform: { os: 'unknown', architecture: 'unknown' } };
      return put(INDEX, { manifests: [...parts, about] });
    },
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url!, 'http://registry');
    const answer = (status: number, body = '', headers = {}) => res.writeHead(status, headers).end(body);
    if (url.pathname === '/token') return answer(200, JSON.stringify({ token: `for ${url.searchParams.get('scope')}` }));
    const forced = reg.fail(req.method!, url.pathname);
    if (forced) return answer(forced, 'refused');
    // A write takes a token that says push, as a real one does.
    const scope = `repository:owner/name:${req.method === 'PUT' ? 'pull,push' : 'pull'}`;
    if (req.headers.authorization !== `Bearer for ${scope}`) return answer(401, '', { 'WWW-Authenticate': `Bearer realm="http://${req.headers.host}/token",service="fake"` });
    if (url.pathname === '/v2/owner/name/tags/list') {
      // A page at a time, two to a page, as a real one may.
      const rest = [...reg.tags.keys()].sort().filter((t) => t > (url.searchParams.get('last') ?? ''));
      return answer(200, JSON.stringify({ tags: rest.slice(0, 2) }), rest.length > 2 ? { Link: '</v2/owner/name/tags/list?last=x>; rel="next"' } : {});
    }
    const [, kind, ref] = /^\/v2\/owner\/name\/(manifests|blobs)\/(.+)$/.exec(url.pathname) ?? [];
    if (kind === 'blobs') return blobs.has(ref) ? answer(200, blobs.get(ref)) : answer(404);
    if (req.method === 'PUT') {
      let raw = '';
      req.on('data', (d) => (raw += d)).on('end', () => {
        reg.manifests.set(sha(raw), { type: req.headers['content-type']!, raw });
        reg.tags.set(ref, sha(raw));
        reg.writes.push(ref);
        answer(201);
      });
      return;
    }
    const m = reg.manifests.get(reg.tags.get(ref) ?? ref);
    return m ? answer(200, m.raw, { 'Content-Type': m.type }) : answer(404);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  reg.name = `127.0.0.1:${(server.address() as AddressInfo).port}/owner/name`;
  return reg;
}
