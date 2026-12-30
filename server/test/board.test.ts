import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { attentionInHeader, DEFAULT_BOARD, narrowOrder, phoneOrder, STARTERS, validateBoard } from '../../shared/board.ts';

test("a phone's own order is kept apart from the board's, and survives cards coming and going", () => {
  const widgets = ['attention', 'vitals', 'upcoming', 'notes'].map((id) => ({ id, type: id, size: 'm' }));
  const ids = (b: Parameters<typeof phoneOrder>[0]) => phoneOrder(b).map((w) => w.id);
  // No phone order yet: a phone follows the board.
  const plain = validateBoard({ widgets });
  assert.ok('board' in plain && !('phone' in plain.board));
  assert.deepEqual(ids(plain.board), ['attention', 'vitals', 'upcoming', 'notes']);
  // Arranged on a phone: the board's own order is untouched; unknown and repeated ids are dropped.
  const v = validateBoard({ widgets, phone: ['notes', 'attention', 'gone', 'notes', 7, 'vitals', 'upcoming'] });
  assert.ok('board' in v);
  assert.deepEqual(v.board.widgets.map((w) => w.id), ['attention', 'vitals', 'upcoming', 'notes']);
  assert.deepEqual(v.board.phone, ['notes', 'attention', 'vitals', 'upcoming']);
  assert.deepEqual(ids(v.board), ['notes', 'attention', 'vitals', 'upcoming']);
  // Reordered on a wide screen afterwards: the phone keeps its order.
  assert.deepEqual(ids({ ...v.board, widgets: [...v.board.widgets].reverse() }), ['notes', 'attention', 'vitals', 'upcoming']);
  // A card added on a wide screen lands under the card it follows there; one added first leads.
  const added = [v.board.widgets[0], v.board.widgets[1], { id: 'speed', type: 'speed' as const, size: 's' as const }, ...v.board.widgets.slice(2)];
  assert.deepEqual(ids({ widgets: added, phone: v.board.phone }), ['notes', 'attention', 'vitals', 'speed', 'upcoming']);
  assert.deepEqual(ids({ widgets: [added[2], ...v.board.widgets], phone: v.board.phone }), ['speed', 'notes', 'attention', 'vitals', 'upcoming']);
  // A card removed anywhere is gone from both.
  const fewer = validateBoard({ widgets: widgets.filter((w) => w.id !== 'vitals'), phone: v.board.phone });
  assert.ok('board' in fewer);
  assert.deepEqual(fewer.board.phone, ['notes', 'attention', 'upcoming']);
});

test("a tablet's arrangement is kept apart from the board's, by how many columns fit", () => {
  const widgets = ['attention', 'vitals', 'upcoming', 'notes'].map((id, i) => ({ id, type: id, size: 'm', column: (i % 3) + 1 }));
  const narrow = { 2: [{ id: 'notes', column: 2, span: 1 }, { id: 'gone', column: 1 }, { id: 'vitals', column: 3, span: 9 }, { id: 'notes', column: 1 }, 7, null, { id: 'upcoming', column: 1, span: 2 }], 9: [{ id: 'notes' }], 1: 'no' };
  const v = validateBoard({ widgets, narrow });
  assert.ok('board' in v);
  // The board's own places are untouched. Unknown and repeated cards, and places that don't exist, are dropped.
  assert.deepEqual(v.board.widgets.map((w) => [w.id, w.column]), [['attention', 1], ['vitals', 2], ['upcoming', 3], ['notes', 1]]);
  assert.deepEqual(v.board.narrow, { 2: [{ id: 'notes', column: 2, span: 1 }, { id: 'vitals' }, { id: 'upcoming', column: 1, span: 2 }] });
  assert.deepEqual(narrowOrder(v.board, 2).map((w) => w.id), ['attention', 'notes', 'vitals', 'upcoming']);
  // Another number of columns has none of its own, so it follows the board.
  assert.deepEqual(narrowOrder(v.board, 3).map((w) => w.id), ['attention', 'vitals', 'upcoming', 'notes']);
  // Saved again it is the same, and a board that has none says nothing.
  const again = validateBoard(v.board);
  assert.ok('board' in again);
  assert.deepEqual(again.board, v.board);
  for (const none of [undefined, null, [], 'x', {}, { 2: [] }]) {
    const w = validateBoard({ widgets, narrow: none });
    assert.ok('board' in w && !('narrow' in w.board));
  }
});

test('every starter layout is a board the server accepts as it is', () => {
  for (const st of STARTERS) {
    const v = validateBoard(st.board);
    assert.ok('board' in v, `${st.id}: ${'error' in v ? v.error : ''}`);
    if ('board' in v) assert.deepEqual(v.board, { ...st.board, widgets: st.board.widgets }, st.id);
  }
});

test('Needs attention sits in the header unless the board asks for a card, and the choice survives validation', () => {
  assert.equal(attentionInHeader(DEFAULT_BOARD), true);
  const card = { ...DEFAULT_BOARD, widgets: DEFAULT_BOARD.widgets.map((w) => (w.type === 'attention' ? { ...w, config: { style: 'card' } } : w)) };
  const v = validateBoard(card);
  assert.ok('board' in v);
  assert.equal(attentionInHeader(v.board), false);
  const bogus = validateBoard({ ...DEFAULT_BOARD, widgets: DEFAULT_BOARD.widgets.map((w) => (w.type === 'attention' ? { ...w, config: { style: 'sideways' } } : w)) });
  assert.ok('board' in bogus && attentionInHeader(bogus.board));
});

test('an apps widget can show only some groups, stored one per line', () => {
  const v = validateBoard({ widgets: [{ id: 'apps', type: 'apps', size: 'w', config: { style: 'patchbay', groups: 'Watch & Listen\n\nInfrastructure ' } }] });
  assert.ok(!('error' in v));
  const apps = (v as { board: { widgets: { type: string; config?: Record<string, string> }[] } }).board.widgets.find((w) => w.type === 'apps');
  assert.equal(apps?.config?.groups, 'Watch & Listen\nInfrastructure');
});

test('a widget shows compact or as one number only where it can, and the number must be one it has', async () => {
  const { NUMBERS, viewsOf } = await import('../../shared/board.ts');
  const v = validateBoard({
    widgets: [
      { id: 'attention', type: 'attention', size: 'm' },
      { id: 'vitals', type: 'vitals', size: 's', config: { view: 'number', number: 'memory' } },
      { id: 'speed', type: 'speed', size: 's', config: { view: 'number', number: 'nonsense' } },
      { id: 'upcoming', type: 'upcoming', size: 'm', config: { view: 'compact', number: 'cpu' } },
      { id: 'bookmarks', type: 'bookmarks', size: 'm', config: { view: 'number' } },
      { id: 'notes', type: 'notes', size: 's', config: { view: 'compact' } },
    ],
  });
  assert.ok('board' in v);
  const cfg = Object.fromEntries(v.board.widgets.map((w) => [w.id, w.config]));
  assert.deepEqual(cfg.vitals, { view: 'number', number: 'memory' });
  assert.deepEqual(cfg.speed, { view: 'number' }, 'an unknown number falls back to the default');
  assert.deepEqual(cfg.upcoming, { view: 'compact' }, 'which number only matters for one number');
  assert.equal(cfg.bookmarks, undefined, 'bookmarks has no number');
  assert.equal(cfg.notes, undefined, 'notes has no list to shorten');
  for (const type of Object.keys(NUMBERS)) assert.ok(viewsOf(type as never).some(([x]) => x === 'number'), type);
});

test('a board keeps its own colors, and nothing unsafe in them', () => {
  const ok = validateBoard({ widgets: [], look: { theme: 'forest', scheme: 'light', accent: '#AABBCC' } });
  assert.ok('board' in ok);
  assert.deepEqual(ok.board.look, { theme: 'forest', scheme: 'light', accent: '#aabbcc' });
  const whole = { heading: 'dm', density: 'compact', play: 'gray', lead: 'day', header: { status: 'large', server: 'hidden', clock: 'medium', weather: 'hourly' } };
  const all = validateBoard({ widgets: [], look: whole });
  assert.ok('board' in all);
  assert.deepEqual(all.board.look, whole);
  const junk = validateBoard({ widgets: [], look: { heading: 'x;}', density: 'huge', play: 1, lead: 'me', header: { status: '<b>', clock: null } } });
  assert.ok('board' in junk);
  assert.equal(junk.board.look, undefined);
  // From a newer version: kept for whoever edits the board, and not sent to a household device.
  const newer = { header: { status: 'small', tide: 'k' } };
  const kept = validateBoard({ widgets: [], look: newer });
  assert.ok('board' in kept);
  assert.deepEqual(kept.board.look, newer);
  const plain = validateBoard({ widgets: [], look: newer }, false);
  assert.ok('board' in plain);
  assert.deepEqual(plain.board.look, { header: { status: 'small' } });
  const bad = validateBoard({ widgets: [], look: { theme: 'x;}body{', scheme: 'sepia', accent: 'url(x)' } });
  assert.ok('board' in bad);
  assert.equal(bad.board.look, undefined);
});

test('what a newer version saved has a limit, said in words, and can be left out', () => {
  const at = (n: number) => ({ widgets: [{ id: 'x', type: 'fromthefuture', size: 'm', config: { blob: 'x'.repeat(n) } }] });
  assert.ok('board' in validateBoard(at(200_000)));
  const over = validateBoard(at(300_000));
  assert.ok('error' in over);
  assert.match(over.error, /256 KB/);
  const plain = validateBoard({ secretish: 'k', look: { grain: 'k' }, widgets: [{ id: 'x', type: 'fromthefuture', size: 'm', more: 'k', config: { key: 'k' } }, { id: 'storage', type: 'storage', size: 'm', config: { title: 'Disks', glow: 'k' } }] }, false);
  assert.deepEqual(plain, { board: { version: 1, widgets: [{ id: 'x', type: 'fromthefuture', size: 'm' }, { id: 'storage', type: 'storage', size: 'm', config: { title: 'Disks' } }] } });
  for (const type of ['constructor', '__proto__', 'toString', '', 'a b', 7]) assert.ok('error' in validateBoard({ widgets: [{ id: 'x', type, size: 'm' }] }), String(type));
});
