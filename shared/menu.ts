// The menu, for the whole server: which pages it leaves out, and the order of
// the rest. Kept apart from page settings (shared/pages.ts), which an older
// Patchboard refuses when it finds a page it doesn't know. Hiding a page only
// takes it out of the menu: its address, Jump to and alerts still open it.

/** Pages by address: '/server'. Home is always there, and always first. */
export interface Menu {
  order?: string[];
  hidden?: string[];
}

const PAGE = /^\/[a-z][a-z0-9-]{0,30}$/;
/** More than there are pages, so a page this version doesn't know is kept for the one that does. */
const MOST = 60;

export function validateMenu(input: unknown): { menu: Menu } | { error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Expected an object' };
  const menu: Menu = {};
  for (const k of ['order', 'hidden'] as const) {
    const v = (input as Record<string, unknown>)[k];
    if (v === undefined) continue;
    if (!Array.isArray(v) || v.length > MOST || !v.every((x) => typeof x === 'string' && PAGE.test(x))) return { error: `Bad ${k}` };
    if (v.length) menu[k] = [...new Set(v as string[])];
  }
  return { menu };
}

/** Pages in the chosen order, those not in it after them as they come. Home stays first. */
export function inMenuOrder<T extends { to: string }>(pages: T[], menu: Menu | undefined): T[] {
  const order = menu?.order ?? [];
  const at = (p: T, i: number) => (p.to === '/' ? -1 : order.includes(p.to) ? order.indexOf(p.to) : order.length + i);
  return pages
    .map((p, i) => [p, at(p, i)] as const)
    .sort((a, b) => a[1] - b[1])
    .map(([p]) => p);
}

/** Whether the menu leaves this page out. Home can't be hidden. */
export const hiddenPage = (to: string, menu: Menu | undefined): boolean => to !== '/' && !!menu?.hidden?.includes(to);
