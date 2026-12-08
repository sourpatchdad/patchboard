// The pages in the nav, and which of them a phone's bottom bar holds.

import { anyOn, PAGE_SOURCES } from '../../shared/feeds.ts';
import type { Snapshot } from '../../shared/types.ts';

export const NAV = [
  { to: '/', label: 'Home', end: true },
  { to: '/server', label: 'Server' },
  { to: '/stacks', label: 'Stacks' },
  { to: '/reading', label: 'Reading' },
  { to: '/upcoming', label: 'Upcoming' },
  { to: '/logs', label: 'Logs', desktop: true },
  { to: '/apps', label: 'Apps', desktop: true },
  { to: '/media', label: 'Media', desktop: true },
  { to: '/downloads', label: 'Downloads', desktop: true },
  { to: '/library', label: 'Library', desktop: true },
  { to: '/requests', label: 'Requests', desktop: true },
  { to: '/blocking', label: 'Ad blocking', desktop: true },
];

// Pages for whoever runs the server. A household device doesn't see them;
// it does see Server, which only shows how things stand.
const ADMIN = ['/stacks', '/logs', '/apps', '/settings', '/c', '/downloads', '/library', '/requests', '/media', '/blocking'];
export const adminPage = (path: string) => ADMIN.some((a) => path === a || path.startsWith(`${a}/`));

/** The pages this server has something to show on, in the nav's order. */
export function navPages(snap: Snapshot | null | undefined, household: boolean): typeof NAV {
  const on = (id: string) => !!snap?.sources[id as keyof Snapshot['sources']];
  return NAV.filter((n) => !(household && adminPage(n.to)) && (!PAGE_SOURCES[n.to] || anyOn(PAGE_SOURCES[n.to], on)));
}

/** A phone's bar holds two to five pages, and More. */
export const PHONE_TABS_MIN = 2;
export const PHONE_TABS_MAX = 5;

/** The bar's pages in order: the ones picked (those still available), or the defaults. */
export function pickPhoneTabs(picked: string[] | undefined, available: string[], household: boolean, reading: boolean): string[] {
  if (household) return ['/', '/upcoming', reading ? '/reading' : '/weather'];
  const mine = (Array.isArray(picked) ? picked : []).filter((to, i, all) => available.includes(to) && all.indexOf(to) === i).slice(0, PHONE_TABS_MAX);
  return mine.length >= PHONE_TABS_MIN ? mine : ['/', '/server', '/stacks', reading ? '/reading' : '/upcoming'];
}
