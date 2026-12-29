// The English words that live in the widgets' own data, not in a t() call, for
// i18n-keys.mjs. Read from the data itself, the way the editor reads it, so a
// new widget or option can't be left out.

import { NUMBERS, WIDGET_INFO } from '../shared/board.ts';
import { ENGINES } from '../shared/fields.ts';

/** What a widget says about itself, and every word its options show. Search engines go by their own names, and a number needs no translation. */
export function optionWords(infos = Object.values(WIDGET_INFO), numbers = Object.values(NUMBERS)) {
  const words = numbers.flatMap((list) => list.map(([, label]) => label));
  for (const { about, options } of infos) {
    words.push(about ?? '');
    for (const [, label] of options.styles ?? []) words.push(label);
    for (const f of options.fields ?? []) words.push(f.label, f.hint ?? '', ...(f.choices ?? []).map(([, label]) => label));
  }
  const names = new Set(Object.values(ENGINES).map((e) => e.name));
  return [...new Set(words)].filter((w) => w && !names.has(w) && !/^\d+$/.test(w));
}
