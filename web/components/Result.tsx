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
