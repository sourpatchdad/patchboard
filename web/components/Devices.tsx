// Settings, Devices: the wall tablets, e-ink panels and family phones that
// opened a household link, each set from here. Pick one on the left; on the
// right are its pages in order, how it looks, and its link. Every change is
// saved at once and the device follows within a second, with nobody touching
// it. A household device can't open Settings, so this is the only place its
// look changes once it's on a wall.

import { LoadFailed } from './LoadFailed.tsx';
import { getJson } from '../lib/get-json.ts';
import { send } from '../lib/send.ts';
import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { DeviceLook, DeviceView } from '../../shared/types.ts';
import { type BoardLook, NUMBERS, type Widget, type WidgetType, widgetInfo, widgetTitle } from '../../shared/board.ts';
import { DIM_HOURS, dimLabel, MAX_PAGES, ROTATE_SECONDS } from '../../shared/wall.ts';
import { THEMES } from '../lib/appearance.ts';
import { copyText } from '../lib/copy.ts';
import { agoLong } from '../lib/format.ts';
import { LANGUAGES, msg, t as tr, tn, tx } from '../lib/i18n.ts';
import { CURRENCIES, REGIONS } from '../lib/region.ts';
import { useStore } from '../lib/store.tsx';
import { HoldButton } from './Hold.tsx';
import { Qr } from './Qr.tsx';
import { Section, Arrow } from './ui.tsx';
import { BoardColors, saveBoardLook } from './BoardColors.tsx';
import { useEink } from '../lib/eink.ts';

type Listed = { id: string; name: string; created: number; seen?: number } & DeviceView;
type Patch = { name?: string; opens?: string; pages?: string[]; rotate?: number; tint?: string; dim?: string; screen?: string; trouble?: string; look?: DeviceLook };

// A device counts as on when it asked for anything this recently (it checks in every ten minutes).
const ON_MS = 15 * 60_000;
const KEEP = msg('As the device has it');

/** A page a device can show: its address, its name, and whether it's one widget on its own. */
type Place = [string, string, boolean?, WidgetType?];

/**
 * Every page a device can show, by name: Home, the other boards, the pages a
 * household device may open, then each widget on each board on its own.
 */
function usePlaces(): Place[] {
  const { snap } = useStore();
  const boards = snap?.boards ?? [];
  const [widgets, setWidgets] = useState<Place[]>([]);
  const key = boards.map((b) => b.id).join(' ');
  useEffect(() => {
    void Promise.all(
      boards.map(async (b) => {
        const r = await fetch(`/api/boards/${encodeURIComponent(b.id)}`).catch(() => null);
        const body = r?.ok ? ((await r.json()) as { board?: { widgets: Widget[] } }) : null;
        return (body?.board?.widgets ?? [])
          .filter((w) => w.type !== 'attention' || w.config?.style === 'card')
          .map((w) => [`/w/${b.id}/${w.id}`, tr('{widget}, from {board}', { widget: widgetTitle(w) || tr(widgetInfo(w.type).name), board: b.name }), true, w.type] as Place);
      }),
    ).then((lists) => setWidgets(lists.flat()));
  }, [key]);
  return [
    ['/', msg('Home')],
    ...boards.filter((b) => b.id !== 'home').map((b) => [`/b/${b.id}`, b.name] as Place),
    ['/monitor', msg('Monitor')],
    ['/server', msg('Server')],
    ['/upcoming', msg('Upcoming')],
    ['/reading', msg('Reading')],
    ['/weather', msg('Weather')],
    ...widgets,
  ];
}

/** Places as options: the pages, then the single widgets in a group of their own. */
function PlaceOptions({ places }: { places: Place[] }) {
  const opt = ([v, l]: Place) => (
    <option key={v} value={v}>
      {tr(l)}
    </option>
  );
  const alone = places.filter((p) => p[2]);
  return (
    <>
      {places.filter((p) => !p[2]).map(opt)}
      {alone.length > 0 && <optgroup label={tr('One widget, full screen')}>{alone.map(opt)}</optgroup>}
    </>
  );
}

/** "Monitor, then 2 more pages", for the list. */
function summary(d: Listed, name: (p: string) => string): string {
  if (!d.opens) return tr('Stays on the last page it showed');
  const more = d.pages?.length ?? 0;
  return more ? tn(more, '{page}, then {n} more page', '{page}, then {n} more pages', { page: name(d.opens) }) : name(d.opens);
}

export function Devices() {
  const { snap } = useStore();
  const readOnly = !!snap?.readOnly;
  const places = usePlaces();
  const placeName = (p: string) => tr(places.find(([v]) => v === p)?.[1] ?? p);
  const [list, setList] = useState<Listed[] | null>(null);
  const [auth, setAuth] = useState('none');
  /** Whether every device may be told who; null until it's known. */
  const [names, setNames] = useState<boolean | null>(null);
  const [params, setParams] = useSearchParams();
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  /** Why a link wasn't made: said by its form, which is there before the first device is. */
  const [addErr, setAddErr] = useState('');
  /** A link just made, shown once: Patchboard keeps only its hash. */
  const [link, setLink] = useState<{ id: string; url: string; panel?: string } | null>(null);

  const load = async () => {
    const r = await getJson<Listed[]>('/api/household');
    if ('data' in r && Array.isArray(r.data)) setList(r.data), setErr('');
    else setErr(('error' in r && r.error) || tr("Can't reach Patchboard."));
  };
  /** Not known, and so not shown, when it can't be read. */
  const loadNames = async () => {
    const r = await getJson<{ names: boolean }>('/api/household-settings');
    setNames('data' in r && typeof r.data.names === 'boolean' ? r.data.names : null);
  };
  useEffect(() => {
    void load();
    void loadNames();
    void fetch('/api/session')
      .then((r) => r.json())
      .then((s: { auth?: string }) => setAuth(s.auth ?? 'none'));
  }, []);

  const picked = list?.find((d) => d.id === params.get('device')) ?? list?.[0];
  const pick = (id: string) => {
    const next = new URLSearchParams(params);
    next.set('device', id);
    setParams(next, { replace: true });
  };

  const save = async (id: string, patch: Patch) => {
    setErr('');
    const sent = await send<DeviceView>(`/api/household/${id}`, { method: 'PUT', body: patch });
    if (!sent.ok) return setErr(sent.error);
    // The answer is the whole view: a field it leaves out is unset.
    setList((l) => l && l.map((d) => (d.id === id ? { id, name: patch.name ?? d.name, created: d.created, seen: d.seen, ...sent.data } : d)));
  };
  const saveNames = async (on: boolean) => {
    setErr('');
    setNames(on);
    const sent = await send('/api/household-settings', { method: 'PUT', body: { names: on } });
    if (sent.ok) return;
    setErr(sent.error);
    // It may have been saved with the answer lost: show what the server has, never a guess.
    await loadNames();
  };
  const add = async () => {
    setAddErr('');
    const sent = await send<{ id: string; path: string; panel: string }>('/api/household', { body: { name } });
    if (!sent.ok) {
      // It may be there after all: show the list as it is now.
      if (sent.late) void load();
      return setAddErr(sent.error);
    }
    const body = sent.data;
    setLink({ id: body.id, url: `${location.origin}${body.path}`, panel: `${location.origin}${body.panel}` });
    setName('');
    await load();
    pick(body.id);
  };

  const wallBoards = (snap?.boards ?? []).filter((b) => b.wall);
  if (!list)
    return err ? (
      <Section title="Devices" className="span-all">
        <LoadFailed text={err} retry={() => Promise.all([load(), loadNames()])} />
      </Section>
    ) : null;
  return (
    <Section title="Devices" count={list.length ? String(list.length) : undefined} className="span-all">
      <div className="devices">
        <div className="device-list">
          {list.length > 0 && (
            <ul aria-label={tr('Devices')}>
              {list.map((d) => {
                const on = !!d.seen && Date.now() - d.seen < ON_MS;
                return (
                  <li key={d.id}>
                    <button type="button" className="device-pick" aria-current={picked?.id === d.id ? 'true' : undefined} onClick={() => pick(d.id)}>
                      <span className="device-pick-name">
                        <span className={`device-dot ${on ? 'is-on' : ''}`} aria-hidden="true" />
                        {d.name}
                      </span>
                      <span className="device-pick-what">{summary(d, placeName)}</span>
                      <span className="device-pick-seen">{d.seen ? (on ? tr('On now') : tr('Last on {when}', { when: agoLong(d.seen) })) : tr('Link not opened yet')}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {!readOnly && (
            <form
              className="device-add"
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim()) void add();
              }}
            >
              <label htmlFor="device-name">{list.length ? tr('Add another device') : tr('Add a device')}</label>
              <div>
                <input id="device-name" className="field" value={name} maxLength={40} placeholder={tr('Kitchen tablet')} onChange={(e) => setName(e.target.value)} />
                <button type="submit" className="button button-quiet" disabled={!name.trim()}>
                  {tr('Make a link')}
                </button>
              </div>
              {addErr && <p className="crit-text" role="alert">{addErr}</p>}
            </form>
          )}
          {!picked && err && <p className="crit-text" role="alert">{err}</p>}
          {list.length === 0 && (
            <p className="settings-note">
              {tr('A device opens its link once. It sees the boards and switches lights, but can\'t touch containers or open Settings.')}
            </p>
          )}
          {wallBoards.length > 0 && (
            <p className="settings-note wall-boards">
              {tr('Wall boards:')}{' '}
              {wallBoards.map((b, i) => (
                <span key={b.id}>
                  {i > 0 && ', '}
                  <Link to={`/b/${b.id}?arrange=1&back=${encodeURIComponent('/settings?tab=devices')}`}>{b.name}</Link>
                </span>
              ))}
            </p>
          )}
          {list.length > 0 && names !== null && (
            <label className="check device-names">
              <input type="checkbox" checked={names} disabled={readOnly} onChange={(e) => void saveNames(e.target.checked)} />
              {tr('Devices show who is watching, listening and asking')}
            </label>
          )}
          {auth === 'forward' && list.length > 0 && (
            <p className="settings-note">{tr('Sign a lost device out at your proxy too: its sign-in there is separate.')}</p>
          )}
          {auth === 'none' && list.length > 0 && (
            <p className="settings-note">{tr('With sign-in off, a removed device keeps full access, like any browser on your network.')}</p>
          )}
        </div>

        {picked ? (
          <DeviceEditor
            key={picked.id}
            d={picked}
            readOnly={readOnly}
            canRemove={!readOnly || auth !== 'none'}
            places={places}
            placeName={placeName}
            link={link?.id === picked.id ? link : null}
            onLink={setLink}
            onSave={(patch) => void save(picked.id, patch)}
            onRemove={async () => {
              setErr('');
              const sent = await send(`/api/household/${picked.id}`, { method: 'DELETE' });
              // Gone already, from another screen, is as good as removed. A proxy's sign-in page is not.
              if (!sent.ok && !(sent.status === 404 && sent.body?.error)) {
                return setErr(typeof sent.body?.error === 'string' ? sent.error : tr("{name} wasn't removed. Try again.", { name: picked.name }));
              }
              setLink(null);
              await load();
            }}
            err={err}
          />
        ) : (
          <div className="device-editor device-empty">
            <p>{tr('No devices yet. Name one, then open its link on that device or scan its code.')}</p>
          </div>
        )}
      </div>
    </Section>
  );
}

/** A board's colors, under its page in a device's list: saved as they change, for every screen that shows it. */
function PageColors({ board, name }: { board: string; name: string }) {
  const { snap } = useStore();
  const [look, setLook] = useState<BoardLook | undefined>();
  const [err, setErr] = useState('');
  const stamp = snap?.boardSaved?.at;
  /** Colors that didn't load aren't shown, and none are saved over them. */
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const load = useCallback(async () => {
    const r = await getJson<{ board?: { look?: BoardLook } }>(`/api/boards/${encodeURIComponent(board)}`);
    if (!('data' in r) || !r.data.board) return setState('failed');
    setLook(r.data.board.look);
    setState('ready');
  }, [board]);
  useEffect(() => void load(), [load, stamp]);
  if (state === 'loading') return null;
  if (state === 'failed') return <LoadFailed text={tr("Couldn't load that board.")} retry={load} />;
  return (
    <div className="device-colors">
      <BoardColors
        look={look}
        label={false}
        onChange={(next) => {
          setLook(next);
          setErr('');
          void saveBoardLook(board, next).then((e) => e && setErr(e));
        }}
      />
      <p className="settings-note">{tr('{board} shows these on every screen.', { board: name })}</p>
      {err && <p className="crit-text" role="alert">{err}</p>}
    </div>
  );
}

function DeviceEditor({
  d,
  readOnly,
  canRemove,
  places,
  placeName,
  link,
  onLink,
  onSave,
  onRemove,
  err,
}: {
  d: Listed;
  readOnly: boolean;
  /** Read-only mode still lets someone signed in take a device's access away. */
  canRemove: boolean;
  places: Place[];
  placeName: (p: string) => string;
  link: { id: string; url: string; panel?: string } | null;
  onLink: (l: { id: string; url: string; panel?: string } | null) => void;
  onSave: (patch: Patch) => void;
  onRemove: () => Promise<void>;
  err: string;
}) {
  const [name, setName] = useState(d.name);
  const [copied, setCopied] = useState(false);
  const order = d.opens ? [d.opens, ...(d.pages ?? [])] : [];
  const setOrder = (next: string[]) => onSave({ opens: next[0] ?? '', pages: next.slice(1) });
  const move = (i: number, by: number) => {
    const next = [...order];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    setOrder(next);
  };
  const look = d.look ?? {};
  const setLook = (k: keyof DeviceLook, v: string | boolean | undefined) => onSave({ look: { ...look, [k]: v === '' ? undefined : v } });
  const lookSelect = (k: keyof DeviceLook, label: string, options: [string, string][]) => (
    <label>
      <span>{tr(label)}</span>
      <select className="field" disabled={readOnly} value={look[k] === undefined ? '' : String(look[k])} onChange={(e) => setLook(k, k === 'clock24' ? (e.target.value === '' ? '' : e.target.value === 'true') : e.target.value)}>
        <option value="">{tr(KEEP)}</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {tr(l)}
          </option>
        ))}
      </select>
    </label>
  );
  // The board to arrange for a page: the board itself, or the board a single widget lives on.
  const boardOf = (p: string) => (p === '/' || p.startsWith('/b/') ? p : p.startsWith('/w/') ? (p.split('/')[2] === 'home' ? '/' : `/b/${p.split('/')[2]}`) : null);
  const [linkErr, setLinkErr] = useState('');
  const newLink = async () => {
    setLinkErr('');
    const sent = await send<{ path: string }>(`/api/household/${d.id}/link`);
    if (!sent.ok) return setLinkErr(sent.error);
    onLink({ id: d.id, url: `${location.origin}${sent.data.path}` });
  };
  const [panelShows, setPanelShows] = useState('');
  /** The page whose board colors are open under it. */
  const [colorsOf, setColorsOf] = useState('');
  const eink = useEink();
  const boardName = (b: string) => (b === '/' ? placeName('/') : placeName(b));
  const newPanel = async () => {
    setLinkErr('');
    const sent = await send<{ panel: string }>(`/api/household/${d.id}/panel`);
    if (!sent.ok) return setLinkErr(sent.error);
    onLink({ id: d.id, url: link?.url ?? '', panel: `${location.origin}${sent.data.panel}` });
  };
  const copy = async (text: string) => {
    // Refused: the field selects itself to copy by hand.
    if (await copyText(text)) setCopied(true);
  };

  return (
    <div className="device-editor">
      <div className="device-head">
        <input
          className="field device-name"
          aria-label={tr('Device name')}
          value={name}
          maxLength={40}
          disabled={readOnly}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name.trim() !== d.name && onSave({ name: name.trim() })}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        <span className="settings-note">{d.seen ? tr('Last checked in {when}.', { when: agoLong(d.seen) }) : tr('Link not opened yet.')}</span>
      </div>
      {(err || linkErr) && (
        <p className="crit-text" role="alert">
          {err || linkErr}
        </p>
      )}

      {link?.url && (
        <div className="device-made" role="status">
          <Qr text={link.url} label={tr('QR code of the link for {name}', { name: d.name })} />
          <div>
            <p>
              {tx('Open this link on {name}, or scan the code with it. Patchboard shows it only now, and anyone with it gets the same view.', { name: <strong>{d.name}</strong> })}
            </p>
            <div className="device-copy">
              <input className="field mono" readOnly value={link.url} aria-label={tr('Link for {name}', { name: d.name })} onFocus={(e) => e.currentTarget.select()} />
              <button type="button" className="button button-quiet" onClick={() => void copy(link.url)}>
                {copied ? tr('Copied') : tr('Copy link')}
              </button>
            </div>
          </div>
        </div>
      )}

      <section className="device-part" aria-labelledby={`pages-${d.id}`}>
        <h3 id={`pages-${d.id}`}>{tr('Pages')}</h3>
        {order.length === 0 && <p className="settings-note">{tr('Empty, the device stays on the page it last showed.')}</p>}
        <ol className="device-pages">
          {order.map((p, i) => (
            <li key={p}>
              <span className="device-page-num">{i === 0 ? tr('Opens on') : tr('Page {n}', { n: i + 1 })}</span>
              <select className="field" value={p} disabled={readOnly} aria-label={i === 0 ? tr('Opens on') : tr('Page {n}', { n: i + 1 })} onChange={(e) => setOrder(order.map((x, j) => (j === i ? e.target.value : x)))}>
                <PlaceOptions places={places.filter(([v]) => v === p || !order.includes(v))} />
              </select>
              {!readOnly && (
                <span className="device-page-tools">
                  <button type="button" className="device-move" disabled={i === 0} aria-label={tr('Move {name} up', { name: placeName(p) })} onClick={() => move(i, -1)}>
                    <Arrow to="up" />
                  </button>
                  <button type="button" className="device-move" disabled={i === order.length - 1} aria-label={tr('Move {name} down', { name: placeName(p) })} onClick={() => move(i, 1)}>
                    <Arrow to="down" />
                  </button>
                  <button type="button" className="device-move" aria-label={tr('Remove {name}', { name: placeName(p) })} onClick={() => setOrder(order.filter((x) => x !== p))}>
                    ×
                  </button>
                </span>
              )}
              {boardOf(p) && (
                <span className="device-page-links">
                  <Link className="text-button" to={`${boardOf(p)}?arrange=1&back=${encodeURIComponent(`/settings?tab=devices&device=${d.id}`)}`}>
                    {p.startsWith('/w/') ? tr('Edit widget') : tr('Edit board')}
                  </Link>
                  {!readOnly && !eink && (
                    <button type="button" className="text-button" aria-expanded={colorsOf === p} onClick={() => setColorsOf(colorsOf === p ? '' : p)}>
                      {tr('Colors')}
                    </button>
                  )}
                </span>
              )}
              {colorsOf === p && boardOf(p) && <PageColors board={boardOf(p) === '/' ? 'home' : boardOf(p)!.slice(3)} name={boardName(boardOf(p)!)} />}
            </li>
          ))}
        </ol>
        {!readOnly && order.length < MAX_PAGES && (
          <select className="field device-page-add" aria-label={tr('Add a page')} value="" onChange={(e) => e.target.value && setOrder([...order, e.target.value])}>
            <option value="">{order.length ? tr('Add a page') : tr('Pick the page it opens on')}</option>
            <PlaceOptions places={places.filter(([v]) => !order.includes(v))} />
          </select>
        )}
        {order.length > 1 && (
          <label className="device-inline">
            <span>{tr('Turns pages')}</span>
            <select className="field" value={d.rotate ?? 0} disabled={readOnly} onChange={(e) => onSave({ rotate: Number(e.target.value) })}>
              {ROTATE_SECONDS.map((s) => (
                <option key={s} value={s}>
                  {s === 0 ? tr('Only when swiped') : s < 60 ? tr('Every {n} seconds', { n: s }) : s === 60 ? tr('Every minute') : tr('Every {n} minutes', { n: s / 60 })}
                </option>
              ))}
            </select>
          </label>
        )}
      </section>

      <section className="device-part" aria-labelledby={`screen-${d.id}`}>
        <h3 id={`screen-${d.id}`}>{tr('Screen')}</h3>
        <div className="device-grid">
          <label>
            <span>{tr('Kind of screen')}</span>
            <select className="field" value={d.screen ?? ''} disabled={readOnly} onChange={(e) => onSave({ screen: e.target.value })}>
              <option value="">{tr('Standard')}</option>
              <option value="eink">{tr('E-ink')}</option>
              <option value="eink-color">{tr('Color e-ink')}</option>
            </select>
          </label>
          <label>
            <span>{tr('Dims at night')}</span>
            <select className="field" value={d.dim ?? ''} disabled={readOnly} onChange={(e) => onSave({ dim: e.target.value })}>
              <option value="">{tr('Never')}</option>
              {DIM_HOURS.map((h) => (
                <option key={h} value={h}>
                  {dimLabel(h)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{tr('Problems shown')}</span>
            <select className="field" value={d.trouble ?? ''} disabled={readOnly} onChange={(e) => onSave({ trouble: e.target.value })}>
              <option value="">{tr('All of them')}</option>
              <option value="here">{tr('Only apps the house uses')}</option>
              <option value="none">{tr('None')}</option>
            </select>
          </label>
          <label>
            <span>{tr('Monitor colors')}</span>
            <select className="field" value={d.tint ?? 'gray'} disabled={readOnly} onChange={(e) => onSave({ tint: e.target.value })}>
              <option value="gray">{tr('Gray')}</option>
              <option value="blue">{tr('Blue')}</option>
              <option value="color">{tr('Full color')}</option>
            </select>
          </label>
        </div>
      </section>

      <section className="device-part" aria-labelledby={`look-${d.id}`}>
        <h3 id={`look-${d.id}`}>{tr('Look')}</h3>
        <div className="device-grid">
          {lookSelect(
            'theme',
            msg('Theme'),
            THEMES.map((t) => [t.id, t.name]),
          )}
          {lookSelect('scheme', msg('Mode'), [
            ['dark', msg('Dark')],
            ['light', msg('Light')],
            ['auto', msg('Match the system')],
          ])}
          {lookSelect('density', msg('Density'), [
            ['compact', msg('Compact')],
            ['comfortable', msg('Comfortable')],
            ['large', msg('Large')],
          ])}
          {lookSelect('clock24', msg('Time'), [
            ['false', msg('12-hour')],
            ['true', msg('24-hour')],
          ])}
          {lookSelect('temp', msg('Temperature'), [
            ['f', '°F'],
            ['c', '°C'],
            ['both', msg('Both')],
          ])}
          {lookSelect('lang', msg('Language'), LANGUAGES)}
          {lookSelect('locale', msg('Dates and numbers'), REGIONS)}
          {lookSelect(
            'currency',
            msg('Prices in'),
            CURRENCIES.map((c) => [c, c]),
          )}
        </div>
      </section>

      {canRemove && (
        <section className="device-part" aria-labelledby={`link-${d.id}`}>
          <h3 id={`link-${d.id}`}>{tr('Link')}</h3>
          {!readOnly && (
            <p className="settings-note">
              {tr('A panel with no browser (TRMNL, Inky, ESP32) shows a picture from its own address.')}
            </p>
          )}
          <div className="device-actions">
            {!readOnly && (
              <>
                <HoldButton className="button button-quiet" hint={tr('Hold to make a new link. The old one stops working.')} onConfirm={() => void newLink()}>
                  {tr('New link')}
                </HoldButton>
                <button type="button" className="button button-quiet" onClick={() => void newPanel()}>
                  {tr('New panel address')}
                </button>
              </>
            )}
            <HoldButton className="text-button" danger hint={tr('Hold to remove. The device stops working as a household device.')} onConfirm={() => void onRemove()}>
              {tr('Remove device')}
            </HoldButton>
          </div>
          {link?.panel && (
            <>
              <label className="device-inline">
                <span>{tr('Panel shows')}</span>
                <select className="field" value={panelShows} onChange={(e) => setPanelShows(e.target.value)}>
                  <option value="">{tr('The server: status, weather and gauges')}</option>
                  {/* Any widget with a number of its own, as one big number. */}
                  {places
                    .filter((p) => p[2] && p[3] && (NUMBERS[p[3]] || p[3] === 'markets'))
                    .map(([v, l]) => (
                      <option key={v} value={v.slice(3)}>
                        {l}
                      </option>
                    ))}
                </select>
              </label>
              <input className="field mono" readOnly value={`${link.panel}${panelShows ? `?widget=${panelShows}` : ''}`} aria-label={tr('Panel picture for {name}', { name: d.name })} onFocus={(e) => e.currentTarget.select()} />
              <p className="settings-note">
                {tx("Add {w} and {h} for the panel's size, or use {bmp} in place of {png}. A widget shows the number its One number setting picks. A new address retires the last.", {
                  w: <code>w=</code>,
                  h: <code>h=</code>,
                  bmp: <code>.bmp</code>,
                  png: <code>.png</code>,
                })}
              </p>
            </>
          )}
        </section>
      )}
    </div>
  );
}
