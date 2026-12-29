import './isolate.ts';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { WIDGET_SOURCES } from '../../shared/feeds.ts';
import { demoAdapters } from '../demo.ts';
import { samples } from '../samples.ts';

test('the widget gallery gets made-up data for the apps it asks about, and nothing for names it makes up', async () => {
  const got = await samples(['weather', 'tautulli', 'homeassistant', 'not-a-source', 'weather']);
  assert.deepEqual(Object.keys(got).sort(), ['homeassistant', 'tautulli', 'weather']);
  for (const s of Object.values(got)) {
    assert.equal(s.ok, true, `${s.id} reads as answering, so the widget draws`);
    assert.ok(s.data, `${s.id} has data to draw`);
  }
});

test('one request can ask for every widget at once, and never makes more than demo mode has', async () => {
  const known = new Set<string>(demoAdapters().map((a) => a.id));
  const gallery = Object.values(WIDGET_SOURCES).flat().filter((id) => known.has(id));
  const madeUp = Array.from({ length: 500 }, (_, i) => `made-up-${i}`);
  const got = await samples([...madeUp, ...gallery, ...gallery, ...known]);
  assert.deepEqual(Object.keys(got).sort(), [...known].sort(), 'each once, however long the list, and none left out');
});
