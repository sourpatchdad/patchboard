// Ad blocking: Pi-hole and AdGuard Home. How blocking stands with a timed
// pause, the query log with Allow and Block on each domain, and your own
// lists. The log is read from the blocker while the page is open.

import { Button } from '../components/Button.tsx';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { focusLost, pageHeading } from '../lib/focus.ts';
import { PAGE_SOURCES } from '../../shared/feeds.ts';
import type { DnsBlockedBy, DnsData, DnsLists, DnsLog, DnsQuery } from '../../shared/types.ts';
import { Empty } from '../components/ui.tsx';
import { clock } from '../lib/format.ts';
import { msg, t as tr } from '../lib/i18n.ts';
import { locale } from '../lib/region.ts';
import { LoadFailed } from '../components/LoadFailed.tsx';
import { ask, useList } from '../lib/live-list.ts';
import { useSource, useStore } from '../lib/store.tsx';
import { useUrlChoice } from '../lib/url.ts';
import { PageSkeleton } from '../components/PageSkeleton.tsx';
import { Behind, NotSetUp, PageHead } from '../components/PageHead.tsx';
import { Segmented } from '../components/Segmented.tsx';
import { Result, SaidHere, withGone, type Said } from '../components/Result.tsx';

type Id = 'pihole' | 'adguard';
const NAMES: Record<Id, string> = { pihole: 'Pi-hole', adguard: 'AdGuard Home' };
type View = 'queries' | 'lists';
const VIEWS: [View, string][] = [
  ['queries', msg('Queries')],
  ['lists', msg('Your lists')],
];
const BY: Record<DnsBlockedBy, string> = {
  list: msg('Blocked by a blocklist'),
  yours: msg('Blocked by your list'),
  rule: msg('Blocked by a rule'),
  upstream: msg('Blocked upstream'),
  service: msg('Blocked service'),
  safety: msg('Blocked by safe browsing'),
};

const SAID = {
  allow: msg('Allowed {domain}.'),
  block: msg('Blocked {domain}.'),
  forget: msg('Took {domain} off your lists.'),
};

export function Blocking() {
  const { snap } = useStore();
  const ro = !!snap?.readOnly;
  const pihole = useSource<DnsData>('pihole');
  const adguard = useSource<DnsData>('adguard');
  const ids = ([['pihole', pihole], ['adguard', adguard]] as const).filter(([, s]) => s.state).map(([id]) => id);
  const [on, setOn] = useUrlChoice<Id>('on', ids, ids[0] ?? 'pihole');
  const [view, setView] = useUrlChoice<View>('view', VIEWS.map((v) => v[0]), 'queries');
  const [said, setSaid] = useState<Said | null>(null);
  const [lists, setLists] = useState<DnsLists | null>(null);
  const [show, setShow] = useUrlChoice<'all' | 'blocked'>('show', ['all', 'blocked'], 'all');
  const [q, setQ] = useState('');

  useEffect(() => setSaid(null), [view, on]);
  // Allow and Block in the log need to know what's already on your lists.
  const listed = useList<DnsLists>(ids.length ? `/api/dns/${on}/domains` : null);
  useEffect(() => setLists(listed.data), [listed.data]);

  if (!snap) return <PageSkeleton className="blocking-page" title={tr('Ad blocking')} />;
  if (!ids.length)
    return (
      <NotSetUp className="blocking-page" title={tr('Ad blocking')} sources={PAGE_SOURCES['/blocking']}>
        {tr('Pi-hole and AdGuard Home are not set up.')}
      </NotSetUp>
    );

  async function put(domain: string, action: 'allow' | 'block' | 'forget', at = '') {
    setSaid(null);
    try {
      const r = await ask<{ domain: string }>(`/api/dns/${on}/domains/${action}`, { domain });
      setSaid({ at, done: tr(SAID[action], { domain: r.domain }) });
      listed.reload();
      return true;
    } catch (e) {
      setSaid({ at, failed: (e as Error).message });
      return false;
    }
  }

  return (
    <div className="page blocking-page">
      <PageHead title={tr('Ad blocking')} />
      <Behind sources={['pihole', 'adguard']} />
      <ul className="dlp-clients" aria-label={tr('Blockers')}>
        {ids.map((id) => (
          <Status key={id} id={id} data={(id === 'pihole' ? pihole : adguard).data} ro={ro} />
        ))}
      </ul>
      <div className="page-toolbar blk-toolbar">
        <Segmented label={tr('Show')} options={VIEWS.map(([v, words]) => [v, tr(words)] as const)} value={view} onChange={setView} />
        {view === 'queries' && (
          <Segmented label={tr('Queries')} options={[['all', tr('All')], ['blocked', tr('Blocked')]]} value={show} onChange={setShow} />
        )}
        {ids.length > 1 && (
          <Segmented label={tr('Blocker')} options={ids.map((id) => [id, NAMES[id]] as const)} value={on} onChange={setOn} />
        )}
        {view === 'queries' && <input className="field" type="search" placeholder={tr('Filter by domain')} aria-label={tr('Filter by domain')} value={q} onChange={(e) => setQ(e.target.value)} />}
      </div>
      <Result done={said?.done} failed={said?.failed} />
      {view === 'queries' && <Queries id={on} q={q} blocked={show === 'blocked'} lists={lists} ro={ro} put={put} said={said} />}
      {view === 'lists' && <Lists lists={lists} loadErr={listed.err} ro={ro} put={put} said={said} />}
    </div>
  );
}

function Status({ id, data, ro }: { id: Id; data: DnsData | null; ro: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!data) return null;
  async function act(action: string) {
    setBusy(true);
    setErr('');
    try {
      await ask(`/api/dns/${id}/${action}`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const n = (x: number) => x.toLocaleString(locale());
  return (
    <li>
      <strong>{NAMES[id]}</strong>
      <span className={`dlp-client-state ${data.protecting ? '' : 'warn-text'}`}>
        {data.protecting ? tr('{pct}% of {n} queries blocked today', { pct: data.pct, n: n(data.queries) }) : data.resumesAt ? tr('Paused until {time}', { time: clock(data.resumesAt) }) : tr('Off, with no timer')}
      </span>
      {err && <span className="crit-text" role="alert">{err}</span>}
      {!ro && (
        <span className="dlp-client-actions">
          {data.protecting ? (
            // A group, so a screen reader says "Pause" before "5 min".
            <span className="dlp-pause" role="group" aria-label={tr('Pause')}>
              <span className="lib-total" aria-hidden>{tr('Pause')}</span>
              {[5, 30, 60].map((m) => (
                <Button kind="word" key={m} busy={busy} onClick={() => void act(`pause-${m}`)}>
                  {m < 60 ? tr('{n} min', { n: m }) : tr('1 h')}
                </Button>
              ))}
            </span>
          ) : (
            <Button kind="word" busy={busy} onClick={() => void act('resume')}>
              {tr('Turn back on')}
            </Button>
          )}
        </span>
      )}
    </li>
  );
}

type Put = (domain: string, action: 'allow' | 'block' | 'forget', at?: string) => Promise<boolean>;

const PAGE = 30;

function Queries({ id, q, blocked, lists, ro, put, said }: { id: Id; q: string; blocked: boolean; lists: DnsLists | null; ro: boolean; put: Put; said: Said | null }) {
  const [term, setTerm] = useState('');
  // Ask the blocker once typing stops, not on every key.
  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const params = new URLSearchParams();
  if (term) params.set('q', term);
  if (blocked) params.set('blocked', '1');
  const { data, err, reload } = useList<DnsLog>(`/api/dns/${id}/log?${params}`, 10_000);
  const [busy, setBusy] = useState('');
  // The log refreshes every ten seconds with hundreds of lines: the newest
  // page shows, and the rest wait behind Show more.
  const [more, setMore] = useState(PAGE);
  useEffect(() => setMore(PAGE), [term, blocked, id]);

  async function act(qr: DnsQuery, action: 'allow' | 'block') {
    setBusy(qr.id);
    if (await put(qr.domain, action, qr.id)) setTimeout(reload, 500);
    setBusy('');
  }

  return (
    <>
      {/* One refresh that failed doesn't take the lines away. */}
      {err && <LoadFailed text={err} retry={reload} />}
      {!data ? (
        !err && <div className="dlp-loading" aria-busy="true" />
      ) : !data.queries.length ? (
        <Empty>{term ? tr('No queries match.') : tr('No queries yet.')}</Empty>
      ) : (
        <>
          <ul className="lib-list blk-log">
            {data.queries.slice(0, more).map((qr) => {
              const allowed = lists?.allow.includes(qr.domain);
              return (
                <li key={qr.id} className={`lib-row no-art ${qr.blocked ? 'is-blocked' : ''}`}>
                  <div className="lib-body">
                    <span className="lib-title blk-domain">{qr.domain}</span>
                    <div className="dlp-meta">
                      <span>{qr.client}</span>
                      <span>{clock(qr.at)}</span>
                      {qr.blocked ? <span className="blk-why">{tr(BY[qr.by ?? 'list'])}</span> : allowed && <span>{tr('Allowed by your list')}</span>}
                    </div>
                    <SaidHere said={said} at={qr.id} />
                  </div>
                  {!ro && (
                    <div className="lib-actions">
                      {qr.blocked ? (
                        <Button busy={busy === qr.id} onClick={() => void act(qr, 'allow')}>
                          {tr('Allow')}
                        </Button>
                      ) : (
                        !allowed && (
                          <Button busy={busy === qr.id} onClick={() => void act(qr, 'block')}>
                            {tr('Block')}
                          </Button>
                        )
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {data.queries.length > more && (
            <div className="dlp-more">
              <Button onClick={() => setMore((m) => m + PAGE)}>
                {tr('Show {n} more', { n: Math.min(PAGE, data.queries.length - more) })}
              </Button>
              <span className="lib-total">{tr('{shown} of {total}', { shown: more, total: data.queries.length })}</span>
            </div>
          )}
        </>
      )}
    </>
  );
}

function Lists({ lists, loadErr, ro, put, said }: { lists: DnsLists | null; loadErr: string; ro: boolean; put: Put; said: Said | null }) {
  const [domain, setDomain] = useState('');
  const [busy, setBusy] = useState(false);

  async function add(e: FormEvent, action: 'allow' | 'block') {
    e.preventDefault();
    if (!domain.trim()) return;
    setBusy(true);
    if (await put(domain, action)) setDomain('');
    setBusy(false);
  }

  // The last one taken off, said in the place it left.
  const [gone, setGone] = useState<{ title: string; index: number; domain: string } | null>(null);

  const lost = useRef<{ list: Element | null; index: number } | null>(null);
  async function take(title: string, index: number, d: string) {
    const list = document.activeElement?.closest('ul') ?? null;
    setGone({ title, index, domain: d });
    if (await put(d, 'forget', `list:${d}`)) lost.current = { list, index };
  }
  // Its button goes with it: on to the row that took its place.
  useEffect(() => {
    if (!lost.current) return;
    const { list, index } = lost.current;
    lost.current = null;
    const row = (i: number) => list?.children[i]?.querySelector('button');
    focusLost(() => row(index + 1), () => row(index - 1), pageHeading);
  }, [lists]);

  if (loadErr) return <p className="crit-text" role="alert">{loadErr}</p>;
  if (!lists) return <div className="dlp-loading" aria-busy="true" />;
  const section = (title: string, domains: string[]) => (
    <section className="blk-list">
      <h2 className="media-server-name">
        {title} <span className="lib-total">{domains.length}</span>
      </h2>
      {domains.length === 0 ? (
        <Empty>{tr('None yet.')}</Empty>
      ) : (
        <ul className="lib-list">
          {withGone(domains.map((d) => (
            <li key={d} className="lib-row no-art">
              <div className="lib-body">
                <span className="lib-title blk-domain">{d}</span>
                <SaidHere said={said} at={`list:${d}`} />
              </div>
              {!ro && (
                <div className="lib-actions">
                  <Button kind="word" onClick={() => void take(title, domains.indexOf(d), d)}>
                    {tr('Remove')}
                  </Button>
                </div>
              )}
            </li>
          )), gone && gone.title === title && said?.at === `list:${gone.domain}` && !domains.includes(gone.domain) ? { index: gone.index, row: <li key="gone" className="lib-gone"><p className="req-done said-here">{said.done}</p></li> } : null)}
        </ul>
      )}
    </section>
  );
  return (
    <>
      {!ro && (
        <form className="blk-add" onSubmit={(e) => void add(e, 'block')}>
          <input className="field" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="ads.example.com" aria-label={tr('Domain')} autoComplete="off" autoCapitalize="off" spellCheck={false} inputMode="url" />
          <Button busy={busy} disabled={!domain.trim()} onClick={(e) => void add(e, 'allow')}>
            {tr('Allow')}
          </Button>
          <Button kind="plain" type="submit" busy={busy} disabled={!domain.trim()}>
            {tr('Block')}
          </Button>
        </form>
      )}
      <div className="blk-lists">
        {section(tr('Allowed'), lists.allow)}
        {section(tr('Blocked'), lists.deny)}
      </div>
      {!!lists.other && <p className="lib-total">{tr('{n} other rules in AdGuard stay as they are.', { n: lists.other })}</p>}
    </>
  );
}
