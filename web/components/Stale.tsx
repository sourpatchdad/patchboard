// What a page says once the server has been silent for a minute: that it is
// reconnecting, and from when what it shows is. In place of any all-clear.

import { needsYou } from '../lib/attention.ts';
import { useAppearance } from '../lib/appearance.ts';
import { t, tn } from '../lib/i18n.ts';
import { locale } from '../lib/region.ts';
import { useStore } from '../lib/store.tsx';

/** The words, or null while what's shown is current. With trouble up it says that, unless `plain`. */
export function useStaleText(plain = false): string | null {
  const { snap, asOf } = useStore();
  const { clock24 } = useAppearance();
  if (!snap || asOf === null) return null;
  const at = new Date(asOf);
  // Past midnight a time alone would read as today's.
  const other = at.toDateString() !== new Date().toDateString();
  const time = at.toLocaleString(locale(), { ...(other ? { weekday: 'short' } : {}), hour: clock24 ? '2-digit' : 'numeric', minute: '2-digit', hour12: !clock24 })
    // Never "PM" on a line of its own.
    .replace(/\s/g, '\u00a0');
  const n = needsYou(snap.alerts).length;
  return n && !plain ? tn(n, 'Reconnecting. One thing needed you at {time}.', 'Reconnecting. {n} things needed you at {time}.', { time }) : t('Reconnecting. This is from {time}.', { time });
}

/** One plain line, for a page with no status line of its own. */
export function StaleLine() {
  const text = useStaleText(true);
  return text && <p className="stale-line">{text}</p>;
}

/** The same for a screen reader, on every page: said once when the server goes silent, and once when it is back. */
export function StaleVoice() {
  const text = useStaleText();
  const { asOf, wasOld } = useStore();
  return (
    <p className="sr-only stale-voice" role="status">
      {text ?? (asOf === null && wasOld ? t('Connected again.') : '')}
    </p>
  );
}
