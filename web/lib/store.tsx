import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { startAge } from './age.ts';
import { setMeant } from './services.ts';
import { useAppearance } from './appearance.ts';
import { EINK_MS, einkOn, setEink, useEink } from './eink.ts';
import { readSession, startLive } from './live.ts';
import type { ServerEvent, Snapshot, SourceId, SourceState } from '../../shared/types.ts';

interface Store {
  snap: Snapshot | null;
  live: boolean;
  /** The live connection was refused or lost, as against not opened yet. */
  dropped: boolean;
  /** When the server was last heard, once that is a minute ago; null while what's shown is current. */
  asOf: number | null;
  /** It was old at some point since this page opened. */
  wasOld: boolean;
  failed: boolean;
  /** A proxy in front of Patchboard asked to sign in again. */
  proxySignIn: boolean;
  /** The server answered 401: sign-in needed, and how. */
  auth: 'password' | 'forward' | 'oidc' | 'removed' | null;
}

const Ctx = createContext<Store>({ snap: null, live: false, dropped: false, asOf: null, wasOld: false, failed: false, proxySignIn: false, auth: null });

function apply(prev: Snapshot, e: ServerEvent): Snapshot {
  switch (e.type) {
    case 'source':
      return { ...prev, sources: { ...prev.sources, [e.state.id]: e.state } };
    case 'sources':
      return { ...prev, sources: e.sources };
    case 'alerts':
      return { ...prev, alerts: e.alerts, ...(e.ignored ? { ignored: e.ignored, ignoredAlways: e.ignoredAlways, parked: e.parked } : {}), ...(e.ignoredAlerts ? { ignoredAlerts: e.ignoredAlerts } : {}) };
    case 'changes':
      return { ...prev, changes: e.changes };
    case 'updates':
      return { ...prev, updates: e.updates, held: e.held ?? prev.held };
    case 'catalog':
      return { ...prev, catalog: e.catalog };
    case 'feedMutes':
      return { ...prev, feedMutes: e.mutes };
    case 'pages':
      return { ...prev, pages: e.pages };
    case 'menu':
      return { ...prev, menu: e.menu };
    case 'brand':
      return { ...prev, brand: e.brand };
    case 'boards':
      return { ...prev, boards: e.boards, boardSaved: e.changed ? { id: e.changed, at: Date.now() } : prev.boardSaved };
    case 'household':
      // Sent only to this device: what it should show now.
      if (prev.household?.id !== e.id) return prev;
      {
        const { type: _type, id: _id, ...view } = e;
        return { ...prev, household: { id: prev.household.id, name: prev.household.name, lights: prev.household.lights, ...view } };
      }
  }
}

export function SnapshotProvider({ children }: { children: ReactNode }) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [live, setLive] = useState(false);
  const [dropped, setDropped] = useState(false);
  const [asOf, setAsOf] = useState<number | null>(null);
  const [wasOld, setWasOld] = useState(false);
  const [failed, setFailed] = useState(false);
  const [proxySignIn, setProxySignIn] = useState(false);
  const [auth, setAuth] = useState<Store['auth']>(null);

  useEffect(() => {
    let closed = false;
    const age = startAge({
      now: () => Date.now(),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
      visible: () => document.visibilityState === 'visible',
      onOld: (at) => {
        setAsOf(at);
        if (at !== null) setWasOld(true);
      },
    });
    // The live line is open: a snapshot that failed is asked for again every
    // few seconds. While the line is down, opening it again loads one.
    let lineOpen = false;
    let again: ReturnType<typeof setTimeout> | undefined;
    // A demo that started over under this page has none of what the page
    // holds: boards, devices, a half-made change. It reloads to start fresh.
    let demoStarted: number | undefined;
    const load = async () => {
      clearTimeout(again);
      try {
        const res = await fetch('/api/snapshot', { redirect: 'manual' });
        // Patchboard never redirects this: a proxy sent it to its own sign-in.
        if (res.type === 'opaqueredirect') {
          if (!closed) setProxySignIn(true);
          throw new Error('redirected');
        }
        if (res.status === 401) {
          const body = (await res.json().catch(() => ({}))) as { auth?: 'password' | 'forward' | 'oidc'; removed?: boolean };
          // A 401 without Patchboard's answer is a proxy's own: a failed load, not a sign-in.
          if (!body.auth) {
            if (!closed) setProxySignIn(true);
            throw new Error('401');
          }
          // Signed out underneath an open page (a session ended, a password
          // changed): what it showed goes, and the page asks to sign in.
          if (!closed) {
            setAuth(body.removed ? 'removed' : body.auth);
            setSnap(null);
          }
          return;
        }
        if (!res.ok) throw new Error(String(res.status));
        const s = (await res.json()) as Snapshot;
        if (s.demoStarted && demoStarted && s.demoStarted !== demoStarted) return location.reload();
        demoStarted = s.demoStarted ?? demoStarted;
        if (!closed) {
          age.loaded();
          setMeant(s);
          setSnap(s);
          setFailed(false);
          setProxySignIn(false);
          setAuth(null);
        }
      } catch {
        if (!closed) {
          setFailed(true);
          if (lineOpen) again = setTimeout(() => void load(), 5000);
        }
      }
    };

    const take = (events: ServerEvent[]) =>
      setSnap((prev) => {
        const next = prev ? events.reduce(apply, prev) : prev;
        if (next) setMeant(next);
        return next;
      });
    // An e-ink screen flashes on every redraw: what changes is gathered and
    // drawn once a minute. Its own settings still apply at once.
    let held: ServerEvent[] = [];
    const flush = setInterval(() => {
      if (held.length) take(held.splice(0));
    }, EINK_MS);
    const live = startLive({
      open: () => new EventSource('/api/events'),
      // Before opening the line again: is the server there, and does it still let this page in?
      check: async () => {
        try {
          return await readSession(await fetch('/api/session', { redirect: 'manual', signal: AbortSignal.timeout(10_000) }));
        } catch {
          return 'down';
        }
      },
      // Resync on every (re)connect so nothing missed while offline lingers.
      onOpen: () => {
        lineOpen = true;
        // Held for an e-ink screen from the line before: the snapshot loading now is newer.
        held = [];
        setLive(true);
        setDropped(false);
        void load();
      },
      onHeard: () => age.heard(),
      onDown: () => {
        lineOpen = false;
        age.lost();
        // Held for an e-ink screen: older than the snapshot the next line loads, so dropped.
        held = [];
        clearTimeout(again);
        setLive(false);
        setDropped(true);
      },
      // The snapshot's 401 says which sign-in, and the page shows it.
      onAuth: () => void load(),
      // Signed out at the proxy: what the page showed goes, as with any sign-out.
      onProxy: () => {
        setProxySignIn(true);
        setFailed(true);
        setSnap(null);
      },
      onMessage: (data) => {
        const e = JSON.parse(data) as ServerEvent;
        // A mute answers a tap here, so it shows now, not at the next minute.
        if (einkOn() && e.type !== 'household' && e.type !== 'feedMutes') held.push(e);
        else take([...held.splice(0), e]);
      },
      now: () => Date.now(),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
      setInterval: (fn, ms) => setInterval(fn, ms),
      clearInterval: (t) => clearInterval(t as ReturnType<typeof setInterval>),
      random: () => Math.random(),
    });
    // Back online, or back to the front of a tablet that slept: check now.
    const nudge = () => live.nudge();
    const shown = () => {
      if (document.visibilityState !== 'visible') return;
      age.shown();
      live.nudge();
    };
    window.addEventListener('online', nudge);
    document.addEventListener('visibilitychange', shown);

    void load();
    return () => {
      closed = true;
      clearTimeout(again);
      clearInterval(flush);
      live.stop();
      age.stop();
      window.removeEventListener('online', nudge);
      document.removeEventListener('visibilitychange', shown);
    };
  }, []);

  // E-ink, from this device's household settings or its own Look.
  const look = useAppearance();
  const screen = snap?.household?.screen;
  useEffect(() => setEink(!!screen || look.eink, screen === 'eink-color' || (!screen && look.eink && look.einkColor)), [screen, look.eink, look.einkColor]);

  return <Ctx.Provider value={{ snap, live, dropped, asOf, wasOld, failed, proxySignIn, auth }}>{children}</Ctx.Provider>;
}

/**
 * A preview's own view of the snapshot: these sources in place of what the
 * server sends. The widget gallery uses it to show a widget with sample data
 * before its app is connected; nothing outside the preview sees them.
 */
export function WithSources({ sources, children }: { sources: Partial<Snapshot['sources']> | null | undefined; children: ReactNode }) {
  const store = useContext(Ctx);
  if (!store.snap || !sources || !Object.keys(sources).length) return <>{children}</>;
  return <Ctx.Provider value={{ ...store, snap: { ...store.snap, sources: { ...store.snap.sources, ...sources } } }}>{children}</Ctx.Provider>;
}

/** Settings, Alerts thresholds, with the defaults until the snapshot arrives. */
export function useLimits(): import('../../shared/types.ts').Limits {
  const { snap } = useStore();
  return snap?.limits ?? { poolWarnPct: 85, poolCritPct: 95, diskWarnC: 50, diskCritC: 58, ssdWarnC: 65, ssdCritC: 75 };
}

/** A meter's color for a fill percentage against the storage thresholds. */
export const storageLevel = (pct: number, l: import('../../shared/types.ts').Limits): 'ok' | 'warn' | 'crit' => (pct >= l.poolCritPct ? 'crit' : pct >= l.poolWarnPct ? 'warn' : 'ok');

export function useStore(): Store {
  return useContext(Ctx);
}

export function useSource<T>(id: SourceId): { state: SourceState<T> | undefined; data: T | null } {
  const { snap } = useContext(Ctx);
  const state = snap?.sources[id] as SourceState<T> | undefined;
  return { state, data: state?.data ?? null };
}

/** Re-render on an interval so relative times stay current. */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(Date.now());
  // An e-ink screen ticks once a minute at most.
  const every = useEink() ? Math.max(intervalMs, EINK_MS) : intervalMs;
  useEffect(() => {
    // A wall page swiped back into view (React's Activity pauses hidden pages)
    // starts from the time now, not the time it was hidden.
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(t);
  }, [every]);
  return now;
}
