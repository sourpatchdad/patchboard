// The sky as a fine line drawing: one stroke weight, round ends, no fill, the
// way an almanac or a paper forecast draws it. Every cloud is the same cloud,
// so the set reads as one hand. Home's header and e-ink show it; elsewhere the
// words already say the weather.

type Kind = 'clear' | 'night' | 'partly' | 'cloud' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'storm';

/** Which drawing a weather code gets (WMO codes, as Open-Meteo sends them). */
export function skyKind(code: number, day = true): Kind {
  if (code <= 1) return day ? 'clear' : 'night';
  if (code === 2) return 'partly';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'storm';
  return 'cloud';
}

const CLOUD = 'M7.2 18.5h9.6a3.7 3.7 0 0 0 .7-7.33 5.6 5.6 0 0 0-10.7-1.2 4.3 4.3 0 0 0 .4 8.53z';
/** The same cloud a little higher, with room under it for what falls. */
const HIGH = 'M7.2 14.5h9.6a3.7 3.7 0 0 0 .7-7.33A5.6 5.6 0 0 0 6.8 5.97a4.3 4.3 0 0 0 .4 8.53z';
/** The same cloud lower and to the right, with the sun or moon behind its shoulder. */
const LOW = 'M9.4 20h8a3.1 3.1 0 0 0 .6-6.14 4.7 4.7 0 0 0-9-1 3.6 3.6 0 0 0 .4 7.14z';
const MOON = 'M19.6 14.3A8 8 0 0 1 9.7 4.4a8 8 0 1 0 9.9 9.9z';

const ART: Record<Kind | 'partly-night', string[]> = {
  clear: ['M16.2 12a4.2 4.2 0 1 1-8.4 0 4.2 4.2 0 0 1 8.4 0z', 'M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M5.5 18.5l1.4-1.4M17.1 6.9l1.4-1.4'],
  night: [MOON],
  partly: [LOW, 'M5.3 11.7a4 4 0 0 1 6.5-4.2M8.8 2.2v1.6M2 9h1.6M4 4.2l1.1 1.1M13.6 4.2l-1.1 1.1'],
  'partly-night': [LOW, 'M6.1 13.2A5.4 5.4 0 0 1 8.6 3.6a5.4 5.4 0 0 0 4.2 5'],
  cloud: [CLOUD],
  fog: ['M7.2 13h9.6a3.6 3.6 0 0 0 .7-7.13A5.5 5.5 0 0 0 7 4.7 4.2 4.2 0 0 0 7.2 13z', 'M5 16.8h14M7.5 20.4h9'],
  drizzle: [HIGH, 'M9 18v1.4M15 18v1.4M12 20v1.4'],
  rain: [HIGH, 'M8.6 17.6l-1 3.4M12.6 17.6l-1 3.4M16.6 17.6l-1 3.4'],
  snow: [HIGH, 'M8 18.4h.01M12 18.4h.01M16 18.4h.01M10 21.2h.01M14 21.2h.01'],
  storm: [HIGH, 'M12.9 12l-2.7 4.6h3.6L11.1 21'],
};

export function SkyIcon({ code, day = true }: { code: number; day?: boolean }) {
  const kind = skyKind(code, day);
  return (
    <svg className="sky-icon" viewBox="0 0 24 24" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ART[kind === 'partly' && !day ? 'partly-night' : kind].map((d) => <path key={d} d={d} />)}
    </svg>
  );
}
