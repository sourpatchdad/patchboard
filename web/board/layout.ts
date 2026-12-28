// Where each card of a board goes, worked out without the page: the rule the
// browser's dense grid follows, so a card can be moved before it is drawn
// there. Nothing draws from this yet; scripts/check-place.mjs holds it to
// what the browser does.

/** One grid row, in layout pixels. */
export const ROW_PX = 4;

export interface Item {
  id: string;
  /** Columns it spans. */
  span: number;
  /** The column it was arranged in, from 1. */
  column?: number;
  /** Its measured height, with the gap under it. */
  height: number;
}

export interface Geometry {
  /** Columns there is room for now, and as chosen for the board. */
  cols: number;
  chosen: number;
  arranging?: boolean;
}

export interface Place {
  id: string;
  /** From 1, as grid lines are. */
  column: number;
  row: number;
  span: number;
  rows: number;
}

export const rowsFor = (height: number): number => Math.max(1, Math.ceil(height / ROW_PX));

/**
 * Cards in order, each in the first room there is: the top row first, then the
 * left column. One with a column of its own takes the first room in it, but
 * only while every chosen column fits, or while arranging.
 */
export function place(items: Item[], { cols, chosen, arranging = false }: Geometry): Place[] {
  /** For each column, the stretches of rows taken. */
  const taken: [from: number, to: number][][] = Array.from({ length: cols }, () => []);
  /** The first row at or after `row` where these columns are free for `rows`; `row` itself when they are. */
  const freeFrom = (column: number, span: number, row: number, rows: number): number => {
    for (let at = row; ; ) {
      let next = at;
      for (let c = column; c < column + span; c++) for (const [from, to] of taken[c]) if (from < at + rows && to > at) next = Math.max(next, to);
      if (next === at) return at;
      at = next;
    }
  };
  return items.map((it) => {
    const span = Math.min(cols, Math.max(1, it.span));
    const rows = rowsFor(it.height);
    const last = cols - span;
    const starts = it.column && (cols >= chosen || arranging) ? [Math.max(0, Math.min(it.column - 1, last))] : Array.from({ length: last + 1 }, (_, i) => i);
    let column = starts[0];
    let row = Infinity;
    for (const c of starts) {
      const r = freeFrom(c, span, 0, rows);
      if (r < row) [column, row] = [c, r];
    }
    for (let c = column; c < column + span; c++) taken[c].push([row, row + rows]);
    return { id: it.id, column: column + 1, row: row + 1, span, rows };
  });
}
