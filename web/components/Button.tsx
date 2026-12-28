// A button, in one of the four ways a button looks. While it works it says so
// in the same width and can't be pressed twice, and the keyboard stays on it: a
// disabled button would drop focus to the top of the page.

import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { Busy } from './Busy.tsx';

const LOOK = { plain: 'button', quiet: 'button button-quiet', solid: 'button board-save', word: 'text-button' };

export function Button({ kind = 'quiet', busy = false, working, className = '', type = 'button', onClick, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & {
  /** One solid button a page: the thing most people came to do. */
  kind?: keyof typeof LOOK;
  busy?: boolean;
  /** What it says while it works: "Saving...". */
  working?: string;
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      {...rest}
      type={type}
      className={`${LOOK[kind]} ${className}`.trim()}
      aria-disabled={busy || undefined}
      onClick={(e) => {
        // A form's button sends the form unless this stops it, from Enter in a field too.
        if (busy) return e.preventDefault();
        onClick?.(e);
      }}
    >
      {working ? <Busy on={busy} word={working}>{children}</Busy> : children}
    </button>
  );
}
