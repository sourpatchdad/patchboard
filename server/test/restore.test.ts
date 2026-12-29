import './isolate.ts';
import { strict as assert } from 'node:assert';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

// A database of its own, so the setup written here is this test's.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'pb-restore-'));
const { kvGet, kvSet } = await import('../db.ts');
const { applySetup, checkSetup, exportSetup, RESTORE_STAGES } = await import('../restore.ts');
const { describeThresholds, saveValues } = await import('../setup.ts');

const KEYS = ['board', 'boards', 'app-order', 'pages', 'brand', 'board-notes', 'integration-settings', 'secrets'];
/** Everything a restore can touch, as it stands in the database and in memory. */
const state = () => JSON.stringify({ kv: KEYS.map((k) => kvGet(k) ?? null), thresholds: describeThresholds().find((t) => t.name === 'POOL_WARN_PCT')?.value });

function seed() {
  kvSet('brand', { name: 'Tank' });
  kvSet('pages', {});
  kvSet('board-notes', { 'home.n1': { text: '- [ ] Milk', at: 1 } });
  saveValues({ POOL_WARN_PCT: '80' });
}

/** The seeded setup with every part changed, as a file from another server. */
function otherFile() {
  const file = exportSetup();
  return { ...file, brand: { name: 'Shed' }, notes: { 'home.n1': { text: '- [x] Milk', at: 2 } }, thresholds: { POOL_WARN_PCT: '70' } };
}

test('a restore that fails at any stage leaves the setup that was there', () => {
  seed();
  const before = state();
  const checked = checkSetup(otherFile(), { demo: false });
  assert.ok('plan' in checked, 'the file checks out');
  for (const stage of RESTORE_STAGES) {
    assert.throws(
      () =>
        applySetup(checked.plan, (s) => {
          if (s === stage) throw new Error(`disk full at ${stage}`);
        }),
      /disk full/,
    );
    assert.equal(state(), before, `after a failure at ${stage}`);
  }
});

test('a restore that works changes every part at once', () => {
  seed();
  const checked = checkSetup(otherFile(), { demo: false });
  assert.ok('plan' in checked);
  applySetup(checked.plan);
  assert.deepEqual(kvGet('brand'), { name: 'Shed' });
  assert.equal(kvGet<Record<string, { text: string }>>('board-notes')?.['home.n1'].text, '- [x] Milk');
  assert.equal(describeThresholds().find((t) => t.name === 'POOL_WARN_PCT')?.value, '70');
});

test('a setup file names its format, and one from a newer Patchboard is refused before anything changes', () => {
  seed();
  const before = state();
  assert.equal(exportSetup().version, 1);
  const newer = checkSetup({ ...otherFile(), version: 2 }, { demo: false });
  assert.ok('error' in newer);
  assert.match(newer.error, /newer Patchboard/);
  for (const bad of ['1', 0, 1.5, null]) {
    const r = checkSetup({ ...otherFile(), version: bad }, { demo: false });
    // null reads as a file from before versions; the rest are refused.
    if (bad === null) assert.ok('plan' in r);
    else assert.ok('error' in r, `version ${JSON.stringify(bad)}`);
  }
  // A file from before the version was written reads as format 1.
  const { version: _, ...old } = otherFile();
  assert.ok('plan' in checkSetup(old, { demo: false }));
  assert.equal(state(), before);
});

const { previewSetup, readSetup, setupFileName } = await import('../restore.ts');
const { stringify } = await import('yaml');
const none = { secret: () => false, icon: () => false };

test('Preview and Replace read a file the same way: one reader, the same refusals', () => {
  seed();
  for (const [text, status] of [['not: [json', 400], [JSON.stringify({ patchboard: 'other' }), 400], [JSON.stringify({ patchboard: 'setup', version: 99 }), 400], ['x'.repeat(5 * 1024 * 1024 + 1), 413]] as const) {
    const r = readSetup(text, { demo: false });
    assert.ok('error' in r && r.status === status, text.slice(0, 30));
    // The restore's own check says the same, for the files that parse.
    if (status === 400 && text.startsWith('{')) assert.equal((checkSetup(JSON.parse(text), { demo: false }) as { error: string }).error, (r as { error: string }).error);
  }
  const other = otherFile();
  const json = readSetup(JSON.stringify(other), { demo: false });
  const yaml = readSetup(stringify(other), { demo: false });
  assert.ok('plan' in json && 'plan' in yaml);
  assert.deepEqual(previewSetup(json.plan, none), previewSetup(yaml.plan, none), 'JSON and YAML preview alike');
});

test('the preview counts what the file brings, and says when notes and thresholds stay', () => {
  const file = {
    patchboard: 'setup',
    version: 1,
    exportedAt: '2026-12-21T21:14:00.000Z',
    board: { version: 1, widgets: [{ id: 'a', type: 'speed', size: 's' }, { id: 'b', type: 'attention', size: 'm' }] },
    boards: [{ id: 'garage', board: { version: 1, widgets: [{ id: 'c', type: 'speed', size: 's' }] } }],
    apps: { groups: ['Media', 'Home'], apps: { Media: ['Plex', 'Sonarr'], Home: ['Home Assistant'] }, added: [{ name: 'Mealie', group: 'Home', url: 'http://mealie:9000' }] },
    pages: { server: { hide: [] } },
    brand: { name: 'Shed' },
  };
  const r = readSetup(JSON.stringify(file), { demo: false });
  assert.ok('plan' in r, JSON.stringify(r));
  const p = previewSetup(r.plan, none);
  assert.deepEqual(
    { ...p },
    { exportedAt: '2026-12-21T21:14:00.000Z', name: 'Shed', boards: 2, widgets: 3, apps: 4, groups: 2, pages: Object.keys(r.plan.pages).length, notes: null, thresholds: null, menu: null, missingSecrets: 0, missingIcons: 0 },
  );
  const withNotes = readSetup(JSON.stringify({ ...file, notes: {}, thresholds: { POOL_WARN_PCT: '75' } }), { demo: false });
  assert.ok('plan' in withNotes);
  const q = previewSetup(withNotes.plan, none);
  assert.equal(q.notes, 0, 'an empty map replaces the notes here with none');
  assert.equal(q.thresholds, 1);
  const empty = readSetup(JSON.stringify({ ...file, thresholds: {} }), { demo: false });
  assert.ok('plan' in empty);
  assert.equal(previewSetup(empty.plan, none).thresholds, null, 'an empty map changes nothing, so the thresholds here stay');
});

test('the preview counts secrets and uploaded icons this server lacks, never their names or values', () => {
  const file = {
    patchboard: 'setup',
    board: { version: 1, widgets: [{ id: 'j', type: 'json', size: 's', config: { json: JSON.stringify({ title: 'T', interval: 60, url: 'http://x/api?key=${secret:W_HOME_J_KEY}', headers: { Authorization: 'Bearer ${secret:SHARED}' }, fields: [{ label: 'n', path: 'n', format: 'number' }] }) } }] },
    apps: { groups: ['G'], apps: { G: ['A', 'B'] }, icons: { A: '/api/icons/0123456789abcdef.png', B: '/api/icons/fedcba9876543210.svg' } },
  };
  const r = readSetup(JSON.stringify(file), { demo: false });
  assert.ok('plan' in r, JSON.stringify(r));
  const p = previewSetup(r.plan, { secret: (n) => n === 'SHARED', icon: (f) => f.startsWith('0123') });
  assert.equal(p.missingIcons, 1);
  assert.ok(!JSON.stringify(p).includes('W_HOME') && !JSON.stringify(p).includes('0123'), 'counts only');
  // The json widget's validator may move or keep the references; what reaches the plan is what counts.
  const refs = new Set([...JSON.stringify(r.plan.board).matchAll(/\$\{secret:([A-Z0-9_]+)\}/g)].map((m) => m[1]));
  assert.ok(refs.has('SHARED') && refs.size > 1, [...refs].join());
  assert.equal(p.missingSecrets, refs.size - 1);
});

test('setup file names carry the time, so two from one day differ', () => {
  const a = setupFileName(new Date(2026, 11, 21, 9, 5));
  const b = setupFileName(new Date(2026, 11, 21, 21, 14));
  assert.equal(a, 'patchboard-setup-2026-12-21-0905');
  assert.equal(b, 'patchboard-setup-2026-12-21-2114');
});

test('a setup file carries what this version does not know, and says so', () => {
  const home = { version: 1, widgets: [{ id: 'attention', type: 'attention', size: 'm' }, { id: 'new-1', type: 'fromthefuture', size: 'm', config: { deep: [1] } }] };
  const extra = { version: 1, name: 'Garage', later: true, widgets: [{ id: 'new-1', type: 'fromthefuture', size: 'm' }] };
  const odd = { version: 9, name: 'Attic', rows: [] };
  kvSet('board', home);
  kvSet('boards', [{ id: 'garage', board: extra }, { id: 'attic', board: odd }]);
  const file = JSON.stringify({ ...exportSetup(), macros: [1], 'bad <b>': 2 });
  kvSet('board', null);
  kvSet('boards', null);
  const r = readSetup(file, { demo: false });
  assert.ok('plan' in r, JSON.stringify(r));
  const p = previewSetup(r.plan, none);
  assert.equal(p.unknownWidgets, 2);
  assert.equal(p.unreadBoards, 1);
  assert.deepEqual(p.unknownParts, ['macros', 'bad b']);
  applySetup(r.plan);
  assert.deepEqual(kvGet('board'), home);
  assert.deepEqual(kvGet('boards'), [{ id: 'garage', board: extra }, { id: 'attic', board: odd }]);

  // Home that can't be read travels too, and doesn't come back as the default.
  kvSet('board', odd);
  const again = readSetup(JSON.stringify(exportSetup()), { demo: false });
  assert.ok('plan' in again, JSON.stringify(again));
  kvSet('board', null);
  applySetup(again.plan);
  assert.deepEqual(kvGet('board'), odd);

  // A board this version can read after all joins the others.
  const readable = readSetup(JSON.stringify({ patchboard: 'setup', unreadBoards: [{ id: 'attic', board: extra }] }), { demo: false });
  assert.ok('plan' in readable);
  assert.deepEqual(readable.plan.boards, [{ id: 'attic', board: extra }]);
  assert.ok('error' in readSetup(JSON.stringify({ patchboard: 'setup', boards: [{ id: 'attic', board: extra }], unreadBoards: [{ id: 'attic', board: odd }] }), { demo: false }));
  kvSet('board', null);
  kvSet('boards', null);
});

test('a setup file brings back every layout a board and the apps have, and a file from before them still opens', () => {
  const widgets = [{ id: 'attention', type: 'attention', size: 'm' }, { id: 'apps', type: 'apps', size: 'w', span: 2, config: { style: 'tiles', groups: 'Media', across: '4' } }];
  const board = { version: 1, columns: 4, fit: true, look: { theme: 'forest' }, widgets, phone: ['apps', 'attention'], narrow: { 2: [{ id: 'apps', span: 2 }, { id: 'attention', column: 1 }], 3: [{ id: 'attention' }] } };
  const apps = { groups: ['Media'], apps: { Media: ['Made up'] }, added: [{ name: 'Made up', group: 'Media', href: 'http://made-up.lan', check: true }], phone: { groups: ['Media'], apps: { Media: ['Made up'] } } };
  kvSet('board', board);
  kvSet('boards', [{ id: 'media', board: { ...board, name: 'Media' } }]);
  kvSet('app-order', apps);
  const file = JSON.stringify(exportSetup());
  for (const k of ['board', 'boards', 'app-order']) kvSet(k, null);
  const r = readSetup(file, { demo: false });
  assert.ok('plan' in r, JSON.stringify(r));
  applySetup(r.plan);
  assert.deepEqual(kvGet('board'), board);
  assert.deepEqual(kvGet('boards'), [{ id: 'media', board: { ...board, name: 'Media' } }]);
  assert.deepEqual(kvGet('app-order'), apps);

  // As 1.30 wrote it: no version, no notes, no layouts of their own.
  const old = readSetup(JSON.stringify({ patchboard: 'setup', exportedAt: '2026-10-01T08:00:00.000Z', board: { version: 1, widgets: [{ id: 'attention', type: 'attention', size: 'm' }] }, boards: [], apps: null, pages: {}, brand: { name: 'Old' } }), { demo: false });
  assert.ok('plan' in old, JSON.stringify(old));
  applySetup(old.plan);
  assert.deepEqual(kvGet('board'), { version: 1, widgets: [{ id: 'attention', type: 'attention', size: 'm' }] });
  for (const k of ['board', 'boards', 'app-order']) kvSet(k, null);
});
