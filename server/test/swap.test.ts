import './isolate.ts';
import { strict as assert } from 'node:assert';
import fs, { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { beforeEach, mock, test } from 'node:test';
import { config } from '../config.ts';
import { beforeFolders, confirmRestore, fingerprint, finishRestore, lastRestore, moveBack, moveIn, type Plan, readPlan, writePlan } from '../swap.ts';

// The move itself, stopped before every single rename, as a power cut would,
// and started again. Whatever was cut, the folder ends as all old or all new.

const dir = config.dataDir;
mkdirSync(dir, { recursive: true });
const put = (path: string, text: string) => (mkdirSync(join(dir, path, '..'), { recursive: true }), writeFileSync(join(dir, path), text));

const OLD = { 'patchboard.db': 'old db', 'patchboard.db-wal': 'old wal', 'patchboard.db-shm': 'old shm', 'secret.key': 'old key', 'icons/a.png': 'old icon', 'app-icon/color-64.png': 'old mark' };
const NEW = { 'patchboard.db': 'new db', 'secret.key': 'new key', 'icons/b.png': 'new icon' };
for (const [k, v] of Object.entries(NEW)) put(`restore/staged-1/${k}`, v);
const PLAN: Plan = { id: 'abc', step: 'ready', from: 'restore/staged-1', brings: ['patchboard.db', 'secret.key', 'icons'], holds: fingerprint(join(dir, 'restore/staged-1')), kind: 'backup', made: '2026-12-01T10:00:00.000Z', who: 'admin' };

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
    writePlan({ ...PLAN, step: 'moving' });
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
  writePlan({ id: 'def', step: 'ready', from: 'before-restore-abc', brings: Object.keys(OLD).map((k) => k.split('/')[0]), holds: fingerprint(join(dir, 'before-restore-abc')), kind: 'before', who: 'admin' });
  finishRestore();
  assert.deepEqual(live(), OLD);
  confirmRestore();
  assert.deepEqual(beforeFolders(), ['before-restore-def'], 'and what it replaced is kept in turn');
  assert.equal(readFileSync(join(dir, 'before-restore-def/patchboard.db-wal'), 'utf8'), 'new wal');
});

test('putting back can be undone too, cut anywhere, and both copies stay whole', () => {
  const back: Plan = { id: 'def', step: 'ready', from: 'before-restore-abc', brings: ['patchboard.db', 'patchboard.db-wal', 'patchboard.db-shm', 'secret.key', 'icons', 'app-icon'], holds: '', kind: 'before', who: 'admin' };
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

test('files damaged since they were checked are never put in place', () => {
  const staged = (f: string) => join(dir, 'restore/staged-1', f);
  const harm: Record<string, () => void> = {
    'a database cut short': () => truncateSync(staged('patchboard.db'), 3),
    'one byte of it changed': () => writeFileSync(staged('patchboard.db'), 'new dB'),
    'no database': () => rmSync(staged('patchboard.db')),
    'another key': () => writeFileSync(staged('secret.key'), 'bad key'),
    'an empty key': () => truncateSync(staged('secret.key'), 0),
    'no key': () => rmSync(staged('secret.key')),
    'a missing icon': () => rmSync(staged('icons/b.png')),
    'a file nobody put there': () => writeFileSync(staged('icons/c.png'), 'x'),
    'nothing at all': () => rmSync(join(dir, 'restore/staged-1'), { recursive: true }),
  };
  for (const [what, how] of Object.entries(harm)) {
    for (const [k, v] of Object.entries(NEW)) put(`restore/staged-1/${k}`, v);
    rmSync(join(dir, 'restore/staged-1/icons/c.png'), { force: true });
    writePlan(PLAN);
    how();
    finishRestore();
    assert.deepEqual(live(), OLD, what);
    assert.deepEqual([lastRestore()?.ok, lastRestore()?.why], [false, 'damaged'], what);
    assert.deepEqual([readPlan(), beforeFolders(), existsSync(join(dir, 'restore/staged-1'))], [null, [], false], `${what}: and nothing is left for the next start`);
    assert.equal(confirmRestore(), null, what);
  }
});

test('a file lost while a start was cut off brings the old data back, never an empty database', () => {
  writePlan({ ...PLAN, step: 'moving' });
  assert.throws(() =>
    moveIn(PLAN, (what) => {
      if (what === 'in patchboard.db') throw new Error('power cut');
    }),
  );
  rmSync(join(dir, 'restore/staged-1/patchboard.db'));
  assert.equal(existsSync(join(dir, 'patchboard.db')), false, 'the old one is aside');
  finishRestore();
  assert.deepEqual(live(), OLD);
  assert.deepEqual([lastRestore()?.why, readPlan()], ['move', null]);
});

test('cut before any step and any waiting file lost, the folder is still all old or all new', () => {
  const lose = Object.keys(NEW).map((k) => k.split('/')[0]);
  let ends = 0;
  for (const lost of [...lose.map((l) => [l]), lose]) {
    for (let n = 0; ; n++) {
      for (const f of readdirSync(dir)) rmSync(join(dir, f), { recursive: true, force: true });
      for (const [k, v] of Object.entries(OLD)) put(k, v);
      for (const [k, v] of Object.entries(NEW)) put(`restore/staged-1/${k}`, v);
      const had = Object.keys(OLD).map((k) => k.split('/')[0]);
      const plan: Plan = { ...PLAN, step: 'moving', had };
      writePlan(plan);
      const more = cut(n, (step) => moveIn(plan, step));
      if (!more) break;
      const gone = lost.filter((l) => existsSync(join(dir, 'restore/staged-1', l)));
      for (const l of gone) rmSync(join(dir, 'restore/staged-1', l), { recursive: true });
      finishRestore();
      const why = `${lost.join(' and ')} lost at ${n}`;
      assert.deepEqual(live(), gone.length ? OLD : NEW, why);
      if (gone.length) assert.deepEqual([lastRestore()?.why, readPlan(), beforeFolders()], ['move', null, []], why);
      // Going back can be cut off as well.
      ends++;
    }
  }
  assert.ok(ends > 20);
});

test('going back after a lost file, cut anywhere, still ends with everything that was here', () => {
  const had = Object.keys(OLD).map((k) => k.split('/')[0]);
  const plan: Plan = { ...PLAN, step: 'moving', had };
  for (let at = 0; at < 8; at++) {
    for (let n = 0; ; n++) {
      for (const f of readdirSync(dir)) rmSync(join(dir, f), { recursive: true, force: true });
      for (const [k, v] of Object.entries(OLD)) put(k, v);
      for (const [k, v] of Object.entries(NEW)) put(`restore/staged-1/${k}`, v);
      if (!cut(at, (step) => moveIn(plan, step))) return;
      rmSync(join(dir, 'restore/staged-1/secret.key'), { force: true });
      writePlan({ ...plan, step: 'undoing' });
      const more = cut(n, (step) => moveBack(plan, step));
      if (more) finishRestore();
      assert.deepEqual(live(), OLD, `in cut at ${at}, back cut at ${n}`);
      if (!more) break;
    }
  }
});

test('what was here before, damaged since, is not gone back to and is not deleted', () => {
  finishRestore();
  confirmRestore();
  writePlan({ id: 'def', step: 'ready', from: 'before-restore-abc', brings: ['patchboard.db', 'secret.key'], holds: fingerprint(join(dir, 'before-restore-abc')), kind: 'before', who: 'admin' });
  truncateSync(join(dir, 'before-restore-abc/patchboard.db'), 2);
  finishRestore();
  assert.deepEqual(live(), NEW);
  assert.deepEqual([lastRestore()?.why, readPlan(), beforeFolders()], ['damaged', null, ['before-restore-abc']]);
});

test('a disk that fails at the start leaves all of the old data or all of the new', (t) => {
  const { writeSync, renameSync, rmSync: remove } = fs;
  t.after(() => (mock.restoreAll(), syncBuiltinESMExports()));
  mock.method(console, 'error', () => {});
  const full = () => {
    throw Object.assign(new Error('no space'), { code: 'ENOSPC' });
  };
  /** What fails: the nth write of a plan or note, a rename from somewhere, a removal. */
  let write = (_n: number) => false;
  let move = (_from: string) => false;
  let removal = (_path: string) => false;
  let writes = 0;
  mock.method(fs, 'writeSync', (...a: Parameters<typeof writeSync>) => (write(writes++) ? full() : writeSync(...a)));
  mock.method(fs, 'renameSync', (from: string, to: string) => (move(from) ? full() : renameSync(from, to)));
  mock.method(fs, 'rmSync', (...a: Parameters<typeof remove>) => (removal(String(a[0])) ? full() : remove(...a)));
  syncBuiltinESMExports();
  const again = () => {
    [write, move, removal, writes] = [() => false, () => false, () => false, 0];
    for (const f of readdirSync(dir)) remove(join(dir, f), { recursive: true, force: true });
    for (const [k, v] of Object.entries(OLD)) put(k, v);
    for (const [k, v] of Object.entries(NEW)) put(`restore/staged-1/${k}`, v);
    writePlan(PLAN);
    writes = 0;
  };

  // No plan or note can be written from the nth on: before the move, after it, and going back.
  for (const from of [0, 1]) {
    again();
    write = (n) => n >= from;
    finishRestore();
    assert.deepEqual(live(), OLD, `writes fail from ${from}`);
    assert.equal(readPlan(), null, 'and the next start has nothing to do');
    assert.equal(confirmRestore(), null);
  }
  // The new database can't be moved in.
  again();
  move = (from) => from === join(dir, 'restore/staged-1/patchboard.db');
  finishRestore();
  assert.deepEqual(live(), OLD);
  assert.deepEqual([lastRestore()?.why, readPlan()], ['move', null]);

  // Up on the restored data: neither the note nor the tidying up can undo that, now or at the next start.
  again();
  finishRestore();
  write = () => true;
  removal = (path) => path.includes('staged-1') || path.includes('before-restore-');
  put('before-restore-aaa/patchboard.db', 'older still');
  assert.equal(confirmRestore()?.who, 'admin');
  assert.equal(readPlan(), null);
  finishRestore();
  assert.deepEqual(live(), NEW);
  assert.equal(readFileSync(join(dir, 'before-restore-abc/patchboard.db'), 'utf8'), 'old db');
});

test('a damaged plan moves nothing', () => {
  writeFileSync(join(dir, 'restore/plan.json'), '{"id":');
  finishRestore();
  assert.deepEqual(live(), OLD);
  assert.equal(existsSync(join(dir, 'restore/plan.json')), false);
});
