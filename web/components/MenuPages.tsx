// Settings, Look: the menu's pages, for every device. Each change is saved as
// it is made and shows in the menu at once; one that fails goes back and says
// why. Phone tabs, under it, stay with each device.

import { useEffect, useRef, useState } from 'react';
import { type Menu } from '../../shared/menu.ts';
import type { Snapshot } from '../../shared/types.ts';
import { t } from '../lib/i18n.ts';
import { navPages } from '../lib/nav.ts';
import { send } from '../lib/send.ts';
import { useStore } from '../lib/store.tsx';
import { Button } from './Button.tsx';
import { PageRows } from './PageRows.tsx';
import { Result } from './Result.tsx';
import { Section } from './ui.tsx';

export function MenuPages() {
  const { snap } = useStore();
  // The list has hooks of its own, so it waits for something to list.
  if (!snap || snap.household) return null;
  return <MenuList snap={snap} />;
}

function MenuList({ snap }: { snap: Snapshot }) {
  // What was just chosen, until the server has the last of it and says so.
  const [mine, setMine] = useState<Menu | null>(null);
  const sending = useRef(0);
  const heard = useRef(snap.menu);
  const [failed, setFailed] = useState<string>();
  const menu = mine ?? snap.menu ?? {};
  useEffect(() => {
    if (!sending.current) setMine(null);
  }, [snap.menu]);
  const latest = useRef(snap.menu);
  latest.current = snap.menu;
  const all = navPages({ ...snap, menu: { order: menu.order } }, false).map((p) => p.to).filter((to) => to !== '/');
  const shown = all.filter((to) => !menu.hidden?.includes(to));
  const hidden = all.filter((to) => menu.hidden?.includes(to));
  // Pages with nothing to show on now keep their place for when they come back.
  const elsewhere = (list: string[] | undefined) => (list ?? []).filter((to) => !all.includes(to));
  const save = async (next: Menu) => {
    setFailed(undefined);
    setMine(next);
    sending.current++;
    const r = await send('/api/menu', { method: 'PUT', body: next });
    sending.current--;
    if (!r.ok) {
      setMine(null);
      setFailed(r.error);
    } else if (!sending.current && heard.current !== latest.current) setMine(null);
    heard.current = latest.current;
  };
  const put = (order: string[], out: string[]) => void save({ order: [...order, ...elsewhere(menu.order)], hidden: [...out, ...elsewhere(menu.hidden)] });
  const changed = !!menu.order?.length || !!menu.hidden?.length;
  return (
    <Section title="Menu" count={t('on every device')}>
      <PageRows
        kind="menu"
        order={shown}
        onOrder={(next) => put([...next, ...hidden], hidden)}
        out={hidden}
        onOut={(to) => put(all, [...hidden, to])}
        onIn={(to) => put(all, hidden.filter((x) => x !== to))}
        head={t('Not in the menu')}
        words={{ out: t('Hide'), outName: (name) => t('Hide {name}', { name }), in: t('Show'), inName: (name) => t('Show {name}', { name }) }}
        disabled={snap.readOnly}
      />
      {hidden.length > 0 && <p className="settings-note">{t('Jump to and links still open these pages.')}</p>}
      <Result failed={failed} />
      {changed && !snap.readOnly && (
        <Button kind="word" className="tab-pick-reset" onClick={() => void save({})}>
          {t('Back to the usual menu')}
        </Button>
      )}
    </Section>
  );
}
