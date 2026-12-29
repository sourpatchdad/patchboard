// Live container logs straight from the Docker socket, with a hand-off to
// Dozzle for anything heavier (search across containers, history, merging).

import { useAppearance } from '../lib/appearance.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { StartHere, StopButton } from '../components/Actions.tsx';
import { t, tn } from '../lib/i18n.ts';
import { LoadFailed } from '../components/LoadFailed.tsx';
import { Back, PageHead } from '../components/PageHead.tsx';
import { Segmented } from '../components/Segmented.tsx';
import { LEVEL_ERROR, LEVEL_WARN, lineClass, logTime, useLogStream } from '../lib/logs.ts';
import { useStore } from '../lib/store.tsx';
import { containerMap, ctrState, type JackState, keepsRestarting, serviceFor, statusLine } from '../lib/services.ts';
import { useUrlChoice } from '../lib/url.ts';

type ListSort = 'problems' | 'name' | 'recent';
// Stopped sits after trouble and before the healthy rest: worth seeing, not alarming.
const RANK: Record<JackState, number> = { down: 0, warn: 1, idle: 2, up: 3, none: 4 };

export function Logs() {
  const { name } = useParams();
  const { snap } = useStore();
  const { clock24 } = useAppearance();
  const navigate = useNavigate();
  const [filter, setFilter] = useState('');
  const [listFilter, setListFilter] = useState('');
  const [listSort, setListSort] = useUrlChoice<ListSort>('sort', ['problems', 'name', 'recent'], 'problems');
  const [bad, setBad] = useState(false);
  const [follow, setFollow] = useState(true);
  const [wrap, setWrap] = useState(true);
  const paneRef = useRef<HTMLDivElement>(null);

  const containers = useMemo(() => [...containerMap(snap).values()], [snap]);
  const current = name ? containers.find((c) => c.name === name) : undefined;

  const { lines, status, failure, retry } = useLogStream(name, undefined, undefined, current?.state === 'running');

  useEffect(() => {
    if (follow && paneRef.current) paneRef.current.scrollTop = paneRef.current.scrollHeight;
  }, [lines, follow]);

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    if (!f && !bad) return lines;
    return lines.filter((l) => l.text.toLowerCase().includes(f) && (!bad || LEVEL_ERROR.test(l.text) || LEVEL_WARN.test(l.text)));
  }, [lines, filter, bad]);

  const dozzle = snap?.links.dozzle;
  const lf = listFilter.trim().toLowerCase();
  const stateOf = (c: (typeof containers)[number]) => (snap ? ctrState(c) : 'none');
  // A problem is what Needs attention calls one (an app not answering, a
  // camera offline), not only what Docker reports.
  // An alert names its app ("Paperless") or its source ("frigate" for a camera).
  const flagged = new Map<string, string>();
  /** The alert's own words, shown in place of the uptime it contradicts. */
  const why = new Map<string, string>();
  for (const x of snap?.alerts ?? []) {
    if (x.level === 'info') continue;
    for (const k of [x.subject, x.source])
      if (k && k !== 'docker' && !flagged.has(k.toLowerCase())) {
        flagged.set(k.toLowerCase(), x.level);
        why.set(k.toLowerCase(), x.title);
      }
  }
  const reason = (c: (typeof containers)[number]) => why.get(c.name.toLowerCase()) ?? why.get((serviceFor(snap, c.name)?.name ?? '').toLowerCase());
  // Right after a stop from here, before the server says so.
  const parked = new Set<string>();
  for (const c of containers) {
    const last = (snap?.changes ?? []).find((e) => e.kind === 'container.action' && e.subject === c.name);
    if (c.state !== 'running' && last?.detail === 'stop') parked.add(c.name);
  }
  // Its trouble decides its place while the page is open: one started here doesn't slip away in the list.
  const placed = useRef(new Map<string, number>());
  const rankOf = (c: (typeof containers)[number]) => {
    if (parked.has(c.name)) return RANK.idle;
    const at = Math.min(rankNow(c), placed.current.get(c.name) ?? 9);
    placed.current.set(c.name, at);
    return at;
  };
  const rankNow = (c: (typeof containers)[number]) => {
    const f = flagged.get(c.name.toLowerCase()) ?? flagged.get((serviceFor(snap, c.name)?.name ?? '').toLowerCase());
    return Math.min(RANK[stateOf(c)], f === 'critical' ? 0 : f ? 1 : 9);
  };
  const listed = containers
    .filter((c) => !lf || c.name.toLowerCase().includes(lf) || (c.project ?? '').toLowerCase().includes(lf))
    .sort((a, b) =>
      listSort === 'name'
        ? a.name.localeCompare(b.name)
        : listSort === 'recent'
          ? (b.created ?? 0) - (a.created ?? 0) || a.name.localeCompare(b.name)
          : rankOf(a) - rankOf(b) || a.name.localeCompare(b.name),
    );

  // Something in trouble and nothing picked: on a wide screen, open its logs
  // straight away. A phone keeps the list first; a quiet server, the prompt.
  const trouble = containers
    .filter((c) => stateOf(c) === 'down' || stateOf(c) === 'warn')
    .sort((a, b) => RANK[stateOf(a)] - RANK[stateOf(b)] || a.name.localeCompare(b.name))[0];
  useEffect(() => {
    if (!name && trouble && window.innerWidth > 760) navigate(`/logs/${encodeURIComponent(trouble.name)}`, { replace: true });
  }, [name, trouble?.name]);

  return (
    <div className={`logs-layout ${name ? 'has-selection' : ''}`}>
      <aside className="logs-list" aria-label={t('Containers')}>
        <PageHead title={t('Logs')} about={snap ? tn(containers.length, '{n} container', '{n} containers') : ''} />
        <input
          className="field"
          type="search"
          placeholder={t('Filter containers')}
          aria-label={t('Filter containers')}
          value={listFilter}
          onChange={(e) => setListFilter(e.target.value)}
        />
        <Segmented<ListSort> className="seg-small" label={t('Sort containers')} options={[['problems', t('Problems first')], ['name', t('A to Z')], ['recent', t('Newest')]]} value={listSort} onChange={setListSort} />
        <ul className="ctr-list">
          {listed.map((c) => (
            <li key={c.name}>
              <Link to={`/logs/${c.name}${listSort === 'problems' ? '' : `?sort=${listSort}`}`} className={`ctr ${c.name === name ? 'is-selected' : ''}`} data-state={(() => {
                // Stopped on purpose, or a scheduled job that finished: quiet, as on Stacks and in Changes.
                if (parked.has(c.name) || stateOf(c) === 'idle') return 'idle';
                if (c.state !== 'running') return 'down';
                const f = flagged.get(c.name.toLowerCase()) ?? flagged.get((serviceFor(snap, c.name)?.name ?? '').toLowerCase());
                return f === 'critical' ? 'down' : f || c.health === 'unhealthy' ? 'warn' : 'up';
              })()}>
                <span className="ctr-led" aria-hidden />
                <span className="ctr-words">
                  <span className="ctr-name">{c.name}</span>
                  <span className="ctr-status" title={c.status}>{c.state === 'running' && reason(c) ? reason(c) : statusLine(c)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        {!snap && <div className="dlp-loading" aria-busy="true" />}
        {snap && !containers.length && (
          <p className="empty">{snap.sources.docker?.ok ? t('No containers.') : <>{t("Can't see Docker.")} <Link to="/settings?tab=connections&setup=docker">{t('Check the connection')}</Link></>}</p>
        )}
      </aside>

      <section className="logs-pane" aria-label={name ? t('{name} logs', { name }) : t('Logs')}>
        {name ? (
          <>
            <header className="logs-head">
              <Back onClick={() => navigate(`/logs${listSort === 'problems' ? '' : `?sort=${listSort}`}`)}>{t('Logs')}</Back>
              <div className="logs-title">
                <h2>
                  <Link to={`/c/${name}`} className="logs-detail-link" title={t('Open {name}', { name })}>{name}</Link>
                </h2>
                <span className="logs-sub">
                  {current ? statusLine(current) : t('Not in the container list')}
                </span>
              </div>
              {/* What fixes it, beside what is wrong with it. */}
              {current && !snap?.readOnly && (keepsRestarting(current) ? (
                <span className="logs-fix"><StopButton name={current.name} /></span>
              ) : placed.current.get(current.name) === RANK.down && !parked.has(current.name) ? (
                <span className="logs-fix"><StartHere key={current.name} solid name={current.name} up={current.state === 'running'} /></span>
              ) : null)}
              <div className="logs-tools">
                <input className="field" type="search" placeholder={t('Filter lines')} aria-label={t('Filter lines')} value={filter} onChange={(e) => setFilter(e.target.value)} />
                <label className="toggle">
                  <input type="checkbox" checked={bad} onChange={(e) => setBad(e.target.checked)} /> {t('Problems only')}
                </label>
                <label className="toggle">
                  <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} /> {t('Follow')}
                </label>
                <label className="toggle">
                  <input type="checkbox" checked={wrap} onChange={(e) => setWrap(e.target.checked)} /> {t('Wrap')}
                </label>
                {dozzle && current && (
                  <a className="text-button" href={dozzle === '#' ? '#' : `${dozzle}/container/${current.id}`} target="_blank" rel="noreferrer">
                    {t('Open in Dozzle')}
                  </a>
                )}
              </div>
            </header>
            <div
              className={`logs-out ${wrap ? 'wrap' : ''}`}
              ref={paneRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
                if (atBottom !== follow) setFollow(atBottom);
              }}
            >
              {lines.length > 0 && shown.length === 0 && (
                <p className="logs-note">{filter.trim() ? t('No lines match “{text}”.', { text: filter.trim() }) : t('No warnings or errors in these {n} lines.', { n: lines.length })}</p>
              )}
              {shown.map((l) => (
                <div key={l.n} className={lineClass(l)}>
                  {l.at && <time className="ll-time" dateTime={new Date(l.at).toISOString()} title={l.own}>{logTime(l.at, clock24)}</time>}
                  {l.text || ' '}
                </div>
              ))}
              {status === 'lost' && <LoadFailed text={t("Couldn't read its log.")} retry={retry} />}
              {status === 'failed' && <p className="logs-note">{t("Couldn't read its log: {error}", { error: failure ?? '' })}</p>}
              {status === 'ended' &&
                (name && serviceFor(snap, name)?.expectStopped ? (
                  <p className="logs-note">{lines.length ? t('It finished here.') : t('It has written nothing yet.')} {t('It runs on a schedule.')}</p>
                ) : (
                  <p className="logs-note">{lines.length ? t('It stopped here. These are its last lines.') : t('It has written nothing yet.')}{' '}
                    {name && <Link to={`/c/${encodeURIComponent(name)}`}>{t('What happened')}</Link>}</p>
                ))}
              {status === 'streaming' && lines.length === 0 && <p className="logs-note">{t('Waiting for output.')}</p>}
            </div>
          </>
        ) : (
          <div className="reader-empty">
            <p>{t('Pick a container to follow its log live.')}</p>
            {dozzle && <p><a href={dozzle} target="_blank" rel="noreferrer">{t('Search every log in Dozzle')}</a></p>}
          </div>
        )}
      </section>
    </div>
  );
}
