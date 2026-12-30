// Every container on the box, grouped by compose project. The grouping comes
// from Docker's own labels, so nothing has to be listed in the catalog to show
// up here. Stacks with a problem sort first; healthy rows stay quiet.

import { Button } from '../components/Button.tsx';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import type { Container, StatsData, UptimeData } from '../../shared/types.ts';
import { StartHere } from '../components/Actions.tsx';
import { HealthStrip } from '../components/Squares.tsx';
import { Icon } from '../components/ui.tsx';
import { useJson } from '../lib/api.ts';
import { t, tn } from '../lib/i18n.ts';
import { pct, plural, size } from '../lib/format.ts';
import { containerIcon, iconAsks } from '../../shared/container-icon.ts';
import { containerMap, ctrState, fleet, fleetText, keepsRestarting, serviceFor, stackKey, stackLabel, statusLine, stoppedText, type JackState, useKnownIcons } from '../lib/services.ts';
import { useSource, useStore } from '../lib/store.tsx';
import { useUrlChoice } from '../lib/url.ts';
import { CustomizePage } from '../components/PageCustomize.tsx';
import { RowUpdate } from '../components/Updater.tsx';
import { BatchRowStatus, UpdateAllButton, UpdateAllCard, useUpdateBatch } from '../components/UpdateAll.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { PageSkeleton } from '../components/PageSkeleton.tsx';
import { Segmented } from '../components/Segmented.tsx';

const LOOSE = 'Standalone';
/** Its stack: the compose project, with the host's name when it's another machine's. */
const stackOf = (c: Container) => stackKey(c.project, c.host);
type SortKey = 'problems' | 'name' | 'cpu' | 'memory';
const rank: Record<JackState, number> = { down: 0, warn: 1, idle: 2, up: 3, none: 4 };

export function Stacks() {
  const { snap } = useStore();
  const { data: stats } = useSource<StatsData>('stats');
  const [q, setQ] = useState('');
  const [params, setParams] = useSearchParams();
  const onlyUpdates = params.get('updates') === '1';
  const run = useUpdateBatch();
  const [sort, setSort] = useUrlChoice<SortKey>('sort', ['problems', 'name', 'cpu', 'memory'], 'problems');
  const { hash } = useLocation();
  // Its trouble decides its place for as long as the page is open: one started here stays under the finger.
  const placed = useRef(new Map<string, number>());
  // The same for updates: a row stays in their list once updated, and says so there.
  const waited = useRef(new Set<string>());
  if (!onlyUpdates) waited.current.clear();
  // Every stack folds. A phone starts with the healthy ones folded, a wider
  // screen with all open; a tap flips one, and arriving at a stack opens it.
  const [flipped, setFlipped] = useState<Map<string, boolean>>(() => new Map(hash ? [[decodeURIComponent(hash.slice(1)), true]] : []));
  const [phone, setPhone] = useState(() => matchMedia('(max-width: 760px)').matches);
  useEffect(() => {
    const m = matchMedia('(max-width: 760px)');
    const on = () => setPhone(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  const uptime = useJson<UptimeData>('/api/uptime?days=14', 5 * 60_000).data;
  // Containers with no icon of their own: asked about once, so a custom app gets its letter without a failed request.
  const hasIcon = useKnownIcons(snap ? [...containerMap(snap).values()].flatMap((c) => iconAsks(c, serviceFor(snap, c.name))) : []);

  // Arriving from a container page's breadcrumb: scroll to that stack.
  useEffect(() => {
    if (!hash || !snap) return;
    document.getElementById(`stack-${decodeURIComponent(hash.slice(1))}`)?.scrollIntoView({ block: 'start' });
  }, [hash, !!snap]);

  if (!snap) return <PageSkeleton className="stacks" title={t('Stacks')} rows={8} about />;
  const all = [...containerMap(snap).values()];
  // An update waiting, or a newer copy already pulled and not yet running: both are Update's job.
  const hasUpdate = (c: Container) => !!snap.updates[c.name] || !!c.staleImage;
  const canUpdate = !snap.readOnly && !!snap.features?.includes('updates');
  // A container in an Update all run keeps its row once updated, so the run reads whole.
  const ran = new Set(run.batch?.items.map((i) => i.container));
  const match = (c: Container) => {
    const t = q.trim().toLowerCase();
    if (onlyUpdates && hasUpdate(c)) waited.current.add(c.name);
    if (onlyUpdates && !waited.current.has(c.name) && !ran.has(c.name)) return false;
    return !t || c.name.includes(t) || (c.project ?? '').includes(t) || c.image.toLowerCase().includes(t);
  };

  const groups = new Map<string, Container[]>();
  const hiddenStacks = new Set(snap.pages?.stacks?.hideStacks ?? []);
  const stackNames = [...new Set([...all.map(stackOf), ...hiddenStacks])].sort();
  for (const c of all.filter(match)) {
    const key = stackOf(c);
    if (hiddenStacks.has(key)) continue;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  const s = stats?.containers ?? {};
  const placeOf = (c: Container) => {
    const at = Math.min(rank[ctrState(c)], placed.current.get(c.name) ?? 9);
    placed.current.set(c.name, at);
    return at;
  };
  const worst = (list: Container[]) => Math.min(...list.map(placeOf));
  const cpuOf = (list: Container[]) => list.reduce((n, c) => n + (s[c.name]?.cpu ?? 0), 0);
  const memOf = (list: Container[]) => list.reduce((n, c) => n + (s[c.name]?.memBytes ?? 0), 0);
  const ordered = [...groups].sort(([a, la], [b, lb]) => {
    // Loose containers last, on any host.
    if (a.startsWith(LOOSE) !== b.startsWith(LOOSE)) return a.startsWith(LOOSE) ? 1 : -1;
    if (sort === 'name') return a.localeCompare(b);
    if (sort === 'cpu') return cpuOf(lb) - cpuOf(la) || a.localeCompare(b);
    if (sort === 'memory') return memOf(lb) - memOf(la) || a.localeCompare(b);
    return worst(la) - worst(lb) || a.localeCompare(b);
  });
  // Rows inside a stack follow the same order.
  for (const [, list] of ordered) {
    list.sort((x, y) => {
      if (sort === 'cpu') return (s[y.name]?.cpu ?? -1) - (s[x.name]?.cpu ?? -1);
      if (sort === 'memory') return (s[y.name]?.memBytes ?? -1) - (s[x.name]?.memBytes ?? -1);
      if (sort === 'problems') return placeOf(x) - placeOf(y) || x.name.localeCompare(y.name);
      return x.name.localeCompare(y.name);
    });
  }

  // Totals cover the stacks this page shows; hidden ones are named as hidden.
  const shownCtrs = all.filter((c) => !hiddenStacks.has(stackOf(c)));
  const hiddenCount = [...hiddenStacks].filter((h) => all.some((c) => stackOf(c) === h)).length;
  const totalCpu = shownCtrs.reduce((n, c) => n + (s[c.name]?.cpu ?? 0), 0);
  const totalMem = shownCtrs.reduce((n, c) => n + (s[c.name]?.memBytes ?? 0), 0);
  const { running, of, meant } = fleet(shownCtrs);
  const updateCount = shownCtrs.filter(hasUpdate).length;
  const quietOf = (list: Container[]) => list.every((c) => ['up', 'idle', 'none'].includes(ctrState(c))) && !list.some((c) => hasUpdate(c) || waited.current.has(c.name));
  const openOf = (project: string, list: Container[]) => flipped.get(project) ?? !(phone && quietOf(list));
  // One tap folds every stack, or opens every one once all are folded.
  const anyOpen = ordered.some(([p, l]) => openOf(p, l));
  const setAll = (open: boolean) => setFlipped(new Map(ordered.map(([p]) => [p, open])));
  // The chip keeps the sort; only the filter changes.
  const toggleUpdates = () => {
    const next = new URLSearchParams(params);
    if (onlyUpdates) next.delete('updates');
    else next.set('updates', '1');
    setParams(next);
  };

  return (
    <div className={`page stacks${onlyUpdates && canUpdate ? ' has-acts' : ''}`}>
      <PageHead
        title={t('Stacks')}
        about={
          <>
            <span>{tn(groups.size, '{running} of {of} running in {n} stack', '{running} of {of} running in {n} stacks', { running, of })}</span>
            {meant > 0 && <span>{stoppedText(meant)}</span>}
            {stats && <span>{t('{cpu} CPU, {memory} memory', { cpu: pct(totalCpu), memory: size(totalMem) })}</span>}
            {hiddenCount > 0 && <span>{tn(hiddenCount, '{n} stack hidden', '{n} stacks hidden')}</span>}
          </>
        }
      >
        <CustomizePage
          page="stacks"
          title="Stacks"
          lists={[{ key: 'hideStacks', title: t('Stacks'), note: t('Tap a stack to hide it from this page. Its containers still raise alerts.'), items: stackNames, say: stackLabel }]}
        />
      </PageHead>
      <div className="page-toolbar">
        <Segmented<SortKey> className="sort-seg" label={t('Sort stacks')} options={[['problems', t('Problems first')], ['name', t('A to Z')], ['cpu', t('Busiest CPU')], ['memory', t('Most memory')]]} value={sort} onChange={setSort} />
        <input className="field" type="search" placeholder={t('Filter containers')} aria-label={t('Filter containers by name, stack or image')} value={q} onChange={(e) => setQ(e.target.value)} />
        {/* Stays while the filter is on, even with nothing left, so there's always a way out. */}
        {(updateCount > 0 || onlyUpdates) && (
          <button type="button" className="chip" aria-pressed={onlyUpdates} onClick={toggleUpdates}>
            {onlyUpdates
              ? updateCount ? tn(updateCount, 'Showing {n} image update', 'Showing {n} image updates') : run.batch ? t('Showing the last update run') : t('Show every container')
              : tn(updateCount, 'Show {n} image update', 'Show {n} image updates')}
          </button>
        )}
        {/* Two or more waiting, and nothing running: one hold updates them all, in turn. */}
        {onlyUpdates && canUpdate && updateCount > 1 && !run.batch?.active && <UpdateAllButton onStart={run.start} />}
        {ordered.length > 1 && (
          <Button kind="word" className="stacks-fold" onClick={() => setAll(!anyOpen)}>
            {anyOpen ? t('Hide all') : t('Show all')}
          </Button>
        )}
      </div>
      {run.batch && (onlyUpdates || run.batch.active) && <UpdateAllCard batch={run.batch} error={run.error} onStop={run.stop} onDismiss={run.dismiss} />}
      {!run.batch && run.error && <p className="crit-text" role="alert">{run.error}</p>}
      {/* A breadcrumb to a stack you've hidden says so, instead of landing nowhere. */}
      {hash && hiddenStacks.has(decodeURIComponent(hash.slice(1))) && (
        <p className="update-notice">{t('{name} is hidden on this page. Customize shows it again.', { name: stackLabel(decodeURIComponent(hash.slice(1))) })}</p>
      )}
      <div className="stack-cols" aria-hidden>
        <span />
        <span>{t('14 days')}</span>
        <span>{t('Status')}</span>
        <span>{t('CPU')}</span>
        <span>{t('Memory')}</span>
      </div>

      {ordered.map(([project, list]) => {
        const cpu = list.reduce((n, c) => n + (s[c.name]?.cpu ?? 0), 0);
        const mem = list.reduce((n, c) => n + (s[c.name]?.memBytes ?? 0), 0);
        const quiet = quietOf(list);
        const isOpen = openOf(project, list);
        return (
          <section className={`stack ${quiet ? 'is-quiet' : ''} ${isOpen ? 'is-open' : 'is-shut'}`} key={project} id={`stack-${project}`}>
            <header className="stack-head">
              <h2>{stackLabel(project)}</h2>
              <span className="section-count">{fleetText(list)}</span>
              {stats && list.some((c) => s[c.name]) && (
                <span className="stack-load">
                  <span>{pct(cpu)}</span>
                  <span>{size(mem)}</span>
                </span>
              )}
              <Button kind="word"
                className="stack-toggle"
                aria-expanded={isOpen}
                aria-controls={`stack-rows-${project}`}
                onClick={() => setFlipped((prev) => new Map(prev).set(project, !isOpen))}
              >
                <span className="stack-toggle-word">{isOpen ? t('Hide') : t('Show')}</span>
                <span className="sr-only"> {stackLabel(project)}</span>
                <svg className="stack-toggle-mark" viewBox="0 0 12 12" width="12" height="12" aria-hidden>
                  <path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </Button>
            </header>
            <ul className="stack-rows" id={`stack-rows-${project}`}>
              {list.map((c) => {
                const svc = serviceFor(snap, c.name);
                const st = ctrState(c);
                const load = s[c.name];
                // Updating from the row, where the update is the reason the row is here.
                // In an Update all run, its place in the run; a cancelled one gets its own button back.
                const inRun = run.batch?.items.find((i) => i.container === c.name && i.status !== 'cancelled');
                const act = onlyUpdates && canUpdate && (waited.current.has(c.name) || !!inRun);
                // Stopped with nobody saying it was meant: Start is beside it.
                const fix = !act && !snap.readOnly && placeOf(c) === rank.down && !keepsRestarting(c);
                return (
                  <li key={c.name} className={act || fix ? 'has-act' : undefined}>
                    <Link to={`/c/${c.name}`} className="srow" data-state={st}>
                      <span className="srow-id">
                        <span className="srow-icon"><Icon name={svc?.name ?? c.name} icon={containerIcon(c, all, (n) => serviceFor(snap, n), hasIcon)} size={18} /></span>
                        <span className="srow-name">{c.name}</span>
                        {svc && svc.name.toLowerCase() !== c.name && <span className="srow-app">{svc.name}</span>}
                        {hasUpdate(c) && !act && <span className="tag tag-update" title={c.staleImage ? t('A newer copy is downloaded; Update switches to it') : t('A newer image is out')}>{t('update')}</span>}
                      </span>
                      <HealthStrip states={uptime?.containers[c.name]} days={uptime?.days ?? []} label={t('{name}, last 14 days', { name: c.name })} />
                      <span className="srow-status">{statusLine(c)}</span>
                      <span className="srow-num">{load ? pct(load.cpu) : ''}</span>
                      <span className="srow-num">{load ? size(load.memBytes) : ''}</span>
                    </Link>
                    {fix && <span className="srow-act"><StartHere name={c.name} up={c.state === 'running'} /></span>}
                    {act && (
                      <span className="srow-act">
                        {inRun ? <BatchRowStatus item={inRun} /> : <RowUpdate name={c.name} waiting={hasUpdate(c)} />}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {!all.length && <p className="empty" key="none">{snap.sources.docker?.ok ? t('No containers.') : <>{t("Can't see Docker.")} <Link to="/settings?tab=connections&setup=docker">{t('Check the connection')}</Link></>}</p>}
      {all.length > 0 && ordered.length === 0 && (
        <p className="empty">{onlyUpdates && !updateCount ? t('No image updates left. Every container runs its newest image.') : t('Nothing matches.')}</p>
      )}
    </div>
  );
}
