// A panel over the page that leaves the page in reach: what it changes shows
// behind it as you go. Beside a card it lies on the side away from it; for the
// whole board it is a low tray along the bottom; on a phone, a sheet. It never
// holds the keyboard: Escape closes it, and focus goes back to what opened it.

import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { focusLost } from '../lib/focus.ts';
import { usePhone } from '../lib/phone.ts';
import { Button } from './Button.tsx';

type Side = 'right' | 'left' | 'foot';

const WIDE_PX = 368;
const GAP = 16;
const zoomNow = () => parseFloat(getComputedStyle(document.body).zoom) || 1;
const topEdge = () => Math.max(0, document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0);
const busyHands = () => document.body.classList.contains('is-lifting') || !!document.querySelector('.is-resizing');

export function Panel({ title, name, close, onClose, onEscape, beside, back = [], onward, revealOn, foot, className = '', children }: {
  title: string;
  /** What a screen reader calls it. */
  name: string;
  /** The closing word. */
  close: string;
  onClose: () => void;
  /** Escape, when it asks something first. */
  onEscape?: () => void;
  /** The id of the card it stays clear of. Without one it lies along the bottom. */
  beside?: string;
  /** Where focus goes when what opened it is gone. */
  back?: (() => Element | null)[];
  /** `back` comes first, before what opened it. */
  onward?: boolean;
  /** Brings the card back into sight when this changes. */
  revealOn?: string | number;
  foot?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const phone = usePhone();
  const panel = useRef<HTMLElement>(null);
  const [free, setSide] = useState<Side>('right');
  const side: Side = beside ? free : 'foot';
  /** What it has to stay clear of: the bar under the board, or a phone's keyboard. */
  const [floor, setFloor] = useState(0);
  const card = () => (beside ? document.getElementById(beside) : null);

  // Which side the card leaves free. It keeps the side it has while that is still free, and never
  // moves with a card or an edge in hand.
  const place = () => {
    if (phone || busyHands()) return;
    const at = card()?.getBoundingClientRect();
    if (!at) return;
    const need = (WIDE_PX + 2 * GAP) * zoomNow();
    const room = { right: at.right <= document.documentElement.clientWidth - need, left: at.left >= need, foot: false };
    setSide((was) => (room[was] ? was : room.right ? 'right' : room.left ? 'left' : 'foot'));
  };
  useLayoutEffect(place);
  useEffect(() => {
    const after = () => requestAnimationFrame(place);
    window.addEventListener('resize', after);
    window.addEventListener('pointerup', after);
    return () => {
      window.removeEventListener('resize', after);
      window.removeEventListener('pointerup', after);
    };
  }, [beside, phone]);
  useLayoutEffect(() => {
    const bar = phone ? null : document.querySelector('.is-arranging .board-bar');
    const view = window.visualViewport;
    const measure = () => {
      if (bar) setFloor(innerHeight - bar.getBoundingClientRect().top);
      else setFloor(phone && view ? Math.max(0, innerHeight - view.height - view.offsetTop) : 0);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (bar) ro.observe(bar);
    window.addEventListener('resize', measure);
    view?.addEventListener('resize', measure);
    view?.addEventListener('scroll', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
      view?.removeEventListener('resize', measure);
      view?.removeEventListener('scroll', measure);
    };
  }, [phone]);

  // The card in sight, moving the page no more than that takes.
  useEffect(() => {
    const timer = setTimeout(() => {
      const el = card();
      const own = panel.current?.getBoundingClientRect();
      if (!el || !own || busyHands()) return;
      const at = el.getBoundingClientRect();
      const top = topEdge() + GAP;
      const bottom = (phone || side === 'foot' ? own.top : innerHeight - floor) - GAP;
      const by = at.top < top || at.height > bottom - top ? at.top - top : at.bottom > bottom ? at.bottom - bottom : 0;
      if (Math.abs(by) > 1) window.scrollBy({ top: by, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    }, 60);
    return () => clearTimeout(timer);
  }, [beside, side, revealOn, phone]);

  const ends = useRef({ back, onward });
  ends.current = { back, onward };
  // Focus goes to the panel, not into a field: on a phone that would open the keyboard over the card.
  useLayoutEffect(() => {
    const from = document.activeElement;
    panel.current?.focus({ preventScroll: true });
    return () => {
      const at = document.activeElement;
      if (at && at !== document.body && !panel.current?.contains(at)) return;
      // Safari gives a pressed button no focus: the page around it has it, and is nothing to go back to.
      const opener = () => (from instanceof HTMLElement && from.tabIndex >= 0 && from.isConnected ? from : null);
      const to = ends.current;
      if (!to.onward) opener()?.focus({ preventScroll: true });
      focusLost(...(to.onward ? [...to.back, opener] : [opener, ...to.back]));
    };
  }, []);

  const out = useRef(onClose);
  out.current = onEscape ?? onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || busyHands() || document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      out.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <aside ref={panel} tabIndex={-1} role="dialog" aria-label={name} className={`editor ${phone ? 'is-sheet' : `is-${side}`} ${className}`.trim()} style={{ '--floor': `${floor / zoomNow()}px` } as CSSProperties}>
      <header className="drawer-head">
        <h2>{title}</h2>
        <Button kind="word" onClick={onClose}>{close}</Button>
      </header>
      <div className="editor-body">{children}</div>
      {foot && <footer className="editor-foot">{foot}</footer>}
    </aside>
  );
}
