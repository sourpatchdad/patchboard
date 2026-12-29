// What needs you: one list, so the header, the tab title, Needs attention and
// Jump to always count the same things. Notes (info) are kept apart: they
// never raise the count.

import { houseTitle, workingNow } from '../../shared/house.ts';
import type { Alert, Snapshot } from '../../shared/types.ts';
import { agoLong } from './format.ts';
import { t, tn } from './i18n.ts';
import { locale } from './region.ts';

/** An alert's title in this device's language: the server sends the English template with it. */
export const alertTitle = (a: Alert): string => houseTitle(a, t);

/** The why under a title. A household device gets no server error, only whether somebody has been told. */
export const alertDetail = (a: Alert): string | undefined => (a.told ? t('Whoever runs this server has been told.') : a.detail);

/**
 * How things stand on a household device set to what the house uses: what is
 * wrong, or what works, by the names people use. Null when that can't be told.
 */
export function houseStatus(snap: Snapshot): { tone: 'ok' | 'warn' | 'crit'; text: string } | null {
  const wrong = needsYou(snap.alerts);
  if (wrong.length) {
    const tone = wrong.some((a) => a.level === 'critical') ? 'crit' : 'warn';
    return { tone, text: wrong.length === 1 ? `${alertTitle(wrong[0])}.` : tn(wrong.length, "One thing isn't right.", "{n} things aren't right.") };
  }
  const works = workingNow(snap);
  if (!works) return null;
  if (!works.length) return { tone: 'ok', text: t('All quiet') + '.' };
  // Four names at most; the rest are counted, so the line stays a line.
  const names = works.map((w) => t(w));
  const list = names.length > 5 ? [...names.slice(0, 4), t('{n} more', { n: names.length - 4 })] : names;
  return { tone: 'ok', text: t('Working now: {list}.', { list: new Intl.ListFormat(locale(), { type: 'conjunction' }).format(list) }) };
}

/** How old it is. One whose source can't be read now says when it last was, so it never passes for current. */
export const alertAge = (a: Alert, now: number): string => (a.stale ? t('last read {ago}', { ago: agoLong(a.stale, now) }) : a.since ? agoLong(a.since, now) : '');

const ORDER: Record<Alert['level'], number> = { critical: 0, warn: 1, info: 2 };

/** Problems, worst first; the server's order within each level. */
export function needsYou(alerts: Alert[] | undefined): Alert[] {
  return (alerts ?? []).filter((a) => a.level !== 'info').sort((a, b) => ORDER[a.level] - ORDER[b.level]);
}

/** Every alert, problems first, notes last: the order lists show them in. */
export function byUrgency(alerts: Alert[] | undefined): Alert[] {
  return [...(alerts ?? [])].sort((a, b) => ORDER[a.level] - ORDER[b.level]);
}

/**
 * The worst problem that names an app, for its light: an alert about the app
 * itself keeps its level; one that only comes from it (a Frigate camera
 * offline) is amber, since the app runs and something in it needs a look.
 */
export function alertLevelFor(alerts: Alert[] | undefined, app: { name: string; container?: string }): 'warn' | 'crit' | null {
  const keys = [app.name, app.container].filter(Boolean).map((k) => k!.toLowerCase());
  let level: 'warn' | 'crit' | null = null;
  for (const a of needsYou(alerts)) {
    const direct = !!a.subject && keys.includes(a.subject.toLowerCase());
    const from = !!a.source && a.source !== 'docker' && keys.includes(a.source.toLowerCase());
    if (direct && a.level === 'critical') return 'crit';
    if (direct || from) level = 'warn';
  }
  return level;
}
