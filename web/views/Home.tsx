// Home: exceptions and changes, not inventory. Healthy things collapse into
// one sentence; space goes to what is new, in progress, broken or coming up.

import { StaleLine, useStaleText } from '../components/Stale.tsx';
import { sendOr } from '../lib/send.ts';
import { SkyIcon } from '../components/SkyIcon.tsx';
import { useChartTip } from '../components/ChartTip.tsx';
import { AlertActions, IgnoreDevice, useStarted } from '../components/Actions.tsx';
import { HeaderServer } from '../components/HeaderServer.tsx';
import { StreamRow } from '../components/StreamRow.tsx';
import { HOME_ID } from '../../shared/board.ts';
import type { ListeningData, SourceState } from '../../shared/types.ts';
import { Silent } from '../components/Rows.tsx';
import { Fragment, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useWidget } from '../board/widget-context.ts';
import { Link, NavLink, useLocation, useParams } from 'react-router-dom';
import { PauseButton, useDownloadClients } from '../lib/downloads.tsx';
import { sameRelease } from '../../shared/media.ts';
import { itemHref, type MergedItem, mergeRecent, useMediaServers, streamProps } from '../lib/media.ts';
import type {
  Alert,
  ArrData,
  AutobrrData,
  BackupsData,
  ChangeEvent,
  FastmailData,
  MinifluxData,
  ReleaseItem,
  TraktData,
  WeatherData,
  UnifiData,
} from '../../shared/types.ts';
import { Board, cachedWidgetTypes, type OpenBoard, Vitals } from '../board/Board.tsx';
import { getShown, useShown } from '../lib/appearance.ts';
import { Ago, Empty, Episode, episodeText, Ident, Led, Meter, Poster, Section, WithSubject } from '../components/ui.tsx';
import {
  count,
  agoLong,
  breakable,
  clock,
  deg,
  dayLabel,
  dayOffset,
  eta,
  isDateOnly,
  speed,
  weatherText,
} from '../lib/format.ts';
import { containerDid, containerMap, ctrState, isExternal } from '../lib/services.ts';
import { useNow, useSource, useStore } from '../lib/store.tsx';
import { GRAB_ROWS, grabRows, grabTotal } from '../lib/grabs.ts';
import { releaseQuality, releaseTitle } from '../../shared/release.ts';
import { alertAge, alertDetail, alertTitle, byUrgency, houseStatus, needsYou } from '../lib/attention.ts';
import { Button } from '../components/Button.tsx';
import { FirstRun } from '../components/FirstRun.tsx';
import { Guard } from '../components/Guard.tsx';
import { locale } from '../lib/region.ts';
import { msg, t, tc, tn, tx } from '../lib/i18n.ts';

export function Home() {
  const { snap } = useStore();
  const { board = HOME_ID } = useParams();
  const now = useNow(15_000);
  // From a board fetched ahead when there is one, so a wall board drawn out
  // of sight (a household device's next page) is already a wall board.
  const [widgets, setWidgets] = useState<string[]>(() => cachedWidgetTypes(board, getShown().homeStatusSize));
  /** How tightly the wall board below is drawn, for the status line. */
  const [tight, setTight] = useState(0);
  /** Opens Arrange or Add widget on the board below, once it can be changed. */
  const [open, setOpen] = useState<OpenBoard | null>(null);
  const onEditable = useCallback((o: OpenBoard | null) => setOpen(() => o), []);
  // A wall board: one status line instead of the header, no tabs, and on a
  // household device no navigation either; swiping moves between pages.
  const wall = widgets.includes('@wall');
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute('data-wall', wall);
    return () => document.documentElement.removeAttribute('data-wall');
  }, [wall]);
  useChromeOnDemand(wall && !snap?.household);
  useWallScale(wall);
  if (!snap) return <HomeSkeleton />;
  return (
    <div className="home">
      {/* The page's name for screen readers and headings lists; the board says it visually. */}
      <h1 className="sr-only" data-bar={board === HOME_ID ? 'Home' : (snap.boards?.find((b) => b.id === board)?.name ?? 'board')}>
        {snap.brand?.name || 'Patchboard'}, {board === HOME_ID ? 'Home' : (snap.boards?.find((b) => b.id === board)?.name ?? 'board')}
      </h1>
      <Guard on={board} auto text={t('The header hit an error.')} instead={(body) => <header className="masthead">{body}</header>}>
        <Masthead now={now} weatherOnBoard={widgets.includes('weather')} attentionCard={widgets.includes('attention-card')} attentionOff={widgets.includes('@no-attention')} slim={wall} tight={wall && tight > 0} />
      </Guard>
      {board === HOME_ID && <FirstRunSheet />}
      {!wall && <BoardTabs open={open} />}
      <Board key={board} id={board} now={now} onWidgets={setWidgets} onTight={setTight} onEditable={onEditable} />
    </div>
  );
}

/**
 * On a wall board the navigation and the board's own links step out of the
 * picture, so the screen is the board. A mouse move, a tap or a key brings
 * them back for a few seconds; focus inside them keeps them. A household
 * device has no navigation on a wall board at all, so this is for everyone else.
 */
function useChromeOnDemand(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const html = document.documentElement;
    let timer = 0;
    const show = () => {
      html.setAttribute('data-chrome', '');
      window.clearTimeout(timer);
      timer = window.setTimeout(() => html.removeAttribute('data-chrome'), 3500);
    };
    const events = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const;
    for (const e of events) window.addEventListener(e, show, { passive: true });
    return () => {
      window.clearTimeout(timer);
      for (const e of events) window.removeEventListener(e, show);
      html.removeAttribute('data-chrome');
    };
  }, [on]);
}

/**
 * A wall board is read from across the room, so on a big screen it grows:
 * a TV at 1920 by 1080 draws it a fifth larger than a desk would, up to half
 * again on bigger ones. A board that then runs past the bottom steps back a
 * little at a time, never below its usual size, so growing never costs a row
 * that fit before. It rides on the density setting's zoom, so every
 * measurement that already divides that out (Fit, the board's rows) holds.
 */
function useWallScale(on: boolean) {
  const { density } = useShown();
  useLayoutEffect(() => {
    if (!on) return;
    const html = document.documentElement;
    let grow = 1;
    let timer = 0;
    const base = () => (html.dataset.density === 'compact' ? 0.9 : html.dataset.density === 'large' ? 1.1 : 1);
    const apply = () => {
      window.clearTimeout(timer);
      if (grow <= 1) return clear();
      const zoom = String(Math.round(base() * grow * 100) / 100);
      html.style.setProperty('--zoom', zoom);
      document.body.style.zoom = zoom;
      // Give Fit a moment to trim, then step back if the board still runs over.
      timer = window.setTimeout(() => {
        if (html.scrollHeight > window.innerHeight + 2) {
          grow = Math.max(1, Math.round((grow - 0.05) * 100) / 100);
          apply();
        }
      }, 1200);
    };
    const clear = () => {
      html.style.removeProperty('--zoom');
      document.body.style.removeProperty('zoom');
    };
    const start = () => {
      grow = Math.min(1.5, Math.max(1, Math.min(window.innerWidth / 1600, window.innerHeight / 900)));
      apply();
    };
    start();
    window.addEventListener('resize', start);
    return () => (window.clearTimeout(timer), window.removeEventListener('resize', start), clear());
  }, [on, density]);
}

/** The first-run sheet, until someone on this server finishes it. ?setup opens it again to look. */
function FirstRunSheet() {
  const { snap } = useStore();
  const [open, setOpen] = useState(() => new URLSearchParams(location.search).has('setup'));
  const show = open || (!!snap?.firstRun && !snap.household && !snap.readOnly);
  const [closed, setClosed] = useState(false);
  if (!show || closed) return null;
  return <FirstRun onDone={() => (setClosed(true), setOpen(false))} />;
}

/** One tab per board, once there is more than Home. Wall boards belong to
 * their screens, so they stay out; Settings, Devices opens them to edit. */
function BoardTabs({ open }: { open: OpenBoard | null }) {
  const { snap } = useStore();
  const boards = (snap?.boards ?? []).filter((b) => !b.wall);
  const row = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  // More tabs than a phone holds: the open board's own comes into view.
  useEffect(() => {
    const nav = row.current;
    const tab = nav?.querySelector<HTMLElement>('[aria-current]');
    if (!nav || !tab) return;
    const by = tab.getBoundingClientRect();
    const room = nav.getBoundingClientRect();
    if (by.left < room.left || by.right > room.right) nav.scrollLeft += by.left - room.left - (room.width - by.width) / 2;
  }, [pathname, boards.length]);
  if (boards.length < 2 && snap?.readOnly) return null;
  return (
    <div className="board-tabs-row">
      {boards.length > 1 && (
        <nav className="board-tabs" ref={row} aria-label={t('Boards')}>
          {boards.map((b) => (
            <NavLink key={b.id} to={b.id === HOME_ID ? '/' : `/b/${b.id}`} end className="board-tab">
              {b.name}
            </NavLink>
          ))}
        </nav>
      )}
      {/* Their room is kept while the board loads, so nothing under them moves. */}
      {!snap?.readOnly && (
        <span className="board-acts" data-off={!open || undefined}>
          <Button kind="word" className="board-act-add" onClick={() => open?.('add')}>{t('Add widget')}</Button>
          <Button kind="word" aria-label={t('Arrange board')} onClick={() => open?.('arrange')}>{t('Arrange')}</Button>
        </span>
      )}
    </div>
  );
}

function HomeSkeleton() {
  return (
    <div className="home" aria-busy="true">
      <div className="masthead skeleton" style={{ height: 120 }} />
      <div className="patchrow patchrow-loading" />
    </div>
  );
}

function Masthead({ now, weatherOnBoard, attentionCard, attentionOff, slim, tight }: { now: number; weatherOnBoard: boolean; attentionCard: boolean; attentionOff: boolean; slim?: boolean; tight?: boolean }) {
  const { snap } = useStore();
  const { data: weather } = useSource<WeatherData>('weather');
  const { clock24, temp: unit, homeClockSize, homeStatusSize, homeWeather, homeServer, dayFirst } = useShown();
  const d = new Date(now);
  // The time and its AM or PM apart, in whatever words the region uses for them.
  const parts = new Intl.DateTimeFormat(locale(), { hour: clock24 ? '2-digit' : 'numeric', minute: '2-digit', hour12: !clock24 }).formatToParts(d);
  const time = parts
    .filter((p) => p.type !== 'dayPeriod')
    .map((p) => p.value)
    .join('')
    .trim();
  const meridiem = parts.find((p) => p.type === 'dayPeriod')?.value;
  const date = d.toLocaleDateString(locale(), { weekday: 'long', month: 'short', day: 'numeric' });

  const alerts = snap!.alerts.filter((a) => a.level !== 'info');
  const running = [...containerMap(snap).values()].filter((c) => c.state === 'running').length;
  const dockerOk = !!snap!.sources.docker?.ok;
  const blind = blindSpot(snap!);
  // Out of touch, what's on screen is how things were: "All quiet" would be a guess.
  const stale = useStaleText();
  // A household device's own setting: what the house uses in its own words, or no problems at all.
  const shows = snap!.household?.trouble;
  const house = shows === 'here' ? (houseStatus(snap!) ?? { tone: 'warn', text: t("Can't tell what's working right now.") }) : null;
  const status = house && !stale ? house : stale
    ? { tone: alerts.some((a) => a.level === 'critical') ? 'crit' : 'warn', text: stale }
    : alerts.length === 0
      ? !dockerOk
        ? { tone: 'warn', text: t("Can't see Docker.") }
        : blind
          ? { tone: 'warn', text: blind }
          : { tone: 'ok', text: tn(running, 'All quiet. {n} container running.', 'All quiet. {n} containers running.') }
      : { tone: alerts.some((a) => a.level === 'critical') ? 'crit' : 'warn', text: tn(alerts.length, 'One thing needs you.', '{n} things need you.') };
  const only = house && !stale && alerts.length === 1 ? alerts[0] : null;
  const told = only?.told && !attentionCard && !attentionOff && <p className="status-told">{alertDetail(only)}</p>;
  // A quiet line leads to what's running, or to the connection it can't reach.
  const quietTo = !dockerOk ? '/settings?tab=connections&setup=docker' : blind ? `/settings?tab=connections${blindIds(snap!).length === 1 ? `&setup=${blindIds(snap!)[0]}` : ''}` : '/stacks';

  if (slim) {
    // No problems shown: nothing here says how things stand, unless the screen itself has lost touch.
    if (shows === 'none') return stale ? <header className="wall-status tone-warn"><span className="status-line">{stale}</span></header> : null;
    return (
      <header className={`wall-status tone-${status.tone}`}>
        <span className="status-line">{status.text}</span>
        {told}
        {!attentionCard && !attentionOff && <HeaderAlerts alerts={house ? rest(snap!.alerts) : snap!.alerts} now={now} fewer={tight} />}
      </header>
    );
  }
  if (homeStatusSize === 'hidden' && homeServer === 'hidden' && homeClockSize === 'hidden' && (!weather || weatherOnBoard || homeWeather === 'hidden')) return <StaleLine />;

  // Time and weather share one card, the way a phone's lock screen sets them:
  // the time and the temperature on one line at its two edges, the date and
  // the sky under them, then today's range with a dot for now, the same bar
  // the Weather page draws for each day. On a phone, which shows the time
  // itself, the styles drop the clock and the card is the date over the
  // weather, with the next hours under it.
  const showClock = homeClockSize !== 'hidden';
  const showWeather = !!weather && !weatherOnBoard && homeWeather !== 'hidden';
  const todayClass = `header-context today is-${homeWeather}${showClock ? '' : ' no-clock'}${showWeather ? '' : ' no-weather'}`;
  const lo = weather?.days[0]?.low ?? weather?.tempNow ?? 0;
  const hi = weather?.days[0]?.high ?? weather?.tempNow ?? 0;
  const nowAt = hi > lo ? Math.min(100, Math.max(0, ((weather!.tempNow - lo) / (hi - lo)) * 100)) : 50;
  const today = (
    <>
      {showClock && (
        <>
          <span className="clock">
            <span className="clock-digits">{time}</span>
            {meridiem && <small>{meridiem}</small>}
          </span>
          <span className="date">{date}</span>
        </>
      )}
      {showWeather && (
        <>
          {showClock && <span className="today-sky" aria-hidden><SkyIcon code={weather!.codeNow} day={weather!.isDay !== false} /></span>}
          <span className="temp">{deg(weather!.tempNow, unit)}°</span>
          <span className="weather-text">
            <SkyIcon code={weather!.codeNow} day={weather!.isDay !== false} />
            {weatherText(weather!.codeNow)}
          </span>
          {homeWeather === 'current' && (
            <span className="today-range" aria-label={t('Today {low}° to {high}°', { low: deg(lo, unit), high: deg(hi, unit) })}>
              <span aria-hidden>{deg(lo, unit)}°</span>
              <span className="week-range" aria-hidden>
                <i style={{ left: 0, right: 0 }} />
                <b style={{ left: `${nowAt}%` }} />
              </span>
              <span aria-hidden>{deg(hi, unit)}°</span>
            </span>
          )}
          {homeWeather === 'current' && showClock && (weather!.hours?.length ?? 0) > 15 && (
            // A phone's card only: the day ahead, a figure every three hours.
            <ol className="today-hours" aria-label={t('Next 24 hours')}>
              {[0, 3, 6, 9, 12, 15].map((i) => weather!.hours![i]).map((h, i) => (
                <li key={h.time}>
                  <span>{i === 0 ? tc('Now', 'first hour of a forecast') : new Date(h.time).toLocaleTimeString(locale(), { hour: 'numeric', hour12: !clock24 }).replace(/\s?([AP])M/i, (_m, a: string) => a.toLowerCase())}</span>
                  <b>{deg(h.temp, unit)}°</b>
                </li>
              ))}
            </ol>
          )}
          {homeWeather === 'hourly' && (weather!.hours?.length ?? 0) > 1 && <HeaderWeatherChart weather={weather!} clock24={clock24} unit={unit} />}
          {homeWeather === 'summary' && (
            <ol className="header-forecast" aria-label={t('Next three days')}>
              {weather!.days.slice(1, 4).map((w) => (
                <li key={w.date}>
                  <span>{new Date(`${w.date}T12:00:00`).toLocaleDateString(locale(), { weekday: 'short' })}</span>
                  <strong>{deg(w.high, unit)}°</strong>
                  <span>{weatherText(w.code)}</span>
                </li>
              ))}
            </ol>
          )}
          {(weather!.alerts ?? []).length > 0 && <span className="masthead-alert">{weather!.alerts![0].event}</span>}
        </>
      )}
    </>
  );

  const day = (showClock || showWeather) && (showWeather ? (
    <Link to="/weather" className={todayClass} title={t('{place}: the hourly forecast and weather alerts', { place: weather!.label })}>
      {today}
    </Link>
  ) : (
    <div className={todayClass}>{today}</div>
  ));

  return (
    <>
    {homeStatusSize === 'hidden' && <StaleLine />}
    <header className={`masthead home-header status-${homeStatusSize} clock-${homeClockSize}${status.tone === 'ok' && !house ? ' is-quiet' : ''}${house ? ' is-house' : ''}${dayFirst && (showClock || showWeather) ? ' day-first' : ''}`}>
      {dayFirst && day}
      {homeStatusSize !== 'hidden' && (shows !== 'none' || stale) && <div className={`masthead-status tone-${status.tone}`}>
        <div className="status-copy">
          {!attentionCard && !alerts.length ? (
            <Link className="status-line is-quiet" to={quietTo}>{status.text}</Link>
          ) : attentionOff ? (
            // This board left Needs attention off: the line leads to Home's list.
            <Link className="status-line" to="/" state={{ attention: true }}>{status.text}</Link>
          ) : attentionCard || !alerts.length ? (
            <a className="status-line" href={alerts.length ? '#w-attention' : quietTo} onClick={(e) => {
              if (!alerts.length) return;
              e.preventDefault();
              document.getElementById('w-attention')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
            }}>{status.text}</a>
          ) : (
            <h2 className="status-line">{status.text}</h2>
          )}
          {!attentionCard && !attentionOff && <HeaderAlerts alerts={house ? rest(snap!.alerts) : snap!.alerts} now={now} />}
          {told}
          {!attentionCard && !attentionOff && <IgnoredDevices />}
          <Overnight now={now} />
        </div>
      </div>}
      {homeServer === 'card' ? <div className="header-board-vitals"><Vitals compact /></div>
        : homeServer !== 'hidden' && <HeaderServer storage={homeServer === 'full'} />}
      {!dayFirst && day}
    </header>
    </>
  );
}

/** The next twelve hours: temperature above the chance-of-rain bars. */
function HeaderWeatherChart({ weather, clock24, unit }: { weather: WeatherData; clock24: boolean; unit: 'f' | 'c' | 'both' }) {
  const hours = (weather.hours ?? []).slice(0, 12);
  const low = Math.min(...hours.map((h) => h.temp));
  const high = Math.max(...hours.map((h) => h.temp));
  const y = (v: number) => 29 - ((v - low) / Math.max(2, high - low)) * 24;
  const x = (i: number) => 4 + (i / Math.max(1, hours.length - 1)) * 192;
  const points = hours.map((h, i) => `${x(i)},${y(h.temp)}`).join(' ');
  const rain = Math.max(...hours.map((h) => h.precipPct));
  const xs = hours.map((_, i) => x(i) / 200);
  const tip = useChartTip(xs, (i) => ({
    x: xs[i],
    y: y(hours[i].temp) / 50,
    text: hours[i].precipPct ? t('{temp}°, {rain}% rain', { temp: deg(hours[i].temp, unit), rain: hours[i].precipPct }) : `${deg(hours[i].temp, unit)}°`,
    when: i === 0 ? t('Now') : new Date(hours[i].time).toLocaleTimeString(locale(), { hour: 'numeric', hour12: !clock24 }),
  }));
  return (
    <span className="header-weather-chart">
      <span className="header-chart-caption"><span>{t('Next {n} hours', { n: hours.length })} · °{unit === 'c' ? 'C' : 'F'}</span><span>{t('Rain {n}%', { n: rain })}</span></span>
      <span className="header-chart-plot" {...tip.handlers}>
        <svg viewBox="0 0 200 50" preserveAspectRatio="none" role="img" aria-label={t('Temperature {low} to {high} degrees. Chance of rain up to {rain} percent.', { low: deg(low, unit), high: deg(high, unit), rain })}>
          {hours.map((h, i) => <rect key={h.time} className="header-rain" x={x(i) - 2} y={49 - h.precipPct * 0.16} width="4" height={Math.max(0.5, h.precipPct * 0.16)} />)}
          <polyline className="header-temperature" points={points} vectorEffect="non-scaling-stroke" />
        </svg>
        {tip.overlay}
      </span>
      <span className="header-hour-labels">
        {hours.filter((_, i) => i === 0 || i === Math.floor(hours.length / 2) || i === hours.length - 1).map((h, i) => (
          <span key={h.time}><b>{deg(h.temp, unit)}°</b> {i === 0 ? tc('Now', 'first hour of a forecast') : new Date(h.time).toLocaleTimeString(locale(), { hour: 'numeric', hour12: !clock24 })}</span>
        ))}
      </span>
    </span>
  );
}

/**
 * Needs attention in the header: compact problem links under the status line,
 * worst first, each one a link to its fix. Three show; the rest open in place.
 */
/** One problem is the status line itself, so the list under it holds only what that line leaves out. */
const rest = (alerts: Alert[]): Alert[] => (needsYou(alerts).length === 1 ? alerts.filter((a) => a.level === 'info') : alerts);

function HeaderAlerts({ alerts, now, fewer }: { alerts: Alert[]; now: number; fewer?: boolean }) {
  const [all, setAll] = useState(false);
  // On a phone the why stays folded, like a tooltip: tap a line without a link to read it.
  const [told, setTold] = useState<string | null>(null);
  // Arriving from Jump to's "All N that need you": open the rest straight away.
  const arrived = useLocation();
  useEffect(() => {
    if ((arrived.state as { attention?: boolean } | null)?.attention) setAll(true);
  }, [arrived.key]);
  const pop = useRef<HTMLUListElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  // Problems first, worst first; then quiet notes, like an app Patchboard
  // can't reach, in gray.
  const { rows: list, started, up } = useStarted(byUrgency(alerts));
  // Three, or every critical one when there are more: the worst is never behind the link.
  // A wall too tall for its screen names only the critical ones, or the worst one, and counts the rest.
  const SHOWN = Math.max(fewer ? 1 : 3, list.filter((a) => a.level === 'critical').length);
  const hidden = list.slice(SHOWN);
  // The rest open in a panel over the page, so the board below never moves.
  // Escape or a click elsewhere closes it, and focus goes back to the link.
  useEffect(() => {
    if (!all) return;
    pop.current?.querySelector<HTMLElement>('a, [tabindex]')?.focus();
    const close = (back: boolean) => {
      setAll(false);
      if (back) opener.current?.focus();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close(true);
      }
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!pop.current?.contains(t) && !opener.current?.contains(t)) close(false);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [all]);
  // The panel ends above the phone's tab bar, or the bottom of the screen,
  // and scrolls inside when the rest run longer than the room under the
  // link, as on a small phone at the large text size or on its side. With
  // less than 160px left, the page scrolls to give it that much.
  useLayoutEffect(() => {
    const el = pop.current;
    if (!all || !el) return;
    // The page can scroll while it is open, and the panel moves with it, so
    // it fits again then, without scrolling the page itself.
    const fit = (first = false) => {
      const zoom = parseFloat(getComputedStyle(document.body).zoom) || 1;
      const tabs = document.querySelector<HTMLElement>('nav.nav');
      const bar = tabs && getComputedStyle(tabs).position === 'fixed' ? tabs.getBoundingClientRect().top : Infinity;
      const end = Math.min(window.innerHeight, bar > window.innerHeight / 2 ? bar : Infinity);
      const keep = el.scrollTop;
      el.style.maxHeight = '';
      let room = end - el.getBoundingClientRect().top - 12;
      if (first && room < 160 && el.getBoundingClientRect().height > room) {
        window.scrollBy(0, 160 - room);
        room = end - el.getBoundingClientRect().top - 12;
      }
      el.style.maxHeight = `${Math.floor(Math.max(room, first ? 160 : 0) / zoom)}px`;
      el.scrollTop = keep;
    };
    const again = () => fit();
    fit(true);
    window.addEventListener('resize', again);
    window.addEventListener('scroll', again, { passive: true });
    return () => {
      window.removeEventListener('resize', again);
      window.removeEventListener('scroll', again);
    };
  }, [all]);
  if (!list.length) return null;
  const notes = hidden.filter((a) => a.level === 'info').length;
  const problems = hidden.length - notes;
  const more = [problems && t('{n} more', { n: problems }), notes && tn(notes, '{n} note', '{n} notes')].filter(Boolean).join(', ');
  const row = (a: Alert) => {
    if (up(a)) return <li key={a.id} className="head-alert is-up"><span role="status">{t('{name} is running again.', { name: a.subject! })}</span></li>;
    const body = (
      <>
        <Led state={alertLed[a.level]} />
        <span className="head-alert-title">
          <WithSubject title={alertTitle(a)} subject={a.subject} />
        </span>
        {(a.stale || a.since) && <span className={`head-alert-since ${a.stale ? 'is-stale' : ''}`}>{alertAge(a, now)}</span>}
        {/* On touch screens, where the hover title can't be read, a tap shows it. */}
        {alertDetail(a) && told === a.id && <span className="head-alert-detail">{alertDetail(a)}</span>}
      </>
    );
    return (
      <li key={a.id} className={`head-alert alert-${a.level}`} title={alertDetail(a)}>
        {a.href ? (
          isExternal(a.href) ? (
            <a href={a.href} target="_blank" rel="noreferrer" aria-label={spoken(a, now)}>
              {body}
            </a>
          ) : (
            <Link to={a.href} aria-label={spoken(a, now)}>
              {body}
            </Link>
          )
        ) : alertDetail(a) ? (
          <button type="button" className="head-alert-tell" aria-expanded={told === a.id} aria-label={spoken(a, now)} onClick={() => setTold(told === a.id ? null : a.id)}>
            {body}
          </button>
        ) : (
          <span tabIndex={-1}>{body}</span>
        )}
        <AlertActions alert={a} onStarted={started} />
      </li>
    );
  };
  return (
    <ul className="head-alerts" aria-label={t('Needs attention')}>
      {list.slice(0, SHOWN).map(row)}
      {hidden.length > 0 && (
        <li className="head-alert-more">
          <button ref={opener} type="button" className="text-button" aria-expanded={all} aria-controls="head-alert-rest" onClick={() => setAll(!all)}>
            {all ? t('Close') : more}
          </button>
          {all && (
            <ul ref={pop} id="head-alert-rest" className="head-alert-pop" aria-label={t('The rest that need you')}>
              {hidden.map(row)}
            </ul>
          )}
        </li>
      )}
    </ul>
  );
}

/** One quiet line about the nightly jobs, while they're recent. */
function Overnight({ now }: { now: number }) {
  const { data } = useSource<BackupsData>('backups');
  if (!data) return null;
  const db = data.db[data.db.length - 1];
  const files = data.files[data.files.length - 1];
  const fresh = (r?: { startedAt: number }) => !!r && now - r.startedAt < 20 * 3_600_000;
  if (!fresh(db) && !fresh(files)) return null;
  const part = (r: typeof db | undefined, noun: string) => {
    if (!fresh(r) || !r) return null;
    const bad = r.items.filter((i) => !i.ok).length;
    return bad ? tn(bad, '{n} {what} backup failed', '{n} {what} backups failed', { what: noun }) : `${r.items.length} ${noun}`;
  };
  const parts = [part(db, db && db.items.length === 1 ? t('database') : t('databases')), part(files, t('file sets'))].filter(Boolean);
  const anyBad = [db, files].some((r) => fresh(r) && r!.items.some((i) => !i.ok));
  return (
    <Link to="/server#backups" className={`overnight ${anyBad ? 'is-bad' : ''}`}>
      {anyBad ? t('Overnight: ') : t('Backed up overnight: ')}
      {parts.join(', ')}.
    </Link>
  );
}

/**
 * Integrations Patchboard can't reach, as a sentence, or null. "All quiet"
 * would be a guess while one is down, so the quiet lines say this instead.
 */
/**
 * Sources that tell you about your day, not your server: losing one is a note
 * in the list, not a reason to stop saying "All quiet". Losing Sonarr or
 * TrueNAS is different: then Patchboard can't vouch for what it watches.
 */
const NOT_WATCHING = new Set(['weather', 'calendar', 'books', 'trakt', 'miniflux', 'fastmail']);

/** The sources Patchboard watches through and can't reach. */
const blindIds = (snap: NonNullable<ReturnType<typeof useStore>['snap']>): string[] =>
  snap.alerts.filter((a) => a.id.startsWith('src-') && a.source && !NOT_WATCHING.has(a.source)).map((a) => a.source!);

function blindSpot(snap: NonNullable<ReturnType<typeof useStore>['snap']>): string | null {
  const down = blindIds(snap).map((id) => snap.sources[id as keyof typeof snap.sources]?.label ?? id);
  if (!down.length) return null;
  return down.length === 1 ? t("Can't reach {name}.", { name: down[0] }) : t("Can't reach {n} connections.", { n: count(down.length) });
}

/** Offline network devices ignored by hand, each with the way back. Nothing ignored, nothing shown. */
function IgnoredDevices() {
  const { snap } = useStore();
  const ids = snap?.readOnly ? [] : (snap?.ignoredAlerts ?? []);
  if (!ids.length) return null;
  const unifi = snap?.sources.unifi?.data as UnifiData | undefined;
  return (
    <p className="alert-ignored">
      {t('Ignored while offline:')}{' '}
      {ids.map((id) => {
        const name = unifi?.devices.find((d) => `unifi-${d.id}` === id)?.name ?? id.slice(6);
        return (
          <span key={id}>
            {name} <IgnoreDevice name={name} id={id} ignored />
          </span>
        );
      })}
    </p>
  );
}

export function Attention({ alerts, now, ofApp }: { alerts: Alert[]; now: number; /** On an app's own page: only what's wrong, never that all is well. */ ofApp?: boolean }) {
  const { rows, started, up } = useStarted(alerts);
  const { snap } = useStore();
  const blind = snap ? blindSpot(snap) : null;
  const serious = needsYou(alerts).length;
  const stale = useStaleText(true);
  const shows = snap?.household?.trouble;
  if (shows === 'none') return <Section title="Needs attention" className="attention"><Empty>{t("Problems aren't shown here.")}</Empty></Section>;
  const house = snap && shows === 'here' ? houseStatus(snap) : null;
  const clear = serious === 0 && !ofApp && (stale ? (
    <p className="stale-line">{stale}</p>
  ) : (
    <div className="all-clear">
      <p>
        {shows === 'here' ? (
          <strong>{house?.text ?? t("Can't tell what's working right now.")}</strong>
        ) : (<>
        <strong>{blind ? t('Connection problem.') : t('Nothing needs you.')}</strong>
        <br />
        {blind ? blind : alerts.length ? tn(alerts.length, 'One note below, nothing urgent.', '{n} notes below, nothing urgent.') : t('Everything is running.')}
        </>)}
      </p>
    </div>
  ));
  if (!rows.length) return <Section title="Needs attention" className="attention">{clear}<IgnoredDevices /></Section>;
  return (
    <Section title="Needs attention" count={serious || undefined} className="attention">
      {clear}
      <ul className="alerts">
        {rows.map((a) => {
          if (up(a)) return <li key={a.id} className="alert is-up"><div role="status">{t('{name} is running again.', { name: a.subject! })}</div></li>;
          const body = (
            <>
              <Led state={alertLed[a.level]} />
              <span className="alert-title">
                <WithSubject title={alertTitle(a)} subject={a.subject} />
              </span>
              {alertDetail(a) && <span className="alert-detail">{alertDetail(a)}</span>}
              {(a.stale || a.since) && <span className="alert-since">{alertAge(a, now)}</span>}
            </>
          );
          return (
            <li key={a.id} className={`alert alert-${a.level}`}>
              {a.href ? (
                isExternal(a.href) ? (
                  <a href={a.href} target="_blank" rel="noreferrer" aria-label={spoken(a, now)}>{body}</a>
                ) : (
                  <Link to={a.href} aria-label={spoken(a, now)}>{body}</Link>
                )
              ) : (
                <div>{body}</div>
              )}
              <AlertActions alert={a} onStarted={started} />
            </li>
          );
        })}
      </ul>
      <IgnoredDevices />
    </Section>
  );
}

export function Inbox({ now }: { now: number }) {
  const { state, data } = useSource<FastmailData>('fastmail');
  const { limit = 6 } = useWidget();
  if (!state) return null;
  // No address (the demo's "#"): the messages are text, not links that go nowhere.
  const webmail = data?.webUrl && data.webUrl !== '#' ? data.webUrl : undefined;
  return (
    <Section
      title="Inbox"
      className="inbox"
      count={data ? (data.unread ? t('{n} unread', { n: count(data.unread) }) : t('Nothing unread')) : undefined}
      action={data && webmail ? { label: 'Open Fastmail', href: webmail } : undefined}
      source={state}
    >
      {data?.messages.length ? (
        <ul className="mail">
          {data.messages.slice(0, limit).map((m) => (
            <li key={m.id} className={m.unread ? 'is-unread' : undefined}>
              {webmail ? (
                <a href={webmail} target="_blank" rel="noreferrer" title={m.preview}>
                  <span className="mail-from">{m.from}</span>
                  <span className="mail-subject">{m.subject}</span>
                  <Ago at={m.receivedAt} now={now} className="mail-time" />
                </a>
              ) : (
                <div title={m.preview}>
                  <span className="mail-from">{m.from}</span>
                  <span className="mail-subject">{m.subject}</span>
                  <Ago at={m.receivedAt} now={now} className="mail-time" />
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        !data && state.error ? null : <Empty>{data ? t('Nothing in the inbox.') : t('Waiting for {name}.', { name: 'Fastmail' })}</Empty>
      )}
    </Section>
  );
}

export function FeedsBrief({ now }: { now: number }) {
  const { state, data } = useSource<MinifluxData>('miniflux');
  const { limit = 6 } = useWidget();
  const fp = useStore().snap?.pages?.feeds;
  const feedHidden = (e: { feed: string; category: string }) => !!fp?.hideFeeds?.includes(e.feed) || !!fp?.hideCategories?.includes(e.category);
  if (!state) return null;
  return (
    <Section
      title="Reading"
      className="feeds-brief"
      count={data ? t('{n} unread', { n: count(data.unread) }) : undefined}
      action={data?.unread ? { label: 'Open Reading', to: '/reading' } : undefined}
      source={state}
    >
      {data?.entries.length ? (
        <ul className="feedlist">
          {data.entries
            .filter((e) => !feedHidden(e))
            .slice(0, limit)
            .map((e) => (
            <li key={e.id}>
              <Link to={`/reading?e=${e.id}`} title={e.title}>
                <span className="feed-title">{e.title}</span>
                <span className="feed-meta">
                  <span title={e.feed}>{e.feed}</span>
                  <Ago at={e.publishedAt} now={now} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        !data && state.error ? null : <Empty>{data ? t("You're caught up on feeds.") : t('Waiting for {name}.', { name: 'Miniflux' })}</Empty>
      )}
    </Section>
  );
}

/** What's playing and, unless the Downloads widget is on the board, what's downloading. */
export function NowPlaying({ downloads = true }: { downloads?: boolean }) {
  // Rows per server or client, so a busy evening doesn't push the board down.
  // Each heading already gives the full count.
  const { limit = 6, fitted } = useWidget();
  /** Fit took every row: each service is its heading and one line of titles. */
  const compact = limit === 0;
  /** Fit is saving room: a download client is its heading, which already gives the count and the speed. */
  const tight = compact || !!fitted;
  const { snap: nowSnap } = useStore();
  /** Audiobookshelf and Navidrome open in their app, as Plex and Jellyfin do, when it has an address. */
  const listenHref = (id: string) => {
    const h = nowSnap?.catalog.groups.flatMap((g) => g.services).find((x) => x.container === id || x.name.toLowerCase() === id)?.href;
    return h && isExternal(h) ? h : undefined;
  };
  const { servers, configured, states } = useMediaServers();
  const all = useDownloadClients();
  const clients = downloads ? all.clients : [];
  const anyClient = downloads && all.configured;
  const abs = useSource<ListeningData>('audiobookshelf');
  const navi = useSource<ListeningData>('navidrome');
  const listening = [
    { id: 'audiobookshelf', label: 'Audiobookshelf', data: abs.data },
    { id: 'navidrome', label: 'Navidrome', data: navi.data },
  ].filter((l) => l.data?.streams.length);
  if (!configured && !anyClient && !abs.state && !navi.state) return null;
  // Quiet servers share one line, and only while nothing plays anywhere:
  // with Plex busy, "nobody is watching Jellyfin" is noise.
  const watching = servers.filter((m) => m.data.streams.length);
  const idle = watching.length || listening.length ? [] : servers;
  const isQuiet = (d: (typeof clients)[number]) => !d.data.paused && !d.data.downloading && !d.data.errored.length;
  const quietClients = clients.filter(isQuiet);
  const seedingClients = quietClients.filter((d) => d.data.kind !== 'usenet' && d.data.seeding > 0);
  const idleClients = quietClients.filter((d) => !seedingClients.includes(d));
  const busyClients = clients.filter((d) => !isQuiet(d));

  return (
    <Section title="Right now" className="now" action={configured && !nowSnap?.household ? { label: 'Media', to: '/media' } : undefined}>
      <div className="now-grid">
      {idle.length > 0 && (
        <div className="now-block">
          <h3 className="now-idle">
            {tx('Nobody is watching {names}.', { names: <OneOf apps={idle} /> })}
          </h3>
        </div>
      )}
      {watching.map((m) => (
        <div className="now-block" key={m.id}>
          <h3>
            <AppLink container={m.container}>{tn(m.data.streams.length, '{n} stream on {name}', '{n} streams on {name}', { name: m.label })}</AppLink>
          </h3>
          {/* Folded: the titles in a line, each still opening its details. */}
          {compact && (
            <p className="now-foot now-compact">
              {m.data.streams.map((s, i) => (
                <Fragment key={`${s.user}:${s.title}:${i}`}>
                  {i > 0 && ', '}
                  <StreamRow compact stream={s} {...streamProps(m, s)} />
                </Fragment>
              ))}
            </p>
          )}
          {m.data.streams.slice(0, limit).map((s, i) => (
            <StreamRow key={`${s.user}:${s.title}:${i}`} stream={s} {...streamProps(m, s)} />
          ))}
          {/* Fit or a small limit cut the list: say so, and lead to the rest. */}
          {!compact && m.data.streams.length > limit && (
            <p className="now-foot now-more">
              <AppLink container={m.container}>{t('{n} more on {name}', { n: m.data.streams.length - limit, name: m.label })}</AppLink>
            </p>
          )}
        </div>
      ))}

      {listening.map((l) => (
        <div className="now-block" key={l.id}>
          <h3>
            <AppLink container={l.id}>{tn(l.data!.streams.length, '{n} person listening on {name}', '{n} people listening on {name}', { name: l.label })}</AppLink>
          </h3>
          {compact && (
            <p className="now-foot now-compact">
              {l.data!.streams.map((s, i) => (
                <Fragment key={`${s.user}:${s.title}:${i}`}>
                  {i > 0 && ', '}
                  <StreamRow compact stream={s} service={l.id === 'audiobookshelf' ? 'audiobookshelf' : 'navidrome'} label={l.label} href={listenHref(l.id)} />
                </Fragment>
              ))}
            </p>
          )}
          {l.data!.streams.slice(0, limit).map((s, i) => (
            <StreamRow key={`${s.user}:${s.title}:${i}`} stream={s} service={l.id === 'audiobookshelf' ? 'audiobookshelf' : 'navidrome'} label={l.label} href={listenHref(l.id)} />
          ))}
        </div>
      ))}

      {quietClients.length > 0 && (
        <div className="now-block">
          {idleClients.length > 0 && (
            <h3 className="now-idle">
              {tx('Nothing downloading in {names}.', { names: <OneOf apps={idleClients} /> })}
            </h3>
          )}
          {/* Seeding still uses the line, so its Pause stays; one line says both. */}
          {seedingClients.map((d) => (
            <p className="now-foot now-seed" key={d.id}>
              <span>
                {tx('{name} is seeding {n}', { name: <AppLink container={d.container}>{d.label}</AppLink>, n: d.data.seeding })}
                {[d.data.up ? t('uploading at {speed}', { speed: speed(d.data.up) }) : '', d.data.stalled ? t('{n} stalled', { n: d.data.stalled }) : '', t('nothing downloading')].filter(Boolean).map((x) => `, ${x}`).join('')}
              </span>
              <PauseButton client={d} />
            </p>
          ))}
        </div>
      )}
      {busyClients.map((d) => {
        return (
        <div className="now-block now-dl" key={d.id}>
          {/* The heading says what's happening; its Pause sits beside it, not inside it. */}
          <div className="now-head">
            <h3>
              {d.data.errored.length > 0 && <Led state="crit" />}
              <AppLink container={d.container}>
                {d.data.paused
                  ? t('{name} is paused', { name: d.label })
                  : d.data.downloading
                    ? t('Downloading {n} in {name} at {speed}', { n: d.data.downloading, name: d.label, speed: speed(d.data.down) })
                    : t('Nothing downloading in {name}', { name: d.label })}
              </AppLink>
            </h3>
            <PauseButton client={d} />
          </div>
          {!d.data.paused &&
            !tight &&
            d.data.active.slice(0, limit).map((a) => (
              <div className="stream" key={a.name}>
                <div className="stream-line">
                  {/* The title as Downloads says it, its picture size quiet beside it; the raw name on hover. */}
                  <span className="stream-title torrent-name" title={a.name}>
                    {breakable(releaseTitle(a.name))}
                    {releaseQuality(a.name) && <span className="dlp-q">{releaseQuality(a.name)}</span>}
                  </span>
                  <span className="stream-user">{a.speed ? eta(a.etaSec) || speed(a.speed) : t('Queued')}</span>
                </div>
                <Meter label={t('{name} download progress', { name: a.name })} value={a.progress * 100} level="ok" />
              </div>
            ))}
          {!tight && !d.data.paused && d.data.active.length > limit && (
            <p className="now-foot now-more">
              <AppLink container={d.container}>{t('{n} more in {name}', { n: d.data.active.length - limit, name: d.label })}</AppLink>
            </p>
          )}
          {!tight && d.data.kind !== 'usenet' && !d.data.paused && (
            <p className="now-foot">
              {[t('Seeding {n}', { n: d.data.seeding }), t('uploading at {speed}', { speed: speed(d.data.up) }), d.data.stalled ? t('{n} stalled', { n: d.data.stalled }) : ''].filter(Boolean).join(', ')}.
            </p>
          )}
          {d.data.errored.length > 0 && <p className="now-foot crit-text">{tn(d.data.errored.length, '{n} download failed: {names}', '{n} downloads failed: {names}', { names: d.data.errored.slice(0, 2).join(', ') })}</p>}
        </div>
        );
      })}
      </div>
      {/* A server that isn't answering is said, so "nobody is watching" isn't taken for it too. */}
      <Silent states={[...states, ...(downloads ? all.states : []), abs.state, navi.state]} />
    </Section>
  );
}

/** Merge Sonarr, Radarr and Trakt, preferring the *arr entry for duplicates. */
export function useReleases(): { items: ReleaseItem[]; any: boolean; all: ReleaseItem[]; /** The apps set up, answering or not. */ states: SourceState[] } {
  const page = useStore().snap?.pages?.upcoming;
  const sonarr = useSource<ArrData>('sonarr');
  const radarr = useSource<ArrData>('radarr');
  const trakt = useSource<TraktData>('trakt');
  // Sonarr and Radarr first: they know what's downloaded and have artwork.
  // Trakt fills in what they don't track, matched by TVDB/TMDB id or by title.
  const seen = new Set<string>();
  const items: ReleaseItem[] = [];
  for (const list of [sonarr.data?.upcoming, radarr.data?.upcoming, trakt.data?.upcoming]) {
    for (const it of list ?? []) {
      const keys = [it.key, ...(it.alt ?? [])];
      if (seen.has(it.key) || (it.source === 'trakt' && keys.some((k) => seen.has(k)))) continue;
      keys.forEach((k) => seen.add(k));
      items.push(it);
    }
  }
  items.sort((a, b) => Date.parse(a.when) - Date.parse(b.when));
  const hideSrc = new Set((page?.hideSources ?? []).map((x) => x.toLowerCase()));
  const hideShow = new Set(page?.hideShows ?? []);
  const shown = items.filter((it) => !hideSrc.has(it.source) && !hideShow.has(it.title));
  const states = [sonarr, radarr, trakt].flatMap((s) => (s.state ? [s.state] : []));
  return { items: shown, all: items, any: states.length > 0, states };
}

export function UpcomingBrief({ now }: { now: number }) {
  const { items, any, states } = useReleases();
  const { limit = 9, days = 7 } = useWidget();
  if (!any) return null;
  const week = items.filter((i) => {
    const off = dayOffset(i.when, now);
    return off >= 0 && off < days;
  });
  const byDay = new Map<string, ReleaseItem[]>();
  for (const it of groupDrops(week).slice(0, limit)) {
    const label = dayLabel(it.when, now);
    byDay.set(label, [...(byDay.get(label) ?? []), it]);
  }
  // The day as its row's first word: "Today" where the word is short, else
  // the weekday, with the date under it once the list runs past a week.
  const dayShort = (when: string) => {
    const off = dayOffset(when, now);
    const d = new Date(when);
    const today = t('Today');
    return (
      <>
        <span aria-hidden>{off === 0 && today.length <= 6 ? today : d.toLocaleDateString(locale(), { weekday: 'short' })}</span>
        {off >= 7 && <small aria-hidden>{d.getDate()}</small>}
      </>
    );
  };
  return (
    <Section title={days > 7 ? msg('Next two weeks') : msg('This week')} className="upcoming-brief" count={week.length ? tn(groupDrops(week).length, '{n} release', '{n} releases') : undefined} action={{ label: 'All upcoming', to: '/upcoming' }}>
      {byDay.size ? (
        <div className="agenda agenda-compact">
          {[...byDay].map(([day, list]) => (
            <div className="agenda-day" key={day}>
              <h3 aria-label={day}>{dayShort(list[0].when)}</h3>
              <ul>
                {list.map((it) => (
                  <ReleaseRow key={it.id} it={it} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        states.some((s) => s.data) && <Empty>{days > 7 ? t('Nothing out in the next two weeks.') : t('Nothing out in the next seven days.')}</Empty>
      )}
      <Silent states={states} />
    </Section>
  );
}

export function ReleaseRow({ it, art = false }: { it: ReleaseItem; art?: boolean }) {
  const { snap } = useStore();
  const [search, setSearch] = useState<'idle' | 'busy' | 'sent' | 'failed'>('idle');
  // Out and still missing: Sonarr or Radarr can go and look for it.
  const missing = !it.hasFile && it.searchId != null && it.source !== 'trakt' && Date.parse(it.when) <= Date.now();
  const time = it.kind === 'movie' || isDateOnly(it.when) ? '' : clock(it.when);
  const content = (
    <>
      {art && (
        <span className="rel-art">
          <Poster title={it.title} thumb={it.art} small />
        </span>
      )}
      <span className="rel-time">{time}</span>
      <span className="rel-main">
        <span className="rel-title">{it.title}</span>
        {it.subtitle && (
          <span className="rel-sub">
            <Episode text={it.subtitle} />
          </span>
        )}
      </span>
      <span className={`rel-src src-${it.source}`}>{it.hasFile ? t('Downloaded') : sourceName[it.source]}</span>
    </>
  );
  return (
    <li className={`rel ${it.hasFile ? 'has-file' : ''} ${art ? 'with-art' : ''} ${missing ? 'is-missing' : ''}`}>
      {it.url && it.url !== '#' ? (
        <a href={it.url} target="_blank" rel="noreferrer" aria-label={[it.title, episodeText(it.subtitle), time, it.hasFile ? t('Downloaded') : '', t('Open in {name}', { name: sourceName[it.source] })].filter(Boolean).join(', ')}>
          {content}
        </a>
      ) : (
        <div>{content}</div>
      )}
      {/* Sent: a plain, settled note in the same spot, said once to a screen reader. */}
      {missing && !snap?.readOnly && search === 'sent' && (
        <span className="rel-search rel-sent" role="status">
          {t('Search sent')}
        </span>
      )}
      {missing && !snap?.readOnly && search !== 'sent' && (
        <button
          type="button"
          className="text-button rel-search"
          disabled={search === 'busy'}
          title={t('Ask {name} to search for it now', { name: sourceName[it.source] })}
          aria-label={t('Search for {title}', { title: [it.title, episodeText(it.subtitle)].filter(Boolean).join(' ') })}
          onClick={async () => {
            setSearch('busy');
            setSearch((await sendOr(`/api/arr/${it.source}/search/${it.searchId}`, { act: true, ms: 30_000 })) ? 'failed' : 'sent');
          }}
        >
          {search === 'busy' ? t('Searching') : search === 'failed' ? t('Try again') : t('Search')}
        </button>
      )}
    </li>
  );
}

const sourceName = { sonarr: 'Sonarr', radarr: 'Radarr', trakt: 'Trakt' };

/** An alert as one spoken sentence: its parts sit side by side on screen, so a reader needs the pauses. */
function spoken(a: Alert, now: number): string {
  return [alertTitle(a), alertAge(a, now), alertDetail(a) ?? ''].filter(Boolean).join('. ');
}

/** An alert wears the status light: red down, amber trouble, a dark socket for a note. */
const alertLed = { critical: 'crit', warn: 'warn', info: 'idle' } as const;

const changeText: Record<ChangeEvent['kind'], string> = {
  'container.stopped': msg('stopped'),
  'container.started': msg('started'),
  'container.restarted': msg('restarted'),
  'container.unhealthy': msg('started failing its health check'),
  'container.recovered': msg('recovered'),
  'container.action': msg('was sent a command'),
};

/** What someone did on purpose, as opposed to Docker or a crash. */
const actionText: Record<string, string> = {
  restart: msg('restarted by hand'),
  stop: msg('stopped by hand'),
  start: msg('started by hand'),
  update: msg('updated by hand'),
  rollback: msg('rolled back by hand'),
  'auto-rollback': msg('rolled back on its own after a failed update'),
};

/** One row per container and happening: the same thing again folds into it, counted, at its newest time. */
export function foldChanges(changes: ChangeEvent[]): { c: ChangeEvent; text: string; times: number }[] {
  const rows: { c: ChangeEvent; text: string; times: number }[] = [];
  for (const c of changes) {
    const text = c.kind === 'container.action' ? (actionText[c.detail ?? ''] ?? changeText[c.kind]) : c.kind === 'container.restarted' && c.detail === 'updated' ? msg('updated') : changeText[c.kind];
    const same = rows.find((r) => r.c.subject === c.subject && r.text === text);
    if (same) same.times++;
    else rows.push({ c, text, times: 1 });
  }
  return rows;
}

export function Changes({ changes, now }: { changes: ChangeEvent[]; now: number }) {
  const { snap } = useStore();
  const { data: ab } = useSource<AutobrrData>('autobrr');
  const { limit = 6 } = useWidget();
  // A stop stays red only while it's still unexplained: not running again,
  // not a job that runs on a schedule, not stopped on purpose from here.
  const over = (name: string) => {
    const ctr = containerMap(snap).get(name);
    return !ctr || ctrState(ctr) !== 'down';
  };
  const open = (c: ChangeEvent) => c.kind === 'container.stopped' && !over(c.subject);
  // A short list keeps every stop that is still unexplained, then Autobrr's
  // grabs (half the list at most), then the newest of the rest, in the order
  // they happened: trouble is the last thing a trimmed list drops.
  const folded = foldChanges(changes);
  const must = folded.filter((x) => open(x.c)).slice(0, limit);
  const others = folded.length > must.length;
  const grabs = grabRows(ab, now, Math.min(GRAB_ROWS, limit - must.length, others ? (limit > 1 ? Math.ceil(limit / 2) : 0) : limit));
  const rest = folded.filter((x) => !must.includes(x)).slice(0, Math.max(0, limit - must.length - grabs.length));
  const kept = folded.filter((x) => must.includes(x) || rest.includes(x));
  if (!kept.length && !grabs.length) return null;
  // Newest first; the count of further grabs stays under the grab it follows.
  const rows = [...kept.map((x) => ({ kind: 'ctr' as const, at: x.c.at, x })), ...grabs].sort((a, b) => b.at - a.at || (a.kind === 'more' ? 1 : 0) - (b.kind === 'more' ? 1 : 0));
  const releases = ab ? `${ab.webUrl.replace(/\/$/, '')}/releases` : '';
  // A list Fit cut to its stops has no row for Autobrr: the header counts its grabs instead, and keeps the card's height.
  const hidden = grabs.length ? { n: 0, plus: false } : grabTotal(ab, now);
  const count = hidden.n ? `${t('last 48 hours')} · ${t('{n} from Autobrr', { n: hidden.plus ? `${hidden.n}+` : hidden.n })}` : t('last 48 hours');
  return (
    <Section title="Changes" className="changes-sec" count={count} action={{ label: 'Logs', to: '/logs' }}>
      <ul className="changes">
        {rows.map((r) =>
          r.kind === 'ctr' ? (
            <li key={r.x.c.id} className={`change change-${r.x.c.kind.split('.')[1]} ${r.x.c.kind === 'container.stopped' && over(r.x.c.subject) ? 'is-over' : ''}`}>
              <Link to={`/c/${r.x.c.subject}`}>
                <span className="change-text">
                  <Ident>{r.x.c.subject}</Ident> {containerDid(r.x.text)}
                  {r.x.times > 1 && <span className="change-times"> {tn(r.x.times, '{n} time', '{n} times')}</span>}
                </span>
                <Ago at={r.x.c.at} now={now} />
              </Link>
            </li>
          ) : r.kind === 'grab' ? (
            <li key={`grab-${r.push.id}`} className="change change-grab">
              <a href={releases} target="_blank" rel="noreferrer">
                <span className="change-text">{tx('Autobrr grabbed {release}', { release: <span title={r.push.name}>{releaseTitle(r.push.name)}</span> })}</span>
                <Ago at={r.at} now={now} />
              </a>
            </li>
          ) : (
            <li key="grab-more" className="change change-grab">
              <a href={releases} target="_blank" rel="noreferrer">
                <span className="change-text">
                  {r.all
                    ? tn(r.n, 'Autobrr grabbed {n} release', 'Autobrr grabbed {n} releases', r.plus ? { n: `${r.n}+` } : undefined)
                    : tn(r.n, 'and {n} more grab', 'and {n} more grabs', r.plus ? { n: `${r.n}+` } : undefined)}
                </span>
              </a>
            </li>
          ),
        )}
      </ul>
    </Section>
  );
}

/**
 * On a wide screen a shelf shows exactly the posters that fit one row, so it
 * never scrolls or cuts the last one in half; the widget's limit caps it. A
 * shelf with fewer than a row keeps its posters at their own size. On a phone
 * it's a shelf to swipe, up to the limit.
 */
function useShelf(items: MergedItem[], limit: number) {
  const [fit, setFit] = useState<number | null>(null);
  const shelf = useRef<HTMLDivElement>(null);
  const hasItems = items.length > 0;
  useEffect(() => {
    const el = shelf.current;
    if (!el) return;
    const measure = () => {
      // Layout width: the same under page zoom, and under the gallery's scaled-down previews.
      const w = el.offsetWidth;
      // A poster column and its gap, as the stylesheet sets them.
      const col = parseFloat(getComputedStyle(el.querySelector('.posters') ?? el).getPropertyValue('--poster-w')) || 138;
      setFit(window.innerWidth > 760 ? Math.max(1, Math.floor((w + 20) / (col + 20))) : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasItems]);
  const shown = items.slice(0, fit ? Math.min(fit, limit) : limit);
  return { shelf, shown, fit: !!fit && shown.length === fit };
}

/** Newest first, one copy of each. */
export function RecentlyAdded({ now }: { now: number }) {
  const { servers, configured, states } = useMediaServers();
  const { limit = 24 } = useWidget();
  const items = mergeRecent(servers);
  const { shelf, shown, fit } = useShelf(items, limit);
  if (!configured) return null;
  const title = servers.length === 1 ? t('Recently added to {name}', { name: servers[0].label }) : msg('Recently added');
  return (
    <Section title={title} className="recent">
      {items.length > 0 ? (
        <div ref={shelf} className="shelf-measure">
          <PosterShelf items={shown} now={now} showServer={servers.length > 1} fit={fit} />
        </div>
      ) : (
        servers.length > 0 && <Empty>{t('Nothing added lately.')}</Empty>
      )}
      <Silent states={states} />
    </Section>
  );
}

/** Jellyfin and Emby: the next episode of each show you're watching. */
export function NextUp() {
  const { servers, states } = useMediaServers();
  const { limit = 12 } = useWidget();
  const all = servers.flatMap((server) => ('nextUp' in server.data ? server.data.nextUp.map((r) => ({ ...r, server })) : []));
  // Jellyfin and Emby on one library suggest the same episode: show it once.
  const items = all.filter((r, i) => !all.slice(0, i).some((o) => sameRelease(o, r)));
  const { shelf, shown, fit } = useShelf(items, limit);
  // Plex keeps no such list; only Jellyfin and Emby do.
  const kept = states.filter((s) => s.id !== 'tautulli');
  if (!kept.length) return null;
  return (
    <Section title="Next up" className="recent">
      {items.length > 0 ? (
        <div ref={shelf} className="shelf-measure">
          <PosterShelf items={shown} showServer={servers.length > 1} fit={fit} />
        </div>
      ) : (
        kept.some((s) => s.data) && <Empty>{t('No next episodes. Start a show and its next one waits here.')}</Empty>
      )}
      <Silent states={kept} />
    </Section>
  );
}

function PosterShelf({ items, now, showServer, fit }: { items: MergedItem[]; now?: number; showServer: boolean; fit?: boolean }) {
  const { preview } = useWidget();
  const { snap } = useStore();
  // The demo's apps have no address: its posters open the title on TMDB, as its release rows do.
  const hrefOf = (r: MergedItem) => itemHref(r.server, r.id) ?? (snap?.demo ? `https://www.themoviedb.org/search?query=${encodeURIComponent(r.title)}` : undefined);
  // A poster with nowhere to go is a picture, not a dead link; the shelf says once how to make them open.
  const nowhere = [...new Set(items.filter((r) => !hrefOf(r)).map((r) => r.server.label))];
  return (
    <>
      <ul className={`posters ${fit ? 'is-fit' : ''}`}>
        {items.map((r) => {
          const href = hrefOf(r);
          const inner = (
            <>
              <Poster title={r.title} thumb={r.thumb} />
              <span className="poster-title">{r.title}</span>
              <span className="poster-sub">
                {r.subtitle && (
                  <span className="poster-ep">
                    <Episode text={r.subtitle} />
                  </span>
                )}
                {now !== undefined && <Ago at={r.addedAt} now={now} />}
                {showServer && <span className="poster-src">{(r.servers ?? [r.server]).map((s) => s.label).join(' + ')}</span>}
              </span>
            </>
          );
          return (
            <li key={`${r.server.id}:${r.id}:${r.subtitle ?? ''}`}>
              {href ? (
                <a className="poster-link" href={href} target="_blank" rel="noreferrer" title={t('Open in {name}', { name: r.server.label })}>
                  {inner}
                </a>
              ) : (
                <div className="poster-link is-plain">{inner}</div>
              )}
            </li>
          );
        })}
      </ul>
      {nowhere.length > 0 && !preview && (
        <p className="settings-note poster-hint">
          {tx('Give {names} an address in {link} and these open there.', { names: new Intl.ListFormat(locale()).format(nowhere), link: <Link to="/apps">{t('Edit apps')}</Link> })}
        </p>
      )}
    </>
  );
}

/**
 * A season dropped at once becomes one row: "Season 2, episodes 1 to 8".
 * Only episodes of one show and season, on one day, from one source.
 */
export function groupDrops(list: ReleaseItem[]): ReleaseItem[] {
  const ep = (it: ReleaseItem) => /^S(\d+)E(\d+)/.exec(it.subtitle ?? '');
  const day = (it: ReleaseItem) => new Date(it.when).toDateString();
  // Collect each show-season-day-source run first, wherever its episodes sit
  // in the list, then write one row per run at its first episode's place.
  const runs = new Map<string, { first: ReleaseItem; eps: number[]; season: number }>();
  const out: (ReleaseItem | string)[] = [];
  for (const it of list) {
    const m = ep(it);
    if (it.kind !== 'episode' || !m) {
      out.push(it);
      continue;
    }
    const key = [it.title, it.source, m[1], day(it)].join('|');
    const run = runs.get(key);
    if (run) run.eps.push(Number(m[2]));
    else {
      runs.set(key, { first: it, eps: [Number(m[2])], season: Number(m[1]) });
      out.push(key);
    }
  }
  return out.map((x) => {
    if (typeof x !== 'string') return x;
    const r = runs.get(x)!;
    if (r.eps.length === 1) return r.first;
    const lo = Math.min(...r.eps);
    const hi = Math.max(...r.eps);
    return { ...r.first, subtitle: t('Season {n}, episodes {from} to {to}', { n: r.season, from: lo, to: hi }) };
  });
}

/** A link to an app's container page, or plain text when no container here runs it. */
function AppLink({ container, children }: { container?: string; children: ReactNode }) {
  return container ? <Link to={`/c/${container}`}>{children}</Link> : <>{children}</>;
}

/** "Plex or Jellyfin", each name leading to its container, joined as the language joins them. */
function OneOf({ apps }: { apps: { id: string; label: string; container?: string }[] }) {
  let i = 0;
  return (
    <>
      {new Intl.ListFormat(locale(), { type: 'disjunction' }).formatToParts(apps.map((a) => a.label)).map((p, k) => {
        if (p.type === 'literal') return p.value;
        const a = apps[i++];
        return (
          <AppLink key={k} container={a.container}>
            {a.label}
          </AppLink>
        );
      })}
    </>
  );
}
