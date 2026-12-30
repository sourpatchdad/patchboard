// Requests: Overseerr or Jellyseerr. Every request waiting for approval,
// everything approved and on the way, and asking for something new.
// Lists come straight from the app while the page is open.

import { Button } from '../components/Button.tsx';
import { focusLost, pageHeading } from '../lib/focus.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { PAGE_SOURCES } from '../../shared/feeds.ts';
import type { AskItem, RequestList, SeerrData, SeerrRequest } from '../../shared/types.ts';
import { HoldButton } from '../components/Hold.tsx';
import { Empty, PosterRow as Row } from '../components/ui.tsx';
import { agoLong } from '../lib/format.ts';
import { msg, t as tr } from '../lib/i18n.ts';
import { LoadFailed } from '../components/LoadFailed.tsx';
import { ask as askServer, call, useList } from '../lib/live-list.ts';
import { useStore } from '../lib/store.tsx';
import { useUrlChoice } from '../lib/url.ts';
import { PageSkeleton } from '../components/PageSkeleton.tsx';
import { Behind, NotSetUp, PageHead } from '../components/PageHead.tsx';
import { Segmented } from '../components/Segmented.tsx';
import { Result, SaidHere, withGone, type Said } from '../components/Result.tsx';

type View = 'waiting' | 'coming' | 'ask';
const VIEWS: [View, string][] = [
  ['waiting', msg('Waiting')],
  ['coming', msg('On the way')],
  ['ask', msg('New request')],
];

/** "Season 2", "Seasons 1 to 3", or "4 seasons" when they skip. */
function seasons(s: number[]): string {
  if (s.length === 1) return tr('Season {n}', { n: s[0] });
  const sorted = [...s].sort((a, b) => a - b);
  const run = sorted.every((n, i) => i === 0 || n === sorted[i - 1] + 1);
  return run ? tr('Seasons {from} to {to}', { from: sorted[0], to: sorted[sorted.length - 1] }) : tr('{n} seasons', { n: s.length });
}

export function Requests() {
  const { snap } = useStore();
  const ro = !!snap?.readOnly;
  // Opens on what needs you, or else on what's moving: an empty Waiting tab
  // over 15 requests on the way says nothing.
  const live = (snap?.sources.overseerr?.data as SeerrData | null | undefined) ?? null;
  const start: View = !live?.pending && live?.processing ? 'coming' : 'waiting';
  const [view, setView] = useUrlChoice<View>('view', VIEWS.map((v) => v[0]), start);
  const [said, setSaid] = useState('');
  // The list itself is the truer count once it has loaded: Seerr's own
  // tally and its list can disagree by one.
  const [seen, setSeen] = useState<Partial<Record<View, number>>>({});
  const onTotal = useCallback((v: View, n: number) => setSeen((s) => (s[v] === n ? s : { ...s, [v]: n })), []);
  const [err, setErr] = useState('');

  useEffect(() => {
    setSaid('');
    setErr('');
  }, [view]);

  if (!snap) return <PageSkeleton className="requests-page" title={tr('Requests')} />;
  const seerr = snap.sources.overseerr;
  if (!seerr)
    return (
      <NotSetUp className="requests-page" title={tr('Requests')} sources={PAGE_SOURCES['/requests']}>
        {tr('Seerr is not set up.')}
      </NotSetUp>
    );
  const counts = (seerr.data as SeerrData | null) ?? { pending: 0, processing: 0 };
  const badge: Partial<Record<View, number>> = { waiting: seen.waiting ?? counts.pending, coming: seen.coming ?? counts.processing };

  return (
    <div className="page requests-page">
      <PageHead title={tr('Requests')} />
      <Behind sources={['overseerr']} />

      <div className="page-toolbar">
        <Segmented
          className="lib-views"
          label={tr('Show')}
          options={VIEWS.filter(([v]) => !(ro && v === 'ask')).map(([v, words]) => [v, <>{tr(words)}{!!badge[v] && <span className="dlp-count">{badge[v]}</span>}</>] as const)}
          value={view}
          onChange={setView}
        />
      </div>

      <Result done={said} failed={err} />

      {view === 'waiting' && <Waiting ro={ro} onSaid={setSaid} onTotal={onTotal} />}
      {view === 'coming' && <Coming onTotal={onTotal} />}
      {view === 'ask' && !ro && <Ask onSaid={setSaid} />}
    </div>
  );
}

function Title({ r }: { r: { title: string; year?: number; href?: string } }) {
  const inner = (
    <>
      {r.title}
      {r.year ? <span className="lib-year"> {r.year}</span> : null}
    </>
  );
  return r.href && r.href !== '#' ? (
    <a className="lib-title" href={r.href} target="_blank" rel="noreferrer">
      {inner}
    </a>
  ) : (
    <span className="lib-title">{inner}</span>
  );
}

function Meta({ r }: { r: SeerrRequest }) {
  return (
    <div className="dlp-meta">
      <span>{r.kind === 'tv' ? tr('TV show') : tr('Film')}</span>
      {r.seasons && <span>{seasons(r.seasons)}</span>}
      {r.is4k && <span>4K</span>}
      <span>{r.by ? tr('{who}, {when}', { who: r.by, when: agoLong(r.at) }) : agoLong(r.at)}</span>
    </div>
  );
}

function Total({ list, label }: { list: RequestList; label: string }) {
  return (
    <div className="lib-filter">
      <span className="lib-total">
        {label}
        {list.total > list.items.length ? `, ${tr('newest {n} here', { n: list.items.length })}` : ''}
      </span>
    </div>
  );
}

type OnTotal = (v: View, n: number) => void;

function Waiting({ ro, onSaid, onTotal }: { ro: boolean; onSaid: (s: string) => void; onTotal: OnTotal }) {
  const { data, err, reload } = useList<RequestList>('/api/requests/waiting');
  const total = data?.total;
  useEffect(() => {
    if (total !== undefined) onTotal('waiting', total);
  }, [total, onTotal]);
  const [busy, setBusy] = useState<number | null>(null);
  const [failed, setFailed] = useState<Said | null>(null);
  // What became of the last one, said in the place it left.
  const [gone, setGone] = useState<{ index: number; id: number; text: string } | null>(null);
  // The row leaves with its buttons: on to the one that takes its place, or the page's heading.
  const list = useRef<HTMLUListElement>(null);
  const left = useRef(-1);
  useEffect(() => {
    const at = left.current;
    if (at < 0) return;
    left.current = -1;
    const row = (i: number) => list.current?.children[i]?.querySelector('button:not(:disabled)');
    focusLost(() => row(at + 1), () => row(at - 1), pageHeading);
    // As the row goes, not once the new list is in: that can take a while, or fail.
  }, [gone]);
  // The last one takes the whole list with it.
  const acted = useRef(false);
  useEffect(() => () => {
    if (acted.current) focusLost(pageHeading);
  }, []);

  async function act(r: SeerrRequest, action: 'approve' | 'decline') {
    setBusy(r.id);
    const at = data?.items.indexOf(r) ?? -1;
    onSaid('');
    setFailed(null);
    try {
      await askServer(`/api/requests/${r.id}/${action}`);
      left.current = at;
      acted.current = true;
      const text = action === 'approve' ? tr('Approved {title}. It’s on the way.', { title: r.title }) : tr('Declined {title}.', { title: r.title });
      onSaid(text);
      setGone({ index: at, id: r.id, text });
      reload();
    } catch (e) {
      setFailed({ at: String(r.id), failed: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      {data && data.total > data.items.length && <Total list={data} label={tr('{n} waiting', { n: data.total })} />}
      {err && <LoadFailed text={err} retry={reload} />}
      {!data ? (
        !err && <div className="dlp-loading" aria-busy="true" />
      ) : data.items.length === 0 ? (
        <Empty>{tr('Nothing waiting for approval.')}</Empty>
      ) : (
        <ul ref={list} className="lib-list lib-two">
          {withGone(data.items.filter((r) => r.id !== gone?.id).map((r) => (
            <Row
              key={r.id}
              art={r.art}
              title={r.title}
              actions={
                !ro && (
                  <>
                    <Button kind="word" busy={busy === r.id} aria-label={tr('Approve {title}', { title: r.title })} onClick={() => void act(r, 'approve')}>
                      {tr('Approve')}
                    </Button>
                    <HoldButton className="text-button" danger disabled={busy === r.id} label={tr('Decline {title}', { title: r.title })} hint={tr('Hold to decline')} onConfirm={() => void act(r, 'decline')}>
                      {tr('Decline')}
                    </HoldButton>
                  </>
                )
              }
            >
              <Title r={r} />
              <Meta r={r} />
              <SaidHere said={failed} at={String(r.id)} />
            </Row>
          )), gone && { index: gone.index, row: <li key="gone" className="lib-gone"><p className="req-done said-here">{gone.text}</p></li> })}
        </ul>
      )}
    </>
  );
}

function Coming({ onTotal }: { onTotal: OnTotal }) {
  const { data, err, reload } = useList<RequestList>('/api/requests/coming');
  const total = data?.total;
  useEffect(() => {
    if (total !== undefined) onTotal('coming', total);
  }, [total, onTotal]);
  return (
    <>
      {data && data.total > data.items.length && <Total list={data} label={tr('{n} on the way', { n: data.total })} />}
      {err && <LoadFailed text={err} retry={reload} />}
      {!data ? (
        !err && <div className="dlp-loading" aria-busy="true" />
      ) : data.items.length === 0 ? (
        <Empty>{tr('Nothing on the way.')}</Empty>
      ) : (
        <ul className="lib-list lib-two">
          {data.items.map((r) => (
            <Row key={r.id} art={r.art} title={r.title}>
              <Title r={r} />
              <Meta r={r} />
            </Row>
          ))}
        </ul>
      )}
    </>
  );
}

const STATE: Record<AskItem['state'], string> = {
  new: '',
  partial: msg('Some seasons here'),
  asked: msg('Waiting for approval'),
  coming: msg('On the way'),
  here: msg('Already here'),
  blocked: msg('Blocklisted'),
};

function Ask({ onSaid }: { onSaid: (s: string) => void }) {
  const [term, setTerm] = useState('');
  const [found, setFound] = useState<AskItem[] | null>(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [asked, setAsked] = useState<Set<string>>(new Set());
  const id = (f: AskItem) => `${f.kind}:${f.key}`;

  async function find(e: React.FormEvent) {
    e.preventDefault();
    if (!term.trim()) return;
    setBusy('find');
    setErr('');
    try {
      setFound(await call<AskItem[]>(`/api/requests/find?q=${encodeURIComponent(term.trim())}`));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy('');
    }
  }

  async function ask(f: AskItem) {
    setBusy(id(f));
    setErr('');
    onSaid('');
    try {
      await askServer('/api/requests/ask', { kind: f.kind, key: f.key });
      setAsked((s) => new Set(s).add(id(f)));
      onSaid(tr('Requested {title}.', { title: f.title }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy('');
    }
  }

  return (
    <>
      <form className="dlp-add lib-find" onSubmit={(e) => void find(e)}>
        <input className="field" type="search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder={tr('Film or show name')} aria-label={tr('Film or show name')} autoComplete="off" />
        <Button kind="plain" type="submit" busy={busy === 'find'} disabled={!term.trim()}>
          {busy === 'find' ? tr('Finding') : tr('Find')}
        </Button>
      </form>
      {err && (
        <p className="crit-text" role="alert">
          {err}
        </p>
      )}
      {found &&
        (found.length === 0 ? (
          <Empty>{tr('Nothing by that name.')}</Empty>
        ) : (
          <ul className="lib-list lib-two">
            {found.map((f) => {
              const done = asked.has(id(f));
              const open = f.state === 'new' || f.state === 'partial';
              return (
                <Row
                  key={id(f)}
                  art={f.art}
                  title={f.title}
                  actions={
                    done ? (
                      <span className="lib-have said-here">{tr('Requested')}</span>
                    ) : open ? (
                      <Button busy={!!busy} onClick={() => void ask(f)}>
                        {f.state === 'partial' ? tr('Request the rest') : tr('Request')}
                      </Button>
                    ) : (
                      <span className="lib-have">{tr(STATE[f.state])}</span>
                    )
                  }
                >
                  <Title r={f} />
                  <div className="dlp-meta">
                    <span>{f.kind === 'tv' ? tr('TV show') : tr('Film')}</span>
                    {f.state === 'partial' && !done && <span>{tr(STATE.partial)}</span>}
                  </div>
                  {f.overview && <p className="lib-overview">{f.overview}</p>}
                </Row>
              );
            })}
          </ul>
        ))}
    </>
  );
}
