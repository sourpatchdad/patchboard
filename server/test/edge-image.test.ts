import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { parse } from 'yaml';
import { move, decide, historyOf, publishedCommit } from '../../scripts/edge-image.ts';
import { mustBe, Registry } from '../../scripts/registry.ts';
import { fakeRegistry } from './fake-registry.ts';

// What becomes :dev and :edge, and that nothing gets there without its checks.

interface Job { needs?: string | string[]; if?: string; uses?: string; permissions?: Record<string, string>; steps?: { uses?: string; run?: string; with?: Record<string, unknown> }[]; concurrency?: { group: string; 'cancel-in-progress': boolean } }
interface Workflow { on: Record<string, unknown>; permissions?: Record<string, string>; jobs: Record<string, Job> }
const WORKFLOWS = new URL('../../.github/workflows/', import.meta.url);
const workflow = (name: string) => parse(readFileSync(new URL(name, WORKFLOWS), 'utf8')) as Workflow;

const dir = mkdtempSync(join(tmpdir(), 'pb-edge-'));
after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=none', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const commit = (file: string, text: string) => {
  mkdirSync(join(dir, file, '..'), { recursive: true });
  writeFileSync(join(dir, file), text);
  git('add', file);
  git('commit', '-qm', text);
  return git('rev-parse', 'HEAD');
};

test('only a commit newer than the published one takes its place', () => {
  git('init', '-q', '-b', 'dev');
  const one = commit('server/a.ts', 'one');
  const two = commit('server/a.ts', 'two');
  const three = commit('server/a.ts', 'three');
  git('update-ref', 'refs/remotes/origin/dev', three);
  const h = historyOf('dev', dir);
  const says = (published: string | null, sha: string) => decide(published, sha, h).publish;
  assert.equal(says(null, one), true, 'nothing there');
  assert.equal(says(one, two), true, 'newer, though the branch is further on: its checks may yet fail');
  assert.equal(says(three, two), false, 'finished late, or run again');
  assert.equal(says(three, one), false);
  assert.equal(says(three, three), false, 'run again after publishing');

  const docs = commit('docs/x.md', 'docs');
  const readme = commit('README.md', 'readme');
  const site = commit('site/a.ts', 'site');
  assert.equal(says(three, site), false, 'only documents and the site since');
  const code = commit('web/a.ts', 'code');
  assert.equal(says(three, code), true, 'counted from what is published, not from the commit before');
  assert.equal(says(docs, readme), false);

  // The branch rewritten, or the published commit unknown here: only its present head counts.
  git('checkout', '-q', '--orphan', 'other');
  const other = commit('server/a.ts', 'other');
  assert.equal(says(three, other), false);
  git('update-ref', 'refs/remotes/origin/dev', other);
  assert.equal(says(three, other), true);
  assert.equal(says('f'.repeat(40), other), true);
  assert.equal(says('f'.repeat(40), one), false);
});

test('the published image says its commit, and an unclear answer stops everything', async () => {
  const reg = await fakeRegistry();
  try {
    const r = new Registry(reg.name, '', '');
    const [a, b] = ['a'.repeat(40), 'b'.repeat(40)];
    assert.equal(await publishedCommit(r, 'dev'), null);
    const image = reg.add('dev', a);
    await r.tag(image, 'dev');
    assert.equal(reg.tags.get('dev'), image, 'the same bytes, so the same digest');
    assert.equal(await publishedCommit(r, 'dev'), a);
    reg.tags.set('odd', reg.add('dev', 'main'));
    await assert.rejects(publishedCommit(r, 'odd'), /doesn't say which commit/);
    reg.fail = () => 503;
    await assert.rejects(publishedCommit(r, 'dev'), /HTTP 503/, 'a registry in trouble is not an empty one');
    reg.fail = () => undefined;

    mustBe(await r.describe(image), 'x', { revision: a });
    for (const [bad, why] of [[reg.add('dev', b), /says revision/], [reg.add('dev', a, ['linux/amd64']), /holds linux\/amd64; it needs/], [reg.add('dev', a, []), /no platforms/]] as const) {
      const d = await r.describe(bad);
      assert.throws(() => mustBe(d, 'x', { revision: a }), why);
      await assert.rejects(move(r, bad, 'dev', a), why);
      assert.equal(reg.tags.get('dev'), image, 'the tag stays where it was');
    }
    await assert.rejects(r.tag(`sha256:${'0'.repeat(64)}`, 'dev'), /not in the registry/);
    assert.deepEqual(reg.writes, ['dev']);
  } finally {
    reg.close();
  }
});

test('an image waits for every check of its commit', () => {
  const ci = workflow('ci.yml');
  const { checks, edge, ...rest } = ci.jobs;
  assert.deepEqual([...(checks.needs as string[])].sort(), Object.keys(rest).sort(), 'a job added to ci.yml goes in the needs of checks');
  assert.match(checks.if!, /always\(\)/, 'it answers when one failed or was cancelled too');
  assert.ok(checks.steps![0].run!.includes(`jq -e 'length > 0 and all(.[]; .result == "success")' <<<`), checks.steps![0].run);
  assert.equal(edge.needs, 'checks');
  assert.doesNotMatch(edge.if!, /always|failure|cancelled/, 'nothing lets it run after a no');
  assert.equal(edge.if, "${{ github.event_name == 'push' && (github.ref == 'refs/heads/main' || github.ref == 'refs/heads/dev') }}", 'a release branch is checked and never published as dev');
  assert.equal(edge.uses, './.github/workflows/edge.yml');
  assert.deepEqual((ci.on.push as { branches: string[] }).branches, ['main', 'dev', 'release/**']);
  assert.equal(ci.jobs.checks.steps!.some((s) => (s as { 'continue-on-error'?: boolean })['continue-on-error']), false);

  const image = workflow('edge.yml');
  assert.deepEqual(Object.keys(image.on), ['workflow_call'], 'nothing else starts it');
  assert.equal((image as unknown as { env: { CHANNEL: string } }).env.CHANNEL, "${{ github.ref == 'refs/heads/main' && 'edge' || github.ref == 'refs/heads/dev' && 'dev' || '' }}");
  assert.equal(image.jobs.due.steps![0].run, 'test -n "$CHANNEL"', 'any other branch stops here');
  assert.deepEqual(image.jobs.image.concurrency, { group: 'publish-${{ github.ref_name }}', queue: 'max', 'cancel-in-progress': false }, 'one at a time, and none dropped while it waits');
  assert.doesNotMatch(image.jobs.image.if ?? '', /always|failure|cancelled/);
  const build = image.jobs.image.steps!.find((s) => s.uses?.startsWith('docker/build-push-action'))!;
  assert.equal(build.with!.tags, '${{ steps.commit.outputs.tag }}', 'the build pushes its own tag and no other');
  assert.match(image.jobs.image.steps!.at(-1)!.run!, /edge-image\.ts move/);
});

test('a pull request reaches nothing that can publish', () => {
  for (const name of readdirSync(WORKFLOWS).filter((f) => f.endsWith('.yml'))) {
    const w = workflow(name);
    assert.ok(!('pull_request_target' in w.on) && !('workflow_run' in w.on), `${name}: these run with the repository's own rights`);
    assert.ok(!Object.values(w.permissions ?? {}).includes('write') || !('pull_request' in w.on), name);
    if (!('pull_request' in w.on)) continue;
    for (const [id, job] of Object.entries(w.jobs)) {
      const writes = Object.entries(job.permissions ?? {}).filter(([k, v]) => v === 'write' && k !== 'security-events');
      if (writes.length) assert.match(job.if ?? '', /github\.event_name == 'push'/, `${name}, ${id}`);
      assert.doesNotMatch(JSON.stringify(job.steps ?? ''), /secrets\.(?!GITHUB_TOKEN)/, `${name}, ${id}: a secret`);
    }
  }
});
