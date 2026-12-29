// Downloads: everything in every download client, finished or not, with what
// you can do to each. Lists come straight from the clients while the page is
// open and visible, every few seconds; the snapshot keeps only its summary.
// Pause and resume are a tap. Removing is a hold: once for the entry, or
// again from the other button for the entry and its files. Details opens a
// torrent: its files with Skip, Normal or High, its own speed limits, and
// its category.

import { Button } from '../components/Button.tsx';
import { sendOr, sendOrThrow } from '../lib/send.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { focusLost, pageHeading } from '../lib/focus.ts';
import { Link } from 'react-router-dom';
import { PAGE_SOURCES } from '../../shared/feeds.ts';
import { releaseQuality, releaseTitle } from '../../shared/release.ts';
import type { DownloadClientId, DownloadEntry, DownloadList, DownloadState, EntryAction, FilePriority, TorrentDetail } from '../../shared/types.ts';
import { HoldButton } from '../components/Hold.tsx';
import { Empty, Meter } from '../components/ui.tsx';
import { PageSkeleton, Unanswered } from '../components/PageSkeleton.tsx';
import { answered, Behind, NotSetUp, PageHead } from '../components/PageHead.tsx';
import { Segmented } from '../components/Segmented.tsx';
import { Result, SaidHere, withGone, type Said } from '../components/Result.tsx';
import { type DownloadClient, PauseButton, useDownloadClients } from '../lib/downloads.tsx';
import { ago, agoLong, breakable, eta, size, speed } from '../lib/format.ts';
import { msg, t as tr } from '../lib/i18n.ts';
import { LoadFailed } from '../components/LoadFailed.tsx';
import { call, useList } from '../lib/live-list.ts';
import { usePhone } from '../lib/phone.ts';
import { useStore } from '../lib/store.tsx';
import { useUrlChoice } from '../lib/url.ts';

const EVERY_MS = 3000;
/** Rows shown at first, and added by each Show more: a long seeding list stays a page, not a scroll. */
const PAGE = 30;

type Filter = 'all' | 'active' | 'seeding' | 'paused' | 'done' | 'errored';
const FILTERS: [Filter, string, DownloadState[]][] = [
  ['all', msg('All'), []],
  ['active', msg('Downloading'), ['downloading', 'stalled', 'queued', 'checking']],
  ['seeding', msg('Seeding'), ['seeding']],
  ['paused', msg('Paused'), ['paused']],
  ['done', msg('Finished'), ['done']],
  ['errored', msg('Failed'), ['errored']],
];
const ORDER: Record<DownloadState, number> = { errored: 0, downloading: 1, stalled: 2, checking: 3, queued: 4, paused: 5, seeding: 6, done: 7 };
const STATE: Record<DownloadState, string> = {
  downloading: msg('Downloading'),
  stalled: msg('Stalled'),
  queued: msg('Queued'),
  checking: msg('Checking'),
  paused: msg('Paused'),
  seeding: msg('Seeding'),
  done: msg('Finished'),
  errored: msg('Failed'),
};

type Row = DownloadEntry & { client: DownloadClient; kind: DownloadList['kind'] };
const keyOf = (r: Row) => `${r.client.id}:${r.id}`;

/** Each client's list, every few seconds while this tab is in view. */
function useLists(clients: DownloadClient[]): { lists: Map<DownloadClientId, DownloadList>; errors: Map<DownloadClientId, string>; reload: () => void } {
  const [lists, setLists] = useState(new Map<DownloadClientId, DownloadList>());
  const [errors, setErrors] = useState(new Map<DownloadClientId, string>());
  const ids = clients.map((c) => c.id).join(',');
  const tick = useRef<() => void>(() => {});
  useEffect(() => {
    if (!ids) return;
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      clearTimeout(timer);
      const got = await Promise.all(
        ids.split(',').map(async (id) => {
          try {
            return [id, await call<DownloadList>(`/api/downloads/${id}/list`), ''] as const;
          } catch (err) {
            return [id, null, (err as Error).message] as const;
          }
        }),
      );
      if (gone) return;
      setLists((old) => {
        const next = new Map(old);
        for (const [id, list] of got) if (list) next.set(id as DownloadClientId, list);
        return next;
      });
      setErrors(new Map(got.filter(([, , e]) => e).map(([id, , e]) => [id as DownloadClientId, e])));
      if (document.visibilityState === 'visible') timer = setTimeout(() => void load(), EVERY_MS);
    };
    tick.current = () => void load();
    const onShow = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onShow);
    void load();
    return () => {
      gone = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [ids]);
  return { lists, errors, reload: () => tick.current() };
}

export function Downloads() {
  const { snap } = useStore();
  const ro = !!snap?.readOnly;
  const { clients, configured } = useDownloadClients();
  const { lists, errors, reload } = useLists(clients);
  const [filter, setFilter] = useUrlChoice<Filter>('show', FILTERS.map((f) => f[0]), 'all');
  const [q, setQ] = useState('');
  const [more, setMore] = useState(PAGE);
  const [busy, setBusy] = useState('');
  const [said, setSaid] = useState('');
  const [failed, setFailed] = useState<Said | null>(null);
  // What became of the last one removed, said in the place it left.
  const [gone, setGone] = useState<{ index: number; key: string | null; text: string } | null>(null);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => setGone(null), [filter, q]);
  // Hidden only until its client's list agrees: the same torrent can be added again.
  useEffect(() => setGone((g) => (g?.key && !rows.some((r) => keyOf(r) === g.key) ? { ...g, key: null } : g)), [lists]);

  const rows: Row[] = useMemo(
    () =>
      clients
        .flatMap((c) => (lists.get(c.id)?.entries ?? []).map((e) => ({ ...e, client: c, kind: lists.get(c.id)!.kind })))
        .sort((a, b) => ORDER[a.state] - ORDER[b.state] || (b.added ?? 0) - (a.added ?? 0)),
    [clients, lists],
  );
  const counts = new Map(FILTERS.map(([f, , states]) => [f, f === 'all' ? rows.length : rows.filter((r) => states.includes(r.state)).length]));
  const needle = q.trim().toLowerCase();
  const states = FILTERS.find((f) => f[0] === filter)![2];
  const shown = rows.filter((r) => keyOf(r) !== gone?.key && (!states.length || states.includes(r.state)) && (!needle || `${r.name} ${r.category ?? ''} ${r.tracker ?? ''}`.toLowerCase().includes(needle)));

  async function act(r: Row, action: EntryAction) {
    const key = keyOf(r);
    const index = shown.indexOf(r);
    setBusy(key);
    setFailed(null);
    try {
      await sendOrThrow(`/api/downloads/${r.client.id}/entries/${encodeURIComponent(r.id)}/${action}`, { act: true, ms: 30_000 });
      if (action === 'remove' || action === 'delete') {
        const text = action === 'remove' ? tr('Removed {name}. Its files stay.', { name: r.name }) : tr('Removed {name} and its files.', { name: r.name });
        setSaid(text);
        setGone({ index, key, text });
        // Its buttons went with it: on to the row that took its place.
        const row = (i: number) => list.current?.children[i]?.querySelector('button');
        focusLost(() => row(index + 1), () => row(index - 1), pageHeading);
      }
      reload();
    } catch (e) {
      setFailed({ at: key, failed: (e as Error).message });
    } finally {
      setBusy('');
    }
  }

  if (!snap) return <PageSkeleton className="downloads-page" title={tr('Downloads')} about />;
  if (!configured)
    return (
      <NotSetUp className="downloads-page" title={tr('Downloads')} sources={PAGE_SOURCES['/downloads']}>
        {tr('No download client is set up.')}
      </NotSetUp>
    );

  if (!answered(snap, PAGE_SOURCES['/downloads'])) return <Unanswered className="downloads-page" title={tr('Downloads')} sources={PAGE_SOURCES['/downloads']} about />;

  const down = clients.reduce((n, c) => n + c.data.down, 0);
  const up = clients.reduce((n, c) => n + c.data.up, 0);
  return (
    <div className="page downloads-page">
      <PageHead
        title={tr('Downloads')}
        about={
          <>
            <Flow dir="down" label={tr('Downloading at')}>{speed(down)}</Flow>
            {up > 0 && <Flow dir="up" label={tr('Uploading at')}>{speed(up)}</Flow>}
          </>
        }
      />
      <Behind sources={PAGE_SOURCES['/downloads']} />

      <ul className="dlp-clients" aria-label={tr('Download clients')}>
        {clients.map((c) => (
          <li key={c.id}>
            <strong>{c.container ? <Link to={`/c/${encodeURIComponent(c.container)}`}>{c.label}</Link> : c.label}</strong>
            <span className="dlp-client-state">
              {c.data.paused ? tr('Paused') : c.data.downloading ? tr('{n} downloading', { n: c.data.downloading }) : tr('Idle')}
              {c.data.altSpeed ? `, ${tr('speed limited')}` : ''}
            </span>
            {errors.get(c.id) && <span className="crit-text" role="alert">{errors.get(c.id)}</span>}
            {!ro && (
              <span className="dlp-client-actions">
                {c.data.altSpeed !== undefined && <AltSpeed client={c} />}
                <PauseButton client={c} />
              </span>
            )}
          </li>
        ))}
      </ul>

      {!ro && <AddDownload clients={clients} onAdded={(name) => (setGone(null), setSaid(tr('Added {name}.', { name })), reload())} />}

      {/* Its place is kept until the lists are in: which filters there are depends on them.
          With no list read there is nothing to filter, and each client's line says why. */}
      {(lists.size > 0 || !errors.size) && <div className={`page-toolbar dlp-toolbar${lists.size ? '' : ' is-coming'}`}>
        <Segmented
          label={tr('Show')}
          options={FILTERS.filter(([f]) => f === 'all' || counts.get(f) || filter === f).map(([f, words]) => [f, <>{tr(words)} <span className="dlp-count">{counts.get(f)}</span></>] as const)}
          value={filter}
          onChange={(f) => (setFilter(f), setMore(PAGE))}
        />
        <input className="field" type="search" placeholder={tr('Filter downloads')} aria-label={tr('Filter downloads')} value={q} onChange={(e) => (setQ(e.target.value), setMore(PAGE))} />
      </div>}

      <Result done={said} />

      {lists.size === 0 ? (
        errors.size === 0 && <div className="dlp-loading" aria-busy="true" />
      ) : shown.length === 0 && !gone ? (
        <Empty>{needle ? tr('Nothing matches.') : filter === 'all' ? tr('Nothing in any client.') : tr('Nothing here right now.')}</Empty>
      ) : (
        <>
          <ul ref={list} className="dlp-list">
            {withGone(
              shown.slice(0, more).map((r) => <EntryRow key={keyOf(r)} r={r} many={clients.length > 1} ro={ro} busy={busy === keyOf(r)} failed={failed} onAct={(a) => void act(r, a)} />),
              gone && { index: gone.index, row: <li key="gone" className="lib-gone"><p className="req-done said-here">{gone.text}</p></li> },
            )}
          </ul>
          {shown.length > more && (
            <div className="dlp-more">
              <Button onClick={() => setMore((m) => m + PAGE)}>
                {tr('Show {n} more', { n: Math.min(PAGE, shown.length - more) })}
              </Button>
              <span className="lib-total">{tr('{shown} of {total}', { shown: more, total: shown.length })}</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function EntryRow({ r, many, ro, busy, failed, onAct }: { r: Row; many: boolean; ro: boolean; busy: boolean; failed: Said | null; onAct: (a: EntryAction) => void }) {
  const [open, setOpen] = useState(false);
  // On a phone a torrent's row is its own switch: a tap opens it, a tap on
  // its name closes it again.
  const phone = usePhone();
  const unfinished = r.progress < 1 && !r.history;
  const canPause = !r.history && ['downloading', 'stalled', 'queued', 'seeding', 'checking'].includes(r.state);
  const canResume = !r.history && (r.state === 'paused' || (r.state === 'errored' && r.kind === 'torrent'));
  const level = r.state === 'errored' ? 'crit' : r.state === 'stalled' ? 'warn' : 'ok';
  // The one line that says how it's doing: speeds and time left while it runs, else its state.
  const torrent = r.kind === 'torrent';
  const uploaded = torrent ? (r.uploaded ?? (r.ratio !== undefined ? r.ratio * r.done : undefined)) : undefined;
  const how =
    r.state === 'downloading' ? (
      <>
        <Flow dir="down" label={tr('Downloading at')}>{speed(r.down)}</Flow>
        {r.up > 0 && <Flow dir="up" label={tr('Uploading at')}>{speed(r.up)}</Flow>}
        {eta(r.etaSec) && <span className="dlp-eta">{eta(r.etaSec)}</span>}
      </>
    ) : r.state === 'seeding' && r.up > 0 ? (
      <Flow dir="up" label={tr('Seeding at')}>{speed(r.up)}</Flow>
    ) : (
      tr(STATE[r.state])
    );
  return (
    <li className={`dlp-row is-${r.state}${r.kind === 'torrent' ? ' has-details' : ''}${open ? ' is-open' : ''}`}>
      <div className="dlp-head" onClick={phone && r.kind === 'torrent' ? () => setOpen((o) => !o) : undefined}>
        {/* "The Bear S04E04" and its picture size, not the whole release name: that opens with the row. */}
        <span className="dlp-name" title={r.name}>
          {breakable(releaseTitle(r.name))}
          {releaseQuality(r.name) && <span className="dlp-q">{releaseQuality(r.name)}</span>}
        </span>
        {r.kind === 'torrent' && (
          <svg className="dlp-mark" viewBox="0 0 12 12" width="10" height="10" aria-hidden>
            <path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
        <span className={`dlp-how ${r.state === 'errored' ? 'crit-text' : r.state === 'stalled' ? 'warn-text' : ''}`}>{how}</span>
      </div>
      {unfinished && <Meter value={r.progress * 100} level={level} label={tr('{name}, {pct}%', { name: r.name, pct: Math.round(r.progress * 100) })} />}
      {/* A phone's closed row: one line under the name, how it's doing at one
          end and what it is at the other. The full figures open with it. */}
      <div className="dlp-brief">
        <span className={r.state === 'errored' ? 'crit-text' : r.state === 'stalled' ? 'warn-text' : ''}>
          {unfinished ? (
            tr('{done} of {size}', { done: `${Math.floor(r.progress * 100)}%`, size: size(r.size) })
          ) : (
            how
          )}
        </span>
        <span className="dlp-brief-end">
          {unfinished ? how : [size(r.size), r.category, many ? r.client.label : '', r.added ? ago(r.added) : ''].filter(Boolean).join(' · ')}
        </span>
      </div>
      <div className="dlp-foot">
      <div className="dlp-info">
      <div className="dlp-meta">
        {unfinished && <span className="dlp-pct">{Math.floor(r.progress * 100)}%</span>}
        <span>{unfinished && !torrent ? tr('{done} of {size}', { done: size(r.done), size: size(r.size) }) : size(r.size)}</span>
        {torrent && (unfinished || uploaded !== undefined) && (
          <span className="dlp-flows">
            {/* Once it is all here, the size already says how much came down. */}
            {unfinished && <Flow dir="down" label={tr('Downloaded')}>{size(r.done)}</Flow>}
            {uploaded !== undefined && <Flow dir="up" label={tr('Uploaded')}>{size(uploaded)}</Flow>}
          </span>
        )}
        {r.category && <span className="dlp-tag">{r.category}</span>}
        {many && <span>{r.client.label}</span>}
        {r.added && <span>{r.history ? tr('finished {when}', { when: agoLong(r.added) }) : tr('added {when}', { when: agoLong(r.added) })}</span>}
      </div>
      {r.error && <p className="dlp-error crit-text">{r.error}</p>}
      </div>
      {(r.kind === 'torrent' || !ro) && (
        <div className="dlp-actions">
          {r.kind === 'torrent' && (
            <Button kind="word" className="dlp-details-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              {open ? tr('Hide details') : tr('Details')}
            </Button>
          )}
          {!ro && (
          <>
          {canResume && (
            <Button kind="word" busy={busy} onClick={() => onAct('resume')}>
              {tr('Resume')}
            </Button>
          )}
          {canPause && !canResume && (
            <Button kind="word" busy={busy} onClick={() => onAct('pause')}>
              {tr('Pause')}
            </Button>
          )}
          {r.history ? (
            <HoldButton className="text-button" label={tr('Remove {name} from the history', { name: r.name })} hint={tr('Hold to remove it from the history. The files stay.')} onConfirm={() => onAct('remove')}>
              {tr('Remove from history')}
            </HoldButton>
          ) : r.kind === 'usenet' ? (
            <HoldButton className="text-button" danger label={tr('Remove {name}', { name: r.name })} hint={tr('Hold to remove it, with what it has downloaded so far.')} onConfirm={() => onAct('remove')}>
              {tr('Remove')}
            </HoldButton>
          ) : (
            <>
              <HoldButton className="text-button" label={tr('Remove {name}', { name: r.name })} hint={tr('Hold to remove. The files stay.')} onConfirm={() => onAct('remove')}>
                {tr('Remove')}
              </HoldButton>
            </>
          )}
          </>
          )}
        </div>
      )}
      </div>
      <SaidHere said={failed} at={keyOf(r)} />
      {open && <TorrentPanel r={r} ro={ro} onDelete={() => onAct('delete')} />}
    </li>
  );
}

/** A speed or an amount with a small arrow: down is what came in, up is what went out. */
function Flow({ dir, label, children }: { dir: 'down' | 'up'; label: string; children: string }) {
  return (
    <span className={`dlp-flow is-${dir}`}>
      <svg viewBox="0 0 10 10" width="9" height="9" aria-hidden>
        <path d={dir === 'down' ? 'M5 1.5v7M2 5.5l3 3 3-3' : 'M5 8.5v-7M2 4.5l3-3 3 3'} />
      </svg>
      <span className="sr-only">{label} </span>
      {children}
    </span>
  );
}

const PRIORITY: [FilePriority, string][] = [
  ['skip', msg('Skip')],
  ['normal', msg('Normal')],
  ['high', msg('High')],
];
const MB = 1_000_000;

/** One torrent opened up: category, its own speed limits, and each file with its priority. */
function TorrentPanel({ r, ro, onDelete }: { r: Row; ro: boolean; onDelete: () => void }) {
  const base = `/api/downloads/${r.client.id}/entries/${encodeURIComponent(r.id)}`;
  const { data, err, reload } = useList<TorrentDetail>(`${base}/detail`);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const [fail, setFail] = useState('');
  const [down, setDown] = useState('');
  const [up, setUp] = useState('');
  const mbs = (b: number) => (b > 0 ? String(Math.round((b / MB) * 10) / 10) : '');
  useEffect(() => {
    if (!data) return;
    setDown(mbs(data.limits.down));
    setUp(mbs(data.limits.up));
  }, [data]);

  async function set(what: 'files' | 'category' | 'limits', body: object, done: string) {
    setBusy(true);
    setSaid('');
    setFail('');
    try {
      await sendOrThrow(`${base}/set/${what}`, { body, ms: 30_000 });
      setSaid(done);
      reload();
    } catch (e) {
      setFail((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (err) return <div className="dlp-panel"><LoadFailed text={err} retry={reload} /></div>;
  if (!data) return <div className="dlp-panel dlp-loading" aria-busy="true" />;
  const bytes = (v: string) => Math.round((Number(v.replace(',', '.')) || 0) * MB);
  const changed = bytes(down) !== data.limits.down || bytes(up) !== data.limits.up;
  return (
    <div className="dlp-panel">
      <p className="dlp-raw">{breakable(r.name)}</p>
      {(r.tracker || r.ratio !== undefined) && (
        <p className="dlp-panel-facts">
          {r.tracker && (
            <>
              <span>{tr('Tracker')}</span> {r.tracker}
            </>
          )}
          {r.ratio !== undefined && <span className="dlp-ratio">{tr('ratio {n}', { n: r.ratio.toFixed(2) })}</span>}
        </p>
      )}
      <div className="dlp-settings">
        {data.categories && (
          <label className="dlp-setting">
            <span>{tr('Category')}</span>
            <select className="field" disabled={ro || busy} value={data.category ?? ''} onChange={(e) => void set('category', { category: e.target.value }, tr('Category set.'))}>
              <option value="">{tr('None')}</option>
              {data.categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        )}
        <form
          className="dlp-limits"
          onSubmit={(e) => {
            e.preventDefault();
            void set('limits', { limits: { down: bytes(down), up: bytes(up) } }, tr('Speed limits saved.'));
          }}
        >
          <label className="dlp-setting">
            <span>{tr('Download limit, MB/s')}</span>
            <input className="field" inputMode="decimal" placeholder={tr('None')} value={down} disabled={ro} onChange={(e) => setDown(e.target.value)} />
          </label>
          <label className="dlp-setting">
            <span>{tr('Upload limit, MB/s')}</span>
            <input className="field" inputMode="decimal" placeholder={tr('None')} value={up} disabled={ro} onChange={(e) => setUp(e.target.value)} />
          </label>
          {!ro && (
            <Button type="submit" busy={busy} disabled={!changed}>
              {tr('Save')}
            </Button>
          )}
        </form>
      </div>
      {said && (
        <p className="req-done" role="status">
          {said}
        </p>
      )}
      {fail && (
        <p className="crit-text" role="alert">
          {fail}
        </p>
      )}
      <div className="dlp-files-head">
        <span className="lib-total">{tr('{n} files', { n: data.files.length })}</span>
        {!ro && data.files.length > 1 && (
          <select
            className="field"
            aria-label={tr('Set every file to')}
            value=""
            disabled={busy}
            onChange={(e) => e.target.value && void set('files', { files: data.files.map((f) => f.index), priority: e.target.value }, tr('Every file set to {priority}.', { priority: tr(PRIORITY.find((p) => p[0] === e.target.value)![1]) }))}
          >
            <option value="">{tr('Set every file to…')}</option>
            {PRIORITY.map(([p, label]) => (
              <option key={p} value={p}>
                {tr(label)}
              </option>
            ))}
          </select>
        )}
      </div>
      <ul className="dlp-files">
        {data.files.map((f) => (
          <li key={f.index} className={f.priority === 'skip' ? 'is-skipped' : ''}>
            <div className="dlp-file">
              <span className="dlp-file-name">{breakable(f.name)}</span>
              <span className="lib-total">{f.progress < 1 && f.priority !== 'skip' ? tr('{pct}% of {size}', { pct: Math.floor(f.progress * 100), size: size(f.size) }) : size(f.size)}</span>
            </div>
            {ro ? (
              <span className="lib-total">{tr(PRIORITY.find((p) => p[0] === f.priority)![1])}</span>
            ) : (
              <select className="field" aria-label={tr('Priority of {name}', { name: f.name })} value={f.priority} disabled={busy} onChange={(e) => void set('files', { files: [f.index], priority: e.target.value }, tr('{name} set to {priority}.', { name: f.name, priority: tr(PRIORITY.find((p) => p[0] === e.target.value)![1]) }))}>
                {PRIORITY.map(([p, label]) => (
                  <option key={p} value={p}>
                    {tr(label)}
                  </option>
                ))}
              </select>
            )}
          </li>
        ))}
      </ul>
      {!ro && !r.history && (
        <div className="dlp-panel-end">
          <HoldButton className="text-button" danger label={tr('Remove {name} and delete its files', { name: r.name })} hint={tr('Hold to remove it and delete its files.')} onConfirm={onDelete}>
            {tr('Remove and delete files')}
          </HoldButton>
        </div>
      )}
    </div>
  );
}

function AltSpeed({ client }: { client: DownloadClient }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  return (
    <>
      <Button kind="word"
        busy={busy}
        onClick={async () => {
          setBusy(true);
          setErr((await sendOr(`/api/downloads/${client.id}/altspeed`, { act: true, ms: 30_000 })) ?? '');
          setBusy(false);
        }}
      >
        {client.data.altSpeed ? tr('Full speed') : tr('Limit speed')}
      </Button>
      {err && <span className="crit-text" role="alert">{err}</span>}
    </>
  );
}

/** Which clients take this: torrents to a torrent client, NZBs to a usenet one. */
function fits(c: DownloadClient, what: string): boolean {
  const usenet = c.data.kind === 'usenet';
  if (/^magnet:/i.test(what) || /\.torrent$/i.test(what)) return !usenet;
  if (/\.nzb(\?|$)/i.test(what)) return usenet;
  return true;
}

function AddDownload({ clients, onAdded }: { clients: DownloadClient[]; onAdded: (name: string) => void }) {
  const [link, setLink] = useState('');
  const [to, setTo] = useState<DownloadClientId | ''>('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const pick = (what: string) => clients.filter((c) => fits(c, what));
  const target = (what: string) => pick(what).find((c) => c.id === to) ?? pick(what)[0];
  const options = pick(link.trim());

  async function send(c: DownloadClient | undefined, body: object, name: string) {
    if (!c) return setErr(tr('No client here takes that.'));
    setBusy(true);
    setErr('');
    try {
      await sendOrThrow(`/api/downloads/${c.id}/add`, { body, act: true, ms: 30_000 });
      setLink('');
      onAdded(name);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function upload(f: File) {
    if (f.size > 10 * 1024 * 1024) return setErr(tr('Files can be up to 10 MB'));
    const data = btoa(Array.from(new Uint8Array(await f.arrayBuffer()), (b) => String.fromCharCode(b)).join(''));
    await send(target(f.name), { name: f.name, data }, f.name);
  }

  const linkName = (u: string) => decodeURIComponent((/[?&]dn=([^&]+)/.exec(u)?.[1] ?? '').replace(/\+/g, ' ')) || u.split('/').pop() || u;
  // A phone keeps the form behind one button, so the list starts a row higher.
  if (phone && !open && !link && !err && !busy)
    return (
      <Button className="dlp-add-open" aria-expanded={false} onClick={() => setOpen(true)}>
        {tr('Add a download')}
      </Button>
    );
  return (
    <form
      className="dlp-add"
      onSubmit={(e) => {
        e.preventDefault();
        const u = link.trim();
        if (u) void send(target(u), { url: u }, linkName(u));
      }}
    >
      <input className="field" autoFocus={phone && open} value={link} onChange={(e) => setLink(e.target.value)} placeholder={tr('Magnet link or web address')} aria-label={tr('Magnet link or web address')} autoComplete="off" spellCheck={false} />
      {options.length > 1 && (
        <select className="field" aria-label={tr('Send to')} value={target(link.trim())?.id ?? ''} onChange={(e) => setTo(e.target.value as DownloadClientId)}>
          {options.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      )}
      <Button kind="plain" type="submit" busy={busy} disabled={!link.trim()}>
        {busy ? tr('Adding') : tr('Add')}
      </Button>
      <Button busy={busy} onClick={() => file.current?.click()}>
        {tr('Add a file')}
      </Button>
      <input ref={file} type="file" hidden accept=".torrent,.nzb,application/x-bittorrent,application/x-nzb" onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (f) void upload(f);
      }} />
      {err && (
        <span className="crit-text" role="alert">
          {err}
        </span>
      )}
    </form>
  );
}
