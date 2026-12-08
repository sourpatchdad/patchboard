// Which pages a phone's bottom bar holds, and in what order. Kept with this browser's look.

import { NAV, navPages, PHONE_TABS_MAX, PHONE_TABS_MIN, pickPhoneTabs } from '../lib/nav.ts';
import { setAppearance, useAppearance } from '../lib/appearance.ts';
import { useStore } from '../lib/store.tsx';
import { t } from '../lib/i18n.ts';
import { Section, Arrow } from './ui.tsx';

export function PhoneTabs() {
  const { snap } = useStore();
  const a = useAppearance();
  if (!snap || snap.household) return null;
  const pages = navPages(snap, false);
  const reading = pages.some((p) => p.to === '/reading');
  const picked = pickPhoneTabs(a.phoneTabs, pages.map((p) => p.to), false, reading);
  const rest = pages.filter((p) => !picked.includes(p.to)).map((p) => p.to);
  const name = (to: string) => t(NAV.find((n) => n.to === to)?.label ?? to);
  const save = (next: string[]) => setAppearance({ phoneTabs: next });
  const step = (to: string, by: number) => {
    const i = picked.indexOf(to);
    const next = [...picked];
    next.splice(i, 1);
    next.splice(i + by, 0, to);
    save(next);
  };
  const full = picked.length >= PHONE_TABS_MAX;
  const least = picked.length <= PHONE_TABS_MIN;

  return (
    <Section title="Phone tabs" count={t('{n} of {max}', { n: picked.length, max: PHONE_TABS_MAX })}>
      <p className="settings-note">{t('The bar along the bottom of a phone: two to five pages, then More. Kept with this browser.')}</p>
      <ul className="sec-list tab-pick">
        {picked.map((to, i) => (
          <li key={to} className="sec-row">
            <label className="sec-check">
              <input type="checkbox" checked aria-disabled={least || undefined} onChange={() => !least && save(picked.filter((p) => p !== to))} />
              <span>{name(to)}</span>
            </label>
            <span className="arrange-btns">
              <button type="button" className="cell-btn" disabled={i === 0} onClick={() => step(to, -1)} aria-label={t('Move {name} up', { name: name(to) })}>
                <Arrow to="up" />
              </button>
              <button type="button" className="cell-btn" disabled={i === picked.length - 1} onClick={() => step(to, 1)} aria-label={t('Move {name} down', { name: name(to) })}>
                <Arrow to="down" />
              </button>
            </span>
          </li>
        ))}
        {rest.map((to) => (
          <li key={to} className={`sec-row is-off ${full ? 'is-full' : ''}`}>
            <label className="sec-check">
              {/* Not the disabled attribute: a browser paints that box filled, which reads as ticked on paper. */}
              <input type="checkbox" checked={false} aria-disabled={full || undefined} onChange={() => !full && save([...picked, to])} />
              <span>{name(to)}</span>
            </label>
          </li>
        ))}
      </ul>
      {a.phoneTabs.length > 0 && (
        <button type="button" className="text-button tab-pick-reset" onClick={() => save([])}>
          {t('Back to the usual tabs')}
        </button>
      )}
    </Section>
  );
}
