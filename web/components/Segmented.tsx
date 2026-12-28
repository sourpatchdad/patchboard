// A short row of choices where one is always on. Each is a button that says
// whether it's pressed, so a screen reader hears the choice and the row's name.

import type { ReactNode } from 'react';

export function Segmented<T extends string | number | boolean>({ label, labelledBy, options, value, onChange, disabled, className = '' }: {
  /** What the row chooses. */
  label?: string;
  /** The id of words on screen that already say it. */
  labelledBy?: string;
  /** The value, its words, and a longer name when the words are too short to stand alone. */
  options: readonly (readonly [value: T, words: ReactNode, name?: string])[];
  value: T | undefined;
  onChange: (v: T) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div className={`seg ${className}`.trim()} role="group" aria-label={label} aria-labelledby={labelledBy}>
      {options.map(([v, words, name]) => (
        <button key={String(v)} type="button" disabled={disabled} aria-pressed={value === v} aria-label={name} onClick={() => onChange(v)}>
          {words}
        </button>
      ))}
    </div>
  );
}
