// The words on screen in another language. The English is the key, so the
// code reads as it always did and anything not yet translated stays in
// English rather than going blank. A catalog is a JSON file in web/i18n
// mapping English to the language; {name} marks a value filled in.
// Settings, Look picks the language for this device; until then it follows
// the browser when Patchboard has that language.

import de from '../i18n/de.json' with { type: 'json' };
import es from '../i18n/es.json' with { type: 'json' };
import fr from '../i18n/fr.json' with { type: 'json' };
import it from '../i18n/it.json' with { type: 'json' };
import nl from '../i18n/nl.json' with { type: 'json' };
import pt from '../i18n/pt.json' with { type: 'json' };
import { createElement, Fragment, type ReactNode } from 'react';
import { getAppearance } from './appearance.ts';

const CATALOGS: Record<string, Record<string, string>> = { de, es, fr, it, nl, pt };

/** Languages offered in Settings, each in its own words. */
export const LANGUAGES: [string, string][] = [
  ['en', 'English'],
  ['de', 'Deutsch'],
  ['es', 'Español'],
  ['fr', 'Français'],
  ['it', 'Italiano'],
  ['nl', 'Nederlands'],
  ['pt', 'Português (Brasil)'],
];

/** The language this device shows: chosen, or the browser's when there's a catalog for it. */
export function lang(): string {
  const chosen = getAppearance().lang;
  if (chosen) return chosen;
  const browser = (typeof navigator !== 'undefined' ? navigator.language : 'en').slice(0, 2).toLowerCase();
  return CATALOGS[browser] ? browser : 'en';
}

/** Tell the browser and a screen reader which language the page is in. */
export function markLang(): void {
  if (typeof document !== 'undefined' && document.documentElement.lang !== lang()) document.documentElement.lang = lang();
}

/** The words in this device's language, with {name} filled in from `vars`. */
export function t(english: string, vars?: Record<string, string | number>): string {
  const said = CATALOGS[lang()]?.[english] ?? english;
  return vars ? said.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : said;
}

/**
 * A sentence with elements in it, such as a link: "Open {link} to change
 * it" with { link: <Link ...> }. Each {name} becomes its part, wherever the
 * language puts it.
 */
export function tx(english: string, parts: Record<string, ReactNode>): ReactNode[] {
  const said = CATALOGS[lang()]?.[english] ?? english;
  return said.split(/(\{\w+\})/).map((piece, i) => {
    const k = /^\{(\w+)\}$/.exec(piece)?.[1];
    return k && k in parts ? createElement(Fragment, { key: i }, parts[k]) : piece;
  });
}

/** Marks English for the catalogs where it's defined; t() translates it where it shows. */
export const msg = (english: string): string => english;

/** One form or the other by the language's own plural rule: French counts 0 as one. */
export function tn(n: number, one: string, many: string, vars?: Record<string, string | number>): string {
  const single = new Intl.PluralRules(lang()).select(n) === 'one';
  return t(single ? one : many, { n, ...vars });
}
