// The sky as a fine line drawing, for e-ink: one stroke weight, no fill, the
// way an almanac or a paper forecast draws it. Other screens don't show it;
// the words already say the weather there.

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

const CLOUD = 'M7 18h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.1 11.2 3.5 3.5 0 0 0 7 18z';
// The same cloud, higher, with room under it for what falls.
const HIGH = 'M7 14.5h10a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.1 7.7 3.5 3.5 0 0 0 7 14.5z';

const ART: Record<Kind, React.ReactNode> = {
  clear: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" />
    </>
  ),
  night: <path d="M20 14.2A8 8 0 1 1 9.8 4a6.4 6.4 0 0 0 10.2 10.2z" />,
  partly: (
    <>
      <path d="M9.2 8.1a4 4 0 0 1 7.3 2.1M12.5 2.5v1.6M6.6 4.6l1.1 1.2M18.4 4.6l-1.1 1.2M20.5 9.5h-1.6" />
      <path d="M6.5 20h10a3.6 3.6 0 0 0 .5-7.17A5.4 5.4 0 0 0 5.7 13.9 3.1 3.1 0 0 0 6.5 20z" />
    </>
  ),
  cloud: <path d={CLOUD} />,
  fog: <path d="M4 8h16M6.5 12h11M4 16h16M8 20h8" />,
  drizzle: (
    <>
      <path d={HIGH} />
      <path d="M9 18v1.6M15 18v1.6M12 20v1.6" />
    </>
  ),
  rain: (
    <>
      <path d={HIGH} />
      <path d="M8.5 17.5l-1.2 3.5M12.5 17.5l-1.2 3.5M16.5 17.5l-1.2 3.5" />
    </>
  ),
  snow: (
    <>
      <path d={HIGH} />
      <path d="M8 19h.01M12 18h.01M16 19h.01M10 21.5h.01M14 21.5h.01" />
    </>
  ),
  storm: (
    <>
      <path d={HIGH} />
      <path d="M12.8 16.5l-2.3 3h3l-2.3 3" />
    </>
  ),
};

export function SkyIcon({ code, day = true }: { code: number; day?: boolean }) {
  return (
    <svg className="sky-icon" viewBox="0 0 24 24" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ART[skyKind(code, day)]}
    </svg>
  );
}
