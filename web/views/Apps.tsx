// Every app as a live tile, then what's running that no app points at, and
// the bookmarks. Edit apps changes all of it in place: order, groups, names,
// what's hidden, icons, and apps added without touching services.yaml.

import { t } from '../lib/i18n.ts';
import { HoldButton } from '../components/Hold.tsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlsoConnected, ServiceSheet } from '../components/ServiceSheet.tsx';
import type { Catalog, CatalogAudit, Service } from '../../shared/types.ts';
import { AppForm, applyAppEdit, type Draft, draftFrom, draftProblem, EditApps, layoutOf } from '../components/AppEditor.tsx';
import { AddAppPicker } from '../components/AddAppPicker.tsx';
import { VersionClash } from '../components/VersionClash.tsx';
import type { JsonWidgetConfig } from '../../shared/jsonwidget.ts';
import { AppTiles, TILE_SORTS, type TileSort } from '../components/AppTiles.tsx';
import { Icon, Section } from '../components/ui.tsx';
import { LoadFailed } from '../components/LoadFailed.tsx';
import { changeLayout, mergeApp, type OneApp, readApps, saveLayout } from '../lib/adopt.ts';
import { useJson } from '../lib/api.ts';
import { containerMap } from '../lib/services.ts';
import { useStore } from '../lib/store.tsx';
import { keepWideOrder, phoneCatalog, renamePhoneOrder } from '../../shared/order.ts';
import { usePhone } from '../lib/phone.ts';
import { useLongPress } from '../lib/longpress.ts';
import { useUrlChoice } from '../lib/url.ts';
import { useLeaveGuard } from '../lib/leave.ts';
import { breakable } from '../lib/format.ts';
import { Busy } from '../components/Busy.tsx';
import { PageSkeleton } from '../components/PageSkeleton.tsx';

export function Apps() {
  const { snap } = useStore();
  const phone = usePhone();
  const [pageEl, setPageEl] = useState<HTMLDivElement | null>(null);
  // Touch: hold a tile to edit the apps, as on a phone's home screen.
  const startRef = useRef<() => void>(() => {});
  const holdToEdit = useCallback(() => startRef.current(), []);
  const [q, setQ] = useState('');
  const [sort, setSort] = useUrlChoice<TileSort>('sort', TILE_SORTS, 'catalog');
  /** The working layout while editing; null otherwise. */
  const [draft, setDraft] = useState<Draft | null>(null);
  useLongPress(pageEl, '.tiles .tile', holdToEdit, !draft && !!snap && !snap.readOnly);
  /** The apps as the server had them when editing began. Saving goes by these, not by a list on screen that may be older. */
  const [from, setFrom] = useState<Catalog | null>(null);
  /** The saved version the draft began from, and the save that met a newer one. */
  const baseRev = useRef<string | undefined>(undefined);
  /** The newer version a refused Start over named. Only its second hold uses it: a Save still asks. */
  const heldRev = useRef<string | undefined>(undefined);
  const [clash, setClash] = useState<{ rev: string; matchWide: boolean } | null>(null);
  /** The draft as editing began, to tell whether anything changed. */
  const [began, setBegan] = useState('');
  useLeaveGuard(!!draft && JSON.stringify(draft) !== began, 'Leave without saving your changes to the apps?');
  const [params, setParams] = useSearchParams();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const audit = useJson<CatalogAudit>('/api/catalog/audit', 5 * 60_000);
  /** The app form to open as editing starts (from a container page). */
  // A service with no tile, open in its own sheet: from Also connected, or ?service=<id>.
  const [service, setService] = useState<{ id: string; connect: boolean } | null>(null);
  // One app's sheet, outside Edit apps: it saves itself with Done.
  const [sheet, setSheet] = useState<{ app: Service; group: string; isNew: boolean; connect: boolean; stat?: JsonWidgetConfig } | null>(null);
  const [adding, setAdding] = useState(false);
  const [sheetErr, setSheetErr] = useState('');
  /** What didn't open because the saved layout didn't load, for Try again: Edit apps, or one app's sheet. */
  const [again, setAgain] = useState<'edit' | { app: Service; group: string; isNew: boolean; connect: boolean } | null>(null);
  // Only the last press opens anything: a slow answer to an earlier one must not replace what is open by then.
  const press = useRef(0);
  const cantLoad = t("Can't load your app settings right now. Nothing in them has changed.");
  /** Open an app's sheet once its saved live number is known, so the form starts from it. */
  const openSheet = async (app: Service, group: string, isNew: boolean, connect = false) => {
    setSheetErr('');
    const mine = ++press.current;
    const got = await readApps().catch(() => null);
    if (mine !== press.current) return;
    if (!got) return setAgain({ app, group, isNew, connect });
    setAgain(null);
    if (isNew) return setSheet({ app, group, isNew, connect });
    // The app as it is now, which may have changed since it was pressed. One that is gone has nothing to open.
    const g = got.catalog.groups.find((x) => x.services.some((s) => s.name === app.name));
    const now = g?.services.find((s) => s.name === app.name);
    if (g && now) setSheet({ app: now, group: g.name, isNew, connect, stat: got.stats[now.name] });
  };
  /** Someone else's version of this app that the sheet has said it would replace. */
  const over = useRef('');
  /** The sheet's Done: this one app's change, applied to the saved layout and saved. */
  const saveSheet = async (app: Service, group: string, stat: JsonWidgetConfig | null) => {
    if (!snap || !sheet) return;
    setSheetErr('');
    const err = await changeLayout(async () => {
      const got = await readApps().catch(() => null);
      if (!got) return { error: cantLoad };
      // Someone else may have changed this app since it opened here: theirs stays wherever this edit didn't touch it.
      const g = got.catalog.groups.find((x) => x.services.some((s) => s.name === sheet.app.name));
      const theirs = g && { app: g.services.find((s) => s.name === sheet.app.name)!, group: g.name, stat: got.stats[sheet.app.name] };
      if (!sheet.isNew && !theirs) return { error: t('{name} was renamed or removed on another device. Close this and look again.', { name: sheet.app.name }) };
      let edit: OneApp = { app, group, stat: stat ?? undefined };
      if (theirs && !sheet.isNew) {
        const both = mergeApp({ app: sheet.app, group: sheet.group, stat: sheet.stat }, edit, theirs);
        const now = JSON.stringify(theirs);
        if (both.clash && over.current !== now) {
          over.current = now;
          return { error: t('{name} was also changed on another device. Press Done again to save yours over it.', { name: sheet.app.name }) };
        }
        edit = both.merged;
      }
      const from = theirs && !sheet.isNew ? { ...sheet, app: theirs.app, group: theirs.group } : sheet;
      const next = applyAppEdit(draftFrom(got.catalog, got.stats), from, edit.app, edit.group, edit.stat ?? null);
      const problem = draftProblem(next);
      return problem ? { error: problem } : { layout: layoutOf(next, got.catalog.renamed, got.catalog.phoneOrder), rev: got.rev };
    });
    if (err) return setSheetErr(err);
    setSheet(null);
  };
  const [openForm, setOpenForm] = useState<{ app: Service; group: string; isNew: boolean; connect?: boolean } | null>(null);
  const startEditing = async () => {
    if (!snap) return;
    setQ('');
    setError('');
    const mine = ++press.current;
    const got = await readApps().catch(() => null);
    if (mine !== press.current) return;
    if (!got) return setAgain('edit');
    setAgain(null);
    // A phone arranges its own order, so it starts from the order it shows.
    const start = draftFrom(phone ? phoneCatalog(got.catalog) : got.catalog, got.stats);
    setBegan(JSON.stringify(start));
    setFrom(got.catalog);
    baseRev.current = got.rev;
    heldRev.current = undefined;
    // A form waiting to open shows the app as it is now.
    setOpenForm((f) => {
      if (!f || f.isNew) return f;
      const g = got.catalog.groups.find((x) => x.services.some((s) => s.name === f.app.name));
      const app = g?.services.find((s) => s.name === f.app.name);
      return g && app ? { ...f, app, group: g.name } : null;
    });
    setDraft(start);
    // The Edit apps button just went away: hand focus to the editing toolbar.
    // Only when focus was lost with that button; never take it from somewhere you've moved on to.
    setTimeout(() => {
      const at = document.activeElement;
      if (!at || at === document.body) document.querySelector<HTMLElement>('.arrange-bar')?.focus();
    }, 50);
  };
  startRef.current = () => void startEditing();
  // Home's Apps widget links here with ?arrange=1; a container page with
  // ?edit=<app> (its icon and live number) or ?adopt=<container>.
  useEffect(() => {
    const name = params.get('app');
    if (!name || !snap) return;
    const g = snap.catalog.groups.find((x) => x.services.some((s) => s.name === name));
    const app = g?.services.find((s) => s.name === name);
    if (g && app) void openSheet(app, g.name, false, params.get('connect') === '1');
    const next = new URLSearchParams(params);
    for (const k of ['app', 'connect']) next.delete(k);
    setParams(next, { replace: true });
  }, [params, !!snap]);
  // ?add=1, from a board's start panel: open Add an app.
  useEffect(() => {
    if (params.get('add') !== '1' || !snap || snap.readOnly) return;
    setAdding(true);
    const next = new URLSearchParams(params);
    next.delete('add');
    setParams(next, { replace: true });
  }, [params, !!snap]);
  useEffect(() => {
    const id = params.get('service');
    if (!id) return;
    setService({ id, connect: params.get('connect') === '1' });
    const next = new URLSearchParams(params);
    for (const k of ['service', 'connect']) next.delete(k);
    setParams(next, { replace: true });
  }, [params]);
  useEffect(() => {
    if (!snap || snap.readOnly) return;
    const edit = params.get('edit');
    const adopt = params.get('adopt');
    if (params.get('arrange') !== '1' && !edit && !adopt) return;
    if (edit) {
      const g = snap.catalog.groups.find((x) => x.services.some((s) => s.name === edit));
      const app = g?.services.find((s) => s.name === edit);
      // ?connect=1 arrives from a broken connection: open its form straight away.
      if (g && app) setOpenForm({ app, group: g.name, isNew: false, connect: params.get('connect') === '1' });
    }
    if (adopt) {
      const d = audit.data?.discovered.find((x) => x.container === adopt);
      if (!audit.data) return; // wait for the list of running containers
      setOpenForm({
        app: { name: d?.name ?? adopt, icon: d?.icon, href: d?.href, container: adopt, source: 'ui' },
        group: snap.catalog.groups[0]?.name ?? 'Apps',
        isNew: true,
      });
    }
    void startEditing();
    const next = new URLSearchParams(params);
    for (const k of ['arrange', 'edit', 'adopt', 'connect']) next.delete(k);
    setParams(next, { replace: true });
  }, [params, !!snap, !!audit.data]);
  if (!snap) return <PageSkeleton className="apps-page" title="Apps" />;

  /**
   * The layout to save. A phone saves its order apart: the groups and apps go
   * back in the order a wide screen has them, and the phone's own order rides
   * along. A wide screen leaves the phone's order as it is.
   */
  const layoutToSave = (d: Draft, matchWide: boolean) => {
    const was = from ?? snap.catalog;
    if (!phone) return layoutOf(d, was.renamed, renamePhoneOrder(was.phoneOrder, d.groups));
    const kept = keepWideOrder(d.groups, was);
    return layoutOf({ ...d, groups: kept.groups }, was.renamed, matchWide ? undefined : kept.phone);
  };
  const save = async (reset: boolean, matchWide = false): Promise<string | null> => {
    setError('');
    if (!reset && draft) {
      const problem = draftProblem(draft);
      if (problem) return setError(problem), problem;
    }
    setSaving(true);
    const r = await saveLayout(reset || !draft ? null : layoutToSave(draft, matchWide), (reset ? heldRev.current : undefined) ?? baseRev.current);
    setSaving(false);
    let err = r;
    if (r && typeof r === 'object') {
      // Starting over takes a second hold. A draft asks which version to keep.
      if (reset) heldRev.current = r.clash;
      else setClash({ rev: r.clash, matchWide });
      err = reset ? t('Your apps also changed on another device. Hold again to go ahead anyway.') : t('Not saved yet: your apps also changed on another device.');
    }
    if (typeof err === 'string') return setError(err), err;
    stopEditing();
    return null;
  };
  const stopEditing = () => {
    setClash(null);
    setDraft(null);
    setOpenForm(null);
    setSort('catalog');
  };
  const match = (name: string) => name.toLowerCase().includes(q.toLowerCase());
  const extra = (audit.data?.discovered ?? []).filter((d) => match(d.name) || match(d.container));
  const dock = snap.catalog.dock.filter((b) => match(b.name));

  return (
    <div className="page apps-page" ref={setPageEl}>
      <div className="page-head">
        <h1 className="page-title">Apps</h1>
        {!draft && <input className="field" type="search" placeholder="Filter apps" aria-label="Filter apps" value={q} onChange={(e) => setQ(e.target.value)} autoFocus={!matchMedia('(pointer: coarse)').matches} />}
      </div>
      {draft ? (
        <div className="arrange-bar" role="toolbar" aria-label={t('Edit apps')} tabIndex={-1}>
          <p>Drag apps and groups to rearrange; the ⋯ menu edits, hides or moves an app.</p>
          <span className="arrange-actions">
            {error && <span className="crit-text" role="alert">{error}</span>}
            {snap.catalog.ordered && (
              <HoldButton className="text-button" danger hint="Hold to start over: order, groups, hidden apps and added apps all go" onConfirm={() => void save(true)}>
                Start over
              </HoldButton>
            )}
            {phone && snap.catalog.phoneOrder && (
              <button type="button" className="text-button" disabled={saving} onClick={() => void save(false, true)}>
                {t('Match the wide layout')}
              </button>
            )}
            <button type="button" className="button button-quiet" onClick={() => (setDraft(null), setOpenForm(null))}>
              Cancel
            </button>
            <button type="button" className="button board-save" disabled={saving} onClick={() => void save(false)}>
              <Busy on={!!(saving)} word={'Saving...'}>Save</Busy>
            </button>
          </span>
        </div>
      ) : (
        <div className="page-toolbar">
          <div className="seg sort-seg" role="group" aria-label="Sort apps">
            {(
              [
                ['catalog', 'Your order'],
                ['status', 'Problems first'],
                ['name', 'A to Z'],
              ] as [TileSort, string][]
            ).map(([v, label]) => (
              <button key={v} type="button" aria-pressed={sort === v} onClick={() => setSort(v)}>
                {label}
              </button>
            ))}
          </div>
          {!snap.readOnly && (
            <div className="apps-actions">
              <button type="button" className="button button-quiet" aria-label={t('Add an app')} onClick={() => setAdding(true)}>
                {phone ? t('Add') : t('Add an app')}
              </button>
              <button type="button" className="button button-quiet" aria-label={t('Edit apps')} onClick={() => void startEditing()}>
                {phone ? t('Edit') : t('Edit apps')}
              </button>
            </div>
          )}
        </div>
      )}
      {again && !draft && <LoadFailed text={cantLoad} retry={() => (again === 'edit' ? startEditing() : openSheet(again.app, again.group, again.isNew, again.connect))} />}
      {clash && (
        <VersionClash
          title={t('Your apps were also changed on another device')}
          onMine={() => {
            baseRev.current = clash.rev;
            return save(false, clash.matchWide);
          }}
          onTheirs={() => {
            setError('');
            stopEditing();
          }}
          onClose={() => setClash(null)}
        />
      )}
      {draft ? (
        <EditApps
          draft={draft}
          onChange={setDraft}
          discovered={audit.data?.discovered ?? []}
          containers={[...containerMap(snap).keys()].sort()}
          initialForm={openForm}
        />
      ) : (
        <>
          <AppTiles filter={q} size="large" sort={sort} legend onEdit={snap.readOnly ? undefined : (s, g) => void openSheet(s, g, false)} />
          {q.trim() && !snap.catalog.groups.some((g) => g.services.some((s) => match(s.name))) && !dock.length && !extra.length && (
            <p className="empty">No apps match “{q.trim()}”.</p>
          )}
        </>
      )}

      {!draft && extra.length > 0 && (
        <Section title="Running here, not listed yet" count={String(extra.length)}>
          {!snap.readOnly && (
            <p className="settings-note">
              <button type="button" className="text-button" onClick={() => void startEditing()}>
                {t('Edit apps')}
              </button>{' '}
              to add any of these in one click.
            </p>
          )}
          <ul className="tile-grid discovered">
            {extra.map((d) => (
              <li className="tile" data-tone="none" key={d.container}>
                <Link className="tile-main" to={`/c/${d.container}`}>
                  <span className="tile-icon">
                    <Icon name={d.name} icon={d.icon} size={24} />
                  </span>
                  <span className="tile-name">{d.name}</span>
                  <span className="tile-stat mono">{d.container}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {!draft && <AlsoConnected snap={snap} onOpen={(id) => setService({ id, connect: false })} />}
      {service && <ServiceSheet id={service.id} connect={service.connect} onClose={() => setService(null)} />}
      {adding && (
        <AddAppPicker
          listed={snap.catalog.groups.flatMap((g) => g.services)}
          running={(audit.data?.discovered ?? []).filter((d) => !snap.catalog.groups.some((g) => g.services.some((s) => s.container === d.container || s.name === d.name)))}
          onPick={(app) => {
            setAdding(false);
            void openSheet(app, snap.catalog.groups[0]?.name ?? 'Apps', true);
          }}
          onOpen={(app) => {
            setAdding(false);
            void openSheet(app, snap.catalog.groups.find((g) => g.services.some((s) => s.name === app.name))?.name ?? 'Apps', false);
          }}
          onClose={() => setAdding(false)}
        />
      )}
      {sheet && (
        <AppForm
          key={sheet.app.name}
          app={sheet.app}
          group={sheet.group}
          isNew={sheet.isNew}
          openConnection={sheet.connect}
          saveLabel={sheet.isNew ? t('Add') : t('Done')}
          error={sheetErr}
          groups={snap.catalog.groups.map((g) => g.name)}
          containers={[...containerMap(snap).keys()].sort()}
          stat={sheet.stat}
          taken={(n) => n.trim().toLowerCase() !== sheet.app.name.toLowerCase() && snap.catalog.groups.some((g) => g.services.some((s) => s.name.toLowerCase() === n.trim().toLowerCase()))}
          onClose={() => setSheet(null)}
          onSave={(app, group, stat) => void saveSheet(app, group, stat)}
        />
      )}

      {!draft && dock.length > 0 && (
        <Section title="Links">
          <ul className="tile-grid tile-shelf">
            {dock.map((b) => (
              <li className="tile" data-tone="none" key={b.name}>
                <a className="tile-main" href={b.href} target="_blank" rel="noreferrer">
                  <span className="tile-icon">
                    <Icon name={b.name} icon={b.icon} size={24} />
                  </span>
                  <span className="tile-name">{b.name}</span>
                  <span className="tile-stat mono">{breakable(new URL(b.href, location.href).hostname.replace(/^www\./, ''))}</span>
                </a>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
