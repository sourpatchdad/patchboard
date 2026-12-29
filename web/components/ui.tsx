import { useContext } from 'react';
import { inkFor, readInk } from '../lib/ink.ts';
import { WidgetCtx } from '../board/widget-context.ts';
import { Fragment, type ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import type { SourceState } from '../../shared/types.ts';
import { INTEGRATIONS } from '../../shared/integrations.ts';
import { ago, agoLong } from '../lib/format.ts';
import { useStore } from '../lib/store.tsx';
import { iconUrl } from '../lib/services.ts';
import { msg, t } from '../lib/i18n.ts';

export function Section(props: {
  title: string;
  count?: ReactNode;
  action?: { label: string; to?: string; href?: string; onClick?: () => void };
  source?: SourceState;
  className?: string;
  /** The page is already called this: the heading is there for a screen reader, and only the count shows. */
  named?: boolean;
  /** An anchor, so a link elsewhere can land on this section. */
  id?: string;
  children: ReactNode;
}) {
  const { count, action, source, className, children, id } = props;
  // Inside a Home widget, the widget's own name (if someone renamed it) wins.
  const widget = useContext(WidgetCtx);
  const title = widget?.title || t(props.title);
  const { live, dropped, failed, snap } = useStore();
  // On the board every widget wears a light: its integration's health, or,
  // for one built from several, whether Patchboard itself is live.
  const led: { state: LedState; label: string } | null = source
    ? { state: source.ok ? 'ok' : source.updatedAt ? 'warn' : 'crit', label: INTEGRATIONS.find((i) => i.id === source.id)?.name ?? source.label }
    : widget
      ? // Not opened yet is not trouble: the page's first second would flash a light on every card.
        { state: live ? 'ok' : failed ? 'crit' : dropped ? 'warn' : 'ok', label: 'Patchboard' }
      : null;
  return (
    <section className={`section ${className ?? ''}`} id={id}>
      <header className={props.named && count == null ? 'sr-only' : 'section-head'}>
        {/* A light only when it says something: a healthy widget wears none. */}
        {led && led.state !== 'ok' && <Led state={led.state} label={led.label} />}
        <h2 className={props.named ? 'sr-only' : undefined}>{title}</h2>
        {count != null && <span className="section-count">{count}</span>}
        {source && !source.ok && source.error && (
          <span className="section-stale">{source.updatedAt ? t('Last answered {ago}', { ago: agoLong(source.updatedAt) }) : t('Not reachable')}</span>
        )}
        {action &&
          (action.onClick ? (
            <button type="button" className="section-action text-button" onClick={action.onClick}>
              {t(action.label)}
            </button>
          ) : action.to ? (
            <Link className="section-action" to={action.to}>
              {t(action.label)}
            </Link>
          ) : (
            <a className="section-action" href={action.href} target="_blank" rel="noreferrer">
              {t(action.label)}
            </a>
          ))}
      </header>
      {/* What broke, in words a phone can read, and the way to fix it. */}
      {source && !source.ok && source.error && (
        <p className="section-error">
          {INTEGRATIONS.find((i) => i.id === source.id)?.name ?? source.label}: {source.error.replace(/\.$/, '')}.
          {!snap?.readOnly && (
            <>
              {' '}
              <Link to={`/settings?tab=connections&setup=${encodeURIComponent(source.id)}`}>{t('Check the connection')}</Link>
            </>
          )}
        </p>
      )}
      {children}
    </section>
  );
}

export type LedState = 'ok' | 'warn' | 'crit' | 'idle';

const LED_WORDS: Record<LedState, string> = { ok: msg('live'), warn: msg('stale'), crit: msg('not reachable'), idle: msg('idle') };

/**
 * A light in a patch-panel socket: a quiet glow while live, amber when
 * stale, red when down, dark when idle. The one status mark across Patchboard.
 */
export function Led({ state, label }: { state: LedState; label?: string }) {
  return label ? <span className="led" data-state={state} role="img" aria-label={`${label}: ${t(LED_WORDS[state])}`} /> : <span className="led" data-state={state} aria-hidden />;
}

/** Mono is the label layer: identifiers like container names get it. */
export function Ident({ children }: { children: ReactNode }) {
  return <code className="ident">{children}</code>;
}

/** "S02E06 Dead Reckoning": the episode code in mono, the title in the body face. */
const RELEASES = new Set([msg('Digital release'), msg('Physical release'), msg('In cinemas')]);

/** The line under a title in the reader's language: a movie's kind of release, or a run of episodes. */
export function episodeText(text?: string): string | undefined {
  if (text && RELEASES.has(text)) return t(text);
  const run = /^(S\d+E\d+) to (S\d+E\d+)$/.exec(text ?? '');
  return run ? t('{from} to {to}', { from: run[1], to: run[2] }) : text;
}

export function Episode({ text }: { text?: string }) {
  const said = episodeText(text);
  const m = /^(S\d+E\d+)\s*(.*)$/.exec(said ?? '');
  if (!m) return <>{said}</>;
  return (
    <>
      <code className="ep">{m[1]}</code>
      {m[2] ? ` ${m[2]}` : ''}
    </>
  );
}

/** Render "unpackerr is not running" with the leading identifier in mono. */
export function WithSubject({ title, subject }: { title: string; subject?: string }) {
  // Where the name falls: another language may not start with it.
  const at = subject ? title.indexOf(subject) : -1;
  if (!subject || at < 0) return <>{title}</>;
  return (
    <>
      {title.slice(0, at)}
      <Ident>{subject}</Ident>
      {title.slice(at + subject.length)}
    </>
  );
}

/** An image or a path on a narrow screen: a new line starts after a slash or a colon before a word is broken. */
export const breakable = (text: string): ReactNode =>
  text.match(/[^/:]*[/:]|[^/:]+$/g)?.map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ));

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

/** Service icon with a monogram fallback when the CDN has nothing. */
export function Icon({ name, icon, size = 22 }: { name: string; icon?: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  const [, read] = useState('');
  // No icon set: ask for one by the name itself; the server knows thousands, by alias too.
  const byName = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const src = iconUrl(icon ?? (byName.length > 1 ? `${byName}.png` : undefined));
  if (!src || broken) {
    return (
      <span className="icon-mono" style={{ width: size, height: size, fontSize: Math.max(11, size * 0.5) }} aria-hidden>
        {name.slice(0, 1)}
      </span>
    );
  }
  return (
    <img
      className="icon-img"
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      // Black or white artwork that would vanish on the card is drawn in the other shade (lib/ink.ts).
      data-ink={inkFor(src)}
      onLoad={(e) => read(`${src} ${readInk(e.currentTarget, src)}`)}
      onError={() => setBroken(true)}
    />
  );
}

// Muted slates and earths for posters without art.
const POSTER_TONES = ['#304251', '#3c3846', '#2d453f', '#4a3e31', '#283a48', '#45373b', '#384132'];

/** Plex poster, or a typographic stand-in built from the title. */
/** A list row led by a small poster: the Library and Requests pages. */
/** A row with a poster. `below` is something opened from it, given the row's whole width. */
export function PosterRow({ art, title, children, actions, below }: { art?: string; title: string; children: ReactNode; actions?: ReactNode; below?: ReactNode }) {
  return (
    <li className="lib-row">
      <Poster title={title} thumb={art} small />
      <div className="lib-body">{children}</div>
      {actions && <div className="lib-actions">{actions}</div>}
      {below && <div className="lib-below">{below}</div>}
    </li>
  );
}

export function Poster({ title, thumb, small = false }: { title: string; thumb?: string; small?: boolean }) {
  const [broken, setBroken] = useState(false);
  if (thumb && !broken) {
    return <img className="poster" src={thumb} alt="" loading="lazy" onError={() => setBroken(true)} />;
  }
  let h = 0;
  for (const c of title) h = (h * 31 + c.charCodeAt(0)) | 0;
  const longest = Math.max(...title.split(/\s+/).map((w) => w.length));
  return (
    <div className={`poster poster-type ${small ? 'poster-small' : ''}`} style={{ background: POSTER_TONES[Math.abs(h) % POSTER_TONES.length] }} aria-hidden>
      {/* Long words get a smaller size so they fit whole instead of breaking mid-word. */}
      <span style={small ? undefined : { fontSize: longest > 10 ? 14 : longest > 8 ? 16 : undefined }}>
        {small
          ? title
              .replace(/^(the|a|an)\s+/i, '')
              .split(/\s+/)
              .filter((w) => /^[\p{L}\p{N}]/u.test(w))
              .slice(0, 2)
              .map((w) => w[0].toUpperCase())
              .join('')
          : title}
      </span>
    </div>
  );
}

export function Meter({ value, level, label }: { value: number; level?: 'ok' | 'warn' | 'crit'; label: string }) {
  return (
    <span className={`meter meter-${level ?? 'ok'}`} role="meter" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </span>
  );
}

/** A past time, short on screen ("40m") and in full for a screen reader ("40 minutes ago"). */
export function Ago({ at, now, className }: { at: number | string; now?: number; className?: string }) {
  const ms = typeof at === 'number' ? at : Date.parse(at);
  return (
    <time className={className ? `ago ${className}` : 'ago'} dateTime={Number.isFinite(ms) ? new Date(ms).toISOString() : undefined}>
      <span aria-hidden>{ago(at, now)}</span>
      <span className="sr-only">{agoLong(at, now)}</span>
    </time>
  );
}

/** A description's opening, enough to know what it is: one sentence, or two when the first is a word or two. */
export function opening(text: string): { first: string; rest: string } {
  const parts = text.split(/(?<=[.!?])\s+/);
  const n = parts[0].length < 24 && parts.length > 2 ? 2 : 1;
  return { first: parts.slice(0, n).join(' '), rest: parts.slice(n).join(' ') };
}

/**
 * A long description, digestible: its opening, and the rest behind More for
 * whoever wants it. Short text shows whole.
 */
export function Brief({ text, className = 'settings-note' }: { text: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const { first, rest } = opening(text);
  return (
    <p className={className}>
      {open || !rest ? text : first}
      {rest && (
        <>
          {' '}
          <button type="button" className="text-button brief-more" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? t('Less') : t('More')}
          </button>
        </>
      )}
    </p>
  );
}

/** The arrow on a button that moves something one place: drawn, so it is the same weight and sits in the middle on every device's font. */
export function Arrow({ to }: { to: 'up' | 'down' | 'left' | 'right' }) {
  const turn = { up: 0, right: 90, down: 180, left: 270 }[to];
  return (
    <svg className="arrow" viewBox="0 0 16 16" width="14" height="14" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ transform: `rotate(${turn}deg)` }}>
      <path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" />
    </svg>
  );
}

/** Six dots: hold here to move. */
export const Grip = () => (
  <svg viewBox="0 0 12 18" width="12" height="18" aria-hidden fill="currentColor">
    {[3, 9, 15].map((y) => [3, 9].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.35" />))}
  </svg>
);
