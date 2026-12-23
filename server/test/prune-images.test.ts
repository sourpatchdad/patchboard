import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';
import { inventory, KEEP, readParts, removeAll, tagsOf, type Version } from '../../scripts/prune-images.ts';
import { Registry } from '../../scripts/registry.ts';
import { fakeRegistry } from './fake-registry.ts';

// What the weekly cleanup keeps, and that doubt keeps everything.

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
  const { going } = p.plan();
  const all = new Set(going.map((g) => g.version.id));
  assert.equal(all.size, 10);
  const run = async (only: Set<number>, o: { most?: number; retagged?: number; refuse?: number } = {}) => {
    const gone: number[] = [];
    const api = {
      versions: async () => p.versions,
      one: async (id: number) => (gone.includes(id) ? null : { ...p.versions[id - 1], ...(id === o.retagged ? { metadata: { container: { tags: ['1.36.0'] } } } : {}) }),
      remove: async (id: number) => {
        if (gone.length === o.refuse) throw new Error('HTTP 403');
        gone.push(id);
      },
    };
    const end = await removeAll(going, only, api, o.most, () => {}).catch((e: Error) => e.message);
    return { gone, end };
  };
  const full = await run(all);
  assert.deepEqual(new Set(full.gone), all);
  assert.ok(full.gone.slice(0, 2).every((id) => tagsOf(p.versions[id - 1]).length === 1), 'tags first');
  const loose = going.find((g) => !tagsOf(g.version).length)!.version.id;
  assert.equal((await run(new Set())).gone.length, 0, 'no inventory, no removal');
  assert.deepEqual((await run(new Set([loose]))).gone, [loose]);
  assert.ok(!(await run(all, { retagged: loose })).gone.includes(loose), 'named by a release in between');
  assert.equal((await run(all, { most: 3 })).gone.length, 3);
  assert.deepEqual([(await run(all, { refuse: 4 })).gone.length, (await run(all, { refuse: 4 })).end], [4, 'HTTP 403']);
});

test('one workflow cleans up, it lists first, and only its last job may remove', () => {
  const at = new URL('../../.github/workflows/prune-images.yml', import.meta.url);
  const w = parse(readFileSync(at, 'utf8')) as { permissions: object; on: { workflow_dispatch: { inputs: { dry_run: { default: boolean } } } }; jobs: Record<string, { needs?: string; if?: string; permissions: Record<string, string> }> };
  assert.deepEqual(w.permissions, {});
  assert.deepEqual(Object.keys(w.jobs), ['inventory', 'remove']);
  assert.equal(w.jobs.inventory.permissions.packages, 'read');
  assert.equal(w.jobs.remove.needs, 'inventory');
  assert.equal(w.on.workflow_dispatch.inputs.dry_run.default, true);
  assert.match(w.jobs.remove.if!, /!inputs\.dry_run/);
  assert.throws(() => readFileSync(new URL('cleanup-images.yml', at)), /ENOENT/);
});
