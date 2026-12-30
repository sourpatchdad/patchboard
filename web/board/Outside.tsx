// Widgets that need no integration: bookmarks, a search box, clocks for
// other places, any RSS or Atom feeds, and GitHub releases. Feeds and
// releases come through the server, which reads the addresses saved in the
// board; the browser names only the board and the widget.

import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { FeedItem, ReleaseInfo } from '../../shared/types.ts';
import { clockPlaces, searchUrl } from '../../shared/fields.ts';
import { appBangs, type Bang, BUILT_IN, parseBangs, routeSearch } from '../../shared/bangs.ts';
import { Note, Row, Rows } from '../components/Rows.tsx';
import { Ago, Empty, Icon, Section } from '../components/ui.tsx';
import { agoLong } from '../lib/format.ts';
import { useStore } from '../lib/store.tsx';
import { SetupLink } from './SetupLink.tsx';
import { useWidget } from './widget-context.ts';
import { useWidgetData } from './widget-data.ts';
import { BigClock } from './Kiosk.tsx';
import { useAppearance } from '../lib/appearance.ts';
import { locale } from '../lib/region.ts';
import { t, tx } from '../lib/i18n.ts';

/** What Links looks like in the gallery before you've added any. */
const SAMPLE_LINKS = [
  { name: 'Router', href: 'http://192.168.1.1', icon: 'unifi' },
  { name: 'GitHub', href: 'https://github.com', icon: 'github' },
  { name: 'Cloudflare', href: 'https://dash.cloudflare.com', icon: 'cloudflare' },
  { name: 'Tailscale', href: 'https://login.tailscale.com', icon: 'tailscale' },
  { name: 'YouTube', href: 'https://www.youtube.com', icon: 'youtube' },
  { name: 'Backblaze', href: 'https://secure.backblaze.com', icon: 'backblaze' },
];

export function BookmarksWidget() {
  const { snap } = useStore();
  const { preview } = useWidget();
  const own = snap?.catalog.dock ?? [];
  const dock = own.length || !preview ? own : SAMPLE_LINKS;
  return (
    <Section title="Links" action={snap?.readOnly ? undefined : { label: 'Edit', to: '/apps?arrange=1' }} className="bookmarks">
      {dock.length === 0 ? (
        <Empty>
          {tx('No links yet. {link} adds them, or brings them over from Homepage.', { link: <Link to="/apps?arrange=1">{t('Edit apps')}</Link> })}
        </Empty>
      ) : (
        <ul className="bm-list">
          {dock.map((b) => (
            <li key={`${b.name}:${b.href}`}>
              <a href={b.href} target="_blank" rel="noreferrer" className="bm">
                <Icon name={b.name} icon={b.icon} size={18} />
                <span>{b.name}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export function SearchWidget({ config }: { config?: Record<string, string> }) {
  const { snap } = useStore();
  const [words, setWords] = useState('');
  const [pick, setPick] = useState(0);
  // Yours first, then your apps', then the built-in ones.
  const apps = snap?.catalog.groups.flatMap((g) => g.services) ?? [];
  const bangs = [...parseBangs(config?.bangs ?? ''), ...appBangs(apps), ...BUILT_IN].filter((b, i, all) => all.findIndex((x) => x.key === b.key) === i);
  // Typing "!" and a few letters lists the shortcuts that start with them.
  const typing = /^!([a-z0-9]*)$/i.exec(words)?.[1]?.toLowerCase();
  const offered = typing === undefined ? [] : bangs.filter((b) => b.key.startsWith(typing)).slice(0, 8);
  const choose = (b: Bang) => (setWords(`!${b.key} `), setPick(0));
  return (
    <form
      className="search-widget"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (offered.length) return choose(offered[Math.min(pick, offered.length - 1)]);
        if (!words.trim()) return;
        window.open(routeSearch(words.trim(), bangs, (q) => searchUrl(config, q)).url, '_blank', 'noopener');
        setWords('');
      }}
    >
      <input
        className="field"
        type="search"
        value={words}
        onChange={(e) => (setWords(e.target.value), setPick(0))}
        onKeyDown={(e) => {
          if (!offered.length) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setPick((p) => (p + (e.key === 'ArrowDown' ? 1 : offered.length - 1)) % offered.length);
          } else if (e.key === 'Tab' && !e.shiftKey) {
            e.preventDefault();
            choose(offered[Math.min(pick, offered.length - 1)]);
          }
        }}
        placeholder={t('Search, or ! for shortcuts')}
        aria-label={t('Search the web')}
        enterKeyHint="search"
        role="combobox"
        aria-expanded={offered.length > 0}
        aria-controls="search-bangs"
        aria-autocomplete="list"
        autoComplete="off"
      />
      {offered.length > 0 && (
        <ul className="search-bangs" id="search-bangs" role="listbox" aria-label={t('Shortcuts')}>
          {offered.map((b, i) => (
            <li key={b.key} role="option" aria-selected={i === Math.min(pick, offered.length - 1)}>
              <button type="button" tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(b)}>
                <code>!{b.key}</code>
                <span>{b.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

export function ClocksWidget({ config, now }: { config?: Record<string, string>; now: number }) {
  const { style, preview, setting } = useWidget();
  // The card follows what is typed, so a zone that isn't one yet stays out until it is. The settings name a wrong one.
  const places = clockPlaces(config?.zones ?? '').filter((p) => p.zone || !(preview || setting));
  if (style === 'big') {
    return (
      <Section title="Clocks" className="clocks clocks-big">
        <BigClock now={now}>{places.length > 0 && <ClockPlaces places={places} now={now} />}</BigClock>
      </Section>
    );
  }
  return (
    <Section title="Clocks" className="clocks">
      {places.length > 0 ? (
        <ClockPlaces places={places} now={now} />
      ) : (
        <Empty>
          {t('No places yet.')} <SetupLink>{t('Add places')}</SetupLink>
        </Empty>
      )}
    </Section>
  );
}

/** The time in each place, with the day when it isn't today here. A saved zone this browser doesn't know says so. */
function ClockPlaces({ places, now }: { places: ReturnType<typeof clockPlaces>; now: number }) {
  const { clock24 } = useAppearance();
  const here = new Date(now).toLocaleDateString('en-CA');
  return (
    <ul className="clock-list">
      {places.map((p, i) => {
        if (!p.zone)
          return (
            <li key={i}>
              <span className="clock-place">{p.label}</span>
              <span className="clock-day clock-unknown">{t('Unknown time zone')}</span>
            </li>
          );
        const day = new Date(now).toLocaleDateString('en-CA', { timeZone: p.zone });
        return (
          <li key={i}>
            <span className="clock-place">{p.label}</span>
            <span className="clock-time">{new Date(now).toLocaleTimeString(locale(), { timeZone: p.zone, hour: 'numeric', minute: '2-digit', hour12: !clock24 })}</span>
            <span className="clock-day">{day === here ? '' : new Date(now).toLocaleDateString(locale(), { timeZone: p.zone, weekday: 'short' })}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function RssWidget({ board, id, config, now }: { board: string; id: string; config?: Record<string, string>; now: number }) {
  const { limit = 8 } = useWidget();
  const feeds = (config?.feeds ?? '').split('\n').filter(Boolean);
  const { data, failed } = useWidgetData<{ items: FeedItem[]; failed: string[]; unsaved?: boolean }>(`/api/rss/${encodeURIComponent(board)}/${encodeURIComponent(id)}`, 5 * 60_000, config?.feeds);
  return (
    <Section title="Feeds">
      {feeds.length === 0 ? (
        <Empty>
          {t('No feeds yet.')} <SetupLink>{t('Add feed addresses')}</SetupLink>
        </Empty>
      ) : !data ? (
        <Empty>{failed ? t("These feeds didn't load. Patchboard tries again in five minutes.") : t('Loading')}</Empty>
      ) : data.unsaved ? (
        <Empty>{t('Save the board to load these feeds.')}</Empty>
      ) : (
        <>
          {data.items.length === 0 && data.failed.length < feeds.length && <Empty>{t('Nothing new in these feeds.')}</Empty>}
          <Rows className="is-clamped">
            {data.items.slice(0, limit).map((i) => (
              <Row key={`${i.source}:${i.title}:${i.at}`} name={i.title} href={i.link} sub={feeds.length > 1 ? i.source : undefined} stacked value={i.at ? <Ago at={i.at} now={now} /> : undefined} />
            ))}
          </Rows>
          {data.failed.length > 0 && <Note tone="warn">{t("Couldn't read {names}", { names: data.failed.join(', ') })}</Note>}
        </>
      )}
    </Section>
  );
}

export function ReleasesWidget({ board, id, config, now }: { board: string; id: string; config?: Record<string, string>; now: number }) {
  const { limit = 8 } = useWidget();
  const repos = (config?.repos ?? '').split('\n').filter(Boolean);
  const { data, failed } = useWidgetData<{ releases: ReleaseInfo[]; unsaved?: boolean }>(`/api/releases/${encodeURIComponent(board)}/${encodeURIComponent(id)}`, 30 * 60_000, config?.repos);
  return (
    <Section title="Releases">
      {repos.length === 0 ? (
        <Empty>
          {t('No projects yet.')} <SetupLink>{t('Add GitHub projects')}</SetupLink>
        </Empty>
      ) : !data ? (
        <Empty>{failed ? t("GitHub's releases didn't load. Patchboard tries again in half an hour.") : t('Loading')}</Empty>
      ) : data.unsaved ? (
        <Empty>{t('Save the board to load these releases.')}</Empty>
      ) : (
        <Rows>
          {data.releases.slice(0, limit).map((r) => (
            <Row
              key={r.repo}
              name={r.repo.split('/')[1]}
              href={r.url}
              sub={r.none ? t('No releases') : [r.version, r.prerelease ? t('pre-release') : ''].filter(Boolean).join(', ')}
              value={r.at ? <Ago at={r.at} now={now} /> : undefined}
              muted={r.none}
            />
          ))}
        </Rows>
      )}
    </Section>
  );
}
