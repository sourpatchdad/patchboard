// The box itself: pool, datasets, disks, resources, and what TrueNAS has to
// say. Pool health and capacity come from the TrueNAS API; CPU and memory
// from the host; history from Patchboard's own samples.

import type { Container } from '../../shared/types.ts';
import { isMeant } from '../../shared/stopped.ts';
import { ctrState, fleetText, standingOf, statusLine } from '../lib/services.ts';
import { Roll } from '../components/Roll.tsx';
import { Fragment, useEffect, useState } from 'react';
import { arrange } from '../../shared/pages.ts';
import { CustomizePage, type SectionDef, usePage } from '../components/PageCustomize.tsx';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useLanding } from '../lib/landing.ts';
import { type BackupRun, type BackupsData, type DockerData, driveLimits, type GlancesData, type GlancesHost, type NasSystem, type Pool, type Series, type StatsData, type SystemData, type TruenasData } from '../../shared/types.ts';
import { Spark, Split } from '../components/Spark.tsx';
import { HourHeatmap } from '../components/Squares.tsx';
import { Ago, Empty, Led, Meter, Section } from '../components/ui.tsx';
import { useHistory } from '../lib/api.ts';
import { agoLong, duration, pct, plural, shortDate, size, speed, temp, uptime } from '../lib/format.ts';
import { storageLevel, useLimits, useNow, useSource, useStore } from '../lib/store.tsx';
import { useAppearance } from '../lib/appearance.ts';
import { locale } from '../lib/region.ts';
import { t, tn } from '../lib/i18n.ts';
import { tabKeys } from '../lib/tabs.ts';
import { ONE_COLUMN, useMedia } from '../lib/phone.ts';
import { useUrlChoice } from '../lib/url.ts';
import { Behind, PageHead } from '../components/PageHead.tsx';
import { PageSkeleton } from '../components/PageSkeleton.tsx';
import { recordedPool } from '../../shared/pools.ts';

const DAY = 86_400_000;

const MAIN = ['storage', 'datasets', 'alerts', 'cloudsync', 'backups'];
const SIDE = ['resources', 'cpu', 'busiest', 'disks'];

// A phone or an upright tablet shows one part of the page at a time, picked from a segmented
// control, instead of every section in one long column.
const SEGS = ['storage', 'backups', 'machine'] as const;
type Seg = (typeof SEGS)[number];
const segLabel = (s: Seg) => (s === 'storage' ? t('Storage') : s === 'backups' ? t('Backups') : t('Machine'));
const SEG_OF: Record<string, Seg> = { storage: 'storage', datasets: 'storage', alerts: 'storage', cloudsync: 'storage', backups: 'backups', resources: 'machine', cpu: 'machine', busiest: 'machine', disks: 'machine' };
const SERVER_SECTIONS: SectionDef[] = [
  { id: 'storage', label: 'Storage', group: 'Storage and backups' },
  { id: 'datasets', label: 'Datasets', group: 'Storage and backups' },
  { id: 'backups', label: 'Backups', group: 'Storage and backups' },
  { id: 'resources', label: 'Resources', group: 'The machine' },
  { id: 'cpu', label: 'CPU by hour', group: 'The machine' },
  { id: 'busiest', label: 'Busiest containers', group: 'The machine' },
  { id: 'disks', label: 'Disks', group: 'The machine' },
  { id: 'alerts', label: 'TrueNAS alerts', group: 'Storage and backups' },
  { id: 'cloudsync', label: 'Cloud sync', group: 'Storage and backups' },
];

// A short landscape screen, such as a wall tablet: the page packs into tight
// columns (styles.css, "Server at a glance") and the CPU week goes last, so
// everything else fits the first screen. Kept in step with that media query.
const GLANCE = '(min-width: 900px) and (max-height: 720px) and (orientation: landscape)';

function useGlance(): boolean {
  const [on, setOn] = useState(() => matchMedia(GLANCE).matches);
  useEffect(() => {
    const m = matchMedia(GLANCE);
    const change = () => setOn(m.matches);
    m.addEventListener('change', change);
    return () => m.removeEventListener('change', change);
  }, []);
  return on;
}

/** A size as du writes it ("17G", "1.5M") in words people read: "17 GB". */
const duSize = (s: string) => s.replace(/^([\d.]+)([KMGTP])i?B?$/i, (_, n: string, u: string) => `${n} ${u.toUpperCase()}B`);

const toneOf = (level: string) => (level === 'crit' ? 'crit' : level === 'warn' ? 'warn' : undefined);
const worstOf = (tones: (string | undefined)[]) => (tones.includes('crit') ? 'crit' : tones.includes('warn') ? 'warn' : undefined);

export function Server() {
  const { snap } = useStore();
  const now = useNow(30_000);
  const { state: nasState, data: nas } = useSource<TruenasData>('truenas');
  const { data: sys } = useSource<SystemData>('system');
  const page = usePage('server');
  const glance = useGlance();
  useLanding(!!snap);
  const { hash } = useLocation();
  const [params, setParams] = useSearchParams();
  const { data: docker } = useSource<DockerData>('docker');
  const { data: backups } = useSource<BackupsData>('backups');
  const limits = useLimits();
  // A phone or a tablet held upright, where the two columns would stack into one.
  // A short landscape screen keeps its three columns (GLANCE): a wall tablet
  // is narrower than one column's limit, and the segments would leave it
  // scrolling a third of the page.
  const phone = useMedia(ONE_COLUMN) && !glance;
  const [seg, setSeg] = useUrlChoice<Seg>('show', SEGS, 'storage');
  // A link to one section (#disks, from the header's drive temperatures) opens the part that holds it.
  const linked = SEG_OF[decodeURIComponent(hash.slice(1)).replace(/^storage-.*/, 'storage')];
  useEffect(() => {
    if (phone && linked && linked !== seg) setSeg(linked);
  }, [phone, linked]);
  if (!snap) return <PageSkeleton className="server" title={t('Server')} about />;
  // Other Docker hosts (DOCKER_HOSTS) each get a view of their own: ?host=name.
  const others = (docker?.hosts ?? []).map((h) => h.name);
  const host = others.includes(params.get('host') ?? '') ? params.get('host')! : null;
  const nasSource = NAS_SOURCES.map((id) => snap.sources[id]).find(Boolean);
  const localName = nas?.hostname ?? (nasSource?.data as NasSystem | null)?.name ?? t('This server');
  const all = [null, ...others];
  const go = (h: string | null) => setParams(h ? { host: h } : {});
  const picker = others.length > 0 && (
    <div className="server-hosts-bar">
      <div className="seg server-hosts" role="tablist" aria-label={t('Server')} onKeyDown={tabKeys}>
        {all.map((h) => (
          <button key={h ?? ''} type="button" role="tab" aria-controls="server-panel" aria-selected={host === h} tabIndex={host === h ? 0 : -1} onClick={() => go(h)}>
            {h ?? localName}
          </button>
        ))}
      </div>
    </div>
  );
  if (host) return <OtherServer host={host} picker={picker} docker={docker} now={now} />;
  // Arriving at a section you've hidden (the header's CPU graph, say): say so, instead of landing nowhere.
  const wanted = decodeURIComponent(hash.slice(1)).replace(/^storage-.*/, 'storage');
  const hiddenHere = ((phone && page.phone ? page.phone : page).hidden ?? []).includes(wanted) ? SERVER_SECTIONS.find((x) => x.id === wanted)?.label : undefined;

  const wrongIn: Record<Seg, 'warn' | 'crit' | undefined> = {
    storage: worstOf([
      ...(nas?.pools ?? []).map((p) => (p.healthy ? toneOf(storageLevel(p.usedPct, limits)) : 'crit')),
      ...(nas?.alerts ?? []).map((a) => LEVEL_TONE[a.level]),
      ...((nasSource?.data as NasSystem | null)?.volumes ?? []).map((v) => (v.status === 'failed' ? 'crit' : v.status === 'warn' ? 'warn' : undefined)),
      ...(nas?.cloudSync ?? []).map((c) => (c.enabled && (c.state === 'FAILED' || c.state === 'ERROR') ? 'crit' : undefined)),
    ]),
    backups: worstOf([backups?.db, backups?.files].map((runs) => (runs?.at(-1)?.items.some((i) => !i.ok) ? 'crit' : undefined))),
    machine: worstOf((nas?.disks ?? []).map((d) => (d.tempC != null && d.tempC >= driveLimits(limits, d.solid).warnC ? 'warn' : undefined))),
  };

  const part = (id: string) => {
    switch (id) {
      case 'storage':
        return nas ? (
          nas.pools.map((p) => <PoolSection key={p.name} pool={p} tracked={p.name === recordedPool(nas.pools, snap.poolHistory)?.name} snapshots={nas.snapshots} now={now} />)
        ) : nasSource ? (
          <NasStorage nas={nasSource.data as NasSystem | null} label={nasSource.label} />
        ) : (
          <FallbackStorage sys={sys} configured={!!nasState} error={nasState?.error} />
        );
      case 'datasets':
        return nas && nas.datasets.length > 0 ? <Datasets nas={nas} /> : null;
      case 'backups':
        return <Backups now={now} />;
      case 'resources':
        return <Resources sys={sys} nas={nas} />;
      case 'cpu':
        return <CpuWeek />;
      case 'busiest':
        return <Busiest />;
      case 'disks':
        return nas && nas.disks.length > 0 ? <Disks nas={nas} /> : null;
      case 'alerts':
        return nas ? <NasAlerts nas={nas} now={now} /> : null;
      case 'cloudsync':
        return nas && nas.cloudSync.length > 0 ? <CloudSync nas={nas} now={now} /> : null;
    }
    return null;
  };

  const facts = [
    nas?.hostname,
    nas?.version && nas.version.replace(/^TrueNAS-/, 'TrueNAS '),
    sys && t('up {time}', { time: uptime(sys.uptimeSec) }),
    sys && tn(sys.cores, '{n} core', '{n} cores'),
    sys?.mem && t('{size} memory', { size: size(sys.mem.total) }),
  ].filter(Boolean);

  return (
    <div className="page server">
      <PageHead title={t('Server')} about={facts.join(', ')}>
        <CustomizePage page="server" title="Server" sections={SERVER_SECTIONS} narrow={phone} />
      </PageHead>
      <Behind sources={['truenas', ...NAS_SOURCES, 'system']} />
      {!glance && picker}

      {hiddenHere && <p className="update-notice">{t('{name} is hidden on this page. Customize shows it again.', { name: t(hiddenHere) })}</p>}
      {phone ? (
        <>
          <div className="seg server-segs" role="tablist" aria-label={t('Server')} onKeyDown={tabKeys}>
            {SEGS.map((s) => (
              <button key={s} type="button" role="tab" aria-controls="server-panel" aria-selected={seg === s} tabIndex={seg === s ? 0 : -1} onClick={() => setSeg(s)}>
                {segLabel(s)}
                {/* What is wrong in a part that isn't showing is said on its name. */}
                {wrongIn[s] && (
                  <>
                    <span className="seg-mark" data-tone={wrongIn[s]} aria-hidden />
                    <span className="sr-only">, {t('needs attention')}</span>
                  </>
                )}
              </button>
            ))}
          </div>
          <div className="detail-main" id="server-panel" role="tabpanel" aria-label={segLabel(seg)}>
            {[...arrange(MAIN, page, true), ...arrange(SIDE, page, true)]
              .filter((id) => SEG_OF[id] === seg)
              .map((id) => (
                <Fragment key={id}>{part(id)}</Fragment>
              ))}
          </div>
        </>
      ) : (
      <div className="detail-grid" id="server-panel" role={picker ? 'tabpanel' : undefined} aria-label={picker ? host ?? localName : undefined}>
        <div className="detail-main">
          {/* At a glance the machines head the first column, not a row across all three.
              A wall device moves them to the strip along the foot of the screen. */}
          {glance && picker}
          {arrange(MAIN, page).map((id) => <Fragment key={id}>{part(id)}</Fragment>)}
        </div>
        <aside className="detail-side">
          {arrange(SIDE, page)
            .sort((a, b) => (glance ? Number(a === 'cpu') - Number(b === 'cpu') : 0))
            .map((id) => (
              <Fragment key={id}>{part(id)}</Fragment>
            ))}
        </aside>
      </div>
      )}
    </div>
  );
}

/** `tracked`: this pool has the history, so it gets the growth line and forecast. */
function PoolSection({ pool, tracked, snapshots, now }: { pool: Pool; tracked: boolean; snapshots: number | null; now: number }) {
  const limits = useLimits();
  const h = useHistory(['pool.used', 'pool.size'], 24 * 90, 120, 15 * 60_000);
  const level = storageLevel(pool.usedPct, limits);
  const errors = pool.disks.reduce((n, d) => n + d.errors, 0);
  const scan = pool.scan;
  return (
    <Section title="Storage" count={pool.name} id={`storage-${pool.name}`}>
      <div className="pool-figure">
        <span className="big-num">
          {Math.round(pool.usedPct)}
          <span className="roll-unit">%</span>
        </span>
        <span className="pool-words">
          {t('{used} used of {total}.', { used: size(pool.usedBytes), total: size(pool.sizeBytes) })}
          <br />
          {t('{size} free.', { size: size(pool.freeBytes) })}
        </span>
      </div>
      <Meter label={t('Storage used on {name}', { name: pool.name })} value={pool.usedPct} level={level} />
      {tracked && <p className="forecast-line">{forecast(h['pool.used'], pool, now)}</p>}
      {tracked && <Spark data={h['pool.used']} height={40} format={size} min={Math.min(...(h['pool.used'] ?? [[0, 0]]).map((p) => p[1])) * 0.98} label={t('Pool used, last 90 days')} />}
      <dl className="ledger">
        <Row k={t('Health')}>
          <span className={pool.healthy ? '' : 'crit-text'}>
            {pool.healthy ? t('Online') : pool.status.toLowerCase()}
          </span>
          <span className="ledger-aside">
            {layoutText(pool)}
            {errors ? `, ${tn(errors, '{n} error', '{n} errors')}` : `, ${t('no errors')}`}
          </span>
        </Row>
        <Row k={t('Disks')}>
          <span className="mono">{pool.disks.map((d) => d.name).join(' ')}</span>
        </Row>
        {scan && (
          <Row k={scan.kind === 'RESILVER' ? t('Resilver') : t('Last scrub')}>
            {scan.state === 'SCANNING'
              ? t('Running now')
              : scan.endedAt
                ? `${shortDate(scan.endedAt)}, ${agoLong(scan.endedAt, now)}`
                : scan.state.toLowerCase()}
            <span className="ledger-aside">
              {scan.startedAt && scan.endedAt ? `${t('took {time}', { time: duration(scan.endedAt - scan.startedAt) })}, ` : ''}
              {scan.errors ? <span className="crit-text">{tn(scan.errors, '{n} error', '{n} errors')}</span> : t('no errors')}
            </span>
          </Row>
        )}
        {snapshots != null && (
          <Row k={t('Snapshots')}>
            <span className="num">{snapshots}</span>
          </Row>
        )}
      </dl>
    </Section>
  );
}

function layoutText(p: Pool): string {
  const kind = p.layout.toLowerCase();
  const n = p.disks.length;
  if (kind === 'mirror') return t('mirror of {n} disks', { n });
  if (kind.startsWith('raidz')) return t('{layout} of {n} disks', { layout: p.layout, n });
  if (kind === 'stripe' || kind === 'disk') return tn(n, '{n} disk', '{n} disks');
  return `${p.layout}, ${tn(n, '{n} disk', '{n} disks')}`;
}

/**
 * A plain sentence from a straight line through the last 30 days of samples:
 * how fast the pool grows, and when it crosses the next threshold.
 */
function forecast(series: Series | undefined, pool: Pool, now: number): string {
  // Still loading is not the same as having no history: say nothing yet.
  if (!series) return ' ';
  const recent = (series ?? []).filter(([t]) => t >= now - 30 * DAY);
  if (recent.length < 3 || recent[recent.length - 1][0] - recent[0][0] < 5 * DAY) {
    return t('Collecting history. A growth forecast appears after a few days of samples.');
  }
  const n = recent.length;
  const mt = recent.reduce((s, p) => s + p[0], 0) / n;
  const mv = recent.reduce((s, p) => s + p[1], 0) / n;
  let num = 0;
  let den = 0;
  for (const [t, v] of recent) {
    num += (t - mt) * (v - mv);
    den += (t - mt) ** 2;
  }
  const perDay = den ? (num / den) * DAY : 0;
  const spanDays = Math.round((recent[n - 1][0] - recent[0][0]) / DAY);
  if (perDay < 1 * 2 ** 30) {
    return perDay < -1 * 2 ** 30
      ? t('Shrinking over the last {n} days, by about {size} a week.', { n: spanDays, size: size(-perDay * 7) })
      : t('Holding steady: under 1 GB a day over the last {n} days.', { n: spanDays });
  }
  const target = [80, 90, 95].find((x) => x > pool.usedPct);
  const rate = t('Growing about {size} a week.', { size: size(perDay * 7) });
  if (!target) return `${rate} ${t('The pool is past 95%.')}`;
  const days = ((target / 100) * pool.sizeBytes - pool.usedBytes) / perDay;
  if (days > 3650) return `${rate} ${t('{pct}% is over ten years away.', { pct: target })}`;
  const when = new Date(now + days * DAY).toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
  return `${rate} ${t('{pct}% around {when}.', { pct: target, when })}`;
}

function FallbackStorage({ sys, configured, error }: { sys: SystemData | null; configured: boolean; error?: string }) {
  return (
    <Section title="Storage" id="storage">
      {sys?.pool && (
        <div className="pool-figure">
          <span className="big-num">
            {Math.round(sys.pool.usedPct)}
            <span className="roll-unit">%</span>
          </span>
          <span className="pool-words">{t('of {path}, which may be one dataset rather than the whole pool.', { path: sys.pool.path })}</span>
        </div>
      )}
      <p className="detail-note">
        {configured
          ? t("Can't reach TrueNAS: {error}.", { error: error?.replace(/\.$/, '') ?? t('no answer yet') })
          : t('Connect your NAS for real pool capacity, health, disks and alerts.')}{' '}
        <Link to="/settings?tab=connections&setup=truenas">{configured ? t('Check the connection') : t('Connect it')}</Link>
      </p>
    </Section>
  );
}

/** Unraid, Synology and QNAP: the same volumes and disks the Storage widget shows. */
const NAS_SOURCES = ['unraid', 'synology', 'qnap'] as const;

function NasStorage({ nas, label }: { nas: NasSystem | null; label: string }) {
  const limits = useLimits();
  const { temp: unit } = useAppearance();
  if (!nas) return <Section title="Storage" id="storage"><Empty>{t('Connecting to {name}.', { name: label })}</Empty></Section>;
  const rank = { failed: 0, warn: 1, ok: 2 } as const;
  const disks = [...nas.disks].sort((a, b) => rank[a.status] - rank[b.status]);
  return (
    <Section title="Storage" count={nas.platform} action={{ label: 'Open', href: nas.webUrl }} id="storage">
      {nas.state && <p className="crit-text">{nas.state}.</p>}
      <VolumeBars volumes={nas.volumes} />
      <ul className="disks">
        {disks.map((d) => (
          <li key={d.name}>
            <span className="ident">{d.name}</span>
            <span className="disk-model" title={d.model}>{d.role ?? ''}</span>
            <span className={`num disk-temp ${d.status !== 'ok' ? 'crit-text' : d.tempC != null && d.tempC >= driveLimits(limits, d.solid).warnC ? 'warn-text' : ''}`}>
              {d.status !== 'ok' ? (d.detail ?? t('trouble')) : d.tempC != null ? heat(d.tempC, d.tempC >= driveLimits(limits, d.solid).warnC, unit) : t('spun down')}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Each volume a bar with its share used: Unraid's array and pools, another host's disks. */
function VolumeBars({ volumes }: { volumes: { name: string; used: number; total: number; status?: string }[] }) {
  const limits = useLimits();
  return (
    <div className="nas-vols">
      {volumes.map((v) => {
        const p = v.total ? (v.used / v.total) * 100 : 0;
        return (
          <div key={v.name} className="nas-vol">
            <div className="nas-vol-head">
              <span className="nas-vol-title">{v.name}</span>
              <span className="nas-vol-pct">{Math.round(p)}%</span>
            </div>
            <Meter label={t('Storage used on {name}', { name: v.name })} value={p} level={v.status === 'failed' ? 'crit' : v.status === 'warn' ? 'warn' : storageLevel(p, limits)} />
            <span className="nas-vol-words">
              {t('{used} used, {free} free of {total}', { used: size(v.used), free: size(Math.max(0, v.total - v.used)), total: size(v.total) })}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Beszel names a system as it likes ("Media Box"); Docker hosts are named in DOCKER_HOSTS ("mediabox"). */
const sameHost = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]/g, '') === b.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Another Docker host: its resources from Beszel, its containers, its backups and its links. */
function OtherServer({ host, picker, docker, now }: { host: string; picker: React.ReactNode; docker: DockerData | null; now: number }) {
  const { snap } = useStore();
  const { state: beszelState, data: beszel } = useSource<GlancesData>('beszel');
  const { data: backups } = useSource<BackupsData>('backups');
  const state = docker?.hosts?.find((h) => h.name === host);
  const box = beszel?.hosts.find((h) => sameHost(h.name, host));
  const containers = (docker?.containers ?? []).filter((c) => c.name.endsWith(`@${host}`));
  const links = (snap?.catalog.groups ?? []).flatMap((g) => g.services).filter((s) => s.href && sameHost(s.name.split(' ').pop() ?? '', host));
  const pick = (runs: BackupRun[] | undefined) =>
    (runs ?? []).map((r) => ({ ...r, items: r.items.filter((i) => sameHost(i.label, host)) })).filter((r) => r.items.length);
  const facts = [box?.os, box?.uptime && t('up {time}', { time: box.uptime }), box?.cores && tn(box.cores, '{n} core', '{n} cores')].filter(Boolean);
  return (
    <div className="page server">
      <PageHead title={t('Server')} about={[host, ...facts].join(', ')} />
      {picker}
      <div className="detail-grid">
        <div className="detail-main">
          <HostContainers host={host} containers={containers} error={state && !state.ok ? state.error : undefined} />
          {/* Backup jobs named after this host; none, no section. */}
          {backups && (pick(backups.db).length > 0 || pick(backups.files).length > 0) && (
            <Section title="Backups" count={t('nightly')} className="backups-sec" id="backups">
              <BackupSet title={t('Databases')} runs={pick(backups.db)} now={now} />
              <BackupSet title={t('Files')} runs={pick(backups.files)} now={now} />
            </Section>
          )}
        </div>
        <aside className="detail-side">
          <HostResources box={box} configured={!!beszelState} error={beszelState?.error} />
          {box && <HostBeszel host={host} />}
          {links.length > 0 && (
            <Section title="Links" id="links">
              <dl className="ledger">
                {links.map((l) => (
                  <Row key={l.name} k={l.name}>
                    <a href={l.href} target="_blank" rel="noreferrer">{l.href!.replace(/^https?:\/\//, '')}</a>
                  </Row>
                ))}
                {box && (
                  <Row k="Beszel">
                    <a href={box.url} target="_blank" rel="noreferrer">{t('System page')}</a>
                  </Row>
                )}
              </dl>
            </Section>
          )}
        </aside>
      </div>
    </div>
  );
}

function HostResources({ box, configured, error }: { box: GlancesHost | undefined; configured: boolean; error?: string }) {
  const limits = useLimits();
  const { temp: unit } = useAppearance();
  if (!box) {
    return (
      <Section title="Resources" id="resources">
        <Empty>{!configured ? t('Connect Beszel for CPU, memory and disk of this server.') : error ? t("Can't read Beszel: {error}.", { error: error.replace(/\.$/, '') }) : t('Beszel has no system by this name.')}</Empty>
      </Section>
    );
  }
  const disk = box.disks[0]?.pct;
  return (
    <Section title="Resources" count={box.ok ? t('now') : undefined} id="resources">
      {!box.ok && <p className="crit-text">{box.error}.</p>}
      <div className="metric">
        <Roll className="metric-num" value={pct(box.cpuPct)} />
        <span className="metric-label">{box.load != null ? t('CPU, load {load}', { load: box.load.toFixed(2) }) : t('CPU')}</span>
        <Meter label="CPU" value={box.cpuPct} />
      </div>
      <div className="metric">
        <Roll className="metric-num" value={pct(box.memPct)} />
        <span className="metric-label">{t('Memory in use')}</span>
        <Meter label={t('Memory in use')} value={box.memPct} level={box.memPct >= 90 ? 'crit' : box.memPct >= 80 ? 'warn' : 'ok'} />
      </div>
      {disk != null && (
        <div className="metric">
          <Roll className="metric-num" value={pct(disk)} />
          <span className="metric-label">{t('Disk used')}</span>
          <Meter label={t('Disk used')} value={disk} level={storageLevel(disk, limits)} />
        </div>
      )}
      <dl className="ledger">
        <Row k={t('Network')}>
          <span className="num">{speed(box.rx + box.tx)}</span>
        </Row>
        {box.tempC != null && (
          <Row k={t('Temperature')}>
            <span className="num">{temp(box.tempC, unit)}</span>
          </Row>
        )}
      </dl>
    </Section>
  );
}

/** CPU by hour and the busiest containers of another server, both from Beszel. */
function HostBeszel({ host }: { host: string }) {
  const [detail, setDetail] = useState<{ series: Series; containers: { name: string; cpu: number; memBytes: number }[]; volumes: { name: string; used: number; total: number }[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    const load = () =>
      fetch(`/api/hosts/${encodeURIComponent(host)}/beszel`)
        .then(async (r) => {
          const body = (await r.json().catch(() => ({}))) as { series?: Series; containers?: []; volumes?: []; error?: string };
          if (gone) return;
          if (r.ok && body.series) {
            setDetail({ series: body.series, containers: body.containers ?? [], volumes: body.volumes ?? [] });
            setError(null);
          } else setError(body.error ?? `HTTP ${r.status}`);
        })
        .catch((e) => !gone && setError((e as Error).message));
    setDetail(null);
    void load();
    const t = setInterval(load, 60_000);
    return () => {
      gone = true;
      clearInterval(t);
    };
  }, [host]);
  const list = detail?.containers ?? [];
  const byCpu = [...list].sort((a, b) => b.cpu - a.cpu).slice(0, 5);
  const byMem = [...list].sort((a, b) => b.memBytes - a.memBytes).slice(0, 5);
  const link = (n: string) => <Link to={`/c/${n}@${host}`} className="ident">{n}</Link>;
  return (
    <>
      {(detail?.volumes.length ?? 0) > 0 && (
        <Section title="Storage" count={t('from Beszel')} id="storage">
          <VolumeBars volumes={detail!.volumes} />
        </Section>
      )}
      <Section title="CPU by hour" count={t('last 7 days, from Beszel')} id="cpu">
        {error ? <Empty>{error}.</Empty> : <HourHeatmap series={detail?.series} label={t('CPU by hour on {name} over the last seven days', { name: host })} />}
      </Section>
      {list.length > 0 && (
        <Section title="Busiest containers" count={t('now, from Beszel')} id="busiest">
          <div className="busiest">
            <div>
              <h3>{t('CPU')}</h3>
              <ol>
                {byCpu.map((c) => (
                  <li key={c.name}>
                    {link(c.name)}
                    <span className="num">{pct(c.cpu)}</span>
                  </li>
                ))}
              </ol>
            </div>
            <div>
              <h3>{t('Memory')}</h3>
              <ol>
                {byMem.map((c) => (
                  <li key={c.name}>
                    {link(c.name)}
                    <span className="num">{size(c.memBytes)}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </Section>
      )}
    </>
  );
}

const STATE_ORDER: Record<string, number> = { restarting: 0, dead: 0, exited: 1, created: 2, paused: 2, running: 3 };

const LED_OF = { up: 'ok', warn: 'warn', down: 'crit', idle: 'idle', none: 'idle' } as const;

function HostContainers({ host, containers, error }: { host: string; containers: import('../../shared/types.ts').Container[]; error?: string }) {
  const order = (c: Container) => (isMeant(standingOf(c)) ? 2 : (STATE_ORDER[c.state] ?? 1));
  const sorted = [...containers].sort(
    (a, b) => order(a) - order(b) || Number(b.health === 'unhealthy') - Number(a.health === 'unhealthy') || a.name.localeCompare(b.name),
  );
  return (
    <Section title="Containers" count={fleetText(containers)} action={{ label: 'All stacks', to: '/stacks' }} id="containers">
      {error && <p className="crit-text">{t("Can't reach {name}: {error}.", { name: host, error: error.replace(/\.$/, '') })}</p>}
      {containers.length ? (
        <ul className="host-ctrs">
          {sorted.map((c) => {
            const led = LED_OF[ctrState(c)];
            // One line each: "Up 3 days (healthy)" reads as "3 days", trouble keeps Docker's words.
            const short = c.state === 'running' && c.health !== 'unhealthy' ? c.status.replace(/^Up\s+/, '').replace(/\s*\((healthy|health: starting)\)$/, '') : isMeant(standingOf(c)) ? statusLine(c) : c.status;
            return (
              <li key={c.id} title={c.status}>
                <Led state={led} label={c.state} />
                <Link to={`/c/${c.name}`} className="ident">{c.name.replace(`@${host}`, '')}</Link>
                <span className={`ctr-status num ${led === 'crit' ? 'crit-text' : led === 'warn' ? 'warn-text' : ''}`}>{short}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        !error && <Empty>{t('No containers reported yet.')}</Empty>
      )}
    </Section>
  );
}

const TONES = ['ink', 'mid', 'faint'] as const;

function Datasets({ nas }: { nas: TruenasData }) {
  const total = nas.datasets.reduce((n, d) => n + d.usedBytes, 0) || 1;
  const top = nas.datasets.slice(0, 3);
  const rest = nas.datasets.slice(3).reduce((n, d) => n + d.usedBytes, 0);
  return (
    <Section title="Datasets" count={t('{n} top-level', { n: nas.datasets.length })} id="datasets">
      <Split
        label={t('Space by dataset')}
        parts={[
          ...top.map((d, i) => ({ value: d.usedBytes, tone: TONES[i], title: d.name })),
          ...(rest ? [{ value: rest, tone: 'faint' as const, title: t('Everything else') }] : []),
        ]}
      />
      <dl className="ledger ledger-num">
        {nas.datasets.map((d) => (
          <Row key={d.name} k={d.name.split('/').slice(1).join('/')} mono>
            <span className="num">{size(d.usedBytes)}</span>
            <span className="ledger-aside num">{Math.round((d.usedBytes / total) * 100)}%</span>
          </Row>
        ))}
      </dl>
    </Section>
  );
}

function Backups({ now }: { now: number }) {
  const { state, data } = useSource<BackupsData>('backups');
  if (!state) return null;
  return (
    <Section title="Backups" count={t('nightly')} source={state} className="backups-sec" id="backups">
      {data ? (
        <>
          <BackupSet title={t('Databases')} runs={data.db} now={now} />
          <BackupSet title={t('Files')} runs={data.files} now={now} />
        </>
      ) : (
        <Empty>{t('Reading the backup logs.')}</Empty>
      )}
    </Section>
  );
}

function BackupSet({ title, runs, now }: { title: string; runs: BackupRun[]; now: number }) {
  if (!runs.length) return null;
  const last = runs[runs.length - 1];
  const recent = runs.slice(-14);
  const labels = [...new Set(runs.flatMap((r) => r.items.map((i) => i.label)))];
  const failed = last.items.filter((i) => !i.ok).map((i) => i.label);
  const when = new Date(last.startedAt).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' });
  return (
    <div className="backup-set">
      <p className="backup-summary">
        <strong>{title}</strong>{' '}
        {failed.length > 0
          ? <span className="crit-text">{t('{n} of {total} failed: {names}', { n: failed.length, total: last.items.length, names: failed.join(', ') })}</span>
          : t('{n} of {total} complete', { n: last.items.length, total: last.items.length })}
        , {t('{day} at {time}', { day: dayWord(last.startedAt, now), time: when })}
        {last.finishedAt && last.finishedAt > last.startedAt ? `, ${t('took {time}', { time: duration(last.finishedAt - last.startedAt).replace(/(\d) m\b/g, '$1 min') })}` : ''}
        {last.size && last.stored != null ? `. ${tn(last.stored, '{n} file, {size}.', '{n} files, {size}.', { size: duSize(last.size) })}` : '.'}
      </p>
      <ul className="backup-grid">
        {labels.map((label) => {
          // The squares show failures; the label carries them for a screen reader.
          const fails = recent.filter((r) => r.items.find((i) => i.label === label && !i.ok));
          const dates = fails.map((r) => new Date(r.startedAt).toLocaleDateString(locale(), { month: 'short', day: 'numeric' })).join(', ');
          return (
          <li key={label}>
            <span className="backup-label">
              {label}
            </span>
            <span className="squares" role="img" aria-label={fails.length ? t('{name}, last {n} nights: {failed} failed, {dates}', { name: label, n: recent.length, failed: fails.length, dates }) : t('{name}, last {n} nights, all complete', { name: label, n: recent.length })}>
              {recent.map((r) => {
                const it = r.items.find((i) => i.label === label);
                const cls = !it ? 'sq-none' : it.ok ? 'sq-up' : 'sq-down';
                const day = new Date(r.startedAt).toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' });
                return <i key={r.startedAt} className={`sq ${cls}`} title={`${day}: ${!it ? t('not in this run') : it.ok ? t('complete') : t('failed')}`} />;
              })}
            </span>
          </li>
          );
        })}
      </ul>
    </div>
  );
}

function dayWord(at: number, now: number): string {
  const a = new Date(at);
  const b = new Date(now);
  a.setHours(0, 0, 0, 0);
  b.setHours(0, 0, 0, 0);
  const diff = Math.round((b.getTime() - a.getTime()) / DAY);
  return diff === 0 ? t('today') : diff === 1 ? t('yesterday') : shortDate(at);
}

/** A drive's temperature, and the word when it is over its limit: color alone says nothing in gray. */
const heat = (c: number, hot: boolean, unit: Parameters<typeof temp>[1]) => (hot ? t('{temp}, hot', { temp: temp(c, unit) }) : temp(c, unit));

function Disks({ nas }: { nas: TruenasData }) {
  const { temp: unit } = useAppearance();
  const limits = useLimits();
  return (
    <Section title="Disks" count={tn(nas.disks.length, '{n} disk', '{n} disks')} id="disks">
      <ul className="disks">
        {nas.disks.map((d) => {
          const hot = d.tempC != null && d.tempC >= driveLimits(limits, d.solid).warnC;
          return (
            <li key={d.name}>
              <span className="ident">{d.name}</span>
              <span className="disk-model" title={d.model}>{d.model}</span>
              <span className="num disk-size">{d.sizeBytes ? size(d.sizeBytes) : ''}</span>
              <span className={`num disk-temp ${hot ? 'warn-text' : ''}`}>{d.tempC != null ? heat(d.tempC, hot, unit) : ''}</span>
              <span className="disk-pool">{d.pool ?? t('Not in a pool')}</span>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function Resources({ sys, nas }: { sys: SystemData | null; nas: TruenasData | null }) {
  const h = useHistory(['cpu', 'mem.used'], 24, 200);
  if (!sys) return null;
  const m = sys.mem;
  const used = m ? Math.max(0, m.total - m.available - m.arc) : 0;
  return (
    <Section title="Resources" count={t('last 24 hours')} id="resources">
      <div className="metric">
        <Roll className="metric-num" value={pct(sys.cpuPct)} />
        <span className="metric-label">
          {t('CPU, load {load}', { load: sys.load.map((l) => l.toFixed(2)).join(' ') })}
        </span>
        <Spark data={h.cpu} max={100} format={pct} label={t('CPU, last 24 hours')} />
      </div>
      {m && (
        <div className="metric">
          <Roll className="metric-num" value={size(used)} />
          <span className="metric-label">
            {t('Memory in use. {cache} ZFS cache, {free} free.', { cache: size(m.arc), free: size(Math.max(0, m.available)) })}
          </span>
          <Split
            label={t('Memory: in use, ZFS cache, free')}
            parts={[
              { value: used, tone: 'ink', title: t('In use {size}', { size: size(used) }) },
              { value: m.arc, tone: 'mid', title: t('ZFS cache {size}', { size: size(m.arc) }) },
              { value: Math.max(0, m.available), tone: 'faint', title: t('Free {size}', { size: size(m.available) }) },
            ]}
          />
          <Spark data={h['mem.used']} format={size} label={t('Memory in use, last 24 hours')} />
        </div>
      )}
      {nas?.net && (
        <dl className="ledger">
          {nas.net.map((n) => (
            <Row key={n.iface} k={n.iface} mono>
              <span className="num">↓ {speed(n.rx)}</span>
              <span className="ledger-aside num">↑ {speed(n.tx)}</span>
            </Row>
          ))}
        </dl>
      )}
    </Section>
  );
}

function CpuWeek() {
  const h = useHistory(['cpu'], 24 * 7, 1000, 10 * 60_000);
  return (
    <Section title="CPU by hour" count={t('last 7 days')} id="cpu">
      <HourHeatmap series={h.cpu} label={t('CPU by hour over the last seven days')} />
    </Section>
  );
}

function Busiest() {
  const { data: stats } = useSource<StatsData>('stats');
  // A household device can't open a container's page, so its names are words, not links.
  const look = !!useStore().snap?.household;
  const name = (n: string) => (look ? <span className="ident">{n}</span> : <Link to={`/c/${n}`} className="ident">{n}</Link>);
  if (!stats) return null;
  const list = Object.entries(stats.containers);
  if (!list.length) return null;
  const byCpu = [...list].sort((a, b) => b[1].cpu - a[1].cpu).slice(0, 5);
  const byMem = [...list].sort((a, b) => b[1].memBytes - a[1].memBytes).slice(0, 5);
  return (
    <Section title="Busiest containers" action={{ label: 'All stacks', to: '/stacks' }} id="busiest">
      <div className="busiest">
        <div>
          <h3>{t('CPU')}</h3>
          <ol>
            {byCpu.map(([n, s]) => (
              <li key={n}>
                {name(n)}
                <span className="num">{pct(s.cpu)}</span>
              </li>
            ))}
          </ol>
        </div>
        <div>
          <h3>{t('Memory')}</h3>
          <ol>
            {byMem.map(([n, s]) => (
              <li key={n}>
                {name(n)}
                <span className="num">{size(s.memBytes)}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Section>
  );
}

const LEVEL_TONE: Record<string, string> = { WARNING: 'warn', ERROR: 'crit', CRITICAL: 'crit', ALERT: 'crit', EMERGENCY: 'crit' };

function NasAlerts({ nas, now }: { nas: TruenasData; now: number }) {
  return (
    <Section title="TrueNAS alerts" count={nas.alerts.length ? String(nas.alerts.length) : undefined} id="nas-alerts">
      {nas.alerts.length ? (
        <ul className="nas-alerts">
          {nas.alerts.map((a) => (
            <li key={a.id} data-tone={LEVEL_TONE[a.level] ?? 'info'}>
              <Led state={LEVEL_TONE[a.level] === 'crit' ? 'crit' : LEVEL_TONE[a.level] === 'warn' ? 'warn' : 'idle'} />
              <span className="nas-level num">{a.level.toLowerCase()}</span>
              <span className="nas-text">{a.text}</span>
              {a.at && <Ago at={a.at} now={now} />}
            </li>
          ))}
        </ul>
      ) : (
        <Empty>{t('TrueNAS has nothing to report.')}</Empty>
      )}
    </Section>
  );
}

function CloudSync({ nas, now }: { nas: TruenasData; now: number }) {
  return (
    <Section title="Cloud sync" id="cloudsync">
      <ul className="task-list">
        {nas.cloudSync.map((job) => {
          const bad = job.state === 'FAILED' || job.state === 'ERROR';
          const state = !job.enabled ? t('Disabled') : job.state === 'RUNNING' ? t('Running now') : bad ? t('Failed') : job.state === 'SUCCESS' ? t('Success') : job.state ? job.state.charAt(0) + job.state.slice(1).toLowerCase() : t('Never run');
          return (
            <li key={job.name}>
              <span className="task-name">{job.name}</span>
              <span className={`task-state ${bad ? 'crit-text' : ''}`}>
                {state}
                {job.finishedAt && <span className="ledger-aside"> {agoLong(job.finishedAt, now)}</span>}
              </span>
              {job.error && <span className="ledger-note">{job.error}</span>}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

function Row({ k, children, mono }: { k: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <div className="ledger-row">
      <dt className={mono ? 'mono' : undefined}>{k}</dt>
      <dd>{children}</dd>
    </div>
  );
}
