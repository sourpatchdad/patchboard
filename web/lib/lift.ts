// Moving a card by hand. The card stays under the pointer where it was taken
// hold of, its place on the board waits as an open slot, and the cards around
// it glide to their new places. Letting go sets it down into the slot.
//
// Mouse, pen, and touch on a grip. Escape, a second finger, or the system
// taking the pointer away puts everything back as it was.
//
// Places are read from layout (offsetLeft and offsetTop), never from what is
// drawn, so a card still gliding is measured where it will be.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.hasAttribute('data-eink');

export interface Place { id: string; left: number; top: number; right: number; bottom: number; width: number; height: number }

const scaleOf = (box: HTMLElement) => box.getBoundingClientRect().width / box.offsetWidth || 1;

/** Where an item sits in the layout, in screen pixels, whatever it is being drawn as. */
export function placeOf(el: HTMLElement, box: HTMLElement): Place {
  const b = box.getBoundingClientRect();
  const z = scaleOf(box);
  const inside = el.offsetParent === box;
  const left = b.left + (el.offsetLeft - (inside ? 0 : box.offsetLeft)) * z;
  const top = b.top + (el.offsetTop - (inside ? 0 : box.offsetTop)) * z;
  const width = el.offsetWidth * z;
  const height = el.offsetHeight * z;
  return { id: el.dataset.lift ?? '', left, top, width, height, right: left + width, bottom: top + height };
}

const items = (box: HTMLElement) => [...box.querySelectorAll<HTMLElement>(':scope > [data-lift]')];

/** Items glide to a new place instead of jumping. Any layout change counts: a move, a resize, a card removed. */
export function useGlide(box: HTMLElement | null, on: boolean, held: string | null) {
  const hold = useRef(held);
  hold.current = held;
  useLayoutEffect(() => {
    if (!box || !on) return;
    const was = new Map<string, { x: number; y: number }>();
    const running = new Map<string, Animation>();
    const at = (el: HTMLElement) => {
      const p = placeOf(el, box);
      const b = box.getBoundingClientRect();
      return { x: p.left - b.left, y: p.top - b.top };
    };
    for (const el of items(box)) was.set(el.dataset.lift!, at(el));
    // On a touch screen Arrange lays the whole page out again: that settles at once, not in slow motion.
    const calmUntil = performance.now() + (matchMedia('(hover: none)').matches ? 500 : 0);
    const pass = () => {
      const z = scaleOf(box);
      const quiet = still() || performance.now() < calmUntil;
      const boxTop = box.getBoundingClientRect().top;
      // Every place is read before anything is set moving: reading after each one starts would
      // have the browser work out the whole page again for every card.
      const go: { el: HTMLElement; id: string; dx: number; dy: number }[] = [];
      for (const el of items(box)) {
        const id = el.dataset.lift!;
        const now = at(el);
        const old = was.get(id);
        was.set(id, now);
        if (!old || quiet || id === hold.current || (Math.abs(old.x - now.x) < 1 && Math.abs(old.y - now.y) < 1)) continue;
        // Off the screen before and after: nobody sees it glide, and a full board has many of those.
        const [first, last] = [boxTop + Math.min(old.y, now.y), boxTop + Math.max(old.y, now.y) + el.offsetHeight * z];
        if (last < 0 || first > innerHeight) continue;
        // Partway through an earlier glide: go on from where it is drawn.
        const m = running.get(id)?.playState === 'running' ? new DOMMatrix(getComputedStyle(el).transform) : null;
        go.push({ el, id, dx: (old.x - now.x) / z + (m?.e ?? 0), dy: (old.y - now.y) / z + (m?.f ?? 0) });
      }
      for (const { el, id, dx, dy } of go) {
        running.get(id)?.cancel();
        running.set(id, el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 240, easing: EASE }));
      }
    };
    // Runs after React writes and before the frame is drawn.
    const mo = new MutationObserver((l) => {
      if (l.some((m) => (m.type === 'childList' ? m.target === box : m.target === box || (m.target as HTMLElement).parentElement === box))) pass();
    });
    mo.observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'data-cols'] });
    return () => {
      mo.disconnect();
      for (const a of running.values()) a.cancel();
    };
  }, [box, on]);
}

/** What a pointer event says about where it took hold. */
export interface Press { clientX: number; clientY: number; pointerId: number; pointerType: string }

interface Held { id: string; pointer: number; touch: boolean; x: number; y: number; dx: number; dy: number; started: boolean; /** Not on the board until it was taken: it has to be put back even if it never moved. */ fresh: boolean; moved: { x: number; y: number } | null }

/**
 * `onPoint` reorders for a card drawn with its corner at `at`. `onCancel` puts the order back.
 * `edges`: the part of the screen that isn't under a bar, for scrolling near its ends.
 * `body` picks the part of an item that travels; the item itself stays as the slot.
 */
export function useLift(box: HTMLElement | null, opts: { onStart?: (id: string) => void; onPoint: (id: string, at: { left: number; top: number }) => void; onCancel: () => void; onDrop?: (id: string) => void; edges?: () => { top: number; bottom: number } }) {
  const [lifted, setLifted] = useState<string | null>(null);
  const held = useRef<Held | null>(null);
  const cb = useRef(opts);
  cb.current = opts;
  const boxRef = useRef(box);
  boxRef.current = box;

  const itemOf = (id: string) => boxRef.current?.querySelector<HTMLElement>(`:scope > [data-lift="${CSS.escape(id)}"]`) ?? null;
  const bodyOf = (id: string) => itemOf(id)?.firstElementChild as HTMLElement | null;

  /** Draw the held item under the pointer, wherever its slot is now. */
  const draw = () => {
    const h = held.current;
    const el = h && itemOf(h.id);
    const body = h && bodyOf(h.id);
    if (!h?.started || !el || !body || !boxRef.current) return;
    const p = placeOf(el, boxRef.current);
    const z = scaleOf(boxRef.current);
    body.style.transform = `translate(${(h.x - h.dx - p.left) / z}px, ${(h.y - h.dy - p.top) / z}px)`;
  };
  // The slot moved, or was drawn again: the card stays where the hand is.
  useLayoutEffect(draw);

  useEffect(() => {
    let raf = 0;
    /** Pixels a second, more the nearer the edge. */
    let speed = 0;
    let last = 0;
    /** What is left of a pixel: a slow scroll on a fast screen moves less than one a frame. */
    let rest = 0;
    const point = (h: Held) => cb.current.onPoint(h.id, { left: h.x - h.dx, top: h.y - h.dy });
    /** How far down the page goes by itself. The card in hand is drawn past its end, which makes the page longer. */
    const lowest = () => {
      const body = held.current && bodyOf(held.current.id);
      if (!body) return Infinity;
      const was = body.style.transform;
      body.style.transform = 'none';
      const end = document.documentElement.scrollHeight - innerHeight;
      body.style.transform = was;
      return Math.max(0, end);
    };
    const scroll = (now: number) => {
      raf = 0;
      if (!speed || !held.current?.started) return;
      const far = (speed * Math.min(50, now - last)) / 1000 + rest;
      last = now;
      rest = far % 1;
      const down = Math.trunc(far);
      window.scrollBy({ top: down > 0 ? Math.max(0, Math.min(down, Math.floor(lowest() - scrollY))) : down, behavior: 'instant' });
      draw();
      point(held.current);
      raf = requestAnimationFrame(scroll);
    };
    const settle = (id: string) => {
      const body = bodyOf(id);
      if (!body) return;
      const from = body.style.transform;
      body.style.transform = '';
      if (from && !still()) {
        const a = body.animate([{ transform: from }, { transform: 'none' }], { duration: 220, easing: EASE });
        body.classList.add('is-settling');
        a.onfinish = a.oncancel = () => body.classList.remove('is-settling');
      }
    };
    const stop = (cancelled: boolean) => {
      const h = held.current;
      // Letting go goes by where the cards are now. A quick flick can end before React has drawn
      // its move, so the last place is drawn first.
      if (h?.started && !cancelled) flushSync(() => point(h));
      held.current = null;
      speed = 0;
      if (!h?.started) {
        if (h?.fresh) cb.current.onCancel();
        return;
      }
      document.body.classList.remove('is-lifting');
      const body = bodyOf(h.id);
      const seen = body?.getBoundingClientRect();
      if (cancelled) cb.current.onCancel();
      else cb.current.onDrop?.(h.id);
      setLifted(null);
      if (!cancelled) return settle(h.id);
      // Put back: the slot returns first, then the card flies to it from where it was let go.
      requestAnimationFrame(() => {
        const el = itemOf(h.id);
        const b = bodyOf(h.id);
        if (!el || !b || !seen || !boxRef.current) return;
        const p = placeOf(el, boxRef.current);
        const z = scaleOf(boxRef.current);
        b.style.transform = `translate(${(seen.left - p.left) / z}px, ${(seen.top - p.top) / z}px)`;
        settle(h.id);
      });
    };
    const move = (e: PointerEvent) => {
      const h = held.current;
      if (!h || e.pointerId !== h.pointer) return;
      // Let go where we couldn't hear it: another window, a system dialog.
      if (e.pointerType === 'mouse' && !(e.buttons & 1)) return stop(true);
      if (!h.started) {
        if (Math.hypot(e.clientX - h.x, e.clientY - h.y) < 5) return;
        h.started = true;
        document.body.classList.add('is-lifting');
        flushSync(() => {
          cb.current.onStart?.(h.id);
          setLifted(h.id);
        });
      }
      e.preventDefault();
      h.x = e.clientX;
      h.y = e.clientY;
      draw();
      // A change of order waits for real travel, so a card on the line between two places doesn't flicker.
      if (!h.moved || Math.hypot(h.x - h.moved.x, h.y - h.moved.y) > 6) {
        h.moved = { x: h.x, y: h.y };
        point(h);
      }
      const edge = 72;
      const { top, bottom } = cb.current.edges?.() ?? { top: 0, bottom: innerHeight };
      const into = h.y < top + edge ? h.y - top - edge : h.y > bottom - edge ? h.y - bottom + edge : 0;
      speed = Math.sign(into) * Math.min(1, Math.abs(into) / edge) ** 1.5 * 1100;
      if (speed && !raf) {
        last = performance.now();
        rest = 0;
        raf = requestAnimationFrame(scroll);
      }
    };
    const up = (e: PointerEvent) => {
      if (held.current && e.pointerId === held.current.pointer) stop(false);
    };
    const gone = (e: PointerEvent) => {
      if (held.current && e.pointerId === held.current.pointer) stop(true);
    };
    const second = (e: PointerEvent) => {
      if (held.current?.touch && e.pointerId !== held.current.pointer) stop(true);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !(held.current?.started || held.current?.fresh)) return;
      e.preventDefault();
      e.stopPropagation();
      stop(true);
    };
    const touch = (e: TouchEvent) => {
      // From the moment it is held: once the page starts to scroll, the finger is the page's.
      if (held.current) e.preventDefault();
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', gone);
    // The wheel turned with a card in hand: the page goes by under it, and it stays with the pointer.
    const scrolled = () => {
      if (raf || !held.current?.started) return;
      const end = lowest();
      if (scrollY > end + 1) window.scrollTo({ top: end, behavior: 'instant' });
      draw();
      point(held.current);
    };
    window.addEventListener('scroll', scrolled, { passive: true });
    const away = () => stop(true);
    window.addEventListener('blur', away);
    // The device was turned with a card in hand: nothing is where it was, so the card goes back.
    let width = innerWidth;
    const turned = () => {
      if (innerWidth !== width) stop(true);
      width = innerWidth;
    };
    window.addEventListener('resize', turned);
    window.addEventListener('pointerdown', second, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('touchmove', touch, { passive: false });
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', gone);
      window.removeEventListener('scroll', scrolled);
      window.removeEventListener('blur', away);
      window.removeEventListener('resize', turned);
      if (held.current?.started || held.current?.fresh) cb.current.onCancel();
      held.current = null;
      window.removeEventListener('pointerdown', second, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('touchmove', touch);
      cancelAnimationFrame(raf);
      document.body.classList.remove('is-lifting');
    };
  }, []);

  /** Take hold of an item. `centered`: it wasn't on the board a moment ago, so it hangs from the pointer. */
  const take = (id: string, e: Press, centered = false) => {
    const el = itemOf(id);
    const p = el && boxRef.current && !centered ? placeOf(el, boxRef.current) : null;
    held.current = { id, pointer: e.pointerId, touch: e.pointerType === 'touch', x: e.clientX, y: e.clientY, dx: p ? e.clientX - p.left : 60, dy: p ? e.clientY - p.top : 24, started: false, fresh: centered, moved: null };
  };
  return { lifted, take };
}

/**
 * Undo and redo over one value. While `busy`, changes are gathered into the step that ends when it is over.
 * `typing`: what is being typed into, when two values are a keystroke apart. Those join the step before them.
 * `from`: the steps a value taken up again already has. They're used once.
 */
export function useTurns<T>(value: T | null, set: (v: T) => void, busy: boolean, typing: (a: T, b: T) => string, from?: { current: { past: T[]; next: T[] } | null }) {
  const past = useRef<T[]>([]);
  const next = useRef<T[]>([]);
  const settled = useRef<T | null>(null);
  const lastAt = useRef(0);
  const lastOf = useRef('');
  const [, bump] = useState(0);
  const same = (a: T | null, b: T | null) => a === b || JSON.stringify(a) === JSON.stringify(b);
  useEffect(() => {
    if (value === null) {
      past.current = [];
      next.current = [];
      settled.current = null;
      return;
    }
    if (settled.current === null) {
      settled.current = value;
      if (!from?.current) return;
      past.current = from.current.past;
      next.current = from.current.next;
      from.current = null;
      return bump((n) => n + 1);
    }
    if (busy || same(value, settled.current)) return;
    // Letters typed into a name are one change; two cards removed are two.
    const now = performance.now();
    const typed = typing(settled.current, value);
    if (!typed || typed !== lastOf.current || now - lastAt.current > 900 || !past.current.length) past.current.push(settled.current);
    lastAt.current = now;
    lastOf.current = typed;
    next.current = [];
    settled.current = value;
    bump((n) => n + 1);
  }, [value, busy]);
  const go = (from: { current: T[] }, to: { current: T[] }) => {
    if (busy || !from.current.length || settled.current === null) return false;
    to.current.push(settled.current);
    const v = from.current.pop()!;
    settled.current = v;
    lastAt.current = 0;
    set(v);
    bump((n) => n + 1);
    return true;
  };
  return { undo: () => go(past, next), redo: () => go(next, past), canUndo: past.current.length > 0, canRedo: next.current.length > 0, settled, past, next };
}
