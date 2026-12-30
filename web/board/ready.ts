// Which widgets have something to show: an integration widget is ready once
// its integration is on. The add drawer offers only ready widgets, and a
// starting layout drops the ones that would land empty.

import { type Board, type WidgetType, widgetInfo, knownWidget } from '../../shared/board.ts';
import { anyOn, sourceOf, WIDGET_SOURCES } from '../../shared/feeds.ts';
import { INTEGRATIONS } from '../../shared/integrations.ts';
import type { HomeAssistantData, Snapshot } from '../../shared/types.ts';
import { msg } from '../lib/i18n.ts';

export function widgetReady(snap: Snapshot | null | undefined): Partial<Record<WidgetType, boolean>> {
  const has = (id: string) => !!snap?.sources[id as keyof Snapshot['sources']];
  const out: Partial<Record<WidgetType, boolean>> = Object.fromEntries((Object.entries(WIDGET_SOURCES) as [WidgetType, string[]][]).map(([w, s]) => [w, anyOn(s, has)]));
  // Only once Home Assistant has a printer to show.
  out.printer = !!(snap?.sources.homeassistant?.data as HomeAssistantData | undefined)?.printers?.length;
  out.wake = !!snap?.features?.includes('wake');
  return out;
}

/** Widgets whose need is not simply one of their apps. */
export const NEEDS_OWN: Partial<Record<WidgetType, string>> = {
  printer: msg('Home Assistant with the Bambu Lab integration'),
  wake: msg('Wake-on-LAN machines'),
};

/** What a widget needs, by name, for the gallery's search and the palette's: every app that can feed it. */
export function needsTerms(w: WidgetType): string {
  const sources = WIDGET_SOURCES[w] ?? [];
  return [NEEDS_OWN[w] ?? '', ...INTEGRATIONS.filter((i) => sources.includes(sourceOf(i.id))).map((i) => i.name)].join(' ').trim();
}

/** Gallery sections, so 60 widgets read as five short rows. A test holds every widget to one of them. */
export const KINDS: [string, WidgetType[]][] = [
  [msg('Everyday'), ['attention', 'apps', 'calendar', 'inbox', 'feeds', 'rss', 'notes', 'chores', 'bookmarks', 'linkding', 'search', 'clocks', 'weather', 'sky', 'countdown', 'markets', 'pictures', 'frame']],
  [msg('Media'), ['now', 'upcoming', 'recent', 'nextup', 'watched', 'leaving', 'listening', 'requests', 'downloads', 'managers', 'books', 'photos']],
  [msg('Server'), ['vitals', 'storage', 'drives', 'container', 'changes', 'uptime', 'monitoring', 'proxmox', 'dockerhosts', 'hosts', 'power', 'sync', 'backups', 'releases', 'json']],
  [msg('Files and work'), ['documents', 'nextcloud', 'git']],
  [msg('House and network'), ['homeassistant', 'halist', 'climate', 'shades', 'people', 'rooms', 'cameras', 'car', 'printer', 'wake', 'network', 'dns', 'speed', 'miners']],
];

/** The widgets a layout would drop here, by name, for a note beside it. */
export function leftOut(board: Board, snap: Snapshot | null | undefined): string[] {
  const ready = widgetReady(snap);
  return board.widgets.filter((w) => ready[w.type] === false).map((w) => widgetInfo(w.type).name);
}

/** A starting layout with the widgets that would land empty taken out. */
export function forThisServer(board: Board, snap: Snapshot | null | undefined): Board {
  const ready = widgetReady(snap);
  return { ...structuredClone(board), widgets: board.widgets.filter((w) => ready[w.type] !== false && knownWidget(w.type)) };
}
