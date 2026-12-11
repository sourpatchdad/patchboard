// A button's label while it works: a ring and the working word in the same
// space as the resting label, so the button never changes width under a
// finger or a pointer.

export function Busy({ on, word, children }: { on: boolean; word: string; children: React.ReactNode }) {
  return (
    <span className="busy-swap">
      <span aria-hidden={on || undefined} data-off={on || undefined}>
        {children}
      </span>
      <span aria-hidden={!on || undefined} data-off={!on || undefined}>
        <span className="spin" aria-hidden />
        {/* The ring says "working"; the dots would say it twice. */}
        {word.replace(/(\.\.\.|…)$/, '')}
      </span>
    </span>
  );
}
