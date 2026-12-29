// The day in Home's header: the clock and the weather, side by side. Either
// stands alone when the other is off. The weather opens the forecast; the
// clock opens nothing, so it isn't part of that link.

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { WeatherData } from '../../shared/types.ts';
import { deg, weatherText } from '../lib/format.ts';
import { t, tc } from '../lib/i18n.ts';
import { locale } from '../lib/region.ts';
import { useChartTip } from './ChartTip.tsx';
import { Go } from './HeaderServer.tsx';
import { SkyIcon } from './SkyIcon.tsx';

type Unit = 'f' | 'c' | 'both';

export function HeaderDay({ now, clock, weather, view, clock24, unit }: { now: number; clock: boolean; weather: WeatherData | null; view: 'current' | 'summary' | 'hourly'; clock24: boolean; unit: Unit }) {
  const d = new Date(now);
  // The time and its AM or PM apart, in whatever words the region uses for them.
  const parts = new Intl.DateTimeFormat(locale(), { hour: clock24 ? '2-digit' : 'numeric', minute: '2-digit', hour12: !clock24 }).formatToParts(d);
  const time = parts.filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim();
  const meridiem = parts.find((p) => p.type === 'dayPeriod')?.value;
  const day = weather?.days[0];
  const range = day && { low: deg(day.low, unit), high: deg(day.high, unit) };
  const alert = weather?.alerts?.[0];
  const others = (weather?.alerts?.length ?? 0) - 1;
  const more = weather && view !== 'current' ? (view === 'hourly' ? (weather.hours?.length ?? 0) > 1 && <Hourly weather={weather} clock24={clock24} unit={unit} /> : <NextDays weather={weather} unit={unit} />) : null;
  return (
    <div className={`hs-day${clock ? '' : ' no-clock'}${weather ? '' : ' no-weather'}${alert ? ' has-alert' : ''}`}>
      {clock && (
        <span className="hs-clock">
          <span className="hs-big"><b>{time}</b>{meridiem && <small>{meridiem}</small>}</span>
          <span className="hs-sub">
            <span className="hs-long">{d.toLocaleDateString(locale(), { weekday: 'long', month: 'short', day: 'numeric' })}</span>
            {/* A phone puts an alert on the date's line, and the short date leaves it room. */}
            <span className="hs-short">{d.toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' })}</span>
          </span>
        </span>
      )}
      {weather && (
        <Link to="/weather" className="hs-weather" title={t('{place}: the hourly forecast and weather alerts', { place: weather.label })}>
          <span className="hs-big"><SkyIcon code={weather.codeNow} day={weather.isDay !== false} /><b>{deg(weather.tempNow, unit)}°</b><Go /></span>
          <span className="sr-only">, </span>
          <span className="hs-sub">
            {weatherText(weather.codeNow)}
            {range && <span className="hs-range"><span aria-hidden> · {t('H {high}° L {low}°', range)}</span><span className="sr-only">, {t('Today {low}° to {high}°', range)}</span></span>}
          </span>
          {alert && <span className="hs-alert"><span className="sr-only">, </span>{alert.event}{others > 0 ? ` +${others}` : ''}</span>}
        </Link>
      )}
      {more && <span className="hs-more-weather">{more}</span>}
      {weather && view === 'current' && <Hours weather={weather} clock24={clock24} unit={unit} />}
    </div>
  );
}

/** A phone's header only: the day ahead, a figure every three hours. */
function Hours({ weather, clock24, unit }: { weather: WeatherData; clock24: boolean; unit: Unit }) {
  const hours = weather.hours ?? [];
  if (hours.length <= 15) return null;
  return (
    <ol className="hs-hours" aria-label={t('Next 24 hours')}>
      {[0, 3, 6, 9, 12, 15].map((i) => hours[i]).map((h, i) => (
        <li key={h.time}>
          <span>{i === 0 ? tc('Now', 'first hour of a forecast') : new Date(h.time).toLocaleTimeString(locale(), { hour: 'numeric', hour12: !clock24 }).replace(/\s?([AP])M/i, (_m, a: string) => a.toLowerCase())}</span>
          <b>{deg(h.temp, unit)}°</b>
        </li>
      ))}
    </ol>
  );
}

function NextDays({ weather, unit }: { weather: WeatherData; unit: Unit }): ReactNode {
  return (
    <ol className="header-forecast" aria-label={t('Next three days')}>
      {weather.days.slice(1, 4).map((w) => (
        <li key={w.date}>
          <span>{new Date(`${w.date}T12:00:00`).toLocaleDateString(locale(), { weekday: 'short' })}</span>
          <strong>{deg(w.high, unit)}°</strong>
          <span>{weatherText(w.code)}</span>
        </li>
      ))}
    </ol>
  );
}

/** The next twelve hours: temperature above the chance-of-rain bars. */
function Hourly({ weather, clock24, unit }: { weather: WeatherData; clock24: boolean; unit: Unit }) {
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
