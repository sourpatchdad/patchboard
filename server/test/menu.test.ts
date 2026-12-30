import './isolate.ts';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { hiddenPage, inMenuOrder, validateMenu } from '../../shared/menu.ts';
import { validatePages } from '../../shared/pages.ts';
import type { Snapshot } from '../../shared/types.ts';
import { navPages, pickPhoneTabs, readSeen } from '../../web/lib/nav.ts';
import { kvGet, kvSet } from '../db.ts';
import { applySetup, exportSetup, readSetup } from '../restore.ts';

// Which pages the menu holds, and in what order, for the whole server.

const to = (pages: { to: string }[]) => pages.map((p) => p.to);
const snap = (menu?: unknown) => ({ sources: { docker: {}, qbit: {}, plex: {} }, menu }) as unknown as Snapshot;

test('pages come in the chosen order, new ones after them, and Home stays first', () => {
  const pages = ['/', '/a', '/b', '/c'].map((x) => ({ to: x }));
  assert.deepEqual(to(inMenuOrder(pages, undefined)), ['/', '/a', '/b', '/c']);
  assert.deepEqual(to(inMenuOrder(pages, { order: ['/c', '/gone', '/a'] })), ['/', '/c', '/a', '/b']);
  assert.deepEqual(to(inMenuOrder(pages, { order: ['/b', '/'] })), ['/', '/b', '/a', '/c']);
  assert.equal(hiddenPage('/', { hidden: ['/'] }), false);
});

test('a hidden page leaves the menu and the phone bar, for everyone', () => {
  const usual = to(navPages(snap(), false));
  assert.ok(usual.includes('/upcoming') && usual.includes('/server'));
  const less = to(navPages(snap({ hidden: ['/upcoming', '/server'], order: ['/logs'] }), false));
  assert.deepEqual(less, ['/', '/logs', ...usual.filter((x) => !['/', '/logs', '/upcoming', '/server'].includes(x))]);
  assert.deepEqual(pickPhoneTabs(['/', '/server', '/logs'], less, false, false), ['/', '/logs']);
  assert.deepEqual(pickPhoneTabs(undefined, less, false, false), ['/', '/stacks']);
  assert.deepEqual(pickPhoneTabs(['/server', '/upcoming'], ['/', '/logs', '/apps'], false, false), ['/', '/logs']);
  assert.deepEqual(pickPhoneTabs(undefined, to(navPages(snap({ hidden: ['/upcoming'] }), true)), true, false), ['/', '/weather']);
  assert.deepEqual(pickPhoneTabs(undefined, to(navPages(snap(), true)), true, false), ['/', '/upcoming', '/weather']);
});

test('only page addresses are taken, and one this version does not know is kept', () => {
  assert.deepEqual(validateMenu({ order: ['/later', '/server', '/server'], hidden: [], more: 1 }), { menu: { order: ['/later', '/server'] } });
  for (const bad of [null, [], { order: 'x' }, { hidden: [1] }, { hidden: ['server'] }, { order: ['/a b'] }, { order: ['//evil.example'] }, { order: Array(61).fill('/a') }]) assert.ok('error' in validateMenu(bad), JSON.stringify(bad));
});

test('the setup file carries the menu, and page settings stay as an older Patchboard reads them', () => {
  kvSet('menu', { order: ['/logs'], hidden: ['/upcoming'] });
  kvSet('pages', { server: { hidden: ['cpu'] } });
  const file = exportSetup();
  assert.ok('pages' in validatePages(file.pages), 'nothing of the menu in page settings');
  kvSet('menu', null);
  const r = readSetup(JSON.stringify(file), { demo: false });
  assert.ok('plan' in r, JSON.stringify(r));
  applySetup(r.plan);
  assert.deepEqual(kvGet('menu'), { order: ['/logs'], hidden: ['/upcoming'] });
  // From before the menu could change: the one here stays.
  const { menu: _menu, ...older } = file;
  const o = readSetup(JSON.stringify(older), { demo: false });
  assert.ok('plan' in o);
  applySetup(o.plan);
  assert.deepEqual(kvGet('menu'), { order: ['/logs'], hidden: ['/upcoming'] });
});

test('the menu kept in a browser is used only as far as it makes sense', () => {
  const kept = { nav: ['/', '/server', '/stacks', '/reading'], phone: ['/', '/reading'], household: false };
  assert.deepEqual(readSeen(JSON.stringify(kept)), kept);
  // A page this version doesn't have, one listed twice, and a tab that isn't in the menu.
  assert.deepEqual(readSeen(JSON.stringify({ nav: ['/', '/', '/gone', '/server', 7], phone: ['/', '/server', '/logs'], household: 'yes' })), { nav: ['/', '/server'], phone: ['/', '/server'], household: false });
  for (const bad of [null, '', '{', '[]', 'null', '{"nav":"x"}', '{"nav":["/"],"phone":["/"]}']) assert.equal(readSeen(bad), null, String(bad));
});
