// What patchboard.run says is out: a candidate is only ever named beside the release people should run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newestReleases } from '../../site/releases.ts';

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
