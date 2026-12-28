// Turning running containers into apps in one go: the first-run "Add all"
// and anything else that adopts discovered containers. Groups come from the
// compose project ("media" becomes "Media"), so the board starts organized.

import type { AddedApp, AppOrder } from '../../shared/order.ts';
import type { JsonWidgetConfig } from '../../shared/jsonwidget.ts';
import type { Catalog, DiscoveredService, Service, Snapshot } from '../../shared/types.ts';
import { t } from './i18n.ts';
import { send } from './send.ts';

const pretty = (project?: string) =>
  project
    ? project
        .replace(/[-_]+/g, ' ')
        .trim()
        .replace(/\b\w/g, (c) => c.toUpperCase())
    : 'Apps';

/** A layout that adds every discovered container as an app, grouped by stack. */
export function adoptAll(found: DiscoveredService[], existing: AppOrder | null): AppOrder {
  const taken = new Set([...(existing?.added ?? []).map((a) => a.name)]);
  // A stack with one app doesn't need a group of its own: those share "Apps".
  const perStack = new Map<string, number>();
  for (const d of found) perStack.set(d.project ?? '', (perStack.get(d.project ?? '') ?? 0) + 1);
  const groupOf = (d: DiscoveredService) => ((perStack.get(d.project ?? '') ?? 0) > 1 ? pretty(d.project) : 'Apps');
  const added: AddedApp[] = [...(existing?.added ?? [])];
  const adopted = new Set((existing?.added ?? []).map((a) => a.container).filter(Boolean));
  for (const d of found) {
    if (adopted.has(d.container)) continue;
    adopted.add(d.container);
    const name = taken.has(d.name) ? d.container : d.name;
    if (taken.has(name)) continue;
    taken.add(name);
    added.push({ name, group: groupOf(d), container: d.container, ...(d.icon ? { icon: d.icon } : {}), ...(d.href ? { href: d.href } : {}) });
  }
  const groups = [...new Set([...(existing?.groups ?? []), ...added.map((a) => a.group)])];
  const apps: Record<string, string[]> = { ...(existing?.apps ?? {}) };
  for (const a of added) apps[a.group] = [...new Set([...(apps[a.group] ?? []), a.name])];
  return { ...(existing ?? {}), groups, apps, added };
}

/** The layout as saved, null when nobody has saved one, and `rev`, which names that version of it. */
export interface SavedLayout {
  layout: AppOrder | null;
  rev?: string;
}

/**
 * The saved layout. Anything else (no answer, an error, a proxy's page)
 * throws, so it is never taken for an empty layout and saved over the real one.
 */
export async function readLayout(): Promise<SavedLayout> {
  const res = await fetch('/api/app-order', { signal: AbortSignal.timeout(20_000) });
  const body = (await res.json()) as AppOrder | null;
  if (!res.ok || (body !== null && !Array.isArray(body.groups))) throw new Error(`HTTP ${res.status}`);
  return { layout: body, rev: res.headers.get('x-patchboard-rev') ?? undefined };
}

/**
 * The apps as they are on the server now, and their saved live numbers: what
 * an edit starts from. Both come fresh, since a save leaves out the live
 * number of any app its list doesn't have, and after an outage the list on
 * screen can be older than the layout. Throws like readLayout.
 */
export async function readApps(): Promise<{ catalog: Catalog; stats: NonNullable<AppOrder['stats']>; rev?: string }> {
  // The layout first: a save landing between the two asks once too often, never too seldom.
  const { layout, rev } = await readLayout();
  const res = await fetch('/api/snapshot', { signal: AbortSignal.timeout(20_000) });
  const body = (await res.json()) as Partial<Snapshot> | null;
  if (!res.ok || !Array.isArray(body?.catalog?.groups)) throw new Error(`HTTP ${res.status}`);
  return { catalog: body.catalog, stats: layout?.stats ?? {}, rev };
}

/**
 * Save the layout, or with null start over. `base`: the version it began
 * from. Why it failed, null once saved, or `clash` with the version someone
 * else saved since: nothing was written.
 */
export async function saveLayout(layout: AppOrder | null, base?: string): Promise<string | null | { clash: string }> {
  const sent = await send(`/api/app-order${base ? `?base=${encodeURIComponent(base)}` : ''}`, layout ? { method: 'PUT', body: layout } : { method: 'DELETE' });
  if (sent.ok) return null;
  return sent.status === 409 && typeof sent.body?.rev === 'string' ? { clash: sent.body.rev } : sent.error;
}

/** One small change to the layout as it is now, made again on top of someone else's when they saved in between. */
export async function changeLayout(change: () => Promise<{ layout: AppOrder; rev?: string } | { error: string }>): Promise<string | null> {
  for (let left = 3; left > 0; left--) {
    const next = await change();
    if ('error' in next) return next.error;
    const r = await saveLayout(next.layout, next.rev);
    if (r === null || typeof r === 'string') return r;
  }
  return t('Your apps keep changing on another device. Try again.');
}

/** One app as a sheet holds it: its entry, its group and its live number. */
export interface OneApp {
  app: Service;
  group: string;
  stat?: JsonWidgetConfig;
}

/**
 * An edit to one app put on top of what the app is now. A field this edit
 * left alone stays as someone else made it. `clash`: both changed the same
 * one, to different things, and `merged` holds this edit's.
 */
export function mergeApp(was: OneApp, mine: OneApp, theirs: OneApp): { merged: OneApp; clash: boolean } {
  let clash = false;
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const pick = <T>(a: T, b: T, c: T): T => {
    if (same(a, b)) return c;
    if (!same(a, c) && !same(b, c)) clash = true;
    return b;
  };
  const app: Record<string, unknown> = {};
  const [w, m, th] = [was.app, mine.app, theirs.app] as unknown as Record<string, unknown>[];
  for (const k of new Set([...Object.keys(w), ...Object.keys(m), ...Object.keys(th)])) {
    const v = pick(w[k], m[k], th[k]);
    if (v !== undefined) app[k] = v;
  }
  const merged = { app: app as unknown as Service, group: pick(was.group, mine.group, theirs.group), stat: pick(was.stat, mine.stat, theirs.stat) };
  return { merged, clash };
}
