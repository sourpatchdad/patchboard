// The server in Home's header: its name with how long it has been up, then a
// few readings. Each has its figure, its name and one line on the same rule:
// a history, a breakdown or a level. Each opens its part of the Server page.

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { NutData, SystemData, TruenasData } from '../../shared/types.ts';
import { headlineUps, upsLabel, upsLevel } from '../../shared/ups.ts';
import { useHistory } from '../lib/api.ts';
import { pct, size, uptime } from '../lib/format.ts';
import { t } from '../lib/i18n.ts';
import { locale } from '../lib/region.ts';
import { storageLevel, useLimits, useSource } from '../lib/store.tsx';
import { Roll } from './Roll.tsx';
import { Spark, Split } from './Spark.tsx';
import { Meter } from './ui.tsx';

/** The one arrow in the header: it follows what opens a page of its own. */
export const Go = () => (
  <svg className="hs-go" viewBox="0 0 8 12" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1.5 1.5 6 6l-4.5 4.5" />
  </svg>
);

const TONE = { ok: '', warn: 'warn-text', crit: 'crit-text' } as const;

function Reading({ to, title, value, label, short, level = 'ok', children }: { to?: string; title: string; value: string; label: string; short?: string; level?: keyof typeof TONE; children?: ReactNode }) {
  const inside = (
    <>
      <Roll className={`hs-value ${TONE[level]}`} value={value} />
      <span className="hs-label">{short ? <><span className="hs-long">{label}</span><span className="hs-short">{short}</span></> : label}</span>
      <span className="hs-line">{children}</span>
    </>
  );
  return to ? <Link className="hs-reading" to={to} title={title} aria-label={`${label} ${value}`}>{inside}</Link> : <div className="hs-reading" title={title}>{inside}</div>;
}

export function HeaderServer() {
  const limits = useLimits();
  const { data: sys } = useSource<SystemData>('system');
  const { data: nas } = useSource<TruenasData>('truenas');
  // The UPS powers the server, so its charge sits with the server's numbers.
  const ups = headlineUps(useSource<NutData>('nut').data?.ups);
  // The Server widget's own question, so a board with both asks it once.
  const h = useHistory(['cpu', 'mem.used'], 24, 120);
  if (!sys) return null;
  const pool = nas?.pools.slice().sort((a, b) => b.sizeBytes - a.sizeBytes)[0];
  const full = pool?.usedPct ?? sys.pool?.usedPct ?? null;
  const m = sys.mem;
  const used = m ? Math.max(0, m.total - m.available - m.arc) : 0;
  const level = full == null ? 'ok' : storageLevel(full, limits);
  return (
    <section className="hs-server" aria-label={t('Server')}>
      <Link className="hs-more" to="/server" aria-label={`${t('Server')}, ${t('up {time}', { time: uptime(sys.uptimeSec) })}`} title={t('Up since {when}', { when: new Date(Date.now() - sys.uptimeSec * 1000).toLocaleString(locale()) })}>
        <span className="hs-name"><b>{t('Server')}</b><Go /></span>
        <small>{t('up {time}', { time: uptime(sys.uptimeSec) })}</small>
      </Link>
      <div className="hs-readings">
        <Reading to="/server#cpu" title={t("CPU by hour, and what's using it")} value={pct(sys.cpuPct)} label={t('CPU')}>
          <Spark data={h.cpu} max={100} height={14} format={pct} label={t('CPU, last 24 hours')} />
          {/* A phone draws every reading over the same bar. */}
          <span className="hs-flat"><Meter label={t('CPU in use')} value={sys.cpuPct} /></span>
        </Reading>
        {m && (
          <Reading to="/server#resources" title={t('What memory goes to')} value={size(used)} label={t('Memory in use')} short={t('Memory')}>
            <Split
              label={t('Memory: in use, ZFS cache, free')}
              parts={[
                { value: used, tone: 'ink', title: t('In use {size}', { size: size(used) }) },
                { value: m.arc, tone: 'mid', title: t('ZFS cache {size}', { size: size(m.arc) }) },
                { value: Math.max(0, m.available), tone: 'faint', title: t('Free {size}', { size: size(m.available) }) },
              ]}
            />
          </Reading>
        )}
        {full != null && (
          <Reading to={pool ? `/server#storage-${encodeURIComponent(pool.name)}` : '/server#storage'} title={pool ? t('Storage on {name}', { name: pool.name }) : t('Space, growth and snapshots')} value={`${Math.round(full)}%`} level={level} label={t('Storage')}>
            <Meter label={pool ? t('Storage used on {name}', { name: pool.name }) : t('Storage used')} value={full} level={level} />
          </Reading>
        )}
        {ups && (
          <Reading title={[ups.name, ups.model, ups.loadPct != null ? t('{n}% load', { n: Math.round(ups.loadPct) }) : ''].filter(Boolean).join(', ')} value={ups.charge != null ? `${Math.round(ups.charge)}%` : ups.onBattery ? t('On battery') : t('On mains')} level={upsLevel(ups)} label={upsLabel(ups, t)}>
            {ups.charge != null && <Meter label={t('{name} battery charge', { name: ups.name })} value={ups.charge} level={upsLevel(ups)} />}
          </Reading>
        )}
      </div>
    </section>
  );
}
