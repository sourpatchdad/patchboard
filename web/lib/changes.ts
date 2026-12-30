// What changed on a board, in words: the saved versions, a draft that is
// offered back, and what Undo would take back all say it the same way.

import { knownWidget, WIDGET_INFO } from '../../shared/board.ts';
import type { BoardChange, Named } from '../../shared/boardchange.ts';
import { clock, dayLabel, dayOffset } from './format.ts';
import { t, tn } from './i18n.ts';
import { locale } from './region.ts';

const nameOf = (w: Named) => w.title || (knownWidget(w.type) ? t(WIDGET_INFO[w.type].name) : t('Unknown widget'));

/** The widgets by name, and how many more: "Weather, Clocks and 2 more". */
function names(c: BoardChange): string {
  const all = (c.widgets ?? []).map(nameOf);
  if (c.more) all.push(tn(c.more, '{n} more', '{n} more'));
  return new Intl.ListFormat(locale(), { type: 'conjunction' }).format(all);
}

export const dayAndTime = (at: number): string => `${dayLabel(at)}, ${clock(at)}`;

/** The same in the middle of a line: "today, 7:24 PM". */
export const midDayAndTime = (at: number): string => {
  const off = dayOffset(at);
  return off === 0 ? t('today, {time}', { time: clock(at) }) : off === -1 ? t('yesterday, {time}', { time: clock(at) }) : dayAndTime(at);
};

/** One change, as a line of its own. */
export function sayChange(c: BoardChange): string {
  switch (c.kind) {
    case 'added':
      return t('Added {names}', { names: names(c) });
    case 'removed':
      return t('Removed {names}', { names: names(c) });
    case 'moved':
      return t('Moved {names}', { names: names(c) });
    case 'size':
      return t('Resized {names}', { names: names(c) });
    case 'settings':
      return t('Edited {names}', { names: names(c) });
    case 'name':
      return t('Renamed the board');
    case 'columns':
      return t('Changed the columns');
    case 'fit':
      return t('Changed Fit the window');
    case 'wall':
      return t('Changed For a wall screen');
    case 'look':
      return t('Changed the look');
    case 'narrow':
      return t('Arranged it on a smaller screen');
    case 'first':
      return t('Before saved versions began');
    case 'default':
      return t('Reset to default');
    case 'restored':
      return c.at ? t('Went back to {when}', { when: midDayAndTime(c.at) }) : t('Went back to an earlier version');
    case 'imported':
      return t('Restored a setup file');
    default:
      return t('Saved elsewhere');
  }
}

/** Every change, the first few in words. */
export function sayChanges(list: BoardChange[], most = 3): string {
  const said = list.slice(0, most).map(sayChange);
  if (list.length > most) said.push(tn(list.length - most, '{n} more change', '{n} more changes'));
  return said.join('. ');
}
