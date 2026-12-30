import { useEffect, useRef, useState } from 'react';
import { sendOrThrow } from '../../lib/send.ts';
import { useLocation } from 'react-router-dom';
import { CATEGORIES, INTEGRATIONS, type Integration } from '../../../shared/integrations.ts';
import { WIDGET_INFO } from '../../../shared/board.ts';
import { feedsOf, sourceOf } from '../../../shared/feeds.ts';
import type { RegistryCheckSummary } from '../../../shared/types.ts';
import { type SetupIntegration } from '../../../shared/setup.ts';
import { usePhone } from '../../lib/phone.ts';
import { land } from '../../lib/landing.ts';
import { ask } from '../../lib/ask.ts';
import { useLeaveGuard } from '../../lib/leave.ts';
import { useStore } from '../../lib/store.tsx';
import { agoLong } from '../../lib/format.ts';
import { useJson } from '../../lib/api.ts';
import { getJson } from '../../lib/get-json.ts';
import { msg, t as tr, tn, tx } from '../../lib/i18n.ts';
import { runningHere } from '../../components/ConnectOne.tsx';
import { PAGE_NAMES } from '../../components/AppSheet.tsx';
import { opening, Section } from '../../components/ui.tsx';
import { IntegrationForm, type SetupResult } from '../../components/IntegrationSetup.tsx';
import { Button } from '../../components/Button.tsx';
import { LoadFailed } from '../../components/LoadFailed.tsx';
import { Segmented } from '../../components/Segmented.tsx';

/**
 * The sentence a search found, when it isn't the one a description starts
 * with: a long description shows two lines, and the match may be in its
 * fifth sentence. Search reads the English; this shows the same sentence in
 * the reader's language when both split the same way.
 */
function foundIn(english: string, said: string, q: string): string | null {
  if (!q) return null;
  const split = (s: string) => s.match(/[^.!?]+[.!?]+(?=\s|$)/g)?.map((x) => x.trim()) ?? [s];
  const en = split(english);
  const k = en.findIndex((s) => s.toLowerCase().includes(q));
  if (k <= 0) return null;
  const local = split(said);
  return local.length === en.length ? local[k] : en[k];
}

/** Patchboard's own last look at the registries: when, how many, and what it couldn't check. */
function RegistryLine() {
  const { data } = useJson<RegistryCheckSummary | null>('/api/updates/registry');
  if (!data) return null;
  const when = agoLong(data.at);
  const n = data.newer.length;
  const u = data.unknown.length;
  return (
    <small className="registry-line">
      {data.checked === 1 ? tr('Registry check {when}: 1 container.', { when }) : tr('Registry check {when}: {n} containers.', { when, n: data.checked })}{' '}
      {n > 0 && (n === 1 ? tr('1 has a newer image.') : tr('{n} have a newer image.', { n }))}
      {u > 0 && (
        <details>
          <summary>{u === 1 ? tr("1 couldn't be checked") : tr("{n} couldn't be checked", { n: u })}</summary>
          <ul>
            {data.unknown.map((x) => (
              <li key={x.name}>
                {x.name}: {x.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </small>
  );
}

/**
 * What a connection lights up, shown rather than told: the widgets and pages
 * it fills, as the names you'll see them by. A service that feeds none of
 * them (a way to be told, Docker itself) gets its description's opening.
 */
function WhatItLightsUp({ id, adds }: { id: string; adds: string }) {
  const { widgets, pages } = feedsOf(id);
  // A page and a widget by the same name (Downloads, Requests) are one label.
  const names = [...new Set([...pages.map((p) => tr(PAGE_NAMES[p] ?? p)), ...widgets.map((w) => tr(WIDGET_INFO[w].name))])];
  if (!names.length) return <>{opening(adds).first}</>;
  const shown = names.slice(0, 5);
  return (
    <span className="int-feeds">
      {shown.map((n) => (
        <span key={n} className="quiet-tag">
          {n}
        </span>
      ))}
      {names.length > shown.length && <span className="int-feeds-more">+{names.length - shown.length}</span>}
    </span>
  );
}

/** The ways Patchboard tells you about trouble: listed under Alerts, beside the thresholds. */
export const NOTIFY = new Set(CATEGORIES.find(([name]) => name === 'Notifications')?.[1] ?? []);

/**
 * Every connection: what's on (and whether it's answering), then what you
 * could turn on and exactly how, each set up in place. The apps and services
 * are under Connections; the ways to be told about trouble, under Alerts. The
 * list lives in shared/integrations.ts, the same one docs/INTEGRATIONS.md is
 * built from.
 */
export function Integrations({ which = 'services' }: { which?: 'services' | 'notify' }) {
  const { snap } = useStore();
  const [setup, setSetup] = useState<{ integrations: SetupIntegration[]; demo: boolean } | null>(null);
  const [adopting, setAdopting] = useState(false);
  // Every hook before the early return below: React needs the same hooks on every render.
  const [moveErr, setMoveErr] = useState('');
  const [find, setFind] = useState('');
  const [show, setShow] = useState<'here' | 'all' | 'on' | 'off'>('all');
  // A phone lists what is on; the rest of each group waits behind one line.
  const phone = usePhone();
  const [more, setMore] = useState<ReadonlySet<string>>(new Set());
  /** Running here and not connected: shown first, once, when there are any. */
  const ledWithHere = useRef(false);
  // A link from elsewhere (an empty page, a storage note) opens one integration.
  const { search, key } = useLocation();
  const wanted = new URLSearchParams(search).get('setup');
  const [open, setOpen] = useState<string | null>(wanted);
  const [results, setResults] = useState<Record<string, SetupResult | null>>({});
  /** Typed into the open form and not saved. Asked about before anything takes it away. */
  const [typed, setTyped] = useState(false);
  const lost = tr("What you typed for this connection isn't saved.");
  useLeaveGuard(typed, lost, false, true);
  const openRow = async (id: string | null) => {
    if (typed && !(await ask({ title: tr('Leave without saving?'), about: lost, no: tr('Keep editing'), yes: tr('Leave without saving') }))) return false;
    setOpen(id);
    return true;
  };
  // Saved this visit: its row stays in view while its first reading comes in,
  // instead of folding back into "more to add" as the form closes.
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set());
  // What a save that connected said. It stays under the row after the form folds, until you leave the page.
  const [found, setFound] = useState<Readonly<Record<string, string>>>({});
  const held = (id: string) => open === id || saved.has(id);
  const [loadErr, setLoadErr] = useState('');
  const load = () =>
    getJson<{ integrations?: SetupIntegration[]; demo: boolean }>('/api/setup/integrations').then((r) => {
      if (!('data' in r) || !Array.isArray(r.data.integrations)) return setLoadErr(('error' in r && r.error) || tr("Can't reach Patchboard."));
      setLoadErr('');
      setSetup({ integrations: r.data.integrations, demo: r.data.demo });
    });
  useEffect(() => void load(), []);
  // Also when the link is pressed with this page already open.
  useEffect(() => {
    if (!setup || !wanted) return;
    setOpen(wanted);
    const shown = requestAnimationFrame(() => land(`int-${wanted}`));
    return () => cancelAnimationFrame(shown);
  }, [!!setup, wanted, key]);
  if (!snap) return null;
  const status = (i: Integration): { on: boolean; text: string; tone: 'ok' | 'warn' | 'off'; why?: string } => {
    if (i.id === 'updates' && snap.features?.includes('no-docker-cli'))
      return { on: false, text: tr('Off'), tone: 'off', why: tr('This is the slim image, which has no Docker CLI. Use the full image to update containers from here.') };
    // Hardcover and Goodreads fill one Books widget; with both saved, Hardcover is the one used.
    if (i.id === 'goodreads' && snap.features?.includes('hardcover') && setupOf('goodreads')?.fromUi)
      return { on: false, text: tr('Saved, Hardcover is in use'), tone: 'off' };
    if (!i.source) return snap.features?.includes(i.id) ? { on: true, text: tr('On'), tone: 'ok' } : { on: false, text: tr('Off'), tone: 'off' };
    const s = snap.sources[i.id as keyof typeof snap.sources];
    if (!s) return { on: false, text: tr('Off'), tone: 'off' };
    if (!s.ok) return { on: true, text: s.error ? tr("Can't reach it: {error}", { error: s.error }) : s.updatedAt ? tr("Can't reach it") : tr('Connecting'), tone: s.error ? 'warn' : 'off' };
    return { on: true, text: s.updatedAt ? tr('On, updated {when}', { when: agoLong(s.updatedAt) }) : tr('On'), tone: 'ok' };
  };
  const setupOf = (id: string) => setup?.integrations.find((x) => x.id === id);
  const rows = INTEGRATIONS.filter((i) => (which === 'notify') === NOTIFY.has(i.id)).map((i) => ({ i, st: status(i) }));
  const on = rows.filter((r) => r.st.on);
  const off = rows.filter((r) => !r.st.on);
  const here = runningHere(snap);
  const isHere = (r: (typeof rows)[number]) => !r.st.on && here.has(sourceOf(r.i.id)) && !!setupOf(r.i.id);
  const waiting = rows.filter(isHere);
  if (which === 'services' && setup && !ledWithHere.current) {
    ledWithHere.current = true;
    if (waiting.length && !wanted) queueMicrotask(() => setShow('here'));
  }
  const row = ({ i, st }: { i: Integration; st: ReturnType<typeof status> }) => {
    const su = setupOf(i.id);
    const locked = su ? su.fields.every((f) => f.locked) : false;
    return (
      <li
        key={i.id}
        id={`int-${i.id}`}
        className={`integration tone-${st.tone} ${open === i.id ? 'is-open' : ''} ${st.why ? 'has-why' : ''} ${i.id === 'diun' ? 'has-extra' : ''}`}
        onKeyDown={(e) => {
          // Escape closes an open setup panel, as it closes every other panel.
          if (e.key === 'Escape' && open === i.id) {
            e.stopPropagation();
            void openRow(null).then((gone) => {
              if (!gone) return;
              setResults((prev) => ({ ...prev, [i.id]: null }));
              document.querySelector<HTMLButtonElement>(`#int-${i.id} .integration-end .text-button`)?.focus();
            });
          }
        }}
      >
        <span className="integration-name">
          {i.name} {which === 'services' && !st.on && here.has(sourceOf(i.id)) && <span className="quiet-tag">{tr('Running here')}</span>}
        </span>
        <span className="integration-adds">
          <span className="integration-line" title={tr(i.adds)}>{foundIn(i.adds, tr(i.adds), find.trim().toLowerCase()) ?? <WhatItLightsUp id={i.id} adds={tr(i.adds)} />}</span>
          {st.why ? <small>{st.why}</small> : !su && !st.on && i.where && <small>{i.where}</small>}
          {i.id === 'diun' && <RegistryLine />}
        </span>
        <span className="integration-end">
          <span className={`integration-status tone-${st.tone}`}>
            {/* Off says nothing Set up doesn't. */}
            {st.on || st.why || !su ? (phone && st.tone === 'ok' && open !== i.id ? tr('On') : st.text) : ''}
            {locked && st.on && <small>{' '}{tr('From the environment')}</small>}
          </span>
          {su ? (
            <button type="button" className={`text-button${st.on ? ' is-quiet' : ''}`} aria-expanded={open === i.id} aria-label={st.on ? tr('Settings for {name}', { name: i.name }) : tr('Set up {name}', { name: i.name })} onClick={() => void openRow(open === i.id ? null : i.id)}>
              {/* The form below has Cancel; this stays its name and only shows it's open. */}
              {st.on ? <span className="integration-word">{tr('Edit')}</span> : tr('Set up')}
              <svg className="integration-mark" viewBox="0 0 12 12" width="12" height="12" aria-hidden>
                <path d="M4.5 2.5L8 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          ) : (
            st.on && <span className="integration-slot" aria-hidden />
          )}
          {!su && !st.on && !st.why && (
            <span className="integration-env">
              {[...i.env, ...(i.optional ?? []).map((v) => tr('{name} (optional)', { name: v }))].map((v) => (
                <code key={v}>{v}</code>
              ))}
            </span>
          )}
        </span>
        {found[i.id] && open !== i.id && st.on && <p className="integration-found">{found[i.id]}</p>}
        {open === i.id && su && setup && (
          <div className="integration-form">
            <IntegrationForm
              integration={i}
              setup={su}
              demo={setup.demo}
              readOnly={!!snap.readOnly}
              onSaved={(all) => setSetup({ ...setup, integrations: all })}
              // Closing clears its message with its typed values, and focus goes back to the row's link, as Escape does.
              onClose={({ focus } = { focus: true }) => {
                setOpen(null);
                setResults((prev) => ({ ...prev, [i.id]: null }));
                if (focus) requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`#int-${i.id} .integration-end .text-button`)?.focus());
              }}
              onTyped={setTyped}
              result={results[i.id] ?? null}
              setResult={(r) => {
                setResults((prev) => ({ ...prev, [i.id]: r }));
                if (r?.done) {
                  setSaved((prev) => new Set(prev).add(i.id));
                  setFound((prev) => ({ ...prev, [i.id]: r.text }));
                }
              }}
            />
          </div>
        )}
      </li>
    );
  };
  // Values still living only in the environment: offer to move them in.
  const envOnly = setup?.integrations.flatMap((x) => x.fields.filter((f) => f.locked && !f.savedToo)) ?? [];
  const movedIn = setup?.integrations.flatMap((x) => x.fields.filter((f) => f.savedToo).map((f) => f.name)) ?? [];
  const adopt = async () => {
    setAdopting(true);
    setMoveErr('');
    try {
      const body = await sendOrThrow<{ integrations: NonNullable<typeof setup>['integrations'] }>('/api/setup/adopt-env', { ms: 30_000 });
      setSetup({ ...setup!, integrations: body.integrations });
    } catch (e) {
      setMoveErr((e as Error).message);
    } finally {
      setAdopting(false);
    }
  };
  return (
    <Section title={which === 'notify' ? msg('Where alerts go') : msg('Connections')} named={which !== 'notify'} count={tr('{on} of {all} on', { on: on.length, all: rows.length })} className="span-all" id={which === 'notify' ? 'notifications' : 'integrations'}>
      {which === 'services' && (
        <p className="settings-note">
          {tr('Keys stay encrypted on this server and never reach a browser. A variable in your environment wins over this page and shows here as locked.')}
        </p>
      )}
      {which === 'services' && !setup?.demo && !snap.readOnly && envOnly.length > 0 && (
        <div className="adopt">
          <p>
            <strong>{tn(envOnly.length, '{n} setting comes from your .env.', '{n} settings come from your .env.')}</strong>{' '}
            {tr('Save them in Patchboard, encrypted, and you can remove those lines. Nothing changes until you do; the .env keeps winning while it has them.')}
          </p>
          <Button kind="plain" busy={adopting} working={tr('Saving...')} onClick={() => void adopt()}>
            {tr('Save them in Patchboard')}
          </Button>
          {moveErr && <p className="crit-text" role="alert">{moveErr}</p>}
        </div>
      )}
      {movedIn.length > 0 && (
        <p className="settings-note adopt-done">
          {tx('Saved here too, so these can come out of your .env: {names}. Then recreate Patchboard with {command}: a restart keeps the old environment.', {
            names: <span className="mono">{movedIn.join(', ')}</span>,
            command: <code>docker compose up -d</code>,
          })}
        </p>
      )}
      {loadErr && <LoadFailed text={loadErr} retry={load} />}
      {which === 'services' && <div className="int-tools">
        <input className="field" type="search" value={find} placeholder={tr('Find a connection')} aria-label={tr('Find a connection')} onChange={(e) => setFind(e.target.value)} />
        <Segmented
          label={tr('Show')}
          options={[
            ...(waiting.length ? [['here', tr('Running here {n}', { n: waiting.length })] as const] : []),
            ['all', tr('All {n}', { n: rows.length })],
            ['on', tr('On {n}', { n: on.length })],
            ['off', tr('Not set up {n}', { n: off.length })],
          ]}
          value={show}
          onChange={setShow}
        />
      </div>}
      {/* Categories in a set order, A to Z inside, in two columns that stand on
          their own: opening a form grows only its column, so nothing beside it moves. */}
      {(() => {
        const q = find.trim().toLowerCase();
        const cats = CATEGORIES.map(([cat, ids]) => ({
          cat,
          list: rows
            .filter((r) => ids.includes(r.i.id))
            // An open form stays put whatever the filter; search also knows the variable names (SONARR_KEY).
            .filter((r) => (show === 'here' ? isHere(r) : show === 'on' ? r.st.on : show === 'off' ? !r.st.on : true) || held(r.i.id))
            .filter((r) => !q || `${r.i.name} ${r.i.adds} ${[...r.i.env, ...(r.i.optional ?? [])].join(' ')}`.toLowerCase().includes(q) || held(r.i.id))
            // One Patchboard can't reach leads its group; the rest are A to Z.
            .sort((a, b) => Number(b.st.tone === 'warn') - Number(a.st.tone === 'warn') || a.i.name.localeCompare(b.i.name)),
        })).filter((c) => c.list.length);
        // With nothing filtered, a group shows what is on and folds the rest behind one line.
        const folds = which === 'services' && show === 'all' && !q;
        // Balance by rows: each category goes to the shorter column, in order.
        const cols: (typeof cats)[] = [[], []];
        const size = [0, 0];
        for (const c of cats) {
          const k = size[0] <= size[1] ? 0 : 1;
          cols[k].push(c);
          size[k] += (folds ? c.list.filter((r) => r.st.on || held(r.i.id)).length + 1 : c.list.length) + 1;
        }
        return (
          <div className="int-cols">
            {cols.map((col, k) => (
              <ul className="integrations" key={k}>
                {col.flatMap(({ cat, list }) => [
                  // Where alerts go is one group: it needs no heading of its own.
                  which === 'services' && <li key={`cat-${cat}`} className="integrations-divider">
                    <h3 className="jw-sub">
                      {tr(cat)} <span className="int-cat-count">{tr('{n} on', { n: list.filter((r) => r.st.on).length })}</span>
                    </h3>
                  </li>,
                  ...(() => {
                    if (!folds) return list.map(row);
                    const kept = list.filter((r) => r.st.on || held(r.i.id));
                    const rest = list.filter((r) => !(r.st.on || held(r.i.id)));
                    if (!rest.length) return kept.map(row);
                    const opened = more.has(cat);
                    return [
                      ...kept.map(row),
                      <li key={`more-${cat}`} className="int-more">
                        <button
                          type="button"
                          aria-expanded={opened}
                          onClick={() =>
                            setMore((m) => {
                              const next = new Set(m);
                              if (!next.delete(cat)) next.add(cat);
                              return next;
                            })
                          }
                        >
                          <svg className="int-more-mark" viewBox="0 0 12 12" width="12" height="12" aria-hidden>
                            <path d="M4.5 2.5L8 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                          <span>{tr('{n} more to add: {names}', { n: rest.length, names: rest.map((r) => r.i.name).join(', ') })}</span>
                        </button>
                      </li>,
                      ...(opened ? rest.map(row) : []),
                    ];
                  })(),
                ])}
              </ul>
            ))}
          </div>
        );
      })()}
      {find.trim() && !rows.some((r) => `${r.i.name} ${r.i.adds}`.toLowerCase().includes(find.trim().toLowerCase())) && (
        <p className="settings-note">{tr('Nothing called that. App numbers on tiles work for any app with a JSON API: Apps, Edit apps.')}</p>
      )}
      <p className="settings-note">
        {tx('More on each: {link}.', {
          link: (
            <a href="https://github.com/sourpatchdad/patchboard/blob/main/docs/INTEGRATIONS.md" target="_blank" rel="noreferrer">
              {tr('the integrations guide')}
            </a>
          ),
        })}
      </p>
    </Section>
  );
}
