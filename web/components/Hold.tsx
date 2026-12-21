// Press and hold to confirm, for anything that takes something down. A fill
// sweeps across while you hold; let go early and nothing happens. A quick
// tap says to hold instead. Works with a mouse, a finger, Space or Enter.
// Screen readers, voice control and switch access send a plain click, which
// can't be held: that click arms the button, and a second within five
// seconds confirms.
//
// The button's word never changes, so a row never shifts. What it says
// (the hint, or "Press again to confirm") shows in a small note beside it,
// kept inside the window.

import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../lib/i18n.ts';

export const HOLD_MS = 900;

export function HoldButton({
  onConfirm,
  children,
  hint,
  label,
  danger,
  disabled,
  className = 'button button-quiet',
}: {
  onConfirm: () => void;
  children: ReactNode;
  /** Shown after a tap that was too short, e.g. "Hold to stop". */
  hint: string;
  /** The accessible name, when the visible word alone is ambiguous: "Remove The.Bear...". */
  label?: string;
  danger?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const [holding, setHolding] = useState(false);
  const [hinted, setHinted] = useState(false);
  const [armed, setArmed] = useState(false);
  // A mouse resting on it, or keyboard focus: the hint shows before you press.
  const [pointed, setPointed] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const started = useRef(0);
  const button = useRef<HTMLButtonElement>(null);
  const leave = useRef<number | undefined>(undefined);
  const hintId = useId();
  // A mouse can move from the button onto its note without the note going.
  const unpoint = () => {
    window.clearTimeout(leave.current);
    leave.current = window.setTimeout(() => setPointed(false), 150);
  };
  const keepPointed = () => window.clearTimeout(leave.current);
  useEffect(() => () => window.clearTimeout(leave.current), []);
  // Escape puts the note away, wherever focus is.
  useEffect(() => {
    if (!pointed && !hinted) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setPointed(false);
      setHinted(false);
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [pointed, hinted]);

  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 5000);
    return () => window.clearTimeout(t);
  }, [armed]);
  useEffect(() => {
    if (!hinted) return;
    const t = window.setTimeout(() => setHinted(false), 2500);
    return () => window.clearTimeout(t);
  }, [hinted]);

  const start = () => {
    if (disabled || timer.current) return;
    started.current = Date.now();
    setHolding(true);
    setHinted(false);
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      setHolding(false);
      onConfirm();
    }, HOLD_MS);
  };
  const stop = () => {
    if (!timer.current) return;
    window.clearTimeout(timer.current);
    timer.current = undefined;
    setHolding(false);
    if (Date.now() - started.current < HOLD_MS * 0.6) setHinted(true);
  };
  /** Let go without a hint: focus moved, the window lost focus, or the button was disabled. */
  const cancel = () => {
    if (!timer.current) return;
    window.clearTimeout(timer.current);
    timer.current = undefined;
    setHolding(false);
  };
  useEffect(() => {
    if (disabled) {
      cancel();
      setArmed(false);
    }
  }, [disabled]);
  useEffect(() => {
    if (!holding) return;
    const off = () => cancel();
    window.addEventListener('blur', off);
    document.addEventListener('visibilitychange', off);
    return () => {
      window.removeEventListener('blur', off);
      document.removeEventListener('visibilitychange', off);
    };
  }, [holding]);

  const name = label ?? (typeof children === 'string' ? children : undefined);
  const tip = armed ? t('Press again to confirm') : hinted || (pointed && !holding) ? hint : null;
  return (
    <>
    <button
      ref={button}
      type="button"
      className={`${className} hold ${holding ? 'is-holding' : ''} ${danger ? 'is-danger' : ''} ${hinted ? 'is-hinted' : ''}`}
      // aria-disabled keeps focus on the button while it's busy; a disabled button drops it.
      aria-disabled={disabled || undefined}
      data-hint={hint}
      aria-describedby={hintId}
      aria-label={name ? (armed ? t('{name}: press again to confirm', { name }) : t('{name}: press and hold, or press twice', { name })) : undefined}
      onClick={(e) => {
        // A pointer or key press is a hold, handled above; only a plain click arrives with detail 0.
        if (e.detail !== 0 || disabled || timer.current) return;
        if (armed) {
          setArmed(false);
          onConfirm();
        } else setArmed(true);
      }}
      onPointerDown={(e) => {
        if (e.button !== 0 || disabled) return;
        // Captured, the hold survives the label changing under the finger
        // (the hint is wider than "Remove"); letting go anywhere ends it.
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* an old browser: pointerleave still ends it */
        }
        start();
      }}
      onPointerUp={stop}
      onPointerEnter={(e) => {
        if (e.pointerType !== 'mouse') return;
        keepPointed();
        setPointed(true);
      }}
      onPointerLeave={(e) => {
        unpoint();
        if (!e.currentTarget.hasPointerCapture?.(e.pointerId)) stop();
      }}
      onPointerCancel={stop}
      onFocus={(e) => {
        if (e.currentTarget.matches(':focus-visible')) setPointed(true);
      }}
      onBlur={() => {
        setPointed(false);
        cancel();
      }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
          e.preventDefault();
          start();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === ' ' || e.key === 'Enter') stop();
      }}
      style={{ ['--hold-ms' as string]: `${HOLD_MS}ms` }}
    >
      <span className="hold-fill" aria-hidden />
      <span className="hold-label">{children}</span>
    </button>
    <span id={hintId} className="sr-only">
      {hint}
    </span>
    {tip && <HoldTip of={button} text={tip} now={armed || hinted} onEnter={pointed ? keepPointed : undefined} onLeave={unpoint} />}
    <span className="sr-only" role="status">
      {armed && name ? t('Press {name} again to confirm.', { name }) : ''}
    </span>
    </>
  );
}

/**
 * The note beside a hold button: below it, or above when there's no room,
 * and moved in from either edge so it never leaves the window. Drawn over the
 * page, so it never pushes the row it belongs to.
 */
function HoldTip({ of, text, now, onEnter, onLeave }: { of: React.RefObject<HTMLButtonElement | null>; text: string; now: boolean; onEnter?: () => void; onLeave: () => void }) {
  const tip = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const b = of.current?.getBoundingClientRect();
      const el = tip.current;
      if (!b || !el) return;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const vw = document.documentElement.clientWidth;
      // The room between the top bar and the phone's tab bar, which stay put over the page.
      let floor = window.innerHeight;
      let ceiling = 0;
      for (const bar of document.querySelectorAll('.topbar, .nav')) {
        const r = bar.getBoundingClientRect();
        const pos = getComputedStyle(bar).position;
        if (!r.height || (pos !== 'fixed' && pos !== 'sticky')) continue;
        if (r.top > window.innerHeight / 2) floor = Math.min(floor, r.top);
        else ceiling = Math.max(ceiling, r.bottom);
      }
      // Centered on its button; where that won't fit, lined up with the button's
      // nearer edge, so it still reads as that button's note.
      const fits = (x: number) => x >= 8 && x + w <= vw - 8;
      const centered = b.left + b.width / 2 - w / 2;
      const edge = b.left + b.width / 2 > vw / 2 ? b.right - w : b.left;
      const left = Math.max(8, Math.min(fits(centered) ? centered : edge, vw - w - 8));
      const below = b.bottom + 6;
      const above = b.top - 6 - h;
      const top = below + h > floor - 8 && above > ceiling + 8 ? above : below;
      setAt({ left, top });
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [of, text]);
  return createPortal(
    <span
      ref={tip}
      className={`hold-tip ${now ? 'is-now' : ''} ${onEnter ? 'is-pointed' : ''}`}
      aria-hidden
      onPointerEnter={onEnter}
      onPointerLeave={onEnter ? onLeave : undefined}
      style={at ? { left: at.left, top: at.top } : { visibility: 'hidden', left: 0, top: 0 }}
    >
      {text}
    </span>,
    document.body,
  );
}
