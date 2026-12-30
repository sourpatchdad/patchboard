// What the last action did. The line that says so is on the page before there
// is anything to say: a screen reader often misses a line that arrives with
// its words already in it. A failure stays until the next try.

export function Result({ done, failed }: { done?: string; failed?: string }) {
  return (
    <>
      <div className="result" role="status">{done && <p className="req-done">{done}</p>}</div>
      {failed && (
        <p className="crit-text" role="alert">
          {failed}
        </p>
      )}
    </>
  );
}

/** What an action did, and the row it was pressed in. */
export interface Said {
  at: string;
  done?: string;
  failed?: string;
}

/** The same, inside the row that was pressed. While it shows, the page's own
 *  Result is only heard (`.page:has(.said-here)`): one line, one place. */
export function SaidHere({ said, at }: { said: Said | null; at: string }) {
  if (!said || said.at !== at || !(said.done || said.failed)) return null;
  return said.failed ? <p className="crit-text said-here" role="alert">{said.failed}</p> : <p className="req-done said-here">{said.done}</p>;
}

/** A list's rows with one that has just left replaced by what became of it, so
 *  the row under it stays where the finger is. */
export function withGone<T>(rows: T[], gone: { index: number; row: T } | null): T[] {
  return gone ? [...rows.slice(0, gone.index), gone.row, ...rows.slice(gone.index)] : rows;
}
