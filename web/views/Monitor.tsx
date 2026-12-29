// Monitor: the whole server on one screen, made for a tablet on the wall.
// No nav bar. A status line; a row of live charts that move with every
// update; waffles for the fleet, the backups and the CPU week; disk
// temperatures; and one feed of container events and the warning and error
// lines from every container's log. Terminal-styled whatever the theme.

import { useStaleText } from '../components/Stale.tsx';
import { isMeant } from '../../shared/stopped.ts';
import { containerDid, fleet, fleetText, standingOf, statusLine } from '../lib/services.ts';
import { readingTime, useChartTip } from '../components/ChartTip.tsx';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { type BackupRun, type BackupsData, type ChangeEvent, type Container, driveLimits, type Series, type StatsData, type SystemData, type TruenasData } from '../../shared/types.ts';
import { HourHeatmap } from '../components/Squares.tsx';
import { useHistory } from '../lib/api.ts';
import { setPageName, useAppearance } from '../lib/appearance.ts';
import { alertAge, alertTitle, needsYou } from '../lib/attention.ts';
import { useFollowOpens, useNightDim } from '../lib/household.ts';
import { WallPages } from '../components/WallPages.tsx';
import { EINK_MS, einkOn, useEink } from '../lib/eink.ts';
import { msg, t as tr, tc, tn } from '../lib/i18n.ts';
import { pct, size, speed, temp } from '../lib/format.ts';
import { useLimits, useNow, useSource, useStore } from '../lib/store.tsx';
import { locale } from '../lib/region.ts';
import { recordedPool } from '../../shared/pools.ts';
import { feedMuted, feedShape, jsonMessage } from '../../shared/feed.ts';
import { FeedMuteSheet } from '../components/FeedMuteSheet.tsx';

export interface FeedLine {
  key: string;
  at: number;
  level: 'warn' | 'error' | 'event';
  who: string;
  /** In English: a mute is remembered by it. */
  text: string;
  /** The same, in this browser's language. */
  said?: string;
  /** The same message again: how many times, shown once. */
  count?: number;
}

const EVENT_WORDS: Record<ChangeEvent['kind'], string> = {
  'container.stopped': msg('stopped'),
  'container.started': msg('started'),
  'container.restarted': msg('restarted'),
  'container.unhealthy': msg('failing its health check'),
  'container.recovered': msg('recovered'),
  'container.action': msg('changed'),
};

const POINTS = 90;

export function Monitor() {
  const { snap, auth } = useStore();
  const now = useNow(1000);
  const { clock24, temp: unit } = useAppearance();
  const limits = useLimits();
  const sysState = useSource<SystemData>('system');
  const nasState = useSource<TruenasData>('truenas');
  const sys = sysState.data;
  const nas = nasState.data;
  const { data: backups } = useSource<BackupsData>('backups');
  const h = useHistory(['cpu', 'mem.used', 'net.rx', 'net.tx'], 2, POINTS, 5 * 60_000);
  const poolHistory = useHistory(['pool.used'], 24 * 30, 120, 30 * 60_000);
  const week = useHistory(['cpu'], 24 * 7, 1000, 10 * 60_000);
  const problems = useProblemFeed();
  const [muting, setMuting] = useState(false);

  useEffect(() => setPageName(tc('Monitor', 'page')), []);
  useFollowOpens();
  useNightDim();
  // The Monitor's color: set per household device in Settings, or ?tint= in the address.
  const asked = new URLSearchParams(location.search).get('tint') ?? '';
  const eink = useEink();
  const tint = eink ? 'eink' : (snap?.household?.tint ?? (['blue', 'color'].includes(asked) ? asked : 'gray'));

  // Live lines: the last two hours from history, then every new reading on the end.
  const mem = sys?.mem;
  const memUsed = mem ? Math.max(0, mem.total - mem.available - mem.arc) : 0;
  const net = nas?.net?.reduce((t, n) => ({ rx: t.rx + n.rx, tx: t.tx + n.tx }), { rx: 0, tx: 0 });
  const cpuLine = useLive(h.cpu, sys ? sys.cpuPct : null, sysState.state?.updatedAt);
  const memLine = useLive(h['mem.used'], mem ? memUsed : null, sysState.state?.updatedAt);
  const rxLine = useLive(h['net.rx'], net ? net.rx : null, nasState.state?.updatedAt);
  const txLine = useLive(h['net.tx'], net ? net.tx : null, nasState.state?.updatedAt);

  const events = useMemo<FeedLine[]>(
    () =>
      (snap?.changes ?? []).map((c) => ({
        key: `c${c.id}`,
        at: c.at,
        level: c.kind === 'container.stopped' || c.kind === 'container.unhealthy' ? 'warn' : 'event',
        who: c.subject,
        text: c.detail ? `${EVENT_WORDS[c.kind]}: ${c.detail}` : EVENT_WORDS[c.kind],
        said: c.detail ? `${containerDid(EVENT_WORDS[c.kind])}: ${c.detail}` : containerDid(EVENT_WORDS[c.kind]),
      })),
    [snap?.changes],
  );
  // Everything that came, for the mute sheet; what isn't muted, for the feed.
  const heard = useMemo(() => [...events, ...problems].sort((a, b) => a.at - b.at).slice(-120), [events, problems]);
  const mutes = snap?.feedMutes;
  const feed = useMemo(() => heard.filter((l) => !feedMuted(mutes, l.who, l.text)), [heard, mutes]);

  const stale = useStaleText();

  // Sign-in and the connecting state live in the regular page frame.
  if (auth && !snap) return <Navigate to="/" replace />;
  if (!snap) return <div className="monitor monitor-wait">{tr('connecting')}</div>;

  const containers = (snap.sources.docker?.data as { containers: Container[] } | null)?.containers ?? [];
  const { running, of, meant } = fleet(containers);
  const trouble = needsYou(snap.alerts);
  const stats = (snap.sources.stats?.data as StatsData | null)?.containers ?? {};
  // As many as the column has room for; the rest stay off screen.
  const busiest = Object.entries(stats)
    .sort((a, b) => b[1].cpu - a[1].cpu)
    .slice(0, 12);
  const updating = Object.keys(snap.updates).sort();
  const host = nas?.hostname ?? snap.brand?.name ?? 'patchboard';
  // E-ink redraws once a minute, so its clock shows no seconds.
  const time = new Date(now).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', ...(eink ? {} : { second: '2-digit' }), hour12: !clock24 });
  // The pool the storage history follows, so its line matches its numbers.
  const pool = recordedPool(nas?.pools, snap?.poolHistory);
  const poolLevel = pool ? (pool.usedPct >= limits.poolCritPct ? 'is-crit' : pool.usedPct >= limits.poolWarnPct ? 'is-warn' : '') : '';
  const netMax = Math.max(1, ...rxLine.map((p) => p[1]), ...txLine.map((p) => p[1]));
  // While TrueNAS's live feed reconnects (after a restart), the last recorded reading stands in.
  const netIn = net ? net.rx : (rxLine[rxLine.length - 1]?.[1] ?? null);
  const netOut = net ? net.tx : (txLine[txLine.length - 1]?.[1] ?? null);

  return (
    <main className={`monitor tint-${tint}`}>
      <h1 className="sr-only">{tr('Monitor')}</h1>
      <WallPages />
      <header className="mon-status">
        <Link to="/" className="mon-host" title={tr('Back to Home')}>
          {host.toLowerCase()}
        </Link>
        <span className="mon-dim">{nas?.version ? nas.version.replace(/^TrueNAS-/, 'truenas ').toLowerCase() : ''}</span>
        {sys && <span className="mon-dim">{tr('up')} {ticking(sys.uptimeSec + Math.max(0, (now - (sysState.state?.updatedAt ?? now)) / 1000))}</span>}
        {sys && <span className="mon-dim">{tr('load')} {sys.load.map((l) => l.toFixed(2)).join(' ')}</span>}
        <span className={`mon-state ${trouble.some((a) => a.level === 'critical') ? 'is-crit' : trouble.length || stale ? 'is-warn' : ''} ${stale ? 'is-old' : ''}`} role="status">
          {stale ?? (snap.household?.trouble === 'none' ? '' : trouble.length ? (snap.household?.trouble === 'here' ? `${trouble.length} ${tr('not working')}` : tn(trouble.length, '{n} needs you', '{n} need you')) : tr('all quiet'))}
        </span>
        <time className="mon-clock">{time}</time>
      </header>

      <section className="mon-charts" aria-label={tr('Live')}>
        <Tile k="cpu" label={tr('cpu')} value={sys ? pct(sys.cpuPct) : '--'}>
          <LiveChart lines={[{ points: cpuLine }]} max={100} format={pct} label={tr('CPU, live')} />
        </Tile>
        <Tile k="mem" label={tr('memory')} value={mem ? size(memUsed) : '--'} note={mem ? tr('of {total}, {arc} zfs cache', { total: size(mem.total), arc: size(mem.arc) }) : undefined}>
          <LiveChart lines={[{ points: memLine }]} max={mem?.total} format={size} label={tr('Memory in use, live')} />
        </Tile>
        <Tile k="net" label={tr('network')} value={netIn != null ? speed(netIn) : '--'} note={netOut != null ? tr('in, {out} out', { out: speed(netOut) }) : undefined}>
          <LiveChart lines={[{ points: rxLine }, { points: txLine, quiet: true }]} max={netMax} format={speed} label={tr('Network in and out, live')} />
        </Tile>
        <Tile k="pool" label={pool ? tr('pool {name}', { name: pool.name.toLowerCase() }) : tr('pool')} value={pool ? `${Math.round(pool.usedPct)}%` : '--'} tone={poolLevel} note={pool ? tr('{free} free of {size}', { free: size(pool.freeBytes), size: size(pool.sizeBytes) }) : undefined}>
          {pool && (
            <div className={`mon-gauge ${poolLevel}`} role="img" aria-label={tr('{pct}% used', { pct: Math.round(pool.usedPct) })}>
              <i style={{ width: `${Math.min(100, pool.usedPct)}%` }} />
              <b style={{ left: `${limits.poolWarnPct}%` }} />
              <b style={{ left: `${limits.poolCritPct}%` }} />
            </div>
          )}
          {pool && (poolHistory['pool.used']?.length ?? 0) > 2 && <LiveChart lines={[{ points: poolHistory['pool.used']!, quiet: true }]} format={size} label={tr('Pool used, last 30 days')} thin />}
        </Tile>
      </section>

      <section className="mon-col" aria-label={tr('Load, the week and disks')}>
        {sys && (
          <div className="mon-waffles">
            <div className="k-cpu">
              <p className="mon-label">{tr('cpu now')}</p>
              <Waffle parts={[{ pct: sys.cpuPct, tone: 'is-hot' }]} label={tr('CPU {pct}', { pct: pct(sys.cpuPct) })} />
            </div>
            {mem && (
              <div className="k-mem">
                <p className="mon-label">{tr('memory')}</p>
                <Waffle
                  parts={[
                    { pct: (memUsed / mem.total) * 100, tone: 'is-hot' },
                    { pct: (mem.arc / mem.total) * 100, tone: 'is-up' },
                  ]}
                  label={tr('Memory: {used} in use, {arc} ZFS cache, {free} free', { used: size(memUsed), arc: size(mem.arc), free: size(Math.max(0, mem.available)) })}
                />
              </div>
            )}
          </div>
        )}
        <div className="mon-block mon-week k-cpu">
          <p className="mon-label">{tr('cpu by hour, 7 days')}</p>
          <HourHeatmap series={week.cpu} label={tr('CPU by hour over the last seven days')} />
        </div>
        {nas && nas.disks.length > 0 && (
          <div className="mon-block">
            <p className="mon-label">{tr('disks')}</p>
            <ul className="mon-temps k-disk">
              {nas.disks.map((d) => {
                const lim = driveLimits(limits, d.solid);
                const level = d.tempC != null && d.tempC >= lim.critC ? 'is-crit' : d.tempC != null && d.tempC >= lim.warnC ? 'is-warn' : '';
                return (
                  <li key={d.name} className={level}>
                    <span>{d.name}</span>
                    <span className="mon-meter">
                      <i style={{ width: `${d.tempC != null ? Math.min(100, (d.tempC / lim.critC) * 100) : 0}%` }} />
                    </span>
                    <span className="mon-num">{d.tempC != null ? temp(d.tempC, unit === 'both' ? 'f' : unit) : '--'}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {busiest.length > 0 && (
          <Fill>
            <p className="mon-label">{tr('busiest now')}</p>
            <ul className="mon-busy k-cpu">
              {busiest.map(([name, s]) => (
                <li key={name}>
                  <span className="mon-clip">{name}</span>
                  <span className="mon-meter">
                    <i style={{ width: `${Math.min(100, (s.cpu / Math.max(1, busiest[0][1].cpu)) * 100)}%` }} />
                  </span>
                  <span className="mon-num">{pct(s.cpu)}</span>
                  <span className="mon-dim">{size(s.memBytes)}</span>
                </li>
              ))}
            </ul>
          </Fill>
        )}
      </section>

      <section className="mon-col" aria-label={tr('Backups, cloud sync and the fleet')}>
        {backups && (
          <div className="mon-block">
            <p className="mon-label">{tr('backups, 14 nights')}</p>
            <BackupWaffle runs={backups.db} />
            <BackupWaffle runs={backups.files} />
          </div>
        )}
        {nas && nas.cloudSync.length > 0 && (
          <div className="mon-block">
            <p className="mon-label">{tr('cloud sync')}</p>
            <ul className="mon-rows">
              {nas.cloudSync.map((t) => {
                const bad = !!t.error || (t.state ?? '').toUpperCase() === 'FAILED';
                return (
                  <li key={t.name}>
                    <span className="mon-clip">{t.name.toLowerCase()}</span>
                    <span className={bad ? 'is-crit' : 'mon-num'}>{(t.state ?? 'never').toLowerCase()}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        <div className="mon-block">
          <p className="mon-label">
            {tr('fleet')} <span className="mon-num">{running}</span>
            <span className="mon-dim" title={meant ? tr('{n} stopped on purpose', { n: meant }) : undefined}>/{of} {tr('running')}</span>
          </p>
          <Fleet containers={containers} updates={snap.updates} />
        </div>
        {trouble.length > 0 && (
          <Fill grow={false}>
            <p className="mon-label">{snap.household?.trouble === 'here' ? tr('not working') : tr('needs you')} {trouble.length}</p>
            <ul className="mon-list">
              {trouble.map((a) => (
                <li key={a.id} className={a.level === 'critical' ? 'is-crit' : 'is-warn'}>
                  {alertTitle(a)}
                  {a.stale ? <div className="mon-dim">{alertAge(a, now)}</div> : null}
                </li>
              ))}
            </ul>
          </Fill>
        )}
        {updating.length > 0 && (
          <Fill>
            <p className="mon-label">{tr('updates waiting')} {updating.length}</p>
            <ul className="mon-tags">
              {updating.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </Fill>
        )}
      </section>

      <section className="mon-feed" aria-label={tr('Events and log problems')}>
        <div className="mon-feed-head">
          <p className="mon-label">{tr('feed')}</p>
          {!snap.readOnly && (
            <button type="button" className="mon-mute" aria-haspopup="dialog" onClick={() => setMuting(true)}>
              {snap.feedMutes?.length ? tn(snap.feedMutes.length, '{n} muted', '{n} muted') : tr('mute')}
            </button>
          )}
        </div>
        {muting && <FeedMuteSheet lines={heard} mutes={snap.feedMutes ?? []} onClose={() => setMuting(false)} />}
        <ol className="mon-lines">
          {feed.map((l) => (
            <li key={l.key} className={`lvl-${l.level}`}>
              <time>{feedTime(l.at, now)}</time>
              <span className="mon-who">{l.who}</span>
              <span className="mon-text">
                <span className="mon-lvl">{l.level === 'error' ? 'err ' : l.level === 'warn' ? 'warn ' : ''}</span>
                {l.said ?? l.text}
              </span>
              <span className="mon-count">{l.count && l.count > 1 ? `×${l.count}` : ''}</span>
            </li>
          ))}
          <li className="mon-cursor" aria-hidden>
            _
          </li>
        </ol>
      </section>
    </main>
  );
}

/**
 * A column's last blocks: as many whole rows as fit (styles.css wraps the
 * rest out of sight). With room for no row at all, the block hides, heading
 * and all, rather than leaving a heading alone or cut. `grow` takes the space
 * that's left; without it the block takes what it needs first.
 */
function Fill({ children, grow = true }: { children: React.ReactNode; grow?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [empty, setEmpty] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => {
      const box = el.getBoundingClientRect();
      const first = el.querySelector('li')?.getBoundingClientRect();
      setEmpty(!first || first.left >= box.right - 1 || first.bottom > box.bottom + 0.5);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  });
  return (
    <div ref={ref} className={`mon-block mon-fill ${grow ? '' : 'is-fit'} ${empty ? 'is-empty' : ''}`}>
      {children}
    </div>
  );
}

/**
 * A hundred squares, one per percent, filling from the bottom like a glass.
 * Each part takes the next squares in its tone; the rest stay dark.
 */
function Waffle({ parts, label }: { parts: { pct: number; tone: string }[]; label: string }) {
  const cells: string[] = [];
  for (const p of parts) for (let i = 0; i < Math.round(Math.max(0, Math.min(100, p.pct))) && cells.length < 100; i++) cells.push(p.tone);
  while (cells.length < 100) cells.push('');
  // Row 0 is the bottom row, so the first squares fill from the bottom left.
  const rows = Array.from({ length: 10 }, (_, r) => cells.slice(r * 10, r * 10 + 10)).reverse();
  return (
    <div className="mon-waffle100" role="img" aria-label={label}>
      {rows.flat().map((tone, i) => (
        <i key={i} className={tone} />
      ))}
    </div>
  );
}

/** Uptime down to the second: "68d 07:12:04". */
function ticking(sec: number): string {
  const s = Math.floor(sec);
  const d = Math.floor(s / 86_400);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d ? `${d}d ` : ''}${pad(Math.floor((s % 86_400) / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/** `k` names what the tile shows, so a colored Monitor can give each its own hue. */
function Tile({ k, label, value, note, tone = '', children }: { k: string; label: string; value: string; note?: string; tone?: string; children?: React.ReactNode }) {
  return (
    <div className={`mon-tile k-${k}`}>
      <p className="mon-label">{label}</p>
      <p className={`mon-big ${tone}`}>{value}</p>
      {children}
      {note && <p className="mon-dim mon-note">{note}</p>}
    </div>
  );
}

/**
 * History, then each new reading on the end, keeping the last POINTS. A new
 * reading is one whose source updated since the last, so the line moves in
 * step with the server instead of the screen.
 */
function useLive(history: Series | undefined, value: number | null, updatedAt: number | null | undefined): Series {
  const [tail, setTail] = useState<Series>([]);
  useEffect(() => {
    if (value == null || !updatedAt) return;
    setTail((t) => (t.length && t[t.length - 1][0] >= updatedAt ? t : [...t, [updatedAt, value] as [number, number]].slice(-POINTS)));
  }, [updatedAt, value]);
  return useMemo(() => {
    const start = tail[0]?.[0] ?? Infinity;
    return [...(history ?? []).filter((p) => p[0] < start), ...tail].slice(-POINTS);
  }, [history, tail]);
}

/** A filled line, scaled to `max`; a second, quieter line for comparisons (network out). */
function LiveChart({ lines, max, label, thin, format }: { lines: { points: Series; quiet?: boolean }[]; max?: number; label: string; thin?: boolean; format: (v: number) => string }) {
  const W = 100;
  const H = 36;
  const top = max ?? Math.max(1, ...lines.flatMap((l) => l.points.map((p) => p[1])));
  const yOf = (v: number) => H - Math.min(1, v / top) * (H - 2) - 1;
  const path = (pts: Series) => {
    if (pts.length < 2) return '';
    const t0 = pts[0][0];
    const span = pts[pts.length - 1][0] - t0 || 1;
    return pts.map((p, i) => `${i ? 'L' : 'M'}${(((p[0] - t0) / span) * W).toFixed(2)},${yOf(p[1]).toFixed(2)}`).join(' ');
  };
  // Pointing reads the first line, and the quiet one beside it (out, for the network).
  const main = lines[0]?.points ?? [];
  const t0 = main[0]?.[0] ?? 0;
  const span = (main[main.length - 1]?.[0] ?? 1) - t0 || 1;
  const xs = main.map((p) => (p[0] - t0) / span);
  const tip = useChartTip(xs, (i) => {
    const [t, v] = main[i];
    const other = lines[1]?.points.reduce<[number, number] | null>((best, q) => (!best || Math.abs(q[0] - t) < Math.abs(best[0] - t) ? q : best), null);
    return { x: xs[i], y: yOf(v) / H, text: other ? `${format(v)} / ${format(other[1])}` : format(v), when: readingTime(t, span) };
  });
  return (
    <span className="mon-chart-wrap" {...tip.handlers}>
    <svg className={`mon-chart ${thin ? 'is-thin' : ''}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label}>
      {lines.map((l, i) => {
        const d = path(l.points);
        if (!d) return null;
        return (
          <g key={i} className={l.quiet ? 'is-quiet' : ''}>
            {!l.quiet && <path className="mon-area" d={`${d} L${W},${H} L0,${H} Z`} />}
            <path className="mon-line" d={d} vectorEffect="non-scaling-stroke" />
          </g>
        );
      })}
    </svg>
    {tip.overlay}
    </span>
  );
}

/** One square per container, grouped by stack: running, stopped, restarting or unhealthy, and a ring when an update waits. */
function Fleet({ containers, updates }: { containers: Container[]; updates: Record<string, unknown> }) {
  const sorted = [...containers].sort((a, b) => (a.project ?? '~').localeCompare(b.project ?? '~') || a.name.localeCompare(b.name));
  return (
    <div className="mon-fleet" role="img" aria-label={tr('{n} containers: {state}', { n: containers.length, state: fleetText(containers) })}>
      {sorted.map((c) => {
        const how = standingOf(c);
        // Gray only when nobody needs to look: running and fine, or stopped on purpose.
        const state = c.health === 'unhealthy' || how === 'down' ? 'is-crit' : how === 'running' ? 'is-up' : 'is-off';
        return <i key={c.name} className={`${state} ${updates[c.name] ? 'has-update' : ''}`} title={`${c.name}: ${isMeant(how) ? statusLine(c).toLowerCase() : (c.health ?? c.state)}${updates[c.name] ? `, ${tr('update waiting')}` : ''}`} />;
      })}
    </div>
  );
}

/** Every item in a backup set across the last 14 nights. */
function BackupWaffle({ runs }: { runs: BackupRun[] }) {
  if (!runs.length) return null;
  const nights = runs.slice(-14);
  const labels = [...new Set(runs.flatMap((r) => r.items.map((i) => i.label)))];
  const last = runs[runs.length - 1];
  const failed = last.items.filter((i) => !i.ok).length;
  return (
    <ul className="mon-waffle">
      {labels.map((label) => (
        <li key={label}>
          <span className="mon-clip">{label.toLowerCase()}</span>
          <span className="mon-squares" role="img" aria-label={tr('{name}: {n} failures in {nights} nights', { name: label, n: nights.filter((r) => r.items.some((i) => i.label === label && !i.ok)).length, nights: nights.length })}>
            {nights.map((r) => {
              const it = r.items.find((i) => i.label === label);
              return <i key={r.startedAt} className={!it ? 'is-none' : it.ok ? 'is-up' : 'is-crit'} />;
            })}
          </span>
        </li>
      ))}
      <li className="mon-dim">
        {tr('{ok} of {all} last night', { ok: last.items.length - failed, all: last.items.length })}{failed ? tr(', {n} failed', { n: failed }) : ''}
      </li>
    </ul>
  );
}

/** Warning and error lines from every container, as the server streams them. */
function useProblemFeed(): FeedLine[] {
  const [lines, setLines] = useState<FeedLine[]>([]);
  const n = useRef(0);
  useEffect(() => {
    let es: EventSource;
    let again: ReturnType<typeof setTimeout>;
    type Raw = { at: number; container: string; level: 'warn' | 'error'; text: string };
    const add = (prev: FeedLine[], l: Raw): FeedLine[] => {
      const text = plainLine(l.text, l.container);
      const same = feedShape(l.container, text);
      // The same message again within ten minutes: one line, counted, moved to now.
      const i = prev.findIndex((p) => p.at > l.at - 10 * 60_000 && feedShape(p.who, p.text) === same);
      if (i >= 0) {
        const hit = prev[i];
        return [...prev.slice(0, i), ...prev.slice(i + 1), { ...hit, at: l.at, text, count: (hit.count ?? 1) + 1 }];
      }
      return [...prev, { key: `p${n.current++}`, at: l.at, level: l.level, who: l.container, text }].slice(-120);
    };
    // On e-ink, lines wait and arrive together once a minute.
    let held: Raw[] = [];
    const flush = setInterval(() => {
      if (held.length) {
        const batch = held.splice(0);
        setLines((prev) => batch.reduce(add, prev));
      }
    }, EINK_MS);
    // A reconnect sends the server's backlog again. A line already here is not
    // a repeat of its message, so it is neither counted nor shown twice.
    const got = new Set<string>();
    const take = (m: MessageEvent) => {
      const l = JSON.parse(m.data as string) as Raw;
      const id = `${l.at}\n${l.container}\n${l.text}`;
      if (got.has(id)) return;
      got.add(id);
      if (got.size > 1000) got.delete(got.values().next().value!);
      if (einkOn()) held.push(l);
      else setLines((prev) => add(prev, l));
    };
    const open = () => {
      es = new EventSource('/api/monitor/feed');
      es.onmessage = take;
      // The browser tries again after a dropped line, and gives up for good on an error page.
      es.onerror = () => {
        if (es.readyState === EventSource.CLOSED) again = setTimeout(open, 30_000);
      };
    };
    open();
    return () => {
      clearInterval(flush);
      clearTimeout(again);
      es.close();
    };
  }, []);
  return lines;
}

const DATE = /^\s*\[?\d{4}[-/]\d\d[-/]\d\d[ T][\d:.,]+(?:Z|[+-]\d\d:?\d\d)?\]?\s*/;
const TIME = /^\[?\d\d:\d\d:\d\d(?:[.,]\d+)?\]?\s*/;
const LEVEL = /^\[?(?:warn(?:ing)?|wrn|err(?:or)?|fatal|crit(?:ical)?|inf(?:o)?|dbg|debug)\]?:?\s+/i;
const PID = /^\[\d+\]\s*/;
// nginx: "23#23: *1234 "
const NGINX = /^\d+#\d+:\s*(?:\*\d+\s*)?/;
// NestJS (Immich): "[Nest] 32  - 11/11/2026, 9:10:00 PM "
const NEST = /^\[Nest\]\s+\d+\s+-\s+[\d/.-]+,?\s+[\d:]+(?:\s*[AP]M)?\s*/i;

/** A JSON log line (autobrr, Go and Node apps): its message, plus the error when there is one. */
function fromJson(text: string): string {
  return jsonMessage(text) ?? text;
}

/** Today's lines by time; older ones say the day too ("tue 22:13"), so the order reads right. */
function feedTime(at: number, now: number): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  if (d.toDateString() === new Date(now).toDateString()) return time;
  return `${d.toLocaleDateString(locale(), { weekday: 'short' }).toLowerCase()} ${time.slice(0, 5)}`;
}

/** Apps open their lines with their own time, name, level and process numbers; the feed has columns for those. */
function plainLine(text: string, container: string): string {
  const name = new RegExp(`^\\[?${container.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]?:?\\s*`, 'i');
  let t = fromJson(text);
  // Prefixes come in any order and some apps stack them, so peel until nothing changes.
  for (let pass = 0; pass < 5; pass++) {
    const before = t;
    t = t.replace(DATE, '').replace(TIME, '').replace(name, '').replace(LEVEL, '').replace(PID, '').replace(NGINX, '').replace(NEST, '');
    if (t === before) break;
  }
  return t.trim();
}

