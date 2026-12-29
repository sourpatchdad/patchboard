import './isolate.ts';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { tagField } from '../../shared/fields.ts';
import { faviconFile, type LdList, toBookmark, toBookmarks, toLinkding } from '../adapters/linkding.ts';

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/linkding/${name}.json`, import.meta.url), 'utf8')) as LdList;
const latest = fixture('bookmarks');
const unread = fixture('unread');

test('Linkding: counts, unread and the latest from its API', () => {
  const d = toLinkding('http://linkding:9090', latest, unread);
  assert.equal(d.webUrl, 'http://linkding:9090');
  assert.equal(d.bookmarks, 11);
  assert.equal(d.unread, 3);
  assert.equal(d.latest.length, 6);
  assert.ok(d.latest.every((b) => /^https?:\/\//.test(b.url) && b.at > 0));
});

test('Linkding: a bookmark in Patchboard words, its favicon by file name', () => {
  const b = toBookmark(latest.results.find((x) => x.id === 9)!);
  assert.equal(b.title, 'PostgreSQL indexes');
  assert.deepEqual(b.tags, ['databases', 'docs']);
  assert.equal(b.favicon, 'https_www_postgresql_org.png');
  assert.equal(b.unread, undefined);
});

test('Linkding: markup in a title stays text; the page itself escapes it', () => {
  const b = toBookmark(latest.results.find((x) => x.id === 11)!);
  assert.equal(b.title, 'A title with <b>markup</b> & ampersand');
});

test('Linkding: a bookmark without a title falls back to the page title, then its site', () => {
  assert.equal(toBookmark({ id: 1, url: 'https://example.org/a', title: '', website_title: 'From the page' }).title, 'From the page');
  assert.equal(toBookmark({ id: 2, url: 'https://example.org/b', title: '' }).title, 'example.org');
});

test('Linkding: only web addresses reach the page', () => {
  const list: LdList = {
    count: 3,
    results: [
      { id: 1, url: 'javascript:alert(1)', title: 'Bad' },
      { id: 2, url: 'data:text/html,hi', title: 'Also bad' },
      { id: 3, url: 'https://example.org/', title: 'Good' },
    ],
  };
  assert.deepEqual(toBookmarks(list).map((b) => b.title), ['Good']);
});

test('Linkding: favicons only from its own static folder, by a plain file name', () => {
  assert.equal(faviconFile('http://h:9090/static/https_github_com.png'), 'https_github_com.png');
  assert.equal(faviconFile('http://h/linkding/static/https_a_b.ico'), 'https_a_b.ico');
  assert.equal(faviconFile('https://evil.example/x.png'), undefined);
  assert.equal(faviconFile('http://h/static/../secret'), undefined);
  assert.equal(faviconFile('http://h/static/.hidden'), undefined);
  assert.equal(faviconFile(null), undefined);
});

test('Linkding: the widget tag, with or without its #', () => {
  assert.equal(tagField.check('#homelab'), 'homelab');
  assert.equal(tagField.check(' to-read '), 'to-read');
  assert.equal(tagField.check('two words'), null);
  assert.equal(tagField.check('!unread'), null);
  assert.equal(tagField.check(''), null);
});
