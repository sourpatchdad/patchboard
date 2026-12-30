// The words on screen in another language. The English is the key, so the
// code reads as it always did and anything not yet translated stays in
// English rather than going blank. A catalog is a JSON file in web/i18n
// mapping English to the language; {name} marks a value filled in.
// Settings, Look picks the language for this device; until then it follows
// the browser when Patchboard has that language. main.tsx loads the language
// before it draws, so nothing may call t() while a file is still loading:
// server/test/late-words.test.ts looks for it.

import { createElement, Fragment, type ReactNode } from 'react';
import { getAppearance } from './appearance.ts';

type Words = Record<string, string>;
/**
 * One file a language, and a browser gets only its own: together they were
 * half of what Home downloaded. Data and not code: a browser may remember that
 * a piece of code failed to load, and the page reloads itself for one.
 */
const FILES: Record<string, string> = {
  de: new URL('../i18n/de.json', import.meta.url).href,
  es: new URL('../i18n/es.json', import.meta.url).href,
  fr: new URL('../i18n/fr.json', import.meta.url).href,
  it: new URL('../i18n/it.json', import.meta.url).href,
  nl: new URL('../i18n/nl.json', import.meta.url).href,
  pt: new URL('../i18n/pt.json', import.meta.url).href,
};
const CATALOGS: Record<string, Words> = {};
/** The last catalog in use, kept on screen while the next one loads. */
let last: Words = {};

/** Get the words for this device's language. True when they are new, so the page has to be drawn again. */
export async function loadLang(): Promise<boolean> {
  const l = lang();
  if (CATALOGS[l] || !FILES[l]) return false;
  // A file that never comes counts as failed, so main.tsx asks again.
  const got = await fetch(FILES[l], { signal: AbortSignal.timeout(20_000) });
  if (!got.ok) throw new Error(`${l} ${got.status}`);
  CATALOGS[l] = (await got.json()) as Words;
  return true;
}

function words(): Words {
  const l = lang();
  if (!FILES[l]) return {};
  if (CATALOGS[l]) last = CATALOGS[l];
  return last;
}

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
  return FILES[browser] ? browser : 'en';
}

/** Tell the browser and a screen reader which language the page is in. */
export function markLang(): void {
  if (typeof document !== 'undefined' && document.documentElement.lang !== lang()) document.documentElement.lang = lang();
}

/** The words in this device's language, with {name} filled in from `vars`. */
export function t(english: string, vars?: Record<string, string | number>): string {
  return fill(words()[english] ?? english, vars);
}

function fill(said: string, vars?: Record<string, string | number>): string {
  // German and French write a space before the percent sign; it never breaks across lines.
  return vars ? said.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)).replace(/(\d) %/g, '$1\u00a0%') : said;
}

/**
 * A word that needs its own translation in one place, where the usual one
 * doesn't fit: "Now" as the first hour of a forecast, which French writes
 * "Maint." there. The catalog's key is the English, a bar and the place.
 */
export function tc(english: string, place: string, vars?: Record<string, string | number>): string {
  return fill(words()[`${english}|${place}`] ?? words()[english] ?? english, vars);
}

/**
 * A sentence with elements in it, such as a link: "Open {link} to change
 * it" with { link: <Link ...> }. Each {name} becomes its part, wherever the
 * language puts it.
 */
export function tx(english: string, parts: Record<string, ReactNode>): ReactNode[] {
  const said = words()[english] ?? english;
  return said.split(/(\{\w+\})/).map((piece, i) => {
    const k = /^\{(\w+)\}$/.exec(piece)?.[1];
    return k && k in parts ? createElement(Fragment, { key: i }, parts[k]) : piece;
  });
}

/** Marks English for the catalogs where it's defined; t() translates it where it shows. */
export function msg(english: string): string {
  return english;
}

/** One form or the other by the language's own plural rule: French counts 0 as one. */
export function tn(n: number, one: string, many: string, vars?: Record<string, string | number>): string {
  const single = new Intl.PluralRules(lang()).select(n) === 'one';
  return t(single ? one : many, { n, ...vars });
}
