// Media: Plex, Jellyfin and Emby. Who's watching, with Stop, and every
// library with Scan. Streams are the ones Home's Right now shows, so the two
// always agree; libraries are read from the servers while the page is open.

import { Button } from '../components/Button.tsx';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PAGE_SOURCES } from '../../shared/feeds.ts';
import type { LibraryDetail, MediaLibraries, MediaLibrary, Stream } from '../../shared/types.ts';
import { HoldButton } from '../components/Hold.tsx';
import { Ago, Empty, Episode, Meter, Poster, PosterRow as Row } from '../components/ui.tsx';
import { agoLong, eta } from '../lib/format.ts';
import { msg, tn, t as tr } from '../lib/i18n.ts';
import { LoadFailed } from '../components/LoadFailed.tsx';
import { ask, useList } from '../lib/live-list.ts';
import { itemHref, type MediaServer, streamProps, useMediaServers } from '../lib/media.ts';
import { StreamRow } from '../components/StreamRow.tsx';
import { useStore } from '../lib/store.tsx';
import { useUrlChoice } from '../lib/url.ts';
import { PageSkeleton, Unanswered } from '../components/PageSkeleton.tsx';
import { answered, Behind, NotSetUp, PageHead } from '../components/PageHead.tsx';
import { Segmented } from '../components/Segmented.tsx';
import { Result, SaidHere, type Said } from '../components/Result.tsx';

type View = 'watching' | 'libraries';
const VIEWS: [View, string][] = [
  ['watching', msg('Watching')],
  ['libraries', msg('On the servers')],
];
// The Media page's server ids: Plex reports through Tautulli.
const SERVER_ID: Record<string, 'plex' | 'jellyfin' | 'emby'> = { tautulli: 'plex', jellyfin: 'jellyfin', emby: 'emby' };

const ANSWER = Object.keys(SERVER_ID);

export function Media() {
  const { snap } = useStore();
  const ro = !!snap?.readOnly;
  const { servers, configured } = useMediaServers();
  const [view, setView] = useUrlChoice<View>('view', VIEWS.map((v) => v[0]), 'watching');
  const [said, setSaid] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    setSaid('');
    setErr('');
  }, [view]);

  if (!snap) return <PageSkeleton className="media-page" title={tr('Media')} />;
  if (!configured)
    return (
      <NotSetUp className="media-page" title={tr('Media')} sources={PAGE_SOURCES['/media']}>
        {tr('Plex, Jellyfin and Emby are not set up.')}
      </NotSetUp>
    );
  if (!answered(snap, ANSWER)) return <Unanswered className="media-page" title={tr('Media')} sources={ANSWER} />;
  const streams = servers.flatMap((server) => server.data.streams.map((s) => ({ s, server })));

  return (
    <div className="page media-page">
      <PageHead title={tr('Media')} />
      <Behind sources={ANSWER} />
      <div className="page-toolbar">
        <Segmented
          className="lib-views"
          label={tr('Show')}
          options={VIEWS.map(([v, words]) => [v, <>{tr(words)}{v === 'watching' && streams.length > 0 && <span className="dlp-count">{streams.length}</span>}</>] as const)}
          value={view}
          onChange={setView}
        />
      </div>
      <Result done={said} failed={err} />
      {view === 'watching' && <Watching streams={streams} many={servers.length > 1} ro={ro} onSaid={setSaid} onErr={setErr} />}
      {view === 'libraries' && <Libraries ro={ro} onSaid={setSaid} />}
    </div>
  );
}

function Watching({ streams, many, ro, onSaid, onErr }: { streams: { s: Stream; server: MediaServer }[]; many: boolean; ro: boolean; onSaid: (s: string) => void; onErr: (s: string) => void }) {
  const [busy, setBusy] = useState('');
  if (!streams.length) return <Empty>{tr('Nobody is watching.')}</Empty>;

  async function stop(s: Stream, server: MediaServer) {
    setBusy(s.session!);
    onSaid('');
    onErr('');
    try {
      await ask(`/api/media/${SERVER_ID[server.id]}/stop/${encodeURIComponent(s.session!)}`);
      onSaid(tr('Stopped {title} for {user}.', { title: s.title, user: s.user }));
    } catch (e) {
      onErr((e as Error).message);
    } finally {
      setBusy('');
    }
  }

  return (
    <ul className="lib-list lib-two">
      {streams.map(({ s, server }) => (
        <Row
          key={`${server.id}:${s.session ?? s.user + s.title}`}
          art={s.thumb}
          title={s.title}
          actions={
            !ro &&
            s.session && (
              <HoldButton className="text-button" danger disabled={busy === s.session} label={tr('Stop {title} for {user}', { title: s.title, user: s.user })} hint={tr('Hold to stop it. They see a note that you did.')} onConfirm={() => void stop(s, server)}>
                {tr('Stop')}
              </HoldButton>
            )
          }
        >
          <span className="lib-title">
            <StreamRow compact stream={s} {...streamProps(server, s)} />
            {s.subtitle && <span className="lib-year"> {s.subtitle}</span>}
          </span>
          <div className="dlp-meta">
            {s.user && <span>{s.user}</span>}
            {s.device && <span>{s.device}</span>}
            {many && <span>{server.label}</span>}
            <span>{s.transcode ? tr('Transcoding') : tr('Direct play')}</span>
            {s.state !== 'playing' && <span>{s.state === 'paused' ? tr('Paused') : tr('Buffering')}</span>}
          </div>
          {s.progress >= 0 && (
            <div className="media-progress playback" data-service={streamProps(server, s).service}>
              <Meter value={s.progress} level="ok" label={tr('{title}, {pct}% played', { title: s.title, pct: Math.round(s.progress) })} />
              {s.durationSec != null && s.positionSec != null && <span className="lib-total">{eta(s.durationSec - s.positionSec)}</span>}
            </div>
          )}
        </Row>
      ))}
    </ul>
  );
}

const KIND_COUNT: Record<MediaLibrary['kind'], string> = {
  movies: msg('{n} films'),
  shows: msg('{n} shows'),
  music: msg('{n} albums'),
  photos: msg('{n} items'),
  other: msg('{n} items'),
};

const SOURCE: Record<MediaLibrary['server'], string> = { plex: 'tautulli', jellyfin: 'jellyfin', emby: 'emby' };

/** One library opened: how much it holds, where it reads from, and what came in last. */
function LibraryPanel({ library: l }: { library: MediaLibrary }) {
  const { data, err, reload } = useList<LibraryDetail>(`/api/media/${l.server}/library/${encodeURIComponent(l.id)}`);
  const { servers } = useMediaServers();
  const server = servers.find((s) => s.id === SOURCE[l.server]);
  if (err) return <div className="lib-panel"><LoadFailed text={err} retry={reload} /></div>;
  if (!data) return <div className="dlp-loading lib-panel" aria-busy="true" />;
  return (
    <div className="lib-panel media-lib">
      {(data.episodes != null || data.tracks != null || data.folders.length > 0) && (
        <div className="dlp-meta">
          {data.episodes != null && <span>{tr('{n} episodes', { n: data.episodes.toLocaleString() })}</span>}
          {data.tracks != null && <span>{tr('{n} tracks', { n: data.tracks.toLocaleString() })}</span>}
          {data.folders.map((f) => (
            <span key={f} className="media-lib-folder">
              {f}
            </span>
          ))}
        </div>
      )}
      {data.recent.length === 0 ? (
        <Empty>{tr('Nothing added yet.')}</Empty>
      ) : (
        <ul className="posters media-lib-posters" aria-label={tr('Added lately')}>
          {data.recent.map((r) => {
            const href = server && itemHref(server, r.id);
            const inner = (
              <>
                <Poster title={r.title} thumb={r.thumb} />
                <span className="poster-title">{r.title}</span>
                <span className="poster-sub">
                  {r.episodes ? tn(r.episodes, '{n} new episode', '{n} new episodes') : r.subtitle && <Episode text={r.subtitle} />}
                  <Ago at={r.addedAt} />
                </span>
              </>
            );
            return (
              <li key={`${r.id}:${r.subtitle ?? ''}`}>
                {href ? (
                  <a className="poster-link" href={href} target="_blank" rel="noreferrer">
                    {inner}
                  </a>
                ) : (
                  <div className="poster-link is-plain">{inner}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Libraries({ ro, onSaid }: { ro: boolean; onSaid: (s: string) => void }) {
  const { data, err, reload } = useList<MediaLibraries>('/api/media/libraries');
  const [opened, setOpened] = useState('');
  const [failed, setFailed] = useState<Said | null>(null);
  // The scan just asked for, until the server lists it: its row says so at once.
  const [asked, setAsked] = useState('');
  const scanning = data?.servers.some((s) => s.libraries.some((l) => l.scanning));
  // While a scan runs, look again every few seconds to see it finish.
  useEffect(() => {
    if (!scanning) return;
    const t = setTimeout(reload, 4000);
    return () => clearTimeout(t);
  }, [scanning, data, reload]);
  useEffect(() => setAsked(''), [data]);

  async function scan(l: MediaLibrary) {
    const key = `${l.server}:${l.id}`;
    onSaid('');
    setFailed(null);
    try {
      await ask(`/api/media/${l.server}/scan/${encodeURIComponent(l.id)}`);
      onSaid(tr('Scanning {name}.', { name: l.name }));
      setAsked(key);
      setTimeout(reload, 800);
    } catch (e) {
      setFailed({ at: key, failed: (e as Error).message });
    }
  }

  if (err) return <LoadFailed text={err} retry={reload} />;
  if (!data) return <div className="dlp-loading" aria-busy="true" />;
  return (
    <>
      {data.servers.map((server) => (
        <section key={server.id} className="media-server">
          {data.servers.length > 1 && <h2 className="media-server-name">{server.name}</h2>}
          {server.error && <p className="crit-text">{server.error}</p>}
          {!server.canScan && !ro && (
            <p className="lib-total">
              {tr('To scan from here, add Plex’s address and token.')} <Link to="/settings?tab=connections&setup=plex">{tr('Connect Plex')}</Link>
            </p>
          )}
          {!server.error && server.libraries.length === 0 ? (
            <Empty>{tr('No libraries.')}</Empty>
          ) : (
            <ul className="media-libs">
              {server.libraries.map((l) => {
                const key = `${l.server}:${l.id}`;
                // One row a library: its name over what it holds; the row opens it.
                const text = (
                  <span className="media-lib-text">
                    <span className="media-lib-name">{l.name}</span>
                    <span className="media-lib-meta">
                      {l.count != null && <span>{tr(KIND_COUNT[l.kind], { n: l.count.toLocaleString() })}</span>}
                      {l.scanning || asked === key ? <span className="media-scanning said-here">{tr('Scanning')}</span> : l.scannedAt ? <span>{tr('scanned {when}', { when: agoLong(l.scannedAt) })}</span> : null}
                    </span>
                  </span>
                );
                return (
                <li key={l.id} className="media-lib-row">
                  {server.canOpen ? (
                    <button type="button" className="media-lib-open" aria-expanded={opened === key} onClick={() => setOpened(opened === key ? '' : key)}>
                      <svg className="media-lib-mark" viewBox="0 0 12 12" width="12" height="12" aria-hidden>
                        <path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      {text}
                    </button>
                  ) : (
                    <div className="media-lib-open">{text}</div>
                  )}
                  {!ro && l.canScan && (
                    <Button kind="word" className="media-lib-scan" disabled={l.scanning || asked === key} onClick={() => void scan(l)}>
                      {tr('Scan')}
                      <span className="sr-only"> {l.name}</span>
                    </Button>
                  )}
                  <SaidHere said={failed} at={key} />
                  {opened === key && (
                    <div className="lib-below">
                      <LibraryPanel library={l} />
                    </div>
                  )}
                </li>
                );
              })}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}
