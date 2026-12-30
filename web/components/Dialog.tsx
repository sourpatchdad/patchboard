// One question over the page, and a named button for each answer. Escape gives
// the answer that changes nothing; a press outside gives none, so a stray one
// can't choose.

import { type ReactNode, useId, useSyncExternalStore } from 'react';
import { asking, onAsk } from '../lib/ask.ts';
import { useModal } from '../lib/modal.ts';
import { Button } from './Button.tsx';

export function Dialog({ title, about, answers, onClose, children }: {
  title: string;
  /** What is at stake. */
  about: string;
  /** Buttons that each say what they do. */
  answers: ReactNode;
  /** The answer that changes nothing. */
  onClose: () => void;
  /** Under the answers: a failure, a way back. */
  children?: ReactNode;
}) {
  const modal = useModal<HTMLDivElement>(onClose);
  const id = useId();
  return (
    <div className="palette-backdrop">
      <div className="palette ask" ref={modal} role="alertdialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-about`}>
        <h2 id={`${id}-title`}>{title}</h2>
        <p id={`${id}-about`}>{about}</p>
        <div className="ask-answers">{answers}</div>
        {children}
      </div>
    </div>
  );
}

/** Where a question asked with `ask()` shows. The shell holds one. */
export function Asked() {
  const now = useSyncExternalStore(onAsk, asking);
  if (!now) return null;
  const { q, answer } = now;
  return (
    <Dialog
      title={q.title}
      about={q.about}
      onClose={() => answer(false)}
      answers={
        <>
          <Button onClick={() => answer(false)}>{q.no}</Button>
          {q.yes && <Button onClick={() => answer(true)}>{q.yes}</Button>}
        </>
      }
    />
  );
}
