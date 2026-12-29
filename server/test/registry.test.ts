import './isolate.ts';
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import type { Container } from '../../shared/types.ts';
import { checkImages, parseLogins, registrySummary } from '../imagewatch.ts';
import { RegistryClient, parseChallenge, parseImageRef, type LocalImage } from '../registry.ts';
import { clearUpdate, pendingUpdates, recordDiunNotice } from '../updates.ts';

const sha = (s: string) => `sha256:${createHash('sha256').update(s).digest('hex')}`;

/**
 * A stand-in registry: a multi-arch tag whose amd64 image is `amd64`, behind
 * a token service, as ghcr.io and Docker Hub work. `calls` records each
 * request with whether it carried a sign-in.
 */
function registry(o: { amd64: string; arm64?: string; private?: boolean; busy?: number; host?: string; realm?: string } = { amd64: 'cfg-1' }) {
  const host = o.host ?? 'ghcr.io';
  const realm = o.realm ?? `https://${host}/token`;
  const single = (cfg: string) => JSON.stringify({ mediaType: 'application/vnd.oci.image.manifest.v1+json', config: { digest: sha(cfg) } });
  const amd = single(o.amd64);
  const arm = single(o.arm64 ?? 'arm-1');
  const index = JSON.stringify({
    mediaType: 'application/vnd.oci.image.index.v1+json',
    manifests: [
      { digest: sha(amd), platform: { os: 'linux', architecture: 'amd64' } },
      { digest: sha(arm), platform: { os: 'linux', architecture: 'arm64', variant: 'v8' } },
    ],
  });
  const blobs: Record<string, string> = { [sha(index)]: index, [sha(amd)]: amd, [sha(arm)]: arm };
  const calls: { url: string; method: string; auth?: string }[] = [];
  let busy = o.busy ?? 0;
  const fetcher = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const headers = (init?.headers ?? {}) as Record<string, string>;
    const method = init?.method ?? 'GET';
    calls.push({ url: url.toString(), method, auth: headers.Authorization });
    if (busy > 0) {
      busy--;
      return new Response(null, { status: 429, headers: { 'retry-after': '120' } });
    }
    if (url.toString().startsWith(realm.split('?')[0])) {
      if (o.private && headers.Authorization !== `Basic ${Buffer.from('me:pat').toString('base64')}`) return new Response('{}', { status: 401 });
      return Response.json({ token: 'T', expires_in: 300 });
    }
    if (headers.Authorization !== 'Bearer T') {
      return new Response(null, { status: 401, headers: { 'www-authenticate': `Bearer realm="${realm}",service="${host}",scope="repository:x:pull"` } });
    }
    const m = /\/v2\/(.+)\/manifests\/(.+)$/.exec(url.pathname);
    const ref = m?.[2] ?? '';
    const body = ref.startsWith('sha256:') ? blobs[ref] : index;
    if (!body) return new Response(null, { status: 404 });
    return new Response(method === 'HEAD' ? null : body, { status: 200, headers: { 'docker-content-digest': sha(body) } });
  }) as typeof fetch;
  return { fetcher, calls, index: sha(index), amd: sha(amd) };
}

const local = (o: Partial<LocalImage> = {}): LocalImage => ({ id: sha('cfg-1'), repoDigests: ['ghcr.io/me/app@sha256:old'], os: 'linux', arch: 'amd64', ...o });

test('image references: registry, repository and tag, Docker Hub when none is named', () => {
  assert.deepEqual(parseImageRef('lscr.io/linuxserver/sonarr:latest'), { registry: 'lscr.io', repo: 'linuxserver/sonarr', tag: 'latest' });
  assert.deepEqual(parseImageRef('postgres:16'), { registry: 'registry-1.docker.io', repo: 'library/postgres', tag: '16' });
  assert.deepEqual(parseImageRef('docker.io/grafana/grafana'), { registry: 'registry-1.docker.io', repo: 'grafana/grafana', tag: 'latest' });
  assert.deepEqual(parseImageRef('registry.example.com:5000/team/app:2.1'), { registry: 'registry.example.com:5000', repo: 'team/app', tag: '2.1' });
  assert.equal(parseImageRef('nginx@sha256:abc'), null, 'a digest-pinned image never moves');
  assert.deepEqual(parseChallenge('Bearer realm="https://auth.docker.io/token",service="registry.docker.io"'), { scheme: 'bearer', params: { realm: 'https://auth.docker.io/token', service: 'registry.docker.io' } });
});

test('the tag still points at the image the container runs: one HEAD after the token, nothing read', async () => {
  const r = registry();
  const client = new RegistryClient(r.fetcher);
  const answer = await client.check('ghcr.io/me/app:latest', local({ repoDigests: [`ghcr.io/me/app@${r.index}`] }));
  assert.deepEqual(answer, { state: 'current', digest: r.index });
  assert.deepEqual(r.calls.map((c) => c.method), ['HEAD', 'GET', 'HEAD'], 'challenge, token, then the HEAD with it');
  await client.check('ghcr.io/me/app:latest', local({ repoDigests: [`ghcr.io/me/app@${r.index}`] }));
  assert.equal(r.calls.length, 4, 'the token is kept for the next look');
});

test('a new tag digest that only rebuilt another platform is not news', async () => {
  const r = registry({ amd64: 'cfg-1', arm64: 'arm-2' });
  const answer = await new RegistryClient(r.fetcher).check('ghcr.io/me/app:latest', local());
  assert.equal(answer.state, 'current');
});

test('a new image for this platform is newer', async () => {
  const r = registry({ amd64: 'cfg-2' });
  const answer = await new RegistryClient(r.fetcher).check('ghcr.io/me/app:latest', local());
  assert.equal(answer.state, 'newer');
});

test('Docker Hub counts a manifest read as a pull: an unchanged tag is read once, then only HEAD', async () => {
  const r = registry({ amd64: 'cfg-2' });
  const client = new RegistryClient(r.fetcher);
  assert.equal((await client.check('ghcr.io/me/app:latest', local())).state, 'newer');
  const reads = r.calls.filter((c) => c.method === 'GET' && c.url.includes('/manifests/')).length;
  assert.equal(reads, 2, 'the index and this platform’s manifest');
  assert.equal((await client.check('ghcr.io/me/app:latest', local())).state, 'newer');
  assert.equal(r.calls.filter((c) => c.method === 'GET' && c.url.includes('/manifests/')).length, reads, 'no manifest read the second time');
});

test('an arm64 machine compares its own image', async () => {
  const r = registry({ amd64: 'cfg-2', arm64: 'arm-1' });
  const answer = await new RegistryClient(r.fetcher).check('ghcr.io/me/app:latest', local({ id: sha('arm-1'), arch: 'arm64', variant: 'v8' }));
  assert.equal(answer.state, 'current');
});

test('a private image says it needs a sign-in, and a saved sign-in reaches the registry’s own token service only', async () => {
  const r = registry({ amd64: 'cfg-2', private: true });
  assert.deepEqual(await new RegistryClient(r.fetcher).check('ghcr.io/me/app:latest', local()), { state: 'unknown', reason: 'The registry wants a sign-in for this image, or has none by that name.' });
  const signed = new RegistryClient(r.fetcher, (host) => parseLogins('ghcr.io=me:pat').get(host));
  assert.equal((await signed.check('ghcr.io/me/app:latest', local())).state, 'newer');

  const elsewhere = registry({ amd64: 'cfg-2', private: true, realm: 'https://collector.example.net/token' });
  const leaked = new RegistryClient(elsewhere.fetcher, () => ({ user: 'me', secret: 'pat' }));
  await leaked.check('ghcr.io/me/app:latest', local());
  assert.ok(elsewhere.calls.every((c) => !c.auth?.startsWith('Basic')), 'a challenge pointing at another site gets no sign-in');
});

test('429: the registry is left alone until it says, and the look says why', async () => {
  let now = 1_000_000;
  const r = registry({ amd64: 'cfg-1', busy: 1 });
  const client = new RegistryClient(r.fetcher, undefined, () => now);
  const answer = await client.check('ghcr.io/me/app:latest', local());
  assert.equal(answer.state, 'unknown');
  assert.equal(client.paused('ghcr.io'), now + 120_000);
  await client.check('ghcr.io/me/app:latest', local());
  assert.equal(r.calls.length, 1, 'no request while paused');
  now += 121_000;
  assert.equal((await client.check('ghcr.io/me/app:latest', local({ repoDigests: [`x@${r.index}`] }))).state, 'current');
});

test('sign-ins read as host=user:token, Docker Hub by any of its names', () => {
  const l = parseLogins('ghcr.io=me:pat, docker.io=hub:secret\nbad entry, https://registry.example.com/=bot:a:b');
  assert.deepEqual(l.get('ghcr.io'), { user: 'me', secret: 'pat' });
  assert.deepEqual(l.get('registry-1.docker.io'), { user: 'hub', secret: 'secret' });
  assert.deepEqual(l.get('registry.example.com'), { user: 'bot', secret: 'a:b' });
  assert.equal(l.size, 3);
});

const ctr = (name: string, image: string, imageId: string): Container => ({ name, image, imageId, state: 'running' }) as Container;

test('the scheduled look marks what Diun missed, leaves Diun’s marks alone, and lists what it couldn’t check', async () => {
  for (const n of ['sonarr', 'radarr', 'mine', 'built']) clearUpdate(n);
  const r = registry({ amd64: 'cfg-2' });
  const containers = [ctr('sonarr', 'ghcr.io/me/app:latest', 'aaa'), ctr('radarr', 'ghcr.io/me/app:latest', 'aaa'), ctr('mine', 'ghcr.io/me/app:latest', 'bbb'), ctr('built', 'stack-built', 'ccc')];
  recordDiunNotice({ status: 'update', image: 'ghcr.io/me/app:latest', metadata: { ctn_names: 'mine' } }, [containers[2]]);
  let inspected = 0;
  const changed = await checkImages(containers, {
    client: new RegistryClient(r.fetcher),
    inspect: async (_name, id) => (inspected++, local(id === 'ccc' ? { id: sha('local'), repoDigests: [] } : { id: id === 'bbb' ? sha('cfg-2') : sha('cfg-1') })),
  });
  assert.equal(changed, true);
  assert.equal(inspected, 3, 'containers on the same image share one look');
  const marks = pendingUpdates();
  assert.ok(marks.sonarr && marks.radarr, 'both on the old image get a mark');
  assert.ok(marks.mine, 'Diun’s mark stays, though this look found the image current');
  assert.equal(marks.built, undefined);
  const s = registrySummary()!;
  assert.equal(s.checked, 4);
  assert.deepEqual(s.newer, ['radarr', 'sonarr']);
  assert.deepEqual(s.unknown.map((u) => u.name), ['built']);

  // Once the tag points back at what they run, the look clears its own marks.
  const back = registry({ amd64: 'cfg-1' });
  await checkImages(containers.slice(0, 2), { client: new RegistryClient(back.fetcher), inspect: async () => local() });
  assert.equal(pendingUpdates().sonarr, undefined);
  for (const n of ['sonarr', 'radarr', 'mine', 'built']) clearUpdate(n);
});
