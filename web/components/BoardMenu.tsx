// What a board can do beside Add widget and Arrange, behind three dots at the
// end of its toolbar. A disclosure like More in the top bar: it opens under its
// button, Escape or a press elsewhere closes it, and focus goes back.

import { useEffect, useRef, useState } from 'react';
import { t } from '../lib/i18n.ts';
import { Button } from './Button.tsx';

export interface BoardAction {
  label: string;
  run: () => void;
}

export function BoardMenu({ actions, hint, off }: { actions: BoardAction[]; /** One quiet line under them. */ hint?: string; /** Still loading: its room is kept. */ off?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    // Under a tall header on a phone its end can fall below the screen.
    list.current?.scrollIntoView({ block: 'nearest' });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    const onAway = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onAway, true);
    document.addEventListener('focusin', onAway);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onAway, true);
      document.removeEventListener('focusin', onAway);
    };
  }, [open]);
  return (
    <span className="board-menu" ref={box} data-off={off || undefined}>
      <Button kind="word" ref={button} className="board-menu-open" aria-label={t('Board options')} title={t('Board options')} aria-expanded={open} aria-controls="board-menu-list" onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
          <path d="M5 12h.01M12 12h.01M19 12h.01" />
        </svg>
      </Button>
      {open && (
        <span className="board-menu-list" id="board-menu-list" ref={list}>
          {actions.map((a) => (
            <Button
              kind="word"
              key={a.label}
              className="board-menu-item"
              onClick={() => {
                // What opens gives focus back to the button, since the menu is gone by then.
                button.current?.focus();
                setOpen(false);
                a.run();
              }}
            >
              {a.label}
            </Button>
          ))}
          {hint && <span className="board-menu-hint">{hint}</span>}
        </span>
      )}
    </span>
  );
}
