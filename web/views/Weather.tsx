// Where the masthead's weather leads: active alerts first, then right now,
// the next 24 hours as one temperature curve that fits the screen, and the
// week as temperature ranges on one shared scale so warm and cold days
// compare at a glance.

import { hoursMinutes } from '../../shared/duration.ts';
import { SkyIcon } from '../components/SkyIcon.tsx';
import { Link } from 'react-router-dom';
import type { WeatherData, WeatherHour } from '../../shared/types.ts';
import type { TempUnit } from '../lib/appearance.ts';
import { Empty, Led, Section } from '../components/ui.tsx';
import { useAppearance } from '../lib/appearance.ts';
import { t, tc } from '../lib/i18n.ts';
import { Behind, PageHead } from '../components/PageHead.tsx';
import { PageSkeleton, Unanswered } from '../components/PageSkeleton.tsx';
import { agoLong, deg, weatherText } from '../lib/format.ts';
import { useNow, useSource, useStore } from '../lib/store.tsx';
import { locale } from '../lib/region.ts';

const clockOf = (iso: string | undefined, h24: boolean) =>
  iso ? new Date(iso).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit', hour12: !h24 }) : '';

export function Weather() {
  const { state, data: w } = useSource<WeatherData>('weather');
  const { snap } = useStore();
  const { temp: unit, clock24 } = useAppearance();
  const now = useNow(60_000);
  if (!snap) return <PageSkeleton className="weather-page" title={t('Weather')} about />;
  if (!state) {
    return (
      <div className="page weather-page">
        <PageHead title={t('Weather')} />
        <Empty>
          {t('No forecast yet.')} <Link to="/settings?tab=connections&setup=weather">{t('Set your location')}</Link>
        </Empty>
      </div>
    );
  }
  if (!w) return <Unanswered className="weather-page" title={t('Weather')} sources={['weather']} about />;
  const imperial = unit !== 'c';
  const speed = (kmh?: number) => (kmh == null ? '' : imperial ? `${Math.round(kmh * 0.621)} mph` : `${kmh} km/h`);
  const today = w.days[0];
  const daylight = today?.sunrise && today?.sunset ? (Date.parse(today.sunset) - Date.parse(today.sunrise)) / 60_000 : 0;
  const lo = Math.min(...w.days.map((d) => d.low));
  const hi = Math.max(...w.days.map((d) => d.high));
  const pos = (c: number) => ((c - lo) / Math.max(1, hi - lo)) * 100;
  const hours = w.hours ?? [];
  const sun = today?.sunrise && today?.sunset ? tc('{from} to {to}', 'sunrise and sunset', { from: clockOf(today.sunrise, clock24), to: clockOf(today.sunset, clock24) }) : '';

  return (
    <div className="page weather-page">
      <PageHead title={t('Weather')} about={w.label} />
      <Behind sources={['weather']} />

      {(w.alerts ?? []).map((a) => (
        <div className={`weather-alert sev-${a.severity.toLowerCase()}`} key={a.headline}>
          <Led state={/extreme|severe/i.test(a.severity) ? 'crit' : 'warn'} />
          <strong>{a.event}</strong>
          {/* Services often start the headline with the event's own name: say it once. */}
          <span>{withoutEvent(a.headline ?? '', a.event)}</span>
          {a.until && !/\buntil\b/i.test(a.headline ?? '') && <time>{t('until {time}', { time: new Date(a.until).toLocaleString(locale(), { weekday: 'short', hour: 'numeric', minute: '2-digit' }) })}</time>}
        </div>
      ))}

      <section className="weather-now">
        <div className="weather-now-main">
          <span className="weather-big">{deg(w.tempNow, unit)}°</span>
          <span className="weather-cond">
            <span>
              <SkyIcon code={w.codeNow} day={w.isDay !== false} />
              {weatherText(w.codeNow)}
            </span>
            <small>
              {w.feelsNow != null && `${t('Feels like {n}°.', { n: deg(w.feelsNow, unit) })} `}
              {today && t('High {high}°, low {low}°', { high: deg(today.high, unit), low: deg(today.low, unit) })}
              {today && today.precipPct >= 20 ? `, ${t('{pct}% chance of rain', { pct: today.precipPct })}` : ''}
            </small>
          </span>
        </div>
        <dl className="weather-facts">
          {w.windNow != null && (
            <div>
              <dt>{t('Wind')}</dt>
              <dd>{speed(w.windNow)}</dd>
            </div>
          )}
          {w.humidityNow != null && (
            <div>
              <dt>{t('Humidity')}</dt>
              <dd>{w.humidityNow}%</dd>
            </div>
          )}
          {today?.uvMax != null && (
            <div>
              <dt>{t('UV today')}</dt>
              <dd>
                {today.uvMax}
                <small> {today.uvMax >= 8 ? t('very high') : today.uvMax >= 6 ? t('high') : today.uvMax >= 3 ? t('moderate') : t('low')}</small>
              </dd>
            </div>
          )}
          {sun && (
            <div className="fact-sun">
              <dt>{t('Sun')}</dt>
              <dd>
                {sun}
                {daylight > 0 && (
                  <small>
                    {' '}
                    {t('{time} of light', { time: `${hoursMinutes(daylight).h}h ${hoursMinutes(daylight).m}m` })}
                  </small>
                )}
              </dd>
            </div>
          )}
        </dl>
      </section>

      {hours.length > 1 && (
        <Section title="Next 24 hours">
          <HoursCurve hours={hours} unit={unit} clock24={clock24} />
        </Section>
      )}

      <Section title="This week">
        <ul className="week">
          {w.days.map((d, i) => (
            <li key={d.date}>
              {/* The whole name where there is room, three letters on a phone. */}
              <span className="week-day">
                <span className="week-long">{i === 0 ? t('Today') : new Date(`${d.date}T12:00:00`).toLocaleDateString(locale(), { weekday: 'long' })}</span>
                <span className="week-short">{i === 0 ? t('Today') : new Date(`${d.date}T12:00:00`).toLocaleDateString(locale(), { weekday: 'short' })}</span>
              </span>
              <span className="week-cond" title={weatherText(d.code)}>
                <SkyIcon code={d.code} />
                <span>{weatherText(d.code)}</span>
              </span>
              <span className="week-rain">{d.precipPct >= 20 ? `${d.precipPct}%` : ''}</span>
              <span className="week-lo">{deg(d.low, unit)}°</span>
              <span className="week-range" aria-hidden>
                <i style={{ left: `${pos(d.low)}%`, right: `${100 - pos(d.high)}%` }} />
                {i === 0 && <b style={{ left: `${pos(w.tempNow)}%` }} />}
              </span>
              <span className="week-hi">{deg(d.high, unit)}°</span>
              <span className="week-extra">
                {[d.windMax != null && t('wind to {speed}', { speed: speed(d.windMax) }), d.uvMax != null && `UV ${d.uvMax}`].filter(Boolean).join(', ')}
              </span>
            </li>
          ))}
        </ul>
        <p className="settings-note">
          {t('Updated {ago} from Open-Meteo and the National Weather Service.', { ago: agoLong(state.updatedAt ?? now, now) })}
        </p>
      </Section>
    </div>
  );
}

/**
 * The next 24 hours as one line: the temperature rises and falls across the
 * width of the page, named every few hours, with nothing to scroll. Rain
 * stands under the line as bars, and only on a day that has some.
 */
function HoursCurve({ hours, unit, clock24 }: { hours: WeatherHour[]; unit: TempUnit; clock24: boolean }) {
  const lo = Math.min(...hours.map((h) => h.temp));
  const hi = Math.max(...hours.map((h) => h.temp));
  const x = (i: number) => (i / (hours.length - 1)) * 100;
  const y = (c: number) => (1 - (c - lo) / Math.max(1, hi - lo)) * 100;
  const wet = hours.some((h) => h.precipPct >= 20);
  const peak = hours.reduce((m, h, i) => (h.precipPct > hours[m].precipPct ? i : m), 0);
  // Every hour is a mark; the stylesheet shows each second one, or each third on a phone.
  const step = (i: number) => `${i % 2 === 0 ? ' by-2' : ''}${i % 3 === 0 ? ' by-3' : ''}`;
  const hour = (h: WeatherHour, i: number) =>
    i === 0 ? tc('Now', 'first hour of a forecast') : new Date(h.time).toLocaleTimeString(locale(), { hour: 'numeric', hour12: !clock24 }).replace(/\s?([AP])M/i, (_m, a: string) => a.toLowerCase());
  return (
    <div className="curve" role="img" aria-label={t('Temperature over the next {n} hours, from {low}° to {high}°', { n: hours.length, low: deg(lo, unit), high: deg(hi, unit) })}>
      <div className="curve-plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <path d={hours.map((h, i) => `${i ? 'L' : 'M'}${x(i).toFixed(2)} ${y(h.temp).toFixed(2)}`).join(' ')} vectorEffect="non-scaling-stroke" />
        </svg>
        {hours.map((h, i) => (
          <span key={h.time} className={`curve-mark${step(i)}`} style={{ left: `${x(i)}%`, top: `${y(h.temp)}%` }} title={`${hour(h, i)}: ${weatherText(h.code)}, ${t('{pct}% chance of rain', { pct: h.precipPct })}`}>
            {deg(h.temp, unit)}°
          </span>
        ))}
      </div>
      {wet && (
        <div className="curve-rain">
          {hours.map((h, i) => (
            <i key={h.time} style={{ left: `${x(i)}%`, height: `${h.precipPct}%` }} />
          ))}
          {/* The wettest hour is the one figure: it gives the bars their scale. */}
          <b style={{ left: `${x(peak)}%`, bottom: `${hours[peak].precipPct}%` }}>{hours[peak].precipPct}%</b>
        </div>
      )}
      <div className="curve-times">
        {hours.map((h, i) => (
          <time key={h.time} className={step(i).trim()} style={{ left: `${x(i)}%` }}>
            {hour(h, i)}
          </time>
        ))}
      </div>
    </div>
  );
}

/** "Wind Advisory until Tuesday" under a "Wind Advisory" label reads "Until Tuesday". */
function withoutEvent(headline: string, event: string): string {
  if (!event || !headline.toLowerCase().startsWith(event.toLowerCase())) return headline;
  const rest = headline.slice(event.length).replace(/^[\s,:.-]+/, '');
  return rest ? rest[0].toUpperCase() + rest.slice(1) : headline;
}
