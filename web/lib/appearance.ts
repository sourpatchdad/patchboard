// Appearance and preferences, per device. Saved in localStorage and applied
// as CSS variables and attributes on <html>. Both the dark and the light
// variables are saved, so the inline script in index.html can paint the right
// theme before any JavaScript bundle loads, even if the system switched
// between dark and light since the last visit. Keep KEY and VARS_KEY in step
// with that script.

import { useSyncExternalStore } from 'react';
import { einkOn, onEink } from './eink.ts';
import type { BoardLook } from '../../shared/board.ts';
import type { DeviceLook } from '../../shared/types.ts';
import { contrast, MEDIA_COLORS, type CustomColors, DEFAULT_CUSTOM, FONTS, type FontSet, mix, THEMES, type Tokens, tokensFrom } from './themes.ts';

export type Scheme = 'auto' | 'dark' | 'light';
export type IconMode = 'mono' | 'color';
export type HomeApps = 'tiles' | 'patchbay';
/** Which app icon this device installs and shows in its tab: follow the mode, or always one. */
export type AppIcon = 'auto' | 'dark' | 'light' | 'mono' | 'mono-dark';
export type Density = 'compact' | 'comfortable' | 'large';
export type TempUnit = 'f' | 'c' | 'both';
export type HomeSection = 'inbox' | 'feeds' | 'upcoming' | 'now' | 'changes' | 'recent';

export interface Appearance {
  theme: string;
  scheme: Scheme;
  /** A preset name, 'default' for the theme's own, or 'custom' for accentHex. */
  accent: string;
  accentHex: string;
  custom: CustomColors;
  icons: IconMode;
  /** Playback bars: a muted color for each service, or gray. */
  play: 'color' | 'gray';
  homeApps: HomeApps;
  appIcon: AppIcon;
  font: 'theme' | FontSet;
  density: Density;
  homeClockSize: 'hidden' | 'small' | 'medium' | 'large';
  homeStatusSize: 'hidden' | 'small' | 'medium' | 'large';
  homeWeather: 'hidden' | 'current' | 'summary' | 'hourly';
  homeServer: 'hidden' | 'summary' | 'full' | 'card';
  clock24: boolean;
  temp: TempUnit;
  hidden: HomeSection[];
  /** Single-key shortcuts (/, ?, g then a letter, j and k). Off for speech input, which can trigger them. */
  keys: boolean;
  /** The dashboard's name in the top bar; off leaves the bar to the pages. */
  showName: boolean;
  /** The pages in a phone's bottom bar, in order; empty for the usual four. */
  phoneTabs: string[];
  /** How dates and numbers are written, as a language tag; empty follows the browser. */
  locale: string;
  /** Prices in this currency; empty follows the region. */
  currency: string;
  /** An e-ink screen: black on white, no motion, redrawn once a minute. */
  eink: boolean;
  /** With eink: a color e-ink panel, which shows a few muted inks. */
  einkColor: boolean;
  /** The language on screen; empty follows the browser. */
  lang: string;
}

const KEY = 'pb-appearance';
const VARS_KEY = 'pb-vars';
const usesFahrenheit = typeof navigator !== 'undefined' && /^en-(US|LR|MM)$|^en$/.test(navigator.language || 'en-US');
// Most of the world writes 14:30; the United States and a few others write 2:30 PM.
const uses24h = (() => {
  try {
    return new Intl.DateTimeFormat(typeof navigator !== 'undefined' ? navigator.language : 'en-US', { hour: 'numeric' }).resolvedOptions().hourCycle?.startsWith('h2') ?? false;
  } catch {
    return false;
  }
})();

export const DEFAULTS: Appearance = {
  theme: 'graphite',
  scheme: 'auto',
  accent: 'default',
  accentHex: '#5fd0c5',
  custom: DEFAULT_CUSTOM,
  icons: 'color',
  play: 'color',
  homeApps: 'tiles',
  appIcon: 'dark',
  font: 'theme',
  density: 'comfortable',
  homeClockSize: 'small',
  homeStatusSize: 'medium',
  homeWeather: 'current',
  homeServer: 'card',
  clock24: uses24h,
  temp: usesFahrenheit ? 'f' : 'c',
  hidden: [],
  keys: true,
  showName: true,
  phoneTabs: [],
  locale: '',
  currency: '',
  eink: false,
  einkColor: false,
  lang: '',
};

export const ACCENTS: { id: string; name: string; dark: string; light: string }[] = [
  { id: 'blue', name: 'Blue', dark: '#6ea8fe', light: '#2461c5' },
  { id: 'teal', name: 'Teal', dark: '#5fd0c5', light: '#0d7068' },
  // No green, red or amber: those mean ok, down and warning everywhere.
  { id: 'violet', name: 'Violet', dark: '#a99bff', light: '#5b4bd1' },
  { id: 'mono', name: 'None (white)', dark: '#f2f2f2', light: '#111111' },
];

/** A change to the look. Custom colors can be named one at a time: the others stay as they are. */
export type Change = Omit<Partial<Appearance>, 'custom'> & { custom?: Partial<CustomColors> };
/** One change over another, or over a look. */
const over = <T extends Change>(a: T, b: Change): T => ({ ...a, ...b, ...(a.custom || b.custom ? { custom: { ...a.custom, ...b.custom } } : {}) });

const WAITING_KEY = 'pb-appearance-waiting';
/** How long until the shared look is asked for again: longer each time, for a page left on a sign-in screen. */
const ASK_MS = 5_000;
const ASK_MAX_MS = 60_000;

/**
 * Set while this browser has no look of its own and hasn't read the shared
 * one: what was changed here meanwhile, and whether that is to be shared. The
 * look on screen is then the defaults and must not be saved over the shared
 * one. Kept across page loads, null once the shared look has been read.
 */
let waiting: { patch: Change; push: boolean } | null = null;

/** A saved look over the defaults. The server card shows unless it was hidden. */
function withDefaults(saved: Change): Appearance {
  return { ...DEFAULTS, ...saved, homeServer: saved.homeServer === 'hidden' ? 'hidden' : 'card', custom: { ...DEFAULTS.custom, ...(saved.custom ?? {}) } };
}

function read(): Appearance {
  try {
    const raw = localStorage.getItem(KEY);
    const held = localStorage.getItem(WAITING_KEY);
    const look = withDefaults(JSON.parse(raw ?? '{}') as Partial<Appearance>);
    if (raw === null || held !== null) waiting = { patch: {}, push: false, ...(JSON.parse(held ?? '{}') as object) };
    return look;
  } catch {
    waiting = { patch: {}, push: false };
    return DEFAULTS;
  }
}

/** What the page shows: this screen's settings with the board's look over them. */
export interface Shown extends Appearance {
  /** The board's own headings. */
  heading?: FontSet;
  /** The board's header starts with the time and weather. */
  dayFirst?: boolean;
}

const BOARD_LOOK_KEY = 'pb-board-look';
/** The look of the board this page opens on, from its last visit, so its header isn't drawn twice. */
function lastLook(): BoardLook | null {
  try {
    const { at, look } = JSON.parse(localStorage.getItem(BOARD_LOOK_KEY) ?? '{}') as { at?: string; look?: BoardLook };
    return look && at === location.pathname ? look : null;
  } catch {
    return null;
  }
}

let current = read();
/** The look of the board on screen, over this browser's own. Never saved as this browser's. */
let boardLook: BoardLook | null = typeof location === 'undefined' ? null : lastLook();
let boardLookOwner = 0;
const listeners = new Set<() => void>();
const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null;

/** The token set for one scheme, with the accent choice applied. */
export function tokensFor(a: Appearance, scheme: 'dark' | 'light'): Tokens {
  let t: Tokens;
  if (a.theme === 'custom') t = tokensFrom(a.custom);
  else {
    const def = THEMES.find((x) => x.id === a.theme) ?? THEMES[0];
    t = { ...def[scheme] };
  }
  if (a.accent === 'custom') {
    // Keep a picked accent legible: darken it on light backgrounds if needed.
    t.accent = contrast(a.accentHex, t.bg) < 3 ? mix(a.accentHex, scheme === 'light' ? '#000000' : '#ffffff', 0.35) : a.accentHex;
  } else if (a.accent !== 'default') {
    const p = ACCENTS.find((x) => x.id === a.accent);
    if (p) t.accent = p[scheme];
  }
  return t;
}

function varsFor(a: Shown, scheme: 'dark' | 'light'): Record<string, string> {
  const t = tokensFor(a, scheme);
  const def = THEMES.find((x) => x.id === a.theme);
  const own = FONTS[a.font === 'theme' ? (def?.fonts ?? 'geist') : a.font];
  // A board can set the face of its headings and big figures. What's read stays in the screen's own.
  const { display, weight, tracking, clock } = a.heading ? FONTS[a.heading] : own;
  const fonts = { ...own, display, weight, tracking, clock };
  const v: Record<string, string> = {
    'color-scheme': scheme,
    '--bg': t.bg,
    '--raised': t.raised,
    '--surface': t.surface,
    '--line': t.line,
    '--line-soft': t.lineSoft,
    '--ink': t.ink,
    '--ink-2': t.ink2,
    '--ink-3': t.ink3,
    '--head': t.head,
    '--accent': t.accent,
    '--ok': t.ok,
    '--warn': t.warn,
    '--crit': t.crit,
    '--term-bg': t.termBg,
    '--f-display': fonts.display,
    '--f-body': fonts.body,
    '--f-mono': fonts.mono,
    '--display-weight': String(fonts.weight),
    '--display-tracking': fonts.tracking,
    '--clock-weight': String(fonts.clock),
  };
  for (const [name, colors] of Object.entries(MEDIA_COLORS)) v[`--media-${name}`] = a.play === 'gray' ? t.ink2 : colors[scheme];
  return v;
}

function resolvedScheme(a: Appearance): 'dark' | 'light' {
  if (a.theme === 'custom') return contrast(a.custom.bg, '#000000') > contrast(a.custom.bg, '#ffffff') ? 'light' : 'dark';
  return a.scheme === 'auto' ? (media?.matches ? 'light' : 'dark') : a.scheme;
}

/** A board's density waits for a wide screen: on a phone the size of things is the person's own. */
const roomy = typeof matchMedia === 'function' ? matchMedia('(min-width: 761px)') : null;

/** What the page shows: this browser's look, with the board's over it. */
function shown(a: Appearance = current): Shown {
  const b = boardLook;
  if (!b) return a;
  const theme = b.theme && THEMES.some((t) => t.id === b.theme) ? b.theme : undefined;
  const preset = b.accent && ACCENTS.some((x) => x.id === b.accent);
  return {
    ...a,
    ...(theme ? { theme } : {}),
    // A custom theme decides dark or light by its background: a board's mode needs a built-in one.
    ...(b.scheme ? { scheme: b.scheme, ...(!theme && a.theme === 'custom' ? { theme: THEMES[0].id } : {}) } : {}),
    ...(b.accent ? (preset ? { accent: b.accent } : { accent: 'custom', accentHex: b.accent }) : {}),
    ...(b.heading && b.heading in FONTS ? { heading: b.heading as FontSet } : {}),
    // Someone who asked for Large needs it on every board.
    ...(b.density && a.density !== 'large' && roomy?.matches ? { density: b.density } : {}),
    ...(b.play ? { play: b.play } : {}),
    ...(b.header?.status ? { homeStatusSize: b.header.status } : {}),
    ...(b.header?.server ? { homeServer: b.header.server } : {}),
    ...(b.header?.clock ? { homeClockSize: b.header.clock } : {}),
    ...(b.header?.weather ? { homeWeather: b.header.weather } : {}),
    ...(b.lead === 'day' ? { dayFirst: true } : {}),
  };
}

/**
 * Show a board's look until the returned function is called. The last board
 * to ask wins, and only it can hand the look back, so a wall device hiding
 * one page as it shows the next never ends up on the wrong one.
 */
export function holdBoardLook(look: BoardLook | null | undefined): () => void {
  const me = ++boardLookOwner;
  const next = look && Object.keys(look).length ? look : null;
  if (JSON.stringify(next) !== JSON.stringify(boardLook)) {
    boardLook = next;
    apply(current);
    tell();
  }
  try {
    if (next) localStorage.setItem(BOARD_LOOK_KEY, JSON.stringify({ at: location.pathname, look: next }));
    else if (localStorage.getItem(BOARD_LOOK_KEY)) localStorage.removeItem(BOARD_LOOK_KEY);
  } catch {
    // Private mode: the header is drawn again once the board loads.
  }
  return () => {
    if (boardLookOwner !== me || !boardLook) return;
    boardLook = null;
    apply(current);
    tell();
  };
}

/** Nothing took over the look of this page's last visit: the board is gone, or never loaded. */
export function dropLastLook(): void {
  if (boardLookOwner === 0) holdBoardLook(null);
}

const tell = () => {
  for (const fn of listeners) fn();
};

/** The look on screen, the board's included. Settings read `useAppearance` instead: what this screen has of its own. */
export const useShown = (): Shown => useSyncExternalStore(listen, () => onScreen);
export const getShown = (): Shown => onScreen;
const listen = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
let onScreen: Shown = current;

function apply(base: Appearance): void {
  const a = shown(base);
  onScreen = a;
  const r = document.documentElement;
  const sized = r.dataset.density !== undefined && r.dataset.density !== a.density;
  const scheme = resolvedScheme(a);
  const vars = { dark: varsFor(a, 'dark'), light: varsFor(a, 'light') };
  for (const [k, v] of Object.entries(vars[scheme])) r.style.setProperty(k, v);
  const def = THEMES.find((x) => x.id === a.theme);
  r.dataset.theme = a.theme === 'custom' ? 'custom' : (def?.id ?? 'graphite');
  r.dataset.scheme = scheme;
  r.dataset.icons = a.icons;
  r.dataset.density = a.density;
  r.dataset.play = a.play;
  // A wall works out its own scale from this (views/Home.tsx).
  if (sized) window.dispatchEvent(new Event('resize'));
  r.dataset.name = a.showName ? 'on' : 'off';
  // "None (white)" takes the color off links, so they keep an underline instead.
  if (a.accent === 'mono') r.dataset.accent = 'mono';
  else delete r.dataset.accent;
  try {
    // eink: so the first paint, before the bundle, picks the black-and-white icon and a white status bar.
    localStorage.setItem(VARS_KEY, JSON.stringify({ ...vars, scheme: a.theme === 'custom' ? scheme : a.scheme, appIcon: a.appIcon, eink: a.eink || einkOn(), attrs: { theme: r.dataset.theme, icons: a.icons, density: a.density, name: a.showName ? 'on' : 'off' } }));
  } catch {
    // Private mode: fine, the defaults paint first and this applies a moment later.
  }
  // E-ink paints the page white whatever the theme, so the phone's bars and the icon follow.
  const eink = a.eink || einkOn();
  for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) m.content = eink ? '#ffffff' : vars[scheme]['--bg'];
  // An installed iPhone app's status bar: dark text on white for light and e-ink, white text otherwise.
  const bar = document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (bar) bar.content = eink || scheme === 'light' ? 'default' : 'black';
  applyIcon(a.appIcon, scheme, eink);
}

// A wall device set to e-ink from Settings, Devices turns it on after load: follow it.
onEink(() => apply(current));

/**
 * Point the tab icon, the home-screen icon and the install manifest at the
 * chosen variant. Browsers read these links when you add Patchboard to a home
 * screen or install it, so the choice here is what gets installed. The same
 * logic runs in index.html before the bundle loads.
 */
export function iconFiles(choice: AppIcon, scheme: 'dark' | 'light', eink = false) {
  // Black and white, picked or from E-ink. E-ink turns the pick into its
  // black-and-white twin: Dark is white on black, Light black on white.
  // Match the mode asks the phone, which can be wrong: iOS can darken the
  // home screen while the phone itself stays light.
  const m = choice === 'mono' || choice === 'mono-dark' ? choice : eink ? (choice === 'light' || (choice === 'auto' && scheme === 'light') ? 'mono' : 'mono-dark') : null;
  if (m) return { favicon: `/favicon-${m}.png`, touch: `/icon-${m}-180.png`, manifest: `/manifest-${m}.webmanifest` };
  const fixed = choice === 'dark' || choice === 'light';
  const v = fixed ? choice : scheme;
  return {
    // The tab icon has no tile, so its ink follows the browser's own bar,
    // not the app's mode: dark ink on a light browser.
    favicon: media?.matches ? '/favicon-light.png' : '/favicon.png',
    touch: v === 'light' ? '/icon-light-180.png' : '/icon-180.png',
    manifest: v === 'light' ? '/manifest-light.webmanifest' : '/manifest.webmanifest',
  };
}

/**
 * The server's state adds a severity dot to the static tab icon.
 * When all is quiet the tab shows the plain icon file.
 */
let status: { level: 'critical' | 'warn' | null; count: number } = { level: null, count: 0 };
let appName = 'Patchboard';
let pageName = '';

const showTitle = () => {
  if (typeof document === 'undefined') return;
  const name = pageName ? `${pageName} - ${appName}` : appName;
  document.title = status.count ? `(${status.count}) ${name}` : name;
};

/** The page in the tab title, "Stacks - HomeNAS"; empty on Home. */
export function setPageName(name: string): void {
  pageName = name;
  showTitle();
}

/** The name in the tab, set in Settings, Look. */
export function setAppName(name: string): void {
  appName = name;
  showTitle();
}

export function setStatus(level: 'critical' | 'warn' | null, count: number): void {
  if (level === status.level && count === status.count) return;
  status = { level, count };
  applyIcon(current.appIcon, resolvedScheme(shown()), current.eink || einkOn());
  showTitle();
  // An installed app shows the count on its icon where the platform allows it.
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  try {
    if (count && nav.setAppBadge) void nav.setAppBadge(count).catch(() => {});
    else if (!count && nav.clearAppBadge) void nav.clearAppBadge().catch(() => {});
  } catch {
    /* not supported here */
  }
}

let drawn = 0;

/** The existing brand mark with a severity dot, as a data URL. */
async function statusIcon(level: 'critical' | 'warn', src = '/favicon.png'): Promise<string> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (!g) throw new Error('no canvas');
  g.drawImage(img, 0, 0, 64, 64);
  g.beginPath();
  // Under the bowl, where the mark is empty: over its top corner the dot would bite into the P.
  g.arc(51, 53, 10, 0, Math.PI * 2);
  const styles = getComputedStyle(document.documentElement);
  g.fillStyle = styles.getPropertyValue(level === 'critical' ? '--crit' : '--warn').trim() || (level === 'critical' ? '#ef5b4c' : '#f0a43a');
  g.fill();
  return c.toDataURL('image/png');
}

/** An uploaded app icon's version, so a new upload replaces the old one in the tab at once. */
let iconVersion = '';
export function setIconVersion(v: string | undefined): void {
  if ((v ?? '') === iconVersion) return;
  iconVersion = v ?? '';
  applyIcon(current.appIcon, resolvedScheme(shown()), current.eink || einkOn());
}

function applyIcon(choice: AppIcon, scheme: 'dark' | 'light', eink = false): void {
  const f = iconFiles(choice, scheme, eink);
  if (iconVersion) for (const k of ['favicon', 'touch'] as const) f[k] += `?v=${iconVersion}`;
  const set = (sel: string, href: string) => {
    const el = document.querySelector<HTMLLinkElement>(sel);
    if (el && el.getAttribute('href') !== href) el.setAttribute('href', href);
  };
  set('link[rel="apple-touch-icon"]', f.touch);
  set('link[rel="manifest"]', f.manifest);
  const turn = ++drawn;
  const level = status.level;
  if (!level) {
    set('link[rel="icon"]', f.favicon);
    return;
  }
  statusIcon(level, f.favicon)
    .then((url) => turn === drawn && set('link[rel="icon"]', url))
    .catch(() => turn === drawn && set('link[rel="icon"]', f.favicon));
}

media?.addEventListener('change', () => {
  applyIcon(current.appIcon, resolvedScheme(shown()), current.eink || einkOn());
  if (shown().scheme === 'auto') apply(current);
});

roomy?.addEventListener('change', () => {
  if (!boardLook?.density) return;
  apply(current);
  tell();
});

let pushTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * What kind of screen this is belongs to this device alone: an e-ink reader
 * set to e-ink must not turn every new browser into one.
 */
function shared(a: Change): Change {
  const { eink: _eink, einkColor: _einkColor, ...rest } = a;
  return rest;
}

/** Save the look on the server too, so a new browser or home-screen app starts from it. */
function pushToServer(): void {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    // Not over a look nobody here has read: read it first, and the change is sent with it.
    if (waiting) return void readShared();
    void fetch('/api/appearance', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-patchboard': 'action' }, body: JSON.stringify(shared(current)) }).catch(() => {});
  }, 800);
}

export function setAppearance(patch: Change, o: { push?: boolean } = {}): void {
  current = over(current, patch);
  if (waiting) waiting = { patch: over(waiting.patch, patch), push: waiting.push || o.push !== false };
  if (o.push !== false) pushToServer();
  keep();
}

/**
 * A household device takes the look set for it in Settings, and never shares
 * it. Before the shared look is read, all of it counts as changed here, so it
 * wins where it matches the defaults too. True when the language changed.
 */
export function followLook(look: DeviceLook): boolean {
  const changed = Object.fromEntries(Object.entries(look).filter(([k, v]) => current[k as keyof DeviceLook] !== v));
  if (waiting || Object.keys(changed).length) setAppearance(waiting ? look : changed, { push: false });
  return 'lang' in changed;
}

/** Keep the look in this browser and show it. */
function keep(): void {
  try {
    if (waiting) localStorage.setItem(WAITING_KEY, JSON.stringify(waiting));
    else localStorage.removeItem(WAITING_KEY);
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Private mode: the choice lasts for this visit only.
  }
  apply(current);
  tell();
}

let askTimer: ReturnType<typeof setTimeout> | undefined;
let askIn = ASK_MS;

/**
 * Read the look saved on the server and lay what was changed here over it.
 * No answer, an error or a proxy's page is not "nothing saved": it asks again.
 */
async function readShared(): Promise<void> {
  clearTimeout(askTimer);
  try {
    const res = await fetch('/api/appearance', { signal: AbortSignal.timeout(20_000) });
    const body = (await res.json()) as { appearance?: Partial<Appearance> | null } | null;
    const saved = body?.appearance;
    if (!res.ok || saved === undefined || typeof saved !== 'object' || Array.isArray(saved)) throw new Error(`HTTP ${res.status}`);
    if (!waiting) return;
    let { patch, push } = waiting;
    let base = saved && shared(saved);
    try {
      const held = localStorage.getItem(WAITING_KEY);
      const own = localStorage.getItem(KEY);
      if (held !== null) {
        // What another tab here changed while it waited too.
        const other = JSON.parse(held) as { patch: Change; push: boolean };
        patch = over(other.patch, patch);
        push ||= other.push;
      } else if (own !== null) {
        // Another tab here has read it: this browser has its own look now.
        const look = JSON.parse(own) as Change | null;
        if (look && typeof look === 'object') base = look;
      }
    } catch {
      // Private mode, or a damaged copy: the shared look alone.
    }
    waiting = null;
    // Nothing saved anywhere and nothing changed here: still the defaults, and still no look of its own.
    if (!base && !Object.keys(patch).length) return;
    // The look, not the screen type: an e-ink look saved before stays on its device.
    current = withDefaults(over(base ?? {}, patch));
    keep();
    if (push) pushToServer();
  } catch {
    if (!waiting) return;
    clearTimeout(askTimer);
    askTimer = setTimeout(() => void readShared(), askIn);
    askIn = Math.min(askIn * 2, ASK_MAX_MS);
  }
}

export function resetAppearance(): void {
  setAppearance({ ...DEFAULTS });
}

/** Settings as a short JSON string, to carry to another device. */
export function exportAppearance(): string {
  return JSON.stringify(current);
}

export function importAppearance(text: string): boolean {
  try {
    const parsed = JSON.parse(text) as Partial<Appearance>;
    if (typeof parsed !== 'object' || !parsed) return false;
    setAppearance(withDefaults(parsed));
    return true;
  } catch {
    return false;
  }
}

export function useAppearance(): Appearance {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => current,
  );
}

/** Calls `fn` after every change to the look. */
export function onAppearance(fn: () => void): void {
  listeners.add(fn);
}

/** Draw again with the same look: the words arrived. */
export function redraw(): void {
  current = { ...current };
  onScreen = shown();
  tell();
}

export function getAppearance(): Appearance {
  return current;
}

/** Called once at startup; the inline script already painted, this makes it exact. */
export function initAppearance(): void {
  apply(current);
  // Nothing saved here yet: start from the last look saved on any device.
  if (waiting) void readShared();
}

export { THEMES };
