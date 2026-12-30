// Editing apps: everything about what's on the Apps page and Home's Apps
// widget, without touching services.yaml. Drag apps to reorder or into
// another group, drag groups by their grip, rename groups in place, hide or
// show anything, add apps (or adopt running containers in one click), and
// give anything an icon, including an uploaded one. Nothing is saved until
// Save; the result is one layout stored on the server.

import { send, SLOW_MS } from '../lib/send.ts';
import { CertChanged } from './CertTrust.tsx';
import { Sheet } from './Sheet.tsx';
import { useMemo, useRef, useState } from 'react';
import type { JsonWidgetConfig } from '../../shared/jsonwidget.ts';
import type { AddedApp, AppOrder } from '../../shared/order.ts';
import { liveConfig, liveDraft, LiveNumberFields, saveKey } from './LiveNumber.tsx';
import { AppConnection, ShowsUpIn } from './AppSheet.tsx';
import { AddAppPicker } from './AddAppPicker.tsx';
import { orderOf, type PhoneOrder } from '../../shared/order.ts';
import type { Bookmark, Catalog, DiscoveredService, Service } from '../../shared/types.ts';
import { moved, useDragSort } from '../lib/dragsort.ts';
import { useUnsaved } from '../lib/leave.ts';
import { Icon, Arrow } from './ui.tsx';
import { Button } from './Button.tsx';
import { LocalhostNote } from './LocalhostNote.tsx';
import { msg, t, tc, tx } from '../lib/i18n.ts';

export interface EditGroup {
  key: string;
  name: string;
  /** The name the group had when editing began. */
  from?: string;
  services: Service[];
}

export interface Draft {
  groups: EditGroup[];
  hidden: { group: string; service: Service }[];
  dock: Bookmark[];
  hiddenDock: Bookmark[];
  icons: Record<string, string>;
  /** App name -> its live number setup. */
  stats: Record<string, JsonWidgetConfig>;
}

let seq = 0;
const key = () => `g${++seq}`;

export function draftFrom(cat: Catalog, stats: Record<string, JsonWidgetConfig> = {}): Draft {
  return {
    groups: cat.groups.map((g) => ({ key: key(), name: g.name, from: g.name, services: g.services })),
    hidden: cat.hiddenApps ?? [],
    dock: cat.dock,
    hiddenDock: cat.hiddenDock ?? [],
    icons: { ...(cat.iconOverrides ?? {}) },
    stats: { ...stats },
  };
}

/** The layout to save. */
export function layoutOf(d: Draft, prevRenamed?: Record<string, string>, phone?: PhoneOrder): AppOrder {
  const groups = d.groups.map((g) => ({ ...g, name: g.name.trim() }));
  const base = orderOf(groups, prevRenamed);
  const keep = (s: Service, group: string): AddedApp => ({
    name: s.name,
    group,
    ...(s.label ? { label: s.label } : {}),
    href: s.href,
    icon: s.icon,
    container: s.container,
    description: s.description,
    ...(s.expectStopped ? { expectStopped: true } : {}),
    ...(s.check != null ? { check: s.check } : {}),
  });
  const added: AddedApp[] = [
    ...groups.flatMap((g) => g.services.filter((s) => s.source === 'ui').map((s) => keep(s, g.name))),
    // Hidden apps saved here stay saved, so showing one again brings it back.
    ...d.hidden.filter((h) => h.service.source === 'ui').map((h) => keep(h.service, h.group)),
  ];
  const addedLinks = [...d.dock, ...d.hiddenDock].filter((b) => b.source === 'ui').map(({ name, href, icon }) => ({ name, href, ...(icon ? { icon } : {}) }));
  const hidden = [...d.hidden.map((h) => h.service.name), ...d.hiddenDock.map((b) => b.name)];
  const exists = new Set([...groups.flatMap((g) => g.services.map((s) => s.name)), ...d.hidden.map((h) => h.service.name)]);
  const stats = Object.fromEntries(Object.entries(d.stats).filter(([n]) => exists.has(n)));
  return { ...base, hidden, icons: d.icons, added, ...(addedLinks.length ? { addedLinks } : {}), stats, ...(phone ? { phone } : {}) };
}

/** Problems that would stop a save, in plain words. */
/**
 * One app's edit applied to a layout: its icon and live number, and for an
 * app made in the UI, its name, link, container and group. Edit apps applies
 * it to the layout being arranged; an app's own sheet applies it to the saved
 * one and saves at once.
 */
export function applyAppEdit(draft: Draft, form: { app: Service; group: string; isNew: boolean }, app: Service, group: string, stat: JsonWidgetConfig | null): Draft {
  const groups = draft.groups;
  const stats = { ...draft.stats };
  delete stats[form.app.name];
  if (stat) stats[app.name] = stat;
  if (app.source !== 'ui') {
    // Catalog apps: only the icon changes, kept as an override.
    const icons = { ...draft.icons };
    if (!app.icon) delete icons[app.name];
    else if (app.icon !== form.app.icon) icons[app.name] = app.icon;
    return { ...draft, icons, stats, groups: groups.map((g) => ({ ...g, services: g.services.map((s) => (s.name === app.name ? { ...s, icon: app.icon } : s)) })) };
  }
  let gs = groups.map((g) => ({ ...g, services: g.services.filter((s) => s.name !== form.app.name || form.isNew) }));
  let gi = gs.findIndex((g) => g.name === group);
  if (gi < 0) {
    gs = [...gs, { key: key(), name: group, services: [] }];
    gi = gs.length - 1;
  }
  const old = !form.isNew ? groups.find((g) => g.name === form.group)?.services.findIndex((s) => s.name === form.app.name) : -1;
  gs = gs.map((g, j) => {
    if (j !== gi) return g;
    const next = [...g.services];
    if (old != null && old >= 0 && g.name === form.group) next.splice(old, 0, app);
    else next.push(app);
    return { ...g, services: next };
  });
  // An app made here carries its own icon. An override left under its name
  // would win over every later choice, so the edit clears it.
  const icons = { ...draft.icons };
  delete icons[form.app.name];
  delete icons[app.name];
  return { ...draft, groups: gs, icons, stats };
}

export function draftProblem(d: Draft): string | null {
  // "Tools" and "tools" are the same group to a reader, so they count as one name.
  const names = d.groups.map((g) => g.name.trim().toLowerCase());
  if (names.some((n) => !n)) return t('Every group needs a name.');
  if (new Set(names).size !== names.length) return t('Two groups have the same name.');
  return null;
}

// Short enough to fit a tile; the edit panel says the rest.
const SOURCE: Record<string, string> = { yaml: 'services.yaml', labels: msg('Docker label'), ui: msg('Added here') };

export function EditApps({
  draft,
  onChange,
  discovered,
  containers,
  initialForm = null,
}: {
  draft: Draft;
  onChange: (d: Draft) => void;
  discovered: DiscoveredService[];
  containers: string[];
  /** Open this app's form right away (arriving from a container page). */
  initialForm?: { app: Service; group: string; isNew: boolean; connect?: boolean } | null;
}) {
  const [form, setForm] = useState<{ app: Service; group: string; isNew: boolean; connect?: boolean } | null>(initialForm);
  // Add an app opens the picker first; the group it was opened from comes along.
  const [picking, setPicking] = useState<string | null>(null);
  const [link, setLink] = useState({ name: '', href: '' });
  const [linkErr, setLinkErr] = useState('');
  const addLink = () => {
    const name = link.name.trim();
    let href = link.href.trim();
    if (href && !/^https?:\/\//i.test(href)) href = `https://${href}`;
    if (!name || !href) return setLinkErr(t('A link needs a name and an address.'));
    try {
      new URL(href);
    } catch {
      return setLinkErr(t("{address} isn't an address.", { address: link.href }));
    }
    if ([...draft.dock, ...draft.hiddenDock].some((b) => b.name.toLowerCase() === name.toLowerCase())) return setLinkErr(t("There's already a link called {name}.", { name }));
    set({ dock: [...draft.dock, { name, href, source: 'ui' }] });
    setLink({ name: '', href: '' });
    setLinkErr('');
  };
  const groups = draft.groups;
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  const setGroups = (gs: EditGroup[]) => set({ groups: gs });
  const where = (name: string) => {
    for (let gi = 0; gi < groups.length; gi++) {
      const i = groups[gi].services.findIndex((s) => s.name === name);
      if (i >= 0) return { gi, i };
    }
    return null;
  };

  /** Move app (gi, i) to group tg at ti (end when omitted). */
  const moveApp = (gi: number, i: number, tg: number, ti?: number) => {
    if (tg < 0 || tg >= groups.length) return;
    if (gi === tg) {
      const list = groups[gi].services;
      const to = ti ?? list.length - 1;
      if (to < 0 || to >= list.length || to === i) return;
      setGroups(groups.map((g, j) => (j === gi ? { ...g, services: moved(list, i, to) } : g)));
      return;
    }
    const app = groups[gi].services[i];
    setGroups(
      groups.map((g, j) => {
        if (j === gi) return { ...g, services: g.services.filter((_, k) => k !== i) };
        if (j === tg) {
          const next = [...g.services];
          next.splice(ti ?? next.length, 0, app);
          return { ...g, services: next };
        }
        return g;
      }),
    );
  };

  const apps = useDragSort('app', (drag, over) => {
    const from = where(drag);
    if (!from) return;
    if (over.startsWith('@')) {
      const tg = groups.findIndex((g) => g.key === over.slice(1));
      if (tg >= 0 && tg !== from.gi) moveApp(from.gi, from.i, tg);
      return;
    }
    const to = where(over);
    if (to) moveApp(from.gi, from.i, to.gi, to.i);
  });
  const grp = useDragSort(
    'group',
    (drag, over) => {
      const a = groups.findIndex((g) => g.key === drag);
      const b = groups.findIndex((g) => g.key === over);
      if (a >= 0 && b >= 0) setGroups(moved(groups, a, b));
    },
    { gripOnly: true },
  );

  const hide = (gi: number, i: number) => {
    const s = groups[gi].services[i];
    set({
      groups: groups.map((g, j) => (j === gi ? { ...g, services: g.services.filter((_, k) => k !== i) } : g)),
      hidden: [...draft.hidden, { group: groups[gi].name, service: s }],
    });
  };
  const unhide = (n: number) => {
    const h = draft.hidden[n];
    let gi = groups.findIndex((g) => g.name === h.group);
    const gs = gi >= 0 ? groups : [...groups, { key: key(), name: h.group, services: [] }];
    if (gi < 0) gi = gs.length - 1;
    set({
      groups: gs.map((g, j) => (j === gi ? { ...g, services: [...g.services, h.service] } : g)),
      hidden: draft.hidden.filter((_, k) => k !== n),
    });
  };
  const addGroup = () => {
    let n = 1;
    const label = () => (n === 1 ? t('New group') : t('New group {n}', { n }));
    while (groups.some((g) => g.name === label())) n++;
    setGroups([...groups, { key: key(), name: label(), services: [] }]);
  };
  const allNames = useMemo(
    () => new Set([...groups.flatMap((g) => g.services.map((s) => s.name)), ...draft.hidden.map((h) => h.service.name)]),
    [groups, draft.hidden],
  );
  const dupes = new Set(groups.map((g) => g.name.trim().toLowerCase()).filter((n, i, all) => all.indexOf(n) !== i));
  const listed = new Set(groups.flatMap((g) => g.services.map((s) => s.container)).filter(Boolean));
  const adoptable = discovered.filter((d) => !listed.has(d.container) && !allNames.has(d.name));

  /** Said to screen readers after a move from the menu. */
  const [said, setSaid] = useState('');
  const action = (gi: number, i: number, v: string) => {
    const s = groups[gi].services[i];
    // A move re-renders the app in its new place: keep focus on its menu there.
    if (v === 'up' || v === 'down' || v.startsWith('to:')) {
      const to = v.startsWith('to:') ? groups[Number(v.slice(3))]?.name : groups[gi].name;
      const words = { name: s.name, group: to || t('Unnamed group') };
      setSaid(v === 'up' ? t('Moved {name} earlier in {group}.', words) : v === 'down' ? t('Moved {name} later in {group}.', words) : t('Moved {name} to {group}.', words));
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`select[data-app-menu="${CSS.escape(s.name)}"]`)?.focus());
    }
    if (v === 'edit') setForm({ app: s, group: groups[gi].name, isNew: false });
    else if (v === 'hide') hide(gi, i);
    else if (v === 'delete') setGroups(groups.map((g, j) => (j === gi ? { ...g, services: g.services.filter((_, k) => k !== i) } : g)));
    else if (v === 'up') moveApp(gi, i, gi, i - 1);
    else if (v === 'down') moveApp(gi, i, gi, i + 1);
    else if (v.startsWith('to:')) moveApp(gi, i, Number(v.slice(3)));
  };

  return (
    <div className={`tiles tiles-large tiles-arranging ${apps.dragging || grp.dragging ? 'is-dragging-any' : ''}`}>
      {groups.map((g, gi) => (
        <section className={`tile-group ${grp.dragging === g.key ? 'is-dragging' : ''}`} key={g.key} aria-label={g.name} {...grp.bind(g.key)}>
          <header className="tile-group-head arrange-head" data-app={`@${g.key}`}>
            <span className="arrange-name">
              <span className="grip" data-grip="group" title={t('Drag to move this group')} aria-hidden>
                ⠿
              </span>
              <input
                className={`field group-name ${dupes.has(g.name.trim().toLowerCase()) || !g.name.trim() ? 'is-bad' : ''}`}
                value={g.name}
                maxLength={60}
                aria-label={t('Group name: {name}', { name: g.name || t('Unnamed group') })}
                // Hidden apps remember their group by name: a rename takes them along.
                onChange={(e) =>
                  set({
                    groups: groups.map((x, j) => (j === gi ? { ...x, name: e.target.value } : x)),
                    hidden: draft.hidden.map((h) => (h.group === g.name ? { ...h, group: e.target.value } : h)),
                  })
                }
              />
            </span>
            <span className="arrange-btns">
              <button type="button" className="cell-btn" disabled={gi === 0} onClick={() => setGroups(moved(groups, gi, gi - 1))} aria-label={t('Move {name} up', { name: g.name })}>
                <Arrow to="up" />
              </button>
              <button type="button" className="cell-btn" disabled={gi === groups.length - 1} onClick={() => setGroups(moved(groups, gi, gi + 1))} aria-label={t('Move {name} down', { name: g.name })}>
                <Arrow to="down" />
              </button>
              <button type="button" className="cell-btn" onClick={() => setPicking(g.name)} aria-label={t('Add an app to {name}', { name: g.name })} title={t('Add an app here')}>
                +
              </button>
              {g.services.length === 0 && (
                <button type="button" className="cell-btn cell-remove" onClick={() => setGroups(groups.filter((_, j) => j !== gi))} aria-label={t('Remove the empty group {name}', { name: g.name })}>
                  ×
                </button>
              )}
            </span>
          </header>
          <ul className="tile-grid" data-app={`@${g.key}`}>
            {g.services.length === 0 && <li className="tile-drop">{t('Drag apps here')}</li>}
            {g.services.map((s, i) => (
              <li key={s.name} className={`tile tile-arrange ${apps.dragging === s.name ? 'is-dragging' : ''}`} data-tone="none" {...apps.bind(s.name)}>
                <span className="grip tile-grip" data-grip="app" aria-hidden>
                  ⠿
                </span>
                <span className="tile-main">
                  <span className="tile-icon">
                    <Icon name={s.name} icon={s.icon} size={24} />
                  </span>
                  <span className="tile-name">{s.name}</span>
                  <span className="tile-stat">
                    {draft.stats[s.name] ? t('{source}, live number', { source: t(SOURCE[s.source ?? 'yaml']) }) : t(SOURCE[s.source ?? 'yaml'])}
                  </span>
                </span>
                <span className="cell-btn move-to tile-menu" title={t('Edit, hide or move')}>
                  ⋯
                  <select
                    aria-label={t('{name}: edit, hide or move', { name: s.name })}
                    data-app-menu={s.name}
                    value=""
                    onChange={(e) => action(gi, i, e.target.value)}
                    // An arrow on a closed select would pick the next action at once; open the list instead.
                    onKeyDown={(e) => {
                      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.altKey) {
                        e.preventDefault();
                        try {
                          e.currentTarget.showPicker();
                        } catch {
                          /* an older browser: Alt+Down or Space opens it */
                        }
                      }
                    }}
                  >
                    <option value="" disabled>
                      {s.name}
                    </option>
                    <option value="edit">{s.source === 'ui' ? t('Edit...') : t('Icon and live number...')}</option>
                    {s.source === 'ui' ? <option value="delete">{t('Delete')}</option> : <option value="hide">{t('Hide')}</option>}
                    {i > 0 && <option value="up">{t('Move earlier')}</option>}
                    {i < g.services.length - 1 && <option value="down">{t('Move later')}</option>}
                    {groups.length > 1 && (
                      <optgroup label={t('Move to')}>
                        {groups.map((x, j) =>
                          j === gi ? null : (
                            <option key={x.key} value={`to:${j}`}>
                              {x.name || t('Unnamed group')}
                            </option>
                          ),
                        )}
                      </optgroup>
                    )}
                  </select>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <p className="sr-only" role="status">
        {said}
      </p>

      <div className="tile-group edit-extras">
        <span />
        <div className="edit-actions">
          <button type="button" className="button button-quiet" onClick={addGroup}>
            {t('New group')}
          </button>
          <button type="button" className="button button-quiet" onClick={() => setPicking(groups[0]?.name ?? 'Apps')}>
            {t('Add an app')}
          </button>
        </div>
      </div>

      {adoptable.length > 0 && (
        <EditSection title={t('Running here, not listed yet')} note={t('Containers on this server that no app points at. Add one to put it on the board.')}>
          {adoptable.map((d) => (
            <li className="tile tile-arrange" data-tone="none" key={d.container}>
              <span className="tile-main">
                <span className="tile-icon">
                  <Icon name={d.name} icon={d.icon} size={24} />
                </span>
                <span className="tile-name">{d.name}</span>
                <span className="tile-stat mono">{d.container}</span>
              </span>
              <button
                type="button"
                className="cell-btn tile-add"
                aria-label={t('Add {name}', { name: d.name })}
                onClick={() => setForm({ app: { name: d.name, icon: d.icon, href: d.href, container: d.container, source: 'ui' }, group: groups[0]?.name ?? 'Apps', isNew: true })}
              >
                {t('Add')}
              </button>
            </li>
          ))}
        </EditSection>
      )}

      <EditSection title={t('Links')} note={t("Sites that aren't apps on this server: your router, a status page, the bank. They show under Links on Apps.")}>
        {draft.dock.map((b, i) => (
          <li className="tile tile-arrange" data-tone="none" key={b.name}>
            <span className="tile-main">
              <span className="tile-icon">
                <Icon name={b.name} icon={b.icon} size={24} />
              </span>
              <span className="tile-name">{b.name}</span>
              <span className="tile-stat mono">{hostOf(b.href)}</span>
            </span>
            <button aria-label={b.source === 'ui' ? t('Remove {name}', { name: b.name }) : t('Hide {name}', { name: b.name })}
              type="button"
              className="cell-btn tile-add"
              onClick={() =>
                set(b.source === 'ui' ? { dock: draft.dock.filter((_, k) => k !== i) } : { dock: draft.dock.filter((_, k) => k !== i), hiddenDock: [...draft.hiddenDock, b] })
              }
            >
              {b.source === 'ui' ? t('Remove') : t('Hide')}
            </button>
          </li>
        ))}
        <li className="link-add">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addLink();
            }}
          >
            <input className="field" value={link.name} placeholder={t('Name')} aria-label={t('Link name')} onChange={(e) => setLink({ ...link, name: e.target.value })} />
            <input className="field mono" value={link.href} placeholder="https://" aria-label={t('Link address')} onChange={(e) => setLink({ ...link, href: e.target.value })} />
            <button type="submit" className="button button-quiet" disabled={!link.name.trim() || !link.href.trim()}>
              {t('Add link')}
            </button>
            {linkErr && <span className="crit-text" role="alert">{linkErr}</span>}
          </form>
        </li>
      </EditSection>

      {(draft.hidden.length > 0 || draft.hiddenDock.length > 0) && (
        <EditSection title={t('Hidden')} note={t("Not shown on Home, Apps or in search. A hidden app's container still raises an alert if it stops.")}>
          {draft.hidden.map((h, n) => (
            <li className="tile tile-arrange is-hidden" data-tone="none" key={h.service.name}>
              <span className="tile-main">
                <span className="tile-icon">
                  <Icon name={h.service.name} icon={h.service.icon} size={24} />
                </span>
                <span className="tile-name">{h.service.name}</span>
                <span className="tile-stat">{h.group}</span>
              </span>
              <button type="button" className="cell-btn tile-add" aria-label={t('Show {name}', { name: h.service.name })} onClick={() => unhide(n)}>
                {t('Show')}
              </button>
            </li>
          ))}
          {draft.hiddenDock.map((b, n) => (
            <li className="tile tile-arrange is-hidden" data-tone="none" key={`dock-${b.name}`}>
              <span className="tile-main">
                <span className="tile-icon">
                  <Icon name={b.name} icon={b.icon} size={24} />
                </span>
                <span className="tile-name">{b.name}</span>
                <span className="tile-stat">{t('Bookmark')}</span>
              </span>
              <button
                type="button"
                className="cell-btn tile-add"
                onClick={() => set({ hiddenDock: draft.hiddenDock.filter((_, k) => k !== n), dock: [...draft.dock, b] })}
              >
                {t('Show')}
              </button>
            </li>
          ))}
        </EditSection>
      )}

      {picking !== null && (
        <AddAppPicker
          listed={groups.flatMap((g) => g.services)}
          running={adoptable}
          onPick={(app) => {
            setForm({ app, group: picking, isNew: true });
            setPicking(null);
          }}
          onOpen={(app) => {
            setForm({ app, group: groups.find((g) => g.services.some((s) => s.name === app.name))?.name ?? picking, isNew: false });
            setPicking(null);
          }}
          onClose={() => setPicking(null)}
        />
      )}
      {form && (
        <AppForm
          app={form.app}
          group={form.group}
          isNew={form.isNew}
          openConnection={!!form.connect}
          groups={groups.map((g) => g.name)}
          containers={containers}
          stat={draft.stats[form.app.name]}
          taken={(n) => n.trim().toLowerCase() !== form.app.name.toLowerCase() && [...allNames].some((x) => x.toLowerCase() === n.trim().toLowerCase())}
          onClose={() => setForm(null)}
          onSave={(app, group, stat) => {
            onChange(applyAppEdit(draft, form, app, group, stat));
            setForm(null);
          }}
        />
      )}
    </div>
  );
}

const hostOf = (href: string) => {
  try {
    return new URL(href, location.href).hostname.replace(/^www\./, '');
  } catch {
    return href;
  }
};

function EditSection({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return (
    <section className="tile-group edit-section">
      <header className="tile-group-head">
        <h2>{title}</h2>
      </header>
      <div>
        <p className="settings-note edit-note">{note}</p>
        <ul className="tile-grid">{children}</ul>
      </div>
    </section>
  );
}

const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/**
 * A photo or a big PNG, drawn again at 512 pixels at most, so a picture
 * from a phone becomes a small icon file. SVGs and GIFs, which may be
 * animated, go as they are.
 */
async function shrinkIcon(f: File): Promise<Blob> {
  if (!/^image\/(png|jpeg|webp|x-icon|vnd\.microsoft\.icon)$/.test(f.type)) return f;
  const url = URL.createObjectURL(f);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 512 / Math.max(img.naturalWidth, img.naturalHeight));
    if (scale === 1 && f.size <= 512 * 1024) return f;
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * scale));
    c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    // PNG keeps a logo's clear background; a photo has none to keep.
    const type = f.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
    return await new Promise<Blob>((done) => c.toBlob((b) => done(b ?? f), type, 0.9));
  } catch {
    return f;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Add or edit one app. Catalog apps can only change their icon here. */
export function AppForm({
  app,
  group,
  isNew,
  openConnection = false,
  saveLabel,
  error,
  groups,
  containers,
  stat,
  taken,
  onClose,
  onSave,
}: {
  app: Service;
  group: string;
  isNew: boolean;
  /** Arriving from a broken connection: its form starts open, at the top. */
  openConnection?: boolean;
  /** The main button's word: Apply inside Edit apps, Done where the sheet saves itself. */
  saveLabel?: string;
  /** A save that failed after Done, said where you'll see it. */
  error?: string;
  groups: string[];
  containers: string[];
  stat?: JsonWidgetConfig;
  taken: (name: string) => boolean;
  onClose: () => void;
  onSave: (app: Service, group: string, stat: JsonWidgetConfig | null) => void;
}) {
  const ours = app.source === 'ui';
  const [v, setV] = useState<Service>(app);
  const [g, setG] = useState(group);
  useUnsaved(v !== app || g !== group);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const autoIcon = slug(v.name);
  const [live, setLive] = useState(() => liveDraft(app, stat));
  // Bumped when the connection is saved here, so the live number looks again.
  const [connTick, setConnTick] = useState(0);

  const upload = async (picked: File) => {
    setErr('');
    setBusy(true);
    try {
      // Any photo shrinks to fit; an SVG or GIF goes as it is, up to 10 MB.
      const f = await shrinkIcon(picked);
      if (f.size > 10 * 1024 * 1024) {
        setBusy(false);
        return setErr(t('Icons can be up to 10 MB.'));
      }
      const sent = await send<{ icon: string }>('/api/icons', { body: f, type: f.type || picked.type || 'application/octet-stream', ms: SLOW_MS });
      if (!sent.ok) setErr(sent.error);
      else setV({ ...v, icon: sent.data.icon });
    } catch {
      setErr(t('Upload failed. Try again.'));
    }
    setBusy(false);
  };

  const done = async () => {
    const name = v.name.trim();
    if (ours) {
      if (!name) return setErr(t('Give it a name.'));
      if (taken(name)) return setErr(t("There's already an app called {name}.", { name }));
      if (v.href) {
        try {
          if (!['http:', 'https:'].includes(new URL(v.href).protocol)) throw new Error();
        } catch {
          return setErr(t('The link needs to start with http:// or https://'));
        }
      }
      if (!g.trim()) return setErr(t('Pick a group.'));
    }
    let cfg: JsonWidgetConfig | null;
    try {
      cfg = liveConfig(name || app.name, live);
    } catch (e) {
      return setErr((e as Error).message);
    }
    const keyErr = await saveKey(name || app.name, live.key);
    if (keyErr) return setErr(keyErr);
    onSave({ ...v, name, icon: v.icon?.trim() || (ours ? autoIcon || undefined : undefined), href: v.href?.trim() || undefined, container: v.container || undefined }, g.trim(), cfg);
  };

  return (
    <Sheet title={isNew ? t('Add an app') : ours ? t('Edit {name}', { name: app.name }) : app.name} name={isNew ? t('Add an app') : t('Edit {name}', { name: app.name })} close={t('Cancel')} onClose={onClose} className="widget-settings">
      {!ours && <p className="settings-note">{app.source === 'labels' ? t('This app comes from a Docker label. Change its name and link there, and its icon and live number here.') : t('This app comes from services.yaml. Change its name and link there, and its icon and live number here.')}</p>}
      <div className="ws-form">
        {/* Here to fix it: the connection leads. */}
        {openConnection && <AppConnection app={{ ...v, name: v.name || app.name }} startOpen onChange={() => setConnTick((n) => n + 1)} />}
        {ours && (
          <>
            <label>
              <span>{t('Name')}</span>
              <input className="field" value={v.name} maxLength={60} autoFocus placeholder="Jellyfin" onChange={(e) => setV({ ...v, name: e.target.value })} />
            </label>
            <label>
              <span>{t('Link, opened when you click it')}</span>
              <input className="field mono" value={v.href ?? ''} placeholder="https://jellyfin.example.com" onChange={(e) => setV({ ...v, href: e.target.value })} />
              <LocalhostNote address={v.href} link />
            </label>
            <label>
              <span>{t('Container, for its status, logs and actions')}</span>
              <select className="field" value={v.container ?? ''} onChange={(e) => setV({ ...v, container: e.target.value || undefined })}>
                <option value="">{t('None, only a link')}</option>
                {containers.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>{t('Group')}</span>
              <input className="field" list="pb-groups" value={g} placeholder={t('Pick or type a new one')} onChange={(e) => setG(e.target.value)} />
              <datalist id="pb-groups">
                {groups.map((x) => (
                  <option key={x} value={x} />
                ))}
              </datalist>
            </label>
          </>
        )}
        <div className="ws-row">
          <span>{t('Icon')}</span>
          <div className="icon-pick">
            <button type="button" className="icon-preview" title={t('Upload your own icon')} aria-label={t('Upload your own icon')} disabled={busy} onClick={() => file.current?.click()}>
              <Icon key={v.icon ?? autoIcon} name={v.name || '?'} icon={v.icon || (ours ? autoIcon : app.icon)} size={56} />
            </button>
            <input
              className="field mono"
              value={v.icon ?? ''}
              placeholder={ours ? t('{icon} (matched by name)', { icon: autoIcon || 'name' }) : t('Leave empty to use the catalog icon')}
              aria-label={t('Icon name or URL')}
              onChange={(e) => setV({ ...v, icon: e.target.value || undefined })}
            />
            <Button kind="quiet" busy={busy} working={t('Uploading...')} onClick={() => file.current?.click()}>
              {tc('Upload', 'button')}
            </Button>
            <input
              ref={file}
              type="file"
              hidden
              accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif,image/x-icon"
              onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])}
            />
          </div>
          <span className="settings-note">
            {tx('A name from {one} or {other} (like {example}), any image URL, or your own file.', {
              one: <a href="https://dashboardicons.com" target="_blank" rel="noreferrer">dashboard icons</a>,
              other: <a href="https://selfh.st/icons/" target="_blank" rel="noreferrer">selfh.st</a>,
              example: <code>jellyfin</code>,
            })}
          </span>
        </div>
        <CertChanged name={app.name} />
        {!openConnection && <AppConnection app={{ ...v, name: v.name || app.name }} onChange={() => setConnTick((n) => n + 1)} />}
        <LiveNumberFields key={connTick} app={{ ...v, name: v.name || app.name }} d={live} onChange={setLive} />
        <ShowsUpIn app={{ ...v, name: v.name || app.name }} />
      </div>
      <div className="jw-actions">
        <button type="button" className="button board-save" onClick={() => void done()}>
          {saveLabel ?? (isNew ? t('Add') : t('Apply'))}
        </button>
        {(err || error) && <span className="crit-text" role="alert">{err || error}</span>}
      </div>
    </Sheet>
  );
}
