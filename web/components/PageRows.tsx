// Pages as rows you put in order: by the grip, or with the arrows, and one
// quiet word at the end that takes a page out. What is out sits under the
// list with the word that brings it back. Phone tabs and Menu in Settings.

import { useEffect, useRef } from 'react';
import { NAV } from '../lib/nav.ts';
import { moved, useDragSort } from '../lib/dragsort.ts';
import { t } from '../lib/i18n.ts';
import { Button } from './Button.tsx';
import { Arrow } from './ui.tsx';

export function PageRows({ kind, order, onOrder, out, onOut, onIn, head, words, disabled = false, atLeast = false, full = false }: {
  /** Tells the two lists' drags apart. */
  kind: string;
  /** The pages that are in, by address. */
  order: string[];
  onOrder: (next: string[]) => void;
  /** The ones that aren't. */
  out: string[];
  onOut: (to: string) => void;
  onIn: (to: string) => void;
  /** Over the ones that are out. */
  head: string;
  /** Taking one out and putting one in, each as the word and the whole of it. */
  words: { out: string; outName: (name: string) => string; in: string; inName: (name: string) => string };
  disabled?: boolean;
  /** No fewer than there are now. */
  atLeast?: boolean;
  /** No more than there are now. */
  full?: boolean;
}) {
  const name = (to: string) => t(NAV.find((n) => n.to === to)?.label ?? to);
  const sort = useDragSort(kind, (drag, over) => !disabled && order.includes(drag) && order.includes(over) && onOrder(moved(order, order.indexOf(drag), order.indexOf(over))));
  // A page that moves to the other list takes the keyboard along, on its new word.
  const went = useRef('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (went.current && document.activeElement === document.body) box.current?.querySelector<HTMLElement>(`[data-page="${went.current}"] .text-button`)?.focus();
    went.current = '';
  }, [order.join()]);
  return (
    <div ref={box}>
      <ul className="tab-pick">
        {order.map((to, i) => (
          <li key={to} data-page={to} className={`tab-row is-in ${sort.dragging === to ? 'is-dragging' : ''}`} {...sort.bind(to)}>
            <span className="grip" data-grip={kind} aria-hidden>
              ⠿
            </span>
            <span className="tab-name">{name(to)}</span>
            {/* The way without a drag, on every screen. */}
            <span className="arrange-btns">
              <button type="button" className="cell-btn" disabled={disabled || i === 0} onClick={() => onOrder(moved(order, i, i - 1))} aria-label={t('Move {name} up', { name: name(to) })}>
                <Arrow to="up" />
              </button>
              <button type="button" className="cell-btn" disabled={disabled || i === order.length - 1} onClick={() => onOrder(moved(order, i, i + 1))} aria-label={t('Move {name} down', { name: name(to) })}>
                <Arrow to="down" />
              </button>
            </span>
            <Button kind="word" disabled={disabled || atLeast} onClick={() => ((went.current = to), onOut(to))} aria-label={words.outName(name(to))}>
              {words.out}
            </Button>
          </li>
        ))}
      </ul>
      {out.length > 0 && (
        <>
          <h3 className="jw-sub tab-rest-head">{head}</h3>
          <ul className="tab-pick">
            {out.map((to) => (
              <li key={to} data-page={to} className="tab-row">
                <span className="tab-name">{name(to)}</span>
                <Button kind="word" disabled={disabled || full} onClick={() => ((went.current = to), onIn(to))} aria-label={words.inName(name(to))}>
                  {words.in}
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
