import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { Board } from '../../shared/board.ts';
import { type Draft, dropDraft, dropDrafts, keepDraft, type Kept, keptDraft } from '../../web/lib/draft.ts';

// A board being arranged, kept in the browser: what comes back after a reload, and what never goes in.

class Box {
  #m = new Map<string, string>();
  room = Infinity;
  getItem = (k: string) => this.#m.get(k) ?? null;
  setItem = (k: string, v: string) => {
    if (v.length > this.room) throw new Error('QuotaExceededError');
    this.#m.set(k, v);
    Object.defineProperty(this, k, { value: v, configurable: true, enumerable: true });
  };
  removeItem = (k: string) => {
    this.#m.delete(k);
    delete (this as Record<string, unknown>)[k];
  };
  all = () => [...this.#m.values()].join('\n');
  size = () => this.#m.size;
}
let box: Box;
// Object.keys(localStorage) lists what it holds, as in a browser.
beforeEach(() => {
  box = new Box();
  for (const k of ['getItem', 'setItem', 'removeItem', 'all', 'size']) Object.defineProperty(box, k, { enumerable: false });
  Object.defineProperty(box, 'room', { enumerable: false, writable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: box, configurable: true });
});

const board = (name: string, ...ids: string[]): Board => ({ version: 1, name, columns: 3, widgets: ids.map((id) => ({ id, type: id.split('-')[0] as never, size: 'm' as const })) });
const kept = (over: Partial<Kept> = {}): Omit<Kept, 'keys'> => ({ slot: 'one', tab: 'a', at: Date.now(), open: false, base: 'rev1', from: board('A', 'weather'), draft: board('A', 'weather', 'clocks'), past: [board('A', 'weather')], next: [], ...over });

test('a draft comes back whole, with its undo steps and the version it began from', () => {
  const k = kept();
  assert.equal(keepDraft('home', k), true);
  assert.deepEqual(keptDraft('home', Date.now(), 'a'), k);
  assert.equal(keptDraft('media', Date.now(), 'a'), null, 'only on its own board');
  dropDraft('home', 'one');
  assert.equal(keptDraft('home', Date.now(), 'a'), null);
});

test('one still open in another tab is not offered; one whose tab is gone is', () => {
  keepDraft('home', kept({ open: true }));
  assert.equal(keptDraft('home', Date.now(), 'b'), null, 'someone is at it');
  assert.ok(keptDraft('home', Date.now(), 'a'), 'this tab has only just loaded, so nobody is');
  assert.ok(keptDraft('home', Date.now() + 11 * 60_000, 'b'), 'a tab that crashed never said it closed');
});

test('a second stretch of arranging keeps its own, and the older one is still there after it', () => {
  keepDraft('home', kept({ slot: 'old', at: Date.now() - 60_000 }));
  keepDraft('home', kept({ slot: 'new' }));
  assert.equal(keptDraft('home', Date.now(), 'a')!.slot, 'new');
  dropDraft('home', 'new');
  assert.equal(keptDraft('home', Date.now(), 'a')!.slot, 'old');
});

test('a widget still being set up comes back with the rest', () => {
  const draft = board('A', 'weather', 'container', 'json');
  draft.widgets[2].config = { json: '{"url":"http://nas' };
  keepDraft('home', kept({ draft }));
  assert.equal(keptDraft('home', Date.now(), 'a')?.draft.widgets.length, 3);
});

test('a key typed into an API widget is never stored, in the draft or in a step', () => {
  const api = (json: object): Draft => ({ ...board('A'), widgets: [{ id: 'api-1', type: 'json', size: 's', config: { json: JSON.stringify(json) } }] });
  const cfg = { title: 'T', url: 'https://me:synthetic-pass@nas.lan/api?apikey=synthetic-query&page=2', headers: { Authorization: 'Bearer synthetic-bearer', Accept: 'application/json', 'X-Api-Key': '${secret:OLD}' }, interval: 60, fields: [{ label: 'n', path: 'n', format: 'number' }] };
  keepDraft('home', kept({ draft: api(cfg), past: [api({ ...cfg, headers: { 'X-Api-Key': 'synthetic-step' } }), api({ url: 'https://nas.lan/?token=synthetic-half' })] }));
  assert.ok(!box.all().includes('synthetic-'), box.all());
  const back = keptDraft('home', Date.now(), 'a')!;
  assert.deepEqual(back.keys, ['api-1'], 'and which widget has to be given its key again');
  const c = JSON.parse(back.draft.widgets[0].config!.json);
  assert.equal(c.url, 'https://me:@nas.lan/api?apikey=&page=2');
  assert.deepEqual(c.headers, { Authorization: 'Bearer ', Accept: 'application/json', 'X-Api-Key': '${secret:OLD}' });
});

test('a full browser keeps the draft before its steps, and says when it can keep nothing', () => {
  box.room = JSON.stringify(kept({ past: [], next: [] })).length + 10;
  assert.equal(keepDraft('home', kept({ past: Array.from({ length: 20 }, () => board('A', 'weather')) })), true);
  assert.deepEqual(keptDraft('home', Date.now(), 'a')!.past, []);
  box.room = 10;
  assert.equal(keepDraft('home', kept({ slot: 'two' })), false);
});

test('what cannot be read is cleared away, and signing out clears everything', () => {
  localStorage.setItem('pb-draft:home:x', '{"slot":');
  localStorage.setItem('pb-draft:home:y', JSON.stringify(kept({ slot: 'y', draft: { version: 1, widgets: [{ id: '', type: 'x' }] } as never })));
  localStorage.setItem('pb-draft:home:z', JSON.stringify(kept({ slot: 'z', at: Date.now() - 31 * 86_400_000 })));
  localStorage.setItem('pb-appearance', '{}');
  assert.equal(keptDraft('home', Date.now(), 'a'), null);
  assert.equal(box.size(), 1);
  keepDraft('home', kept());
  keepDraft('media', kept());
  dropDrafts();
  assert.deepEqual(Object.keys(localStorage).sort(), ['pb-appearance', 'pb-left'], 'the look stays, and when it was');
});

test('a tab still open when another signs out writes nothing back, and a page opened after it does', () => {
  const opened = Date.now() - 60_000;
  assert.equal(keepDraft('home', kept(), opened), true);
  dropDrafts();
  assert.equal(keepDraft('home', kept(), opened), false, 'the tab that was open');
  assert.equal(keptDraft('home', Date.now(), 'a'), null);
  assert.equal(keepDraft('home', kept(), Date.now() + 1), true, 'the page after signing in again');
});
