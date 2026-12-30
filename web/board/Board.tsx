// The Home board: widgets on a 12-column grid, packed like masonry so tall
// and short widgets never leave ragged gaps. View mode has no handles.
// Customize enters edit mode: drag to reorder (or use the arrow buttons),
// pick a size, remove, add from the drawer; Save or Cancel. The board is
// stored on the server, so every device shows the same one. A phone shows it
// as a single column, in the board's order until someone arranges there:
// from then on the phone has its own order and wider screens keep theirs.

import { SkyIcon } from '../components/SkyIcon.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { Roll } from '../components/Roll.tsx';
import { useMemo, type ContextType, type CSSProperties, Fragment, memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useLeaveGuard } from '../lib/leave.ts';
import { type Board as BoardData, cleanBoardName, DEFAULT_COLUMNS, EMPTY_BOARD, HOME_ID, MIN_COLUMN_PX, narrowOrder, noteKey, NUMBERS, phoneOrder, spanOf, type Spot, STARTERS, WIDGET_INFO, type Widget, type WidgetType, widgetInfo, widgetTitle, widthsOf, knownWidget } from '../../shared/board.ts';
import { usePhone } from '../lib/phone.ts';
import { useLongPress } from '../lib/longpress.ts';
import { NumberView } from './OneNumber.tsx';
import { CarWidget } from './CarWidget.tsx';
import { PrinterWidget } from './PrinterWidget.tsx';
import { DocumentsWidget, GitWidget, ManagersWidget, MinersWidget, MonitoringWidget, NextcloudWidget } from './AppWidgets.tsx';
import { ChoresWidget, ListWidget, PeopleWidget, RoomsWidget, ShadesWidget, ThermostatWidget } from './HaWidgets.tsx';
import { einkOn } from '../lib/eink.ts';
import { Guard } from '../components/Guard.tsx';
import { HoldButton } from '../components/Hold.tsx';
import { LoadFailed } from '../components/LoadFailed.tsx';
import { boardChanges } from '../../shared/boardchange.ts';
import { dayAndTime, sayChange, sayChanges } from '../lib/changes.ts';
import { type OldVersion, Versions } from './Versions.tsx';
import { type Draft, dropDraft, keepDraft, type Kept, keptDraft, newSlot, thisTab } from '../lib/draft.ts';
import { LookPanel } from '../components/LookPanel.tsx';
import { forThisServer, leftOut } from './ready.ts';
import { HeaderPanel } from '../components/HeaderSettings.tsx';
import { WidgetCtx, useWidget } from './widget-context.ts';
import { NeedsApp, type RenderWidget, waitsForApp, WidgetGallery } from './Gallery.tsx';
import { Editor } from './Editor.tsx';
import { spanLabel, unusableIn } from './WidgetOptions.tsx';
import { DownloadsWidget } from './Downloads.tsx';
import { ListeningWidget, WatchedWidget } from './Media.tsx';
import { CamerasWidget } from './Cameras.tsx';
import { BookmarksWidget, ClocksWidget, ReleasesWidget, RssWidget, SearchWidget } from './Outside.tsx';
import { FrameWidget } from './FrameWidget.tsx';
import { PicturesWidget } from './PicturesWidget.tsx';
import { BackupsWidget } from './BackupsWidget.tsx';
import { VersionClash } from '../components/VersionClash.tsx';
import { type Clash, type Loaded, addBoard, putBoard, type Tried } from '../lib/boards.ts';
import { LinkdingWidget } from './LinkdingWidget.tsx';
import { LeavingWidget } from './LeavingWidget.tsx';
import { CountdownWidget, MarketsWidget, SkyWidget } from './Kiosk.tsx';
import { t, tc } from '../lib/i18n.ts';
import { send, sendOr } from '../lib/send.ts';
import { canTrimHeight } from './fit.ts';
import { placeOf, type Press, useGlide, useLift, useTurns } from '../lib/lift.ts';
import type { NutData, StatsData, SystemData, TruenasData, UptimeData, WeatherData } from '../../shared/types.ts';
import { HA_WIDGETS } from '../../shared/ha.ts';
import { headlineUps, upsLabel, upsLevel } from '../../shared/ups.ts';
import { AppTiles } from '../components/AppTiles.tsx';
import { PatchRow } from '../components/PatchRow.tsx';
import { Unread } from '../components/Rows.tsx';
import { Spark, Split } from '../components/Spark.tsx';
import { HealthStrip } from '../components/Squares.tsx';
import { Arrow, Empty, Grip, Icon, Meter, Section } from '../components/ui.tsx';
import { VersionLine } from '../components/WhatsNew.tsx';
import { useHistory, useJson } from '../lib/api.ts';
import { dropLastLook, holdBoardLook, useAppearance, useShown } from '../lib/appearance.ts';
import { useLanding } from '../lib/landing.ts';
import { agoLong, deg, pct, size, uptime, weatherText } from '../lib/format.ts';
import { WeatherDisplay } from './WeatherDisplay.tsx';
import { WeatherSheet } from './WeatherSheet.tsx';
import { checkFor, containerMap, ctrState, serviceFor, statusLine } from '../lib/services.ts';
import { storageLevel, useLimits, useNow, useSource, useStore } from '../lib/store.tsx';
import { JsonWidgetView, parseConfig } from './JsonWidget.tsx';
import { Attention, Changes, FeedsBrief, Inbox, NextUp, NowPlaying, RecentlyAdded, UpcomingBrief } from '../views/Home.tsx';
import { HomeAssistantWidget, WakeWidget, UptimeWidget, DnsWidget, SpeedWidget, PhotosWidget, ProxmoxWidget, DrivesWidget, SyncWidget, HostsWidget, PowerWidget, StorageWidget, DockerHostsWidget, NetworkWidget, CalendarWidget, NotesWidget, BooksWidget, RequestsWidget } from './HomeWidgets.tsx';
import { locale } from '../lib/region.ts';
import { Button } from '../components/Button.tsx';

const GAP_PX = 24;
/**
 * The steps a wall board takes to fit a short screen, each only while it is
 * still too tall (styles.css, .board[data-tight]), in this order: 1, less
 * room between and inside the cards, and the status line names only the
 * worst alerts; 2, a two-line Home Assistant tile set on one line; then the
 * lists shorten (useFit); 3, a download client's rows fold into its heading,
 * which says how many are downloading, and one in trouble stays; 4, on an
 * upright tablet, Right now's services and the download clients two to a
 * row; and only then do the posters get smaller. A count beside a heading
 * stays: it says what a shortened list leaves out.
 */
const TIGHT = 4;
/** The steps taken before any list is shortened. */
const ROOM = 2;
/** On an upright tablet a list keeps this many rows, and who is watching keeps its bars; the page scrolls instead. */
const UPRIGHT_ROWS = 3;
const NONE: Widget[] = [];

// Boards seen on this device, so going back to one draws it at once and the
// fetch only refreshes it. A wall tablet swiping between boards never shows
// a blank frame.
const boardCache = new Map<string, Loaded>();

/** What the page around a board needs to know of it: its widget types, '@wall' for a wall board, '@no-attention' for one without Needs attention. */
export function widgetTypes(board: BoardData, homeStatusSize: string): string[] {
  return [
    ...board.widgets.map((w) => (w.type === 'attention' && (w.config?.style === 'card' || homeStatusSize === 'hidden') ? 'attention-card' : w.type)),
    ...(board.wall ? ['@wall'] : []),
    ...(board.widgets.some((w) => w.type === 'attention') ? [] : ['@no-attention']),
  ];
}

/** The same, from a board fetched ahead, before it has drawn. */
export function cachedWidgetTypes(id: string, homeStatusSize: string): string[] {
  const c = boardCache.get(id);
  return c ? widgetTypes(c.board, homeStatusSize) : [];
}

/** Fetch a board ahead of time, so the first visit is as quick as the next. */
export async function warmBoard(id: string): Promise<void> {
  if (boardCache.has(id)) return;
  try {
    const res = await fetch(`/api/boards/${encodeURIComponent(id)}`);
    if (res.ok) boardCache.set(id, (await res.json()) as Loaded);
  } catch {
    // It loads when opened instead.
  }
}

/** How long a board that didn't load waits before it is asked for again, and how long one request may take. */
const RETRY_MS = 5_000;
const LOAD_MS = 20_000;

/** The board is there, and this version can't read it: from a newer Patchboard, or damaged. */
class Unreadable extends Error {}

/** A board from the server, null where there is none. Anything else an address can answer with (an error, a proxy's page) throws. */
async function loadBoard(id: string): Promise<Loaded | null> {
  const res = await fetch(`/api/boards/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(LOAD_MS) });
  const body = (await res.json()) as { board?: BoardData; custom?: boolean; rev?: string; error?: string; unreadable?: boolean };
  // Patchboard says why in JSON. A 404 without that is a proxy's, and Home is never missing.
  if (res.status === 404 && body.error && id !== HOME_ID) return null;
  if (body.unreadable) throw new Unreadable('unreadable');
  if (!res.ok || !Array.isArray(body.board?.widgets)) throw new Error(String(res.status));
  return { board: body.board, custom: !!body.custom, rev: body.rev };
}

function useBoard(id: string) {
  const [board, setBoard] = useState<BoardData | null>(() => boardCache.get(id)?.board ?? null);
  const [custom, setCustom] = useState(() => boardCache.get(id)?.custom ?? false);
  const [missing, setMissing] = useState(false);
  /** The last load failed: no board to show, or an older version of it. Nothing stands in for it, and nothing is saved until one loads. */
  const [failed, setFailed] = useState(false);
  /** The server has it and can't read it. */
  const [unreadable, setUnreadable] = useState(false);
  const ask = useRef<() => Promise<void>>(async () => {});
  // Saved from another device or tab: load it again, without a blank frame.
  const saved = useStore().snap?.boardSaved;
  const stamp = saved && (saved.id === id || saved.id === '*') ? saved.at : 0;
  const shownId = useRef(id);
  useEffect(() => {
    let turn = 0;
    let again: ReturnType<typeof setTimeout> | undefined;
    if (shownId.current !== id) {
      shownId.current = id;
      setBoard(boardCache.get(id)?.board ?? null);
      setCustom(boardCache.get(id)?.custom ?? false);
      setFailed(false);
      setUnreadable(false);
    }
    setMissing(false);
    const load = async () => {
      clearTimeout(again);
      const mine = ++turn;
      try {
        const got = await loadBoard(id);
        if (mine !== turn) return;
        setFailed(false);
        setUnreadable(false);
        setMissing(!got);
        if (!got) return;
        boardCache.set(id, got);
        setBoard(got.board);
        setCustom(got.custom);
      } catch (e) {
        if (mine !== turn) return;
        setFailed(true);
        setUnreadable(e instanceof Unreadable);
        again = setTimeout(() => void load(), RETRY_MS);
      }
    };
    ask.current = load;
    void load();
    return () => {
      turn = -1;
      clearTimeout(again);
    };
  }, [id, stamp]);
  /** The version on screen, for a change to say what it began from. */
  const rev = () => boardCache.get(id)?.rev;
  /** Save, or with null reset Home or delete another board. `base`: the version it began from. */
  const save = async (b: BoardData | null, base?: string): Promise<string | Clash | null> => {
    if (!board || failed) return t("Can't load the latest version of this board. You can change it once it loads.");
    const put = await putBoard(id, b, base);
    if ('error' in put) return put.error;
    if ('clash' in put) return put.clash;
    show(put.saved);
    return null;
  };
  /** Put a version from the server on screen; null when the board is gone. */
  const show = (now: Loaded | null) => {
    if (!now) return void boardCache.delete(id);
    boardCache.set(id, now);
    setBoard(now.board);
    setCustom(now.custom);
  };
  return { board, custom, missing, failed, unreadable, retry: () => ask.current(), save, rev, latest: () => boardCache.get(id)?.board, show };
}

/**
 * The room the board's foot takes under the cards. On a wall board the foot
 * is a bar that slides in over the bottom instead (html[data-wall] .board-foot), and the
 * board gives back its last row's 24px gap, so the cards run to 16px from
 * the bottom of the screen: 16 - 20 - 24.
 */
/** The board's gap under each card: 24px, less on a wall board drawn tight (useFit). */
function rowGap(el: Element | null | undefined): number {
  const board = el?.closest('.board');
  return (board && parseFloat(getComputedStyle(board).getPropertyValue('--row-gap'))) || 24;
}

function footReserve(el: HTMLElement, zoom = 1): number {
  const foot = el.parentElement?.querySelector<HTMLElement>('.board-foot');
  if (!foot) return 0;
  const cs = getComputedStyle(foot);
  // A foot that slides in over the bottom takes no room: the lowest card's box may run on
  // by the gap under it, which is empty, and a little more. 28 at the usual 24px gap.
  if (cs.position === 'fixed') return -(rowGap(el) + 4);
  // Most days it is empty: no news about a version.
  if (cs.display === 'none') return 0;
  return foot.getBoundingClientRect().height + parseFloat(cs.marginTop) * zoom;
}

/**
 * A fitted wall board ends at the bottom of the screen, not wherever its
 * cards happen to stop: the last card in each column grows down to the
 * line above the board's foot, so every column shares one bottom edge and a
 * sparse board doesn't leave the lower part of a TV empty. Only a card's
 * minimum height changes, and a card's top depends only on the cards above
 * it, so growing one never moves another and the result settles at once.
 */
function useWallFill(on: boolean, el: HTMLDivElement | null) {
  useEffect(() => {
    if (!el) return;
    const cells = () => [...el.querySelectorAll<HTMLElement>(':scope > .cell')];
    const clear = () => {
      delete el.dataset.filling;
      for (const c of cells()) {
        delete c.dataset.filled;
        delete c.dataset.level;
        c.style.removeProperty('--fill');
      }
    };
    if (!on) return clear();
    let frame = 0;
    // Each card's own height, as last seen before it was grown.
    const natural = new WeakMap<HTMLElement, number>();
    // Room the page's own padding takes below the foot, learned from any overshoot.
    let spare = 0;
    let size = '';
    const ro = new ResizeObserver(() => run());
    const run = () => {
      cancelAnimationFrame(frame);
      // Marked filling from the moment a pass is due until one changes nothing, so the wall
      // check waits for this as well as for Fit: a late frame can bring the pass after Fit is done.
      el.dataset.filling = '';
      frame = requestAnimationFrame(() => {
        // Whether this pass changed a card.
        let changed = false;
        const zoom = parseFloat(getComputedStyle(document.body).zoom) || 1;
        const now = `${window.innerWidth}:${window.innerHeight}:${zoom}`;
        if (now !== size) {
          size = now;
          spare = 0;
          // A card grown level with its neighbor is measured afresh at a new size.
          if (el.querySelector(':scope > .cell[data-filled]')) return (clear(), run());
        }
        // Grown cards that push the page past the window give the overshoot back.
        const over = (document.documentElement.scrollHeight - window.innerHeight) / zoom;
        // The same line Fit trims lists to, so a grown card never reads to Fit as one that's too tall.
        const reserve = footReserve(el, zoom);
        const line = (window.innerHeight - reserve - 20) / zoom;
        // The card is the cell less its gap below.
        const gap = rowGap(el);
        const room = (r: DOMRect) => Math.floor(line - spare - (r.top + window.scrollY) / zoom - gap);
        // Learned only from a grown card that reaches lowest, is no taller than it was
        // asked to be, and was asked for exactly its room where it stands now. A card
        // whose own content is taller (cameras, a list Fit hasn't trimmed yet), or one
        // that has just been moved down by a card above it, overshoots for reasons the
        // next pass puts right; counting those left the board short for good.
        const lowest = Math.max(0, ...cells().map((c) => c.getBoundingClientRect().bottom));
        // The board still as tall as its cards were a moment ago (their spans follow a frame
        // later) overshoots too, and that is no slack either. A card's span rounds up to
        // whole 4px rows, so the board may end that much under its lowest card.
        const settled = el.getBoundingClientRect().bottom <= lowest + 4 * zoom + 1;
        const held = settled && cells().some((c) => {
          const r = c.getBoundingClientRect();
          const asked = parseFloat(c.style.getPropertyValue('--fill'));
          if (c.dataset.filled === undefined || r.bottom < lowest - 1 || asked !== room(r)) return false;
          const body = c.querySelector<HTMLElement>('.cell-body');
          return !!body && body.getBoundingClientRect().height / zoom <= asked + 4;
        });
        if (over > 0.5 && held) spare += Math.ceil(over);
        const all = cells().map((c) => ({ c, r: c.getBoundingClientRect(), leveled: c.dataset.level !== undefined }));
        // A card grown level with its neighbor holds the board's height while that neighbor
        // shrinks, so the board alone wouldn't say: watch each card's own box too.
        for (const { c } of all) if (c.firstElementChild) ro.observe(c.firstElementChild);
        const shares = (a: DOMRect, b: DOMRect) => a.left < b.right - 1 && a.right > b.left + 1;
        for (const { c, r } of all) {
          if (c.dataset.filled === undefined) natural.set(c, r.height / zoom - gap);
          // The lowest card in every column it covers: nothing sits under it.
          const under = all.filter((o) => o.c !== c && o.r.top > r.top + 1 && shares(o.r, r));
          const last = !under.length;
          let fill = room(r);
          // A short card beside a taller one, above a card that spans them both,
          // grows level with its neighbor instead of leaving a hole over the wide card.
          let level = false;
          if (!last) {
            const next = under.reduce((a, o) => (o.r.top < a.r.top ? o : a));
            // Level with a card at its own height, never with one that was itself grown level:
            // two such cards would hold each other up after the taller one shrank.
            const beside = all.filter((o) => o.c !== c && !o.leveled && o.r.top < next.r.top - 1 && shares(o.r, next.r) && !shares(o.r, r));
            const line = Math.max(0, ...beside.map((o) => o.r.bottom));
            fill = Math.floor((line - r.top) / zoom - gap);
            level = line > r.bottom + 4 || (c.dataset.filled !== undefined && c.style.getPropertyValue('--fill') === `${fill}px`);
          }
          // A card drawn to the size of its room (Sun and moon, Countdown, the Weather
          // display) can give up some height, but squeezed far under its own it spills
          // over its edge: on a board too tall for its screen it keeps its own height.
          // Any other card is only ever made taller, so a small room does it no harm.
          const sized = c.dataset.type === 'sky' || c.dataset.type === 'countdown' || !!c.querySelector('.wd-room');
          if ((last || level) && fill > 0 && (!sized || fill >= (natural.get(c) ?? 0) * 0.7)) {
            const v = `${fill}px`;
            if (c.style.getPropertyValue('--fill') !== v || c.dataset.filled === undefined || level !== (c.dataset.level !== undefined)) changed = true;
            if (c.style.getPropertyValue('--fill') !== v) c.style.setProperty('--fill', v);
            c.dataset.filled = '';
            if (level) c.dataset.level = '';
            else delete c.dataset.level;
          } else if (c.dataset.filled !== undefined) {
            changed = true;
            delete c.dataset.filled;
            delete c.dataset.level;
            c.style.removeProperty('--fill');
          }
        }
        // A pass that changed something is followed by one that confirms it: a card asked
        // for a new height may not resize at all, and nothing else would look again.
        if (changed) run();
        else delete el.dataset.filling;
      });
    };
    ro.observe(el);
    window.addEventListener('resize', run);
    run();
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      window.removeEventListener('resize', run);
      clear();
    };
  }, [on, el]);
}

/** Each card's own measuring, and the board's lining up of two lists, for Fit when it doesn't wait for the browser to draw. */
const measures = new WeakMap<Element, () => void>();

/** How far past the screen, as a share of it, a fitted board may run and still keep its lists short. */
const NEARLY = 0.25;

/** Where a card stands once it has stopped gliding, in screen pixels. Measured on its way, a board that runs past the screen could look as if it fit. */
function landed(c: HTMLElement, zoom: number): DOMRect {
  const r = c.getBoundingClientRect();
  const going = getComputedStyle(c).transform;
  if (going === 'none') return r;
  const m = new DOMMatrix(going);
  return new DOMRect(r.x - m.e * zoom, r.y - m.f * zoom, r.width, r.height);
}

/**
 * Fit the screen: while the board runs past the bottom of the window, take
 * items off the list widget doing the most to push it there, a few at a time,
 * until it fits or nothing more can go. A little past the screen even then,
 * the lists stay short and the page scrolls a little. Far past it (NEARLY) the
 * page scrolls whatever they do, so every list gets its full length back;
 * except on a wall board, which nobody scrolls, where the lists stay short.
 * An upright tablet has the height for a few rows of everything: the space
 * around things goes first, a list keeps UPRIGHT_ROWS, what's playing keeps
 * its bars, and the page scrolls by whatever is left over.
 * Rows then come back one at a time where a column has room for them. Starts
 * over when the window's size changes or the board is saved.
 *
 * A wall board that still runs past the screen is drawn tighter, a step at a
 * time, and trimmed again after each (TIGHT). The text stays the size the
 * device asked for, and every control and count stays; the room around them
 * gives way instead.
 *
 * `inHand`: a card is being dragged or resized. Nothing is measured until it is set down.
 */
function useFit(on: boolean, el: HTMLDivElement | null, widgets: Widget[], arranging = false, wall = false, one = false, paused = false, onRoom?: () => void, hold = false, data?: unknown, inHand = false): { trim: Record<string, number>; left: Record<string, number>; posters: Record<string, number>; bare: Record<string, true>; tight: number; over: number } {
  /** How many rows each list had before Fit's first cut. */
  const full = useRef<Record<string, number>>({});
  /** Once nothing more can go: how far down the page the board reaches. Rows may come back above it, never past it. */
  const reach = useRef<number | null>(null);
  /** Lists given rows back, and how often each then had to lose them again: late data can do that, so it gets a few tries. */
  const gave = useRef(new Set<string>());
  const retaken = useRef(new Map<string, number>());
  /** The rows just given back, to take away again if they moved another card too far. */
  const lastGive = useRef<{ id: string; before: number; past: Map<string, number> } | null>(null);
  const roomed = useRef(onRoom);
  roomed.current = onRoom;
  const [trim, setTrim] = useState<Record<string, number>>({});
  const [posters, setPosters] = useState<Record<string, number>>({});
  /** Wall shelves whose posters are at their smallest and whose titles step aside. */
  const [bare, setBare] = useState<Record<string, true>>({});
  /** How tightly a wall board is drawn, 0 to TIGHT. */
  const [tight, setTight] = useState(0);
  /** Until when a change of room is the board's own tightening, not the window's. */
  const tightening = useRef(0);
  /** Pixels still past the window once nothing more can be trimmed. */
  const [over, setOver] = useState(0);
  /** Trimmed as far as it goes and still too tall: stop, and show lists whole. */
  const [gaveUp, setGaveUp] = useState(false);
  /** Rows each shortened list really holds back, counted. Not every widget hides one row for each step of its count, and lists change. */
  const [held, setHeld] = useState<Record<string, number>>({});
  /** Every list whole for the moment it takes to count them, between two frames. Never drawn. */
  const [counting, setCounting] = useState(false);
  const [viewport, setViewport] = useState(() => `${window.innerWidth}:${window.innerHeight}`);
  useEffect(() => {
    // A browser's bar comes and goes as the page scrolls. With a list open that isn't new room:
    // the board is fitted to the new height once the list is closed.
    const onResize = () => setViewport((was) => (paused && was.startsWith(`${window.innerWidth}:`) ? was : `${window.innerWidth}:${window.innerHeight}`));
    window.addEventListener('resize', onResize);
    if (!paused) onResize();
    return () => window.removeEventListener('resize', onResize);
  }, [paused]);
  /** Taller than wide, and not a wall. */
  const upright = !wall && window.innerHeight > window.innerWidth;
  /** The last cut, to check it bought room: the widget, its count before, its height before. */
  const lastCut = useRef<{ id: string; before?: number; height: number; expect: number } | null>(null);
  /** The look at the board as it was last drawn. */
  const checkNow = useRef(() => {});
  /** Widgets whose cuts bought nothing (a poster row, a list already shorter than its count). */
  const noGain = useRef(new Set<string>());
  /** When Fit last changed the board (a step, smaller posters): it looks again soon for a while after. */
  const acted = useRef(0);
  const shape = JSON.stringify(widgets.map(({ id, type, size, span, config }) => ({ id, type, size, span, config })).sort((a, b) => a.id.localeCompare(b.id)));
  /** Arranging by touch puts a row of controls over each card. Lists keep the length they had until it's over. */
  const holding = useRef<string | null>(null);
  const kept = hold && (holding.current === null || holding.current === viewport.split(':')[0]);
  holding.current = hold ? (holding.current ?? viewport.split(':')[0]) : null;
  const keptRef = useRef(kept);
  keptRef.current = kept;
  const fitted = useRef('');
  /** Fit starts over: every list whole, none open, nothing remembered. */
  const afresh = () => {
    roomed.current?.();
    setTrim({});
    setPosters({});
    setBare({});
    setTight(0);
    setOver(0);
    setGaveUp(false);
    setHeld({});
    lastCut.current = null;
    noGain.current = new Set();
    reach.current = null;
    gave.current = new Set();
    retaken.current = new Map();
    lastGive.current = null;
    delete el?.dataset.settled;
  };
  useEffect(() => {
    const now = `${on} ${viewport} ${shape}`;
    // Nothing changed while the lists were held: they are already the right length.
    if (kept || fitted.current === now) return;
    fitted.current = now;
    afresh();
  }, [on, viewport, shape, kept]);
  useEffect(() => {
    if (!on || !el) return;
    const home = el.closest('.home');
    if (!home) return;
    // Only available room matters. Observing the board's parent also catches
    // Welcome disappearing and board tabs appearing, without resetting when
    // Fit itself changes the board's height.
    let room: number[] = [];
    /** The room last seen with a scrollbar showing, and without one. */
    let seen: Record<string, number[]> = {};
    let bar = '';
    const ro = new ResizeObserver(() => {
      if (keptRef.current) return;
      const foot = el.parentElement?.querySelector<HTMLElement>('.board-foot');
      // The width with the scrollbar's own counted back in: trimming that makes the page fit takes the
      // scrollbar away, and a board 15px wider is the same room, not a reason to start over. Counting
      // it as new room put the lists back, the scrollbar back, and Fit trimming again, forever.
      // Both in screen pixels: at a density other than 100% the board's clientWidth is in the page's
      // zoomed units and the scrollbar isn't, so the sum still moved and the loop came back.
      const scrollbar = window.innerWidth - document.documentElement.clientWidth;
      const box = el.getBoundingClientRect();
      const next = [box.top + window.scrollY, box.width + scrollbar, foot?.getBoundingClientRect().height ?? 0];
      // A zoomed page also shifts by a fraction of a pixel when the board's height changes (the
      // header above it grew 0.2px at the large density): that is the same room too.
      const same = (a?: number[]) => !!a && next.every((v, i) => Math.abs(v - a[i]) < 2);
      if (room.length && same(room)) return;
      // The scrollbar's 10px can also wrap a line of the header, or unwrap it, which moves the board.
      // With a scrollbar and without one are two rooms, and going back to the one it had is not
      // news. A change while the scrollbar stays as it was is, and what the other one was is forgotten.
      const now = scrollbar > 0 ? 'shown' : 'gone';
      const known = now !== bar && same(seen[now]);
      seen = now === bar ? { [now]: next } : { ...seen, [now]: next };
      bar = now;
      if (known) return void (room = next);
      // Drawing a wall tighter moves the board up under a tighter status line: the
      // same window, not new room. Starting over would loosen it and tighten it, forever.
      const self = performance.now() < tightening.current;
      room = next;
      if (self) return;
      afresh();
    });
    ro.observe(home);
    for (const child of home.children) if (!child.contains(el)) ro.observe(child);
    const foot = el.parentElement?.querySelector('.board-foot');
    if (foot) ro.observe(foot);
    return () => ro.disconnect();
  }, [on, el]);
  useEffect(() => {
    // A list is open past its cut: the board scrolls, and nothing else on it moves.
    if (!on || !el || gaveUp || paused || kept || inHand) return;
    let timer = 0;
    const check = () => {
      // Mid-drag or mid-resize the layout is in flux: wait for the drop.
      if (el.querySelector('.is-dragging, .is-resizing')) return;
      // Marked again below once there is nothing left to do: the wall check waits for it.
      delete el.dataset.settled;
      // Page coordinates, so a scrolled page measures the same as one at the top.
      // The foot (Customize, New board) stays on screen too.
      const reserve = footReserve(el);
      let floor = window.innerHeight - reserve - 20 - window.scrollY;
      const drawnAt = parseFloat(getComputedStyle(document.body).zoom) || 1;
      const cells = [...el.querySelectorAll<HTMLElement>(':scope > .cell')].map((c) => ({ c, r: landed(c, drawnAt), w: widgets.find((x) => `w-${x.id}` === c.id) }));
      // A wall board's cards run to the very bottom, so the few pixels the page keeps
      // under the board count too: without them a board could sit 4px past the screen
      // and read as fitting. Skipped while the board is still as tall as its cards
      // were a frame ago.
      if (wall && cells.length) {
        const zoom = parseFloat(getComputedStyle(document.body).zoom) || 1;
        const lowest = Math.max(...cells.map((x) => x.r.bottom));
        const kept = window.innerHeight - (document.documentElement.scrollHeight - window.scrollY - lowest);
        // A few pixels only: a page far taller than its board is mid-load, not padded.
        if (el.getBoundingClientRect().bottom <= lowest + 4 * zoom + 1 && floor - kept > 0 && floor - kept <= 16 * zoom) floor = kept;
      }
      const screen = floor;
      // A pixel or two is rounding, or a header a hair taller: not past the end.
      if (reach.current !== null) floor = Math.max(floor, reach.current - window.scrollY + 2);
      // Weather has no count of its own to set, but its three days can go when a board is too tall.
      const shown = (x: Widget) => trim[x.id] ?? Number(x.config?.limit ?? widgetInfo(x.type).options.limit?.[0] ?? (x.type === 'weather' ? 3 : 0));
      // Restore cuts that bought no height. Fixed headings can make a useful
      // removed row much smaller than the widget average, so measure the gain.
      const cut = lastCut.current;
      if (cut) {
        lastCut.current = null;
        const now = cells.find((x) => x.w?.id === cut.id);
        if (now && cut.height - now.r.height < Math.min(4, cut.expect * 0.4)) {
          noGain.current.add(cut.id);
          setTrim((t) => {
            const next = { ...t };
            if (cut.before === undefined) delete next[cut.id];
            else next[cut.id] = cut.before;
            return next;
          });
          return;
        }
      }
      // A card grown to the bottom of a wall board and no taller than it was asked to be
      // isn't too tall: where it ends is the wall fill's to settle, a few pixels either way.
      // Not while the page scrolls, though: a card whose own words are those few pixels
      // taller can't be made shorter by the fill, so Fit has to take its next step. Which
      // of the two looked first used to decide whether a wall ended 6px past its screen.
      const bottom = Math.max(0, ...cells.map((x) => x.r.bottom));
      const boardZoom = parseFloat(getComputedStyle(document.body).zoom) || 1;
      const scrolls = document.documentElement.scrollHeight > window.innerHeight + 1 && el.getBoundingClientRect().bottom <= bottom + 4 * boardZoom + 1;
      const asked = (c: HTMLElement) => {
        const fill = parseFloat(c.style.getPropertyValue('--fill'));
        const body = c.querySelector<HTMLElement>('.cell-body');
        const zoom = parseFloat(getComputedStyle(document.body).zoom) || 1;
        return c.dataset.filled !== undefined && !!body && body.getBoundingClientRect().height / zoom <= fill + (scrolls ? 0.5 : 4);
      };
      const spare = (x: { w: Widget; items: number; min: number }) => (x.w.type === 'now' ? x.items - 1 : x.items - x.min);
      const over = cells.filter((x) => x.r.bottom > floor && !asked(x.c)).sort((a, b) => b.r.bottom - a.r.bottom);
      const give = lastGive.current;
      lastGive.current = null;
      // A card that ran past the end before the rows came back is not this list's doing.
      if (give && over.some((x) => x.r.bottom + window.scrollY > (give.past.get(x.c.id) ?? -Infinity) + 2)) {
        // Longer, it pushed a card into another column, past the end. That list stays as it was.
        retaken.current.set(give.id, 9);
        gave.current.delete(give.id);
        acted.current = performance.now();
        setTrim((t) => ({ ...t, [give.id]: give.before }));
        return;
      }
      // An upright wall's Weather card lets its hourly row go before anything else:
      // the days under it still say what's coming, and the card opens the forecast.
      if (wall && one) {
        for (const low of over) {
          const card = cells.find((x) => x.w?.type === 'weather' && !bare[x.w.id] && x.r.top <= low.r.top && x.c.querySelector('.ww-hours'));
          if (card?.w) {
            acted.current = performance.now();
            setBare((b) => ({ ...b, [card.w!.id]: true }));
            return;
          }
        }
      }
      // Nobody scrolls a wall: one past the screen is drawn a step tighter, and measured
      // again. A step with nothing to change on this board is passed over, so the board
      // settles sooner: no Home Assistant tiles, no download rows, more than one column.
      const changes = (step: number) =>
        step === 2 ? !!el.querySelector('.ha-act') : step === 3 ? !!el.querySelector(".cell[data-type='downloads'] .dl-list:not(.dl-stuck) .dl-row") : step === 4 ? one && matchMedia('(min-width: 560px)').matches && !!el.querySelector('.now-block, .dl-group') : true;
      const tighten = (upTo: number) => {
        if (!(wall || upright) || !over.length) return 0;
        // Off a wall there is one step: less room around things. Nothing on a card changes.
        if (upright) upTo = 1;
        let step = tight + 1;
        while (step <= upTo && !changes(step)) step++;
        if (step > upTo) return 0;
        acted.current = performance.now();
        tightening.current = performance.now() + 1000;
        noGain.current = new Set();
        setTight(step);
        return step;
      };
      // Less room around the cards first, and a tile on one line, before any list loses a row.
      if (tighten(ROOM)) return;
      for (const low of over) {
        // Anything sharing its columns, at or above it, can make room. The
        // list with the most to spare goes first, so cuts spread evenly
        // instead of leaving one widget with a single row.
        const pick = cells
          .filter((x) => x.w && !noGain.current.has(x.w.id) && x.r.top <= low.r.top && x.r.left < low.r.right - 1 && x.r.right > low.r.left + 1)
          // Poster shelves use a horizontal row. Removing their posters
          // leaves the same height and only creates empty space.
          .filter((x) => canTrimHeight([...x.c.querySelectorAll('li')].map((item) => item.getBoundingClientRect().top)))
          .map((x) => {
            const lim = widgetInfo(x.w!.type).options.limit;
            const now = shown(x.w!);
            // Rows shown: list items, or for Right now the longest server or client's rows.
            const blocks = [...x.c.querySelectorAll('.now-block')].map((b) => b.querySelectorAll('.stream').length);
            const rows = blocks.length ? Math.max(...blocks) : [...x.c.querySelectorAll('li')].filter((li) => li.getClientRects().length).length;
            const items = Math.max(1, Math.min(now, rows || now));
            // Height per row across the whole widget, for what a cut should save.
            const perRow = x.r.height / Math.max(1, blocks.length ? blocks.reduce((a, b) => a + b, 0) : rows || items);
            // What Right now's download rows take, while Fit hasn't touched it yet: each
            // client's heading already says how many and how fast, so they fold before anything else.
            const fold = x.w!.type === 'now' && trim[x.w!.id] === undefined ? [...x.c.querySelectorAll('.now-dl .stream, .now-dl .now-foot:not(.crit-text)')].reduce((sum, row) => sum + row.getBoundingClientRect().height, 0) : 0;
            // Right now can go to no rows at all: each service folds to one line, its heading
            // and what's playing, which still answers who's watching.
            // Weather's days set side by side, as on a wide card, are one row: dropping
            // some leaves the row as tall as before, so they go together or not at all.
            const days = [...x.c.querySelectorAll('.ww-days > li')].map((d) => d.getBoundingClientRect().top);
            const row = x.w!.type === 'weather' && days.length > 1 && !canTrimHeight(days);
            return { ...x, w: x.w!, now, items, perRow, fold, row, min: x.w!.type === 'weather' ? 0 : x.w!.type === 'now' ? (upright ? UPRIGHT_ROWS : 0) : Math.max(lim?.[1] ?? Infinity, upright ? UPRIGHT_ROWS : 0) };
          })
          .filter((x) => x.fold > 0 || x.items > x.min)
          // One row held back would cost the line that says so: a list loses two or none.
          .filter((x) => wall || trim[x.w.id] !== undefined || x.w.type === 'now' || x.w.type === 'weather' || x.items - x.min >= 2)
          // Right now's download rows fold first. Then the list with the most to
          // spare, and Right now counts its last row per service as not spare: who is
          // watching and how far in outlasts another list's sixth row, and folds to a
          // line of titles only when the lists have nothing left. Weather's days go last.
          .sort((a, b) => Number(b.fold > 0) - Number(a.fold > 0) || Number(a.w.type === 'weather') - Number(b.w.type === 'weather') || spare(b) - spare(a) || b.r.height - a.r.height)[0];
        if (!pick) continue;
        if (pick.fold > 0) {
          lastCut.current = { id: pick.w.id, before: undefined, height: pick.r.height, expect: pick.fold };
          setTrim((t) => ({ ...t, [pick.w.id]: pick.now }));
          return;
        }
        const need = Math.ceil((low.r.bottom - floor) / pick.perRow);
        const least = !wall && pick.w.type !== 'now' && pick.w.type !== 'weather' && trim[pick.w.id] === undefined ? 2 : 1;
        if (gave.current.delete(pick.w.id)) {
          retaken.current.set(pick.w.id, (retaken.current.get(pick.w.id) ?? 0) + 1);
          reach.current = null;
        }
        const step = pick.row ? pick.items : Math.max(least, Math.min(need, Math.ceil((pick.items - pick.min) / 2)));
        if (trim[pick.w.id] === undefined) full.current[pick.w.id] = pick.items;
        lastCut.current = { id: pick.w.id, before: trim[pick.w.id], height: pick.r.height, expect: step * pick.perRow };
        setTrim((t) => ({ ...t, [pick.w.id]: Math.max(pick.min, pick.items - step) }));
        return;
      }
      // Download rows fold into their clients' headings, and an upright tablet's cards set
      // two to a row, before a poster gets smaller: neither loses a picture.
      if (tighten(TIGHT)) return;
      // Keep every item in a horizontal shelf. When rows alone cannot fit,
      // reduce artwork size with its aspect ratio intact, never its count.
      // A wall shelf whose titles have gone can take its posters down to 64px.
      const least = (id?: string) => (wall && id && bare[id] ? 64 : 96);
      // In the page's own pixels, as the poster size is set: measured on screen at the large
      // density, a 96px poster reads 105px, still above its least, and asking for 96 again
      // changed nothing, so Fit stopped there with the board past the screen.
      const zoom = parseFloat(getComputedStyle(document.body).zoom) || 1;
      const artOf = (c: HTMLElement) => (c.querySelector('.posters .poster')?.getBoundingClientRect().height ?? 0) / zoom;
      for (const low of over) {
        const shelf = cells.find((x) => x.w?.type === 'recent' && x.r.top <= low.r.top && x.r.left < low.r.right && x.r.right > low.r.left && artOf(x.c) > least(x.w.id) + 1);
        if (shelf?.w) {
          acted.current = performance.now();
          setPosters((p) => ({ ...p, [shelf.w!.id]: Math.max(least(shelf.w!.id), Math.floor(artOf(shelf.c) - (low.r.bottom - floor) / zoom - 4)) }));
          return;
        }
      }
      // Nobody scrolls a wall: a shelf at its smallest posters that still runs past the
      // screen lets its titles go, and keeps the posters, which carry their titles in the art.
      if (wall) {
        for (const low of over) {
          const shelf = cells.find((x) => x.w?.type === 'recent' && !bare[x.w.id] && x.r.top <= low.r.top && x.r.left < low.r.right && x.r.right > low.r.left && x.c.querySelector('.posters .poster-title'));
          if (shelf?.w) {
            acted.current = performance.now();
            setBare((b) => ({ ...b, [shelf.w!.id]: true }));
            return;
          }
        }
      }
      // Nothing more can go. Cuts go list by list, so one can end shorter than its column needs:
      // rows come back, one at a time, wherever there is room under the card.
      const lowest = Math.max(0, ...cells.map((x) => x.r.bottom));
      const hopeless = !upright && over.length > 0 && lowest - screen > innerHeight * NEARLY;
      if (!wall && !hopeless && cells.length) {
        const zoom = parseFloat(getComputedStyle(document.body).zoom) || 1;
        reach.current ??= Math.max(screen, ...cells.map((x) => x.r.bottom)) + window.scrollY;
        // With the pixel or two the next look allows: rows that came back only then made the board change as Arrange opened.
        const end = Math.max(floor, reach.current - window.scrollY + 2);
        for (const x of cells) {
          const id = x.w?.id;
          if (!x.w || !id || x.w.type === 'now' || x.w.type === 'weather' || trim[id] === undefined || (retaken.current.get(id) ?? 0) > 2) continue;
          const short = (full.current[id] ?? 0) - trim[id];
          if (short < 1) continue;
          const rows = [...x.c.querySelectorAll('li')].map((li) => li.getBoundingClientRect().height).filter(Boolean);
          const row = Math.max(...rows, 24 * zoom);
          // The last two come back together, and take the line that spoke for them away.
          const back = short <= 2 ? short : 1;
          const line = short <= 2 ? (x.c.querySelector('.cell-more')?.getBoundingClientRect().height ?? 0) : 0;
          const below = cells.filter((y) => y.r.top >= x.r.top && y.r.left < x.r.right - 1 && y.r.right > x.r.left + 1);
          if (Math.max(...below.map((y) => y.r.bottom)) + row * back - line > end) continue;
          gave.current.add(id);
          lastGive.current = { id, before: trim[id], past: new Map(over.map((o) => [o.c.id, o.r.bottom + window.scrollY])) };
          acted.current = performance.now();
          setTrim((t) => {
            const next = { ...t };
            if (back === short) delete next[id];
            else next[id] = t[id] + back;
            return next;
          });
          return;
        }
      }
      setOver(Math.max(0, ...cells.filter((x) => !asked(x.c)).map((x) => Math.round(x.r.bottom - screen))));
      // Arranging only reports the overflow of a board too tall for Fit; its lists
      // are shown whole once you're viewing again.
      if (hopeless && !arranging) setGaveUp(true);
      if (cells.length) el.dataset.settled = '';
      recount.current();
    };
    let frame = 0;
    checkNow.current = check;
    /**
     * While arranging, every step in one frame: a card set down makes the others move once, not
     * again and again under the hand. A slow computer takes what is left in the next frame.
     */
    const atOnce = () => {
      const until = performance.now() + 40;
      for (let last; last !== checkNow.current && performance.now() < until; ) {
        last = checkNow.current;
        // Two lists lined up keep each other's height: a cut in one buys nothing until they are lined up again.
        flushSync(() => measures.get(el)?.());
        flushSync(() => el.querySelectorAll(':scope > .cell').forEach((c) => measures.get(c)?.()));
        // A step changes the board, and with it what the next one looks at.
        flushSync(() => checkNow.current());
      }
    };
    const queue = () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
      if (arranging && !wall) return void (frame = requestAnimationFrame(atOnce));
      // Mid-sequence (a cut or a step just made), measure again sooner so Fit settles fast.
      timer = window.setTimeout(() => {
        // Then wait for a frame to be drawn. Each card's place on the grid follows its
        // height a frame behind (a ResizeObserver, which only runs when the browser draws),
        // and on a busy first load frames come late: measuring on the timer alone found a
        // card that had shrunk with the cards under it not yet moved up, cut the wrong
        // lists, and sometimes gave up on a board that fits.
        frame = requestAnimationFrame(() => {
          timer = window.setTimeout(check, 0);
        });
      }, lastCut.current || performance.now() - acted.current < 400 ? 30 : 90);
    };
    const ro = new ResizeObserver(queue);
    ro.observe(el);
    // A card can get shorter without the board doing so, when another column is the tallest: that's room too.
    for (const card of el.querySelectorAll<HTMLElement>(':scope > .cell > .cell-inner')) ro.observe(card);
    queue();
    return () => {
      ro.disconnect();
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [on, el, widgets, trim, posters, bare, tight, gaveUp, arranging, wall, upright, one, paused, inHand]);
  const recount = useRef(() => {});
  recount.current = () => {
    const ids = wall || arranging || paused || !on || gaveUp || !el ? [] : widgets.filter((w) => w.type !== 'now' && w.type !== 'weather' && trim[w.id] !== undefined).map((w) => w.id);
    if (!ids.length) return;
    const rows = () => ids.map((id) => el!.querySelectorAll(`#w-${CSS.escape(id)} .cell-body li`).length);
    const cut = rows();
    flushSync(() => setCounting(true));
    const whole = rows();
    flushSync(() => setCounting(false));
    const next = Object.fromEntries(ids.map((id, i) => [id, Math.max(0, whole[i] - cut[i])]));
    setHeld((h) => (JSON.stringify(h) === JSON.stringify(next) ? h : next));
  };
  // Fresh data can lengthen a list without moving anything, which Fit never notices. Looked at now and then.
  const lastCount = useRef(0);
  useEffect(() => {
    if (performance.now() - lastCount.current < 10_000 || document.hidden || el?.dataset.settled === undefined) return;
    lastCount.current = performance.now();
    const timer = setTimeout(() => recount.current(), 0);
    return () => clearTimeout(timer);
  }, [data]);
  // Right now folds to its titles and Weather to today, each with its own way in; a wall has nobody to press.
  const left: Record<string, number> = {};
  for (const w of widgets) if (!wall && w.type !== 'now' && w.type !== 'weather' && trim[w.id] !== undefined) left[w.id] = held[w.id] ?? Math.max(0, (full.current[w.id] ?? 0) - trim[w.id]);
  if (!on) return { trim: {}, left: {}, posters: {}, bare: {}, tight: 0, over: 0 };
  // Nobody scrolls a wall: lists stay at their shortest there, so as much of the board as can be is on screen.
  return gaveUp && !wall ? { trim: {}, left: {}, posters: {}, bare: {}, tight: 0, over } : { trim: counting ? {} : trim, left, posters, bare, tight, over };
}

/** The height of a card's "Show n more", which stands under its list and outside it. */
const moreHeight = (body: HTMLElement) => body.querySelector<HTMLElement>(':scope > .cell-more')?.offsetHeight ?? 0;

/** The controls over a card on a touch screen, which take room of their own. With a mouse they float. */
const barHeight = (inner: Element | null) => {
  const bar = inner?.querySelector<HTMLElement>(':scope > .cell-tools');
  const css = bar && getComputedStyle(bar);
  return css && css.position !== 'absolute' ? bar.offsetHeight + parseFloat(css.marginBottom) : 0;
};

type Seat = { c: number; r: number };

/** Where every card sits, in the board's own columns and rows. */
function seatsOf(el: HTMLElement, cols: number): Record<string, Seat> {
  const zoom = parseFloat(getComputedStyle(document.body).zoom) || 1;
  const box = el.getBoundingClientRect();
  const out: Record<string, Seat> = {};
  for (const cell of el.querySelectorAll<HTMLElement>(':scope > .cell')) {
    const at = cell.getBoundingClientRect();
    out[cell.id] = { c: Math.round(((at.left - box.left) / (box.width + GAP_PX * zoom)) * cols) + 1, r: Math.round((at.top - box.top) / (4 * zoom)) + 1 };
  }
  return out;
}

/** A draft as it's saved: without what only this screen needs to know. */
const plain = ({ sides: _, ...board }: Draft): BoardData => board;

/** While a list is open past its cut, every card keeps its column and its place: only what
    the longer list reaches moves, straight down. Packed afresh, a card would jump across the board. */
function useKeptSeats(el: HTMLDivElement | null, base: Record<string, Seat> | null): Record<string, Seat> | null {
  const [seats, setSeats] = useState(base);
  useLayoutEffect(() => {
    if (!el || !base) return setSeats(null);
    const settle = () => {
      const down: { c: number; span: number; end: number }[] = [];
      const next: Record<string, Seat> = {};
      const cells = [...el.querySelectorAll<HTMLElement>(':scope > .cell')].filter((x) => base[x.id]);
      for (const cell of cells.sort((a, b) => base[a.id].r - base[b.id].r)) {
        const { c, r } = base[cell.id];
        const span = Number(cell.dataset.span) || 1;
        const at = Math.max(r, ...down.filter((d) => d.c < c + span && d.c + d.span > c).map((d) => d.end));
        next[cell.id] = { c, r: at };
        down.push({ c, span, end: at + (Number(/\d+/.exec(cell.style.gridRowEnd)?.[0]) || 1) });
      }
      setSeats((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    };
    settle();
    // A card's span follows its height as the browser draws; its neighbors follow in the same frame.
    const ro = new ResizeObserver(() => flushSync(settle));
    for (const cell of el.querySelectorAll(':scope > .cell > .cell-inner')) ro.observe(cell);
    return () => ro.disconnect();
  }, [el, base]);
  return base && seats;
}

/** Align close-sized reading/calendar cards without adding more than 48px. */
function useListCardAlignment(el: HTMLDivElement | null, widgets: string, paused: boolean): Record<string, number> {
  const [aligned, setAligned] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!el || paused) return;
    let frame = 0;
    const measure = () => {
      const zoom = parseFloat(getComputedStyle(document.body).zoom) || 1;
      const reserve = footReserve(el);
      const freeRoom = (innerHeight - el.getBoundingClientRect().bottom - scrollY - reserve - 20) / zoom;
      const occupied = [...el.querySelectorAll<HTMLElement>(':scope > .cell')].map((cell) => ({ cell, rect: landed(cell, zoom) }));
      const cards = occupied.filter(({ cell }) => cell.dataset.type === 'feeds' || cell.dataset.type === 'upcoming').map(({ cell, rect }) => {
        const body = cell.querySelector<HTMLElement>('.cell-body')!;
        const content = body.firstElementChild;
        const style = getComputedStyle(body);
        const height = (content?.getBoundingClientRect().height ?? 0) / zoom + moreHeight(body) + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + rowGap(el);
        const bar = barHeight(cell.querySelector(':scope > .cell-inner'));
        return { id: cell.id.slice(2), rect, top: rect.top, height, bar, extra: Math.max(0, rect.height / zoom - height - bar) };
      });
      const room = freeRoom + Math.max(0, ...cards.map((card) => card.extra));
      const next: Record<string, number> = {};
      for (const card of cards) {
        const following = occupied.filter(({ rect }) => rect.top > card.top + 1 && rect.left < card.rect.right - 1 && rect.right > card.rect.left + 1);
        const boundary = Math.min(el.getBoundingClientRect().bottom, ...following.map(({ rect }) => rect.top));
        // Use already-empty space below a shorter card before spending any
        // page height. A full-width row below both cards should never move.
        const clearance = Math.max(0, (boundary - card.top) / zoom - card.height - card.bar);
        const capacity = Math.min(48, clearance + Math.max(0, room));
        const peer = cards.find((other) => other.id !== card.id && Math.abs(other.top - card.top) < 4 && Math.max(0, other.height - card.height) <= capacity && Math.abs(other.height - card.height) <= 48);
        if (peer) next[card.id] = Math.max(card.height, peer.height);
      }
      setAligned((previous) => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    };
    const queue = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    const observer = new ResizeObserver(queue);
    observer.observe(el);
    for (const section of el.querySelectorAll('.feeds-brief, .upcoming-brief')) observer.observe(section);
    window.addEventListener('resize', queue);
    measures.set(el, measure);
    queue();
    return () => { measures.delete(el); observer.disconnect(); cancelAnimationFrame(frame); window.removeEventListener('resize', queue); };
  }, [el, widgets, paused]);
  return aligned;
}

/** The bar's undo and redo, drawn like the app's other line icons. */
const TurnIcon = ({ redo = false }: { redo?: boolean }) => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={redo ? { transform: 'scaleX(-1)' } : undefined}>
    <path d="M8 5 4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3" />
  </svg>
);

/** What a widget is called on this board. */
const nameOf = (w: Widget) => widgetTitle(w) || t(widgetInfo(w.type).name);

/** `all` with the cards on screen in their new order. The ones that aren't on screen keep their places. */
const within = (all: string[], shown: string[]): string[] => {
  let n = 0;
  return all.map((x) => (shown.includes(x) ? shown[n++] : x));
};

/** A small phone arranges names, not cards: the whole board in one short list. */
function ArrangeList({ list, home, onSay, onOrder, onEdit, onRemove, onHold, onCancel }: { list: Widget[]; home: boolean; onSay: (w: Widget, n: number) => void; onOrder: (ids: string[]) => void; onEdit: (w: Widget) => void; onRemove: (w: Widget) => void; onHold: (on: boolean) => void; onCancel: () => void }) {
  const [box, setBox] = useState<HTMLUListElement | null>(null);
  const ids = list.map((w) => w.id);
  const ref = useRef(ids);
  ref.current = ids;
  const lift = useLift(box, {
    onStart: () => onHold(true),
    onDrop: (id) => {
      onHold(false);
      const n = ref.current.indexOf(id);
      if (list[n]) onSay(list[n], n + 1);
    },
    onCancel: () => (onCancel(), onHold(false)),
    edges: () => ({ top: 0, bottom: document.querySelector('.board-bar')?.getBoundingClientRect().top ?? innerHeight }),
    onPoint: (id, card) => {
      if (!box) return;
      const rest = [...box.querySelectorAll<HTMLElement>(':scope > li')].map((el) => placeOf(el, box)).filter((p) => p.id !== id);
      const slot = placeOf(box.querySelector<HTMLElement>(`:scope > [data-lift="${CSS.escape(id)}"]`)!, box);
      const at = rest.findIndex((p) => (p.top >= slot.top ? card.top + slot.height : card.top) < p.top + p.height / 2);
      const next = rest.map((p) => p.id);
      next.splice(at < 0 ? next.length : at, 0, id);
      if (next.join() !== ref.current.join()) onOrder(next);
    },
  });
  useGlide(box, true, lift.lifted);
  const step = (id: string, by: number) => {
    const at = ids.indexOf(id);
    if (at + by < 0 || at + by >= ids.length) return;
    const next = [...ids];
    next.splice(at + by, 0, next.splice(at, 1)[0]);
    onOrder(next);
    onSay(list[at], at + by + 1);
  };
  return (
    <ul className="arr-list" ref={setBox}>
      {list.map((w) => {
        const name = nameOf(w);
        const can = widgetInfo(w.type).removable || (w.type === 'attention' && !home);
        return (
          <li key={w.id} data-lift={w.id} className={lift.lifted === w.id ? 'is-lifted' : ''}>
            <div className="arr-row">
              <Button kind="word" className="arr-remove" disabled={!can} onClick={() => {
                  const at = ids.indexOf(w.id);
                  onRemove(w);
                  setTimeout(() => ([...(box?.querySelectorAll<HTMLElement>('.arr-open') ?? [])][Math.min(at, ids.length - 2)] ?? document.querySelector<HTMLElement>('.board-turn button'))?.focus(), 30);
                }} aria-label={t('Remove {name}', { name })}>
                <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M8 12h8" /></svg>
              </Button>
              <Button kind="word" className="arr-open" disabled={!knownWidget(w.type)} onClick={() => onEdit(w)} aria-label={t('Edit {name}', { name })}>
                <span>{name}</span>
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
              </Button>
              <Button
                kind="word"
                className="arr-grip"
                aria-label={t('Move {name}', { name })}
                aria-description={t('Up and down arrows move it.')}
                onPointerDown={(e) => e.button === 0 && lift.take(w.id, e)}
                onKeyDown={(e) => {
                  const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
                  if (!by) return;
                  e.preventDefault();
                  step(w.id, by);
                  const el = e.currentTarget;
                  requestAnimationFrame(() => el.focus());
                }}
              >
                <Grip />
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** What the row of board tabs asks of the board under it. */
export type OpenBoard = (what: 'arrange' | 'add' | 'look' | 'header' | 'versions' | 'new') => void;

export function Board({ id = HOME_ID, now, onWidgets, onTight, onTools }: { id?: string; now: number; onWidgets?: (types: string[]) => void; onTight?: (tight: number) => void; onTools?: (open: OpenBoard | null, ready: boolean) => void }) {
  const { snap } = useStore();
  const navigate = useNavigate();
  const { board, custom, missing, failed, unreadable, retry, save, rev, latest, show } = useBoard(id);
  /** Nothing on a board can be changed while the last load of it failed. */
  const canEdit = !!board && !failed && !snap?.readOnly;
  const { homeApps, homeStatusSize } = useShown();
  // An alert that points at a widget (#w-power) lands on it once the board is drawn.
  useLanding(!!board);
  const types = board ? widgetTypes(board, homeStatusSize).join(',') : '';
  useEffect(() => {
    if (board) onWidgets?.(types.split(','));
  }, [types]);
  const [draft, setDraft] = useState<Draft | null>(null);
  // ?arrange=1, from a device's pages in Settings: open the board ready to arrange.
  const [params, setParams] = useSearchParams();
  /** Where Save or Cancel goes after arranging that started from a device in Settings. */
  const [backTo, setBackTo] = useState('');
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!board || params.get('arrange') !== '1') return;
    // Being arranged already, or a card's settings are open: what was changed stays.
    const had = draftRef.current;
    if (!snap?.readOnly) (setViewing(null), setLooking(false), openRef.current('arrange'));
    const back = params.get('back') ?? '';
    if (!had) setBackTo(back.startsWith('/settings?') ? back : '');
    // From Jump to: "Add widget: 3D printer" opens the drawer at that widget.
    const add = params.get('add');
    if (add && !snap?.readOnly) {
      setAddFind(WIDGET_INFO[add as WidgetType]?.name ?? add);
      setAdding(true);
    }
    params.delete('arrange');
    params.delete('back');
    params.delete('add');
    setParams(params, { replace: true });
  }, [!!board, params.get('arrange'), params.get('add')]);
  /** Arranging is over: back to the device it started from, or focus back where it started. */
  const doneArranging = () => {
    setDraft(null);
    setNotice('');
    if (backTo) setLeaving(true);
    else backToArrange();
  };
  // Once the draft is gone, so leaving doesn't ask about unsaved changes.
  useEffect(() => {
    if (!leaving || draft) return;
    const timer = setTimeout(() => navigate(backTo), 0);
    return () => clearTimeout(timer);
  }, [leaving, draft]);
  const [adding, setAdding] = useState(false);
  /** Add widget from the board's foot: the new widget is saved at once, without arranging. */
  const [quickAdd, setQuickAdd] = useState(false);
  const [addFind, setAddFind] = useState('');
  const [creating, setCreating] = useState(false);
  // The header's controls, over the board instead of a trip to Settings.
  const [headerOpen, setHeaderOpen] = useState(false);
  /** The widget whose settings are open. */
  const [setting, setSetting] = useState<string | null>(null);
  /** Settings opened from the board at rest: they have a Save of their own. */
  const [quick, setQuick] = useState(false);
  /** Phones: the arrange bar's second row of tools, shown on request. */
  const [tools, setTools] = useState(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [error, setError] = useState('');
  /** A note about the last layout applied, such as what it left out. */
  const [notice, setNotice] = useState('');
  // Said to a screen reader after a move or removal in Arrange board.
  const [said, setSaid] = useState('');
  useEffect(() => {
    setDraft(null);
    setError('');
    setNotice('');
  }, [id]);
  const editing = draft !== null;
  /** A saved version someone is looking at, in place of the board until they decide. */
  const [viewing, setViewing] = useState<OldVersion | null>(null);
  const [versions, setVersions] = useState(false);
  /** The tray with the board's look is out. */
  const [looking, setLooking] = useState<boolean | 'header'>(false);
  /** The bar is out and cards can be moved. One card's settings, opened from the board at rest, leave it at rest. */
  const arranging = editing && !quick && !quickAdd && !viewing;
  /** The widget just added, until its settings are closed. */
  const [fresh, setFresh] = useState('');
  // The version a draft began from. The board may load again under it, so a save says which it was
  // and the server refuses one that would undo another device's (VersionClash asks).
  const began = useRef<string | undefined>(undefined);
  /** A draft from before a reload that someone went on with: its own beginning and its undo steps. */
  const again = useRef<Kept | null>(null);
  const steps = useRef<{ past: Draft[]; next: Draft[] } | null>(null);
  /** This stretch of arranging, as it's kept on this device (lib/draft.ts), and the board it began from. */
  const slot = useRef('');
  const from = useRef<BoardData | null>(null);
  useEffect(() => {
    heldRev.current = undefined;
    if (!editing) {
      // Saved, or discarded: either way it's over. Leaving the page never comes by here, so then it stays.
      if (slot.current) dropDraft(id, slot.current);
      slot.current = '';
      return;
    }
    const k = again.current;
    again.current = null;
    began.current = k ? k.base : rev();
    from.current = k ? k.from : board;
    slot.current = k?.slot ?? newSlot();
  }, [editing]);
  /** This device is deleting the board itself. */
  const removing = useRef(false);
  /** What was being changed when the board was deleted elsewhere: whole, whether or not this browser could keep it. */
  const orphan = useRef<Kept | null>(null);
  useEffect(() => {
    const d = draftRef.current;
    if (!missing || !d || removing.current) return;
    if (from.current && slot.current && JSON.stringify(plain(d)) !== JSON.stringify(from.current)) {
      keep.current(false);
      orphan.current = { slot: slot.current, tab: thisTab(), at: Date.now(), open: false, base: began.current, from: from.current, draft: d, past: [], next: [] };
      // Offered in place of the board from here on, so ending the draft doesn't drop it.
      slot.current = '';
    }
    setHolding(false);
    setCarrying(null);
    closeGallery();
    setSetting(null);
    setLooking(false);
    setQuick(false);
    setQuickAdd(false);
    setClash(null);
    setDraft(null);
  }, [missing]);
  const lateCopy: Tried = useRef(null);
  /** The newer version a refused Reset or Delete named. Only the second hold uses it: a Save still asks. */
  const heldRev = useRef<string | undefined>(undefined);
  const [clash, setClash] = useState<(Clash & { mine: BoardData }) | null>(null);
  const [saving, setSaving] = useState(false);
  const saveDraft = async (d: Draft): Promise<string | null> => {
    const b = plain(d);
    setSaving(true);
    const r = await save(b, began.current);
    setSaving(false);
    if (!r || typeof r === 'string') return r;
    setClash({ ...r, mine: b });
    return t('Not saved yet: this board also changed on another device.');
  };
  /** The bar's Save, and the one in a card's settings. */
  const saveAll = async () => {
    const d = draftRef.current;
    if (!d) return;
    setError('');
    // Saving would drop an entry that can't be used, so its settings open on it instead.
    const wrong = d.widgets.find(unusableIn);
    if (wrong) {
      // The entry being typed is left alone until the cursor leaves it.
      (document.activeElement as HTMLElement | null)?.blur();
      setSetting(wrong.id);
      setTimeout(() => document.querySelector<HTMLElement>('.editor [aria-invalid]')?.focus(), 60);
      return setError(t("Something in {name} can't be used yet. Correct it, or take it out.", { name: nameOf(wrong) }));
    }
    const pick = d.widgets.find((w) => w.type === 'container' && !w.config?.container);
    if (pick) return (setSetting(pick.id), setError(t('Pick a container first.')));
    const err = await saveDraft({ ...d, widgets: pinColumns(d.widgets), name: d.name?.trim() || undefined });
    if (err) return setError(err);
    const now = draftRef.current;
    // Discarded, or taken off this page, while it was on its way.
    if (!now) return;
    if (now !== d && JSON.stringify(plain(now)) !== JSON.stringify(plain(d))) {
      // Changed since it was sent. What was sent is the board now, and the rest goes on from there.
      const kept = latest();
      began.current = rev();
      if (kept) {
        from.current = kept;
        // A card left alone since is the saved one: its place is set, and a key typed into it is put away.
        const next = { ...now, widgets: now.widgets.map((w) => (d.widgets.includes(w) ? (kept.widgets.find((x) => x.id === w.id) ?? w) : w)) };
        // That isn't a step to undo.
        if (hist.settled.current === now) hist.settled.current = next;
        flushSync(() => setDraft(next));
      }
      return setNotice(t('Saved, without what you changed since. Save again to keep that too.'));
    }
    // Drawn before anything else can happen: a letter typed into a field about to go would be lost.
    flushSync(() => {
      setSetting(null);
      setFresh('');
      setNotice('');
      if (!quick) return doneArranging();
      setQuick(false);
      setDraft(null);
    });
  };
  /** Out of a card's settings. At rest that drops the change, and a card that was only being added. */
  const closeSettings = () => {
    setSetting(null);
    setFresh('');
    if (quick) (setQuick(false), setDraft(null), setError(''), setNotice(''));
  };
  /** Reset or delete: someone else's newer version takes a second hold. */
  const remove = async (): Promise<string | null> => {
    removing.current = true;
    const r = await save(null, heldRev.current ?? began.current);
    removing.current = !r || (typeof r !== 'string' && !r.theirs);
    if (!r || typeof r === 'string') return r;
    if (!r.theirs) return null;
    heldRev.current = r.theirs.rev;
    return t('This board also changed on another device. Hold again to go ahead anyway.');
  };
  /** Out of Arrange, or the sheet that was open over the board. */
  const [goTo, setGoTo] = useState('');
  useEffect(() => {
    if (!goTo || draft) return;
    // A moment later, once leaving no longer asks about unsaved changes.
    const timer = setTimeout(() => navigate(goTo), 0);
    return () => clearTimeout(timer);
  }, [goTo, draft]);
  const settled = (to = '') => {
    setClash(null);
    setError('');
    setSetting(null);
    setQuick(false);
    if (quick || to) (setDraft(null), setNotice(''), setGoTo(to));
    else doneArranging();
  };
  // Ask before discarding unsaved arranging: leaving the page, the
  // tab, or switching boards.
  const orphaned = missing && !!orphan.current;
  const dirty = editing && !quickAdd && JSON.stringify(plain(draft)) !== JSON.stringify(board);
  /** Whether this browser could keep the draft: when it couldn't, closing the tab still asks. */
  const [safe, setSafe] = useState(false);
  useLeaveGuard(dirty || orphaned, safe && !orphaned ? t("Your changes to this board aren't saved. They wait here, on this device, until you come back.") : t("Your changes to this board aren't saved."), safe);
  // Escape while looking at a saved version goes back to arranging.
  useEffect(() => {
    if (!viewing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role=dialog]')) return;
      e.preventDefault();
      setViewing(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewing]);
  // A card taken off the board, or undone away, takes its settings with it.
  useEffect(() => {
    if (setting && !draft?.widgets.some((w) => w.id === setting)) (setSetting(null), setFresh(''));
  }, [setting, draft]);
  // Escape leaves Arrange when there is nothing to lose, as it closes every sheet.
  const leave = useRef(doneArranging);
  leave.current = doneArranging;
  useEffect(() => {
    if (!editing || quick || dirty || viewing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.body.classList.contains('is-lifting') || document.querySelector('[role=dialog]')) return;
      leave.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, quick, dirty, viewing]);
  const shown = viewing?.board ?? draft ?? board;
  // The board's look while it's on screen, and a draft's while arranging. Until it has loaded,
  // the one from the last visit stays (lib/appearance.ts).
  const lookKey = shown ? JSON.stringify(shown.look ?? null) : '';
  useLayoutEffect(() => (lookKey ? holdBoardLook(shown?.look) : undefined), [lookKey]);
  useEffect(() => dropLastLook, []);
  // Columns: the board's choice, fewer when the window can't fit them.
  const [boardEl, setBoardEl] = useState<HTMLDivElement | null>(null);
  // Touch: hold a card to arrange, as on a phone's home screen. Not on a wall board, where
  // a finger resting on the glass shouldn't open an editor.
  /** Held on a card: Arrange opens with that card already in hand. */
  const beginRef = useRef<(b: BoardData) => Draft>((b) => b);
  const takeHeld = useRef<(card: Element, at: Press) => void>(() => {});
  const holdToArrange = useCallback((card: Element, at: Press) => {
    takeHeld.current(card, at);
    setError('');
    setNotice('');
    setDraft((d) => d ?? (boardRef.current ? beginRef.current(boardRef.current) : null));
  }, []);
  const boardRef = useRef(board);
  boardRef.current = board;
  useLongPress(boardEl, '.cell', holdToArrange, !editing && canEdit && !board?.wall);
  const footPhone = usePhone();
  /** Arrange lays the page out again: scroll by as much, so the held card stays under the finger. */
  const heldAt = useRef<{ id: string; top: number } | null>(null);
  useLayoutEffect(() => {
    const h = heldAt.current;
    heldAt.current = null;
    const cell = editing && h && document.getElementById(`w-${h.id}`);
    if (!cell) return;
    // Card heights settle over a few frames, so keep at it until they have, or the card is moving.
    let frames = 24;
    const hold = () => {
      if (!boardEl || cell.classList.contains('is-dragging')) return;
      window.scrollBy({ top: placeOf(cell, boardEl).top - h.top, behavior: 'instant' });
      if (frames-- > 0) requestAnimationFrame(hold);
    };
    hold();
  }, [editing]);
  /**
   * Each card's column as it's shown now, written into the board when it's
   * saved: what you arranged is what stays, and a card whose neighbors grow
   * or shrink with live data never hops to another column.
   */
  const pinColumns = (ws: Widget[]): Widget[] => {
    // With columns missing here, where a card sits says nothing about the wide layout.
    // Nor in the phone's order, which a small upright tablet shows in two columns.
    if (!boardEl || footPhone || cols < 2 || cols < chosen) return ws;
    const rect = boardEl.getBoundingClientRect();
    const unit = (rect.width + GAP_PX) / cols;
    return ws.map((w) => {
      if (w.column) return w;
      const cell = document.getElementById(`w-${w.id}`);
      return cell ? { ...w, column: Math.max(1, Math.round((cell.getBoundingClientRect().left - rect.left) / unit) + 1) } : w;
    });
  };
  const [boardW, setBoardW] = useState(0);
  useEffect(() => {
    if (!boardEl) return;
    setBoardW(boardEl.clientWidth);
    const ro = new ResizeObserver(() => setBoardW(boardEl.clientWidth));
    ro.observe(boardEl);
    return () => ro.disconnect();
  }, [boardEl]);
  const chosen = shown?.columns ?? DEFAULT_COLUMNS;
  /** One column's width, for previews drawn at the size they'll be on this board. */
  const cols = boardW ? Math.min(chosen, Math.max(1, Math.floor((boardW + GAP_PX) / (MIN_COLUMN_PX + GAP_PX)))) : chosen;
  /** Room for fewer columns than the board has: this screen's own arrangement, if it has one. */
  const narrow = !footPhone && cols < chosen;
  const spotOf = (d: BoardData | null | undefined, wid: string) => (narrow ? d?.narrow?.[cols]?.find((x) => x.id === wid) : undefined);
  /** Columns a card takes on this screen. */
  const spanHere = (w: Widget, d: BoardData | null | undefined = shown) => Math.min(spotOf(d, w.id)?.span ?? spanOf(w, chosen), cols);
  /** Every card's place here, to change and hand to `withSpots`. */
  const spots = (d: Draft): Spot[] =>
    narrowOrder(d, cols).map((w) => {
      const own = spotOf(d, w.id);
      const column = own?.column ?? d.sides?.[cols]?.[w.id];
      return { id: w.id, ...(column ? { column } : {}), ...(own?.span ? { span: own.span } : {}) };
    });
  const withSpots = (d: Draft, list: Spot[]): Draft => (JSON.stringify(list) === JSON.stringify(spots(d)) ? d : { ...d, narrow: { ...d.narrow, [cols]: list } });
  const sidesNow = () => Object.fromEntries(Object.entries(seatsOf(boardEl!, cols)).map(([cell, seat]) => [cell.slice(2), seat.c]));
  /** The draft Arrange starts from. With columns missing here, cards stay on the side they were on. */
  const begin = (b: BoardData): Draft => {
    const d: Draft = structuredClone(b);
    if (!boardEl || footPhone || cols < 2 || cols >= chosen) return d;
    return { ...d, sides: { [cols]: sidesNow() } };
  };
  beginRef.current = begin;
  /** One column's width as drawn, for previews at the size they'll be on this board. */
  const colWidth = boardW ? (boardW - GAP_PX * (cols - 1)) / cols : 380;
  /** Lists Fit shortened that someone opened. New room closes them, since the board is fitted afresh. */
  const [opened, setOpened] = useState<string[]>([]);
  /** A drag or a resize in hand: everything until it ends is one step to undo. */
  const [holding, setHolding] = useState(false);
  // The same list from one draw to the next while nothing in it changed: Fit starts over on a new one.
  const fitted = shown ? (narrow ? shown.widgets.map((w) => ({ ...w, span: spanHere(w) })) : shown.widgets) : NONE;
  const fittingKey = narrow ? JSON.stringify(fitted) : '';
  const fitting = useMemo(() => fitted, [narrow ? fittingKey : shown?.widgets]);
  const { trim, left, posters, bare, tight, over } = useFit(!!shown?.fit && (cols > 1 || !!shown?.wall), boardEl, fitting, arranging, !!shown?.wall, cols === 1, opened.length > 0, () => setOpened((o) => (o.length ? [] : o)), arranging && matchMedia('(hover: none)').matches && draft!.fit === board?.fit && draft!.wall === board?.wall && draft!.columns === board?.columns, snap, holding);
  useEffect(() => setOpened([]), [id, arranging]);
  /** Where the cards sat when the first list was opened. */
  const [sat, setSat] = useState<Record<string, Seat> | null>(null);
  const seats = useKeptSeats(boardEl, opened.length ? sat : null);
  // The status line above names fewer alerts on a wall drawn tighter.
  useEffect(() => onTight?.(tight), [tight]);
  useWallFill(!!shown?.wall && !!shown?.fit && !arranging, boardEl);
  const alignedHeights = useListCardAlignment(boardEl, shown ? shown.widgets.map((w) => `${w.id}:${w.column ?? ''}:${w.span ?? ''}`).join(',') + JSON.stringify(narrow ? shown.narrow?.[cols] ?? '' : '') : '', opened.length > 0);
  const short = over;
  const hist = useTurns<Draft>(quickAdd ? null : draft, setDraft, holding || saving, sameField, steps);
  const keep = useRef<(open: boolean) => void>(() => {});
  keep.current = (open) => {
    const d = draftRef.current;
    if (!d || !slot.current || !from.current) return;
    if (JSON.stringify(plain(d)) === JSON.stringify(from.current)) return void (dropDraft(id, slot.current), setSafe(false));
    setSafe(keepDraft(id, { slot: slot.current, tab: thisTab(), at: Date.now(), open, base: began.current, from: from.current, draft: d, past: hist.past.current, next: hist.next.current }));
  };
  // Written a moment after each change, and at once when the page goes out of sight: a phone may never bring it back.
  useEffect(() => {
    if (!editing || holding) return;
    const timer = setTimeout(() => keep.current(true), 250);
    return () => clearTimeout(timer);
  }, [draft, holding]);
  useEffect(() => {
    if (!editing) return;
    const seen = () => keep.current(document.visibilityState === 'visible');
    const gone = () => keep.current(false);
    document.addEventListener('visibilitychange', seen);
    window.addEventListener('pagehide', gone);
    return () => {
      document.removeEventListener('visibilitychange', seen);
      window.removeEventListener('pagehide', gone);
      gone();
    };
  }, [editing]);
  /** Changes from before a reload, waiting for someone to go on with them or let them go. */
  const [waiting, setWaiting] = useState<Kept | null>(null);
  useEffect(() => {
    if (editing || !(canEdit || missing)) return setWaiting(null);
    const k = orphan.current ?? keptDraft(id);
    // Saved after all, and the answer got lost: nothing is waiting.
    if (k && board && JSON.stringify(plain(k.draft)) === JSON.stringify(board)) return (dropDraft(id, k.slot), setWaiting(null));
    setWaiting(k);
  }, [editing, canEdit, missing, id, board]);
  const letGo = (k: Kept) => {
    orphan.current = null;
    dropDraft(id, k.slot);
    setWaiting(keptDraft(id));
  };
  const goOn = (k: Kept) => {
    orphan.current = null;
    again.current = k;
    steps.current = { past: k.past, next: k.next };
    setError('');
    const typed = k.draft.widgets.filter((w) => k.keys?.includes(w.id)).map(nameOf);
    setNotice(typed.length ? t("Type the key for {names} again. Patchboard doesn't keep an unsaved key in this browser.", { names: typed.join(', ') }) : '');
    setDraft(k.draft);
  };
  /** What was just taken off the board, said in the bar beside Undo. */
  const [gone, setGone] = useState('');
  /** A drag or a resize given up: the board as it was before it. */
  const revert = () => {
    if (hist.settled.current) setDraft(hist.settled.current);
    setHolding(false);
  };
  const sayPlace = (moved: string) => {
    const d = draftRef.current;
    const list = d ? (footPhone ? phoneOrder(d) : narrow ? narrowOrder(d, cols) : d.widgets) : [];
    const n = list.findIndex((w) => w.id === moved);
    if (n >= 0) setSaid(t('{name} moved to {n} of {count}.', { name: nameOf(list[n]), n: n + 1, count: list.length }));
  };
  /** On a phone: names in a list, or the cards themselves. Too small for cards starts with names. */
  const [asList, setAsList] = useState(() => innerWidth < 350 || innerHeight < 500);
  /** The cards as they stand, column by column. */
  const standing = () => (boardEl ? [...boardEl.querySelectorAll<HTMLElement>(':scope > .cell')].map((el) => placeOf(el, boardEl)).sort((a, b) => a.left - b.left || a.top - b.top).map((c) => `${c.id}:${Math.round(c.left)}`).join() : '');
  const stood = useRef('');
  const closeGallery = () => {
    setAdding(false);
    setAddFind('');
  };
  /** A new widget on its way from the gallery to its place. */
  const [carrying, setCarrying] = useState<Widget | null>(null);
  const carried = useRef(carrying);
  carried.current = carrying;
  /** The order the cards are written in the page, kept while one is in hand. */
  const lineup = useRef<string[]>([]);
  const lift = useLift(boardEl, { onStart: () => {
    stood.current = carried.current ? '' : standing();
    if (!draftRef.current) openBoard('arrange');
    setHolding(true);
    setGone('');
  }, onDrop: (id) => {
    if (carried.current) {
      const w = carried.current;
      setCarrying(null);
      closeGallery();
      // One that shows nothing until it is told what to show asks for that now.
      if (asksFirst(w)) (setFresh(id), setSetting(id));
      else setTimeout(() => document.getElementById(`w-${id}`)?.querySelector<HTMLElement>('.cell-settings')?.focus({ preventScroll: true }), 60);
    }
    // Set down where it was taken from: nothing to undo and nothing to save.
    if (standing() === stood.current) return revert();
    setHolding(false);
    sayPlace(id);
  }, onCancel: () => (revert(), setCarrying(null)), edges: () => ({ top: Math.max(0, document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0), bottom: document.querySelector('.board-bar')?.getBoundingClientRect().top ?? innerHeight }), onPoint: (drag, card) => {
    const draft = draftRef.current;
    if (!boardEl || !draft) return;
    const rect = boardEl.getBoundingClientRect();
    const cells = [...boardEl.querySelectorAll<HTMLElement>(':scope > .cell')].map((el) => ({ id: el.id.slice(2), rect: placeOf(el, boardEl) }));
    const moving = draft.widgets.find((w) => w.id === drag);
    const slot = cells.find((c) => c.id === drag)?.rect;
    if (!moving || !slot) return;
    const span = spanHere(moving, draft);
    const unit = (rect.width + GAP_PX) / cols;
    // Everything goes by the card as it's drawn, not by where on it the pointer is.
    const column = Math.max(1, Math.min(cols - span + 1, Math.round((card.left - rect.left) / unit) + 1));
    const here = Math.round((slot.left - rect.left) / unit) + 1 === column;
    const bottom = card.top + slot.height;
    const peers = cells.filter((c) => c.id !== drag && c.rect.left < rect.left + (column - 1 + span) * unit - GAP_PX && c.rect.right > rect.left + (column - 1) * unit).sort((a, b) => a.rect.top - b.rect.top);
    // Its leading edge past a neighbor's middle takes that neighbor's place: the bottom edge
    // for the cards below its slot, the top edge for the ones above, or in a column it's new to.
    const before = peers.find((c) => (here && c.rect.top >= slot.top ? bottom : card.top) < c.rect.top + c.rect.height / 2);
    const after = before ? null : peers.at(-1);
    if (footPhone) {
      // A phone moves the card in its own order and leaves the wide layout as placed.
      setDraft((d) => {
        if (!d) return d;
        const was = phoneOrder(d).map((w) => w.id);
        const ids = was.filter((x) => x !== drag);
        const target = before ? ids.indexOf(before.id) : after ? ids.indexOf(after.id) + 1 : -1;
        if (target < 0) return d;
        ids.splice(target, 0, drag);
        return ids.join() === was.join() ? d : { ...d, phone: ids };
      });
      return;
    }
    if (narrow) {
      // A tablet moves the card in its own arrangement, and leaves the board's own as placed.
      setDraft((d) => {
        if (!d) return d;
        const list = spots(d);
        const from = list.findIndex((x) => x.id === drag);
        const [spot] = list.splice(from, 1);
        const target = before ? list.findIndex((x) => x.id === before.id) : after ? list.findIndex((x) => x.id === after.id) + 1 : from;
        list.splice(Math.max(0, target), 0, { ...spot, column });
        return withSpots(d, list);
      });
      return;
    }
    setDraft((d) => {
      if (!d) return d;
      // Pin the current columns on the first placement, so other columns do
      // not get repacked because this card became shorter or moved.
      const ws = d.widgets.map((w) => {
        const cell = cells.find((c) => c.id === w.id);
        return { ...w, column: w.id === drag ? column : w.column ?? (cell ? Math.round((cell.rect.left - rect.left) / unit) + 1 : undefined) };
      });
      const from = ws.findIndex((w) => w.id === drag);
      const [widget] = ws.splice(from, 1);
      const target = before ? ws.findIndex((w) => w.id === before.id) : after ? ws.findIndex((w) => w.id === after.id) + 1 : Math.min(from, ws.length);
      ws.splice(Math.max(0, target), 0, widget);
      return JSON.stringify(ws) === JSON.stringify(d.widgets) ? d : { ...d, widgets: ws };
    });
  } });
  useGlide(boardEl, arranging, lift.lifted);
  // Arranging began on more columns than there are now: the cards flow as they do outside
  // Arrange, and from there each keeps its side. That isn't a step to undo.
  useEffect(() => {
    if (!draft || !boardEl || quick || footPhone || cols < 2 || cols >= chosen || draft.sides?.[cols]) return;
    const timer = setTimeout(() => {
      const now = draftRef.current;
      if (!now || lift.lifted) return;
      const next = { ...now, sides: { ...now.sides, [cols]: sidesNow() } };
      if (hist.settled.current === now) hist.settled.current = next;
      setDraft(next);
    }, 250);
    return () => clearTimeout(timer);
  }, [draft, cols, chosen, boardEl, footPhone, quick]);
  const openBoard: OpenBoard = (what) => {
    // These three change nothing on the board by opening.
    if (what === 'header') return setHeaderOpen(true);
    if (what === 'new') return setCreating(true);
    if (what === 'versions') return setVersions(true);
    if (!board) return;
    // A card's settings are open over the board at rest: what was changed in them comes along.
    if (draftRef.current) {
      setQuick(false);
      if (what === 'add') setAdding(true);
      if (what === 'look') setLooking(true);
      return;
    }
    setError('');
    setNotice('');
    setDraft(begin(board));
    if (what === 'add') (setQuickAdd(true), setAdding(true));
    if (what === 'look') setLooking(true);
  };
  const openRef = useRef(openBoard);
  openRef.current = openBoard;
  useEffect(() => {
    // A board that didn't load can't be arranged; the header and a new board don't need it.
    onTools?.(board && !snap?.readOnly ? (what) => openRef.current(what) : null, canEdit);
    return () => onTools?.(null, false);
  }, [canEdit, !board, snap?.readOnly, id]);
  // Ctrl+Z and Ctrl+Shift+Z, as everywhere else. A text field keeps its own.
  const turn = useRef(hist);
  turn.current = hist;
  /** What Undo or Redo would take back or bring again, by name. */
  const named = (step: Draft | undefined, back: boolean): string => {
    const now = hist.settled.current;
    const c = now && step ? boardChanges(...(back ? [plain(step), plain(now)] as const : [plain(now), plain(step)] as const))[0] : undefined;
    return c ? sayChange(c) : '';
  };
  const goBack = (back: boolean) => {
    const what = named((back ? hist.past : hist.next).current.at(-1), back);
    if (!(back ? turn.current.undo() : turn.current.redo())) return;
    setGone('');
    setSaid(what ? `${back ? t('Undone.') : t('Redone.')} ${what}.` : back ? t('Undone.') : t('Redone.'));
  };
  useEffect(() => {
    if (!editing) (setGone(''), setLooking(false));
    if (!editing || quickAdd || viewing) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || document.querySelector('[aria-modal="true"]') || (e.target as HTMLElement).closest('input, textarea')) return;
      const k = e.key.toLowerCase();
      if (k !== 'z' && k !== 'y') return;
      e.preventDefault();
      goBack(k === 'z' && !e.shiftKey);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, quickAdd, viewing]);
  if (missing)
    return (
      <Empty>
        {t('That board was deleted.')} <Link to="/">{t('Back to {name}', { name: snap?.boards?.[0]?.name ?? t('Home') })}</Link>
        {waiting && !snap?.readOnly && (
          <Waiting kept={waiting} deleted onGo={async () => {
            const made = await addBoard((waiting.draft.name || t('My board')).slice(0, 32), plain(waiting.draft), lateCopy);
            if ('error' in made) return made.error;
            letGo(waiting);
            // With the old one gone, the new one can have its address: then it's this page, loaded again.
            if (made.id === id) void retry();
            else setGoTo(`/b/${made.id}`);
            return null;
          }} onDrop={() => letGo(waiting)} />
        )}
      </Empty>
    );
  if (!shown) return failed ? <BoardFailed retry={retry} unreadable={unreadable} remove={snap && !snap.readOnly ? id : undefined} /> : <div className="board board-loading" aria-busy="true" />;

  const update = (fn: (w: Widget[]) => Widget[]) => setDraft((d) => (d ? { ...d, widgets: fn(d.widgets) } : d));
  const move = (from: number, to: number) =>
    update((ws) => {
      if (to < 0 || to >= ws.length || from === to) return ws;
      const next = [...ws];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  /** The arrows on a phone: the same move, in the phone's own order. */
  const movePhone = (fromId: string, toId: string) =>
    setDraft((d) => {
      if (!d) return d;
      const ids = phoneOrder(d).map((w) => w.id);
      const [from, to] = [ids.indexOf(fromId), ids.indexOf(toId)];
      if (from < 0 || to < 0 || from === to) return d;
      ids.splice(to, 0, ids.splice(from, 1)[0]);
      return { ...d, phone: ids };
    });
  /** The arrows with fewer columns: the same move, in this screen's own arrangement. */
  const moveNarrow = (fromId: string, toId: string) =>
    setDraft((d) => {
      if (!d) return d;
      const list = spots(d);
      const [from, to] = [list.findIndex((x) => x.id === fromId), list.findIndex((x) => x.id === toId)];
      if (from < 0 || to < 0 || from === to) return d;
      list.splice(to, 0, list.splice(from, 1)[0]);
      return withSpots(d, list);
    });
  const resize = (wid: string, n: number) =>
    narrow
      ? setDraft((d) => (d ? withSpots(d, spots(d).map((x) => (x.id === wid ? { ...x, span: n, ...(x.column ? { column: Math.min(x.column, cols - n + 1) } : {}) } : x))) : d))
      : update((ws) => ws.map((x) => (x.id === wid ? { ...x, span: n } : x)));
  /** A card's column with fewer columns than the board has: this screen's own arrangement, as a drag there writes it. */
  const seatIn = (wid: string, column: number) => setDraft((d) => (d ? withSpots(d, spots(d).map((x) => (x.id === wid ? { ...x, column } : x))) : d));
  /** A card added on a phone that has its own order goes last there too. */
  const withNew = (d: BoardData, w: Widget): BoardData => ({ ...d, widgets: [...d.widgets, w], ...(footPhone && d.phone ? { phone: [...d.phone, w.id] } : {}), ...(narrow && d.narrow?.[cols] ? { narrow: { ...d.narrow, [cols]: [...d.narrow[cols], { id: w.id, column: 1 }] } } : {}) });
  const visibleWidgets = (footPhone ? phoneOrder(shown) : narrow ? narrowOrder(shown, cols) : shown.widgets).filter((w) => w.type !== 'attention' || w.config?.style === 'card' || homeStatusSize === 'hidden');
  /**
   * With a card in hand the cards keep their places in the page and only their order changes. Moved
   * for real, each would be taken out and put back, and a full board styled again at every step.
   */
  if (!lift.lifted) lineup.current = visibleWidgets.map((w) => w.id);
  const drawn = lift.lifted ? [...visibleWidgets].sort((a, b) => lineup.current.indexOf(a.id) - lineup.current.indexOf(b.id)) : visibleWidgets;
  const home = id === HOME_ID;
  takeHeld.current = (card, at) => {
    const held = (card as HTMLElement).dataset.lift;
    if (!held || (footPhone && asList)) return;
    lift.take(held, at);
    heldAt.current = { id: held, top: card.getBoundingClientRect().top };
  };
  // The names step aside while a card is being set: it is what shows the change.
  const listed = arranging && footPhone && asList && !setting;
  // Not worked out while a card is in hand: nobody reads it then, and each step of a drag draws this again.
  const [undoing, redoing] = arranging && !lift.lifted ? [named(hist.past.current.at(-1), true), named(hist.next.current.at(-1), false)] : ['', ''];
  const removeWidget = (w: Widget) => {
    update((ws) => ws.filter((x) => x.id !== w.id));
    setSaid(t('{name} removed.', { name: nameOf(w) }));
    setGone(t('{name} removed.', { name: nameOf(w) }));
  };
  /** A picture taken from the gallery by hand: its card joins the board and goes on under the pointer. */
  const carry = (w: Widget, at: Press) => {
    // From the board's foot, the board is arranged from here on.
    if (quickAdd) flushSync(() => setQuickAdd(false));
    flushSync(() => {
      setHolding(true);
      setCarrying(w);
      setDraft((d) => (d ? withNew(d, w) : d));
    });
    lift.take(w.id, at, true);
  };
  const sideOf = (w: Widget) => spotOf(shown, w.id)?.column ?? (narrow ? draft?.sides?.[cols]?.[w.id] : undefined);
  const columnOf = (w: Widget) => sideOf(w) ?? w.column;
  /** Apps shown as tiles, which take far more room than icons. */
  const tiles = shown.widgets.some((w) => w.type === 'apps' && (w.config?.style || homeApps) !== 'patchbay');

  return (
    <div className={`board-wrap ${arranging || viewing ? 'is-editing' : ''} ${setting || looking ? 'is-setting' : ''} ${looking ? 'is-looking' : ''} ${arranging ? 'is-arranging' : ''} ${listed ? 'is-listed' : ''} ${saving ? 'is-saving' : ''}`}>
      {/* Editing pins the arrange bar to the top; otherwise Customize waits
          at the foot of the board and the widgets start right under the masthead. */}
      {/* Cards from before it was saved elsewhere, and the new version didn't load: why they can't be arranged. */}
      {failed && !editing && !snap?.readOnly && !shown.wall && <LoadFailed text={t("Can't load the latest version of this board. You can change it once it loads.")} retry={retry} />}
      {waiting && !editing && (
        <Waiting kept={waiting} changed={!!rev() && waiting.base !== rev()} onGo={async () => (goOn(waiting), null)} onDrop={() => letGo(waiting)} />
      )}
      {viewing && (
        <div className="board-bar board-viewing" role="group" aria-label={t('Saved version')}>
          <p>
            <strong>{viewing.first ? t('Before saved versions began') : dayAndTime(viewing.at)}</strong> {t('Your board as it was. Nothing changes until you save.')}
          </p>
          <Button kind="word" onClick={() => (setViewing(null), setVersions(true))}>{t('All versions')}</Button>
          <Button kind="word" onClick={() => setViewing(null)}>{t('Cancel')}</Button>
          <Button kind="solid" autoFocus onClick={() => {
            const old = viewing.board;
            setViewing(null);
            // Its name goes with it. The draft keeps its undo steps, so this is one of them.
            setDraft(structuredClone(old));
            setSaid(t('That version is on the board. Save to keep it.'));
            setGone(t('That version is on the board. Save to keep it.'));
          }}>{t('Use this version')}</Button>
        </div>
      )}
      {versions && <Versions board={id} onClose={() => setVersions(false)} onPick={(v) => {
        setVersions(false);
        setViewing(v);
        // On a phone the board starts under the header: bring it up to be looked at.
        if (footPhone) requestAnimationFrame(() => boardEl?.scrollIntoView({ block: 'start', behavior: 'instant' }));
      }} />}
      {arranging && (
        <div className="board-bar">
          {/* Too tall stays in sight. It's the bar's top line: the bar grows
              upward from the bottom, so nothing under your finger moves. */}
          {draft.fit && short > 4 && (
            <p className="drawer-note board-short">
              {short < 120 ? t('A little too tall to fit, even with lists at their shortest,') : t('Too tall to fit, even with lists at their shortest,')} {draft.wall ? t('so the lowest cards run below the screen.') : short < innerHeight * NEARLY || innerHeight > innerWidth ? t('so the page scrolls a little.') : t('so lists stay full length and the page scrolls.')} {tiles ? t('Apps as icons, or moving a widget to another board, would make room.') : t('Moving a widget to another board would make room.')}
            </p>
          )}
          {error && <p className="crit-text board-error" role="alert">{error}</p>}
          <div className="board-bar-row">
            <input
              className="field board-name"
              // Arrange took focus from a button that is now inert: land here
              // instead, without scrolling the board out from under you.
              ref={(el) => {
                if (el && !quick && document.activeElement?.closest('.board-foot, .board-tabs-row')) el.focus({ preventScroll: true });
              }}
              aria-label={t('Board name')}
              maxLength={32}
              value={draft.name ?? (home ? t('Home') : '')}
              placeholder={t('Name this board')}
              onChange={(e) => setDraft((d) => (d ? { ...d, name: e.target.value } : d))}
            />
            <span className={`board-bar-hint ${gone ? 'is-gone' : ''}`}>{gone || (matchMedia('(hover: none)').matches ? t('Drag a card by its bar to move it.') : t('Drag a card to move it, or its right edge to resize it.'))}</span>
            {notice && !error && <span className="drawer-note">{notice}</span>}
            <span className="board-turn" role="group" aria-label={t('Undo and redo')}>
              {/* Busy, not disabled, when there is nothing to undo: focus stays on the one you are pressing. */}
              <Button kind="word" busy={!hist.canUndo} onClick={() => goBack(true)} aria-label={undoing ? t('Undo: {change}', { change: undoing }) : t('Undo')} title={undoing ? t('Undo: {change}', { change: undoing }) : t('Undo')}>
                <TurnIcon />
              </Button>
              <Button kind="word" busy={!hist.canRedo} onClick={() => goBack(false)} aria-label={redoing ? t('Redo: {change}', { change: redoing }) : t('Redo')} title={redoing ? t('Redo: {change}', { change: redoing }) : t('Redo')}>
                <TurnIcon redo />
              </Button>
            </span>
            {/* The everyday moves stay in this row; columns, fit, layouts and reset wait under More. */}
            <Button className="board-add" onClick={() => setAdding(true)}>
              {t('Add widget')}
            </Button>
            <button type="button" className="text-button board-tools-toggle" aria-expanded={tools} aria-controls="board-tools" onClick={() => setTools(!tools)}>
              {/* One label; aria-expanded and the pressed look say whether it's open. */}
              {t('More')}
            </button>
            {dirty ? (
              <HoldButton className="text-button" danger hint={t('Hold to discard changes')} label={footPhone ? t('Discard changes') : undefined} onConfirm={doneArranging}>
                {footPhone ? t('Discard') : t('Discard changes')}
              </HoldButton>
            ) : (
              <button type="button" className="text-button" onClick={doneArranging}>
                {t('Cancel')}
              </button>
            )}
            <button type="button" className="button board-save" disabled={saving} onClick={() => void saveAll()}>
              {t('Save')}
            </button>
          </div>
          <div id="board-tools" className={`board-bar-row board-bar-tools ${tools ? 'is-open' : ''}`}>
            <Button className="board-add-phone" onClick={() => setAdding(true)}>
              {t('Add widget')}
            </Button>
            {draft.widgets.filter((w) => w.type === 'attention' && w.config?.style !== 'card' && homeStatusSize !== 'hidden').map((w) => (
              <Fragment key={w.id}>
                <button type="button" className="button button-quiet" onClick={() => (setLooking(false), setSetting(w.id))}>{t('Edit Needs attention')}</button>
                {!home && (
                  <button type="button" className="button button-quiet" onClick={() => (update((ws) => ws.filter((x) => x.id !== w.id)), setSaid(t('{name} removed.', { name: t('Needs attention') })))}>
                    {t('Remove Needs attention')}
                  </button>
                )}
              </Fragment>
            ))}
            <div className="board-tools-group" role="group" aria-label={t('Layout')}>
            <span className="board-cols" role="group" aria-label={t('Columns')}>
              <span>{t('Columns')}</span>
              <span className="seg">
                {[2, 3, 4, 5, 6].map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={chosen === n}
                    onClick={() => {
                      const y = window.scrollY;
                      setDraft((d) => (d ? { ...d, columns: n } : d));
                      requestAnimationFrame(() => window.scrollTo({ top: y }));
                    }}
                  >
                    {n}
                  </button>
                ))}
              </span>
              {cols < chosen && <small>{t('{n} fit in this window', { n: cols })}</small>}
            </span>
            {(footPhone ? !!draft.phone : narrow && !!draft.narrow?.[cols]?.length) && (
              <button type="button" className="text-button" title={footPhone ? t("Drop this phone order and follow the board's order on wider screens again.") : t("Drop this screen's own arrangement and follow the board's again.")} onClick={() => setDraft((d) => (d ? (footPhone ? { ...d, phone: undefined } : { ...d, sides: undefined, narrow: { ...d.narrow, [cols]: [] } }) : d))}>
                {t('Match the wide layout')}
              </button>
            )}
            <label className="check board-fit" title={t('Lists show fewer items so the board ends at the bottom of the window. Phones still scroll.')}>
              <input type="checkbox" checked={!!draft.fit} onChange={(e) => setDraft((d) => (d ? { ...d, fit: e.target.checked || undefined } : d))} />
              {t('Fit the window')}
            </label>
            <label className="check board-fit" title={t("For a tablet or screen on the wall: one status line in place of the header, no tabs, and kept off Home's tabs. A household device also drops the navigation and swipes between its pages.")}>
              <input type="checkbox" checked={!!draft.wall} onChange={(e) => setDraft((d) => (d ? { ...d, wall: e.target.checked || undefined } : d))} />
              {t('For a wall screen')}
            </label>
            </div>
            <div className="board-tools-group" role="group" aria-label={t('Look')}>
              <Button onClick={() => (setSetting(null), setTools(false), setLooking(true))}>{t('Look')}</Button>
            </div>
            <div className="board-tools-group" role="group" aria-label={t('Start over')}>
            {board && <Button kind="word" onClick={() => setVersions(true)}>{t('Saved versions')}</Button>}
            <select
              className="field starter-pick"
              aria-label={t('Start over from a layout')}
              value=""
              onChange={(e) => {
                const st = STARTERS.find((x) => x.id === e.target.value);
                if (!st) return;
                setDraft({ ...forThisServer(st.board, snap), name: draft.name });
                const gone = leftOut(st.board, snap);
                setNotice(gone.length ? t('Left out {names} until their apps are connected.', { names: gone.join(', ') }) : '');
              }}
            >
              <option value="" disabled>
                {t('Start over from a layout')}
              </option>
              {STARTERS.map((st) => (
                <option key={st.id} value={st.id}>
                  {t(st.name)}: {t(st.about)}
                </option>
              ))}
            </select>
            {home ? (
              <HoldButton
                className="text-button"
                danger
                hint={t('Hold to reset')}
                onConfirm={async () => {
                  const err = await remove();
                  if (err) setError(err);
                  else setDraft(null);
                }}
              >
                {t('Reset to default')}
              </HoldButton>
            ) : (
              <HoldButton
                className="text-button"
                danger
                hint={t('Hold to delete')}
                onConfirm={async () => {
                  const err = await remove();
                  if (err) return setError(err);
                  setDraft(null);
                  navigate('/');
                }}
              >
                {t('Delete this board')}
              </HoldButton>
            )}
            </div>
          </div>
        </div>
      )}

      {arranging && footPhone && (
        <span className="seg board-as" role="group" aria-label={t('Arrange as')}>
          {[true, false].map((v) => (
            <button key={String(v)} type="button" aria-pressed={asList === v} onClick={() => setAsList(v)}>
              {v ? t('List') : t('Cards')}
            </button>
          ))}
        </span>
      )}
      {listed && (
        <ArrangeList
          list={visibleWidgets}
          home={home}
          onHold={(on) => (setHolding(on), on && setGone(''))}
          onCancel={revert}
          onOrder={(ids) => setDraft((d) => (d ? { ...d, phone: within(phoneOrder(d).map((w) => w.id), ids) } : d))}
          onEdit={(w) => (setLooking(false), setSetting(w.id))}
          onRemove={removeWidget}
          onSay={(w, n) => setSaid(t('{name} moved to {n} of {count}.', { name: nameOf(w), n, count: visibleWidgets.length }))}
        />
      )}
      <div className="board" ref={setBoardEl} data-board={id} data-cols={cols} data-fit={(!!shown.fit && (cols > 1 || !!shown.wall)) || undefined} data-tight={(!!shown.wall && tight) || undefined} data-snug={(!shown.wall && tight > 0) || undefined} data-open={opened.length > 0 || undefined} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, '--cols': cols } as CSSProperties}>
        {drawn.map((w) => {
          const peers = columnOf(w) && !footPhone ? visibleWidgets.filter((other) => columnOf(other) === columnOf(w)) : visibleWidgets;
          return (<Cell
            key={w.id}
            w={w}
            order={lift.lifted ? visibleWidgets.indexOf(w) : undefined}
            still={!!lift.lifted}
            editing={arranging}
            set={setting === w.id}
            index={peers.indexOf(w)}
            count={peers.length}
            span={spanHere(w)}
            narrow={narrow}
            cols={cols}
            chosen={chosen}
            limit={opened.includes(w.id) ? undefined : trim[w.id]}
            left={left[w.id]}
            open={opened.includes(w.id)}
            seat={seats?.[`w-${w.id}`]}
            onMore={() => {
              if (!opened.length && boardEl) setSat(seatsOf(boardEl, cols));
              setOpened((o) => (o.includes(w.id) ? o.filter((x) => x !== w.id) : [...o, w.id]));
            }}
            posterHeight={posters[w.id]}
            side={sideOf(w)}
            bare={bare[w.id]}
            alignedHeight={alignedHeights[w.id]}
            onMove={(from, to) => {
              if (!peers[from] || !peers[to]) return;
              if (footPhone) movePhone(peers[from].id, peers[to].id);
              else if (narrow) moveNarrow(peers[from].id, peers[to].id);
              else move(shown.widgets.indexOf(peers[from]), shown.widgets.indexOf(peers[to]));
              setSaid(t('{name} moved to {n} of {count}.', { name: nameOf(w), n: to + 1, count: peers.length }));
              // Focus stays with the widget: the same arrow, or the other one at an end.
              const later = to > from;
              setTimeout(() => {
                const cell = document.getElementById(`w-${w.id}`);
                const same = cell?.querySelector<HTMLButtonElement>(`button[aria-label="${later ? t('Move later') : t('Move earlier')}"]`);
                const other = cell?.querySelector<HTMLButtonElement>(`button[aria-label="${later ? t('Move earlier') : t('Move later')}"]`);
                (same && !same.disabled ? same : other)?.focus();
              }, 30);
            }}
            onSpan={(n) => resize(w.id, n)}
            onRemove={() => {
              // Focus goes to the neighbor's controls, not the page.
              const at = peers.indexOf(w);
              const next = peers[at + 1] ?? peers[at - 1];
              removeWidget(w);
              setTimeout(() => (next ? document.getElementById(`w-${next.id}`)?.querySelector<HTMLButtonElement>('.cell-btn:not(:disabled)') : document.querySelector<HTMLButtonElement>('.board-turn button'))?.focus(), 30);
            }}
            removable={w.type === 'attention' && !home}
            onConfigure={() => (setLooking(false), setSetting(w.id))}
            onQuick={!canEdit || editing || !knownWidget(w.type) ? undefined : () => (setError(''), setNotice(''), setDraft(begin(board)), setQuick(true), setSetting(w.id))}
            onTake={arranging || (!editing && canEdit && !shown.wall) ? (e) => lift.take(w.id, e) : undefined}
            onStart={() => {
              openBoard('arrange');
              // The arrows are what move a card from the keyboard, so focus lands on one that can.
              setTimeout(() => document.getElementById(`w-${w.id}`)?.querySelector<HTMLElement>('.cell-tools > .cell-btn:not(:disabled)')?.focus({ preventScroll: true }), 60);
            }}
            onHold={setHolding}
            onRevert={revert}
            dragging={lift.lifted === w.id}
            body={{ board: id, now, downloadsOnBoard: shown.widgets.some((x) => x.type === 'downloads'), saved: !!board?.widgets.some((x) => x.id === w.id && x.config?.json === w.config?.json) }}
          />);
        })}
      </div>

      <p className="sr-only" role="status">
        {said}
      </p>

      {/* Nothing here shows anything yet: the three ways to fill it, where the widgets would be. */}
      {!editing && canEdit && snap && visibleWidgets.every((w) => waitsForApp(w.type, snap) || (NEEDS_APPS.has(w.type) && !snap.catalog.groups.some((g) => g.services.length))) && (
        <div className="board-start">
          <h2>{visibleWidgets.length ? t('Fill this board with your own') : t('An empty board')}</h2>
          <div className="board-start-actions">
            <button type="button" className="button board-save" onClick={() => (setError(''), setNotice(''), setDraft(begin(board!)), setQuickAdd(true), setAdding(true))}>
              {t('Add widget')}
            </button>
            <Link className="button" to="/apps?add=1">
              {t('Add an app')}
            </Link>
            <Link className="button button-quiet" to="/settings?tab=connections">
              {t('Connections')}
            </Link>
          </div>
        </div>
      )}

      <div className="board-foot" inert={editing || undefined}>
          {/* The version lives in Settings; here it speaks up only when there is news. */}
          <VersionLine newsOnly />
          {/* Everything else is in the toolbar over the board. A wall has none, so its bar holds them all. */}
          {shown.wall && !snap?.readOnly && (
            <button type="button" className="text-button board-header-settings" aria-label={t('Edit header')} onClick={() => setHeaderOpen(true)}>
              {footPhone ? t('Header') : t('Edit header')}
            </button>
          )}
          {shown.wall && canEdit && <><button type="button" className="text-button board-customize board-add-widget" onClick={() => (setError(''), setNotice(''), setDraft(begin(board!)), setQuickAdd(true), setAdding(true))}>
            {t('Add widget')}
          </button>
          <button type="button" className="text-button board-customize" aria-label={t('Arrange board')} onClick={() => (setError(''), setNotice(''), setDraft(begin(board!)))}>
            {footPhone ? t('Arrange') : t('Arrange board')}
          </button>
          </>}
          {shown.wall && !snap?.readOnly && <button type="button" className="text-button board-customize" onClick={() => setCreating(true)}>
            {t('New board')}
          </button>}
        </div>

      {headerOpen && (
        <HeaderPanel
          own={shown.look?.header && { edit: canEdit ? () => (setHeaderOpen(false), setError(''), setNotice(''), setDraft(begin(board!)), setLooking('header')) : undefined }}
          onClose={() => setHeaderOpen(false)}
        />
      )}
      {creating && <NewBoard onClose={() => setCreating(false)} />}

      {clash && (
        <VersionClash
          title={clash.theirs ? t('{name} was also changed on another device', { name: clash.mine.name || t('Home') }) : t('{name} was deleted on another device', { name: clash.mine.name || t('Home') })}
          gone={!clash.theirs}
          onClose={() => setClash(null)}
          onMine={async () => {
            const r = await save(clash.mine, clash.theirs?.rev);
            if (typeof r === 'string') return r;
            // Saved once more while this was open: ask again, about the newer one.
            if (r) return setClash({ ...r, mine: clash.mine }), t('It changed again on another device just now.');
            settled();
            return null;
          }}
          onTheirs={() => {
            show(clash.theirs);
            settled(clash.theirs ? '' : '/');
          }}
          onBoth={async () => {
            const made = await addBoard(t('{name}, my version', { name: (clash.mine.name || t('Home')).slice(0, 18) }), clash.mine, lateCopy, id);
            if ('error' in made) return made.error;
            show(clash.theirs);
            settled(`/b/${made.id}`);
            return null;
          }}
        />
      )}

      {adding && draft && (
        <div className={carrying ? 'is-carrying' : undefined}>
          <WidgetGallery
            board={draft}
            columns={chosen}
            colWidth={colWidth}
            onScreen={cols}
            key={addFind}
            initialFind={addFind}
            render={renderWidget}
            carrying={!!carrying}
            onClose={() => {
              closeGallery();
              // Opened from the board's foot: nothing was arranged, so nothing is left open.
              if (quickAdd) (setQuickAdd(false), setDraft(null));
            }}
            onAdd={(w) => {
              closeGallery();
              // From the board at rest it stays at rest: this card, its settings, and Save.
              if (quickAdd) (setQuickAdd(false), setQuick(true));
              setDraft((d) => (d ? withNew(quickAdd ? { ...d, widgets: pinColumns(d.widgets) } : d, w) : d));
              setSaid(t('{name} added.', { name: nameOf(w) }));
              setFresh(w.id);
              setSetting(w.id);
            }}
            onCarry={listed ? undefined : carry}
          />
        </div>
      )}

      {looking && arranging && <LookPanel atHeader={looking === 'header'} look={draft.look} wall={!!draft.wall} onChange={(look) => setDraft((d) => (d ? { ...d, look } : d))} onClose={() => setLooking(false)} />}

      {setting && draft && !viewing && draft.widgets.some((x) => x.id === setting) && (
        <Editor
          key={setting}
          w={draft.widgets.find((x) => x.id === setting)!}
          alone={quick}
          fresh={fresh === setting}
          phone={footPhone}
          columns={chosen}
          size={(() => {
            const w = draft.widgets.find((x) => x.id === setting)!;
            // A phone has one column: the width it sets is the wide layout's.
            return { span: narrow ? spanHere(w) : spanOf(w, chosen), of: narrow ? cols : chosen, own: narrow, onSpan: (n: number) => resize(w.id, n), column: narrow && cols > 1 ? (sideOf(w) ?? null) : undefined, onColumn: (n: number) => seatIn(w.id, n) };
          })()}
          fitShows={trim[setting]}
          changed={dirty}
          error={error}
          note={notice}
          busy={saving}
          onWidget={(next) => update((ws) => ws.map((x) => (x.id === setting ? next : x)))}
          onClose={closeSettings}
          onSave={quick || footPhone ? () => void saveAll() : undefined}
        />
      )}
    </div>
  );
}

/**
 * Changes that were never saved, from before a reload or a closed tab: what
 * is in them, and the two things that can be done with them. `changed`: the
 * board was saved again since, so going on with these ends in a choice.
 */
function Waiting({ kept, changed, deleted, onGo, onDrop }: { kept: Kept; changed?: boolean; deleted?: boolean; onGo: () => Promise<string | null>; onDrop: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const what = sayChanges(boardChanges(kept.from, plain(kept.draft)));
  return (
    <section className="board-waiting" aria-label={t('Unsaved changes')}>
      <div>
        <p>
          <strong>{t('You have changes here that were never saved, from {when}.', { when: agoLong(kept.at) })}</strong> {what && `${what}.`}
        </p>
        {changed && <p>{t('This board was saved again since. If you go on, Save asks which version to keep, and nothing is lost until you pick.')}</p>}
        {error && <p className="crit-text" role="alert">{error}</p>}
      </div>
      <Button kind="plain" busy={busy} onClick={async () => {
        setBusy(true);
        setError((await onGo()) ?? '');
        setBusy(false);
      }}>
        {deleted ? t('Keep them as a new board') : t('Go on with them')}
      </Button>
      <HoldButton className="text-button" danger hint={t('Hold to discard changes')} label={t('Discard changes')} onConfirm={onDrop}>
        {t('Discard')}
      </HoldButton>
    </section>
  );
}

/**
 * A card's controls, left as they are while any card is in hand. Nobody sees them then, and drawing
 * every card's again at each step was most of what a full board spent on a drag.
 */
const Still = memo(function Still(props: { held: boolean; children: () => ReactNode }) {
  return props.children();
}, (_, next) => next.held);

/**
 * One widget on the grid. It measures its content and spans that many 4px
 * rows, which is what lets the grid pack like masonry.
 */
function Cell(props: {
  w: Widget;
  editing: boolean;
  index: number;
  count: number;
  /** Columns spanned now, and the board's columns now and as chosen. */
  span: number;
  cols: number;
  chosen: number;
  /** Items shown when fitting the window trimmed this widget. */
  limit?: number;
  /** How many Fit held back, and what shows or hides them. */
  left?: number;
  /** Those are showing. */
  open: boolean;
  onMore: () => void;
  /** Where the card stays put while a list is open. */
  seat?: Seat;
  posterHeight?: number;
  /** With fewer columns than the board has: the column it has there, once arranged there or while arranging. */
  side?: number;
  /** Fewer columns than the board has: widths go by what fits here. */
  narrow: boolean;
  /** Its place among the cards while one is in hand. */
  order?: number;
  /** A wall shelf showing its posters without titles. */
  bare?: boolean;
  alignedHeight?: number;
  /** What its content needs from the board. */
  body: Omit<BodyProps, 'w' | 'editing'>;
  onMove: (from: number, to: number) => void;
  onSpan: (n: number) => void;
  onRemove: () => void;
  /** Needs attention can leave any board but Home. */
  removable?: boolean;
  onConfigure?: () => void;
  /** Its settings are open. */
  set: boolean;
  /** Its settings, from the board at rest. */
  onQuick?: () => void;
  /** The pointer took hold of this card. */
  onTake?: (e: ReactPointerEvent) => void;
  /** Its handle was pressed, not dragged: arrange, with this card's controls in focus. */
  onStart: () => void;
  /** A resize is in hand, or over. */
  onHold: (on: boolean) => void;
  /** A resize was given up: the board as it was before it. */
  onRevert: () => void;
  dragging: boolean;
  /** Some card is in hand. */
  still: boolean;
}) {
  const { w, editing, index, count } = props;
  const inner = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState(1);
  const [resizing, setResizing] = useState(false);
  const phone = usePhone();
  const info = widgetInfo(w.type);
  const wide = props.narrow ? props.cols : props.chosen;
  // A card keeps the column it was arranged in while every column fits. On a
  // narrower screen (a tablet showing a three-column board in two) the cards
  // flow in their order into whichever column is shortest, instead of every
  // card from the missing columns piling into the last one. Arrange keeps them pinned,
  // and so does an arrangement saved on a screen with this many columns.
  const column = props.side ?? w.column;
  const pinned = !!column && (props.cols >= props.chosen || props.side !== undefined || (editing && props.cols === 1));

  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    // Measure in layout pixels. getBoundingClientRect is scaled by the density
    // setting's CSS zoom, but grid rows are not, so divide the zoom back out;
    // otherwise every widget comes up short and the next one overlaps it.
    const measure = () => {
      const zoom = parseFloat(getComputedStyle(document.body).zoom) || 1;
      const body = el.querySelector<HTMLElement>('.cell-body');
      const content = body?.firstElementChild;
      const alignable = w.type === 'feeds' || w.type === 'upcoming';
      const style = body && getComputedStyle(body);
      const natural = alignable && content && style
        ? content.getBoundingClientRect().height / zoom + moreHeight(body) + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + parseFloat(getComputedStyle(el).paddingBottom)
        : el.getBoundingClientRect().height / zoom;
      const bar = alignable ? barHeight(el) : 0;
      setRows(Math.max(1, Math.ceil((Math.max(natural, props.alignedHeight ?? 0) + bar) / 4)));
    };
    measure();
    measures.set(el.parentElement!, measure);
    // Committed before the frame paints: a card that just grew would otherwise
    // lie over the one below it for a frame, until its new span arrived.
    const ro = new ResizeObserver(() => flushSync(measure));
    // The border box: a tighter wall board's smaller gap is padding, which the content box misses.
    ro.observe(el, { box: 'border-box' });
    const content = el.querySelector('.cell-body')?.firstElementChild;
    if (content) ro.observe(content);
    return () => ro.disconnect();
  }, [props.alignedHeight]);

  return (
    <div
      data-lift={w.id}
      onPointerDown={(e) => {
        // A mouse drags the whole card, a finger its bar, so the page still scrolls.
        const on = e.target as HTMLElement;
        if (!editing || !props.onTake || e.button !== 0 || on.closest('button, select, input, textarea, label, a[href], .cell-resize')) return;
        if (e.pointerType !== 'mouse' && !on.closest('[data-grip="cell"]')) return;
        props.onTake(e);
      }}
      className={`cell ${props.dragging ? 'is-dragging' : ''} ${resizing ? 'is-resizing' : ''} ${props.set ? 'is-set' : ''} ${knownWidget(w.type) && w.config?.view ? `is-${w.config.view}` : ''}`}
      data-span={props.span}
      data-type={w.type}
      data-bare={props.bare ? '' : undefined}
      id={`w-${w.id}`}
      style={{ order: props.order, gridRowStart: props.seat?.r, gridRowEnd: `span ${rows}`, gridColumn: props.seat ? `${props.seat.c} / span ${props.span}` : pinned ? `${Math.max(1, Math.min(column!, props.cols - props.span + 1))} / span ${props.span}` : `span ${props.span}` }}
    >
      <div ref={inner} className="cell-inner">
        {!editing && props.onTake && (
          <Button kind="word" className="cell-grab" aria-label={t('Move {name}', { name: nameOf(w) })} title={t('Drag to move')} onPointerDown={(e) => e.button === 0 && e.pointerType !== 'touch' && props.onTake!(e)} onClick={props.onStart}>
            <Grip />
          </Button>
        )}
        {!editing && props.onTake && props.onQuick && (
          <Button kind="word" className="cell-edit" aria-label={t('Edit {name}', { name: nameOf(w) })} onClick={props.onQuick}>
            {t('Edit')}
          </Button>
        )}
        <Still held={props.still}>
          {() => (
            <>
        {editing && (
          <div className="cell-tools" role="toolbar" aria-label={t('{name} widget', { name: t(info.name) })}>
            <span className="cell-handle" data-grip="cell" title={t('Drag to move')} aria-hidden>
              <Grip />
            </span>
            <span className="cell-name" data-grip="cell">
              {t(info.name)}
              {!knownWidget(w.type)
                ? ''
                : w.config?.title
                ? `: ${w.config.title}`
                : w.config?.container
                  ? `: ${w.config.container}`
                  : w.config?.json
                    ? `: ${parseConfig(w.config.json)?.title ?? ''}`
                    : ''}
            </span>
            <span className="cell-sizes" role="group" aria-label={t('Columns wide')}>
              {widthsOf(w, wide).map((n) => (
                <button key={n} type="button" aria-pressed={(props.narrow ? props.span : spanOf(w, wide)) === n} title={t('{n} of {count} columns', { n, count: wide })} onClick={() => props.onSpan(n)}>
                  {spanLabel(n, wide)}
                </button>
              ))}
            </span>
            <button type="button" className="cell-btn" disabled={index === 0} onClick={() => props.onMove(index, index - 1)} aria-label={t('Move earlier')}>
              <Arrow to={props.cols === 1 || column ? 'up' : 'left'} />
            </button>
            <button type="button" className="cell-btn" disabled={index === count - 1} onClick={() => props.onMove(index, index + 1)} aria-label={t('Move later')}>
              <Arrow to={props.cols === 1 || column ? 'down' : 'right'} />
            </button>
            {props.onConfigure && knownWidget(w.type) && (
              <button type="button" className="cell-btn cell-settings" onClick={props.onConfigure} aria-label={t('Edit {name}', { name: t(info.name) })} title={t('Edit: name, width, items, look')}>
                {t('Edit')}
              </button>
            )}
            {(info.removable || props.removable) && (
              <button type="button" className="cell-btn cell-remove" onClick={props.onRemove} aria-label={t('Remove {name}', { name: t(info.name) })}>
                ×
              </button>
            )}
          </div>
        )}
        {editing && props.cols > 1 && (
          <span
            className="cell-resize"
            role="slider"
            tabIndex={0}
            aria-label={t('Width of {name}', { name: nameOf(w) })}
            aria-valuemin={1}
            aria-valuemax={props.cols}
            aria-valuenow={props.span}
            aria-valuetext={t('{n} of {count} columns', { n: props.span, count: props.cols })}
            title={t('Drag to resize')}
            onKeyDown={(e) => {
              const n = { ArrowRight: props.span + 1, ArrowUp: props.span + 1, ArrowLeft: props.span - 1, ArrowDown: props.span - 1, Home: 1, End: props.cols }[e.key];
              if (n === undefined) return;
              e.preventDefault();
              if (n >= 1 && n <= props.cols && n !== props.span) props.onSpan(n);
            }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              const handle = e.currentTarget;
              const cell = handle.closest('.cell') as HTMLElement;
              const left = cell.getBoundingClientRect().left;
              const width = (cell.parentElement as HTMLElement).getBoundingClientRect().width;
              let current = props.span;
              const zoom = parseFloat(getComputedStyle(document.body).zoom) || 1;
              // The edge stays with the hand; the card steps from column to column behind it.
              const pull = (x: number) => cell.style.setProperty('--pull', `${(x - cell.getBoundingClientRect().right) / zoom}px`);
              handle.setPointerCapture(e.pointerId);
              setResizing(true);
              props.onHold(true);
              const onMove = (ev: PointerEvent) => {
                const frac = (ev.clientX - left) / width;
                const best = Math.min(props.cols, Math.max(1, Math.round(frac * props.cols)));
                if (best !== current) {
                  current = best;
                  props.onSpan(best);
                }
                requestAnimationFrame(() => cell.classList.contains('is-resizing') && pull(ev.clientX));
              };
              const onKey = (ev: KeyboardEvent) => {
                if (ev.key !== 'Escape') return;
                ev.preventDefault();
                ev.stopPropagation();
                give();
              };
              const done = () => {
                handle.removeEventListener('pointermove', onMove);
                handle.removeEventListener('pointerup', done);
                handle.removeEventListener('pointercancel', give);
                window.removeEventListener('keydown', onKey, true);
                cell.style.removeProperty('--pull');
                setResizing(false);
                props.onHold(false);
              };
              const give = () => {
                done();
                props.onRevert();
              };
              window.addEventListener('keydown', onKey, true);
              handle.addEventListener('pointermove', onMove);
              handle.addEventListener('pointerup', done);
              handle.addEventListener('pointercancel', give);
            }}
          >
            <span className="cell-resize-size">
              {t('{n} of {count}', { n: props.span, count: props.cols })}
            </span>
          </span>
        )}
            </>
          )}
        </Still>
        <div className="cell-body" inert={editing || undefined} style={{ minHeight: props.alignedHeight ? `${props.alignedHeight - 24}px` : undefined, '--fit-poster-height': props.posterHeight ? `${props.posterHeight}px` : undefined } as CSSProperties}>
          <CellContent {...props.body} w={w} editing={editing} ctx={{ ...settingsOf(w, props.limit, phone && !editing), editing, setting: props.set, configure: props.onQuick }} />
          {!!props.left && (
            <Button kind="word" className="cell-more" aria-expanded={props.open} aria-label={`${widgetTitle(w) || t(info.name)}: ${props.open ? t('Show fewer') : t('Show {n} more', { n: props.left })}`} onClick={props.onMore}>
              {props.open ? t('Show fewer') : t('Show {n} more', { n: props.left })}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Widgets that show the apps on this server: blank until there are some. */
const NEEDS_APPS = new Set<WidgetType>(['apps', 'changes']);

/** A widget drawn on its own, outside the board's grid: the gallery's and the edit sheet's previews. */
const renderWidget: RenderWidget = (w, board, now) => (
  <WidgetCtx.Provider value={{ ...settingsOf(w), preview: true }}>
    <WidgetBody w={w} board={board} now={now} saved={false} />
  </WidgetCtx.Provider>
);

/** Widgets that show nothing until they are told what to show. */
const asksFirst = (w: Widget) => w.type === 'container' || w.type === 'json' || !!HA_WIDGETS[w.type] || !!widgetInfo(w.type).options.fields?.some((f) => f.multiline && !f.pick);

/** The setting being typed into, when two drafts differ only there: its letters are one change. */
function sameField(a: Draft, b: Draft): string {
  if (a.name !== b.name) return 'name';
  if (a.widgets.length !== b.widgets.length) return '';
  const w = b.widgets.findIndex((x, i) => JSON.stringify(x) !== JSON.stringify(a.widgets[i]));
  // One color tried after another in the picker.
  if (w < 0) return document.activeElement?.matches('input[type=color]') ? 'color' : '';
  if (a.widgets[w].id !== b.widgets[w].id) return '';
  const [was, now] = [a.widgets[w].config ?? {}, b.widgets[w].config ?? {}];
  const keys = [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((k) => was[k] !== now[k]);
  const typed = keys[0] === 'limit' || document.activeElement?.matches('textarea, input:not([type=checkbox], [type=search])');
  return keys.length === 1 && typed ? `${b.widgets[w].id} ${keys[0]}` : '';
}

// A phone shows the first few rows of a list widget, the way a native app's
// home screen does; the widget's header link opens the whole list. Lists you
// act on or watch live (downloads, requests, Right now, cameras, a Home
// Assistant list) keep every row, and so does any count you set yourself.
const PHONE_SHORT = new Set<WidgetType>(['upcoming', 'feeds', 'changes', 'inbox', 'calendar', 'rss', 'releases', 'watched', 'monitoring', 'uptime', 'network', 'hosts', 'dockerhosts', 'sync', 'linkding', 'drives', 'proxmox']);
const PHONE_ROWS = 5;

/** What a widget's own settings ask of what's inside it. */
function settingsOf(w: Widget, fitLimit?: number, phone = false) {
  // A newer version's settings can be anything: nothing here reads them.
  if (!knownWidget(w.type)) return { title: undefined, limit: undefined, fitted: false, style: undefined, view: undefined, number: undefined, days: undefined };
  let own = fitLimit ?? (w.config?.limit ? Number(w.config.limit) : undefined);
  if (phone && own === undefined && PHONE_SHORT.has(w.type)) own = Math.min(PHONE_ROWS, widgetInfo(w.type).options?.limit?.[0] ?? PHONE_ROWS);
  return {
    title: w.config?.title,
    // Compact: the top three, whatever the widget's own count.
    limit: w.config?.view === 'compact' ? Math.min(3, own ?? 3) : own,
    fitted: fitLimit !== undefined,
    style: w.config?.style,
    view: w.config?.view,
    number: w.config?.number,
    days: w.config?.days ? Number(w.config.days) : undefined,
  };
}

/** Where a board would be when it didn't load. */
function BoardFailed({ retry, unreadable, remove }: { retry: () => Promise<void>; unreadable?: boolean; remove?: string }) {
  const nav = useNavigate();
  const [error, setError] = useState('');
  // The one way to be rid of a board this version can't read, and only from here.
  const drop = async () => {
    const failed = await sendOr(`/api/boards/${encodeURIComponent(remove!)}?unreadable=1`, { method: 'DELETE' });
    if (failed) return setError(failed);
    if (remove === HOME_ID) await retry();
    else nav('/');
  };
  return (
    <div className="board board-loading">
      <LoadFailed text={unreadable ? t("This Patchboard can't read this board. A newer version saved it, or its saved copy is damaged. Updating Patchboard may open it. Nothing on it has changed.") : t("Can't load this board right now. Nothing on it has changed.")} retry={retry} />
      {unreadable && remove && (
        <p className="settings-note">
          <HoldButton className="text-button" danger hint={remove === HOME_ID ? t('Hold to start over') : t('Hold to delete')} onConfirm={() => void drop()}>
            {remove === HOME_ID ? t('Start over') : t('Delete this board')}
          </HoldButton>
          {error && <span role="alert"> {error}</span>}
        </p>
      )}
    </div>
  );
}

/** One widget on its own, filling a page: for a small screen that shows only it. */
export function WidgetAlone({ boardId, widgetId }: { boardId: string; widgetId: string }) {
  const { board, missing, failed, unreadable, retry } = useBoard(boardId);
  const now = useNow(15_000);
  const w = board?.widgets.find((x) => x.id === widgetId);
  useEffect(() => holdBoardLook(board?.look), [JSON.stringify(board?.look ?? null)]);
  if (missing || (board && !w)) return <p className="widget-alone-missing">{t("This widget isn't on its board any more. Pick another in Settings, Devices.")}</p>;
  if (!w) return failed ? <BoardFailed retry={retry} unreadable={unreadable} /> : null;
  return (
    <div className={`widget-alone cell-body ${knownWidget(w.type) && w.config?.view ? `is-${w.config.view}` : ''}`}>
      <WidgetCtx.Provider value={settingsOf(w)}>
        <WidgetBody w={w} board={boardId} now={now} saved />
      </WidgetCtx.Provider>
    </div>
  );
}

type BodyProps = { w: Widget; board: string; now: number; saved: boolean; editing?: boolean; downloadsOnBoard?: boolean };

/**
 * A card's content on the board. While arranging it is drawn again only when something it shows
 * changed, not each time a card moves: on a full board that was most of the work of a drag.
 * Live data reaches it all the same, through the store.
 */
const CellContent = memo(
  ({ ctx, ...body }: BodyProps & { ctx: ContextType<typeof WidgetCtx> }) => (
    <WidgetCtx.Provider value={ctx}>
      <WidgetBody {...body} />
    </WidgetCtx.Provider>
  ),
  (a, b) => !!a.editing && !!b.editing && JSON.stringify({ ...a, w: { ...a.w, column: 0 } }) === JSON.stringify({ ...b, w: { ...b.w, column: 0 } }),
);

/** One widget's content. An error in it stays in its own card. */
function WidgetBody(props: BodyProps) {
  const { snap } = useStore();
  const { w } = props;
  return (
    <Guard on={JSON.stringify([w.type, w.config])} text={t('This widget hit an error.')} auto={!!snap?.household || einkOn() || document.documentElement.hasAttribute('data-wall')} instead={(body) => <Section title={widgetInfo(w.type).name}>{body}</Section>}>
      <WidgetContent {...props} />
    </Guard>
  );
}

function WidgetContent({ w, board, now, saved, editing, downloadsOnBoard }: BodyProps) {
  const { snap } = useStore();
  const { homeApps, homeStatusSize } = useShown();
  if (!snap) return null;
  // From a newer Patchboard: kept with its settings, and it can be moved or removed.
  if (!knownWidget(w.type))
    return (
      <Section title={t('Unknown widget')} className="unknown-widget">
        <p className="settings-note">{t('This widget needs a newer Patchboard.')}</p>
      </Section>
    );
  // No app it reads is connected: say what it needs, rather than a gap. A household screen can't connect anything.
  if (waitsForApp(w.type, snap)) return snap.readOnly ? null : <NeedsApp w={w} />;
  // One number: every widget in NUMBERS but Markets, which fetches its own prices.
  if (w.config?.view === 'number' && NUMBERS[w.type] && w.type !== 'markets') return <NumberView w={w} now={now} name={widgetInfo(w.type).name} />;
  switch (w.type) {
    case 'apps':
      return (w.config?.style || homeApps) === 'patchbay' ? <PatchRow names={w.config?.names === 'show'} groups={pickedGroups(w.config?.groups)} /> : <AppTiles legend groups={pickedGroups(w.config?.groups)} across={Number(w.config?.across) || undefined} />;
    case 'attention':
      if (w.config?.style !== 'card' && homeStatusSize !== 'hidden')
        return editing ? (
          <Section title="Needs attention" className="attention">
            <p className="settings-note">{t('Shows in the header, under the status line. Its settings put it back on the board as a card.')}</p>
          </Section>
        ) : null;
      return <Attention alerts={snap.alerts} now={now} />;
    case 'vitals':
      return <Vitals />;
    case 'now':
      return <NowPlaying downloads={!downloadsOnBoard} />;
    case 'upcoming':
      return <UpcomingBrief now={now} />;
    case 'inbox':
      return <Inbox now={now} />;
    case 'feeds':
      return <FeedsBrief now={now} />;
    case 'changes':
      return <Changes changes={snap.changes} now={now} />;
    case 'recent':
      return <RecentlyAdded now={now} />;
    case 'nextup':
      return <NextUp />;
    case 'homeassistant':
      return <HomeAssistantWidget entities={w.config?.entities} />;
    case 'car':
      return <CarWidget />;
    case 'printer':
      return <PrinterWidget now={now} />;
    case 'wake':
      return <WakeWidget />;
    case 'uptime':
      return <UptimeWidget now={now} />;
    case 'dns':
      return <DnsWidget now={now} />;
    case 'speed':
      return <SpeedWidget now={now} />;
    case 'photos':
      return <PhotosWidget />;
    case 'proxmox':
      return <ProxmoxWidget now={now} />;
    case 'drives':
      return <DrivesWidget now={now} />;
    case 'sync':
      return <SyncWidget now={now} />;
    case 'hosts':
      return <HostsWidget />;
    case 'power':
      return <PowerWidget />;
    case 'storage':
      return <StorageWidget />;
    case 'dockerhosts':
      return <DockerHostsWidget />;
    case 'network':
      return <NetworkWidget now={now} />;
    case 'calendar':
      return <CalendarWidget now={now} />;
    case 'notes':
      return <NotesWidget id={noteKey(board, w.id)} />;
    case 'books':
      return <BooksWidget />;
    case 'requests':
      return <RequestsWidget now={now} />;
    case 'downloads':
      return <DownloadsWidget />;
    case 'watched':
      return <WatchedWidget now={now} />;
    case 'cameras':
      return <CamerasWidget config={w.config} now={now} />;
    case 'bookmarks':
      return <BookmarksWidget />;
    case 'linkding':
      return <LinkdingWidget board={board} id={w.id} config={w.config} />;
    case 'leaving':
      return <LeavingWidget now={now} />;
    case 'search':
      return <SearchWidget config={w.config} />;
    case 'clocks':
      return <ClocksWidget config={w.config} now={now} />;
    case 'rss':
      return <RssWidget board={board} id={w.id} config={w.config} now={now} />;
    case 'releases':
      return <ReleasesWidget board={board} id={w.id} config={w.config} now={now} />;
    case 'listening':
      return <ListeningWidget now={now} />;
    case 'frame':
      return <FrameWidget board={board} id={w.id} config={w.config} saved={saved} />;
    case 'container':
      return <ContainerWidget name={w.config?.container ?? ''} />;
    case 'json':
      return <JsonWidgetView board={board} id={w.id} json={w.config?.json} saved={saved} />;
    case 'weather':
      return w.config?.style === 'drawing' ? (
        <Section title="Weather" action={{ label: 'Forecast', to: '/weather' }} className="weather-widget">
          <WeatherSheet />
        </Section>
      ) : w.config?.style === 'display' ? (
        <Section title="Weather" action={{ label: 'Forecast', to: '/weather' }} className="weather-widget weather-display">
          <WeatherDisplay />
        </Section>
      ) : (
        <WeatherWidget />
      );
    case 'markets':
      return <MarketsWidget board={board} id={w.id} config={w.config} />;
    case 'sky':
      return <SkyWidget now={now} />;
    case 'countdown':
      return <CountdownWidget config={w.config} now={now} />;
    case 'managers':
      return <ManagersWidget />;
    case 'documents':
      return <DocumentsWidget />;
    case 'nextcloud':
      return <NextcloudWidget />;
    case 'git':
      return <GitWidget />;
    case 'monitoring':
      return <MonitoringWidget now={now} />;
    case 'halist':
      return <ListWidget entities={w.config?.entities} />;
    case 'climate':
      return <ThermostatWidget entities={w.config?.entities} />;
    case 'shades':
      return <ShadesWidget entities={w.config?.entities} />;
    case 'people':
      return <PeopleWidget entities={w.config?.entities} now={now} />;
    case 'chores':
      return <ChoresWidget board={board} id={w.id} config={w.config} now={now} />;
    case 'rooms':
      return <RoomsWidget entities={w.config?.entities} />;
    case 'miners':
      return <MinersWidget />;
    case 'pictures':
      return <PicturesWidget board={board} id={w.id} config={w.config} now={now} saved={saved} />;
    case 'backups':
      return <BackupsWidget config={w.config} now={now} />;
    default:
      // A widget type with no case above does not compile, rather than drawing an empty card.
      return w.type satisfies never;
  }
}

/** The server at a glance, each number with its last 24 hours, each leading to its own section. */
/**
 * After Arrange closes, focus goes back to its button: the controls it was on
 * are gone. Only if focus is still nowhere, so a key pressed meanwhile (Ctrl K,
 * Skip to content) keeps where it went.
 */
function backToArrange(): void {
  let moved = false;
  const key = () => (moved = true);
  document.addEventListener('keydown', key, true);
  setTimeout(() => {
    document.removeEventListener('keydown', key, true);
    const at = document.activeElement;
    // Safari leaves focus on the page's main region after a press on a button. So does Skip to content, by key.
    if (at && at !== document.body && (moved || at.id !== 'main-content') && at.isConnected) return;
    (document.querySelector<HTMLElement>('.board-act-arrange') ?? document.querySelector<HTMLElement>('.board-foot .board-customize'))?.focus({ preventScroll: true });
  }, 50);
}

/** The groups an apps widget shows: those ticked, or every group when none are. */
const pickedGroups = (raw?: string) => {
  const list = (raw ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
  return list.length ? list : undefined;
};

function Vitals() {
  const limits = useLimits();
  const { data: sys } = useSource<SystemData>('system');
  const { data: nas } = useSource<TruenasData>('truenas');
  // The UPS powers the server, so its charge sits with the server's numbers.
  const ups = headlineUps(useSource<NutData>('nut').data?.ups);
  const h = useHistory(['cpu', 'mem.used'], 24, 120);
  if (!sys) return null;
  const pool = nas?.pools.slice().sort((a, b) => b.sizeBytes - a.sizeBytes)[0];
  const storage = pool?.usedPct ?? sys.pool?.usedPct ?? null;
  const m = sys.mem;
  const used = m ? Math.max(0, m.total - m.available - m.arc) : 0;
  return (
    <Section title="Server" action={{ label: 'Details', to: '/server' }} className="vitals-widget">
      <div className="vw-grid">
        <Link to="/server#cpu" className="vw" title={t("CPU by hour, and what's using it")} aria-label={`CPU ${pct(sys.cpuPct)}`}>
          <Roll className="vw-num" value={pct(sys.cpuPct)} />
          <span className="vw-label">{t('CPU')}</span>
          <Spark data={h.cpu} max={100} height={22} format={pct} label={t('CPU, last 24 hours')} />
        </Link>
        {m && (
          <Link to="/server#resources" className="vw" title={t('What memory goes to')} aria-label={`${t('Memory in use')} ${size(used)}`}>
            <Roll className="vw-num" value={size(used)} />
            <span className="vw-label">{t('Memory in use')}</span>
            <Split
              label={t('Memory: in use, ZFS cache, free')}
              parts={[
                { value: used, tone: 'ink', title: t('In use {size}', { size: size(used) }) },
                { value: m.arc, tone: 'mid', title: t('ZFS cache {size}', { size: size(m.arc) }) },
                { value: Math.max(0, m.available), tone: 'faint', title: t('Free {size}', { size: size(m.available) }) },
              ]}
            />
          </Link>
        )}
        {storage != null && (
          <Link to={pool ? `/server#storage-${encodeURIComponent(pool.name)}` : '/server#storage'} className="vw" title={t('Space, growth and snapshots')} aria-label={`${pool ? t('Storage on {name}', { name: pool.name }) : t('Storage')}: ${t('{n}% full', { n: Math.round(storage) })}`}>
            <Roll className="vw-num" value={`${Math.round(storage)}%`} />
            <span className="vw-label" title={pool ? t('Storage on {name}', { name: pool.name }) : t('Storage')}>{pool ? t('Storage on {name}', { name: pool.name }) : t('Storage')}</span>
            <Meter label={pool ? t('Storage used on {name}', { name: pool.name }) : t('Storage used')} value={storage} level={storageLevel(storage, limits)} />
          </Link>
        )}
        {/* Uptime has nowhere more to say, so it isn't a link. */}
        <div className="vw" title={t('Up since {when}', { when: new Date(Date.now() - sys.uptimeSec * 1000).toLocaleString(locale()) })}>
          <Roll className="vw-num" value={uptime(sys.uptimeSec)} />
          <span className="vw-label">{t('Uptime')}</span>
        </div>
        {ups && (
          <div className="vw" title={[ups.name, ups.model, ups.loadPct != null ? t('{n}% load', { n: Math.round(ups.loadPct) }) : ''].filter(Boolean).join(', ')}>
            <Roll className={`vw-num ${upsLevel(ups) === 'crit' ? 'crit-text' : upsLevel(ups) === 'warn' ? 'warn-text' : ''}`} value={ups.charge != null ? `${Math.round(ups.charge)}%` : ups.onBattery ? t('On battery') : t('On mains')} />
            <span className="vw-label">{upsLabel(ups, t)}</span>
            {ups.charge != null && <Meter label={t('{name} battery charge', { name: ups.name })} value={ups.charge} level={upsLevel(ups)} />}
          </div>
        )}
      </div>
    </Section>
  );
}

/** Any container's numbers: CPU, memory, how fast it answers, two weeks of health. */
function ContainerWidget({ name }: { name: string }) {
  const { snap } = useStore();
  const { data: stats } = useSource<StatsData>('stats');
  const up = useJson<UptimeData>('/api/uptime?days=14', 5 * 60_000).data;
  const h = useHistory([`ctr.cpu:${name}`], 24, 96);
  if (!snap) return null;
  const c = containerMap(snap).get(name);
  const svc = serviceFor(snap, name);
  const ck = svc ? checkFor(snap, svc.name) : undefined;
  const s = stats?.containers[name];
  const running = c?.state === 'running';
  return (
    <section className={`section cw ${c && ctrState(c) === 'down' ? 'is-down' : ''}`}>
      <Link to={`/c/${name}`} className="cw-head">
        {svc?.icon && <Icon name={svc.name} icon={svc.icon} size={22} />}
        <span className="cw-name">{svc?.name ?? name}</span>
        <span className="cw-state">{!c ? t('Not found') : statusLine(c)}</span>
      </Link>
      {!running ? (
        <p className="cw-nums">{c ? t('Not running, so no CPU or memory to show.') : t('No container by this name. Remove this widget or pick another.')}</p>
      ) : (
      <div className="cw-nums">
        <span>
          <b>{s ? pct(s.cpu) : '...'}</b> CPU
        </span>
        <span>
          <b>{s ? size(s.memBytes) : '...'}</b> {t('memory')}
        </span>
        {ck && (
          <span>
            <b className={ck.ok ? '' : 'warn-text'}>{ck.ok ? `${ck.ms} ms` : ck.error}</b> {ck.ok ? t('to answer') : ''}
          </span>
        )}
      </div>
      )}
      {running && <Spark data={h[`ctr.cpu:${name}`]} height={20} format={pct} label={`${name}: ${t('CPU, last 24 hours')}`} />}
      <HealthStrip states={up?.containers[name]} days={up?.days ?? []} label={`${name}: ${t('last 14 days')}`} />
    </section>
  );
}

/** Name a new board and pick what it starts with; it opens once made. */
function NewBoard({ onClose }: { onClose: () => void }) {
  const { snap } = useStore();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [pick, setPick] = useState('empty');
  const late: Tried = useRef(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const choices = [{ id: 'empty', name: t('Empty'), about: t('Nothing yet. Add the widgets you want.'), board: EMPTY_BOARD }, ...STARTERS.map((st) => ({ ...st, name: t(st.name), about: t(st.about) }))];
  const create = async () => {
    const clean = cleanBoardName(name);
    if (!clean) return setError(t('Give it a name.'));
    const st = choices.find((c) => c.id === pick) ?? choices[0];
    setBusy(true);
    setError('');
    const made = await addBoard(clean, forThisServer(st.board, snap), late);
    setBusy(false);
    if ('error' in made) return setError(made.error);
    onClose();
    navigate(`/b/${made.id}`);
  };
  return (
    <Sheet title={t('New board')} onSubmit={() => void create()} onClose={onClose}>
      <input className="field palette-input" aria-label={t('Board name')} placeholder={t('Name, like Media or Server room')} maxLength={32} value={name} onChange={(e) => (setName(e.target.value), setError(''))} autoFocus />
      <p className="drawer-sub">{t('Start with')}</p>
      <ul className="drawer-list" aria-label={t('Start with')}>
        {choices.map((c) => (
          <li key={c.id}>
            <button type="button" aria-pressed={pick === c.id} onClick={() => setPick(c.id)}>
              <strong>{c.name}</strong>
              <span>{c.about}</span>
            </button>
          </li>
        ))}
      </ul>
      <footer className="drawer-foot">
        {(() => {
          const gone = leftOut((choices.find((c) => c.id === pick) ?? choices[0]).board, snap);
          return gone.length ? <span className="drawer-note">{t('Leaves out {names} until their integrations are set up.', { names: gone.join(', ') })}</span> : null;
        })()}
        {error && <span className="crit-text" role="alert">{error}</span>}
        <Button kind="solid" type="submit" busy={busy} working={t('Creating...')}>
          {t('Create board')}
        </Button>
      </footer>
    </Sheet>
  );
}

/** Weather as a card: now, the next 12 hours, three days (the week on a filled wall card). Opens the Weather page. */
function WeatherWidget() {
  const { state, data: w } = useSource<WeatherData>('weather');
  const { temp: unit, clock24 } = useAppearance();
  // Set only by Fit, on a board too tall for its screen: the days give way, last first.
  const { limit } = useWidget();
  if (!state) return null;
  if (!w) return <Unread title="Weather" source={state} className="weather-widget" />;
  const hours = (w.hours ?? []).slice(0, 12);
  // Rain bars only when some hour has a chance worth drawing; a dry day is a row of temperatures.
  const wet = hours.some((h) => h.precipPct >= 10);
  const today = w.days[0];
  return (
    <Section title="Weather" count={w.label} action={{ label: 'Forecast', to: '/weather' }} className="weather-widget">
      <Link to="/weather" className="ww-now">
        <span className="ww-temp">{deg(w.tempNow, unit)}°</span>
        <span className="ww-text">
          <span>
            <SkyIcon code={w.codeNow} day={w.isDay !== false} />
            {weatherText(w.codeNow)}
          </span>
          {today && (
            <small>
              {t('High {high}°, low {low}°', { high: deg(today.high, unit), low: deg(today.low, unit) })}{today.precipPct >= 30 ? t(', {n}% rain', { n: today.precipPct }) : ''}
            </small>
          )}
        </span>
      </Link>
      {(w.alerts ?? []).length > 0 && <Link to="/weather" className="ww-alert">{w.alerts![0].event}</Link>}
      {hours.length > 0 && (
        <div className={`ww-hours ${wet ? 'is-wet' : ''}`}>
          {hours.map((h, i) => (
            <span key={h.time} className="ww-hour" title={`${weatherText(h.code)}, ${t('{n}% rain', { n: h.precipPct })}`}>
              <b>{deg(h.temp, unit)}°</b>
              {wet && <i style={{ height: `${Math.max(2, h.precipPct * 0.28)}px` }} data-rain={h.precipPct >= 20 || undefined} />}
              <small>{i === 0 ? tc('Now', 'first hour of a forecast') : new Date(h.time).toLocaleTimeString(locale(), { hour: 'numeric', hour12: !clock24 }).replace(/\s?([AP])M/i, (_m, a: string) => a.toLowerCase())}</small>
            </span>
          ))}
        </div>
      )}
      {limit === 0 && w.days.length > 1 && (
        // No room for day rows: the next days still fit on one line, five on a wide card.
        <p className="ww-line">
          {w.days.slice(1, 6).map((d) => (
            <span key={d.date}>
              <span>{new Date(`${d.date}T12:00:00`).toLocaleDateString(locale(), { weekday: 'short' })}</span>
              <span className="num">
                {deg(d.high, unit)}° <small>{deg(d.low, unit)}°</small>
              </span>
            </span>
          ))}
        </p>
      )}
      <ol className="ww-days" hidden={limit === 0}>
        {w.days.slice(1, limit === undefined ? 8 : 1 + limit).map((d, i) => (
          // Three days; the rest of the week too when a wall board gives the card the room.
          <li key={d.date} className={i >= 3 ? 'ww-later' : undefined}>
            <span>{new Date(`${d.date}T12:00:00`).toLocaleDateString(locale(), { weekday: 'short' })}</span>
            <span className="ww-cond">
              <SkyIcon code={d.code} />
              {weatherText(d.code)}
            </span>
            <span className="num">
              {deg(d.high, unit)}° <small>{deg(d.low, unit)}°</small>
            </span>
          </li>
        ))}
      </ol>
    </Section>
  );
}
