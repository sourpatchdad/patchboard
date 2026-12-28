// A sheet over the page: one frame, one way in and out. It holds the
// keyboard, closes with Escape, its own word or a press outside, and gives
// focus back to what opened it, through any number of steps (lib/modal.ts).

import { type HTMLAttributes, type ReactNode, type Ref, useImperativeHandle } from 'react';
import { useModal } from '../lib/modal.ts';
import { t } from '../lib/i18n.ts';

export function Sheet({ title, name, note, mark, action, close = t('Close'), onClose, className = '', onSubmit, onKeyDown, ref, children }: {
  /** The heading. */
  title: ReactNode;
  /** What a screen reader calls the sheet, when the heading alone isn't enough or isn't plain words. */
  name?: string;
  /** A picture before the heading. */
  mark?: ReactNode;
  /** A line under the heading. */
  note?: ReactNode;
  /** In place of the closing word: a step back, or more than one. */
  action?: ReactNode;
  /** The closing word: Close, Cancel or Done. */
  close?: ReactNode;
  onClose: () => void;
  className?: string;
  /** Makes the sheet a form, so Enter in a field saves. */
  onSubmit?: () => void;
  onKeyDown?: HTMLAttributes<HTMLElement>['onKeyDown'];
  ref?: Ref<HTMLElement>;
  children: ReactNode;
}) {
  const modal = useModal<HTMLElement>(onClose);
  useImperativeHandle(ref, () => modal.current!, []);
  const frame = {
    className: `palette drawer ${className}`.trim(),
    role: 'dialog',
    'aria-label': name ?? (typeof title === 'string' ? title : undefined),
    onClick: (e: { stopPropagation: () => void }) => e.stopPropagation(),
    onKeyDown,
  };
  const head = <h2>{title}</h2>;
  const inside = (
    <>
      <header className={`drawer-head ${mark ? 'has-mark' : ''}`.trim()}>
        {mark}
        {note ? (
          <div>
            {head}
            {note}
          </div>
        ) : (
          head
        )}
        {action ?? (
          <button type="button" className="text-button" onClick={onClose}>
            {close}
          </button>
        )}
      </header>
      {children}
    </>
  );
  return (
    <div className="palette-backdrop" onClick={onClose}>
      {onSubmit ? (
        <form
          {...frame}
          ref={modal as Ref<HTMLFormElement>}
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          {inside}
        </form>
      ) : (
        <div {...frame} ref={modal as Ref<HTMLDivElement>}>
          {inside}
        </div>
      )}
    </div>
  );
}
