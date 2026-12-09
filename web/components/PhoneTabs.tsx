// Which pages a phone's bottom bar holds, and in what order: the ones in the
// bar as one list you drag, the rest under it. Kept with this browser's look,
// which is also where a new phone starts.

import { NAV, navPages, PHONE_TABS_MAX, PHONE_TABS_MIN, pickPhoneTabs } from '../lib/nav.ts';
import { setAppearance, useAppearance } from '../lib/appearance.ts';
import { useStore } from '../lib/store.tsx';
import { moved, useDragSort } from '../lib/dragsort.ts';
import { t } from '../lib/i18n.ts';
import type { Snapshot } from '../../shared/types.ts';
import { Section, Arrow } from './ui.tsx';

export function PhoneTabs() {
  const { snap } = useStore();
  // The list has hooks of its own, so it is a component that exists only
  // once there is something to list: Settings opened cold renders this
  // before the first snapshot lands.
  if (!snap || snap.household) return null;
  return <PhoneTabsList snap={snap} />;
}

function PhoneTabsList({ snap }: { snap: Snapshot }) {
  const a = useAppearance();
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
  const sort = useDragSort('tab', (drag, over) => picked.includes(drag) && picked.includes(over) && save(moved(picked, picked.indexOf(drag), picked.indexOf(over))));

  return (
    <Section title="Phone tabs" count={t('{n} of {max}', { n: picked.length, max: PHONE_TABS_MAX })}>
      <p className="settings-note">{t('The bar along the bottom of a phone: two to five pages, then More. A new phone starts from these.')}</p>
      <ul className="tab-pick">
        {picked.map((to, i) => (
          <li key={to} className={`tab-row is-in ${sort.dragging === to ? 'is-dragging' : ''}`} {...sort.bind(to)}>
            <span className="grip" data-grip="tab" aria-hidden>
              ⠿
            </span>
            <span className="tab-name">{name(to)}</span>
            {/* Dragging needs a pointer: the arrows are the keyboard's way, and a mouse's. */}
            <span className="arrange-btns">
              <button type="button" className="cell-btn" disabled={i === 0} onClick={() => step(to, -1)} aria-label={t('Move {name} up', { name: name(to) })}>
                <Arrow to="up" />
              </button>
              <button type="button" className="cell-btn" disabled={i === picked.length - 1} onClick={() => step(to, 1)} aria-label={t('Move {name} down', { name: name(to) })}>
                <Arrow to="down" />
              </button>
            </span>
            <button type="button" className="text-button" disabled={least} onClick={() => save(picked.filter((x) => x !== to))} aria-label={t('Remove {name}', { name: name(to) })}>
              {t('Remove')}
            </button>
          </li>
        ))}
      </ul>
      {rest.length > 0 && (
        <>
          <h3 className="jw-sub tab-rest-head">{t('Under More')}</h3>
          <ul className="tab-pick">
            {rest.map((to) => (
              <li key={to} className="tab-row">
                <span className="tab-name">{name(to)}</span>
                <button type="button" className="text-button" disabled={full} onClick={() => save([...picked, to])} aria-label={t('Add {name}', { name: name(to) })}>
                  {t('Add')}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {a.phoneTabs.length > 0 && (
        <button type="button" className="text-button tab-pick-reset" onClick={() => save([])}>
          {t('Back to the usual tabs')}
        </button>
      )}
    </Section>
  );
}
