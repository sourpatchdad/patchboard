// What patchboard.run says is out: a candidate is only ever named beside the release people should run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cloudflareBuild, mayPublish, newestReleases } from '../../site/releases.ts';

const release = (tag_name: string, more: object = {}) => ({ tag_name, draft: false, prerelease: tag_name.includes('-'), ...more });

test('a release candidate newer than the release is named with it', () => {
  assert.deepEqual(newestReleases([release('v2.0.0-rc.1'), release('v1.35.0'), release('v1.34.0')]), { stable: '1.35.0', candidate: '2.0.0-rc.1' });
  assert.deepEqual(newestReleases([release('v2.0.0-rc.2'), release('v2.0.0-rc.10'), release('v1.36.0')]), { stable: '1.36.0', candidate: '2.0.0-rc.10' });
});

test('a release candidate goes once its release is out', () => {
  assert.deepEqual(newestReleases([release('v2.0.0'), release('v2.0.0-rc.1'), release('v1.36.0')]), { stable: '2.0.0', candidate: null });
  assert.deepEqual(newestReleases([release('v1.36.0'), release('v1.36.0-rc.3')]), { stable: '1.36.0', candidate: null });
});

test('a fix for 1.x published after 2.0.0 is not the newest release', () => {
  assert.deepEqual(newestReleases([release('v1.36.1'), release('v2.0.0')]), { stable: '2.0.0', candidate: null });
});

test('drafts, other tags and a pre-release that is no candidate are left out', () => {
  assert.deepEqual(newestReleases([release('v2.0.0', { draft: true }), release('v2.0.0-beta.1'), release('v2.0.0-rc.1', { prerelease: false }), release('nightly'), release('v1.35.0')]), { stable: '1.35.0', candidate: null });
});

test('an answer that is no list of releases names nothing', () => {
  for (const answer of [null, undefined, {}, { message: 'API rate limit exceeded' }, 'no', [], [null, {}, 4]]) assert.deepEqual(newestReleases(answer), { stable: null, candidate: null });
  assert.deepEqual(newestReleases([release('v2.0.0-rc.1')]), { stable: null, candidate: null });
});

const NOTES = '# Changelog\n\n## 2.0.0 (2027-01-05)\n\nNew look.\n\n## 1.36.0 (2026-12-30)\n\nSafer.\n';
const may = (version: string, releases: unknown, changelog = NOTES) => mayPublish({ version, changelog, releases });

test('the site is published from the latest stable release', () => {
  assert.deepEqual(may('1.36.0', [release('v1.36.0'), release('v1.35.0')]), { yes: true, why: 'This is 1.36.0, the latest stable release.' });
  assert.equal(may('2.0.0', [release('v2.0.0')], NOTES.replace('## 2.0.0', '## Unreleased\n\n## 2.0.0')).yes, true, 'an empty Unreleased is no change');
  assert.equal(may('2.0.0', [release('v1.36.1'), release('v2.0.0')]).yes, true, 'a 1.36 fix published after 2.0.0');
});

test('main ahead of the latest release publishes nothing', () => {
  assert.deepEqual(may('2.0.0', [release('v2.0.0-rc.1'), release('v1.36.0')]), { yes: false, why: 'This is 2.0.0, and the latest stable release is 1.36.0.' });
  assert.equal(may('2.0.0-rc.1', [release('v2.0.0-rc.1'), release('v1.36.0')]).yes, false, 'a candidate that is out is still no release');
  assert.equal(may('1.36.1', [release('v1.36.1'), release('v2.0.0')]).yes, false, 'nor an older line');
  const ahead = [NOTES.replace('## 2.0.0', '## Unreleased\n\n- **More.**\n\n## 2.0.0'), '# Changelog\n\n## Unreleased\n\n- **More.**\n', NOTES.replace('## 2.0.0', '## Unreleased\n\n### Better\n\n- **More.**\n\n## 2.0.0').replaceAll('\n', '\r\n')];
  for (const notes of ahead) assert.deepEqual(may('2.0.0', [release('v2.0.0')], notes), { yes: false, why: "CHANGELOG.md has changes under Unreleased, which 2.0.0 doesn't have." });
});

test('nothing is published without an answer from GitHub', () => {
  for (const answer of [null, { message: 'API rate limit exceeded' }, [], [release('v2.0.0', { draft: true })]]) assert.deepEqual(may('2.0.0', answer), { yes: false, why: "GitHub didn't say which release is the latest." });
});

test("Cloudflare's build of main is the site, and any other branch a preview", () => {
  assert.equal(cloudflareBuild({ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' }), 'production');
  assert.equal(cloudflareBuild({ WORKERS_CI: '1' }), 'production', 'no branch named is held to the same rule');
  assert.equal(cloudflareBuild({ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'dev' }), 'preview');
  assert.equal(cloudflareBuild({ CI: 'true' }), 'local');
});
