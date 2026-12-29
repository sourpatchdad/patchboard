import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';

// What the workflows do to the public site and the demo: each step itself, with the commands it calls pretended.

const bash = { skip: process.platform === 'win32' && 'the step is bash, as on the runner' };
const stepOf = (file: string, job: string, name: string): string => {
  const { jobs } = parse(readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), 'utf8')) as { jobs: Record<string, { steps: { name?: string; run?: string }[] }> };
  return jobs[job].steps.find((s) => s.name === name)!.run!;
};
const run = (step: string, pretend: string, vars: Record<string, string>) => {
  const r = spawnSync('bash', ['-e', '-c', `${pretend}\n${step}`], { env: { PATH: process.env.PATH, ...vars }, encoding: 'utf8' });
  return { ok: r.status === 0, said: r.stdout.trim() };
};

test('a release asks for a new site, and is out whatever Cloudflare says', bash, () => {
  const step = stepOf('release.yml', 'site', 'Ask Cloudflare for a build');
  const ask = (hook: string, status: number) => run(step, `curl() { echo asked; return ${status}; }`, { HOOK: hook });
  assert.deepEqual(ask('https://example.org/hook', 0), { ok: true, said: 'asked' });
  const refused = ask('https://example.org/hook', 22);
  assert.ok(refused.ok);
  assert.match(refused.said, /::warning::/);
  assert.ok(!refused.said.includes('example.org'));
  const none = ask('', 0);
  assert.ok(none.ok);
  assert.match(none.said, /^SITE_DEPLOY_HOOK is not set/);
});

test('the demo runs the latest stable release, and never a build before one', bash, () => {
  const step = stepOf('demo.yml', 'current', 'Compare the demo with the latest release');
  const pretend = 'gh() { case "$*" in *tag_name*) echo v2.0.0;; *) echo "$PUBLISHED";; esac; }\ncurl() { :; }\njq() { echo "$RUNNING"; }';
  const ask = (running: string, hours: number) => run(step, pretend, { RUNNING: running, PUBLISHED: new Date(Date.now() - hours * 3_600_000).toISOString(), GITHUB_REPOSITORY: 'o/r' });
  assert.ok(ask('2.0.0', 48).ok);
  assert.ok(ask('1.36.0', 2).ok, 'a day to pull it');
  const late = ask('1.36.0', 48);
  assert.ok(!late.ok);
  assert.match(late.said, /::error::.*behind v2\.0\.0/);
  for (const early of ['2.1.0-rc.1', '2.0.0+dev.4f2c1a9', '2.0.0+edge.4f2c1a9', 'null', '']) {
    const r = ask(early, 2);
    assert.ok(!r.ok, early);
    assert.match(r.said, /::error::.*not a stable release/, early);
  }
});
