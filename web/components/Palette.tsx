// Command palette (Ctrl/Cmd+K or "/"). One input that reaches every app,
// view, container log, unread article, inbox message and Linkding bookmark,
// with web search as the fallback. Empty, it offers what needs attention and what you picked
// last. Each app is one row: Enter opens it, the right arrow reaches its
// details and logs.

import { sendOr, SLOW_MS } from '../lib/send.ts';
import { INTEGRATIONS } from '../../shared/integrations.ts';
import { tidyTitles } from '../../shared/bookmarks.ts';
import { WIDGET_INFO, type WidgetType } from '../../shared/board.ts';
import { isConnected } from '../lib/connect.ts';
import { needsTerms } from '../board/ready.ts';
import { appLike } from './ServiceSheet.tsx';
import { HELP } from '../lib/docs.ts';
import { useModal } from '../lib/modal.ts';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { FastmailData, LinkdingBookmark, MinifluxData } from '../../shared/types.ts';
import { setAppearance, THEMES } from '../lib/appearance.ts';
import { ask } from '../lib/ask.ts';
import { msg, t, tc } from '../lib/i18n.ts';
import { locale } from '../lib/region.ts';
import { useStore } from '../lib/store.tsx';
import { alertAge, alertTitle, needsYou } from '../lib/attention.ts';
import { containerMap, isExternal, standingOf, stateWord } from '../lib/services.ts';
import { Icon, Led } from './ui.tsx';

interface Item {
  id: string;
  label: string;
  hint: string;
  icon?: string;
  run: () => unknown;
  /** Takes something down: Enter once arms it and says this, Enter again runs it. */
  confirm?: string;
  /** Sorts ahead of its peers, such as an action on a container that's down. */
  boost?: number;
  /** An action's verb, in English and as shown ("start"). It ranks below pages until you type it. */
  verb?: string[];
  /** The container an action is for. */
  on?: string;
  /** More words it answers to, such as an app's container name. */
  terms?: string;
  /** The same thing's other pages, at the end of its row: Details, Logs. */
  subs?: { label: string; logs?: boolean; run: () => unknown }[];
  /** With nothing typed: the heading it sits under. */
  group?: string;
  /** A status light in the icon's place, for what needs attention. */
  led?: 'warn' | 'crit';
}

const RECENT_KEY = 'pb-jump-recent';
const readRecent = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
};
const remember = (id: string) => {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...readRecent().filter((x) => x !== id)].slice(0, 8)));
  } catch {
    /* private window: no memory, no harm */
  }
};
/** Asking for logs ("sonarr logs") lands on the row's Logs. */
const wantsLogs = (q: string) => /\blogs?\b/i.test(q) || q.toLowerCase().split(/\s+/).includes(t('Logs').toLowerCase());

/** What starting, stopping and restarting say, before and after. */
const ACTS = {
  start: { label: msg('Start {name}'), failed: msg('Start {name} failed') },
  stop: { label: msg('Stop {name}'), failed: msg('Stop {name} failed'), tap: msg('Tap again to stop {name}'), enter: msg('Press Enter or click again to stop {name}') },
  restart: { label: msg('Restart {name}'), failed: msg('Restart {name} failed'), tap: msg('Tap again to restart {name}'), enter: msg('Press Enter or click again to restart {name}') },
};

/** Subsequence match with a bonus for word starts and contiguous runs. */
function score(query: string, text: string): number {
  const q = query.toLowerCase().trim();
  const t = text.toLowerCase();
  if (!q) return 1;
  if (t.startsWith(q)) return 1000 - t.length;
  const idx = t.indexOf(q);
  if (idx >= 0) return 800 - idx - t.length / 10;
  // Several words in any order: "sonarr restart" finds "Restart sonarr".
  const words = q.split(/\s+/).filter(Boolean);
  if (words.length > 1) return words.every((w) => t.includes(w)) ? 700 - t.length / 10 : -1;
  let s = 0;
  let ti = 0;
  let run = 0;
  let first = -1;
  for (const ch of q) {
    const found = t.indexOf(ch, ti);
    if (found < 0) return -1;
    if (first < 0) first = found;
    run = found === ti ? run + 1 : 0;
    s += 10 + run * 5 + (found === 0 || t[found - 1] === ' ' ? 15 : 0);
    ti = found + 1;
  }
  // Letters scattered across the whole name ("son" in "Stop navidrome") aren't a match.
  if (ti - first > q.length * 2 + 1) return -1;
  return s - t.length / 10;
}

export function Palette({ open, onClose, onKeys }: { open: boolean; onClose: () => void; onKeys?: () => void }) {
  const modal = useModal<HTMLDivElement>(onClose, open);
  const { snap } = useStore();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [armed, setArmed] = useState<string | null>(null);
  /** A touch screen has no Enter: the second press is a tap. */
  const coarse = matchMedia('(pointer: coarse)').matches;
  /** Which part of the selected row: 0 the row itself, then its subs. */
  const [part, setPart] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  /** Linkding bookmarks for what's typed, from its own search on the server. */
  const [marks, setMarks] = useState<{ q: string; list: LinkdingBookmark[] }>({ q: '', list: [] });
  const searchMarks = !!snap?.sources.linkding && !snap.household;

  // Cleared as it closes, so the next open starts empty before you type.
  useEffect(() => {
    setQ('');
    setSel(0);
    setArmed(null);
  }, [open]);

  const items = useMemo<Item[]>(() => {
    if (!snap) return [];
    const openUrl = (href: string) => () => window.open(href, '_blank', 'noopener');
    const go = (to: string) => () => navigate(to);
    /** The English beside it, so "logs" finds the page whatever language it is shown in. */
    const also = (english: string, more = '') => [t(english) === english ? '' : english, more].filter(Boolean).join(' ') || undefined;
    const view = (id: string, name: string, to: string, more?: string, hint = t('View')): Item => ({ id, label: t(name), hint, terms: also(name, more), run: go(to) });
    const part = (id: string, name: string, to: string, more?: string): Item => ({ id, label: t('Settings: {part}', { part: t(name) }), hint: t('Settings'), terms: also(msg('Settings'), also(name, more)), run: go(to) });
    const look = (id: string, name: string, change: Parameters<typeof setAppearance>[0]): Item => ({ id, label: t(name), hint: t('Appearance'), terms: also(name), run: () => setAppearance(change) });
    const out: Item[] = [
      view('v-home', msg('Home'), '/'),
      view('v-server', msg('Server'), '/server'),
      view('v-stacks', msg('Stacks'), '/stacks'),
      view('v-feeds', msg('Reading'), '/reading'),
      view('v-up', msg('Upcoming'), '/upcoming'),
      view('v-weather', msg('Weather'), '/weather'),
      { id: 'v-monitor', label: tc('Monitor', 'page'), hint: t('View, full screen'), terms: 'monitor wall tablet terminal kiosk', run: go('/monitor') },
      view('v-logs', msg('Logs'), '/logs'),
      view('v-apps', msg('Apps'), '/apps'),
      ...(['qbit', 'transmission', 'deluge', 'sabnzbd', 'nzbget'].some((id) => snap.sources[id as 'qbit']) ? [view('v-downloads', msg('Downloads'), '/downloads', 'torrents qbittorrent sabnzbd transmission deluge nzbget magnet')] : []),
      ...(snap.sources.tautulli || snap.sources.jellyfin || snap.sources.emby ? [view('v-media', msg('Media'), '/media', 'plex jellyfin emby watching streams stop scan libraries')] : []),
      ...(snap.sources.pihole || snap.sources.adguard ? [view('v-blocking', msg('Ad blocking'), '/blocking', 'pi-hole pihole adguard dns query log allow block domain pause')] : []),
      ...(snap.sources.overseerr ? [view('v-requests', msg('Requests'), '/requests', 'overseerr jellyseerr seerr approve decline ask request film movie show')] : []),
      ...(snap.sources.sonarr || snap.sources.radarr ? [view('v-library', msg('Library'), '/library', 'sonarr radarr shows films movies tv series add missing wanted queue bazarr subtitles prowlarr indexers')] : []),
      view('v-settings', msg('Settings'), '/settings', undefined, t('Appearance')),
      part('set-look', msg('Look'), '/settings?tab=look'),
      part('set-home', msg('Home'), '/settings?tab=home'),
      part('set-devices', msg('Devices'), '/settings?tab=devices', 'wall tablet e-ink panel phone kiosk'),
      part('set-alerts', msg('Alerts'), '/settings?tab=alerts', 'threshold warn alarm storage full temperature notifications'),
      part('set-connections', msg('Connections'), '/settings?tab=connections'),
      part('set-activity', msg('Activity'), '/settings?tab=activity'),
      part('set-access', msg('Sign-in and keys'), '/settings?tab=connections&part=access', 'password sign out api key'),
      part('set-apps', msg('App catalog'), '/settings?tab=connections&part=apps', 'homepage import'),
      part('set-backup', msg('Backup'), '/settings?tab=connections&part=backup', 'restore setup file'),
      // Every board, wall boards too, which stay off Home's tabs.
      ...(snap.boards ?? []).filter((b) => b.id !== 'home').map((b) => ({ id: `brd-${b.id}`, label: b.name, hint: b.wall ? t('Wall board') : t('Board'), terms: 'board dashboard page', run: go(`/b/${b.id}`), subs: snap.readOnly || snap.household ? undefined : [{ label: t('Arrange'), run: go(`/b/${b.id}?arrange=1`) }] })),
      { id: 'h-tour', label: t('Help: a tour of every page'), hint: t('Help'), terms: also(msg('Help')), run: openUrl(HELP.tour) },
      { id: 'h-integrations', label: t('Help: connecting your apps'), hint: t('Help'), terms: also(msg('Help')), run: openUrl(HELP.integrations) },
      ...(onKeys ? [{ id: 'h-keys', label: t('Keyboard shortcuts'), hint: t('Help'), terms: also(msg('Keyboard shortcuts')), run: onKeys }] : []),
      look('a-dark', msg('Dark mode'), { scheme: 'dark' }),
      look('a-light', msg('Light mode'), { scheme: 'light' }),
      ...THEMES.map((x) => ({ id: `a-${x.id}`, label: t('{name} theme', { name: x.name }), hint: t('Appearance'), terms: 'theme', run: () => setAppearance({ theme: x.id }) })),
    ];
    // A household device sees no admin pages, container pages or logs.
    const household = !!snap.household;
    if (household) {
      const adminViews = new Set(['v-stacks', 'v-logs', 'v-apps', 'v-settings', 'v-downloads', 'v-library', 'v-requests', 'v-media', 'v-blocking']);
      out.splice(0, out.length, ...out.filter((it) => !adminViews.has(it.id) && !it.id.startsWith('set-')));
    }
    // Connections and widgets by name: "connect emby", "bambu", "3d printer".
    if (!household && !snap.readOnly) {
      for (const i of INTEGRATIONS.filter(appLike)) {
        const on = isConnected(snap, i);
        out.push({ id: `int-${i.id}`, label: on ? t('{name} connection', { name: i.name }) : t('Connect {name}', { name: i.name }), hint: on ? t('Connection') : t('Set up'), terms: `connect ${i.adds}`, run: go(`/settings?tab=connections&setup=${i.id}`) });
      }
      for (const w of Object.keys(WIDGET_INFO) as WidgetType[]) {
        if (w === 'attention') continue;
        out.push({ id: `w-${w}`, label: t('Add widget: {name}', { name: t(WIDGET_INFO[w].name) }), hint: t('Widget'), terms: `${WIDGET_INFO[w].name} ${t(WIDGET_INFO[w].about)} ${WIDGET_INFO[w].about} ${needsTerms(w)}`, run: go(`/?arrange=1&add=${w}`) });
      }
    }
    const ctrs = containerMap(snap);
    const pages = (name: string, withDetails: boolean) => [
      ...(withDetails ? [{ label: t('Details'), run: go(`/c/${encodeURIComponent(name)}`) }] : []),
      { label: t('Logs'), logs: true, run: go(`/logs/${encodeURIComponent(name)}`) },
    ];
    // An app and its container are one row; a container no app claims gets its own.
    const claimed = new Set<string>();
    for (const g of snap.catalog.groups) {
      for (const s of g.services) {
        const c = s.container ? ctrs.get(s.container) : undefined;
        if (!s.href && !c) continue;
        const external = !!s.href && isExternal(s.href);
        if (c) claimed.add(c.name);
        // A household device opens an app at its own address, or not at all.
        if (household && !s.href) continue;
        out.push({
          id: `s-${s.name}`,
          label: s.name,
          hint: c && c.state !== 'running' ? `${g.name}, ${stateWord(c)}` : g.name,
          icon: s.icon,
          terms: c ? `${c.name} container logs details` : undefined,
          run: external || (household && s.href) ? openUrl(s.href!) : go(c ? `/c/${encodeURIComponent(c.name)}` : '/apps'),
          subs: c && !household ? pages(c.name, external) : undefined,
        });
      }
    }
    for (const b of snap.catalog.dock) {
      out.push({ id: `b-${b.name}`, label: b.name, hint: t('Bookmark'), icon: b.icon, run: openUrl(b.href) });
    }
    for (const c of ctrs.values()) {
      const hint = c.state !== 'running' ? t('Container, {state}', { state: stateWord(c) }) : c.project ? t('Container in {project}', { project: c.project }) : t('Container');
      if (!claimed.has(c.name) && !household) out.push({ id: `c-${c.name}`, label: c.name, hint, terms: 'container logs details', run: go(`/c/${encodeURIComponent(c.name)}`), subs: pages(c.name, false) });
      // Actions by name: "restart sonarr". Stop and restart ask first, as the
      // hold buttons do; the container page then follows it through.
      if (!snap.readOnly && c.name !== (snap.self?.container ?? 'patchboard')) {
        const trouble = standingOf(c) === 'down' || c.health === 'unhealthy';
        for (const a of c.state === 'running' ? (['restart', 'stop'] as const) : (['start'] as const)) {
          const act = ACTS[a];
          out.push({
            id: `a-${a}-${c.name}`,
            label: t(act.label, { name: c.name }),
            hint: t('Action'),
            verb: [a, ...t(act.label, { name: '' }).toLowerCase().split(/\s+/).filter(Boolean)],
            on: c.name,
            ...('tap' in act ? { confirm: t(coarse ? act.tap : act.enter, { name: c.name }) } : {}),
            // Among actions, a container in trouble comes first.
            boost: trouble ? 200 : 0,
            run: async () => {
              const failed = await sendOr(`/api/containers/${encodeURIComponent(c.name)}/action`, { body: { action: a }, act: true, ms: SLOW_MS });
              if (failed) return void ask({ title: t(act.failed, { name: c.name }), about: failed, no: t('Close') });
              navigate(`/c/${encodeURIComponent(c.name)}?sent=${a}`);
            },
          });
        }
      }
    }
    const feeds = snap.sources.miniflux?.data as MinifluxData | null;
    for (const e of feeds?.entries ?? []) {
      out.push({ id: `f-${e.id}`, label: e.title, hint: e.feed, run: go(`/reading?e=${e.id}`) });
    }
    const mail = snap.sources.fastmail?.data as FastmailData | null;
    for (const m of mail?.messages ?? []) {
      out.push({ id: `m-${m.id}`, label: m.subject, hint: t('Mail from {name}', { name: m.from }), run: openUrl(mail!.webUrl) });
    }
    return out;
  }, [snap, navigate]);

  // Asked as you type, a moment after the last key, so a collection of any
  // size is searched where it lives. An answer for older words is dropped.
  useEffect(() => {
    const words = q.trim();
    if (!open || !searchMarks || words.length < 2) return setMarks({ q: '', list: [] });
    const ask = new AbortController();
    const wait = setTimeout(() => {
      fetch(`/api/linkding/search?q=${encodeURIComponent(words)}`, { signal: ask.signal })
        .then((r) => (r.ok ? (r.json() as Promise<{ bookmarks: LinkdingBookmark[] }>) : Promise.reject()))
        .then((d) => setMarks({ q: words, list: d.bookmarks }))
        .catch(() => undefined);
    }, 180);
    return () => {
      clearTimeout(wait);
      ask.abort();
    };
  }, [q, open, searchMarks]);

  const results = useMemo(() => {
    // Nothing typed: what needs you, what you picked last, then the pages.
    if (!q.trim()) {
      const ctrs = snap ? containerMap(snap) : new Map();
      const trouble = needsYou(snap?.alerts);
      // The first four by name; past that, one row that says how many and opens the rest on Home.
      const attention: Item[] = trouble
        .slice(0, trouble.length > 4 ? 3 : 4)
        .map((a) => {
          const to = a.href ?? (a.subject && ctrs.has(a.subject) ? `/c/${encodeURIComponent(a.subject)}` : '/');
          return {
            id: `al-${a.id}`,
            label: alertTitle(a),
            hint: a.stale ? alertAge(a, Date.now()) : a.level === 'critical' ? t('Down') : t('Warning'),
            group: t('Needs attention'),
            led: a.level === 'critical' ? 'crit' : 'warn',
            run: () => (isExternal(to) ? window.open(to, '_blank', 'noopener') : navigate(to)),
          };
        });
      if (trouble.length > 4)
        attention.push({
          id: 'al-more',
          label: t('All {n} that need you', { n: trouble.length }),
          hint: t('Home'),
          group: t('Needs attention'),
          // Home opens its full list on arrival, past the first three.
          run: () => navigate('/', { state: { attention: true } }),
        });
      const byId = new Map(items.map((it) => [it.id, it]));
      const recent = readRecent()
        .map((id) => byId.get(id))
        .filter((it): it is Item => !!it)
        .slice(0, 5)
        .map((it) => ({ ...it, group: t('Recent') }));
      const seen = new Set(recent.map((it) => it.id));
      const views = items.filter((it) => it.id.startsWith('v-') && !seen.has(it.id)).map((it) => ({ ...it, group: t('Pages') }));
      return [...attention, ...recent, ...views].slice(0, Math.max(9, attention.length + recent.length + 3));
    }
    const ranked = items
      .map((it) => {
        // Articles and mail match where the words appear, never by scattered letters.
        const loose = it.id.startsWith('f-') || it.id.startsWith('m-');
        const words = q.trim().toLowerCase().split(/\s+/);
        const saysVerb = !!it.verb && words.some((w) => w.length >= 3 && it.verb!.some((v) => v.startsWith(w)));
        // An action matches on its container's name; its verb counts only
        // when typed, so "son" finds Sonarr's actions and not "Stop nextcloud".
        const rest = it.verb ? words.filter((w) => !(w.length >= 3 && it.verb!.some((v) => v.startsWith(w)))).join(' ') : '';
        const s = it.verb
          ? rest
            ? score(rest, it.on ?? it.label)
            : saysVerb
              ? 500
              : -1
          : loose
            ? it.label.toLowerCase().includes(q.trim().toLowerCase())
              ? score(q, it.label)
              : -1
            : Math.max(score(q, it.label), score(q, `${it.hint} ${it.label}`) - 50, it.terms ? score(q, `${it.label} ${it.terms}`) - 60 : -1);
        // The boost ranks a match; it never makes one.
        // Typing a name and pressing Enter opens its page, where the runbook
        // and logs are. An action leads only once you type its verb.
        const tier = it.verb && !saysVerb ? 1 : 0;
        return { it, tier, s: s > 0 && q.trim() ? s + (it.boost ?? 0) : s };
      })
      .filter((r) => r.s > 0)
      .sort((a, b) => a.tier - b.tier || b.s - a.s || a.it.label.localeCompare(b.it.label))
      .slice(0, 9)
      .map((r) => r.it);
    // Linkding found these already: they follow the rest, in its order.
    if (marks.q === q.trim()) {
      for (const b of tidyTitles(marks.list.filter((m) => /^https?:\/\//i.test(m.url)))) {
        if (!b.site) continue;
        ranked.push({ id: `lk-${b.id}`, label: b.title, hint: `Linkding, ${b.site}`, run: () => window.open(b.url, '_blank', 'noopener,noreferrer') });
      }
    }
    if (q.trim()) {
      if (!ranked.length) ranked.push({ id: 'none', label: t('Nothing here matches "{words}"', { words: q.trim() }), hint: '', run: () => undefined });
      ranked.push({
        id: 'web',
        label: t('Search the web for "{words}"', { words: q.trim() }),
        hint: 'Google',
        run: () => window.open(`https://www.google.com/search?q=${encodeURIComponent(q.trim())}`, '_blank', 'noopener'),
      });
    }
    return ranked;
  }, [items, q, snap, navigate, marks]);

  useEffect(() => {
    // Nothing of yours matches: no default, so Enter can't send the words to a search engine.
    setSel(results[0]?.id === 'none' ? -1 : 0);
    setArmed(null);
  }, [q, results[0]?.id === 'none']);
  // Keyed on the row, not the list: live updates rebuild the list every few seconds.
  const selId = results[sel]?.id;
  useEffect(() => {
    const it = results[sel];
    const logs = it?.subs?.findIndex((x) => x.logs) ?? -1;
    setPart(wantsLogs(q) && logs >= 0 ? logs + 1 : 0);
    if (it) document.getElementById(`pal-${it.id}`)?.scrollIntoView({ block: 'nearest' });
  }, [selId, q]);

  if (!open) return null;

  const choose = (it: Item | undefined, p = part) => {
    if (!it || it.id === 'none') return;
    if (it.confirm && armed !== it.id) return setArmed(it.id);
    onClose();
    // Opening things is worth remembering; actions and one-off alerts aren't.
    // Bookmarks come from a search, so they can't be offered again from memory.
    if (!it.confirm && !it.id.startsWith('a-') && !it.id.startsWith('al-') && !it.id.startsWith('lk-') && it.id !== 'web') remember(it.id);
    const sub = p > 0 ? it.subs?.[p - 1] : undefined;
    (sub ?? it).run();
  };

  return (
    <div className="palette-backdrop" onMouseDown={onClose}>
      <div className="palette" ref={modal} role="dialog" aria-modal="true" aria-label={t('Jump to')} onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          autoFocus
          className="palette-input"
          placeholder={t('Jump to an app, view, container or article')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setSel((s) => Math.min(Math.max(s, results[0]?.id === 'none' ? 0 : -1) + 1, results.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setSel((s) => Math.max(s - 1, results[0]?.id === 'none' ? 1 : 0));
            } else if (e.key === 'ArrowRight' && results[sel]?.subs && part < results[sel].subs!.length && e.currentTarget.selectionStart === q.length) {
              e.preventDefault();
              setPart((p) => p + 1);
            } else if (e.key === 'ArrowLeft' && part > 0) {
              e.preventDefault();
              setPart((p) => p - 1);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              choose(results[sel]);
            } else if (e.key === 'Escape') {
              onClose();
            }
          }}
          role="combobox"
          aria-label={t('Jump to')}
          aria-expanded="true"
          aria-autocomplete="list"
          aria-controls="palette-results"
          aria-activedescendant={results[sel] ? `pal-${results[sel].id}` : undefined}
        />
        {/* No Escape key on a phone: a way out you can tap. */}
        <button type="button" className="text-button palette-cancel" onClick={onClose}>
          {t('Cancel')}
        </button>
        <ul className="palette-results" id="palette-results" role="listbox" ref={listRef}>
          {results.map((it, i) => it.id === 'none' ? (
            <li key="none" className="palette-none" role="presentation">
              {it.label}
            </li>
          ) : (
            <Fragment key={it.id}>
              {it.group && it.group !== results[i - 1]?.group && (
                <li className="palette-group" role="presentation">
                  {it.group}
                </li>
              )}
              <li
                id={`pal-${it.id}`}
                role="option"
                aria-selected={i === sel}
                aria-label={`${it.label}, ${it.hint}${i === sel && it.subs?.[part - 1] ? `: ${it.subs[part - 1].label}` : it.subs ? `. ${t('Right arrow for {pages}', { pages: new Intl.ListFormat(locale(), { type: 'conjunction' }).format(it.subs.map((x) => x.label)) })}` : ''}`}
                className={`palette-item ${i === sel && it.subs?.[part - 1] ? 'is-sub' : ''}`}
                onMouseMove={() => (i !== sel ? (setSel(i), setArmed(null)) : undefined)}
                onClick={() => choose(it, 0)}
              >
                <span className="palette-icon">{it.led ? <Led state={it.led} /> : it.icon ? <Icon name={it.label} icon={it.icon} size={18} /> : null}</span>
                <span className={`palette-label ${armed === it.id ? 'is-armed' : ''}`}>{armed === it.id ? it.confirm : it.label}</span>
                <span className="palette-hint">{it.hint}</span>
                {it.subs && (
                  <span className="palette-subs" aria-hidden>
                    {it.subs.map((x, k) => (
                      <span
                        key={x.label}
                        className={`palette-sub ${i === sel && part === k + 1 ? 'is-on' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          choose(it, k + 1);
                        }}
                      >
                        {x.label}
                      </span>
                    ))}
                  </span>
                )}
              </li>
            </Fragment>
          ))}
          {results.length === 0 && <li className="palette-none">{t('Type to search apps, containers, articles and mail.')}</li>}
        </ul>
      </div>
    </div>
  );
}
