import './isolate.ts';
import { strict as assert } from 'node:assert';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { type Board, DEFAULT_BOARD, EMPTY_BOARD, HOME_ID } from '../../shared/board.ts';
import { boardChanges, readChanges } from '../../shared/boardchange.ts';
import { getBoard, putBoard, removeBoard, savedHome, saveHome } from '../boards.ts';
import { config } from '../config.ts';
import { kvGet, kvSet, transaction } from '../db.ts';
import { applySetup, checkSetup, exportSetup } from '../restore.ts';
import { COPY, copyBeforeChange, VERSIONS, versionOf, versionsOf } from '../versions.ts';

const nat = { who: 'nat' };
const board = (name: string, ...ids: string[]): Board => ({ version: 1, name, columns: 3, widgets: [{ id: 'attention', type: 'attention', size: 'm' }, ...ids.map((id) => ({ id, type: id.split('-')[0] as never, size: 'm' as const }))] });
const kindsOf = (id: string) => versionsOf(id, getBoard(id)!.custom ? getBoard(id)!.board : null).map((v) => v.changes.map((c) => c.kind).join('+'));

test('what changed is told by widget, and only what a person did', () => {
  const a = board('A', 'weather', 'notes-1', 'clocks', 'uptime');
  const w = (id: string) => a.widgets.find((x) => x.id === id)!;
  assert.deepEqual(boardChanges(a, a), []);
  // One card carried to the front is one card moved, not four.
  assert.deepEqual(boardChanges(a, { ...a, widgets: [w('attention'), w('uptime'), w('weather'), w('notes-1'), w('clocks')] }), [{ kind: 'moved', widgets: [{ type: 'uptime' }] }]);
  assert.deepEqual(boardChanges(a, { ...a, widgets: a.widgets.map((x) => (x.id === 'weather' ? { ...x, span: 2 } : x)) }), [{ kind: 'size', widgets: [{ type: 'weather' }] }]);
  assert.deepEqual(boardChanges(a, { ...a, widgets: a.widgets.map((x) => (x.id === 'weather' ? { ...x, config: { title: 'Out' } } : x)) }), [{ kind: 'settings', widgets: [{ type: 'weather', title: 'Out' }] }]);
  assert.deepEqual(boardChanges(a, { ...a, name: 'B', look: { theme: 'slate' } }).map((c) => c.kind), ['name', 'look']);
  const many = boardChanges(board('A'), board('A', 'weather', 'clocks', 'uptime', 'notes-1', 'notes-2'));
  assert.equal(many[0].widgets!.length, 3);
  assert.equal(many[0].more, 2);
  assert.deepEqual(boardChanges(a, { ...a, later: 1 } as Board), [{ kind: 'other' }], 'a field this version does not know');
  assert.deepEqual(readChanges([{ kind: 'teleported', widgets: [{ type: 'x' }] }, null]), [{ kind: 'other' }, { kind: 'other' }]);
});

test('a save keeps the board it replaced, and says what changed', () => {
  kvSet('board', { ...board('Mine', 'weather') });
  const first = savedHome()!;
  assert.deepEqual(versionsOf(HOME_ID, first), [], 'nothing until the first save');
  putBoard(HOME_ID, board('Mine', 'weather', 'clocks'), nat);
  const list = versionsOf(HOME_ID, savedHome());
  assert.deepEqual(kindsOf(HOME_ID), ['added', 'first']);
  assert.equal(list[0].now, true);
  assert.equal(list[0].who, 'nat');
  assert.deepEqual(versionOf(HOME_ID, list[1].id)!.data, first, 'the board from before is there, whole');
  putBoard(HOME_ID, board('Mine', 'weather', 'clocks'), nat);
  assert.equal(versionsOf(HOME_ID, savedHome()).length, 2, 'saving the same board again is no version');
});

test('a reset is a version, and Home can go back from it and to it', () => {
  const was = savedHome()!;
  removeBoard(HOME_ID, nat);
  const [reset, before] = versionsOf(HOME_ID, null);
  assert.deepEqual(reset.changes, [{ kind: 'default' }]);
  assert.equal(reset.now, true);
  assert.equal(versionOf(HOME_ID, reset.id)!.data, null);
  assert.deepEqual(versionOf(HOME_ID, before.id)!.data, was);
  assert.deepEqual(getBoard(HOME_ID)!.board, DEFAULT_BOARD);
});

test('an older Patchboard that saved in between loses nothing', () => {
  // It knows nothing of the table: it writes the board and that is all.
  kvSet('board', board('Older one', 'uptime'));
  putBoard(HOME_ID, board('Older one', 'uptime', 'clocks'), nat);
  const list = versionsOf(HOME_ID, savedHome());
  assert.deepEqual(list.slice(0, 2).map((v) => v.changes[0].kind), ['added', 'other']);
  assert.equal((versionOf(HOME_ID, list[1].id)!.data as Board).name, 'Older one');
});

test('twenty versions, and the first one besides', () => {
  kvSet('boards', [{ id: 'media', board: board('Media') }]);
  for (let i = 0; i < 30; i++) putBoard('media', board(`Media ${i}`), nat);
  const list = versionsOf('media', getBoard('media')!.board);
  assert.equal(list.length, VERSIONS + 1);
  assert.deepEqual(list.at(-1)!.changes, [{ kind: 'first' }]);
  assert.equal((versionOf('media', list.at(-1)!.id)!.data as Board).name, 'Media');
  assert.equal((versionOf('media', list.at(-2)!.id)!.data as Board).name, 'Media 10');
});

test('one color tried after another is one version', () => {
  kvSet('boards', [{ id: 'hue', board: board('Hue') }]);
  for (const accent of ['#111111', '#222222', '#333333']) putBoard('hue', { ...board('Hue'), look: { accent } }, nat);
  const list = versionsOf('hue', getBoard('hue')!.board);
  assert.deepEqual(list.map((v) => v.changes[0].kind), ['look', 'first']);
  assert.equal((versionOf('hue', list[0].id)!.data as Board).look!.accent, '#333333');
  putBoard('hue', { ...board('Hue'), look: { accent: '#444444' } }, { who: 'sam' });
  assert.equal(versionsOf('hue', getBoard('hue')!.board).length, 3, "somebody else's is their own");
});

test('a deleted board takes its versions along, and a new one at its address has none of them', () => {
  removeBoard('hue', nat);
  assert.deepEqual(versionsOf('hue', null), []);
  putBoard('hue', board('Another'), nat);
  assert.deepEqual(versionsOf('hue', getBoard('hue')!.board), []);
});

test('a key typed into a widget is in no version', () => {
  const json = (key: string) => JSON.stringify({ title: 'T', url: `https://nas.lan/api?apikey=${key}`, headers: { 'X-Api-Key': key }, interval: 60, fields: [{ label: 'n', path: 'n', format: 'number' }] });
  // As a board from before keys were moved out: the key is in it.
  kvSet('boards', [{ id: 'api', board: { ...board('Api'), widgets: [...EMPTY_BOARD.widgets, { id: 'json-1', type: 'json', size: 's', config: { json: json('synthetic-old') } }] } }]);
  putBoard('api', { ...board('Api two'), widgets: [...EMPTY_BOARD.widgets, { id: 'json-1', type: 'json', size: 's', config: { json: json('synthetic-new') } }] }, nat);
  const all = versionsOf('api', getBoard('api')!.board).map((v) => JSON.stringify(versionOf('api', v.id)));
  assert.equal(all.length, 2);
  assert.ok(all.every((v) => v.includes('secret:') && !v.includes('synthetic-')), 'only where the key went');
});

test('a version keeps what a newer Patchboard added to the board', () => {
  kvSet('boards', [{ id: 'later', board: { ...board('Later'), fromLater: { a: 1 } } }]);
  putBoard('later', board('Later', 'clocks'), nat);
  assert.deepEqual((versionOf('later', versionsOf('later', getBoard('later')!.board)[1].id)!.data as { fromLater: unknown }).fromLater, { a: 1 });
  kvSet('boards', [{ id: 'api', board: board('Api') }]);
});

test('a save that fails partway keeps no version of it', () => {
  const n = versionsOf('api', getBoard('api')!.board).length;
  assert.throws(() => transaction(() => {
    saveHome(board('Lost'), { who: 'nat', how: { kind: 'imported' } });
    throw new Error('disk full');
  }));
  assert.notEqual(savedHome()?.name, 'Lost');
  assert.ok(!versionsOf(HOME_ID, savedHome()).some((v) => (versionOf(HOME_ID, v.id)!.data as Board | null)?.name === 'Lost'));
  assert.equal(versionsOf('api', getBoard('api')!.board).length, n);
});

test('restoring a setup file is a version of each board it replaces', () => {
  putBoard(HOME_ID, board('Mine', 'weather'), nat);
  const checked = checkSetup({ patchboard: 'setup', version: 1, board: board('From the file', 'clocks'), boards: [{ id: 'api', board: board('Api from the file') }] }, { demo: false });
  assert.ok('plan' in checked);
  applySetup(checked.plan, undefined, 'nat');
  for (const id of [HOME_ID, 'api']) {
    const list = versionsOf(id, getBoard(id)!.board);
    assert.deepEqual(list[0].changes, [{ kind: 'imported' }]);
    assert.equal(list[0].now, true);
  }
  assert.equal((versionOf(HOME_ID, versionsOf(HOME_ID, savedHome())[1].id)!.data as Board).name, 'Mine');
});

test('the setup is copied once, before anything changes, as a file any version restores', () => {
  kvSet('boards-copied', null);
  const file = join(config.dataDir, COPY);
  rmSync(file, { force: true });
  assert.equal(copyBeforeChange(exportSetup), file);
  const copy = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(copy.board, kvGet('board'));
  assert.ok('plan' in checkSetup(copy, { demo: false }));
  assert.equal(copyBeforeChange(() => assert.fail('copied twice')), null);
  // Gone by hand: it isn't made again from boards that have changed since.
  rmSync(file);
  assert.equal(copyBeforeChange(exportSetup), null);
  assert.ok(!existsSync(file));
});

test('a new install has nothing to copy, and says so by doing nothing', () => {
  for (const k of ['board', 'boards', 'boards-copied']) kvSet(k, null);
  assert.equal(copyBeforeChange(exportSetup), null);
  assert.ok(!existsSync(join(config.dataDir, COPY)));
  kvSet('board', board('Later'));
  assert.equal(copyBeforeChange(exportSetup), null, 'its boards were never an older version’s');
});

test('a write inside a write lands with it, and one that fails takes back only itself', () => {
  assert.throws(() => transaction(() => {
    transaction(() => kvSet('part-one', 1));
    throw new Error('no');
  }), /no/);
  assert.equal(kvGet('part-one') ?? null, null, 'the outer one failed, so nothing landed');
  transaction(() => {
    kvSet('part-one', 1);
    assert.throws(() => transaction(() => (kvSet('part-two', 2), assert.fail('no'))), /no/);
  });
  assert.deepEqual([kvGet('part-one'), kvGet('part-two') ?? null], [1, null]);
});
