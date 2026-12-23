// Frigate on the board: each camera's newest frame, and what the cameras
// that detect objects saw today. Pictures come through the Patchboard
// server, so Frigate's address never has to reach the browser.

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useModal } from '../lib/modal.ts';
import type { FrigateData, FrigateEvent } from '../../shared/types.ts';
import { Empty, Section } from '../components/ui.tsx';
import { agoLong } from '../lib/format.ts';
import { useSource, useStore } from '../lib/store.tsx';
import { SetupLink } from './SetupLink.tsx';
import { useWidget } from './widget-context.ts';

/** front_door → Front door */
export const cameraName = (n: string) => {
  const s = n.replace(/[_-]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** Seconds between frames while a camera is on screen. */
const FRAME_MS = 5_000;

/**
 * A camera's newest frame, close to live while you can see it: every few
 * seconds while it's on screen and the tab is in front, and not at all
 * otherwise, so a board left open in a background tab costs nothing.
 *
 * Two stacked pictures: the next frame loads into the hidden one and only
 * becomes the visible one once it has fully loaded, so the old frame stays
 * up until then and the picture never blanks or flickers. Each frame is one
 * request; Patchboard passes it through without holding it.
 */
function LiveFrame({ name }: { name: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [layers, setLayers] = useState<{ front: 0 | 1; src: [string, string] }>(() => ({
    front: 0,
    src: [`/api/img/frigate?camera=${encodeURIComponent(name)}&t=${Date.now()}`, ''],
  }));
  /** The hidden picture finished loading: show it, and free the frame it replaces. */
  const shown = (i: 0 | 1) =>
    setLayers((l) => {
      if (l.front === i) return l;
      const old = l.src[l.front];
      if (old.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(old), 0);
      return { ...l, front: i };
    });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let seen = false;
    let loading = false;
    let gone = false;
    const next = async () => {
      if (loading || !seen || document.visibilityState !== 'visible') return;
      loading = true;
      try {
        const res = await fetch(`/api/img/frigate?camera=${encodeURIComponent(name)}`, { cache: 'no-store' });
        if (!res.ok || gone) return;
        const url = URL.createObjectURL(await res.blob());
        if (gone) return URL.revokeObjectURL(url);
        // Into the hidden picture; its onLoad brings it to the front.
        setLayers((l) => {
          const back = (1 - l.front) as 0 | 1;
          if (l.src[back].startsWith('blob:')) URL.revokeObjectURL(l.src[back]);
          const src: [string, string] = [...l.src];
          src[back] = url;
          return { ...l, src };
        });
      } catch {
        // Missed a frame: the last one stays up, and the next try comes on schedule.
      } finally {
        loading = false;
      }
    };
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      if (seen) void next();
    });
    io.observe(el);
    const onShow = () => void next();
    document.addEventListener('visibilitychange', onShow);
    const timer = window.setInterval(() => void next(), FRAME_MS);
    return () => {
      gone = true;
      io.disconnect();
      document.removeEventListener('visibilitychange', onShow);
      clearInterval(timer);
    };
  }, [name]);
  // Free whatever is still held when the camera leaves the page.
  const held = useRef(layers);
  held.current = layers;
  useEffect(() => () => held.current.src.forEach((u) => u.startsWith('blob:') && URL.revokeObjectURL(u)), []);
  return (
    <span className="cam-frames" ref={box}>
      {([0, 1] as const).map((i) =>
        layers.src[i] ? <img key={i} src={layers.src[i]} alt="" className={i === layers.front ? 'is-front' : undefined} onLoad={() => shown(i)} /> : null,
      )}
    </span>
  );
}

/**
 * One camera, live, filling the screen and letterboxed so nothing is cut
 * off; a tap on the picture closes it. The picture is Frigate's motion-JPEG feed
 * through Patchboard (see the server's frigateLive): it runs only while this
 * is open and the tab is in front. Switching tabs, Escape or Close ends it,
 * and Patchboard holds no frames, so watching costs bandwidth, not memory.
 */
function CameraLive({ name, web, onClose, onStep }: { name: string; web?: string; onClose: () => void; onStep?: (by: 1 | -1) => void }) {
  const modal = useModal<HTMLDivElement>(onClose);
  const { snap } = useStore();
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [name]);
  // Behind a sign-in proxy a stream ends within the hour, and a picture that
  // ends just stops moving. A fresh one before that keeps it live.
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTurn((n) => n + 1), 25 * 60_000);
    return () => clearInterval(t);
  }, []);
  // A TV remote's arrows, or a keyboard's, move to the next camera here instead of turning the
  // page. Taken ahead of a wall screen's page turning; fast-forward and rewind still turn it.
  useEffect(() => {
    if (!onStep) return;
    const key = (e: KeyboardEvent) => {
      const by = ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 } as Record<string, 1 | -1>)[e.key];
      if (!by || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      onStep(by);
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onStep]);
  useEffect(() => {
    const away = () => {
      if (document.visibilityState !== 'visible') onClose();
    };
    document.addEventListener('visibilitychange', away);
    return () => document.removeEventListener('visibilitychange', away);
  }, [onClose]);
  return createPortal(
    <div className="palette-backdrop" onClick={onClose}>
      <div className="palette drawer cam-live" ref={modal} role="dialog" aria-label={`${cameraName(name)}, live`} onClick={(e) => e.stopPropagation()}>
        <header className="drawer-head">
          <h2>
            {cameraName(name)} <span className="cam-live-tag">{snap?.demo ? 'Still' : 'Live'}</span>
          </h2>
          <span className="cam-live-actions">
            {onStep && (
              <>
                <button type="button" className="text-button cam-step" aria-label="Previous camera" onClick={() => onStep(-1)}>
                  ‹
                </button>
                <button type="button" className="text-button cam-step" aria-label="Next camera" onClick={() => onStep(1)}>
                  ›
                </button>
              </>
            )}
            {web && (
              <a className="text-button" href={`${web}/#${encodeURIComponent(name)}`} target="_blank" rel="noreferrer">
                Open in Frigate
              </a>
            )}
            <button type="button" className="text-button" onClick={onClose}>
              Close
            </button>
          </span>
        </header>
        {snap?.demo ? (
          <>
            <LiveFrame name={name} />
            <p className="settings-note">The demo has no cameras to stream, so this is a still. With Frigate connected, the camera plays live.</p>
          </>
        ) : failed ? (
          <p className="settings-note">Couldn't start the live view. Three can be open at once; close one elsewhere, or try again.</p>
        ) : (
          <img key={`${name} ${turn}`} className="cam-live-feed" src={`/api/live/frigate?camera=${encodeURIComponent(name)}`} alt={`${cameraName(name)}, live`} onError={() => setFailed(true)} onClick={onClose} />
        )}
      </div>
    </div>,
    document.body,
  );
}

/** What a camera saw, as a short phrase: "Sam at the porch", "Car". */
const seen = (e: FrigateEvent) => {
  const what = e.name ?? cameraName(e.label);
  return e.zones.length ? `${what}, ${e.zones.map(cameraName).join(', ').toLowerCase()}` : what;
};

/**
 * On a fitted wall board the card reaches the bottom of the screen; the
 * cameras then take the grid that makes each picture largest in that room:
 * five on a TV become three over two rather than one thin strip. Anywhere
 * else the grid wraps on its own.
 */
function useFillGrid(grid: { current: HTMLUListElement | null }, count: number) {
  useEffect(() => {
    const ul = grid.current;
    const cell = ul?.closest<HTMLElement>('.cell');
    const body = ul?.closest<HTMLElement>('.cell-body');
    if (!ul || !cell || !body || !count) return;
    const wrap = ul.parentElement!;
    // Today's list as last seen on screen, for deciding whether it can come back.
    let list = 0;
    const fit = () => {
      const fill = parseFloat(cell.style.getPropertyValue('--fill'));
      const lis = [...ul.children] as HTMLElement[];
      const loose = () => {
        ul.style.removeProperty('grid-template-columns');
        ul.style.removeProperty('justify-content');
        lis.forEach((li) => li.style.removeProperty('grid-column'));
      };
      if (cell.dataset.filled === undefined || !fill) {
        loose();
        delete wrap.dataset.tight;
        return;
      }
      const zoom = parseFloat(getComputedStyle(document.body).zoom) || 1;
      const b = body.getBoundingClientRect();
      const g = ul.getBoundingClientRect();
      // Whatever sits under the grid (today's list) keeps its room.
      const siblings = [...wrap.children];
      const after = siblings.slice(siblings.indexOf(ul) + 1) as HTMLElement[];
      if (wrap.dataset.tight === undefined) list = after.reduce((n, el) => n + el.offsetHeight, 0) + (after.length ? 16 : 0);
      const width = ul.clientWidth;
      // The grid's own gaps: large frames set them 10px apart, and counting them as 8 ran
      // four rows of pictures 6px past the bottom of an upright tablet.
      const grid = getComputedStyle(ul);
      const across = parseFloat(grid.columnGap) || 0;
      const down = parseFloat(grid.rowGap) || 0;
      // A picture 160px wide, 90 high, is still one you can look at across a room. Asking
      // 200 kept today's list on a tablet at the large text size while it pushed the card
      // past the bottom of the screen, with the pictures at 171px once the list had gone.
      const enough = Math.min(width, 160);
      const layout = (below: number) => {
        const room = fill - (g.top - b.top) / zoom - parseFloat(getComputedStyle(body).paddingBottom) - below;
        let best = { cols: 1, w: 0, room };
        for (let cols = 1; cols <= count; cols++) {
          const rows = Math.ceil(count / cols);
          const w = Math.min((width - across * (cols - 1)) / cols, ((room - down * (rows - 1)) / rows) * (16 / 9));
          if (w > best.w) best = { cols, w, room };
        }
        return best;
      };
      let best = layout(list);
      // On a wall the pictures come first: when today's list leaves them too small to
      // look at, the list gives up its room, as it does in Large frames. Left to wrap at
      // their own size, the pictures ran the card past the bottom of the screen.
      const tight = best.w < enough && list > 0 && layout(0).w >= enough;
      if (tight) best = layout(0);
      if (tight !== (wrap.dataset.tight !== undefined)) {
        if (tight) wrap.dataset.tight = '';
        else delete wrap.dataset.tight;
      }
      // Too little room for pictures worth looking at: let them wrap at their own size.
      if (best.w < enough) {
        loose();
        return;
      }
      // A short last row with room under it: its pictures widen to the card's edges, so five on
      // a tablet are three over two large ones rather than three over two and a band of nothing.
      // Only when the full rows already reach both edges, so no picture gets smaller, and never
      // for one picture alone, which would stand over the rest as if it mattered more.
      const rows = Math.ceil(count / best.cols);
      const rest = count % best.cols;
      const edge = width - best.cols * best.w - across * (best.cols - 1) < 2;
      const wide = rest ? (width - across * (rest - 1)) / rest : 0;
      if (rest > 1 && rows > 1 && edge && (rows - 1) * (best.w * (9 / 16) + down) + wide * (9 / 16) <= best.room) {
        const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
        const units = (best.cols * rest) / gcd(best.cols, rest);
        const cols = `repeat(${units}, minmax(0, 1fr))`;
        if (ul.style.gridTemplateColumns !== cols) ul.style.gridTemplateColumns = cols;
        ul.style.removeProperty('justify-content');
        lis.forEach((li, i) => (li.style.gridColumn = `span ${i < count - rest ? units / best.cols : units / rest}`));
        return;
      }
      lis.forEach((li) => li.style.removeProperty('grid-column'));
      const cols = `repeat(${best.cols}, ${Math.floor(best.w)}px)`;
      if (ul.style.gridTemplateColumns !== cols) ul.style.gridTemplateColumns = cols;
      // Pictures a little narrower than the card spread to its edges, so the row
      // lines up with the rule above it; with more to spare they sit together.
      const slack = best.cols > 1 ? (width - best.cols * Math.floor(best.w)) / (best.cols - 1) : Infinity;
      ul.style.justifyContent = slack <= 48 ? 'space-between' : 'center';
    };
    const ro = new ResizeObserver(fit);
    ro.observe(cell);
    const mo = new MutationObserver(fit);
    mo.observe(cell, { attributes: true, attributeFilter: ['style', 'data-filled'] });
    fit();
    return () => {
      ro.disconnect();
      mo.disconnect();
      delete wrap.dataset.tight;
      [...ul.children].forEach((li) => (li as HTMLElement).style.removeProperty('grid-column'));
    };
  }, [grid, count]);
}

export function CamerasWidget({ config, now }: { config?: Record<string, string>; now: number }) {
  const { state, data } = useSource<FrigateData>('frigate');
  const { limit = 6, style } = useWidget();
  // Large frames: the pictures as big as the card allows, without today's list.
  const big = style === 'big';
  const { snap } = useStore();
  const grid = useRef<HTMLUListElement>(null);
  // The camera open live is a step in the browser's history, so Back (a TV remote's, a phone's)
  // closes it rather than leaving the page.
  const [watching, setWatchingNow] = useState<string | null>(null);
  useEffect(() => {
    // A reload starts on the grid, never on a camera that was open before it.
    if (history.state?.camLive) history.replaceState({ ...history.state, camLive: undefined }, '');
    const pop = () => setWatchingNow(history.state?.camLive ?? null);
    addEventListener('popstate', pop);
    return () => removeEventListener('popstate', pop);
  }, []);
  const watch = (name: string | null) => {
    const had = !!history.state?.camLive;
    if (!name) {
      if (had) history.back();
      else setWatchingNow(null);
      return;
    }
    if (had) history.replaceState({ ...history.state, camLive: name }, '');
    else history.pushState({ ...history.state, camLive: name }, '');
    setWatchingNow(name);
  };
  // On a wall screen, a TV remote moves between the cameras: up and down from the page, then the
  // arrows go camera to camera and the center button opens one live. Back, or an arrow past the
  // edge, lets go, and left and right turn the page again. Fast-forward and rewind always turn it.
  const wall = !!snap?.household;
  useEffect(() => {
    if (!wall || watching) return;
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const cams = [...(grid.current?.querySelectorAll<HTMLButtonElement>('button.cam') ?? [])];
      if (!cams.length) return;
      const on = document.activeElement;
      const i = cams.indexOf(on as HTMLButtonElement);
      if (i < 0 && on && on !== document.body) return;
      if (i >= 0 && (e.key === 'Escape' || e.key === 'GoBack' || e.key === 'BrowserBack')) {
        e.preventDefault();
        cams[i].blur();
        return;
      }
      // Cameras to a row, from where they sit, so up and down keep to a column.
      const row = cams.filter((c) => c.offsetTop === cams[0].offsetTop).length;
      const by = { ArrowDown: row, ArrowUp: -row, ...(i >= 0 ? { ArrowRight: 1, ArrowLeft: -1 } : {}) }[e.key];
      if (!by) return;
      if (i < 0) {
        e.preventDefault();
        e.stopPropagation();
        cams[by > 0 ? 0 : cams.length - 1].focus();
        return;
      }
      // Past the edge lets go of the cameras: off the top or the bottom row it rests, and past the
      // first or the last camera the page turns, as left and right do with nothing marked.
      let next = i + by;
      // Up and down go to the picture nearest above or below, so a wider last row still keeps to a column.
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const tops = [...new Set(cams.map((c) => c.offsetTop))].sort((x, y) => x - y);
        const r = tops.indexOf(cams[i].offsetTop) + (by > 0 ? 1 : -1);
        const mid = (c: HTMLElement) => c.offsetLeft + c.offsetWidth / 2;
        const there = cams.filter((c) => c.offsetTop === tops[r]);
        next = there.length ? cams.indexOf(there.reduce((a, c) => (Math.abs(mid(c) - mid(cams[i])) < Math.abs(mid(a) - mid(cams[i])) ? c : a))) : -1;
      }
      if (next < 0 || next >= cams.length) {
        cams[i].blur();
        if (Math.abs(by) === row && row > 1) e.preventDefault();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      cams[next].focus();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [wall, watching]);
  const pick = (config?.cameras ?? '').split('\n').filter(Boolean);
  const cams = !data ? [] : pick.length ? pick.map((n) => data.cameras.find((c) => c.name === n)).filter((c) => !!c) : data.cameras;
  useFillGrid(grid, cams.length);
  if (!state || !data) return null;
  const names = new Set(cams.map((c) => c.name));
  const events = (data.events ?? []).filter((e) => names.has(e.camera)).slice(0, limit);
  const detecting = cams.some((c) => c.detect);
  const web = data.webUrl && data.webUrl !== '#' ? data.webUrl : undefined;
  // The cameras that are up, in the grid's order, for stepping from one live view to the next.
  const live = cams.filter((c) => c.online).map((c) => c.name);
  const step = (by: 1 | -1) => {
    const i = live.indexOf(watching ?? '');
    watch(live[(i + by + live.length) % live.length]);
  };
  return (
    <Section title="Cameras" source={state} className={`cameras${big ? ' cameras-big' : ''}`} action={web ? { label: 'Open Frigate', href: web } : undefined}>
      {cams.length === 0 ? (
        <Empty>
          Frigate has none of the cameras this widget names. <SetupLink>Change cameras</SetupLink>
        </Empty>
      ) : (
        <ul className="cam-grid" ref={grid}>
          {cams.map((c) => {
            const body = (
              <>
                {c.online ? <LiveFrame name={c.name} /> : <span className="cam-off">Offline</span>}
                <span className="cam-name">{cameraName(c.name)}</span>
              </>
            );
            return (
              <li key={c.name} className={c.online ? undefined : 'is-off'}>
                {/* A camera that's up opens live, here; an offline one has nothing to show. */}
                {c.online ? (
                  <button type="button" className="cam" aria-label={`${cameraName(c.name)}, watch live`} onClick={() => watch(c.name)}>
                    {body}
                  </button>
                ) : (
                  <span className="cam">{body}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {detecting && !big && (
        <>
          <h3 className="cam-head">Today</h3>
          {events.length === 0 ? (
            <p className="cam-quiet">Nothing seen in the last day.</p>
          ) : (
            <ul className="cam-events">
              {events.map((e) => {
                const body = (
                  <>
                    <img src={`/api/img/frigate?event=${encodeURIComponent(e.id)}`} alt="" loading="lazy" decoding="async" width={44} height={44} />
                    <span className="cam-ev-main">
                      <span className="cam-ev-what">{seen(e)}</span>
                      <span className="cam-ev-where">{cameraName(e.camera)}</span>
                    </span>
                    <span className="cam-ev-when">{agoLong(e.at, now)}</span>
                  </>
                );
                return (
                  <li key={e.id}>
                    {web ? (
                      <a href={`${web}/explore?event_id=${encodeURIComponent(e.id)}`} target="_blank" rel="noreferrer" className="cam-ev">
                        {body}
                      </a>
                    ) : (
                      <span className="cam-ev">{body}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
      {watching && <CameraLive name={watching} web={web} onClose={() => watch(null)} onStep={live.length > 1 ? step : undefined} />}
    </Section>
  );
}
