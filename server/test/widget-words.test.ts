// Every widget's description and options have their words in all six catalogs.
// The words come from the widgets' data, so one added without them fails here
// and in i18n:check.

import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { WIDGET_INFO } from '../../shared/board.ts';
// @ts-expect-error A plain script, shared with i18n:check.
import { optionWords } from '../../scripts/widget-words.mjs';

const dir = new URL('../../web/i18n/', import.meta.url);
const catalogs = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => ({ f, words: JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as Record<string, string> }));
const missing = (words: string[]) => catalogs.flatMap(({ f, words: has }) => words.filter((w) => !has[w]).map((w) => `${f}: ${w}`));

test('every description, look, field, hint, choice and number has its words in six languages', () => {
  assert.equal(catalogs.length, 6);
  assert.deepEqual(missing(optionWords()), []);
});

test('a new widget or option without its words is caught, whichever part of it is new', () => {
  const options = {
    styles: [['new', 'A look nobody translated']],
    fields: [{ key: 'x', label: 'A label nobody translated', hint: 'A hint nobody translated.', choices: [['', 'A choice nobody translated'], ['2', '2'], ['k', 'Kagi']], check: () => null }],
  };
  const found = optionWords([...Object.values(WIDGET_INFO), { about: 'A widget nobody translated.', options }], [[['n', 'A number nobody translated']]]);
  assert.equal(missing(found).length, 6 * 6);
});
