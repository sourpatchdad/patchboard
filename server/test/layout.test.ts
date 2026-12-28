import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_BOARD, spanOf, STARTERS, type Widget } from '../../shared/board.ts';
import { type Item, place, type Place, rowsFor } from '../../web/board/layout.ts';

/** The same numbers every run. */
const dice = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** The grid's rule written the slow way, one square at a time, to hold the quick one to. */
function bySquares(items: Item[], cols: number, chosen: number, arranging = false): Place[] {
  const full = new Set<string>();
  return items.map((it) => {
    const span = Math.min(cols, Math.max(1, it.span));
    const rows = rowsFor(it.height);
    const free = (r: number, c: number) => {
      for (let y = r; y < r + rows; y++) for (let x = c; x < c + span; x++) if (full.has(`${y},${x}`)) return false;
      return true;
    };
    const own = it.column && (cols >= chosen || arranging) ? Math.min(it.column, cols - span + 1) : 0;
    for (let r = 1; ; r++) {
      for (let c = own || 1; c <= (own || cols - span + 1); c++) {
        if (!free(r, c)) continue;
        for (let y = r; y < r + rows; y++) for (let x = c; x < c + span; x++) full.add(`${y},${x}`);
        return { id: it.id, column: c, row: r, span, rows };
      }
    }
  });
}

const items = (widgets: Widget[], cols: number, roll: () => number): Item[] => widgets.map((w) => ({ id: w.id, span: spanOf(w, cols), column: w.column, height: 60 + Math.floor(roll() * 500) }));

test('every starter goes where the grid rule says, at one to six columns', () => {
  const roll = dice(11);
  for (const board of [DEFAULT_BOARD, ...STARTERS.map((s) => s.board)]) {
    const chosen = board.columns ?? 3;
    for (let cols = 1; cols <= 6; cols++) {
      for (const arranging of [false, true]) {
        const list = items(board.widgets, cols, roll);
        const got = place(list, { cols, chosen, arranging });
        assert.deepEqual(got, bySquares(list, cols, chosen, arranging));
        assert.deepEqual(place(list, { cols, chosen, arranging }), got, 'the same answer each time');
      }
    }
  }
});

test('boards at random: no card over another, none past the edge', () => {
  const roll = dice(29);
  for (let n = 0; n < 150; n++) {
    const cols = 1 + Math.floor(roll() * 6);
    const list: Item[] = Array.from({ length: 1 + Math.floor(roll() * 14) }, (_, i) => ({ id: `w${i}`, span: 1 + Math.floor(roll() * 6), column: roll() < 0.5 ? 1 + Math.floor(roll() * 6) : undefined, height: Math.floor(roll() * 160) }));
    const got = place(list, { cols, chosen: 3 });
    assert.deepEqual(got, bySquares(list, cols, 3));
    for (const [i, p] of got.entries()) {
      assert.ok(p.column >= 1 && p.column + p.span - 1 <= cols);
      for (const q of got.slice(i + 1)) assert.ok(p.column + p.span <= q.column || q.column + q.span <= p.column || p.row + p.rows <= q.row || q.row + q.rows <= p.row, `${p.id} over ${q.id}`);
    }
  }
});

test('a card with a column keeps it while the columns fit, and flows when they do not', () => {
  const list: Item[] = [{ id: 'a', span: 1, column: 3, height: 40 }, { id: 'b', span: 1, height: 40 }];
  const at = (cols: number, arranging = false) => place(list, { cols, chosen: 3, arranging }).map((p) => p.column);
  assert.deepEqual(at(3), [3, 1]);
  assert.deepEqual(at(2), [1, 2]);
  assert.deepEqual(at(2, true), [2, 1]);
});
