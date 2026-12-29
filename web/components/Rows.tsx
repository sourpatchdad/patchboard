// What a widget is made of when it is a list or a few numbers. A row says what
// a thing is called, then the rest of it in a quieter ink, and at the right the
// one value or word people look for. Trouble is a word in its color, with the
// reason under it; a healthy row says nothing about being healthy. A meter is
// always the same thin track. Widgets with a shape of their own (posters, the
// weather, a thermostat) keep it, and borrow the words, states and sizes here.

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { SourceState } from '../../shared/types.ts';
import { INTEGRATIONS } from '../../shared/integrations.ts';
import { agoLong } from '../lib/format.ts';
import { t } from '../lib/i18n.ts';
import { useStore } from '../lib/store.tsx';
import { useWidget } from '../board/widget-context.ts';
import { Empty, Meter, Section } from './ui.tsx';

export type Tone = 'warn' | 'crit';
const ink = (tone?: Tone) => (tone ? ` ${tone}-text` : '');

export function Rows({ label, className = '', children }: { label?: string; className?: string; children: ReactNode }) {
  return (
    <ul className={`rows ${className}`.trim()} aria-label={label}>
      {children}
    </ul>
  );
}

/** One thing in a list. With somewhere to go and nothing to press, the whole row is the link. */
export function Row({ name, aside, sub, stacked = false, value, tone, why, to, href, title, lead, meter, actions, end, onPress, open, muted = false, className = '', children }: {
  name: ReactNode;
  /** Said with the name, on its line: a year. */
  aside?: ReactNode;
  /** What else there is to know, quieter. Beside the name where there's room, else under it. */
  sub?: ReactNode;
  /** The rest always goes under the name: who and when, for a title. */
  stacked?: boolean;
  /** The one number or word at the right. */
  value?: ReactNode;
  /** Trouble: the value is its word, in its color. */
  tone?: Tone;
  /** The reason, whole, on a line of its own. */
  why?: ReactNode;
  to?: string;
  href?: string;
  title?: string;
  /** A picture, an icon or a badge before the name. */
  lead?: ReactNode;
  meter?: { value: number; level?: 'ok' | 'warn' | 'crit'; label: string };
  /** Quiet words to press, under the row. */
  actions?: ReactNode;
  /** One word to press at the end of the row, in place of a value. */
  end?: ReactNode;
  /** The row itself opens something under it. */
  onPress?: () => void;
  open?: boolean;
  /** Off, paused, gone: there, and not asking for anything. */
  muted?: boolean;
  className?: string;
  /** Anything of the widget's own under the row. */
  children?: ReactNode;
}) {
  const place = href && href !== '#' ? href : undefined;
  const whole = !actions && !end;
  const words = (
    <>
      {name}
      {aside != null && aside !== '' && <span className="row-aside"> {aside}</span>}
    </>
  );
  const link = (inside: ReactNode, cls: string) =>
    to ? (
      <Link className={cls} to={to}>
        {inside}
      </Link>
    ) : (
      <a className={cls} href={place} target="_blank" rel="noopener noreferrer">
        {inside}
      </a>
    );
  const linked = !!to || !!place;
  const body = (
    <>
      {lead && <span className="row-lead">{lead}</span>}
      <span className={stacked ? 'row-main is-stacked' : 'row-main'}>
        {linked && !whole ? link(words, 'row-name') : <span className="row-name">{words}</span>}
        {sub != null && sub !== '' && <span className="row-sub">{sub}</span>}
      </span>
      {value != null && value !== '' && <span className={`row-value${ink(tone)}`}>{value}</span>}
      {end && <span className="row-actions">{end}</span>}
      {meter && <Meter {...meter} />}
      {why && <span className="row-why">{why}</span>}
    </>
  );
  return (
    <li className={`row${muted ? ' is-muted' : ''}${lead ? ' has-lead' : ''} ${className}`.trim()} title={title}>
      {onPress ? (
        <button type="button" className="row-in" aria-expanded={open} onClick={onPress}>
          {body}
        </button>
      ) : linked && whole ? (
        link(body, 'row-in')
      ) : (
        <div className="row-in">{body}</div>
      )}
      {actions && <div className="row-actions row-acts">{actions}</div>}
      {children}
    </li>
  );
}

/** A name over part of a widget, when it has more than one part. */
export function RowsHead({ children, aside, to, href, actions }: { children: ReactNode; aside?: ReactNode; to?: string; href?: string; actions?: ReactNode }) {
  return (
    <div className="rows-head">
      <h3>
        {to ? (
          <Link to={to}>{children}</Link>
        ) : href ? (
          <a href={href} target="_blank" rel="noopener noreferrer">
            {children}
          </a>
        ) : (
          children
        )}
      </h3>
      {aside != null && aside !== '' && <span className="rows-aside">{aside}</span>}
      {actions && <span className="row-actions">{actions}</span>}
    </div>
  );
}

/** Several readings of one thing side by side, each a number, its name and its meter. */
export function Gauges({ children }: { children: ReactNode }) {
  return <div className="gauges">{children}</div>;
}

export function Gauge({ label, value, at, level, name }: { label: string; value: ReactNode; at: number; level?: 'ok' | 'warn' | 'crit'; /** In full, for a screen reader: "atlas CPU usage". */ name: string }) {
  return (
    <span className="gauge">
      <span className="gauge-words">
        <b className={level && level !== 'ok' ? `${level}-text` : undefined}>{value}</b> {label}
      </span>
      <Meter label={name} value={at} level={level} />
    </span>
  );
}

/** Numbers that are the point of a widget: the first one large, the rest beside it. */
export function Figures({ children }: { children: ReactNode }) {
  return <div className="figures">{children}</div>;
}

export function Figure({ value, unit, tone, lead = false }: { value: ReactNode; unit?: ReactNode; tone?: Tone; /** The one people came for. */ lead?: boolean }) {
  return (
    <p className={lead ? 'figure is-lead' : 'figure'}>
      <span className={`figure-value${ink(tone)}`}>{value}</span>
      {unit != null && unit !== '' && <span className="figure-unit">{unit}</span>}
    </p>
  );
}

/** A quiet line under a widget's content: when it was checked, how much there is. */
export function Note({ tone, children }: { tone?: Tone; children: ReactNode }) {
  return <p className={`note${ink(tone)}`}>{children}</p>;
}

/** How many a list holds back, and where the rest are. */
export function More({ n, where, to, href }: { n: number; /** The app that has them. */ where?: string; to?: string; href?: string }) {
  // A list cut to fit the board has the board's own "Show 3 more" under it.
  const { fitted } = useWidget();
  if (n <= 0 || fitted) return null;
  const words = where ? t('{n} more in {name}', { n, name: where }) : t('{n} more', { n });
  return <p className="note">{to ? <Link to={to}>{words}</Link> : href ? <a href={href} target="_blank" rel="noopener noreferrer">{words}</a> : words}</p>;
}

/** For a widget fed by several apps: a line for each that isn't answering, so what's shown isn't taken for everything. */
export function Silent({ states }: { states: (SourceState | null | undefined)[] }) {
  const { snap } = useStore();
  // A screen set to say nothing about problems.
  if ((snap?.household as { trouble?: string } | undefined)?.trouble === 'none') return null;
  const lines = states.flatMap((s) => {
    if (!s || s.ok) return [];
    const name = INTEGRATIONS.find((i) => i.id === s.id)?.name ?? s.label;
    if (s.data && s.updatedAt) return [{ name, text: t('{name} last answered {ago}.', { name, ago: agoLong(s.updatedAt) }), tone: 'warn' as const }];
    return [s.error ? { name, text: t("{name} isn't answering.", { name }), tone: 'warn' as const } : { name, text: t('Waiting for {name}.', { name }), tone: undefined }];
  });
  return lines.map((l) => (
    <Note key={l.name} tone={l.tone}>
      {l.text}
    </Note>
  ));
}

/** The widget before its app has ever answered: there, saying which app it waits for. Once that failed, the header says why. */
export function Unread({ title, source, className }: { title: string; source: SourceState; className?: string }) {
  const app = INTEGRATIONS.find((i) => i.id === source.id)?.name ?? source.label;
  return (
    <Section title={title} source={source.error ? source : undefined} className={className}>
      {!source.error && <Empty>{t('Waiting for {name}.', { name: app })}</Empty>}
    </Section>
  );
}
