import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { householdAllows } from '../household.ts';
import { posture, type PostureInput } from '../posture.ts';

const NOW = 1_800_000_000_000;
const base: PostureInput = { mode: 'none', locked: false, readOnly: false, demo: false, dockerReached: true, moreHosts: 0, uid: 0, has: () => false, openAt: 0, now: NOW };

test('a default install: sign-in off, changes allowed, Docker by its socket, root, key file', () => {
  const p = posture(base);
  assert.deepEqual(
    [p.signIn, p.signInFromEnv, p.readOnly, p.docker, p.root, p.keys, p.fromEnv, p.openToInternet],
    ['none', false, false, 'socket', true, 'file', [], false],
  );
});

test('the hardened example: proxy sign-in and read-only from the environment, Docker by an address, not root', () => {
  const env = new Set(['AUTH', 'TRUSTED_USER_HEADER', 'READ_ONLY', 'DOCKER_HOST', 'ALLOWED_HOSTS']);
  const p = posture({ ...base, mode: 'forward', locked: true, readOnly: true, dockerHost: 'tcp://socket-proxy:2375', uid: 1000, has: (n) => env.has(n) });
  assert.deepEqual([p.signIn, p.signInFromEnv, p.readOnly, p.docker, p.root], ['forward', true, true, 'address', false]);
  assert.deepEqual(p.fromEnv, ['AUTH', 'TRUSTED_USER_HEADER', 'ALLOWED_HOSTS', 'READ_ONLY', 'DOCKER_HOST'], 'names in a fixed order');
});

test('only what is known: Docker not reached says so, and no user id says nothing about root', () => {
  const p = posture({ ...base, dockerReached: false, uid: null, dockerHost: 'tcp://x:2375' });
  assert.equal(p.docker, 'unreached');
  assert.equal(p.root, null);
});

test('the key comes from the environment when PATCHBOARD_SECRET_KEY is set', () => {
  assert.equal(posture({ ...base, has: (n) => n === 'PATCHBOARD_SECRET_KEY' }).keys, 'environment');
});

test('open to the internet only with sign-in off, outside demo mode, within a day', () => {
  const hourAgo = NOW - 3_600_000;
  assert.equal(posture({ ...base, openAt: hourAgo }).openToInternet, true);
  assert.equal(posture({ ...base, openAt: NOW - 25 * 3_600_000 }).openToInternet, false);
  assert.equal(posture({ ...base, openAt: hourAgo, mode: 'password' }).openToInternet, false);
  assert.equal(posture({ ...base, openAt: hourAgo, demo: true }).openToInternet, false);
});

test('the provider name only for OIDC', () => {
  assert.equal(posture({ ...base, mode: 'oidc', provider: 'Pocket ID' }).provider, 'Pocket ID');
  assert.equal(posture({ ...base, provider: 'Pocket ID' }).provider, undefined);
});

test('a household device cannot read the security summary', () => {
  assert.equal(householdAllows('GET', '/api/security'), false);
});

test('the summary carries names, never values', () => {
  const p = posture({ ...base, has: () => true });
  const text = JSON.stringify(p);
  assert.ok(!/tcp:|secret-value/.test(text));
  assert.ok(p.fromEnv.includes('PATCHBOARD_PASSWORD'));
});
