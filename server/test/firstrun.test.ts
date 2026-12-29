import './isolate.ts';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { kvSet } from '../db.ts';
import { findPlaces, finishRefusal, firstRunPending, finishFirstRun, markExistingInstall, openChoiceNeeded } from '../firstrun.ts';

test('first run shows once per server, and never on an install that was already set up', () => {
  kvSet('first-run-done', null);
  for (const k of ['board', 'boards', 'app-order', 'brand', 'appearance', 'pages']) kvSet(k, null);
  markExistingInstall();
  assert.equal(firstRunPending(), true);
  finishFirstRun();
  assert.equal(firstRunPending(), false);
  // An upgrade: a saved name means someone set this server up before the sheet existed.
  kvSet('first-run-done', null);
  kvSet('brand', { name: 'Tank' });
  markExistingInstall();
  assert.equal(firstRunPending(), false);
  kvSet('brand', null);
});

test('the place search needs two letters, and demo mode answers without the network', async () => {
  assert.deepEqual(await findPlaces('R', 'en', true), []);
  const found = await findPlaces('Riverside', 'en', true);
  assert.equal(found[0].area, 'California, United States');
});

test('sign-in off on a new install: the sheet finishes only once someone chose that', () => {
  const open = { mode: 'none', locked: false, demo: false };
  assert.equal(openChoiceNeeded(open), true);
  assert.match(finishRefusal({}, true) ?? '', /Set a password/);
  assert.match(finishRefusal(null, true) ?? '', /Set a password/);
  assert.match(finishRefusal({ open: 'yes' }, true) ?? '', /Set a password/, 'only a real true counts');
  assert.equal(finishRefusal({ open: true }, true), null);
});

test('no choice to make where sign-in is already decided: a password, a proxy, OIDC, the environment or a demo', () => {
  for (const mode of ['password', 'forward', 'oidc']) assert.equal(openChoiceNeeded({ mode, locked: false, demo: false }), false, mode);
  // AUTH=none in the environment is a choice already made there.
  assert.equal(openChoiceNeeded({ mode: 'none', locked: true, demo: false }), false);
  assert.equal(openChoiceNeeded({ mode: 'none', locked: false, demo: true }), false);
  assert.equal(finishRefusal({}, false), null);
});
