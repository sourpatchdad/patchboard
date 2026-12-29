import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';
import { github, inventory, KEEP, readParts, removeAll, tagsOf, type Version } from '../../scripts/prune-images.ts';
import { Registry } from '../../scripts/registry.ts';
import { fakeRegistry } from './fake-registry.ts';

// What the cleanup keeps, that doubt keeps everything, and that only a
// person who asks for a removal gets one.

const DAY = 86_400_000;
const NOW = Date.parse('2026-12-23T12:00:00Z');
/** A package: each image holds two platforms and two attestations of its own. */
function pack() {
  const versions: Version[] = [];
  const parts = new Map<string, string[]>();
  const add = (tags: string[], daysAgo: number, held?: string[]) => {
    const name = `sha256:${String(versions.length).padStart(64, '0')}`;
    versions.push({ id: versions.length + 1, name, created_at: new Date(NOW - daysAgo * DAY).toISOString(), metadata: { container: { tags } } });
    if (tags.length) parts.set(name, held ?? Array.from({ length: 4 }, () => add([], daysAgo)));
    return name;
  };
  return { versions, parts, add, plan: () => inventory(versions, parts, NOW) };
}
const names = (list: { name: string }[]) => new Set(list.map((v) => v.name));
const hex = (n: number) => n.toString(16).padStart(7, '0');

test('releases, edge and dev stay whatever their age, full and slim alike, with the newest ten builds of each branch', () => {
  const p = pack();
  const forever = [
    p.add(['1.0.0', '1.0'], 900), p.add(['1.0.0-slim', '1.0-slim'], 900),
    p.add(['1.35.0', '1.35', '1', 'latest'], 60), p.add(['1.35.0-slim', '1.35-slim', '1-slim', 'latest-slim'], 60),
    p.add(['1.36.0-rc.1'], 400), p.add(['edge', `edge-${hex(99)}`], 60), p.add(['dev', `dev-${hex(99)}`], 60), p.add(['someone-named-this'], 700),
  ];
  // Quiet for months: age alone never empties the list.
  const dev = Array.from({ length: 13 }, (_, i) => p.add([`dev-${hex(i)}`], 100 + i));
  const edge = Array.from({ length: 4 }, (_, i) => p.add([`edge-${hex(i)}`], 200 + i));
  const i = p.plan();
  const going = names(i.going.map((g) => g.version));
  for (const d of [...forever, ...dev.slice(0, KEEP), ...edge]) for (const x of [d, ...p.parts.get(d)!]) assert.ok(!going.has(x), x);
  assert.deepEqual(going, new Set(dev.slice(KEEP).flatMap((d) => [d, ...p.parts.get(d)!])));
  const listed = [...i.releases, ...i.following, ...i.perCommit, ...i.other, ...i.pieces, ...i.young, ...i.going.map((g) => g.version)];
  assert.equal(names(listed).size, p.versions.length, 'every version is accounted for');
  assert.equal(listed.length, p.versions.length, 'once');
});

test('a piece shared with a kept image stays, a loose one goes after a day', () => {
  const p = pack();
  const latest = p.add(['latest'], 1);
  const shared = p.parts.get(latest)![0];
  for (let i = 0; i < KEEP; i++) p.add([`dev-${hex(i)}`], i);
  p.add([`dev-${hex(50)}`], 50, [shared]);
  const [old, young] = [p.add([], 2), p.add([], 0.5)];
  const i = p.plan();
  const going = names(i.going.map((g) => g.version));
  assert.ok(!going.has(shared) && going.has(old) && !going.has(young));
  assert.deepEqual(names(i.young), new Set([young]));
  // A release under way holds a platform an older build made first.
  const q = pack();
  q.add(['latest'], 1);
  const reused = q.add([], 40);
  q.parts.set(q.add([], 0.1), [reused]);
  assert.deepEqual(q.plan().going, []);
});

test('anything unread stops it before the first removal', async () => {
  const p = pack();
  const latest = p.add(['latest'], 1);
  p.parts.delete(latest);
  assert.throws(p.plan, /not known\. Nothing was removed/);
  const q = pack();
  q.add(['dev'], 1);
  assert.throws(q.plan, /lists no latest/, 'half a list, or another package');

  const reg = await fakeRegistry();
  try {
    const image = reg.add('1.0.0', 'a'.repeat(40));
    const v = (name: string): Version => ({ id: 1, name, created_at: '', metadata: { container: { tags: ['latest'] } } });
    const r = () => new Registry(reg.name, '', '');
    for (const t of ['1.0.0', '1.0', '1', 'latest', 'edge']) reg.tags.set(t, image);
    await assert.rejects(readParts([v(image)], r()), /has 1, 1\.0, 1\.0\.0, edge and the package's list doesn't\. Nothing/, 'an image missing from the list would lose its pieces');
    reg.tags = new Map([['latest', image]]);
    assert.equal((await readParts([v(image)], r())).get(image)!.length, 3);
    await assert.rejects(readParts([v(`sha256:${'0'.repeat(64)}`)], r()), /Nothing was removed/);
    reg.fail = () => 429;
    await assert.rejects(readParts([v(image)], r()), /HTTP 429/);
  } finally {
    reg.close();
  }
});

test('it removes only what the inventory listed, a tag before what it held, and stops when it is refused', async () => {
  const p = pack();
  p.add(['latest'], 1);
  for (let i = 0; i < KEEP + 2; i++) p.add([`dev-${hex(i)}`], i + 2);
  p.add([], 40);
  const { going } = p.plan();
  const all = new Set(going.map((g) => g.version.id));
  assert.equal(all.size, 11);
  const run = async (only: Set<number>, o: { most?: number; retagged?: number; refuse?: number } = {}): Promise<{ gone: number[]; end: unknown }> => {
    const gone: number[] = [];
    const api = {
      versions: async () => p.versions,
      one: async (id: number) => (gone.includes(id) ? null : { ...p.versions[id - 1], ...(id === o.retagged ? { metadata: { container: { tags: ['1.36.0'] } } } : {}) }),
      remove: async (id: number) => {
        if (gone.length === o.refuse) throw new Error('HTTP 403');
        gone.push(id);
      },
    };
    const end = await removeAll(going, p.parts, only, api, o.most, () => {}).catch((e: Error) => e.message);
    return { gone, end };
  };
  const full = await run(all);
  assert.deepEqual(new Set(full.gone), all);
  assert.ok(full.gone.slice(0, 2).every((id) => tagsOf(p.versions[id - 1]).length === 1), 'tags first');
  const inside = new Set(going.flatMap((g) => p.parts.get(g.version.name) ?? []));
  const loose = going.find((g) => !tagsOf(g.version).length && !inside.has(g.version.name))!.version.id;
  assert.equal((await run(new Set())).gone.length, 0, 'no inventory, no removal');
  assert.deepEqual((await run(new Set([loose]))).gone, [loose]);
  assert.ok(!(await run(all, { retagged: loose })).gone.includes(loose), 'named by a release in between');
  assert.equal((await run(all, { most: 3 })).gone.length, 3);
  // Tagged again by hand meanwhile, left out of the inventory, or past the limit: the image stays whole.
  const [first, second] = going.filter((g) => tagsOf(g.version).length).map((g) => g.version);
  const whole = (v: Version, gone: number[]) => [v.name, ...p.parts.get(v.name)!].every((n) => !gone.includes(p.versions.findIndex((x) => x.name === n) + 1));
  assert.ok(whole(first, (await run(all, { retagged: first.id })).gone));
  assert.ok(whole(second, (await run(new Set([...all].filter((id) => id !== second.id)))).gone));
  assert.ok(whole(second, (await run(all, { most: 1 })).gone));
  assert.deepEqual([(await run(all, { refuse: 4 })).gone.length, (await run(all, { refuse: 4 })).end], [4, 'HTTP 403']);
});

test("GitHub's list is read to its last page, and a removal it answers with 404 is not one", async () => {
  const seen: string[] = [];
  const api = http.createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    if (req.method === 'DELETE') return res.writeHead(req.url!.endsWith('/7') ? 204 : 404).end();
    const page = Number(new URL(req.url!, 'http://x').searchParams.get('page'));
    const of = (from: number, n: number) => JSON.stringify(Array.from({ length: n }, (_, i) => ({ id: from + i })));
    // A short page that isn't the last, as a list that changes meanwhile can have.
    res.writeHead(200, page < 3 ? { Link: '<x>; rel="next"' } : {}).end(page === 1 ? of(1, 99) : page === 2 ? of(99, 100) : of(199, 5));
  });
  await new Promise<void>((r) => api.listen(0, '127.0.0.1', r));
  try {
    const gh = github('o', 'p', 'synthetic', `http://127.0.0.1:${(api.address() as AddressInfo).port}`);
    assert.equal((await gh.versions()).length, 203);
    await gh.remove(7);
    await assert.rejects(gh.remove(8), /may not delete/);
    assert.equal(seen.at(-1), 'DELETE /users/o/packages/container/p/versions/8');
  } finally {
    api.closeAllConnections();
    api.close();
  }
});

type Workflow = { permissions: object; on: { workflow_dispatch: { inputs: { dry_run: { type: string; default: boolean } } } }; jobs: Record<string, { needs?: string; if?: string; permissions: Record<string, string>; steps: { run?: string }[] }> };
const at = new URL('../../.github/workflows/prune-images.yml', import.meta.url);
const w = parse(readFileSync(at, 'utf8')) as Workflow;

test('one workflow cleans up, it lists first, and only its last job may remove', () => {
  assert.deepEqual(w.permissions, {});
  assert.deepEqual(Object.keys(w.jobs), ['inventory', 'remove']);
  assert.equal(w.jobs.inventory.permissions.packages, 'read');
  assert.equal(w.jobs.remove.needs, 'inventory');
  assert.equal(w.on.workflow_dispatch.inputs.dry_run.default, true);
  assert.deepEqual(w.jobs.inventory.steps.map((s) => s.run).filter(Boolean), ['node scripts/prune-images.ts'], 'the first job never says remove');
  assert.throws(() => readFileSync(new URL('cleanup-images.yml', at)), /ENOENT/);
});

/**
 * Whether the remove job starts, by its own condition and GitHub's rules: a
 * job whose need didn't succeed is skipped unless its condition calls a
 * status function, an input is empty outside a run by hand, and an output a
 * job never wrote is empty.
 */
function removes(run: { event: string; dryRun?: boolean; ids?: string; inventory?: 'success' | 'failure' | 'cancelled' | 'skipped' }): boolean {
  const condition = /^\$\{\{(.+)\}\}$/.exec(w.jobs.remove.if!)![1];
  assert.doesNotMatch(condition, /\b(always|failure|cancelled|success)\s*\(/, 'a status function would let it start after a failed inventory');
  if ((run.inventory ?? 'success') !== 'success') return false;
  const ask = new Function('needs', 'github', 'inputs', `return !!(${condition});`) as (...a: object[]) => boolean;
  return ask({ inventory: { outputs: { ids: run.ids ?? '' } } }, { event_name: run.event }, { dry_run: run.dryRun ?? null });
}

test('only a run by hand with dry run unticked, and a list, may remove', () => {
  const ids = '11,12';
  assert.equal(removes({ event: 'workflow_dispatch', dryRun: false, ids }), true);
  assert.equal(removes({ event: 'schedule', ids }), false, 'the weekly run lists');
  assert.equal(removes({ event: 'schedule', ids, dryRun: false }), false, 'whatever its input says');
  assert.equal(removes({ event: 'workflow_dispatch', ids, dryRun: true }), false, 'a dry run by hand lists');
  for (const event of ['push', 'workflow_run', 'repository_dispatch', 'workflow_call']) assert.equal(removes({ event, ids }), false, event);
  assert.equal(removes({ event: 'workflow_dispatch', dryRun: false, ids: '' }), false, 'nothing to remove');
  assert.equal(removes({ event: 'workflow_dispatch', dryRun: false }), false, 'no list was written');
  for (const inventory of ['failure', 'cancelled', 'skipped'] as const) assert.equal(removes({ event: 'workflow_dispatch', dryRun: false, ids, inventory }), false, inventory);
  // Dry run is what a run by hand does unless told otherwise.
  assert.deepEqual([w.on.workflow_dispatch.inputs.dry_run.type, w.on.workflow_dispatch.inputs.dry_run.default], ['boolean', true]);
});

test('an inventory that fails writes no list', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-prune-'));
  const out = join(dir, 'output');
  writeFileSync(out, '');
  try {
    const script = new URL('../../scripts/prune-images.ts', import.meta.url);
    const run = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', script.pathname.replace(/^\/([A-Za-z]:)/, '$1')], { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, GITHUB_OUTPUT: out }, encoding: 'utf8' });
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /Set GITHUB_TOKEN/);
    assert.equal(readFileSync(out, 'utf8'), '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
