// The English words that live in the widgets' own data, not in a t() call, for
// i18n-keys.mjs. Read from the data itself, the way the editor reads it, so a
// new option can't be left out.

import { NUMBERS, WIDGET_INFO } from '../shared/board.ts';
import { ENGINES } from '../shared/fields.ts';

/** Every word a widget's options show. Search engines go by their own names, and a number needs no translation. */
export function optionWords(infos = Object.values(WIDGET_INFO), numbers = Object.values(NUMBERS)) {
  const words = numbers.flatMap((list) => list.map(([, label]) => label));
  for (const { options } of infos) {
    for (const [, label] of options.styles ?? []) words.push(label);
    for (const f of options.fields ?? []) words.push(f.label, f.hint ?? '', ...(f.choices ?? []).map(([, label]) => label));
  }
  const names = new Set(Object.values(ENGINES).map((e) => e.name));
  return [...new Set(words)].filter((w) => w && !names.has(w) && !/^\d+$/.test(w));
}
