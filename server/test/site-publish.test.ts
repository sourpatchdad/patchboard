// patchboard.run shows the latest stable release: the build, the deploy command and the workflows themselves,
// with GitHub's answer pretended. A merge that drops the question from any of them fails here.
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { env } from 'node:process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const root = fileURLToPath(new URL('../..', import.meta.url));
const { version: VERSION, scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string; scripts: Record<string, string> };
const release = (version: string) => ({ tag_name: `v${version}`, draft: false, prerelease: version.includes('-') });
const MAIN = { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' };

/** Runs a site script with this answer from GitHub, or with none, and no waiting between tries. */
function site(script: string, args: string[], answer: unknown, vars: Record<string, string> = {}) {
  const pretend = `let n = 0; globalThis.fetch = async () => { n++; ${answer === null ? "throw new Error('no network')" : `return Response.json(${JSON.stringify(answer)})`}; };
    const later = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...a) => later(f, ms === 5000 ? 0 : ms, ...a); process.on('exit', () => console.log('asked ' + n));`;
  const clean = Object.fromEntries(Object.entries(env).filter(([k]) => !/^(WORKERS_CI|GITHUB_|NODE_TEST)/.test(k)));
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', `data:text/javascript,${encodeURIComponent(pretend)}`, script, ...args], { cwd: root, env: { ...clean, ...vars }, encoding: 'utf8', timeout: 60_000 });
  return { code: r.status, said: r.stdout + r.stderr };
}
const inTemp = (then: (dir: string) => void) => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-publish-'));
  try { then(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};

test('main ahead of the latest release builds no site, and that is no failure', () => {
  inTemp((dir) => {
    const out = join(dir, 'dist');
    const held = site('site/build.mjs', [out], [release('0.0.1')], MAIN);
    assert.equal(held.code, 0, held.said);
    assert.match(held.said, /the latest stable release is 0\.0\.1\.[\s\S]*Nothing was built/);
    assert.ok(!existsSync(out), 'nothing for a deploy to find');
    const unknown = site('site/build.mjs', [out], null, MAIN);
    assert.equal(unknown.code, 1, 'no answer from GitHub is a fault');
    assert.match(unknown.said, /asked 3/);
    assert.ok(!existsSync(out));
  });
});

test('a preview says so on every page and is not for search engines', () => {
  inTemp((dir) => {
    const out = join(dir, 'dist');
    const r = site('site/build.mjs', [out], [release('0.0.1')], { ...MAIN, WORKERS_CI_BRANCH: 'dev' });
    const home = existsSync(join(out, 'index.html')) ? readFileSync(join(out, 'index.html'), 'utf8') : r.said;
    assert.match(home, /class="preview">This is a preview/);
    assert.match(home, /name="robots" content="noindex"/);
  });
});

test('the deploy command asks again', { skip: process.platform === 'win32' && 'npx is a script there' }, () => {
  inTemp((dir) => {
    writeFileSync(join(dir, 'npx'), '#!/bin/sh\necho "DEPLOYED $*"\n');
    chmodSync(join(dir, 'npx'), 0o755);
    const deploy = (answer: unknown, vars: Record<string, string> = MAIN) => site('site/deploy.mjs', [], answer, { ...vars, PATH: `${dir}${delimiter}${env.PATH}` });
    const held = deploy([release('0.0.1')]);
    assert.equal(held.code, 0, held.said);
    assert.match(held.said, /Nothing to deploy until its release is out/);
    const refused = [deploy(null), deploy([release(VERSION.replace(/-.*/, ''))], { ...MAIN, WORKERS_CI_BRANCH: 'dev' }), deploy([release('0.0.1')], {})];
    for (const r of refused) assert.equal(r.code, 1, r.said);
    for (const r of [held, ...refused]) assert.doesNotMatch(r.said, /DEPLOYED/);
  });
});

test('the Site workflow skips a site that is held, and fails when it cannot tell', () => {
  inTemp((dir) => {
    const out = join(dir, 'out');
    const ask = (answer: unknown) => site('site/deploy.mjs', ['--ask'], answer, { GITHUB_OUTPUT: out });
    assert.equal(ask([release('0.0.1')]).code, 0);
    assert.equal(readFileSync(out, 'utf8'), 'state=held\n');
    assert.equal(ask(null).code, 1);
    assert.equal(readFileSync(out, 'utf8'), 'state=held\n');
  });
  const { jobs } = parse(readFileSync(join(root, '.github/workflows/site.yml'), 'utf8')) as { jobs: Record<string, { needs?: string; if?: string }> };
  assert.deepEqual(Object.keys(jobs), ['shown', 'lighthouse', 'live']);
  for (const id of ['lighthouse', 'live']) assert.deepEqual([jobs[id].needs, jobs[id].if], ['shown', "needs.shown.outputs.state == 'publish'"]);
});

test('no release waits for the site, and the site waits for the release', () => {
  assert.match(scripts['site:deploy'], /site\/deploy\.mjs$/, "Cloudflare's deploy command");
  const file = (name: string) => parse(readFileSync(join(root, '.github/workflows', name), 'utf8')) as { on: Record<string, { branches?: string[] }>; jobs: Record<string, { needs?: string | string[]; 'continue-on-error'?: boolean; steps?: { run?: string }[] }> };
  const { jobs } = file('release.yml');
  assert.deepEqual(jobs.site.needs, ['publish', 'notes']);
  assert.equal(jobs.site['continue-on-error'], true);
  for (const [id, job] of Object.entries(jobs)) assert.ok(![job.needs ?? []].flat().includes('site'), `${id} waits for the site`);
  // What a release asks about its commit is CI's own job, never Cloudflare's build or the Site workflow.
  assert.match(jobs.preflight.steps!.map((s) => s.run ?? '').join('\n'), /node scripts\/ci-passed\.ts/);
  assert.match(readFileSync(join(root, 'scripts/ci-passed.ts'), 'utf8'), /CHECKS = 'checks'/);
  const { on } = file('site.yml');
  assert.deepEqual(on.push.branches, ['main']);
  assert.deepEqual(Object.keys(on), ['push', 'schedule', 'workflow_dispatch'], 'run by hand after a release');
});
