// The pages in the nav, and which of them a phone's bottom bar holds.

import { anyOn, PAGE_SOURCES } from '../../shared/feeds.ts';
import { hiddenPage, inMenuOrder } from '../../shared/menu.ts';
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

/** The pages this server has something to show on, less those the menu leaves out, in the menu's order. */
export function navPages(snap: Snapshot | null | undefined, household: boolean): typeof NAV {
  const on = (id: string) => !!snap?.sources[id as keyof Snapshot['sources']];
  const pages = NAV.filter((n) => !(household && adminPage(n.to)) && (!PAGE_SOURCES[n.to] || anyOn(PAGE_SOURCES[n.to], on)) && !hiddenPage(n.to, snap?.menu));
  return inMenuOrder(pages, snap?.menu);
}

/** A phone's bar holds two to five pages, and More. */
export const PHONE_TABS_MIN = 2;
export const PHONE_TABS_MAX = 5;

/** The bar's pages in order: the ones picked (those still available), or the defaults. One the menu leaves out is never there. */
export function pickPhoneTabs(picked: string[] | undefined, available: string[], household: boolean, reading: boolean): string[] {
  if (household) return ['/', '/upcoming', reading ? '/reading' : '/weather'].filter((to) => to === '/weather' || available.includes(to));
  const mine = (Array.isArray(picked) ? picked : []).filter((to, i, all) => available.includes(to) && all.indexOf(to) === i).slice(0, PHONE_TABS_MAX);
  if (mine.length >= PHONE_TABS_MIN) return mine;
  const usual = ['/', '/server', '/stacks', reading ? '/reading' : '/upcoming'].filter((to) => available.includes(to));
  return usual.length >= PHONE_TABS_MIN ? usual : available.slice(0, PHONE_TABS_MIN);
}

/** The menu this browser showed last, so the pages stand still while the first data comes in. */
export interface SeenPages { nav: string[]; phone: string[]; household: boolean }
const SEEN = 'pb-pages';

/** What was kept, less any page this version doesn't have. Null when there is nothing to go by. */
export function readSeen(raw: string | null): SeenPages | null {
  try {
    const v = JSON.parse(raw ?? '') as Partial<SeenPages>;
    const known = (list: unknown) => (Array.isArray(list) ? list : []).filter((to, i, all): to is string => NAV.some((n) => n.to === to) && all.indexOf(to) === i);
    const nav = known(v.nav);
    const phone = known(v.phone).filter((to) => nav.includes(to)).slice(0, PHONE_TABS_MAX);
    return phone.length >= PHONE_TABS_MIN ? { nav, phone, household: v.household === true } : null;
  } catch {
    return null;
  }
}

export function seenPages(): SeenPages | null {
  try {
    return readSeen(localStorage.getItem(SEEN));
  } catch {
    return null;
  }
}

export function keepPages(now: SeenPages): void {
  try {
    localStorage.setItem(SEEN, JSON.stringify(now));
  } catch {}
}
