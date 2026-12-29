import './isolate.ts';
import { strict as assert } from 'node:assert';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, test } from 'node:test';
import { config } from '../config.ts';
import { beforeFolders, confirmRestore, finishRestore, lastRestore, moveBack, moveIn, type Plan, readPlan, writePlan } from '../swap.ts';

// The move itself, stopped before every single rename, as a power cut would,
// and started again. Whatever was cut, the folder ends as all old or all new.

const dir = config.dataDir;
mkdirSync(dir, { recursive: true });
const put = (path: string, text: string) => (mkdirSync(join(dir, path, '..'), { recursive: true }), writeFileSync(join(dir, path), text));

const OLD = { 'patchboard.db': 'old db', 'patchboard.db-wal': 'old wal', 'patchboard.db-shm': 'old shm', 'secret.key': 'old key', 'icons/a.png': 'old icon', 'app-icon/color-64.png': 'old mark' };
const NEW = { 'patchboard.db': 'new db', 'secret.key': 'new key', 'icons/b.png': 'new icon' };
const PLAN: Plan = { id: 'abc', step: 'ready', from: 'restore/staged-1', brings: ['patchboard.db', 'secret.key', 'icons'], kind: 'backup', made: '2026-12-01T10:00:00.000Z', who: 'admin' };

/** What the live folder holds, the work and the kept copy aside. */
function live(): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (at: string) => {
    for (const f of readdirSync(join(dir, at))) {
      const path = at ? `${at}/${f}` : f;
      if (path === 'restore' || path === 'icon-cache' || path.startsWith('before-restore-')) continue;
      if (statSync(join(dir, path)).isDirectory()) walk(path);
      else out[path] = readFileSync(join(dir, path), 'utf8');
    }
  };
  walk('');
  return out;
}

beforeEach(() => {
  for (const f of readdirSync(dir)) rmSync(join(dir, f), { recursive: true, force: true });
  for (const [k, v] of Object.entries(OLD)) put(k, v);
  for (const [k, v] of Object.entries(NEW)) put(`restore/staged-1/${k}`, v);
  put('icon-cache/x.png', 'cached');
  writePlan(PLAN);
});

/** Runs `move`, stopped before its nth rename. False once it has fewer. */
function cut(n: number, move: (step: () => void) => void): boolean {
  let at = 0;
  try {
    move(() => {
      if (at++ === n) throw new Error('power cut');
    });
    return false;
  } catch (e) {
    assert.equal((e as Error).message, 'power cut');
    return true;
  }
}

test('the new files go in, the old ones are kept, and the server listening makes it final', () => {
  finishRestore();
  assert.deepEqual(live(), NEW);
  assert.equal(readPlan()?.step, 'trying');
  assert.equal(readFileSync(join(dir, 'before-restore-abc/patchboard.db-wal'), 'utf8'), 'old wal');
  put('before-restore-aaa/patchboard.db', 'older still');
  assert.equal(confirmRestore()?.who, 'admin');
  assert.equal(readPlan(), null);
  assert.deepEqual([lastRestore()?.ok, lastRestore()?.made], [true, PLAN.made]);
  assert.deepEqual(beforeFolders(), ['before-restore-abc'], 'one copy is kept, the newest');
  assert.equal(existsSync(join(dir, 'restore/staged-1')), false);
  assert.equal(confirmRestore(), null, 'once');
  finishRestore();
  assert.deepEqual(live(), NEW, 'the next start moves nothing');
});

test('cut before any step going in, the next start finishes', () => {
  for (let n = 0; ; n++) {
    const more = cut(n, (step) => moveIn(PLAN, step));
    if (more) finishRestore();
    assert.deepEqual(live(), NEW, `cut at ${n}`);
    if (!more) {
      assert.ok(n >= 9, `${n} steps`);
      break;
    }
    // From the top, for the next step.
    moveBack(PLAN);
    assert.deepEqual(live(), OLD, `and back from ${n}`);
    writePlan(PLAN);
  }
});

test('a start that never got as far as listening puts everything back', () => {
  finishRestore();
  // The restored server opened its database, wrote beside it, and stopped.
  put('patchboard.db-wal', 'new wal');
  put('app-icon/color-64.png', 'made by the failed start');
  finishRestore();
  assert.deepEqual(live(), OLD);
  assert.deepEqual([lastRestore()?.ok, lastRestore()?.why], [false, 'start']);
  assert.deepEqual([readPlan(), beforeFolders(), existsSync(join(dir, 'restore/staged-1'))], [null, [], false]);
});

test('cut before any step going back, the next start finishes going back', () => {
  for (let n = 0; ; n++) {
    moveIn(PLAN);
    put('patchboard.db-wal', 'new wal');
    writePlan({ ...PLAN, step: 'undoing' });
    const more = cut(n, (step) => moveBack(PLAN, step));
    if (more) finishRestore();
    assert.deepEqual(live(), OLD, `cut at ${n}`);
    if (!more) {
      assert.ok(n >= 7, `${n} steps`);
      break;
    }
    for (const [k, v] of Object.entries(NEW)) put(`restore/staged-1/${k}`, v);
  }
});

test('what was there before can be put back whole, its unsaved database pages included', () => {
  finishRestore();
  confirmRestore();
  put('patchboard.db-wal', 'new wal');
  writePlan({ id: 'def', step: 'ready', from: 'before-restore-abc', brings: Object.keys(OLD).map((k) => k.split('/')[0]), kind: 'before', who: 'admin' });
  finishRestore();
  assert.deepEqual(live(), OLD);
  confirmRestore();
  assert.deepEqual(beforeFolders(), ['before-restore-def'], 'and what it replaced is kept in turn');
  assert.equal(readFileSync(join(dir, 'before-restore-def/patchboard.db-wal'), 'utf8'), 'new wal');
});

test('putting back can be undone too, cut anywhere, and both copies stay whole', () => {
  const back: Plan = { id: 'def', step: 'ready', from: 'before-restore-abc', brings: ['patchboard.db', 'patchboard.db-wal', 'patchboard.db-shm', 'secret.key', 'icons', 'app-icon'], kind: 'before', who: 'admin' };
  finishRestore();
  confirmRestore();
  put('patchboard.db-wal', 'new wal');
  const now = live();
  for (let n = 0; ; n++) {
    moveIn(back);
    // The start took these pages in and tidied up, then failed.
    rmSync(join(dir, 'patchboard.db-wal'));
    writePlan({ ...back, step: 'undoing' });
    const more = cut(n, (step) => moveBack(back, step));
    // Cut again just before the last note is written.
    moveBack(back);
    finishRestore();
    assert.deepEqual(live(), now, `cut at ${n}`);
    assert.equal(readFileSync(join(dir, 'before-restore-abc/patchboard.db'), 'utf8'), 'old db');
    if (!more) break;
    put('before-restore-abc/patchboard.db-wal', 'old wal');
  }
});

test('a damaged plan moves nothing', () => {
  writeFileSync(join(dir, 'restore/plan.json'), '{"id":');
  finishRestore();
  assert.deepEqual(live(), OLD);
  assert.equal(existsSync(join(dir, 'restore/plan.json')), false);
});
