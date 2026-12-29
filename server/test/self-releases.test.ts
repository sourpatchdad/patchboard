import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { compareVersions, isPrerelease, isVersionTag, listedFor, showVersion } from '../../shared/version.ts';
import { demoSelfReleases, selfReleases } from '../self-releases.ts';

test('versions compare by number, not as text', () => {
  assert.equal(compareVersions('1.10.0', '1.9.3'), 1);
  assert.equal(compareVersions('v1.0.0', '1.0.0'), 0);
  assert.equal(compareVersions('1.0.0', '1.0.1'), -1);
  assert.equal(compareVersions('2.0.0', '1.99.99'), 1);
});

test('versions compare in semantic version order', () => {
  // The order semver.org gives, and the steps to 1.36.0.
  const order = ['1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0', '1.35.0', '1.35.1', '1.36.0-rc.1', '1.36.0-rc.2', '1.36.0-rc.10', '1.36.0', '1.36.1-rc.1', '1.36.1', '1.37.0', '2.0.0'];
  order.forEach((a, i) => order.forEach((b, j) => assert.equal(compareVersions(a, b), Math.sign(i - j), `${a} against ${b}`)));
  // A leading v and what follows a + say nothing about order.
  for (const same of ['1.36.0-rc.1', 'v1.36.0-rc.1', '1.36.0-rc.1+dev.8d30c69', '1.36.0-rc.1+edge.4f2c1a9']) {
    assert.equal(compareVersions(same, '1.36.0-rc.1'), 0, same);
    assert.equal(compareVersions('1.36.0', same), 1, same);
    assert.equal(compareVersions(same, '1.35.0+dev.8d30c69'), 1, same);
  }
  assert.equal(compareVersions('1.36.0+edge.4f2c1a9', '1.36.0'), 0);
});

test('what is not a version is never older or newer', () => {
  for (const bad of ['', 'dev', 'latest', 'v', '1.x.0', '1.2.3.4', '1.36.0-', '1.36.0-rc..1', '1.36.0-rc.01', '01.2.3', 'undefined', '1.36.0 ', 'dev-8d30c69']) {
    assert.equal(compareVersions('1.36.0', bad), 0, bad);
    assert.equal(compareVersions(bad, '1.36.0'), 0, bad);
    assert.equal(isPrerelease(bad), false, bad);
    assert.equal(listedFor('1.36.0', bad), true, bad);
    assert.equal(listedFor('1.36.0-rc.1', bad), false, bad);
  }
});

test('a tag that names one version is told from one that moves', () => {
  for (const t of ['1.36.0', '1.36.0-slim', '1.36.0-rc.1', '1.36.0-rc.1-slim']) assert.ok(isVersionTag(t), t);
  for (const t of ['latest', 'latest-slim', '1', '1.36', '1.36-slim', 'edge', 'dev', 'dev-8d30c69', '']) assert.ok(!isVersionTag(t), t);
  assert.equal(showVersion('1.36.0-rc.1'), '1.36.0-rc.1');
  assert.equal(showVersion('1.36.0-rc.1+dev.8d30c69'), '1.36.0-rc.1, dev 8d30c69');
});

test('release notes: published releases only, newest first, asked for at most once an hour', async () => {
  let calls = 0;
  const fake = (async () => {
    calls++;
    return new Response(
      JSON.stringify([
        { tag_name: 'v1.0.0', body: 'First', published_at: '2026-11-10T12:00:00Z', html_url: 'u0' },
        { tag_name: 'v1.10.0', body: 'Ten', published_at: '2026-12-10T12:00:00Z', html_url: 'u10' },
        { tag_name: 'v1.2.0', body: 'Two', published_at: '2026-11-20T12:00:00Z', html_url: 'u2' },
        { tag_name: 'v1.3.0-rc.1', body: 'Soon', prerelease: true },
        { tag_name: 'v1.4.0', body: 'Draft', draft: true },
      ]),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;
  const t = Date.parse('2026-12-11T00:00:00Z');
  const list = await selfReleases('1.2.0', t, fake);
  assert.deepEqual(list.map((r) => r.version), ['1.10.0', '1.2.0', '1.0.0']);
  assert.equal(list[0].notes, 'Ten');
  await selfReleases('1.2.0', t + 30 * 60_000, fake);
  assert.equal(calls, 1, 'cached for the hour');

  // GitHub down: the last answer stands.
  const down = (async () => {
    throw new Error('offline');
  }) as typeof fetch;
  const later = await selfReleases('1.2.0', t + 2 * 3600_000, down);
  assert.equal(later.length, 3);
});

test('the demo lists earlier releases after the running one, newest first', () => {
  const list = demoSelfReleases('1.33.0+dev.abc1234');
  assert.equal(list[0].version, '1.33.0+dev.abc1234');
  const earlier = list.slice(1).map((r) => r.version);
  assert.ok(earlier.length >= 3);
  assert.deepEqual(earlier, [...earlier].sort((a, b) => compareVersions(b, a)));
  for (const v of earlier) assert.equal(compareVersions(v, '1.33.0'), -1);
});

test('who hears of what: releases for everyone, pre-releases only for those on that line', async () => {
  const github = (...tags: string[]) => (async () => Response.json(tags.map((t) => ({ tag_name: t, body: t, prerelease: t.includes('-') })))) as unknown as typeof fetch;
  let clock = Date.parse('2027-02-01T00:00:00Z');
  /** What the version line offers: the newest above the one running. */
  const offered = async (running: string, ...tags: string[]) => (await selfReleases(running, (clock += 2 * 3600_000), github(...tags))).filter((r) => compareVersions(r.version, running) > 0).map((r) => r.version);
  const before = ['v1.36.0-rc.10', 'v1.36.0-rc.2', 'v1.36.0-rc.1', 'v1.35.0'];
  const after = ['v1.37.0-rc.1', 'v1.36.0', ...before];
  for (const stable of ['1.35.0', '1.35.0+edge.4f2c1a9', '1.35.0+dev.8d30c69']) {
    assert.deepEqual(await offered(stable, ...before), [], `${stable} is not offered a pre-release`);
    assert.deepEqual(await offered(stable, ...after), ['1.36.0'], stable);
  }
  assert.deepEqual(await offered('1.36.0', ...after), [], 'nor is 1.36.0 offered its own, or the next one');
  assert.deepEqual(await offered('1.36.0-rc.1', ...before), ['1.36.0-rc.10', '1.36.0-rc.2']);
  assert.deepEqual(await offered('1.36.0-rc.1', ...after), ['1.36.0', '1.36.0-rc.10', '1.36.0-rc.2'], 'the finished version comes first');
  assert.deepEqual(await offered('1.36.0-rc.10', ...after), ['1.36.0']);
  for (const build of ['1.36.0-rc.1+dev.8d30c69', '1.36.0-rc.1+edge.4f2c1a9']) {
    assert.deepEqual(await offered(build, ...before), [], `${build} follows its own tag`);
    assert.deepEqual(await offered(build, ...after), ['1.36.0']);
  }
  // Its own notes are there to read, and a stable install never sees them.
  const seen = async (running: string) => (await selfReleases(running, (clock += 2 * 3600_000), github(...before))).map((r) => r.version);
  assert.deepEqual(await seen('1.36.0-rc.1+dev.8d30c69'), ['1.36.0-rc.1', '1.35.0']);
  assert.deepEqual(await seen('1.35.0'), ['1.35.0']);
  // One answer from GitHub serves every version asked about.
  assert.deepEqual((await selfReleases('1.36.0-rc.2', clock, github())).map((r) => r.version), ['1.36.0-rc.10', '1.36.0-rc.2', '1.36.0-rc.1', '1.35.0']);
});

test("the demo's releases never offer an update", () => {
  for (const running of ['2.0.0-rc.1', '2.0.0-rc.1+dev.8d30c69', '2.0.0', '2.1.0', '2.0.1', '1.36.0', '1.0.0']) {
    const [own, ...past] = demoSelfReleases(running);
    assert.equal(own.version, running);
    assert.deepEqual(past.filter((r) => compareVersions(r.version, running) >= 0), [], running);
  }
  assert.deepEqual(demoSelfReleases('2.0.0').map((r) => r.version), ['2.0.0', '1.36.1', '1.36.0', '1.35.0', '1.34.0']);
});
