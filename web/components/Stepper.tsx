// A number with minus and plus beside it. It takes typing too: the arrow keys
// step by one, with Shift by ten, and a number that can't be used says why.

import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { t } from '../lib/i18n.ts';
import { Button } from './Button.tsx';

export function Stepper({ label, value, usual, min, max, hint, onChange }: {
  label: string;
  /** What is saved, as typed. Empty: the usual number. */
  value: string;
  /** What it is while nothing is saved. */
  usual: number;
  min: number;
  max: number;
  hint?: ReactNode;
  onChange: (v: string) => void;
}) {
  const id = useId();
  const [text, setText] = useState(value);
  // What is typed here stays as typed, whatever is saved from it. A value from elsewhere, such as Undo, replaces it.
  const typed = useRef(false);
  useEffect(() => {
    if (!typed.current) setText(value);
  }, [value]);
  useEffect(() => {
    typed.current = false;
  });
  const n = Number(text);
  const wrong = !!text && !(Number.isInteger(n) && n >= min && n <= max);
  const now = text && !wrong ? n : usual;
  const to = (v: number) => {
    const next = String(Math.min(max, Math.max(min, v)));
    setText(next);
    onChange(next);
  };
  return (
    <div className="ws-row">
      <span id={`${id}-name`}>{label}</span>
      <span className="stepper">
        <Button busy={now <= min} aria-label={t('{name}: less', { name: label })} onClick={() => to(now - 1)}>−</Button>
        <input
          className="field"
          inputMode="numeric"
          role="spinbutton"
          aria-labelledby={`${id}-name`}
          aria-describedby={wrong || hint ? `${id}-note` : undefined}
          aria-invalid={wrong || undefined}
          aria-valuenow={now}
          aria-valuemin={min}
          aria-valuemax={max}
          value={text}
          placeholder={String(usual)}
          onChange={(e) => {
            typed.current = true;
            setText(e.target.value);
            onChange(e.target.value.trim());
          }}
          onKeyDown={(e) => {
            const by = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
            if (!by) return;
            e.preventDefault();
            to(now + by * (e.shiftKey ? 10 : 1));
          }}
        />
        <Button busy={now >= max} aria-label={t('{name}: more', { name: label })} onClick={() => to(now + 1)}>+</Button>
      </span>
      {(wrong || hint) && (
        <small id={`${id}-note`} className={`ws-hint ${wrong ? 'warn-text' : ''}`} role={wrong ? 'alert' : undefined}>
          {wrong ? t('Use a whole number from {min} to {max}. Until then it shows {n}.', { min, max, n: usual }) : hint}
        </small>
      )}
    </div>
  );
}
