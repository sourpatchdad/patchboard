// App tiles: every service in the catalog as a compact tile with its icon,
// full name and one live line (see appstat.ts). Clicking the tile opens the
// app; the chevron opens its container page. Groups come from the catalog.
// A group header counts only what needs attention, so a quiet group shows
// no count.

import type { CSSProperties } from 'react';
import { integrationOf, isConnected } from '../lib/connect.ts';
import { t, tn } from '../lib/i18n.ts';
import { Roving } from './Roving.tsx';
import { Link } from 'react-router-dom';
import type { Service } from '../../shared/types.ts';
import { appStat } from '../lib/appstat.ts';
import { numberText, useAppNumbers } from '../lib/appstats.ts';
import { containerMap, isExternal } from '../lib/services.ts';
import { useStore } from '../lib/store.tsx';
import { usePhone } from '../lib/phone.ts';
import { phoneCatalog } from '../../shared/order.ts';
import { Icon } from './ui.tsx';
import { alertLevelFor } from '../lib/attention.ts';

export type TileSort = 'catalog' | 'name' | 'status';
export const TILE_SORTS = ['catalog', 'status', 'name'] as const;

const TONE_RANK = { crit: 0, warn: 1, ok: 2, idle: 3, none: 4 } as const;

export function AppTiles({
  filter = '',
  size = 'normal',
  sort = 'catalog',
  legend = false,
  groups,
  across,
  onEdit,
}: {
  filter?: string;
  size?: 'normal' | 'large';
  sort?: TileSort;
  legend?: boolean;
  /** Only these app groups (a board's own choice); every group when absent. */
  groups?: string[];
  /** At most this many tiles side by side, on a screen wide enough for them. */
  across?: number;
  /** Apps page: each tile can open its own sheet. */
  onEdit?: (s: Service, group: string) => void;
}) {
  const { snap } = useStore();
  const nums = useAppNumbers();
  // A phone shows the apps in its own order, once arranged there.
  const phone = usePhone();
  if (!snap) return <div className="tiles tiles-loading" aria-hidden />;
  const containers = containerMap(snap);
  const q = filter.trim().toLowerCase();
  const match = (s: Service) => !q || s.name.toLowerCase().includes(q) || (s.container ?? '').includes(q);

  return (
    <div className={`tiles tiles-${size}${across ? ' tiles-across' : ''}`} style={across ? ({ '--across': across } as CSSProperties) : undefined}>
      {(phone ? phoneCatalog(snap.catalog) : snap.catalog).groups.filter((g) => !groups || groups.includes(g.name)).map((g) => {
        const pairs = g.services.filter(match).map((s) => ({ s, st: appStat(s, snap, containers, numberText(nums[s.name])) }));
        if (!pairs.length) return null;
        // Catalog order is the default: positions stay put, so muscle memory works.
        if (sort === 'name') pairs.sort((x, y) => x.s.name.localeCompare(y.s.name));
        if (sort === 'status') pairs.sort((x, y) => TONE_RANK[x.st.tone] - TONE_RANK[y.st.tone] || x.s.name.localeCompare(y.s.name));
        const list = pairs.map((x) => x.s);
        const stats = pairs.map((x) => x.st);
        const trouble = stats.filter((x) => x.tone === 'warn' || x.tone === 'crit').length;
        return (
          <section className="tile-group" key={g.name} aria-label={g.name}>
            <header className="tile-group-head">
              <h2>{g.name}</h2>
              {trouble > 0 && <span className="tile-group-trouble">{tn(trouble, '{n} needs attention', '{n} need attention')}</span>}
            </header>
            {/* One Tab stop per group; arrow keys move between its apps. */}
            <Roving as="ul" className="tile-grid">
              {list.map((s, i) => (
                <Tile key={s.name} s={s} stat={stats[i]} onEdit={onEdit && (() => onEdit(s, g.name))} />
              ))}
            </Roving>
          </section>
        );
      })}
      {legend && <TileLegend />}
    </div>
  );
}

/** What the marks on a tile mean. The stylesheet shows a line only while a tile carries its mark. */
export function TileLegend() {
  return (
    <p className="tile-legend">
      <span className="lg-line-warn">
        <i className="lg-dot lg-warn" /> {t('needs a look')}
      </span>
      <span className="lg-line-crit">
        <i className="lg-dot lg-crit" /> {t('down')}
      </span>
      <span className="lg-line-update">
        <b className="tile-update">↑</b> {t('newer image available')}
      </span>
    </p>
  );
}

function Tile({ s, stat, onEdit }: { s: Service; stat: ReturnType<typeof appStat>; onEdit?: () => void }) {
  const { snap } = useStore();
  const raised = alertLevelFor(snap?.alerts, s);
  const body = (
    <>
      <span className="tile-icon">
        <Icon name={s.name} icon={s.icon} size={24} />
      </span>
      <span className="tile-name">
        {s.name}
        {stat.update && (
          <span className="tile-update" title={t('A newer image is available')} aria-label={t('Update available')}>
            ↑
          </span>
        )}
      </span>
      <span className="tile-stat" title={stat.text}>{stat.text}</span>
    </>
  );
  const main =
    s.href && isExternal(s.href) ? (
      <a className="tile-main" href={s.href} target="_blank" rel="noreferrer" title={stat.title}>
        {body}
      </a>
    ) : s.container ? (
      <Link className="tile-main" to={`/c/${s.container}`} title={stat.title}>
        {body}
      </Link>
    ) : (
      <span className="tile-main" title={stat.title}>
        {body}
      </span>
    );
  // An app whose integration isn't set up offers it here, where you'd look for its numbers.
  const integration = integrationOf(s);
  const connect = integration && snap && !snap.readOnly && !snap.household && !isConnected(snap, integration);
  return (
    <li className="tile" data-tone={(stat.tone === 'ok' || stat.tone === 'none') && raised ? raised : stat.tone}>
      {main}
      {connect && (
        <Link className="tile-connect" to={`/settings?tab=connections&setup=${integration.id}`} aria-label={t('Connect {name}', { name: integration.name })}>
          {t('Connect')}
        </Link>
      )}
      {onEdit && (
        <button type="button" className="tile-edit" onClick={onEdit} aria-label={t('Edit {name}', { name: s.name })} title={t('Edit')}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M10.5 2.5 13.5 5.5 6 13H3v-3z" />
          </svg>
        </button>
      )}
      {s.container && s.href && (
        <Link className="tile-more" to={`/c/${s.container}`} aria-label={t('{name} details', { name: s.name })} title={t('Container details')}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 3.5 10.5 8 6 12.5" />
          </svg>
        </Link>
      )}
    </li>
  );
}
