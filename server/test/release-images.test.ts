import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { parse } from 'yaml';
import { CHECKS, ciPassed, newest, type Job, type Run } from '../../scripts/ci-passed.ts';
import { Registry } from '../../scripts/registry.ts';
import { older, plan, publish, stable } from '../../scripts/release-images.ts';
import { type FakeRegistry, fakeRegistry } from './fake-registry.ts';

// The order a release moves its tags in, and what a run that stops halfway leaves.

const [OLD, NEW] = ['a'.repeat(40), 'b'.repeat(40)];
const quiet = () => {};
/** A registry where 1.35.0 is the newest release, and a client for it. */
async function released(then: (reg: FakeRegistry, r: Registry) => Promise<void>): Promise<void> {
  const reg = await fakeRegistry();
  try {
    const r = new Registry(reg.name, '', '');
    await publish(r, '1.35.0', OLD, { full: reg.add('1.35.0', OLD), slim: reg.add('1.35.0-slim', OLD) }, quiet);
    reg.writes.length = 0;
    await then(reg, r);
  } finally {
    reg.close();
  }
}
const built = (reg: FakeRegistry, version = '1.36.0', sha = NEW) => ({ full: reg.add(version, sha), slim: reg.add(`${version}-slim`, sha) });
const FOLLOWED = ['1', '1-slim', 'latest', 'latest-slim'];
const at = (reg: FakeRegistry, tags = FOLLOWED) => tags.map((t) => reg.tags.get(t));

test('a release names both images before any tag people follow, and latest last', async () => {
  await released(async (reg, r) => {
    const d = built(reg);
    assert.deepEqual(await publish(r, '1.36.0', NEW, d, quiet), { latest: true });
    assert.deepEqual(reg.writes, ['1.36.0-slim', '1.36.0', '1.36-slim', '1.36', '1-slim', '1', 'latest-slim', 'latest']);
    assert.deepEqual(at(reg), [d.full, d.slim, d.full, d.slim]);
    assert.notEqual(reg.tags.get('1.35'), d.full, 'the last minor keeps its own');
    // Again, as a second run would: the same tags on the same images.
    assert.deepEqual(await plan(r, '1.36.0', NEW), d);
    await publish(r, '1.36.0', NEW, d, quiet);
    assert.ok(!reg.writes.slice(8).some((t) => t.startsWith('1.36.0')), 'a version tag is written once');
    assert.deepEqual(at(reg), [d.full, d.slim, d.full, d.slim]);
  });
});

test('one bad or missing image and nothing is named at all', async () => {
  await released(async (reg, r) => {
    const before = at(reg);
    const good = built(reg);
    const no = async (d: { full: string; slim: string }, why: RegExp) => {
      await assert.rejects(publish(r, '1.36.0', NEW, d, quiet), why);
      assert.deepEqual([reg.writes, at(reg)], [[], before]);
    };
    await no({ ...good, slim: `sha256:${'0'.repeat(64)}` }, /slim image is not in the registry/);
    await no({ ...good, slim: reg.add('1.36.0-slim', NEW, ['linux/amd64']) }, /it needs linux\/amd64 and linux\/arm64/);
    await no({ ...good, slim: reg.add('1.36.0-slim', OLD) }, /says revision/);
    await no({ full: good.slim, slim: good.full }, /says version/);
    reg.tags.set('1', reg.add('main', OLD));
    await assert.rejects(publish(r, '1.36.0', NEW, good, quiet), /1 doesn't say which version/);
    assert.deepEqual(reg.writes, []);
  });
});

test('a run cut off at any tag leaves latest on a whole release, and the next run finishes it', async () => {
  for (const stop of ['1.36.0-slim', '1.36.0', '1.36-slim', '1.36', '1-slim', '1', 'latest-slim', 'latest']) {
    await released(async (reg, r) => {
      const d = built(reg);
      const latest = reg.tags.get('latest');
      reg.fail = (method, path) => (method === 'PUT' && path.endsWith(`/${stop}`) ? 500 : undefined);
      await assert.rejects(publish(r, '1.36.0', NEW, d, quiet), /HTTP 500/, stop);
      assert.equal(reg.tags.get('latest'), latest, stop);
      if (stop.startsWith('1.36.0')) assert.deepEqual(reg.writes.filter((t) => FOLLOWED.includes(t)), [], stop);
      reg.fail = () => undefined;
      // The next run keeps what was named and may bring a new build of the rest.
      const there = await plan(r, '1.36.0', NEW);
      const again = { full: there.full || reg.add('1.36.0', NEW, undefined, 'again'), slim: there.slim || reg.add('1.36.0-slim', NEW, undefined, 'again') };
      await publish(r, '1.36.0', NEW, again, quiet);
      assert.deepEqual(at(reg), [again.full, again.slim, again.full, again.slim], stop);
    });
  }
});

test('a version tag never moves, and an older release run late never takes latest back', async () => {
  await released(async (reg, r) => {
    const first = built(reg);
    await publish(r, '1.36.0', NEW, first, quiet);
    await assert.rejects(publish(r, '1.36.0', NEW, { ...first, full: reg.add('1.36.0', NEW, undefined, 'again') }, quiet), /published already, as another image/);
    await assert.rejects(plan(r, '1.36.0', OLD), /says revision/, 'the same version from another commit');
    reg.writes.length = 0;
    const fix = built(reg, '1.35.1', OLD);
    assert.deepEqual(await publish(r, '1.35.1', OLD, fix, quiet), { latest: false });
    assert.deepEqual(reg.writes, ['1.35.1-slim', '1.35.1', '1.35-slim', '1.35']);
    assert.equal(reg.tags.get('latest'), first.full);
    reg.writes.length = 0;
    assert.deepEqual(await publish(r, '1.37.0-rc.1', NEW, built(reg, '1.37.0-rc.1'), quiet), { latest: false });
    assert.deepEqual(reg.writes, ['1.37.0-rc.1-slim', '1.37.0-rc.1'], 'a pre-release keeps to its own tag');
  });
  assert.ok(older([1, 9, 0], [1, 10, 0]) && !older([2, 0, 0], [1, 10, 0]) && !older([1, 2, 3], [1, 2, 3]));
  assert.deepEqual([stable('1.2.3'), stable('1.2.3-rc.1'), stable('edge')], [[1, 2, 3], null, null]);
});

test('a release waits for the CI of its own commit, and takes nothing else for it', async () => {
  const run = (o: Partial<Run> = {}): Run => ({ id: 1, run_number: 1, head_sha: NEW, head_branch: 'main', event: 'push', path: '.github/workflows/ci.yml', status: 'completed', html_url: 'https://example.org/run', ...o });
  assert.equal(newest([run({ head_sha: OLD }), run({ event: 'pull_request' }), run({ head_branch: 'dev' }), run({ path: '.github/workflows/other.yml' })], NEW, 'main'), undefined);
  assert.equal(newest([run({ id: 1 }), run({ id: 2, run_number: 7 })], NEW, 'main')!.id, 2);

  let step: (n: number) => { runs: Run[]; jobs: Job[]; second?: Job[] } | number = () => 500;
  let asked = 0;
  let last: ReturnType<typeof step> = 500;
  const github = http.createServer((req, res) => {
    const jobs = req.url!.includes('/jobs');
    if (!jobs) last = step(asked++);
    if (typeof last === 'number') return res.writeHead(last).end();
    res.end(JSON.stringify(jobs ? { jobs: (req.url!.includes('/runs/2/') && last.second) || last.jobs } : { workflow_runs: last.runs }));
  });
  await new Promise<void>((r) => github.listen(0, '127.0.0.1', r));
  const ask = async (s: typeof step, branches = ['main'], wait = 20_000) => {
    step = s;
    asked = 0;
    return ciPassed({ repo: 'o/r', sha: NEW, branches, api: `http://127.0.0.1:${(github.address() as AddressInfo).port}`, wait, every: 10 });
  };
  const job = (conclusion: string | null, name = CHECKS): Job => ({ name, status: conclusion ? 'completed' : 'in_progress', conclusion });
  const going = run({ status: 'in_progress' });
  const log = console.log;
  console.log = quiet;
  try {
    assert.equal((await ask((n) => (n < 2 ? { runs: [], jobs: [] } : n < 4 ? { runs: [going], jobs: [job(null)] } : { runs: [going], jobs: [job('success')] }))).state, 'passed', 'as soon as the checks are in, with the image still building');
    for (const c of ['failure', 'cancelled', 'skipped', 'timed_out']) assert.equal((await ask(() => ({ runs: [run()], jobs: [job(c), job('success', 'test')] }))).state, 'failed', c);
    assert.equal((await ask(() => ({ runs: [run()], jobs: [job('success', 'test')] }))).state, 'failed', 'a run that ended before its result');
    assert.match((await ask(() => ({ runs: [run({ head_branch: 'dev' })], jobs: [job('success')] }), ['main'], 60)).why, /Waited .*no CI run yet/, 'dev is not main');
    assert.equal((await ask(() => ({ runs: [run({ head_branch: 'dev' })], jobs: [job('success')] }), ['main', 'dev'])).state, 'passed', 'either will do for a pre-release');
    const both = { runs: [run(), run({ id: 2, head_branch: 'dev' })], jobs: [job('failure')], second: [job('success')] };
    assert.equal((await ask(() => both, ['main', 'dev'])).state, 'passed', 'the other one failing changes nothing');
    assert.equal((await ask(() => both)).state, 'failed', 'a stable release asks main alone');
    assert.equal((await ask((n) => (n < 3 ? 502 : { runs: [run()], jobs: [job('success')] }))).state, 'passed', 'a short hiccup');
    await assert.rejects(ask(() => 502), /HTTP 502/);
  } finally {
    console.log = log;
    github.closeAllConnections();
    github.close();
  }
});

test('the release workflow builds, checks and names in that order', () => {
  interface Job { needs?: string | string[]; if?: string; permissions?: Record<string, string>; steps?: { run?: string; uses?: string; with?: Record<string, string> }[]; strategy?: { matrix: Record<string, string[]> }; secrets?: unknown }
  const { jobs, permissions } = parse(readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8')) as { jobs: Record<string, Job>; permissions: Record<string, string> };
  const before = (id: string): string[] => [jobs[id].needs ?? []].flat().flatMap((n) => [n, ...before(n)]);
  for (const [id, wants] of [['build', ['preflight']], ['check', ['preflight', 'build']], ['publish', ['preflight', 'build', 'check']], ['dockerhub', ['publish', 'check']], ['notes', ['publish', 'check']], ['site', ['notes', 'publish', 'check']]] as const) {
    for (const w of wants) assert.ok(before(id).includes(w), `${id} after ${w}`);
    assert.ok(!/always|failure|cancelled/.test(jobs[id].if ?? ''), id);
  }
  assert.match(JSON.stringify(jobs.preflight.steps), /ci-passed\.ts/);
  assert.ok(jobs.check.steps!.some((s) => s.run === 'node scripts/check-image.ts "$IMAGE@$DIGEST" "$TARGET" "$VERSION"'), 'the image is started before it gets a name');
  assert.deepEqual(jobs.check.strategy!.matrix, { target: ['full', 'slim'], runner: ['ubuntu-latest', 'ubuntu-24.04-arm'] });
  const build = jobs.build.steps!.find((s) => s.uses?.startsWith('docker/build-push-action'))!.with!;
  assert.ok(!('tags' in build) && /push-by-digest=true/.test(build.outputs), 'built without a name');
  assert.deepEqual(permissions, { contents: 'read' });
  assert.deepEqual(Object.entries(jobs).filter(([, j]) => j.permissions?.packages === 'write').map(([id]) => id), ['build', 'publish']);
  assert.notEqual(jobs.dockerhub.secrets, 'inherit', 'it gets the Docker Hub secrets and no others');
  assert.deepEqual(Object.entries(jobs).filter(([, j]) => JSON.stringify(j).includes('SITE_DEPLOY_HOOK')).map(([id]) => id), ['site']);
  assert.equal(jobs.site.if, "needs.publish.outputs.latest == 'true'", 'only the release people get by default');
  assert.deepEqual(jobs.site.permissions, {});
});

test('a release comes from main, or as a fix from its own release branch', { skip: process.platform === 'win32' && 'the step is bash, as on the runner' }, () => {
  const { jobs } = parse(readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8')) as { jobs: Record<string, { steps: { name?: string; run?: string }[] }> };
  const step = jobs.preflight.steps.find((s) => s.name === 'CI passed on this commit')!.run!;
  // The step itself, with a git that knows which branches hold the commit, and the CI question written down.
  const ask = (tag: string, on: string[]) => {
    const pretend = `git() { case " ${on.map((b) => `origin/${b}`).join(' ')} " in *" $4 "*) return 0;; esac; return 1; }\nnode() { shift; echo "asked $*"; }\n`;
    const r = spawnSync('bash', ['-e', '-c', pretend + step], { env: { PATH: process.env.PATH, TAG: tag, GITHUB_SHA: 'abc' }, encoding: 'utf8' });
    return r.status === 0 ? r.stdout.trim() : `refused: ${r.stdout.trim()}`;
  };
  assert.equal(ask('v1.37.0', ['main']), 'asked abc main');
  assert.equal(ask('v1.36.1', ['main', 'release/1.36']), 'asked abc main');
  assert.equal(ask('v1.36.1', ['release/1.36']), 'asked abc release/1.36');
  assert.equal(ask('v1.37.0-rc.1', ['dev']), 'asked abc main dev');
  const refused: [string, string[]][] = [['v1.36.1', ['dev']], ['v1.36.1', ['release/1.37']], ['v1.37.0', ['release/1.37']], ['v1.36.1', []]];
  for (const [tag, on] of refused) assert.match(ask(tag, on), /^refused: .* is not on main/, `${tag} on ${on}`);
});

test('a 1.36 fix after 2.0.0 moves 1.36 and 1, and nothing newer', async () => {
  await released(async (reg, r) => {
    const six = built(reg);
    await publish(r, '1.36.0', NEW, six, quiet);
    await publish(r, '2.0.0-rc.1', NEW, built(reg, '2.0.0-rc.1'), quiet);
    assert.equal(reg.tags.get('latest'), six.full, 'a pre-release is not the latest');
    const two = built(reg, '2.0.0');
    assert.deepEqual(await publish(r, '2.0.0', NEW, two, quiet), { latest: true });
    assert.equal(reg.tags.get('1'), six.full, '2.0.0 is not a 1');
    for (const channel of ['dev', 'edge']) reg.tags.set(channel, two.full);
    const before = new Map(reg.tags);
    reg.writes.length = 0;
    assert.deepEqual(await publish(r, '1.36.1', OLD, built(reg, '1.36.1', OLD), quiet), { latest: false });
    assert.deepEqual(reg.writes, ['1.36.1-slim', '1.36.1', '1.36-slim', '1.36', '1-slim', '1']);
    for (const [tag, digest] of before) if (!/^1(\.36)?(-slim)?$/.test(tag)) assert.equal(reg.tags.get(tag), digest, tag);
  });
});

test('a release comes from main, or as a fix from its own release branch', { skip: process.platform === 'win32' && 'the step is bash, as on the runner' }, () => {
  const { jobs } = parse(readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8')) as { jobs: Record<string, { steps: { name?: string; run?: string }[] }> };
  const step = jobs.preflight.steps.find((s) => s.name === 'CI passed on this commit')!.run!;
  // The step itself, with a git that knows which branches hold the commit, and the CI question written down.
  const ask = (tag: string, on: string[]) => {
    const pretend = `git() { case " ${on.map((b) => `origin/${b}`).join(' ')} " in *" $4 "*) return 0;; esac; return 1; }\nnode() { shift; echo "asked $*"; }\n`;
    const r = spawnSync('bash', ['-e', '-c', pretend + step], { env: { PATH: process.env.PATH, TAG: tag, GITHUB_SHA: 'abc' }, encoding: 'utf8' });
    return r.status === 0 ? r.stdout.trim() : `refused: ${r.stdout.trim()}`;
  };
  assert.equal(ask('v1.37.0', ['main']), 'asked abc main');
  assert.equal(ask('v1.36.1', ['main', 'release/1.36']), 'asked abc main');
  assert.equal(ask('v1.36.1', ['release/1.36']), 'asked abc release/1.36');
  assert.equal(ask('v1.37.0-rc.1', ['dev']), 'asked abc main dev');
  const refused: [string, string[]][] = [['v1.36.1', ['dev']], ['v1.36.1', ['release/1.37']], ['v1.37.0', ['release/1.37']], ['v1.36.1', []]];
  for (const [tag, on] of refused) assert.match(ask(tag, on), /^refused: .* is not on main/, `${tag} on ${on}`);
});
