// Which pages a phone's bottom bar holds, and in what order: the ones in the
// bar as one list you drag, the rest under it. Kept with this browser's look,
// which is also where a new phone starts.

import { navPages, PHONE_TABS_MAX, PHONE_TABS_MIN, pickPhoneTabs } from '../lib/nav.ts';
import { setAppearance, useAppearance } from '../lib/appearance.ts';
import { useStore } from '../lib/store.tsx';
import { t } from '../lib/i18n.ts';
import type { Snapshot } from '../../shared/types.ts';
import { Button } from './Button.tsx';
import { PageRows } from './PageRows.tsx';
import { Section } from './ui.tsx';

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
  const save = (next: string[]) => setAppearance({ phoneTabs: next });
  const full = picked.length >= PHONE_TABS_MAX;
  const least = picked.length <= PHONE_TABS_MIN;

  return (
    <Section title="Phone tabs" count={t('{n} of {max}', { n: picked.length, max: PHONE_TABS_MAX })}>
      <PageRows
        kind="tab"
        order={picked}
        onOrder={save}
        out={rest}
        onOut={(to) => save(picked.filter((x) => x !== to))}
        onIn={(to) => save([...picked, to])}
        head={t('Under More')}
        words={{ out: t('Remove'), outName: (name) => t('Remove {name}', { name }), in: t('Add'), inName: (name) => t('Add {name}', { name }) }}
        atLeast={least}
        full={full}
      />
      {a.phoneTabs.length > 0 && (
        <Button kind="word" className="tab-pick-reset" onClick={() => save([])}>
          {t('Back to the usual tabs')}
        </Button>
      )}
    </Section>
  );
}
