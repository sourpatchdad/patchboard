// Text settings a widget can take: feeds, time zones, repositories, a search
// engine. Each one checks and cleans its own value, the same way on the
// server (saving a board) and in the browser (the settings drawer).

import { parseBangs } from './bangs.ts';
import { PICTURE_NAME, PICTURES_COUNT } from './pictures.ts';

export interface WidgetField {
  key: string;
  label: string;
  hint?: string;
  placeholder?: string;
  /** One entry per line. */
  multiline?: boolean;
  /** A fixed choice instead of free text: value and label. */
  choices?: [string, string][];
  /**
   * Tick boxes from what Patchboard already knows (the catalog's groups,
   * Frigate's cameras) instead of typing names. Stored one per line, like
   * `multiline`; nothing ticked means all of them.
   */
  pick?: 'groups' | 'cameras' | 'pictures' | 'album';
  /** Only asked when the widget's other settings give it something to do. */
  when?: (config: Record<string, string>) => boolean;
  /** The cleaned value, or null when it isn't usable. Empty input clears the setting. */
  check: (raw: string) => string | null;
  /** The entries `check` would drop, as typed. The form names them, and a widget isn't saved while it has one. */
  unusable?: (raw: string) => string[];
  /** As many entries as it keeps, where there can be too many. */
  most?: number;
  /** What stands between entries: a new line or a comma, unless it says otherwise. */
  split?: RegExp;
}

/** Every entry typed, however many there are. */
export const entriesOf = (raw: string, split = /[\n,]+/): string[] => raw.split(split).map((l) => l.trim()).filter(Boolean);

/** Entries past the most a field keeps. */
export const pastMost = (f: Pick<WidgetField, 'most' | 'split'>, raw: string): string[] => (f.most ? entriesOf(raw, f.split).slice(f.most) : []);

/** For a field with one value: that value, when it can't be used. */
const whole = (f: WidgetField, raw: string): string[] => (raw.trim() && f.check(raw) === null ? [raw.trim()] : []);
/** For a field with a list: each entry that would be dropped. */
const each = (f: WidgetField, raw: string): string[] => entriesOf(raw, f.split).filter((l) => f.check(l) === null);

const lines = (raw: string, max: number) =>
  raw
    .split(/[\n,]+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, max);

/** Camera names as Frigate spells them; blank shows every camera. */
export const camerasField: WidgetField = {
  key: 'cameras',
  label: 'Cameras',
  hint: 'Names as Frigate spells them, one per line. Leave empty for every camera.',
  placeholder: 'front_door',
  multiline: true,
  pick: 'cameras',
  check: (raw) => {
    const ok = lines(raw, 24).filter((c) => /^[\w-]{1,64}$/.test(c));
    return ok.length ? ok.join('\n') : null;
  },
};

/** App groups by name, as in Edit apps; blank shows every group. */
export const groupsField: WidgetField = {
  key: 'groups',
  label: 'Groups',
  hint: 'Tick the groups this board shows. None ticked shows them all.',
  multiline: true,
  pick: 'groups',
  check: (raw) => {
    const ok = lines(raw, 40).filter((g) => g.length <= 60);
    return ok.length ? ok.join('\n') : null;
  },
};

/** Apps as tiles: at most this many side by side. A narrow card or screen shows as many as it has room for. */
export const acrossField: WidgetField = {
  key: 'across',
  label: 'Apps in a row',
  choices: [['', 'As many as fit'], ...['2', '3', '4', '5', '6', '7', '8'].map((n): [string, string] => [n, n])],
  check: (raw) => (/^[2-8]$/.test(raw) ? raw : null),
};

/** Linkding: one tag, as Linkding spells it, with or without its #. Blank shows the latest. */
export const tagField: WidgetField = {
  key: 'tag',
  label: 'Tag',
  hint: 'Show the bookmarks with this Linkding tag. Leave empty for the latest.',
  placeholder: 'homelab',
  check: (raw) => {
    const tag = raw.trim().replace(/^#+/, '');
    return /^[^\s,#!]{1,64}$/.test(tag) ? tag : null;
  },
  unusable: (raw) => whole(tagField, raw),
};

/** Feed addresses: http or https, ten at most. */
export const feedsField: WidgetField = {
  key: 'feeds',
  label: 'Feeds',
  hint: 'RSS or Atom addresses, one per line. Up to ten.',
  placeholder: 'https://example.com/feed.xml',
  multiline: true,
  check: (raw) => {
    const ok = lines(raw, 10).filter((u) => /^https?:\/\/[^\s]{3,500}$/i.test(u));
    return ok.length ? ok.join('\n') : null;
  },
  most: 10,
  unusable: (raw) => each(feedsField, raw),
};

/** Whether this browser or server can tell the time there. Asking for the time in any other zone throws. */
function knownZone(zone: string): boolean {
  if (zone.length > 64 || !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(zone)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Places as typed or saved: "Mum=Europe/London", or "Asia/Tokyo", which goes
 * by its city. `zone` is null when it isn't one: half typed, misspelled, or
 * newer than the browser reading it.
 */
export function clockPlaces(raw: string): { line: string; label: string; zone: string | null }[] {
  return lines(raw, 8).map((line) => {
    const at = line.indexOf('=');
    const zone = line.slice(at + 1).trim();
    const label = at > 0 ? line.slice(0, at).trim() : '';
    return { line, label: label || zone.split('/').pop()!.replace(/_/g, ' '), zone: line.length <= 80 && knownZone(zone) ? zone : null };
  });
}

/** "Tokyo=Asia/Tokyo" or "Asia/Tokyo", eight at most; zones the browser and server both know. */
export const zonesField: WidgetField = {
  key: 'zones',
  label: 'Places',
  hint: 'One per line: a time zone such as Europe/London, or Name=Europe/London to label it.',
  placeholder: 'Mum=Europe/London',
  multiline: true,
  check: (raw) => {
    const ok = clockPlaces(raw).filter((p) => p.zone);
    return ok.length ? ok.map((p) => p.line).join('\n') : null;
  },
  unusable: (raw) => clockPlaces(raw).filter((p) => !p.zone).map((p) => p.line),
  most: 8,
};

/** GitHub repositories as owner/name, or their web address; twenty at most. */
export const reposField: WidgetField = {
  key: 'repos',
  label: 'Projects',
  hint: 'GitHub projects, one per line: owner/name or the project address.',
  placeholder: 'immich-app/immich',
  multiline: true,
  check: (raw) => {
    const ok = lines(raw, 20)
      .map((l) => l.replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '').replace(/\.git$/, ''))
      .filter((r) => /^[\w.-]{1,39}\/[\w.-]{1,100}$/.test(r));
    return ok.length ? [...new Set(ok)].join('\n') : null;
  },
  most: 20,
  unusable: (raw) => each(reposField, raw),
};

export const ENGINES: Record<string, { name: string; url: string }> = {
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s' },
  google: { name: 'Google', url: 'https://www.google.com/search?q=%s' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=%s' },
  kagi: { name: 'Kagi', url: 'https://kagi.com/search?q=%s' },
  startpage: { name: 'Startpage', url: 'https://www.startpage.com/do/search?q=%s' },
};

export const engineField: WidgetField = {
  key: 'engine',
  label: 'Search with',
  choices: [...Object.entries(ENGINES).map(([k, e]): [string, string] => [k, e.name]), ['custom', 'Another site']],
  check: (raw) => (raw in ENGINES || raw === 'custom' ? raw : null),
};

/** Another search site: an https address with %s where the words go. */
export const searchUrlField: WidgetField = {
  key: 'url',
  label: 'Search address',
  hint: 'For Another site: an https address with %s where your words go.',
  placeholder: 'https://search.example.com/?q=%s',
  check: (raw) => (/^https:\/\/[^\s]{3,300}$/i.test(raw.trim()) && raw.includes('%s') ? raw.trim() : null),
  unusable: (raw) => whole(searchUrlField, raw),
};

/** Your own search shortcuts: "yt=https://...%s", one per line. */
export const bangsField: WidgetField = {
  key: 'bangs',
  label: 'Shortcuts',
  hint: 'One per line, such as yt=https://www.youtube.com/results?search_query=%s. Type !yt and your words to use it.',
  placeholder: 'yt=https://www.youtube.com/results?search_query=%s',
  multiline: true,
  check: (raw) => {
    const ok = parseBangs(raw);
    return ok.length ? ok.map((b) => `${b.key}=${b.url}`).join('\n') : null;
  },
  most: 20,
  split: /\n+/,
  unusable: (raw) => each(bangsField, raw),
};

/** Where a search goes. */
export function searchUrl(cfg: Record<string, string> | undefined, words: string): string {
  const template = cfg?.engine === 'custom' && cfg.url ? cfg.url : (ENGINES[cfg?.engine ?? ''] ?? ENGINES.duckduckgo).url;
  return template.replace('%s', encodeURIComponent(words));
}

/**
 * Markets: one per line, with an optional label. Coins (BTC, bitcoin,
 * CAKE-COIN) come from CoinGecko, a pair of currencies (EUR/USD) from the
 * European Central Bank, and anything else (AAPL, ^GSPC, VTI) from Yahoo Finance.
 */
export const symbolsField: WidgetField = {
  key: 'symbols',
  label: 'What to follow',
  hint: 'One per line: a top 100 coin (BTC), a stock or fund (AAPL, VTI), an index (^GSPC) or two currencies (EUR/USD). If a stock has the same ticker as a coin, add -COIN for the coin: CAKE-COIN. Write S&P 500=^GSPC to name it.',
  placeholder: 'Bitcoin=BTC',
  multiline: true,
  check: (raw) => {
    const ok = raw
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 12)
      .map((l) => {
        const at = l.lastIndexOf('=');
        // "EURUSD=X" is a Yahoo symbol, not a label: only split where a label could be.
        const label = at > 0 && !/^[A-Z]{6}=X$/i.test(l) ? l.slice(0, at).trim().slice(0, 24) : '';
        const sym = (label ? l.slice(at + 1) : l).trim().toUpperCase();
        return /^[\^A-Z0-9.=/-]{1,20}$/.test(sym) ? (label ? `${label}=${sym}` : sym) : null;
      })
      .filter((l): l is string => !!l);
    return ok.length ? [...new Set(ok)].join('\n') : null;
  },
  most: 12,
  split: /\n+/,
  unusable: (raw) => each(symbolsField, raw),
};

/** Chores: one per line, a name and how often in days. The name alone just counts the days since. */
export function parseChores(raw: string | undefined): { name: string; every?: number }[] {
  return (raw ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 20)
    .map((l) => {
      const at = l.lastIndexOf('=');
      const every = at > 0 ? Number(l.slice(at + 1).trim()) : NaN;
      const name = (at > 0 && Number.isInteger(every) ? l.slice(0, at) : l).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40);
      return { name, every: Number.isInteger(every) && every >= 1 && every <= 365 ? every : undefined };
    })
    .filter((c, i, all) => c.name && all.findIndex((x) => x.name === c.name) === i);
}

export const choresField: WidgetField = {
  key: 'chores',
  label: 'Chores',
  hint: 'One per line, with how often in days: Water the plants=7. A name alone counts the days since it was last done.',
  placeholder: 'Water the plants=7',
  multiline: true,
  check: (raw) => {
    const list = parseChores(raw);
    return list.length ? list.map((c) => (c.every ? `${c.name}=${c.every}` : c.name)).join('\n') : null;
  },
  most: 20,
  split: /\n+/,
  // A name always counts; a number of days nobody could mean would be left off it.
  unusable: (raw) => entriesOf(raw, choresField.split).filter((l) => /=\s*-?\d+$/.test(l) && !parseChores(l)[0]?.every),
};

/** Countdowns: Name=2026-12-25 for a day, or Name=12-25 for the same day every year. */
export const eventsField: WidgetField = {
  key: 'events',
  label: 'Days to count to',
  hint: 'One per line: Name=2026-12-25, or Name=12-25 for the same day every year.',
  placeholder: 'Vacation=2027-03-14',
  multiline: true,
  check: (raw) => {
    const ok = raw
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 8)
      .map((l) => {
        const at = l.lastIndexOf('=');
        if (at < 1) return null;
        const name = l.slice(0, at).trim().slice(0, 32);
        const day = l.slice(at + 1).trim();
        const m = /^(?:(\d{4})-)?(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.exec(day);
        // A day that exists: no February 30th. A yearly one may be the 29th.
        const real = m && new Date(Number(m[1] ?? 2024), Number(m[2]) - 1, Number(m[3])).getDate() === Number(m[3]);
        return name && real ? `${name}=${day}` : null;
      })
      .filter((l): l is string => !!l);
    return ok.length ? ok.join('\n') : null;
  },
  most: 8,
  split: /\n+/,
  unusable: (raw) => each(eventsField, raw),
};

/** A page a Web page widget may show: http or https, with no name and password in it. */
export function frameUrl(raw: string): string | null {
  const text = raw.trim();
  if (text.length > 600) return null;
  try {
    const u = new URL(text);
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}

export const frameUrlField: WidgetField = {
  key: 'url',
  label: 'Address',
  hint: 'The page to show, starting with https:// or http://. Your own apps usually allow it; many public sites refuse to be shown inside another page.',
  placeholder: 'https://grafana.example.com/d/home?kiosk',
  check: frameUrl,
  unusable: (raw) => whole(frameUrlField, raw),
};

export const FRAME_HEIGHTS = ['short', 'medium', 'tall'] as const;

export const frameHeightField: WidgetField = {
  key: 'height',
  label: 'Height',
  choices: [
    ['medium', 'Medium'],
    ['short', 'Short'],
    ['tall', 'Tall'],
  ],
  check: (raw) => ((FRAME_HEIGHTS as readonly string[]).includes(raw) ? raw : null),
};

/** The Pictures widget: whose, and for Immich, which. Nothing set: the person's own. */
export const picturesFromField: WidgetField = {
  key: 'from',
  label: 'Show',
  choices: [
    ['', 'Your pictures'],
    ['favorites', 'Immich favorites'],
    ['thisday', 'Immich, this day in other years'],
    ['album', 'An Immich album'],
    ['library', 'Anything in Immich'],
  ],
  check: (raw) => (['favorites', 'thisday', 'album', 'library'].includes(raw) ? raw : null),
};

export const albumField: WidgetField = {
  key: 'album',
  label: 'Album',
  pick: 'album',
  when: (c) => c.from === 'album',
  check: (raw) => (/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(raw.trim()) ? raw.trim().toLowerCase() : null),
};

/** The ones ticked, by file. None ticked: all of them, later ones too. */
export const picturesField: WidgetField = {
  key: 'pictures',
  label: 'Pictures',
  hint: 'Tick the ones to show. None ticked shows them all.',
  multiline: true,
  pick: 'pictures',
  when: (c) => !c.from,
  check: (raw) => {
    const ok = [...new Set(lines(raw, PICTURES_COUNT).filter((f) => PICTURE_NAME.test(f)))];
    return ok.length ? ok.join('\n') : null;
  },
};

/** Minutes each stays up. `press`: until someone presses it. */
export const picturesEveryField: WidgetField = {
  key: 'every',
  label: 'Next picture',
  choices: [
    ['', 'Every 5 minutes'],
    ['1', 'Every minute'],
    ['60', 'Every hour'],
    ['1440', 'Every day'],
    ['press', 'Only when pressed'],
  ],
  check: (raw) => (['1', '60', '1440', 'press'].includes(raw) ? raw : null),
};

/** Backups: Healthchecks watches any job, so only the ones that say they are backups count unless told otherwise. */
export const whichChecksField: WidgetField = {
  key: 'checks',
  label: 'From Healthchecks',
  choices: [
    ['', 'Checks with backup in their name or tags'],
    ['all', 'Every check'],
  ],
  check: (raw) => (raw === 'all' ? raw : null),
};

/** Where the boards' Web page widgets load from: the only sites the page lets itself frame. */
export function frameOrigins(widgets: { type: string; config?: Record<string, string> }[]): string[] {
  const out = new Set<string>();
  for (const w of widgets) {
    const url = w.type === 'frame' && w.config?.url ? frameUrl(w.config.url) : null;
    if (url) out.add(new URL(url).origin);
  }
  return [...out].sort();
}

/**
 * Whether a site lets `dashboard` show `page` in a frame, from the two
 * headers that decide it. A frame-ancestors rule wins over X-Frame-Options,
 * as it does in a browser.
 */
export function framingAllowed(headers: { xfo?: string | null; csp?: string | null }, page: string, dashboard: string | undefined): boolean {
  const same = !!dashboard && new URL(page).origin === dashboard;
  // Several policies may arrive, joined by commas: every one that speaks has to agree.
  const rules = (headers.csp ?? '')
    .split(',')
    .map((policy) => policy.split(';').map((d) => d.trim().split(/\s+/)).find((d) => d[0]?.toLowerCase() === 'frame-ancestors'))
    .filter((d) => d !== undefined);
  if (rules.length) {
    const dash = dashboard ? new URL(dashboard) : undefined;
    const allows = (source: string): boolean => {
      const s = source.toLowerCase();
      if (s === '*') return true;
      if (s === "'self'") return same;
      if (!dash) return false;
      if (/^[a-z][a-z0-9+.-]*:$/.test(s)) return s === dash.protocol;
      const m = /^(?:([a-z][a-z0-9+.-]*):\/\/)?([^/:]+)(?::(\d+|\*))?/.exec(s);
      if (!m) return false;
      const [, scheme, host, port] = m;
      if (scheme && `${scheme}:` !== dash.protocol) return false;
      if (port && port !== '*' && port !== (dash.port || (dash.protocol === 'https:' ? '443' : '80'))) return false;
      return host.startsWith('*.') ? dash.hostname.endsWith(host.slice(1)) : host === dash.hostname;
    };
    return rules.every((d) => d.slice(1).some(allows));
  }
  const xfo = (headers.xfo ?? '').split(',')[0].trim().toLowerCase();
  if (xfo === 'deny') return false;
  if (xfo === 'sameorigin') return same;
  return true;
}
