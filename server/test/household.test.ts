import './isolate.ts';
import { strict as assert } from 'node:assert';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Hono } from 'hono';

// A database of its own, so the devices made here are this test's.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'pb-household-'));
const h = await import('../household.ts');

/** The guard in front of stand-in routes, the way index.ts mounts it. */
function server() {
  const app = new Hono();
  app.use('/api/*', h.householdGuard());
  app.all('/api/*', (c) => c.json({ reached: c.req.path }));
  app.get('/join/:token', (c) => (h.joinHousehold(c, c.req.param('token')) ? c.redirect('/') : c.text('no', 404)));
  return app;
}

test('a household device reads boards, cameras and pictures, switches pinned lights, and nothing else', async () => {
  const made = h.addHouseholdDevice('Kitchen tablet');
  assert.ok('token' in made);
  const app = server();
  const joined = await app.request(`/join/${made.token}`);
  assert.equal(joined.status, 302);
  const cookie = (joined.headers.get('set-cookie') ?? '').split(';')[0];
  assert.match(cookie, /^pb_household=/);
  const as = (path: string, method = 'GET') => app.request(path, { method, headers: { cookie } });

  for (const path of ['/api/snapshot', '/api/events', '/api/boards/house', '/api/img/frigate?camera=front', '/api/live/frigate?camera=front', '/api/feeds', '/api/icon/png/sonarr.png', '/api/markets/wall/markets']) {
    assert.equal((await as(path)).status, 200, path);
  }
  assert.equal((await as('/api/ha/light.kitchen/toggle', 'POST')).status, 200, 'pinned lights');
  assert.equal((await as('/api/ha/scene.movie/run', 'POST')).status, 200, 'scenes');

  // Admin reads and every other change are refused.
  for (const path of ['/api/logs/sonarr', '/api/setup', '/api/secrets', '/api/audit', '/api/household', '/api/containers/sonarr', '/api/auth/settings', '/api/catalog/yaml']) {
    assert.equal((await as(path)).status, 403, path);
  }
  for (const [path, method] of [['/api/containers/sonarr/action', 'POST'], ['/api/containers/sonarr/update', 'POST'], ['/api/boards/home', 'PUT'], ['/api/feeds/read', 'POST'], ['/api/monitor/mutes', 'POST'], ['/api/household', 'POST'], ['/api/login', 'POST'], ['/api/ha/light.kitchen/turn_on', 'POST']] as const) {
    assert.equal((await as(path, method)).status, 403, `${method} ${path}`);
  }
});

test('removing a device ends its link: the cookie is cleared and the guard steps aside', async () => {
  const made = h.addHouseholdDevice('Hall phone');
  assert.ok('token' in made);
  const app = server();
  const cookie = `pb_household=${made.token}`;
  assert.equal((await app.request('/api/logs/sonarr', { headers: { cookie } })).status, 403);
  assert.ok(h.removeHouseholdDevice(made.id));
  const after = await app.request('/api/logs/sonarr', { headers: { cookie } });
  // Past the guard: sign-in, when it's on, decides from here.
  assert.equal(after.status, 200);
  assert.match(after.headers.get('set-cookie') ?? '', /pb_household=;/);
  assert.equal((await app.request(`/join/${made.token}`)).status, 404, 'the link no longer joins');
});

test('names are short and plain, the list never carries a hash, and twenty is the limit', () => {
  assert.deepEqual(h.addHouseholdDevice('   '), { error: 'Give the device a name, like "Kitchen tablet".' });
  assert.ok('error' in h.addHouseholdDevice('x'.repeat(41)));
  const listed = h.householdDevices();
  assert.ok(listed.every((d) => !('hash' in d) && d.name));
  while (h.householdDevices().length < 20) h.addHouseholdDevice(`Device ${h.householdDevices().length}`);
  assert.ok('error' in h.addHouseholdDevice('One more'));
});

test('a device remembers where it opens and its Monitor color; each change bumps its revision', () => {
  // The test above filled all twenty places.
  for (const d of h.householdDevices()) h.removeHouseholdDevice(d.id);
  const made = h.addHouseholdDevice('Wall');
  assert.ok('token' in made);
  const first = h.setHouseholdView(made.id, { opens: '/monitor', tint: 'blue' });
  assert.deepEqual({ opens: first?.opens, tint: first?.tint }, { opens: '/monitor', tint: 'blue' });
  assert.equal(h.setHouseholdView(made.id, { tint: 'color' })?.tint, 'color', 'full color');
  const second = h.setHouseholdView(made.id, { tint: 'pink' });
  assert.equal(second?.opens, '/monitor', 'a change to the color keeps the page');
  assert.equal(second?.tint, undefined, 'an unknown color goes back to gray');
  assert.ok((second?.rev ?? 0) >= (first?.rev ?? 0));
  assert.equal(h.setHouseholdView(made.id, { opens: null })?.opens, undefined, 'cleared: wherever it is');
  assert.equal(h.setHouseholdView(made.id, { dim: '22-7' })?.dim, '22-7', 'night hours');
  assert.equal(h.setHouseholdView(made.id, { dim: '3-4' })?.dim, undefined, 'only the offered hours');
  const paged = h.setHouseholdView(made.id, { opens: '/monitor', pages: ['/server', '/b/house'], rotate: 60 });
  assert.deepEqual([paged?.opens, paged?.pages, paged?.rotate], ['/monitor', ['/server', '/b/house'], 60], 'pages to swipe through, turned every minute');
  assert.equal(h.setHouseholdView(made.id, { rotate: 7 })?.rotate, undefined, 'only the offered timings');
  assert.equal(h.setHouseholdView(made.id, { pages: [] })?.pages, undefined, 'no pages: no swiping');
  assert.equal(h.setHouseholdView(made.id, { tint: 'color' })?.opens, '/monitor', 'every save keeps the rest of the view');
  assert.equal(h.setHouseholdView(made.id, { screen: 'eink' })?.screen, 'eink', 'an e-ink screen');
  assert.equal(h.setHouseholdView(made.id, { screen: 'plasma' })?.screen, undefined, 'anything else is a color screen');
  assert.equal(h.setHouseholdView('nope', { opens: '/' }), null);
  const listed = h.householdDevices().find((d) => d.id === made.id);
  assert.ok(listed && !('hash' in listed));
});

test('a panel token shows the picture and nothing else; the link token is not a panel token', async () => {
  for (const d of h.householdDevices()) h.removeHouseholdDevice(d.id);
  const made = h.addHouseholdDevice('E-paper');
  assert.ok('token' in made);
  const panel = h.newPanelToken(made.id)!;
  assert.equal(h.deviceByPanelToken(panel)?.id, made.id);
  assert.equal(h.deviceByPanelToken(made.token), null, 'the join link opens no picture');
  const r = await server().request(`/join/${panel}`);
  assert.equal(r.status, 404, 'the picture address joins nothing');
  const again = h.newPanelToken(made.id)!;
  assert.equal(h.deviceByPanelToken(panel), null, 'a new panel address retires the last');
  assert.equal(h.deviceByPanelToken(again)?.id, made.id);
});

test('a look set from Settings keeps only fields it knows, and a new link retires the old one', async () => {
  assert.deepEqual(h.cleanLook({ theme: 'forest', scheme: 'dark', density: 'compact', clock24: false, temp: 'c', lang: 'fr', locale: 'en-GB', currency: 'EUR' }), { theme: 'forest', scheme: 'dark', density: 'compact', clock24: false, temp: 'c', lang: 'fr', locale: 'en-GB', currency: 'EUR' });
  assert.deepEqual(h.cleanLook({ theme: 'Forest!', scheme: 'neon', density: 'huge', clock24: 'yes', temp: 'k', lang: 'french', locale: '<b>', currency: 'eur', extra: 1 }), undefined);
  assert.deepEqual(h.cleanLook({ density: 'large', css: 'body{}' }), { density: 'large' });
  assert.equal(h.cleanLook('compact'), undefined);

  const made = h.addHouseholdDevice('Office Kindle');
  assert.ok('token' in made);
  const view = h.setHouseholdView(made.id, { name: 'Desk Kindle', look: { density: 'compact' } });
  assert.deepEqual(view?.look, { density: 'compact' });
  const listed = h.householdDevices().find((d) => d.id === made.id);
  assert.equal(listed?.name, 'Desk Kindle');
  assert.equal(h.setHouseholdView(made.id, { look: null })?.look, undefined, 'cleared');

  const app = server();
  const fresh = h.newJoinToken(made.id);
  assert.ok(fresh);
  assert.equal((await app.request(`/join/${made.token}`)).status, 404, 'the old link no longer joins');
  assert.equal((await app.request(`/join/${fresh}`)).status, 302);
});

test('a household device may keep a list, set a thermostat, move a shade and mark a chore done, and nothing else new', () => {
  const allows = h.householdAllows;
  assert.equal(allows('GET', '/api/ha/todo/todo.shopping_list'), true);
  assert.equal(allows('POST', '/api/ha/todo/todo.shopping_list'), true);
  assert.equal(allows('POST', '/api/ha/climate.living/set'), true);
  assert.equal(allows('POST', '/api/ha/cover.blinds/open'), true);
  assert.equal(allows('POST', '/api/chores/home/chores'), true);
  assert.equal(allows('GET', '/api/chores/home/chores'), true);
  assert.equal(allows('POST', '/api/ha/lock.front/unlock'), false);
  assert.equal(allows('PUT', '/api/ha/todo/todo.shopping_list'), false);
  assert.equal(allows('POST', '/api/chores/home/chores/extra'), false);
});

test('a household device never lists Home Assistant entities that are not pinned', () => {
  const allows = h.householdAllows;
  // Every entity in the house, locks, alarms and who is home included: only a widget's settings need it.
  assert.equal(allows('GET', '/api/ha/entities'), false);
  // The pinned sensors' history stays: the server filters it to what a board shows.
  assert.equal(allows('GET', '/api/ha/history'), true);
});

test('a household device sees the car and its drawings but never commands it', () => {
  const allows = h.householdAllows;
  assert.equal(allows('GET', '/api/car-art/model3-2017/side.webp'), true);
  for (const cmd of ['unlock', 'frunk', 'trunk', 'charge-stop', 'sentry-off', 'limit']) assert.equal(allows('POST', `/api/car/VIN/command/${cmd}`), false, cmd);
});

test("a newer version's settings go to no household device, and a board that can't be read refuses a save", async () => {
  const { registerLayout, registerLayoutSettings } = await import('../routes/layout.ts');
  const { kvGet, kvSet } = await import('../db.ts');
  const hub = { emitBoards() {}, emitCatalog() {}, pollNow: async () => {} } as unknown as Parameters<typeof registerLayout>[1]['hub'];
  const app = new Hono();
  app.use('/api/*', h.householdGuard());
  registerLayout(app, { hub });
  registerLayoutSettings(app, { hub });
  app.get('/join/:token', (c) => (h.joinHousehold(c, c.req.param('token')) ? c.redirect('/') : c.text('no', 404)));
  const made = h.addHouseholdDevice('Hall');
  assert.ok('token' in made);
  const cookie = ((await app.request(`/join/${made.token}`)).headers.get('set-cookie') ?? '').split(';')[0];

  kvSet('board', { version: 1, extra: 'KEEP-ME', widgets: [{ id: 'new-1', type: 'fromthefuture', size: 'm', config: { key: 'KEEP-ME' } }] });
  kvSet('app-order', { groups: [], apps: {}, extra: 'KEEP-ME' });
  for (const path of ['/api/boards/home', '/api/app-order']) {
    assert.match(await (await app.request(path)).text(), /KEEP-ME/, path);
    const theirs = await app.request(path, { headers: { cookie } });
    assert.equal(theirs.status, 200);
    assert.doesNotMatch(await theirs.text(), /KEEP-ME/, path);
  }
  const act = { 'Content-Type': 'application/json', 'X-Patchboard': 'action' };
  const plain = JSON.stringify({ groups: ['Media'], apps: {} });
  assert.equal((await app.request('/api/app-order', { method: 'PUT', headers: act, body: plain })).status, 200);
  assert.deepEqual(kvGet('app-order'), { groups: ['Media'], apps: {}, extra: 'KEEP-ME' }, 'a save that never saw it keeps it');
  const odd = { groups: 'no', next: 1 };
  kvSet('app-order', odd);
  assert.equal((await app.request('/api/app-order', { method: 'PUT', headers: act, body: plain })).status, 409);
  assert.deepEqual(kvGet('app-order'), odd);

  const broken = { version: 9, rows: [] };
  kvSet('board', broken);
  assert.equal((await app.request('/api/boards/home')).status, 409);
  const board = JSON.stringify({ widgets: [{ id: 'storage', type: 'storage', size: 'm' }] });
  assert.equal((await app.request('/api/boards/home', { method: 'PUT', headers: act, body: board })).status, 409);
  assert.equal((await app.request('/api/boards/home', { method: 'DELETE', headers: act })).status, 409);
  assert.deepEqual(kvGet('board'), broken);
  assert.equal((await app.request('/api/boards/home?unreadable=1', { method: 'DELETE', headers: act })).status, 200);
  assert.equal(kvGet('board') ?? null, null);
  kvSet('app-order', null);
});

test('a save names the version it began from, and one saved since is never replaced', async () => {
  const { registerLayout } = await import('../routes/layout.ts');
  const { kvGet, kvSet } = await import('../db.ts');
  const app = new Hono();
  registerLayout(app, { hub: { emitBoards() {}, pollNow: async () => {} } as unknown as Parameters<typeof registerLayout>[1]['hub'] });
  const act = { 'Content-Type': 'application/json', 'X-Patchboard': 'action' };
  const named = (name: string) => JSON.stringify({ version: 1, name, widgets: [{ id: 'attention', type: 'attention', size: 'm' }] });
  const put = (id: string, name: string, base?: string) => app.request(`/api/boards/${id}${base === undefined ? '' : `?base=${base}`}`, { method: 'PUT', headers: act, body: named(name) });
  type Answer = { board: { name?: string }; rev: string; clash?: boolean; gone?: boolean };
  const read = async (id: string) => (await (await app.request(`/api/boards/${id}`)).json()) as Answer;
  const answer = async (r: Response | Promise<Response>) => (await (await r).json()) as Answer;

  kvSet('board', null);
  kvSet('boards', [{ id: 'media', board: JSON.parse(named('Media')) }]);
  for (const id of ['home', 'media']) {
    const { rev } = await read(id);
    const first = await put(id, 'First', rev);
    assert.equal(first.status, 200);
    const now = await answer(first);
    assert.notEqual(now.rev, rev);
    const second = await put(id, 'Second', rev);
    assert.equal(second.status, 409);
    const theirs = await answer(second);
    assert.equal(theirs.clash, true);
    assert.equal(theirs.board.name, 'First');
    assert.equal(theirs.rev, now.rev);
    assert.equal((await read(id)).board.name, 'First', 'nothing was written');
    assert.equal((await put(id, 'First', rev)).status, 200, 'the same save sent twice counts as saved');
    assert.equal((await put(id, 'Second', theirs.rev)).status, 200, 'saving over theirs on purpose');
    assert.equal((await put(id, 'Third')).status, 200, 'without a base it saves as before');
    const stale = await app.request(`/api/boards/${id}?base=${rev}`, { method: 'DELETE', headers: act });
    assert.equal(stale.status, 409);
    assert.equal((await read(id)).board.name, 'Third');
    assert.equal((await app.request(`/api/boards/${id}?base=${(await read(id)).rev}`, { method: 'DELETE', headers: act })).status, 200);
  }
  const gone = await put('media', 'Mine', 'abc');
  assert.equal(gone.status, 409);
  assert.equal((await answer(gone)).gone, true);
  assert.equal((await put('media', 'Mine')).status, 404);
  assert.deepEqual(kvGet('boards'), []);
  kvSet('boards', null);
});

test('the app layout is never saved over a newer one, and is unchanged when that is refused', async () => {
  const { registerLayoutSettings } = await import('../routes/layout.ts');
  const { kvGet, kvSet } = await import('../db.ts');
  const app = new Hono();
  registerLayoutSettings(app, { hub: { emitCatalog() {} } as unknown as Parameters<typeof registerLayoutSettings>[1]['hub'] });
  const act = { 'Content-Type': 'application/json', 'X-Patchboard': 'action' };
  const rev = async () => (await app.request('/api/app-order')).headers.get('x-patchboard-rev')!;
  const put = (group: string, base?: string) => app.request(`/api/app-order${base === undefined ? '' : `?base=${base}`}`, { method: 'PUT', headers: act, body: JSON.stringify({ groups: [group], apps: {} }) });
  kvSet('app-order', null);
  const began = await rev();
  assert.equal((await put('First', began)).status, 200);
  const second = await put('Second', began);
  assert.equal(second.status, 409);
  const now = ((await second.json()) as { rev: string }).rev;
  assert.equal(now, await rev());
  assert.deepEqual(kvGet('app-order'), { groups: ['First'], apps: {} });
  assert.equal((await put('First', began)).status, 200, 'the same save sent twice counts as saved');
  assert.equal((await app.request(`/api/app-order?base=${began}`, { method: 'DELETE', headers: act })).status, 409);
  assert.equal((await put('Second', now)).status, 200);
  assert.equal((await put('Third')).status, 200, 'without a base it saves as before');
  assert.equal((await app.request(`/api/app-order?base=${await rev()}`, { method: 'DELETE', headers: act })).status, 200);
  assert.equal(kvGet('app-order') ?? null, null);
});

test('a corrected key is a change, even when everything else is as saved', async () => {
  const { registerLayout, registerLayoutSettings } = await import('../routes/layout.ts');
  const { getSecret } = await import('../secrets.ts');
  const { kvSet } = await import('../db.ts');
  const app = new Hono();
  const deps = { hub: { emitBoards() {}, emitCatalog() {}, pollNow: async () => {} } } as unknown as Parameters<typeof registerLayout>[1];
  registerLayout(app, deps);
  registerLayoutSettings(app, deps);
  const act = { 'Content-Type': 'application/json', 'X-Patchboard': 'action' };
  const json = (key: string) => ({ url: 'http://nas.example/api', headers: { 'X-Api-Key': key }, fields: [{ label: 'A', path: 'a', format: 'number' }], interval: 60 });
  kvSet('board', null);
  kvSet('app-order', null);
  for (const [path, body, name] of [
    ['/api/boards/home', (k: string) => ({ version: 1, widgets: [{ id: 'n1', type: 'json', size: 'm', config: { json: JSON.stringify(json(k)) } }] }), 'W_HOME_N1_X_API_KEY'],
    ['/api/app-order', (k: string) => ({ groups: ['A'], apps: {}, stats: { Plex: json(k) } }), 'W_APPS_PLEX_X_API_KEY'],
  ] as const) {
    const put = (key: string, base: string) => app.request(`${path}?base=${base}`, { method: 'PUT', headers: act, body: JSON.stringify(body(key)) });
    const first = await app.request(path, { method: 'PUT', headers: act, body: JSON.stringify(body('wrong')) });
    assert.equal(first.status, 200, await first.text());
    assert.equal(getSecret(name), 'wrong');
    assert.equal((await put('wrong', 'old')).status, 200, 'the same save again');
    const right = await put('right', 'old');
    assert.equal(right.status, 409, 'asked about, never answered as saved');
    assert.equal(getSecret(name), 'wrong');
    assert.equal((await put('right', ((await right.json()) as { rev: string }).rev)).status, 200);
    assert.equal(getSecret(name), 'right');
  }
  kvSet('board', null);
  kvSet('app-order', null);
});

test('a board added again after a lost answer is one board, a changed one is its own, and a copy brings its notes', async (t) => {
  const { registerLayout } = await import('../routes/layout.ts');
  const { addBoard } = await import('../../web/lib/boards.ts');
  const { kvGet, kvSet } = await import('../db.ts');
  const app = new Hono();
  registerLayout(app, { hub: { emitBoards() {}, pollNow: async () => {} } as unknown as Parameters<typeof registerLayout>[1]['hub'] });
  kvSet('boards', null);
  kvSet('board-notes', { n1: { text: 'Bins on Tuesday', at: 1 } });
  let lose: 'cut' | 'proxy' | null = 'cut';
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const r = await app.request(url, init);
    if (lose === 'cut') throw new TypeError('network');
    return lose === 'proxy' ? new Response('<h1>Gateway timeout</h1>', { status: 504 }) : r;
  });
  const board = { version: 1, widgets: [{ id: 'n1', type: 'notes', size: 'm' }] } as unknown as Parameters<typeof addBoard>[1];
  const tried = { current: null };
  assert.ok('error' in (await addBoard('Media', board, tried, 'home')));
  lose = 'proxy';
  assert.ok('error' in (await addBoard('Media', board, tried, 'home')));
  lose = null;
  const made = await addBoard('Media', board, tried, 'home');
  assert.deepEqual(made, { id: 'media' });
  assert.equal((kvGet('boards') as unknown[]).length, 1);
  assert.deepEqual((kvGet('board-notes') as Record<string, { text: string }>)['media.n1'].text, 'Bins on Tuesday');

  lose = 'cut';
  await addBoard('Hall', board, tried);
  lose = null;
  const later = await addBoard('Hall', { ...board, columns: 2 } as typeof board, tried);
  assert.ok('id' in later);
  assert.equal((kvGet('boards') as { id: string; board: { columns?: number } }[]).find((b) => b.id === later.id)!.board.columns, 2, 'what was changed since is on the board that opens');
  kvSet('boards', null);
  kvSet('board-notes', null);
});
