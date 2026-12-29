import './isolate.ts';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { WIDGET_INFO, type WidgetType } from '../../shared/board.ts';
import { ALSO_READ, PAGE_SOURCES, sourceOf, WIDGET_SOURCES } from '../../shared/feeds.ts';
import { INTEGRATIONS, type Integration } from '../../shared/integrations.ts';
import { fieldKind, fieldLabel, THRESHOLDS, UI_SETUP } from '../../shared/setup.ts';
import { KINDS } from '../../web/board/ready.ts';
import { type Factory, FACTORIES, type FactoryId } from '../adapter-registry.ts';
import { withConfig } from '../config.ts';
import { demoAdapters } from '../demo.ts';
import { gaps, type Lists } from './registration.ts';

// Adding an integration or a widget means adding it to a handful of lists.
// These tests fail on the ones that used to be easy to forget, with the file
// to open. CONTRIBUTING.md has the steps.

/** Sources no widget or page waits for, and where each shows instead. */
const ELSEWHERE: Record<string, string> = {
  docker: 'Stacks, the app tiles and the container pages',
  system: 'the Server page',
  checks: 'the app tiles and Needs attention',
  truenas: 'the header, Monitor and the Server page',
  weather: 'the Weather page and widget, which ask for a town first',
  autobrr: 'Home, its app tile and its container page',
  tracearr: 'its app tile and its container page',
  backups: 'Home, Monitor and the Server page',
};

/** Widgets that work with no app connected. Wake asks for machines, which are no source. */
const NEED_NO_APP = ['attention', 'apps', 'weather', 'vitals', 'changes', 'notes', 'bookmarks', 'search', 'clocks', 'markets', 'sky', 'chores', 'countdown', 'frame', 'rss', 'releases', 'wake', 'container', 'json'];

const real: Lists = {
  integrations: INTEGRATIONS,
  factories: Object.keys(FACTORIES),
  builtIn: ['docker', 'stats', 'system', 'checks'],
  sourceOf,
  widgets: Object.keys(WIDGET_INFO),
  widgetSources: WIDGET_SOURCES as Record<string, string[]>,
  alsoRead: ALSO_READ as Record<string, string[]>,
  pageSources: PAGE_SOURCES,
  elsewhere: ELSEWHERE,
  needNoApp: NEED_NO_APP,
  kinds: KINDS,
  demo: demoAdapters().map((a) => a.id),
  labeled: (v) => fieldLabel(v) !== v.replace(/_/g, ' ').toLowerCase(),
};

test('every integration and widget is in every list it needs', () => {
  assert.deepEqual(gaps(real), []);
});

/** A made-up integration, "sample", with a widget of its own, in every list. */
const SAMPLE: Integration = { id: 'sample', name: 'Sample', adds: 'A sample.', env: ['SAMPLE_URL'], source: true };
const complete: Lists = {
  integrations: [SAMPLE],
  factories: ['sample'],
  builtIn: [],
  sourceOf: (id) => id,
  widgets: ['samples'],
  widgetSources: { samples: ['sample'] },
  alsoRead: {},
  pageSources: {},
  elsewhere: {},
  needNoApp: [],
  kinds: [['Server', ['samples']]],
  demo: ['sample'],
  labeled: (v) => v === 'SAMPLE_URL',
};

test('each step left out is caught, and says which file to open', () => {
  assert.deepEqual(gaps(complete), [], 'nothing is missing when every step is done');
  const without: [string, Partial<Lists>, RegExp][] = [
    ['the factory', { factories: [] }, /^sample never polls: .*adapter-registry\.ts$/],
    ['the catalog entry', { integrations: [], widgetSources: {}, widgets: [], kinds: [] }, /^sample has a factory .*shared\/integrations\.ts/],
    ['the widget sources', { widgetSources: {}, widgets: [], kinds: [] }, /^sample shows nowhere: .*shared\/feeds\.ts/],
    // Another widget reads the same app, so the app itself shows somewhere.
    ['one widget of two in its sources', { widgets: ['samples', 'more'], kinds: [['Server', ['samples', 'more']]] }, /^nobody is told what the more widget waits for: .*shared\/feeds\.ts/],
    ['the variables', { integrations: [{ ...SAMPLE, env: [] }] }, /^sample has nothing to fill in: .*shared\/integrations\.ts/],
    ['a field label', { labeled: () => false }, /^SAMPLE_URL has no label in Settings: .*shared\/setup\.ts$/],
    ['the gallery section', { kinds: [] }, /^samples is in 0 gallery sections: .*ready\.ts$/],
    ['demo data', { demo: [] }, /^the samples widget is empty in demo mode: .*server\/demo\.ts$/],
  ];
  for (const [step, change, says] of without) {
    const found = gaps({ ...complete, ...change });
    assert.equal(found.length, 1, `without ${step}: ${JSON.stringify(found)}`);
    assert.match(found[0], says, `without ${step}`);
  }
});

test('a source without a factory does not compile', () => {
  const { glances: _left, ...rest } = FACTORIES;
  // @ts-expect-error `npm run typecheck` fails here if a missing factory ever becomes legal again
  const incomplete: Record<FactoryId, Factory> = rest;
  assert.equal('glances' in incomplete, false);
});

test('the values Settings asks for are the ones that turn an integration on', async () => {
  // Nothing is fetched: this only builds each adapter from made-up values.
  const value = (v: string) => (v === 'CALENDAR_URLS' ? 'https://calendar.invalid/a.ics' : /^urls?$/.test(fieldKind(v)) ? 'http://127.0.0.1:9' : /_(LAT|LON)$/.test(v) ? '1' : 'made-up');
  for (const i of INTEGRATIONS.filter((x) => (x.source || sourceOf(x.id) !== x.id) && UI_SETUP.has(x.id))) {
    const id = sourceOf(i.id) as FactoryId;
    const made = await withConfig(Object.fromEntries(i.env.map((v) => [v, value(v)])), async () => FACTORIES[id]());
    assert(made, `${i.id} stays off with ${i.env.join(' and ')} set: server/config.ts doesn't turn those into config.${id}, or its FACTORIES line reads something else`);
    assert.equal(made.adapter.id, id, `the ${i.id} adapter reports as ${made.adapter.id}, so nothing that reads ${id} gets its data`);
  }
});

test('every variable the server reads is written down', () => {
  const config = readFileSync('server/config.ts', 'utf8');
  const read = new Set([...config.matchAll(/\b(?:str|fromEnv)\('([A-Z][A-Z0-9_]+)'/g)].map((m) => m[1]));
  assert(read.size > 100, `found only ${read.size} variables in server/config.ts, so this test no longer sees them`);
  const docs = ['CONFIGURATION', 'INTEGRATIONS', 'INSTALL', 'BACKUP'].map((f) => readFileSync(`docs/${f}.md`, 'utf8')).join('\n');
  // Saved by Patchboard itself, set by the image, or kept for installs from before Settings connected Trakt.
  const internal = new Set(['PATCHBOARD_PASSWORD_HASH', 'STATIC_DIR', 'TRAKT_ACCESS_TOKEN', 'TRAKT_CLIENT_SECRET', 'TRAKT_REDIRECT_URI']);
  const missing = [...read].filter((v) => !internal.has(v) && !new RegExp(`\\b${v}\\b`).test(docs) && !THRESHOLDS.some((t) => t.name === v));
  assert.deepEqual(missing, [], 'add these to docs/CONFIGURATION.md, or to their integration in shared/integrations.ts');
});

test('a widget type is a key of one list, so its name, sizes and options cannot be left out', () => {
  // @ts-expect-error a widget with no WIDGET_INFO entry does not compile
  const incomplete: Record<WidgetType, unknown> = { apps: {} };
  assert.ok(incomplete);
});
