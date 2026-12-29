// Two weeks of episodes and films as a grid of days: it fills a wide screen
// instead of stretching one list across it, and folds to a list on a phone.

import { Button } from '../components/Button.tsx';
import { useLayoutEffect, useRef, useState } from 'react';
import type { ReleaseItem } from '../../shared/types.ts';
import { Empty } from '../components/ui.tsx';
import { t, tn } from '../lib/i18n.ts';
import { dayLabel, dayOffset } from '../lib/format.ts';
import { useUrlChoice } from '../lib/url.ts';
import { answered, Behind, NotSetUp, PageHead } from '../components/PageHead.tsx';
import { PageSkeleton, Unanswered } from '../components/PageSkeleton.tsx';
import { CustomizePage } from '../components/PageCustomize.tsx';
import { Segmented } from '../components/Segmented.tsx';
import { useNow, useStore } from '../lib/store.tsx';
import { groupDrops, ReleaseRow, useReleases } from './Home.tsx';
import { locale } from '../lib/region.ts';

type Kind = 'all' | 'episode' | 'movie';
const CALENDARS = ['sonarr', 'radarr', 'trakt'];

export function Upcoming() {
  const now = useNow();
  const { items, any, all } = useReleases();
  const [kind, setKind] = useUrlChoice<Kind>('show', ['all', 'episode', 'movie'], 'all');

  const { snap } = useStore();
  const sources = (['sonarr', 'radarr', 'trakt'] as const).filter((s) => snap?.sources[s]).map((s) => s[0].toUpperCase() + s.slice(1));
  const hiddenShows = snap?.pages?.upcoming?.hideShows ?? [];
  const ahead = items.filter((it) => dayOffset(it.when, now) >= 0);
  const shown = ahead.filter((it) => kind === 'all' || it.kind === kind);
  const byDay = new Map<string, { off: number; list: ReleaseItem[] }>();
  for (const it of shown) {
    const label = dayLabel(it.when, now);
    const entry = byDay.get(label) ?? { off: dayOffset(it.when, now), list: [] };
    entry.list.push(it);
    byDay.set(label, entry);
  }
  // Count a season dropped at once as one release, as the calendar shows it.
  const releases = groupDrops(ahead);
  const episodes = releases.filter((i) => i.kind === 'episode').length;
  const films = releases.length - episodes;
  // The same count as Home's This week: the next seven days from today, a season drop once.
  const thisWeek = groupDrops(shown.filter((i) => dayOffset(i.when, now) >= 0 && dayOffset(i.when, now) < 7)).length;

  if (!snap) return <PageSkeleton className="upcoming-page" title={t('Upcoming')} about />;
  if (!any)
    return (
      <NotSetUp className="upcoming-page" title={t('Upcoming')} sources={CALENDARS}>
        {t('Sonarr, Radarr and Trakt are not set up.')}
      </NotSetUp>
    );
  if (!answered(snap, CALENDARS)) return <Unanswered className="upcoming-page" title={t('Upcoming')} sources={CALENDARS} about />;
  return (
    <div className="page upcoming-page">
      <PageHead title={t('Upcoming')} about={ahead.length > 0 ? tn(thisWeek, '{n} release this week, {all} in two weeks', '{n} releases this week, {all} in two weeks', { all: groupDrops(shown).length }) : ''}>
        <CustomizePage
          page="upcoming"
          title="Upcoming"
          lists={[
            { key: 'hideSources', title: t('Sources'), note: t('Tap a source to hide its releases, here and on Home.'), items: sources },
            { key: 'hideShows', title: t('Shows and films'), note: t("Tap anything you track but don't want on the calendar."), items: [...new Set([...all.map((i) => i.title), ...hiddenShows])].sort() },
          ]}
        />
      </PageHead>
      <Behind sources={CALENDARS} />
      {ahead.length > 0 && (
        <div className="page-toolbar">
          <Segmented<Kind>
            className="lib-views"
            label={t('Show')}
            options={[['all', <>{t('Everything')} <span className="dlp-count">{releases.length}</span></>], ['episode', <>{t('Episodes')} <span className="dlp-count">{episodes}</span></>], ['movie', <>{t('Films')} <span className="dlp-count">{films}</span></>]]}
            value={kind}
            onChange={setKind}
          />
        </div>
      )}
      {byDay.size === 0 && <Empty>{kind === 'all' ? t('Nothing scheduled in the next two weeks.') : t('None of these in the next two weeks.')}</Empty>}
      {byDay.size > 0 && <WeekGrid items={shown} now={now} />}
      <div className="agenda agenda-grid">
        {[...byDay].map(([day, { off, list }]) => (
          <section className={`agenda-day ${off === 0 ? 'is-today' : ''}`} key={day} aria-label={day}>
            <h2 className="agenda-day-head">
              {day}
              <span aria-hidden>{groupDrops(list).length}</span>
              <span className="sr-only"> ({tn(groupDrops(list).length, '{n} release', '{n} releases')})</span>
            </h2>
            <ul>
              {groupDrops(list).map((it) => (
                <ReleaseRow key={it.id} it={it} art />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

const DAY_MS = 86_400_000;

/**
 * Wide screens: a calendar that starts today, seven days a row, every day
 * ahead in its place and empty days quiet. Past days would only take a row,
 * so two weeks are two rows. Narrow screens use the day list below instead.
 */
function WeekGrid({ items, now }: { items: ReleaseItem[]; now: number }) {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const start = new Date(today);
  const last = Math.max(13, ...items.map((it) => dayOffset(it.when, now)));
  const end = new Date(today.getTime() + (Math.ceil((last + 1) / 7) * 7 - 1) * DAY_MS);
  const days: Date[] = [];
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) days.push(new Date(d));
  const byDate = new Map<string, ReleaseItem[]>();
  for (const it of items) {
    const k = new Date(it.when).toDateString();
    byDate.set(k, [...(byDate.get(k) ?? []), it]);
  }
  return (
    <div className="cal-grid" aria-label={t('Calendar')} style={{ '--weeks': days.length / 7 } as React.CSSProperties}>
      {days.slice(0, 7).map((d) => (
        <span key={`h${d.getDay()}`} className="cal-head" aria-hidden>
          {d.toLocaleDateString(locale(), { weekday: 'short' })}
        </span>
      ))}
      {days.map((d) => {
        const list = groupDrops(byDate.get(d.toDateString()) ?? []);
        const off = Math.round((d.getTime() - today.getTime()) / DAY_MS);
        return (
          <section
            key={d.toDateString()}
            aria-label={d.toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' })}
            className={`cal-day ${off === 0 ? 'is-today' : ''} ${list.length ? '' : 'is-empty'}`}
          >
            <h2 className="agenda-day-head">
              {/* Heard as the full date; seen as the short one. */}
              <span className="sr-only">{d.toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' })}{off === 0 ? `, ${t('today')}` : ''}</span>
              <span aria-hidden className={off === 0 ? 'cal-today' : undefined}>{off === 0 ? d.getDate() : d.getDate() === 1 || d.getTime() === days[0].getTime() ? d.toLocaleDateString(locale(), { month: 'short', day: 'numeric' }) : d.getDate()}</span>
              {list.length > 1 && (
                <>
                  <small aria-hidden>{list.length}</small>
                  <span className="sr-only"> ({tn(list.length, '{n} release', '{n} releases')})</span>
                </>
              )}
            </h2>
            {list.length > 0 && <DayList list={list} />}
          </section>
        );
      })}
    </div>
  );
}

/**
 * A calendar day: as many releases as fit its box, measured rather than
 * guessed (a long title takes more room), cut cleanly after the last whole
 * one, and the rest a click away, scrolling inside the day instead of
 * spilling out of it.
 */
function DayList({ list }: { list: ReturnType<typeof groupDrops> }) {
  const [all, setAll] = useState(false);
  const box = useRef<HTMLUListElement>(null);
  const [fit, setFit] = useState<{ shown: number; cut: number; room: number } | null>(null);
  useLayoutEffect(() => {
    const ul = box.current;
    const cell = ul?.closest<HTMLElement>('.cal-day');
    if (!ul || !cell) return;
    const measure = () => {
      // Measured in layout pixels: the density setting zooms the page, and a max-height
      // set from zoomed measurements let a sliver of the next release show (Large) or cut
      // the last one short (Compact).
      const zoom = parseFloat(getComputedStyle(document.body).zoom) || 1;
      const top = ul.getBoundingClientRect().top;
      const room = (cell.getBoundingClientRect().bottom - top) / zoom - 6;
      const bottoms = [...ul.children].map((li) => (li.getBoundingClientRect().bottom - top) / zoom);
      if (bottoms.every((b) => b <= room)) return setFit({ shown: bottoms.length, cut: room, room });
      // Leave a line for "N more", and always show at least one.
      const withMore = room - 26;
      const shown = Math.max(1, bottoms.filter((b) => b <= withMore).length);
      setFit({ shown, cut: bottoms[shown - 1], room });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(cell);
    return () => ro.disconnect();
  }, [list.length]);
  const more = fit ? list.length - fit.shown : 0;
  return (
    <>
      <ul ref={box} className={all ? 'is-open' : undefined} style={fit ? { maxHeight: all ? Math.max(fit.room - 26, fit.cut) : fit.cut } : undefined}>
        {list.map((it) => (
          <ReleaseRow key={it.id} it={it} art />
        ))}
      </ul>
      {more > 0 && (
        <Button kind="word" className="cal-more" onClick={() => setAll(!all)}>
          {all ? t('Show fewer') : t('Show {n} more', { n: more })}
        </Button>
      )}
    </>
  );
}
