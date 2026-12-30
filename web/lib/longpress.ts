// Press and hold to arrange, the way a phone's home screen does it: a finger
// held still on a card for half a second opens Arrange. A mouse has the
// buttons; this is for touch only.

import { useEffect } from 'react';
import type { Press } from './lift.ts';

const HOLD_MS = 500;
const SLOP_PX = 9;

/**
 * `within`: what counts as a card (a selector, matched up from the finger).
 * Controls that already mean something when held (hold-to-remove, text
 * fields, sliders, video) are left alone.
 */
export function useLongPress(el: HTMLElement | null, within: string, onHold: (card: Element, at: Press) => void, on = true): void {
  useEffect(() => {
    if (!el || !on) return;
    // The stylesheet keeps the browser from selecting the text under a held
    // finger (an installed app on a phone does, and it wins over the hold).
    el.setAttribute('data-holds', '');
    let timer = 0;
    let x = 0;
    let y = 0;
    let fired = 0;
    const clear = () => {
      window.clearTimeout(timer);
      timer = 0;
    };
    const down = (e: PointerEvent) => {
      clear();
      if (e.pointerType !== 'touch' || !e.isPrimary) return;
      const at = e.target as Element;
      if (!at.closest(within) || at.closest('input, textarea, select, [contenteditable], .hold, video, [role=slider], [data-no-hold]')) return;
      x = e.clientX;
      y = e.clientY;
      timer = window.setTimeout(() => {
        timer = 0;
        fired = Date.now();
        navigator.vibrate?.(8);
        onHold(at.closest(within)!, { clientX: x, clientY: y, pointerId: e.pointerId, pointerType: e.pointerType });
      }, HOLD_MS);
    };
    const move = (e: PointerEvent) => {
      if (timer && Math.hypot(e.clientX - x, e.clientY - y) > SLOP_PX) clear();
    };
    // Lifting the finger after a hold would still click the link under it.
    const click = (e: MouseEvent) => {
      if (Date.now() - fired < 700) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    // The browser's own long-press menu (open in new tab, save image) would open over Arrange.
    const menu = (e: Event) => {
      if (timer || Date.now() - fired < 700) e.preventDefault();
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', clear);
    el.addEventListener('pointercancel', clear);
    el.addEventListener('contextmenu', menu);
    document.addEventListener('click', click, true);
    window.addEventListener('scroll', clear, true);
    return () => {
      clear();
      el.removeAttribute('data-holds');
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', clear);
      el.removeEventListener('pointercancel', clear);
      el.removeEventListener('contextmenu', menu);
      document.removeEventListener('click', click, true);
      window.removeEventListener('scroll', clear, true);
    };
  }, [el, within, onHold, on]);
}
