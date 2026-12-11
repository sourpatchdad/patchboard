// One Customize panel, the same on every page: sections to show, hide and
// drag into order, and lists of things to hide (feeds, shows, stacks). Saved
// on the server when you press Done, so every device and Home widget follows.

import { Arrow } from './ui.tsx';
import { useModal } from '../lib/modal.ts';
import { useCallback, useState } from 'react';
import { useLongPress } from '../lib/longpress.ts';
import type { PageId, PageSettings } from '../../shared/pages.ts';
import { moved, useDragSort } from '../lib/dragsort.ts';
import { useStore } from '../lib/store.tsx';
import { t as tr } from '../lib/i18n.ts';
import { Busy } from './Busy.tsx';

export interface SectionDef {
  id: string;
  label: string;
  /** Sections reorder within their group (a page column). */
  group?: string;
}

export interface HideList {
  key: 'hideFeeds' | 'hideCategories' | 'hideShows' | 'hideSources' | 'hideStacks';
  title: string;
  note?: string;
  items: string[];
}

/** This page's saved settings. */
export function usePage(id: PageId): PageSettings {
  return useStore().snap?.pages?.[id] ?? {};
}

export async function savePage(id: PageId, s: PageSettings): Promise<string | null> {
  const res = await fetch(`/api/pages/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' }, body: JSON.stringify(s) });
  return res.ok ? null : (((await res.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${res.status}`);
}

/** The Customize button plus its panel. Hidden in read-only mode. */
export function CustomizePage({ page, title, sections, lists, narrow = false }: { page: PageId; title: string; sections?: SectionDef[]; lists?: HideList[]; narrow?: boolean }) {
  const { snap } = useStore();
  const saved = usePage(page);
  const [open, setOpen] = useState(false);
  // A phone: hold a section's heading and Customize opens, as holding a card on a board opens Arrange.
  const [pageEl, setPageEl] = useState<HTMLElement | null>(null);
  const hold = useCallback(() => setOpen(true), []);
  useLongPress(pageEl, '.section-head, .stack-head', hold, !open && !snap?.readOnly);
  if (snap?.readOnly) return null;
  return (
    <>
      <button type="button" className="button button-quiet page-customize" ref={(b) => setPageEl(b?.closest<HTMLElement>('.page, .reader-layout') ?? null)} onClick={() => setOpen(true)}>
        {tr('Customize')}
      </button>
      {open && <Panel page={page} title={title} sections={sections ?? []} lists={lists ?? []} saved={saved} narrow={narrow} onClose={() => setOpen(false)} />}
    </>
  );
}

function Panel({ page, title, sections, lists, saved, narrow, onClose }: { page: PageId; title: string; sections: SectionDef[]; lists: HideList[]; saved: PageSettings; narrow: boolean; onClose: () => void }) {
  const modal = useModal<HTMLDivElement>(onClose);
  const ids = sections.map((s) => s.id);
  // A narrow screen arranges its own sections: it starts from the wide
  // arrangement, and saving here never moves the wide one (or the reverse).
  const own = narrow && sections.length > 0;
  const from = own && saved.phone ? saved.phone : saved;
  const initialOrder = [...(from.order ?? []).filter((x) => ids.includes(x)), ...ids.filter((x) => !(from.order ?? []).includes(x))];
  const [order, setOrder] = useState(initialOrder);
  const [hidden, setHidden] = useState(new Set(from.hidden ?? []));
  const [hides, setHides] = useState<Record<string, Set<string>>>(() => Object.fromEntries(lists.map((l) => [l.key, new Set(saved[l.key] ?? [])])));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const label = (id: string) => sections.find((s) => s.id === id);
  const sameGroup = (a: string, b: string) => label(a)?.group === label(b)?.group;
  const sort = useDragSort('sec', (drag, over) => sameGroup(drag, over) && setOrder((o) => moved(o, o.indexOf(drag), o.indexOf(over))));
  const groups = [...new Set(sections.map((s) => s.group ?? ''))];
  /** Move within the group: to the previous or next section of the same group. */
  const step = (id: string, dir: -1 | 1) =>
    setOrder((o) => {
      const peers = o.filter((x) => sameGroup(x, id));
      const j = peers.indexOf(id) + dir;
      if (j < 0 || j >= peers.length) return o;
      return moved(o, o.indexOf(id), o.indexOf(peers[j]));
    });

  const done = async (matchWide = false) => {
    setBusy(true);
    const next: PageSettings = own ? { ...saved, phone: { order, hidden: [...hidden] } } : { ...saved, order, hidden: [...hidden] };
    if (matchWide) delete next.phone;
    for (const l of lists) next[l.key] = [...hides[l.key]];
    const e = await savePage(page, next);
    setBusy(false);
    if (e) setErr(e);
    else onClose();
  };
  const toggle = (key: string, item: string) =>
    setHides((h) => {
      const s = new Set(h[key]);
      if (s.has(item)) s.delete(item);
      else s.add(item);
      return { ...h, [key]: s };
    });

  return (
    <div className="palette-backdrop" onClick={onClose}>
      <div className="palette drawer widget-settings page-panel" ref={modal} role="dialog" aria-label={tr('Customize {page}', { page: tr(title) })} onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <h2>{tr('Customize')}{' '}{title}</h2>
          <button type="button" className="text-button" onClick={onClose}>
            {tr('Cancel')}
          </button>
        </header>

        {sections.length > 0 && (
          <>
            <p className="settings-note">{tr('Untick what you don\'t need; drag to reorder.')}</p>
            {groups.map((g) => {
              const ids = order.filter((id) => (label(id)?.group ?? '') === g);
              return (
                <div key={g || 'all'}>
                  {g && <h3 className="jw-sub">{g}</h3>}
                  <ul className="sec-list">
                    {ids.map((id, i) => (
                      <li key={id} className={`sec-row ${sort.dragging === id ? 'is-dragging' : ''}`} {...sort.bind(id)}>
                        <span className="grip" data-grip="sec" aria-hidden>
                          ⠿
                        </span>
                        <label className="sec-check">
                          <input
                            type="checkbox"
                            checked={!hidden.has(id)}
                            onChange={() =>
                              setHidden((h) => {
                                const n = new Set(h);
                                if (n.has(id)) n.delete(id);
                                else n.add(id);
                                return n;
                              })
                            }
                          />
                          <span>{label(id)?.label}</span>
                        </label>
                        <span className="arrange-btns">
                          <button type="button" className="cell-btn" disabled={i === 0} onClick={() => step(id, -1)} aria-label={tr('Move {name} up', { name: label(id)?.label ?? '' })}>
                            <Arrow to="up" />
                          </button>
                          <button type="button" className="cell-btn" disabled={i === ids.length - 1} onClick={() => step(id, 1)} aria-label={tr('Move {name} down', { name: label(id)?.label ?? '' })}>
                            <Arrow to="down" />
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </>
        )}

        {lists.map((l) =>
          l.items.length ? (
            <div key={l.key} className="hide-list">
              <h3 className="jw-sub">{l.title}</h3>
              {l.note && <p className="settings-note">{l.note}</p>}
              <div className="hide-chips">
                {l.items.map((item) => {
                  const on = !hides[l.key].has(item);
                  return (
                    <button key={item} type="button" className={`chip ${on ? '' : 'is-off'}`} aria-pressed={on} onClick={() => toggle(l.key, item)}>
                      {item}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null,
        )}

        <div className="jw-actions">
          <button type="button" className="button board-save" disabled={busy} onClick={() => void done()}>
            <Busy on={!!(busy)} word={tr('Saving...')}>{tr('Save')}</Busy>
          </button>
          {own && saved.phone && (
            <button type="button" className="text-button" disabled={busy} onClick={() => void done(true)}>
              {tr('Match the wide layout')}
            </button>
          )}
          {err && <span className="crit-text" role="alert">{err}</span>}
        </div>
      </div>
    </div>
  );
}
