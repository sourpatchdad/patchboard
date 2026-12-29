// The top of every page: its name, one quiet line about it, and what acts on
// the whole page at the far side. The line keeps its place while its numbers
// load, so nothing under it moves.

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ConnectOne } from './ConnectOne.tsx';
import { Empty } from './ui.tsx';
import { INTEGRATIONS } from '../../shared/integrations.ts';
import type { Snapshot } from '../../shared/types.ts';
import { agoLong } from '../lib/format.ts';
import { t } from '../lib/i18n.ts';
import { useNow, useStore } from '../lib/store.tsx';

export function PageHead({ title, about, children }: {
  /** Translated. */
  title: ReactNode;
  /** One line under the name. '' while it loads, left out when the page has none. */
  about?: ReactNode;
  /** Customize, Add, Edit: what acts on the whole page. */
  children?: ReactNode;
}) {
  return (
    <header className="page-head">
      <div className="page-titles">
        <h1 className="page-title">{title}</h1>
        {about !== undefined && <p className="page-about">{about || ' '}</p>}
      </div>
      {children && <div className="page-acts">{children}</div>}
    </header>
  );
}

/** Which of a page's apps stopped answering: what the page shows from them is that old, and nothing else on it says so. */
export function Behind({ sources }: { sources: string[] }) {
  const { snap } = useStore();
  const now = useNow(30_000);
  const late = sources.flatMap((id) => {
    const s = snap?.sources[id as 'docker'];
    return s && !s.ok && s.error ? [s] : [];
  });
  if (!late.length) return null;
  return (
    <div className="page-behind">
      {late.map((s) => {
        const name = INTEGRATIONS.find((i) => i.id === s.id)?.name ?? s.label;
        const error = s.error!.replace(/\.$/, '');
        return (
          <p key={s.id}>
            {/* The family reads what stopped, not the reason a computer gives. */}
            {snap?.household
              ? s.updatedAt ? t('{name} last answered {ago}.', { name, ago: agoLong(s.updatedAt, now) }) : t("Can't reach {name}.", { name })
              : s.updatedAt ? t('{name} last answered {ago}: {error}.', { name, ago: agoLong(s.updatedAt, now), error }) : t("Can't reach {name}: {error}.", { name, error })}
            {!snap?.readOnly && (
              <>
                {' '}
                <Link to={`/settings?tab=connections&setup=${encodeURIComponent(s.id)}`}>{t('Check the connection')}</Link>
              </>
            )}
          </p>
        );
      })}
    </div>
  );
}

/** Has any of these apps ever answered? Until one has, a page can't say that nothing is on, or nothing is coming. */
export const answered = (snap: Snapshot, sources: string[]): boolean => sources.some((id) => snap.sources[id as 'docker']?.data);

/** The way back, first on a page or a pane that was opened from a list. */
export function Back({ to, onClick, children }: { to?: string; onClick?: () => void; children: ReactNode }) {
  const inside = (
    <>
      <svg viewBox="0 0 10 16" width="7" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M8 2 2 8l6 6" />
      </svg>
      {children}
    </>
  );
  return to ? (
    <Link className="page-back" to={to}>
      {inside}
    </Link>
  ) : (
    <button type="button" className="page-back" onClick={onClick}>
      {inside}
    </button>
  );
}

/** A page none of whose apps is connected yet: what is missing, and the way to connect one. */
export function NotSetUp({ className, title, sources, children }: { className: string; title: ReactNode; sources: string[]; children: ReactNode }) {
  return (
    <div className={`page ${className}`}>
      <PageHead title={title} />
      <Empty>
        {children} <ConnectOne sources={sources} />
      </Empty>
    </div>
  );
}
