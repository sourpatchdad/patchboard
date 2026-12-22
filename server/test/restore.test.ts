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
