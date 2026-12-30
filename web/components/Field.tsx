// A labeled input with its hint, or what's wrong in place of the hint. The
// label is the input's name; the line under it is read after the name, and the
// input says it's wrong while an error shows.

import { type ReactNode, useId } from 'react';

export function Field({ label, hint, error, children }: {
  label: string;
  hint?: ReactNode;
  error?: ReactNode;
  /** The input, given what ties it to its words. */
  children: (input: { className: string; 'aria-labelledby': string; 'aria-describedby'?: string; 'aria-invalid'?: true }) => ReactNode;
}) {
  const id = useId();
  return (
    <label>
      <span id={`${id}-name`}>{label}</span>
      {children({ className: 'field', 'aria-labelledby': `${id}-name`, 'aria-describedby': error || hint ? `${id}-note` : undefined, 'aria-invalid': error ? true : undefined })}
      {error ? (
        <small id={`${id}-note`} className="ws-hint warn-text" role="alert">
          {error}
        </small>
      ) : (
        hint && <small id={`${id}-note`} className="ws-hint">{hint}</small>
      )}
    </label>
  );
}
