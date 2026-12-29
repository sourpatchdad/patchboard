// Read a Homepage (gethomepage.dev) setup into Patchboard: services.yaml, and
// bookmarks.yaml, settings.yaml and widgets.yaml if there are any. Names,
// links, icons, descriptions, containers, groups and their order come along,
// and each tab can become a board.
//
// Everything that is in the files and doesn't come is in the report, with why.
// The report holds names of groups, apps, settings and widget types, and never
// a value: those files hold API keys and passwords, so a key is never shown,
// logged or kept, and neither is a piece of the file in an error.

import { parseDocument } from 'yaml';
import { type Board, cleanBoardName, MAX_BOARDS } from '../shared/board.ts';
import type { ImportNote, NoteCode } from '../shared/homepage.ts';
import { INTEGRATIONS } from '../shared/integrations.ts';
import { adoptYaml, type AppOrder, okIcon } from '../shared/order.ts';
import type { Bookmark, Catalog, Service } from '../shared/types.ts';

type Entry = Record<string, unknown>;

/** Homepage widget types whose Patchboard integration has another id. */
const ALIAS: Record<string, string> = {
  qbittorrent: 'qbit',
  paperlessngx: 'paperless',
  diskstation: 'synology',
  jellyseerr: 'overseerr',
  seerr: 'overseerr',
  forgejo: 'gitea',
  ical: 'calendar',
  proxmoxbackupserver: 'pbs',
  peanut: 'nut',
  unifi_console: 'unifi',
};

export interface HomepageFiles {
  services: string;
  bookmarks?: string;
  settings?: string;
  widgets?: string;
}

export interface HomepageTab {
  name: string;
  /** Its groups, in order, the ones without a tab included: Homepage shows those on every tab. */
  groups: string[];
  /** A group of bookmarks is on it. */
  links: boolean;
  /** How many apps stand side by side, when its groups say. */
  across?: number;
}

export interface HomepageImport {
  catalog: Catalog;
  tabs: HomepageTab[];
  /** The page's title, for the server's name. */
  title?: string;
  /** Integrations the widget blocks point at, by Patchboard id. */
  integrations: string[];
  notes: ImportNote[];
}

/** What was found on the way that the person should hear about, one note for each kind. */
class Notes {
  private by = new Map<NoteCode, Set<string>>();
  private counts = new Map<string, number>();
  add(code: NoteCode, ...names: string[]): void {
    const set = this.by.get(code) ?? new Set();
    for (const n of names) set.add(n.slice(0, 120));
    this.by.set(code, set);
  }
  /** Entries in a file that aren't written the way Homepage writes them. */
  odd(file: string): void {
    this.counts.set(file, (this.counts.get(file) ?? 0) + 1);
  }
  list(): ImportNote[] {
    return [...[...this.by].map(([code, names]) => ({ code, names: [...names] })), ...[...this.counts].map(([file, n]) => ({ code: 'odd' as const, names: [file], n }))];
  }
}

const isMap = (v: unknown): v is Entry => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : undefined);

/**
 * One file, read. The parser's own messages and warnings quote the file, so
 * only the place of a mistake is said, and nothing is printed.
 */
function read(text: string, file: string): unknown {
  let at: { line: number; col: number } | undefined;
  try {
    const doc = parseDocument(text, { logLevel: 'error' });
    if (!doc.errors.length) return doc.toJS({ maxAliasCount: 50 }) ?? undefined;
    at = doc.errors[0].linePos?.[0];
  } catch {
    // An alias that leads nowhere, or one that repeats itself without end.
  }
  throw new Error(`${file} isn't valid YAML${at ? `: look near line ${at.line}, column ${at.col}` : ''}.`);
}

/** An http or https address without a name and password in it, or null. */
function address(raw: string): { url: string; stripped: boolean } | null {
  if (raw.length > 500) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (!u.username && !u.password) return { url: raw, stripped: false };
    u.username = '';
    u.password = '';
    return { url: u.href, stripped: true };
  } catch {
    return null;
  }
}

/**
 * An icon as Patchboard draws it. Homepage's sets are told apart by a prefix:
 * sh- is selfh.st, whose names Patchboard looks up too; si- is Simple Icons,
 * where most apps have the same name; mdi- draws things, not apps. /icons/ is
 * a file on Homepage's own disk.
 */
function icon(raw: string): string | null {
  let name = raw;
  if (/^(sh|si)-/.test(raw)) name = raw.slice(3).replace(/-#[0-9a-f]{3,8}$/i, '');
  else if (/^mdi-/.test(raw) || raw.startsWith('/')) return null;
  if (/^https?:/i.test(name)) {
    const a = address(name);
    return a && okIcon(a.url) ? a.url : null;
  }
  return okIcon(name) ? name : null;
}

const CONTAINER = /^[\w.-]{1,128}$/;
/** What a service entry may hold that comes along, or is spoken of by itself. */
const TAKEN = new Set(['href', 'icon', 'description', 'container', 'server', 'siteMonitor', 'ping', 'widget', 'widgets', 'weight']);
const CLUSTER = new Set(['app', 'namespace', 'podSelector', 'external', 'proxmoxNode', 'proxmoxVMID', 'proxmoxType']);
const LAYOUT = new Set(['tab', 'columns', 'style', 'header', 'icon', 'iconStyle', 'iconsOnly', 'initiallyCollapsed', 'useEqualHeights']);

/** A group's name. The Apps widget keeps the groups it shows by name, one a line, commas between them read as two. */
function groupName(raw: string, notes: Notes): string {
  const name = raw.replace(/\s*[,\n]\s*/g, ' ').trim().slice(0, 60).trim() || 'Apps';
  if (name !== raw.trim()) notes.add('cut', name);
  return name;
}

interface Placed {
  name: string;
  /** Homepage's names from the outside in, to find it in the layout. */
  path: string[];
  services: Service[];
}

function readServices(raw: unknown, notes: Notes, types: Set<string>): Placed[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new Error('services.yaml should be a list of groups, the way Homepage writes it.');
  const groups: Placed[] = [];
  const walk = (key: string, entries: unknown[], outer: string[]) => {
    const path = [...outer, key];
    let name = groupName(key, notes);
    // The same name twice at the top is one group, as it is in Homepage. A group inside another is its own.
    if (outer.length && groups.some((g) => g.name === name)) name = groupName(`${outer.at(-1)} ${key}`, notes);
    let group = groups.find((g) => g.name === name);
    if (!group) groups.push((group = { name, path, services: [] }));
    if (outer.length) notes.add('lifted', name);
    const found: { s: Service; weight: number }[] = [];
    const inner: [string, unknown[]][] = [];
    for (const [i, entry] of entries.entries()) {
      if (!isMap(entry)) {
        notes.odd('services.yaml');
        continue;
      }
      for (const [app, value] of Object.entries(entry)) {
        if (Array.isArray(value)) inner.push([app, value]);
        else if (!app.trim() || (value != null && !isMap(value))) notes.odd('services.yaml');
        else found.push({ s: service(app, value ?? {}, notes, types), weight: weight(value?.weight) ?? (i + 1) * 100 });
      }
    }
    group.services.push(...found.sort((a, b) => a.weight - b.weight).map((f) => f.s));
    for (const [k, v] of inner) walk(k, v, path);
    if (!entries.length) notes.add('empty', name);
  };
  for (const group of raw) {
    if (!isMap(group)) {
      notes.odd('services.yaml');
      continue;
    }
    for (const [name, entries] of Object.entries(group)) {
      if (Array.isArray(entries)) walk(name, entries, []);
      else if (entries == null) notes.add('empty', name);
      else notes.odd('services.yaml');
    }
  }
  return groups.filter((g) => g.services.length);
}

const weight = (v: unknown): number | undefined => {
  if (v == null) return undefined;
  const n = Number.parseInt(String(v), 10);
  return Number.isFinite(n) ? n : 0;
};

function service(key: string, svc: Entry, notes: Notes, types: Set<string>): Service {
  const name = key.trim().slice(0, 120).trim();
  if (name !== key.trim()) notes.add('cut', name);
  const s: Service = { name };
  const link = (v: unknown): string | undefined => {
    const text = str(v);
    if (!text) return undefined;
    const a = address(text);
    if (!a) notes.add('link', name);
    else if (a.stripped) notes.add('credentials', name);
    return a?.url;
  };
  const href = svc.href == null ? undefined : link(svc.href);
  if (href) s.href = href;
  if (svc.href != null && !str(svc.href)) notes.add('link', name);
  const drawn = str(svc.icon);
  if (drawn) {
    const i = icon(drawn);
    if (i) s.icon = i;
    else notes.add('icon', name);
  }
  const about = str(svc.description);
  if (about) {
    s.description = about.slice(0, 200);
    if (about.length > 200) notes.add('cut', name);
  }
  const container = str(svc.container);
  if (container && CONTAINER.test(container)) s.container = container;
  else if (container) notes.add('container', name);
  if (str(svc.server)) notes.add('server', str(svc.server)!);
  if (svc.siteMonitor != null) {
    const check = link(svc.siteMonitor);
    // The same address is what Patchboard checks anyway.
    if (check) s.check = check === s.href ? true : check;
  }
  if (svc.ping != null) notes.add('ping', name);
  for (const w of [svc.widget, ...(Array.isArray(svc.widgets) ? svc.widgets : [])]) {
    if (!isMap(w)) continue;
    const type = str(w.type)?.toLowerCase();
    if (type && /^[a-z0-9_-]{1,40}$/.test(type)) types.add(type);
  }
  for (const k of Object.keys(svc)) if (!TAKEN.has(k)) notes.add(CLUSTER.has(k) ? 'cluster' : 'option', CLUSTER.has(k) ? name : k);
  return s;
}

function readBookmarks(raw: unknown, notes: Notes): { groups: string[]; dock: Bookmark[] } {
  const groups: string[] = [];
  const dock: Bookmark[] = [];
  if (raw === undefined) return { groups, dock };
  if (!Array.isArray(raw)) throw new Error('bookmarks.yaml should be a list of groups, the way Homepage writes it.');
  for (const group of raw) {
    if (!isMap(group)) {
      notes.odd('bookmarks.yaml');
      continue;
    }
    for (const [name, entries] of Object.entries(group)) {
      if (!Array.isArray(entries)) {
        if (entries == null) notes.add('empty', name);
        else notes.odd('bookmarks.yaml');
        continue;
      }
      groups.push(name);
      for (const entry of entries) {
        if (!isMap(entry)) {
          notes.odd('bookmarks.yaml');
          continue;
        }
        for (const [key, value] of Object.entries(entry)) {
          // Homepage writes a list of one, and reads several maps in it as one.
          const bm: Entry = Array.isArray(value) ? Object.assign({}, ...value.filter(isMap)) : isMap(value) ? value : {};
          const title = key.trim().slice(0, 120).trim();
          const a = str(bm.href) ? address(str(bm.href)!) : null;
          if (!title) {
            notes.odd('bookmarks.yaml');
            continue;
          }
          if (!a) {
            notes.add('nolink', title);
            continue;
          }
          if (a.stripped) notes.add('credentials', title);
          if (dock.some((b) => b.name === title && b.href === a.url)) continue;
          const b: Bookmark = { name: free(title, name, (n) => dock.some((x) => x.name === n), notes), href: a.url };
          if (str(bm.icon)) {
            const i = icon(str(bm.icon)!);
            if (i) b.icon = i;
            else notes.add('icon', b.name);
          }
          for (const k of Object.keys(bm)) if (k !== 'href' && k !== 'icon') notes.add('option', k);
          dock.push(b);
        }
      }
    }
  }
  if (groups.length > 1) notes.add('linkgroups', ...groups);
  return { groups, dock };
}

/** A name nothing else has: its group's name in brackets, then a number. Patchboard tells apps apart by name; Homepage doesn't. */
function free(name: string, group: string, taken: (n: string) => boolean, notes: Notes): string {
  if (!taken(name)) return name;
  const base = `${name.slice(0, 60)} (${group.slice(0, 40)})`;
  let out = base;
  for (let n = 2; taken(out); n++) out = `${base} ${n}`;
  notes.add('renamed', out);
  return out;
}

interface LayoutGroup {
  name: string;
  path: string[];
  tab?: string;
  columns?: number;
}

/** settings.yaml's layout, a map or a list of maps, groups inside groups after the one that holds them. */
function readLayout(raw: unknown, notes: Notes): LayoutGroup[] {
  const out: LayoutGroup[] = [];
  const walk = (map: Entry, outer: string[], tab?: string) => {
    for (const [name, value] of Object.entries(map)) {
      const own = isMap(value) ? value : {};
      const at = str(own.tab) ?? tab;
      const columns = Number(own.columns);
      out.push({ name, path: [...outer, name], tab: at, ...(Number.isInteger(columns) && columns > 0 ? { columns } : {}) });
      const inside: Entry = {};
      for (const [k, v] of Object.entries(own)) {
        if (isMap(v) && !LAYOUT.has(k)) inside[k] = v;
        else if (k !== 'tab' && k !== 'columns') notes.add('layout', k);
      }
      walk(inside, [...outer, name], at);
    }
  };
  if (Array.isArray(raw)) for (const one of raw) isMap(one) ? walk(one, []) : notes.odd('settings.yaml');
  else if (isMap(raw)) walk(raw, []);
  else if (raw != null) notes.odd('settings.yaml');
  return out;
}

export function fromHomepage(files: HomepageFiles | string, bookmarksYaml = ''): HomepageImport {
  const f = typeof files === 'string' ? { services: files, bookmarks: bookmarksYaml } : files;
  const notes = new Notes();
  const types = new Set<string>();
  const groups = readServices(read(f.services, 'services.yaml'), notes, types);
  const links = readBookmarks(read(f.bookmarks ?? '', 'bookmarks.yaml'), notes);
  const settings = read(f.settings ?? '', 'settings.yaml') ?? {};
  if (!isMap(settings)) throw new Error('settings.yaml should be a map of settings, the way Homepage writes it.');
  const layout = readLayout(settings.layout, notes);

  // The layout's order first, then the rest as the file has them. A group is found by its place, then by its name alone.
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  const spotOf = (g: Placed) => layout.findIndex((l) => same(l.path, g.path));
  const where = new Map(groups.map((g) => [g, spotOf(g) < 0 ? layout.findIndex((l) => l.name === g.path.at(-1)) : spotOf(g)]));
  const at = (g: Placed): number => where.get(g)!;
  // One inside another that the layout doesn't name stays behind the group that held it.
  const rank = (g: Placed): number => {
    if (at(g) >= 0) return at(g);
    const holder = g.path.length > 1 ? layout.findIndex((l) => l.name === g.path[0]) : -1;
    return holder >= 0 ? holder + 0.5 : layout.length;
  };
  const ordered = groups.map((g, i) => ({ g, i })).sort((a, b) => rank(a.g) - rank(b.g) || a.i - b.i).map((x) => x.g);
  const used = new Set([...where.values()].filter((i) => i >= 0));
  const absent = layout.filter((l, i) => !used.has(i) && !links.groups.includes(l.name) && !groups.some((g) => g.path[0] === l.path[0]));
  if (absent.length) notes.add('absent', ...absent.map((l) => l.name));

  // Names are what tells apps apart here, so a second one of the same name gets its group's.
  const seen = new Set<string>();
  for (const g of ordered)
    for (const s of g.services) {
      s.name = free(s.name, g.name, (n) => seen.has(n), notes);
      seen.add(s.name);
    }

  const tabOf = (g: Placed): string | undefined => layout[at(g)]?.tab ?? (g.path.length > 1 ? layout.find((l) => l.name === g.path[0])?.tab : undefined);
  const tabs: HomepageTab[] = [];
  for (const name of new Set(layout.flatMap((l) => l.tab ?? []))) {
    const on = ordered.filter((g) => (tabOf(g) ?? name) === name);
    const counts = [...new Set(on.flatMap((g) => layout[at(g)]?.columns ?? []))];
    // The Apps widget has one number for all its groups: the most common, and the report says so.
    const most = counts.sort((a, b) => on.filter((g) => layout[at(g)]?.columns === b).length - on.filter((g) => layout[at(g)]?.columns === a).length)[0];
    if (counts.length > 1) notes.add('mixed', name);
    tabs.push({ name, groups: on.map((g) => g.name), links: links.groups.some((l) => (layout.find((x) => x.name === l)?.tab ?? name) === name), ...(most ? { across: Math.min(8, most) } : {}) });
  }
  if (!tabs.length && layout.some((l) => l.columns)) notes.add('layout', 'columns');

  const others = Object.keys(settings).filter((k) => k !== 'layout' && k !== 'title' && k !== 'providers');
  if (others.length) notes.add('settings', ...others);
  const info = read(f.widgets ?? '', 'widgets.yaml');
  if (Array.isArray(info)) for (const w of info) isMap(w) ? notes.add('info', ...Object.keys(w)) : notes.odd('widgets.yaml');
  else if (info !== undefined) throw new Error('widgets.yaml should be a list of widgets, the way Homepage writes it.');
  if (types.size || settings.providers != null) notes.add('keys');

  const known = new Set(INTEGRATIONS.map((i) => i.id));
  const integrations = [...new Set([...types].map((t) => ALIAS[t] ?? t).filter((id) => known.has(id)))];
  const strange = [...types].filter((t) => !known.has(ALIAS[t] ?? t));
  if (strange.length) notes.add('widgets', ...strange);
  return {
    catalog: { groups: ordered.map((g) => ({ name: g.name, services: g.services })), dock: links.dock },
    tabs,
    ...(str(settings.title) ? { title: str(settings.title)!.slice(0, 60) } : {}),
    integrations,
    notes: notes.list(),
  };
}

const MAX_APPS = 300;
const MAX_LINKS = 100;
const MAX_GROUPS = 100;

export interface HomepagePlan {
  order: AppOrder;
  boards: Board[];
  /** The new apps, by group in order. */
  apps: { group: string; apps: string[] }[];
  links: string[];
  notes: ImportNote[];
}

/**
 * What an import would save, given what is here now. Nothing here changes: an
 * app, a link or a board of the same name stays as it is and is named in the
 * report. `now` lists every app (with its group) and link Patchboard shows or
 * hides, whatever put it there, since one saved here would stand in front of it.
 */
export function planHomepage(found: HomepageImport, now: { order: AppOrder | null; apps: Map<string, string>; links: string[]; boards: { id: string; name: string }[] }, { boards: wantBoards }: { boards: boolean }): HomepagePlan {
  const notes = new Map<NoteCode, string[]>(found.notes.filter((n) => n.code !== 'odd').map((n) => [n.code, [...(n.names ?? [])]]));
  const say = (code: NoteCode, name: string) => notes.set(code, [...(notes.get(code) ?? []), name]);
  const hereApps = new Map([...(now.order?.added ?? []).map((a) => [a.name, a.group] as const), ...now.apps]);
  const hereLinks = new Set([...now.links, ...(now.order?.addedLinks ?? []).map((b) => b.name)]);

  let room = MAX_APPS - (now.order?.added?.length ?? 0);
  const groupNames = new Set([...(now.order?.groups ?? []), ...Object.keys(now.order?.apps ?? {})]);
  const groups = found.catalog.groups.map((g) => ({
    name: g.name,
    services: g.services.filter((s) => {
      if (hereApps.has(s.name)) return say('already', s.name), false;
      if (room <= 0 || (!groupNames.has(g.name) && groupNames.size >= MAX_GROUPS)) return say('toomany', s.name), false;
      room--;
      groupNames.add(g.name);
      return true;
    }),
  }));
  let linkRoom = MAX_LINKS - (now.order?.addedLinks?.length ?? 0);
  const dock = found.catalog.dock.filter((b) => {
    if (hereLinks.has(b.name)) return say('already', b.name), false;
    if (linkRoom <= 0) return say('toomany', b.name), false;
    linkRoom--;
    return true;
  });
  const fresh = groups.filter((g) => g.services.length);

  const boards: Board[] = [];
  const names = new Set(now.boards.map((b) => b.name.toLowerCase()));
  for (const tab of found.tabs) {
    const name = cleanBoardName(tab.name);
    if (!name || !wantBoards) {
      say('tabs', tab.name);
      continue;
    }
    if (names.has(name.toLowerCase())) say('board', name);
    else if (now.boards.length + boards.length >= MAX_BOARDS) say('toomany', name);
    else {
      names.add(name.toLowerCase());
      // An app that was here already may sit in another group: the board shows the group it's in.
      const shown = [...new Set(tab.groups.flatMap((g) => {
        const all = found.catalog.groups.find((x) => x.name === g)!.services.map((s) => s.name);
        return [...(fresh.some((x) => x.name === g) ? [g] : []), ...all.flatMap((s) => hereApps.get(s) ?? [])];
      }))];
      for (const g of shown.slice(40)) say('toomany', g);
      boards.push(tabBoard(name, { ...tab, groups: shown.slice(0, 40) }));
    }
  }
  return {
    order: adoptYaml({ groups: fresh, dock }, now.order),
    boards,
    apps: fresh.map((g) => ({ group: g.name, apps: g.services.map((s) => s.name) })),
    links: dock.map((b) => b.name),
    notes: [...[...notes].map(([code, n]) => ({ code, names: n })), ...found.notes.filter((n) => n.code === 'odd')],
  };
}

/** A tab as a board: its groups as tiles, which is what Homepage draws, and the links where it had some. */
function tabBoard(name: string, tab: HomepageTab): Board {
  const wide = tab.links && tab.groups.length > 0;
  return {
    version: 1,
    name,
    columns: 3,
    widgets: [
      { id: 'attention', type: 'attention', size: 'm' },
      ...(tab.groups.length
        ? [{ id: 'apps', type: 'apps' as const, size: wide ? ('w' as const) : ('xl' as const), span: wide ? 2 : 3, config: { style: 'tiles', groups: tab.groups.join('\n'), ...(tab.across && tab.across > 1 ? { across: String(tab.across) } : {}) } }]
        : []),
      ...(tab.links ? [{ id: 'bookmarks', type: 'bookmarks' as const, size: 'm' as const, span: 1 }] : []),
    ],
  };
}

