// A reader over Miniflux. With nothing open, the page is today's edition: a
// lead story, then a few from each category, each with a way to the rest. With
// an article open, the list sits beside it so the next one is a click away.
// Opening an entry marks it read. Keyboard: j/k next/previous, o open
// original, u back to the edition.

import { Button } from '../components/Button.tsx';
import { sendOrThrow } from '../lib/send.ts';
import { getAppearance } from '../lib/appearance.ts';
import { HoldButton } from '../components/Hold.tsx';
import DOMPurify from 'dompurify';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { FeedEntry, FeedsResponse } from '../../shared/types.ts';
import { Back, Behind, NotSetUp, PageHead } from '../components/PageHead.tsx';
import { CustomizePage } from '../components/PageCustomize.tsx';
import { Ago, Empty } from '../components/ui.tsx';
import { Segmented } from '../components/Segmented.tsx';
import { t, tx } from '../lib/i18n.ts';
import { count } from '../lib/format.ts';
import { usePhone } from '../lib/phone.ts';
import { useNow, useStore } from '../lib/store.tsx';
import { useUrlChoice } from '../lib/url.ts';
import { useEdgeFade } from '../lib/edge-fade.ts';
import { locale } from '../lib/region.ts';

type FeedSort = 'newest' | 'oldest' | 'quick';

// Feed boilerplate that says nothing about the article: Hacker News feeds'
// link lines and counts, and affiliate notices that lead some articles.
const BOILERPLATE = [/\b(?:Article|Comments) URL:\s*\S+/gi, /\bPoints:\s*\d+/gi, /#\s*Comments:\s*\d+/gi, /^We may earn a commission from links on this page\.?/i];

/** Plain text from article HTML, for a card excerpt. DOMParser never runs scripts. */
function excerpt(html: string | undefined, max = 220): string {
  if (!html) return '';
  // A space at each block's end, so paragraphs don't run together as text.
  const spaced = html.replace(/<\/(?:p|div|li|h[1-6]|blockquote)>|<br\s*\/?>/gi, '$& ');
  let text = (new DOMParser().parseFromString(spaced, 'text/html').body.textContent ?? '').replace(/\s+/g, ' ').trim();
  for (const re of BOILERPLATE) text = text.replace(re, ' ').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max).replace(/\s\S*$/, '')}...` : text;
}

// Links inside articles always leave the dashboard in a new tab.
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

/** A card's picture; hides itself if the publisher's image fails. */
function Thumb({ src, className }: { src?: string; className: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return null;
  return <img className={className} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
}

const post = (url: string, body: unknown): Promise<unknown> => sendOrThrow(url, { body });

export function Feeds() {
  const { snap } = useStore();
  // Read inside the stable markRead callback, so it follows the live value.
  const household = useRef(false);
  household.current = !!snap?.household;
  // On a phone the categories scroll sideways and fade at the edge while more wait.
  const catsRef = useRef<HTMLDivElement>(null);
  useEdgeFade(catsRef);
  const now = useNow();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<FeedsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Why marking read or unread failed. */
  const [unsaved, setUnsaved] = useState('');
  const [read, setRead] = useState<Set<number>>(new Set());
  /** Articles put back with Keep unread: opening them doesn't mark them read again. */
  const [kept, setKept] = useState<Set<number>>(new Set());
  const keepUnread = (id: number) => {
    setKept((k) => new Set([...k, id]));
    setRead((r) => {
      const n = new Set(r);
      n.delete(id);
      return n;
    });
    post('/api/feeds/read', { ids: [id], unread: true }).then(() => setUnsaved(''), (e: Error) => setUnsaved(e.message));
  };
  const [sort, setSort] = useUrlChoice<FeedSort>('sort', ['newest', 'oldest', 'quick'], 'newest');
  const category = params.get('cat') ?? 'All';
  // Narrowing beyond a category: one feed, a time window, words in the title.
  const feedId = Number(params.get('feed')) || undefined;
  const since = params.get('since') === 'day' || params.get('since') === 'week' ? params.get('since')! : '';
  const query = params.get('q') ?? '';
  const [typed, setTyped] = useState(query);
  const filtered = !!(feedId || since || query);
  const readerRef = useRef<HTMLElement>(null);
  /** Phones fold search, feed, time and sort behind one button. */
  const [filtersOpen, setFiltersOpen] = useState(false);
  const selectedId = Number(params.get('e')) || null;

  const fp = snap?.pages?.feeds;
  const cats = useMemo(() => (data?.categories ?? []).filter((c) => !fp?.hideCategories?.includes(c.title)), [data, fp]);
  const catId = category === 'All' ? undefined : data?.categories.find((c) => c.title === category)?.id;

  const load = useCallback(async (id?: number) => {
    try {
      const q = new URLSearchParams({ status: 'unread' });
      if (id) q.set('cat', String(id));
      if (feedId) q.set('feed', String(feedId));
      if (since) q.set('since', since);
      if (query) q.set('q', query);
      const res = await fetch(`/api/feeds?${q}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      setData(body as FeedsResponse);
      setRead(new Set());
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [feedId, since, query]);

  // New articles arrive on their own: every two minutes while the tab is in
  // front, never while an article is open, so nothing moves under you.
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === 'visible' && !selectedId) void load(catId);
    }, 120_000);
    return () => clearInterval(t);
  }, [load, catId, selectedId]);

  // Search as you type, after a pause.
  useEffect(() => {
    if (typed === query) return;
    const t = setTimeout(() => setFilter('q', typed.trim()), 350);
    return () => clearTimeout(t);
  }, [typed]);

  const setFilter = (key: 'feed' | 'since' | 'q', value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('e');
    setParams(next, { replace: true });
  };

  const clearFilters = () => {
    const next = new URLSearchParams(params);
    for (const k of ['feed', 'since', 'q', 'e']) next.delete(k);
    setTyped('');
    setParams(next, { replace: true });
  };

  // Reload when the category changes. The first load has no id yet; it brings the category list.
  useEffect(() => {
    void load(catId);
  }, [load, catId]);

  const setCategory = (c: string) => {
    const next = new URLSearchParams(params);
    if (c === 'All') next.delete('cat');
    else next.set('cat', c);
    next.delete('e');
    setParams(next, { replace: true });
  };

  const visible = useMemo(() => {
    const list = (data?.entries ?? []).filter(
      (e) => !fp?.hideFeeds?.includes(e.feed) && !fp?.hideCategories?.includes(e.category) && (category === 'All' || e.category === category),
    );
    const t = (e: FeedEntry) => Date.parse(e.publishedAt);
    if (sort === 'oldest') list.sort((a, b) => t(a) - t(b));
    else if (sort === 'quick') list.sort((a, b) => (a.readingTime || 99) - (b.readingTime || 99) || t(b) - t(a));
    else list.sort((a, b) => t(b) - t(a));
    return list;
  }, [data, fp, category, sort]);

  const selected = visible.find((e) => e.id === selectedId) ?? data?.entries.find((e) => e.id === selectedId) ?? null;

  const markRead = useCallback((ids: number[]) => {
    if (!ids.length) return;
    setRead((prev) => new Set([...prev, ...ids]));
    // A household device keeps what it read to itself; the unread count is the owner's.
    if (!household.current) post('/api/feeds/read', { ids }).catch(() => {/* It stays unread in Miniflux, and says so on the next load. */});
  }, []);

  async function markAll() {
    // A filtered view marks only what it shows; the whole category stays as it is.
    if (filtered) {
      markRead(unreadShown.map((e) => e.id));
      return;
    }
    try {
      await post('/api/feeds/read-all', { category: catId });
      setUnsaved('');
      await load(catId);
    } catch (err) {
      setUnsaved((err as Error).message);
    }
  }

  const select = useCallback(
    (id: number | null) => {
      const next = new URLSearchParams(params);
      if (id) next.set('e', String(id));
      else next.delete('e');
      setParams(next, { replace: !!selectedId });
      if (id && !kept.has(id)) markRead([id]);
      readerRef.current?.scrollTo({ top: 0 });
      // On a phone the page itself scrolls: open the article at its top.
      if (matchMedia('(max-width: 760px)').matches) window.scrollTo({ top: 0 });
      // Focus follows into the article, however it was opened: the next Tab
      // starts there, and a screen reader reads its title.
      if (id) setTimeout(() => document.getElementById('reader-title')?.focus({ preventScroll: true }), 30);
    },
    [params, setParams, markRead, selectedId, kept],
  );

  /** Back to the edition, with focus on the article you left, or its top once that one is read. */
  const back = useCallback(() => {
    const left = selectedId;
    select(null);
    setTimeout(() => (document.querySelector<HTMLElement>(`[data-entry="${left}"]`) ?? document.querySelector<HTMLElement>('[data-entry]'))?.focus(), 30);
  }, [selectedId, select]);

  // Mark read when arriving from Home with ?e= already set.
  useEffect(() => {
    if (selectedId && !read.has(selectedId) && !kept.has(selectedId) && data?.entries.some((e) => e.id === selectedId)) markRead([selectedId]);
  }, [selectedId, data, read, kept, markRead]);

  useEffect(() => {
    let gAt = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (!getAppearance().keys) return;
      if (e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (document.querySelector('.palette')) return;
      // "g k" and "g u" go to pages: the key after g belongs to the shortcut, not to Reading.
      if (e.key === 'g') {
        gAt = Date.now();
        return;
      }
      if (Date.now() - gAt < 1200) {
        gAt = 0;
        return;
      }
      const idx = visible.findIndex((x) => x.id === selectedId);
      if (e.key === 'j' || e.key === 'k') {
        select(visible[e.key === 'j' ? Math.min(idx + 1, visible.length - 1) : Math.max(idx - 1, 0)]?.id ?? null);
      }
      else if (e.key === 'o' && selected) window.open(selected.url, '_blank', 'noopener');
      else if (e.key === 'u' || (e.key === 'Escape' && selected)) {
        back();
      }
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, selectedId, selected, select, back]);

  const html = useMemo(
    () => (selected?.content ? DOMPurify.sanitize(selected.content, { ADD_ATTR: ['target'], FORBID_TAGS: ['style', 'form'] }) : ''),
    [selected],
  );

  if (snap && !snap.sources.miniflux && !snap.demo) {
    return (
      <NotSetUp className="reading-page" title={t('Reading')} sources={['miniflux']}>
        {t('Miniflux is not set up.')}
      </NotSetUp>
    );
  }

  // Miniflux's own count, less what you've opened here since loading.
  const total = data ? Math.max(0, data.total - [...read].filter((id) => data.entries.some((e) => e.id === id)).length) : null;
  // Each category's count drops as you read, the same way the total does.
  const unreadIn = (c: { title: string; unread: number }) =>
    Math.max(0, c.unread - (data?.entries.filter((e) => e.category === c.title && read.has(e.id)).length ?? 0));
  const unreadShown = visible.filter((e) => !read.has(e.id));
  const allFeeds = [...new Set([...(data?.entries ?? []).map((e) => e.feed), ...(fp?.hideFeeds ?? [])])].sort();
  const allCats = [...new Set([...(data?.categories ?? []).map((c) => c.title), ...(fp?.hideCategories ?? [])])].sort();

  return (
    <div className={`reader-layout ${selected ? 'has-selection' : 'is-edition'}`}>
      <aside className="reader-list" aria-label={selected ? t('Unread articles') : t('Reading')}>
        <PageHead title={t('Reading')} about={total == null ? '' : category !== 'All' ? t('{n} unread in {name}', { n: count(total), name: category }) : t('{n} unread', { n: count(total) })}>
          <CustomizePage
            page="feeds"
            title="Reading"
            lists={[
              { key: 'hideCategories', title: t('Categories'), note: t('Tap a category to hide it, here and on Home.'), items: allCats },
              { key: 'hideFeeds', title: t('Feeds'), note: t('Tap a feed to hide it. Feeds show here once they have unread articles.'), items: allFeeds },
            ]}
          />
        </PageHead>
        <Behind sources={['miniflux']} />

        {cats.length > 1 && (
          <div ref={catsRef} className="feeds-cats" role="group" aria-label={t('Categories')}>
            <button type="button" aria-pressed={category === 'All'} className="chip" onClick={() => setCategory('All')}>
              {t('All')}
            </button>
            {cats.map((c) => (
              <button key={c.id} type="button" aria-pressed={c.title === category} className="chip" onClick={() => setCategory(c.title)} disabled={!unreadIn(c) && c.title !== category}>
                {c.title} <span className="chip-count">{count(unreadIn(c))}</span>
              </button>
            ))}
          </div>
        )}

        {/* One block of tools. Wide: search, menus, then sort beside Mark all read.
            Phone: Filter and sort beside Mark all read; the rest opens under them. */}
        <div className={`feeds-tools ${filtersOpen ? 'is-open' : ''}`}>
          <Button className="feeds-filter-toggle" aria-expanded={filtersOpen} aria-controls="feeds-filters" onClick={() => setFiltersOpen((o) => !o)}>
            {filtersOpen ? t('Hide filters') : t('Filter and sort')}
            {!filtersOpen && (filtered || sort !== 'newest') && <span className="chip-count">{[feedId, since, query, sort !== 'newest'].filter(Boolean).length}</span>}
          </Button>
          <div className="feeds-filters" id="feeds-filters">
            <input
              className="field field-small feeds-search"
              type="search"
              placeholder={t('Search titles')}
              aria-label={t('Search titles')}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
            <div className="feeds-selects">
              {(data?.feeds?.length ?? 0) > 1 && (
                <label>
                  <span className="sr-only">{t('Feed')}</span>
                  <select className="field field-small" value={feedId ?? ''} onChange={(e) => setFilter('feed', e.target.value)}>
                    <option value="">{t('All feeds')}</option>
                    {data!.feeds!.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.title} ({count(f.unread)})
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                <span className="sr-only">{t('Published')}</span>
                <select className="field field-small" value={since} onChange={(e) => setFilter('since', e.target.value)}>
                  <option value="">{t('Any time')}</option>
                  <option value="day">{t('Last 24 hours')}</option>
                  <option value="week">{t('Last 7 days')}</option>
                </select>
              </label>
            </div>
            {/* The same sort control as Logs and Stacks. */}
            <Segmented<FeedSort> className="seg-small feeds-sort" label={t('Sort articles')} options={[['newest', t('Newest')], ['oldest', t('Oldest')], ['quick', t('Quick reads')]]} value={sort} onChange={setSort} />
            {filtered && (
              <Button kind="word" className="feeds-clear" onClick={clearFilters}>
                {t('Clear filters')}
              </Button>
            )}
          </div>
          {/* A hold, like every other change that can't be taken back in one tap. */}
          {!snap?.readOnly && (total ?? 0) > 0 && (
            <HoldButton className="button button-quiet feeds-mark" hint={t('Hold to mark {n} read', { n: count((filtered ? unreadShown.length : total) ?? 0) })} onConfirm={() => void markAll()}>
              {t('Mark all read')}
            </HoldButton>
          )}
        </div>

        {error && <Empty>{t("Couldn't load the articles: {error}", { error })}</Empty>}
        {unsaved && <p className="crit-text" role="alert">{unsaved}</p>}
        {!data && !error && <Empty>{t('Loading.')}</Empty>}
        {/* The full list only beside an open article; with none open, the edition is the list. */}
        {selected && (
        <ul className="entries">
          {visible.map((e) => (
            <li key={e.id}>
              <button type="button" data-entry={e.id} className={`entry ${e.id === selectedId ? 'is-selected' : ''} ${read.has(e.id) ? 'is-read' : ''} ${e.image ? 'has-thumb' : ''}`} onClick={() => select(e.id)}>
                <span className="entry-title">{e.title}</span>
                <span className="feed-meta">
                  <span>{e.feed}</span>
                  <Ago at={e.publishedAt} now={now} />
                  {e.readingTime > 0 && <span>{t('{n} min', { n: e.readingTime })}</span>}
                </span>
                <Thumb src={e.image} className="entry-thumb" />
              </button>
            </li>
          ))}
        </ul>
        )}
      </aside>

      <article className="reader" ref={readerRef}>
        {selected ? (
          <>
            <Back onClick={back}>{t('Reading')}</Back>
            <header className="reader-head">
              <p className="reader-feed">
                {selected.feed}, {new Date(selected.publishedAt).toLocaleDateString(locale(), { month: 'long', day: 'numeric' })}
                {selected.readingTime > 0 && `, ${t('{n} min read', { n: selected.readingTime })}`}
              </p>
              <h1 id="reader-title" tabIndex={-1}>{selected.title}</h1>
              <span className="reader-actions">
                <a className="text-button" href={selected.url} target="_blank" rel="noreferrer">
                  {t('Open original')}
                </a>
                {!snap?.readOnly &&
                  (kept.has(selected.id) ? (
                    <span className="reader-kept">{t('Kept unread')}</span>
                  ) : (
                    <Button kind="word" onClick={() => keepUnread(selected.id)}>
                      {t('Keep unread')}
                    </Button>
                  ))}
              </span>
            </header>
            <div className="prose" dangerouslySetInnerHTML={{ __html: html }} />
            {/* The keys j and k, as buttons: the next article without going back to the list. */}
            <nav className="reader-steps" aria-label={t('More articles')}>
              {(() => {
                const at = visible.findIndex((x) => x.id === selected.id);
                const prev = at > 0 ? visible[at - 1] : null;
                const next = at >= 0 && at < visible.length - 1 ? visible[at + 1] : null;
                return (
                  <>
                    <Button disabled={!prev} onClick={() => prev && select(prev.id)}>
                      {t('Previous')}
                    </Button>
                    <Button kind="word" onClick={back}>
                      {t('Back to the edition')}
                    </Button>
                    <Button disabled={!next} onClick={() => next && select(next.id)}>
                      {t('Next')}
                    </Button>
                  </>
                );
              })()}
            </nav>
          </>
        ) : (
          data && (
            <>
              <Edition entries={unreadShown} total={total} now={now} onPick={select} onCategory={setCategory} single={category !== 'All'} filtered={filtered} />
              {data.total > data.entries.length && <p className="feeds-more">{t('Showing the newest {n}. Mark some read to see the rest.', { n: count(data.entries.length) })}</p>}
            </>
          )
        )}
      </article>
    </div>
  );
}

/** Today's edition: the newest story with a picture leads, then each category's
 *  newest few and a way to the rest. One category (or a search) shows everything:
 *  a dozen as cards, the rest as a list. */
function Edition(props: {
  entries: FeedEntry[];
  total: number | null;
  now: number;
  onPick: (id: number) => void;
  onCategory: (c: string) => void;
  single: boolean;
  filtered: boolean;
}) {
  const { entries, total, now, onPick, onCategory, single, filtered } = props;
  const phone = usePhone();
  if (!entries.length)
    return (
      <p className="reader-hint">
        {filtered ? t('Nothing unread matches. Clear the filters to see everything.') : t("You're caught up. New articles show here as Miniflux fetches them.")}
      </p>
    );
  const lead = entries.find((e) => e.image) ?? entries[0];
  const rest = entries.filter((e) => e.id !== lead.id);
  // One topic is the whole list, not a section of three with the rest a tap away.
  const whole = single || filtered || new Set(rest.map((e) => e.category)).size <= 1;
  // A phone's rows are short, so a topic shows five of them where a wide screen shows three cards.
  const each = phone ? 5 : 3;
  const sections: [string, FeedEntry[], number][] = whole
    ? [['', rest.slice(0, 12), 0]]
    : [...rest.reduce((m, e) => m.set(e.category, [...(m.get(e.category) ?? []), e]), new Map<string, FeedEntry[]>())].map(
        ([c, list]) => [c, list.slice(0, each), list.length] as [string, FeedEntry[], number],
      );
  const more = whole ? rest.slice(12) : [];
  return (
    <div className="edition">
      <p className="edition-date">
        {new Date(now).toLocaleDateString(locale(), { weekday: 'long', month: 'long', day: 'numeric' })}
        <span className="keys-only">. {tx('Press {key} to read from the top.', { key: <kbd>j</kbd> })}</span>
      </p>
      <button type="button" className="edition-lead" data-entry={lead.id} onClick={() => onPick(lead.id)}>
        <Thumb src={lead.image} className="edition-lead-img" />
        <span className="edition-lead-text">
          <span className="feed-card-meta">
            <span>{lead.feed}</span>
            <Ago at={lead.publishedAt} now={now} />
          </span>
          <span className="edition-lead-title">{lead.title}</span>
          <span className="feed-card-text">{excerpt(lead.content, 280)}</span>
          {lead.readingTime > 0 && <span className="feed-card-time">{t('{n} min read', { n: lead.readingTime })}</span>}
        </span>
      </button>
      {sections.map(([cat, list, all]) => (
        <section key={cat || 'all'} className="edition-section">
          {cat && (
            <header className="edition-cat-head">
              <h2 className="edition-cat">{cat}</h2>
              {all > list.length && (
                <Button kind="word" onClick={() => onCategory(cat)}>
                  {t('All {n} in {name}', { n: count(all), name: cat })}
                </Button>
              )}
            </header>
          )}
          <ul className="feed-cards">
            {list.map((e) => (
              <li key={e.id}>
                <button type="button" className="feed-card" data-entry={e.id} onClick={() => onPick(e.id)}>
                  <Thumb src={e.image} className="feed-card-img" />
                  <span className="feed-card-meta">
                    <span>{e.feed}</span>
                    <Ago at={e.publishedAt} now={now} />
                  </span>
                  <span className="feed-card-title">{e.title}</span>
                  <span className="feed-card-text">{excerpt(e.content, 140)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {more.length > 0 && (
        <section className="edition-section">
          <h2 className="edition-cat">{t('{n} more', { n: count(more.length) })}</h2>
          <ul className="edition-rest">
            {more.map((e) => (
              <li key={e.id}>
                <button type="button" className="entry" data-entry={e.id} onClick={() => onPick(e.id)}>
                  <span className="entry-title">{e.title}</span>
                  <span className="feed-meta">
                    <span>{e.feed}</span>
                    <Ago at={e.publishedAt} now={now} />
                    {e.readingTime > 0 && <span>{t('{n} min', { n: e.readingTime })}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
