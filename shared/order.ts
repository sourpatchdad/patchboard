// How apps are arranged when someone edits them in the UI: group order and
// names, which app sits where, what's hidden, icon overrides, and apps added
// without touching services.yaml. Stored on the server and applied to the
// catalog there, so the Apps page, Home and the command palette all agree.
// Anything the layout doesn't mention (an app added to services.yaml later)
// lands in its catalog group, after the arranged ones, so nothing disappears.

import { type JsonWidgetConfig, validateJsonConfig } from './jsonwidget.ts';
import { KEEP_ERROR, KEEP_MAX, sizeOf, unknownFields } from './keep.ts';
import type { Bookmark, Catalog, Service } from './types.ts';

/** An app created in the UI rather than in services.yaml or labels. */
export interface AddedApp {
  name: string;
  group: string;
  label?: string;
  href?: string;
  icon?: string;
  container?: string;
  description?: string;
  /** A one-shot job: stopped is normal, never an alert. */
  expectStopped?: boolean;
  /** Reachability check: false off, true on, or a URL to check instead. */
  check?: boolean | string;
}

export interface AppOrder {
  /** Group names, in order. May include groups the catalog doesn't have. */
  groups: string[];
  /** Group name -> app names in it, in order. An app listed here moves here. */
  apps: Record<string, string[]>;
  /** Catalog group name -> the name it was given, for apps not listed above. */
  renamed?: Record<string, string>;
  /** App and bookmark names not shown anywhere. */
  hidden?: string[];
  /** App or bookmark name -> icon (a dashboard-icons name, a URL, or an uploaded /api/icons/ file). */
  icons?: Record<string, string>;
  /** Apps added in the UI (or copied in from services.yaml). */
  added?: AddedApp[];
  /** Links in the Links row added in the UI (or copied in from services.yaml). */
  addedLinks?: Bookmark[];
  /** App name -> where its live number comes from. */
  stats?: Record<string, JsonWidgetConfig>;
  /**
   * A phone's own order, once the apps are arranged on one: the groups, and
   * the apps in each. Order only. Which group an app is in, what is hidden
   * and what things are called are the same on every screen. Until it is
   * set a phone follows the order above, and arranging either screen never
   * moves the other.
   */
  phone?: PhoneOrder;
}

export interface PhoneOrder {
  groups: string[];
  apps: Record<string, string[]>;
}

/**
 * The catalog as a phone shows it: the same groups and apps, in the phone's
 * own order. Anything that order doesn't mention (an app added on a wide
 * screen later) follows what it does, in the order it has there.
 */
export function phoneCatalog(cat: Catalog): Catalog {
  const p = cat.phoneOrder;
  if (!p) return cat;
  const by = <T>(list: T[], name: (x: T) => string, order: string[]): T[] => {
    const rank = (x: T, i: number) => {
      const at = order.indexOf(name(x));
      return at < 0 ? order.length + i : at;
    };
    return list.map((x, i) => [x, rank(x, i)] as const).sort((a, b) => a[1] - b[1]).map(([x]) => x);
  };
  return { ...cat, groups: by(cat.groups, (g) => g.name, p.groups).map((g) => ({ ...g, services: by(g.services, (s) => s.name, p.apps[g.name] ?? []) })) };
}

/**
 * A layout arranged on a phone, split in two: the phone's order as arranged,
 * and the layout itself with its groups and apps put back in the order a
 * wide screen had (`wide`, the catalog as saved), so the phone's arranging
 * doesn't move them there. Groups carry the name they had when editing began.
 */
export function keepWideOrder<G extends { name: string; from?: string; services: { name: string }[] }>(groups: G[], wide: Catalog): { groups: G[]; phone: PhoneOrder } {
  const phone: PhoneOrder = { groups: groups.map((g) => g.name.trim()), apps: Object.fromEntries(groups.map((g) => [g.name.trim(), g.services.map((s) => s.name)])) };
  const wideGroups = wide.groups.map((g) => g.name);
  const sorted = <T>(list: T[], at: (x: T) => number): T[] =>
    list.map((x, i) => [x, at(x) < 0 ? 1e6 + i : at(x)] as const).sort((a, b) => a[1] - b[1]).map(([x]) => x);
  return {
    phone,
    groups: sorted(groups, (g) => wideGroups.indexOf(g.from ?? g.name)).map((g) => {
      const was = (wide.groups.find((w) => w.name === (g.from ?? g.name))?.services ?? []).map((s) => s.name);
      return { ...g, services: sorted(g.services, (s) => was.indexOf(s.name)) };
    }),
  };
}

/** A phone's order after a wide edit renamed groups: it follows the new names. */
export function renamePhoneOrder(p: PhoneOrder | undefined, groups: { name: string; from?: string }[]): PhoneOrder | undefined {
  if (!p) return undefined;
  const now = new Map(groups.filter((g) => g.from && g.from !== g.name.trim()).map((g) => [g.from!, g.name.trim()]));
  const to = (n: string) => now.get(n) ?? n;
  return { groups: p.groups.map(to), apps: Object.fromEntries(Object.entries(p.apps).map(([g, list]) => [to(g), list])) };
}

const NAME_MAX = 120;
const isName = (s: unknown): s is string => typeof s === 'string' && s.trim().length > 0 && s.length <= NAME_MAX;
// An icon: a URL, an uploaded icon, a path on this site (/icon-192.png), or
// a dashboard-icons name. Paths can't climb out with "..".
const ICON = /^(https?:\/\/[^\s"'<>]{1,400}|\/api\/icons\/[a-f0-9]{16}\.(png|jpg|webp|svg|gif|ico)|\/(?!.*\.\.)[\w./-]{1,200}\.(png|jpg|jpeg|webp|svg|gif|ico)|[a-z0-9][a-z0-9._-]{0,80})$/i;

/** True when an icon would pass the layout check. */
export const okIcon = (s: string): boolean => ICON.test(s);
const CONTAINER = /^[\w.-]{1,128}(@[a-z0-9][a-z0-9-]{0,29})?$/;
const isUrl = (s: unknown) => {
  if (typeof s !== 'string' || s.length > 500) return false;
  try {
    return ['http:', 'https:'].includes(new URL(s).protocol);
  } catch {
    return false;
  }
};

/**
 * services.yaml copied into a layout: every app becomes one saved here, in
 * its group and order, and every link joins the Links row. What the
 * layout already says (renames, hidden apps, icons, apps added here) stays.
 */
export function adoptYaml(cat: Catalog, prev: AppOrder | null | undefined): AppOrder {
  const p: AppOrder = prev ?? { groups: [], apps: {} };
  const added = [...(p.added ?? [])];
  const have = new Set(added.map((a) => a.name));
  const groups = [...p.groups];
  const apps: Record<string, string[]> = { ...p.apps };
  for (const g of cat.groups) {
    const group = p.renamed?.[g.name] ?? g.name;
    if (!groups.includes(group)) groups.push(group);
    for (const s of g.services) {
      if (have.has(s.name)) continue;
      have.add(s.name);
      added.push({
        name: s.name,
        group,
        ...(s.label ? { label: s.label } : {}),
        ...(s.href ? { href: s.href } : {}),
        // An icon the layout can't hold is dropped, not a reason to fail the copy.
        ...(s.icon && ICON.test(s.icon) ? { icon: s.icon } : {}),
        ...(s.container ? { container: s.container } : {}),
        ...(s.description ? { description: s.description.slice(0, 200) } : {}),
        ...(s.expectStopped ? { expectStopped: true } : {}),
        ...(s.check != null ? { check: s.check } : {}),
      });
      const placedSomewhere = Object.values(apps).some((list) => list.includes(s.name));
      if (!placedSomewhere) apps[group] = [...(apps[group] ?? []), s.name];
    }
  }
  const links = [...(p.addedLinks ?? [])];
  for (const b of cat.dock) if (!links.some((l) => l.name === b.name)) links.push({ name: b.name, href: b.href, ...(b.icon && ICON.test(b.icon) ? { icon: b.icon } : {}) });
  return { ...p, groups, apps, added, ...(links.length ? { addedLinks: links } : {}) };
}

const ORDER_KEYS = new Set(['groups', 'apps', 'renamed', 'hidden', 'icons', 'added', 'addedLinks', 'stats', 'phone']);
const APP_KEYS = new Set(['name', 'group', 'label', 'href', 'icon', 'container', 'description', 'expectStopped', 'check']);
const LINK_KEYS = new Set(['name', 'href', 'icon', 'source']);
const PHONE_KEYS = new Set(['groups', 'apps']);

/**
 * A layout about to be saved, with what a newer Patchboard put in the one it
 * replaces. A page builds the layout from the apps it shows, so it can't send
 * back fields it was never given.
 */
export function carryUnknown(next: AppOrder, prev: AppOrder | null | undefined): AppOrder {
  if (!prev) return next;
  const by = <T extends { name: string }>(list: T[] | undefined, was: T[] | undefined, known: ReadonlySet<string>): T[] | undefined => {
    const old = new Map((was ?? []).map((x) => [x.name, x]));
    const names = new Set((list ?? []).map((x) => x.name));
    const gone = (was ?? []).filter((x) => !names.has(x.name));
    const fresh = (list ?? []).filter((x) => !old.has(x.name));
    // One name went and one came, with the same container or link: renamed.
    const key = (x: T & { container?: string; href?: string }) => x.container ?? x.href;
    if (gone.length === 1 && fresh.length === 1 && key(gone[0]) && key(gone[0]) === key(fresh[0])) old.set(fresh[0].name, gone[0]);
    return list?.map((x) => (old.has(x.name) ? { ...unknownFields(old.get(x.name)!, known), ...x } : x));
  };
  const added = by(next.added, prev.added, APP_KEYS);
  const addedLinks = by(next.addedLinks, prev.addedLinks, LINK_KEYS);
  return {
    ...unknownFields(prev, ORDER_KEYS),
    ...next,
    ...(added ? { added } : {}),
    ...(addedLinks ? { addedLinks } : {}),
    ...(next.phone && prev.phone ? { phone: { ...unknownFields(prev.phone, PHONE_KEYS), ...next.phone } } : {}),
  };
}

/** A clean layout from untrusted input, or an error message. What a newer Patchboard saved stays in it (shared/keep.ts) unless `keep` is false, as for a household device. */
export function validateOrder(input: unknown, keep = true): { order: AppOrder } | { error: string } {
  const raw = input as Record<string, unknown> | null;
  const isMap = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
  if (!raw || !Array.isArray(raw.groups) || !isMap(raw.apps)) return { error: 'Expected { groups: [...], apps: { group: [...] } }' };
  if (sizeOf(raw) === Infinity) return { error: KEEP_ERROR };
  if (raw.groups.length > 100 || !raw.groups.every(isName)) return { error: 'Bad group list' };
  const entries = Object.entries(raw.apps);
  if (entries.length > 100) return { error: 'Too many groups' };
  const apps: Record<string, string[]> = {};
  for (const [g, list] of entries) {
    if (!isName(g) || !Array.isArray(list) || list.length > 300 || !list.every(isName)) return { error: `Bad app list for ${g.slice(0, 40)}` };
    apps[g] = [...new Set(list)];
  }
  let kept = 0;
  const extra = (x: object, known: ReadonlySet<string>): Record<string, unknown> => {
    if (!keep) return {};
    const more = unknownFields(x, known);
    kept += sizeOf(more);
    return more;
  };
  const order: AppOrder = { ...extra(raw, ORDER_KEYS), groups: [...new Set((raw.groups as string[]).map((g) => g.trim()))], apps };

  if (raw.renamed !== undefined) {
    if (!isMap(raw.renamed)) return { error: 'Bad renamed map' };
    const r = Object.entries(raw.renamed);
    if (r.length > 100 || !r.every(([k, v]) => isName(k) && isName(v))) return { error: 'Bad renamed map' };
    if (r.length) order.renamed = Object.fromEntries(r as [string, string][]);
  }
  if (raw.hidden !== undefined) {
    if (!Array.isArray(raw.hidden) || raw.hidden.length > 500 || !raw.hidden.every(isName)) return { error: 'Bad hidden list' };
    if (raw.hidden.length) order.hidden = [...new Set(raw.hidden as string[])];
  }
  if (raw.icons !== undefined) {
    if (!isMap(raw.icons)) return { error: 'Bad icons map' };
    const r = Object.entries(raw.icons);
    if (r.length > 500 || !r.every(([k, v]) => isName(k) && typeof v === 'string' && ICON.test(v))) return { error: 'An icon must be a dashboard-icons name, an http(s) URL or an uploaded icon' };
    if (r.length) order.icons = Object.fromEntries(r as [string, string][]);
  }
  if (raw.added !== undefined) {
    if (!Array.isArray(raw.added) || raw.added.length > 300) return { error: 'Bad added apps' };
    const added: AddedApp[] = [];
    const seen = new Set<string>();
    for (const a of raw.added as Record<string, unknown>[]) {
      if (!isMap(a) || !isName(a.name) || !isName(a.group)) return { error: 'Each added app needs a name and a group' };
      if (seen.has(a.name)) return { error: `Two apps are called ${a.name}` };
      seen.add(a.name);
      if (a.href != null && a.href !== '' && !isUrl(a.href)) return { error: `${a.name}: the link must start with http:// or https://` };
      if (a.icon != null && a.icon !== '' && !(typeof a.icon === 'string' && ICON.test(a.icon))) return { error: `${a.name}: bad icon` };
      if (a.container != null && a.container !== '' && !(typeof a.container === 'string' && CONTAINER.test(a.container))) return { error: `${a.name}: bad container name` };
      if (a.description != null && (typeof a.description !== 'string' || a.description.length > 200)) return { error: `${a.name}: description too long` };
      if (a.label != null && a.label !== '' && !isName(a.label)) return { error: `${a.name}: bad short name` };
      if (a.check != null && typeof a.check !== 'boolean' && !isUrl(a.check)) return { error: `${a.name}: the check must be on, off or an http(s) address` };
      added.push({
        ...extra(a, APP_KEYS),
        name: a.name.trim(),
        group: a.group.trim(),
        ...(a.label ? { label: (a.label as string).trim() } : {}),
        ...(a.expectStopped === true ? { expectStopped: true } : {}),
        ...(a.check != null ? { check: a.check as boolean | string } : {}),
        ...(a.href ? { href: a.href as string } : {}),
        ...(a.icon ? { icon: a.icon as string } : {}),
        ...(a.container ? { container: a.container as string } : {}),
        ...(a.description ? { description: a.description as string } : {}),
      });
    }
    if (added.length) order.added = added;
  }
  if (raw.addedLinks !== undefined) {
    if (!Array.isArray(raw.addedLinks) || raw.addedLinks.length > 100) return { error: 'Bad links' };
    const links: Bookmark[] = [];
    for (const b of raw.addedLinks as Record<string, unknown>[]) {
      if (!isMap(b) || !isName(b.name) || !isUrl(b.href)) return { error: 'Each link needs a name and an http(s) address' };
      if (b.icon != null && b.icon !== '' && !(typeof b.icon === 'string' && ICON.test(b.icon))) return { error: `${b.name}: bad icon` };
      links.push({ ...extra(b, LINK_KEYS), name: (b.name as string).trim(), href: b.href as string, ...(b.icon ? { icon: b.icon as string } : {}) });
    }
    if (links.length) order.addedLinks = links;
  }
  if (raw.phone !== undefined && raw.phone !== null) {
    const p = raw.phone;
    if (!isMap(p) || !Array.isArray(p.groups) || p.groups.length > 100 || !p.groups.every(isName) || !isMap(p.apps)) return { error: 'Bad phone order' };
    const lists = Object.entries(p.apps);
    if (lists.length > 100) return { error: 'Bad phone order' };
    const own: Record<string, string[]> = {};
    for (const [g, list] of lists) {
      if (!isName(g) || !Array.isArray(list) || list.length > 300 || !list.every(isName)) return { error: 'Bad phone order' };
      own[g] = [...new Set(list as string[])];
    }
    order.phone = { ...extra(p, PHONE_KEYS), groups: [...new Set(p.groups as string[])], apps: own };
  }
  if (raw.stats !== undefined) {
    if (!isMap(raw.stats) || Object.keys(raw.stats).length > 200) return { error: 'Bad live numbers' };
    const stats: Record<string, JsonWidgetConfig> = {};
    for (const [name, cfg] of Object.entries(raw.stats)) {
      if (!isName(name)) return { error: 'Bad live number' };
      const v = validateJsonConfig(cfg, keep);
      if ('error' in v) return { error: `${name}: ${v.error}` };
      stats[name] = { ...v.config, fields: v.config.fields.slice(0, 1) };
      const plain = validateJsonConfig(cfg, false);
      if ('config' in plain) kept += JSON.stringify(v.config).length - JSON.stringify(plain.config).length;
    }
    if (Object.keys(stats).length) order.stats = stats;
  }
  return kept > KEEP_MAX ? { error: KEEP_ERROR } : { order };
}

/** The catalog arranged: groups in order, renamed, apps placed, hidden ones set aside. */
export function applyOrder(cat: Catalog, order: AppOrder | null | undefined): Catalog {
  if (!order) return cat;
  const icon = <T extends { name: string; icon?: string }>(x: T): T => (order.icons?.[x.name] ? { ...x, icon: order.icons[x.name] } : x);
  const hidden = new Set(order.hidden ?? []);

  // The catalog plus apps added in the UI. An app saved here wins over a file
  // entry of the same name, so a copied-in services.yaml can be deleted.
  const addedNames = new Set((order.added ?? []).map((a) => a.name));
  const base: Catalog['groups'] = cat.groups.map((g) => ({ ...g, services: g.services.filter((s) => !addedNames.has(s.name)) }));
  for (const a of order.added ?? []) {
    const { name, group, label, href, icon: own, container, description, expectStopped, check } = a;
    // Named one by one: a newer version's fields stay in the saved layout and go to no screen.
    const svc: Service = { name, ...(label ? { label } : {}), ...(href ? { href } : {}), ...(own ? { icon: own } : {}), ...(container ? { container } : {}), ...(description ? { description } : {}), ...(expectStopped ? { expectStopped } : {}), ...(check != null ? { check } : {}), source: 'ui' };
    let g = base.find((x) => x.name === group);
    if (!g) base.push((g = { name: group, services: [] }));
    g.services.push(svc);
  }

  const hiddenApps: { group: string; service: Service }[] = [];
  const byName = new Map<string, Service>();
  for (const g of base) {
    for (const s of g.services) {
      if (hidden.has(s.name)) hiddenApps.push({ group: order.renamed?.[g.name] ?? g.name, service: icon(s) });
      else byName.set(s.name, icon(s));
    }
  }

  const placed = new Set<string>();
  const out = new Map<string, Service[]>();
  // Listed groups first, then any group that only has an app list.
  const named = [...order.groups, ...Object.keys(order.apps).filter((g) => !order.groups.includes(g))];
  for (const g of named) {
    const list = (order.apps[g] ?? []).filter((n) => byName.has(n) && !placed.has(n));
    list.forEach((n) => placed.add(n));
    out.set(
      g,
      list.map((n) => byName.get(n)!),
    );
  }
  // Everything not placed stays in its catalog group (under its new name).
  for (const g of base) {
    const target = order.renamed?.[g.name] ?? g.name;
    for (const s of g.services) {
      if (placed.has(s.name) || !byName.has(s.name)) continue;
      placed.add(s.name);
      if (!out.has(target)) out.set(target, []);
      out.get(target)!.push(byName.get(s.name)!);
    }
  }
  const groups = [...out].filter(([, services]) => services.length > 0).map(([name, services]) => ({ name, services }));
  const linkNames = new Set((order.addedLinks ?? []).map((b) => b.name));
  const allDock: Bookmark[] = [...cat.dock.filter((b) => !linkNames.has(b.name)), ...(order.addedLinks ?? []).map((b) => ({ name: b.name, href: b.href, ...(b.icon ? { icon: b.icon } : {}), source: 'ui' as const }))];
  const dock: Bookmark[] = allDock.filter((b) => !hidden.has(b.name)).map(icon);
  const hiddenDock = allDock.filter((b) => hidden.has(b.name)).map(icon);
  return {
    ...cat,
    groups,
    dock,
    ordered: true,
    renamed: order.renamed,
    hiddenApps,
    hiddenDock,
    iconOverrides: order.icons,
    statApps: order.stats ? Object.keys(order.stats) : undefined,
    phoneOrder: order.phone && { groups: order.phone.groups, apps: order.phone.apps },
  };
}

/**
 * The group part of a layout, from the groups being edited. Groups carry the
 * name they had when editing began (from); a changed name is recorded so apps
 * added to that catalog group later follow it. Earlier renames carry forward.
 */
export function orderOf(groups: (Catalog['groups'][number] & { from?: string })[], prev?: Record<string, string>): AppOrder {
  const renamed: Record<string, string> = {};
  const now = new Map(groups.filter((g) => g.from && g.from !== g.name).map((g) => [g.from!, g.name]));
  for (const [orig, was] of Object.entries(prev ?? {})) renamed[orig] = now.get(was) ?? was;
  for (const [from, to] of now) if (!Object.values(prev ?? {}).includes(from)) renamed[from] = to;
  for (const [k, v] of Object.entries(renamed)) if (k === v) delete renamed[k];
  return {
    groups: groups.map((g) => g.name),
    apps: Object.fromEntries(groups.map((g) => [g.name, g.services.map((s) => s.name)])),
    ...(Object.keys(renamed).length ? { renamed } : {}),
  };
}
