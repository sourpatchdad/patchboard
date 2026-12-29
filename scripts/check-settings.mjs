// Settings in a real browser, against an isolated demo database.
//
// Navigation: a link that opens a notification setup or the Homepage import
// does so once. Another tab or part can then be chosen and stays, an old
// #catalog link lands once, and Back leaves Settings instead of bouncing
// back to the link.
//
// Failed loads: each section that loads its own data (the weekly summary,
// thresholds, activity, saved secrets, API keys, Trakt and the catalog)
// says it can't reach Patchboard when its request fails, is cut off, or
// comes back as a proxy's page, instead of going blank or throwing, and
// Try again fills it in once Patchboard answers. A refusal with a reason
// shows the reason, and a failed save keeps the list. A proxy's 401 on the
// first load asks to sign in again.
//
// Failed reads and saves: when the saved app layout can't be read, Edit apps
// and an app's sheet don't open or save, and Try again carries on.
// When the shared look can't be read, a change made in a new browser waits,
// across page loads, and joins the look the server has once it is read.

import { chromium } from 'playwright-core';
import { startServer } from './start-server.ts';

const server = await startServer({ vars: { DEMO: '1' } });
const base = server.base;

let failed = 0;
let passed = 0;
function check(what, ok, detail = '') {
  if (ok) passed++;
  else {
    failed++;
    console.error(`FAIL ${what}${detail ? `: ${detail}` : ''}`);
  }
}

const params = (page) => new URL(page.url()).searchParams;
/** Wait until the address says what it should, then report whether it did. */
const settles = (page, test) => page.waitForURL((u) => test(new URL(u)), { timeout: 8000 }).then(() => true, () => false);
const CANT = "Can't reach Patchboard.";

let browser;
try {
  for (const options of [{ channel: 'chrome' }, { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' }, {}]) {
    try {
      browser = await chromium.launch(options);
      break;
    } catch {}
  }
  if (!browser) throw new Error('Install Chrome/Chromium or set CHROMIUM_PATH');
  const fresh = async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    return { context, page, errors };
  };

  // ---- Navigation
  {
    const { context, page, errors } = await fresh();
    await page.goto(`${base}/`);
    await page.goto(`${base}/settings?tab=connections&setup=ntfy`);
    check('a notification link lands on Alerts', await settles(page, (u) => u.searchParams.get('tab') === 'alerts'), page.url());
    await page.getByRole('link', { name: 'All connections', exact: true }).click();
    check('Connections can be chosen after that, and stays', await settles(page, (u) => u.searchParams.get('tab') === 'connections' && !u.searchParams.get('setup')), page.url());
    await page.waitForTimeout(500);
    check('and is still chosen a moment later', params(page).get('tab') === 'connections', page.url());
    await page.goBack();
    check('Back returns to Alerts', await settles(page, (u) => u.searchParams.get('tab') === 'alerts'), page.url());
    await page.goBack();
    check('Back again leaves Settings', await settles(page, (u) => u.pathname === '/'), page.url());

    await page.goto(`${base}/settings?tab=connections&part=apps&import=homepage`);
    check('the import sheet opens', await page.locator('[role=dialog], dialog[open]').first().waitFor({ timeout: 8000 }).then(() => true, () => false));
    await page.keyboard.press('Escape');
    await page.locator('.settings-list').getByRole('link', { name: 'Backup', exact: true }).click();
    check('from the Homepage import, another part can be chosen and stays', await settles(page, (u) => u.searchParams.get('part') === 'backup' && !u.searchParams.get('import')), page.url());
    await page.locator('.settings-list').getByRole('link', { name: 'Look', exact: true }).click();
    check('and another tab', await settles(page, (u) => (u.searchParams.get('tab') ?? 'look') === 'look'), page.url());

    await page.goto(`${base}/`);
    await page.goto(`${base}/settings#catalog`);
    check('an old #catalog link opens Connections, Apps', await settles(page, (u) => u.searchParams.get('tab') === 'connections' && u.searchParams.get('part') === 'apps'), page.url());
    await page.locator('.settings-list').getByRole('link', { name: 'Alerts', exact: true }).click();
    check('then another tab can be chosen and stays', await settles(page, (u) => u.searchParams.get('tab') === 'alerts'), page.url());
    await page.waitForTimeout(500);
    check('without #catalog bringing Apps back', params(page).get('tab') === 'alerts', page.url());
    await page.goBack();
    check('Back from there returns to Apps', await settles(page, (u) => u.searchParams.get('part') === 'apps'), page.url());
    await page.goBack();
    check('and Back again leaves Settings', await settles(page, (u) => u.pathname === '/'), page.url());

    await page.goto(`${base}/settings?import=homepage`);
    check('the import link alone opens Connections, Apps', await settles(page, (u) => u.searchParams.get('tab') === 'connections' && u.searchParams.get('part') === 'apps'), page.url());
    check('no page errors while navigating', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // ---- A key typed for a connection is never dropped without a question
  {
    const { context, page, errors } = await fresh();
    // The demo locks its forms; nothing typed here is ever sent.
    await page.route('**/api/setup/integrations', async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...(await a.json()), demo: false } }); });
    await page.goto(`${base}/settings?tab=connections&setup=sonarr`);
    const key = page.locator('#int-sonarr .setup-form input[type=password]').first();
    const asks = page.getByRole('alertdialog', { name: 'Leave without saving?' });
    await key.waitFor();
    if (await key.isEnabled()) {
      await key.fill('made-up-key');
      for (const [how, press] of [
        ['another section', () => page.locator('.settings-list').getByRole('link', { name: 'Look', exact: true }).click()],
        ['another connection', () => page.locator('#int-radarr .integration-end .text-button').click()],
        ['Escape', () => key.press('Escape')],
      ]) {
        await press();
        check(`a typed key: ${how} asks first`, await asks.waitFor({ timeout: 4000 }).then(() => true, () => false));
        await asks.getByRole('button', { name: 'Keep editing' }).click();
        check(`and Keep editing keeps it (${how})`, (await key.inputValue()) === 'made-up-key');
      }
      await page.locator('.settings-list').getByRole('link', { name: 'Look', exact: true }).click();
      await asks.getByRole('button', { name: 'Leave without saving' }).click();
      check('leaving goes where it was going', await settles(page, (u) => (u.searchParams.get('tab') ?? 'look') === 'look'), page.url());
      await page.goto(`${base}/settings?tab=connections&setup=sonarr`);
      await key.waitFor();
      await page.locator('.settings-list').getByRole('link', { name: 'Look', exact: true }).click();
      check('an untouched form asks nothing', await settles(page, (u) => (u.searchParams.get('tab') ?? 'look') === 'look'), page.url());
    } else check('the form can be typed in here', false);
    check('no page errors in the form', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  // ---- The list: beside the section on a wide screen, a page of its own on a phone
  {
    const { context, page, errors } = await fresh();
    await page.goto(`${base}/settings`);
    await page.locator('.settings-list').waitFor();
    check('a wide screen opens on Look, marked in the list', (await page.locator('.settings-list [aria-current=page]').textContent()) === 'Look');
    check('the list names all nine sections', (await page.locator('.settings-list a').count()) === 9);
    await page.goto(`${base}/settings?tab=connections&part=access`);
    check('an address from before opens its section', await page.locator('.settings-list [aria-current=page]').textContent().then((x) => x === 'Sign-in and keys'));
    check('no page errors in the list', errors.length === 0, errors.join(' | '));
    await context.close();
  }
  for (const width of [402, 360]) {
    const context = await browser.newContext({ viewport: { width, height: 874 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.goto(`${base}/`);
    await page.goto(`${base}/settings`);
    await page.locator('.settings-list').waitFor();
    check(`${width}: a phone opens on the list alone`, (await page.locator('.settings-main').count()) === 0 && (await page.locator('.settings-list a').count()) === 9);
    const low = await page.locator('.settings-list a').evaluateAll((all) => Math.min(...all.map((e) => e.getBoundingClientRect().height)));
    check(`${width}: every row is a whole fingertip`, low >= 44, `${low}px`);
    await page.locator('.settings-list').getByRole('link', { name: 'Backup', exact: true }).tap();
    check(`${width}: a row opens its section`, await settles(page, (u) => u.searchParams.get('part') === 'backup'), page.url());
    await page.locator('.settings-main').waitFor();
    check(`${width}: named at the top, with the focus`, await page.evaluate(() => document.activeElement?.matches('h1') && document.activeElement.textContent === 'Backup' && scrollY === 0));
    await page.locator('.settings-back').tap();
    await page.locator('.settings-list').waitFor();
    check(`${width}: Settings goes back to the list, on the row it left`, await page.evaluate(() => document.activeElement?.textContent === 'Backup'), await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120)));
    await page.goBack();
    check(`${width}: Back from there leaves Settings`, await settles(page, (u) => u.pathname === '/'), page.url());
    await page.goto(`${base}/settings?tab=alerts`);
    await page.locator('.settings-back').tap();
    check(`${width}: from a link straight to a section, Settings opens the list`, await settles(page, (u) => u.pathname === '/settings' && !u.search), page.url());
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(`${width}: nothing runs off the side`, wide <= 0, `${wide}px`);
    await context.close();
  }

  // ---- Failed loads
  const SECTIONS = [
    { api: '/api/digest', url: '/settings?tab=alerts', name: 'the weekly summary' },
    { api: '/api/setup/thresholds', url: '/settings?tab=alerts', name: 'thresholds' },
    { api: '/api/audit', url: '/settings?tab=activity', name: 'activity' },
    { api: '/api/secrets', url: '/settings?tab=connections&part=access', name: 'saved secrets' },
    { api: '/api/keys', url: '/settings?tab=connections&part=access', name: 'API keys' },
    { api: '/api/trakt', url: '/settings?tab=connections', name: 'Trakt' },
    { api: '/api/catalog/audit', url: '/settings?tab=connections&part=apps', name: 'the catalog' },
    { api: '/api/setup/integrations', url: '/settings?tab=connections', name: 'connections' },
    { api: '/api/household', url: '/settings?tab=devices', name: 'devices' },
  ];
  const FAILURES = {
    'a server error': (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Something went wrong in Patchboard. The server log has the details."}' }),
    'a dropped request': (r) => r.abort(),
    "a proxy's page": (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<html>Sign in to your proxy</html>' }),
  };
  for (const [how, answer] of Object.entries(FAILURES)) {
    for (const s of SECTIONS) {
      const { context, page, errors } = await fresh();
      await page.route(`**${s.api}`, answer);
      await page.goto(`${base}${s.url}`);
      const shown = await page.locator('.crit-text', { hasText: CANT }).first().waitFor({ timeout: 8000 }).then(() => true, () => false);
      check(`${s.name}, after ${how}, says it can't reach Patchboard`, shown);
      if (how === 'a dropped request') {
        // Patchboard answers again: Try again fills the section without a reload.
        await page.unroute(`**${s.api}`);
        const line = page.locator('.load-failed').first();
        await line.getByRole('button', { name: 'Try again' }).click();
        const gone = await line.waitFor({ state: 'detached', timeout: 8000 }).then(() => true, () => false);
        check(`${s.name}, Try again fills it in once Patchboard answers`, gone);
      }
      check(`${s.name}, after ${how}, throws nothing`, errors.length === 0, errors.join(' | '));
      await context.close();
    }
  }

  {
    // A proxy in front of Patchboard whose own sign-in has ended answers 401 with its own page.
    const { context, page } = await fresh();
    await page.route('**/api/snapshot', (r) => r.fulfill({ status: 401, contentType: 'text/html', body: '<html>Sign in</html>' }));
    await page.goto(`${base}/`);
    const fatal = page.locator('.fatal[role="alert"]');
    check("a proxy's 401 asks to sign in again", await fatal.getByRole('heading', { name: 'Sign in again' }).waitFor({ timeout: 8000 }).then(() => true, () => false));
    check('and offers Reload now', await fatal.getByRole('button', { name: 'Reload now' }).isVisible());
    await context.close();
  }

  {
    const { context, page } = await fresh();
    await page.route('**/api/keys', (r) => r.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"A household device can\'t see this."}' }));
    await page.goto(`${base}/settings?tab=connections&part=access`);
    check('a refusal shows its own reason', await page.locator('.crit-text', { hasText: "A household device can't see this." }).first().waitFor({ timeout: 8000 }).then(() => true, () => false));
    await context.close();
  }

  {
    const { context, page } = await fresh();
    await page.goto(`${base}/settings?tab=connections&part=access`);
    await page.locator('text=Saved secrets').first().waitFor();
    await page.route('**/api/secrets/**', (r) => r.abort());
    const before = await page.locator('.keys li').count();
    await page.getByLabel('Key name', { exact: true }).fill('SYNTHETIC');
    await page.getByLabel('Key', { exact: true }).fill('synthetic-value');
    await page.getByRole('button', { name: 'Save key' }).click();
    check('a failed save says so', await page.locator('.crit-text', { hasText: CANT }).first().waitFor({ timeout: 8000 }).then(() => true, () => false));
    check('and keeps the list it showed', (await page.locator('.keys li').count()) === before);
    await context.close();
  }

  // ---- A read that failed is never saved over what the server holds
  const put = async (path, data) => {
    const res = await fetch(base + path, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' }, body: JSON.stringify(data) });
    if (!res.ok) throw new Error(`${path}: ${await res.text()}`);
  };
  const get = async (path) => (await fetch(base + path)).json();
  const BAD = {
    'cut off': (r) => r.abort('connectionreset'),
    'a proxy page': (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Sign in</h1>' }),
    'an error': (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Internal"}' }),
    'an answer without it': (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }),
  };
  /** A page whose reads of one address fail while `page.bad` names a way. */
  const failing = async (path, how) => {
    const f = await fresh();
    f.page.bad = how;
    f.page.asked = 0;
    await f.page.route(`**${path}`, (r) => {
      if (r.request().method() !== 'GET' || !f.page.bad) return r.continue();
      f.page.asked++;
      return BAD[f.page.bad](r);
    });
    return f;
  };
  const until = async (test, ms = 12_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (await test()) return true;
    return false;
  };

  // The app layout, with a live number set up on one app.
  {
    const { groups } = (await get('/api/snapshot')).catalog;
    const live = { title: 'Plex', url: 'http://plex.example/x', headers: {}, interval: 60, fields: [{ label: 'Streams', path: 'a', format: 'number' }] };
    await put('/api/app-order', { groups: groups.map((g) => g.name), apps: Object.fromEntries(groups.map((g) => [g.name, g.services.map((x) => x.name)])), stats: { Plex: live } });
    const whole = JSON.stringify(await get('/api/app-order'));
    const same = async () => JSON.stringify(await get('/api/app-order')) === whole;
    const other = groups.flatMap((g) => g.services).find((x) => x.name !== 'Plex').name;
    const cant = (page) => page.locator('.apps-page > .load-failed');
    const shows = (at) => at.first().waitFor({ timeout: 8000 }).then(() => true, () => false);
    for (const how of Object.keys(BAD)) {
      const { context, page, errors } = await failing('/api/app-order', how);
      await page.goto(`${base}/apps`);
      await page.getByRole('button', { name: 'Edit apps', exact: true }).first().click();
      check(`Edit apps says the layout didn't load (${how})`, await shows(cant(page)));
      check(`and doesn't open on a layout without live numbers (${how})`, (await page.locator('.arrange-bar').count()) === 0);
      // If it opened anyway, saving is what loses them.
      if (await page.locator('.arrange-bar').count()) await page.locator('.arrange-bar .board-save').click();
      await page.waitForTimeout(400);
      check(`the saved layout is untouched (${how})`, await same());
      page.bad = '';
      await page.locator('.load-failed button').click({ timeout: 3000 }).catch(() => {});
      check(`Try again opens Edit apps (${how})`, await shows(page.locator('.arrange-bar')));
      check(`and the message goes (${how})`, (await cant(page).count()) === 0);
      await page.locator('.arrange-bar .board-save').click({ timeout: 3000 }).catch(() => {});
      await page.locator('.arrange-bar').waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
      check(`saving then keeps the live number (${how})`, !!(await get('/api/app-order')).stats?.Plex);
      check(`no script errors (${how})`, !errors.length, errors.join());
      await put('/api/app-order', JSON.parse(whole));
      await context.close();
    }
    // Another device adds an app after the failure, and this page never hears of it: Try again and Save keep both.
    {
      const { context, page } = await failing('/api/app-order', 'cut off');
      await page.route('**/api/events', (r) => r.abort());
      await page.goto(`${base}/apps`);
      await page.getByRole('button', { name: 'Edit apps', exact: true }).first().click();
      await shows(cant(page));
      const added = JSON.parse(whole);
      const group = added.groups[0];
      added.added = [...(added.added ?? []), { name: 'Added later', group, href: 'http://later.example' }];
      added.apps[group].push('Added later');
      added.stats['Added later'] = { ...live, title: 'Added later' };
      added.phone = { groups: [...added.groups].reverse(), apps: {} };
      await put('/api/app-order', added);
      page.bad = '';
      await page.locator('.load-failed button').click();
      await shows(page.locator('.arrange-bar'));
      await page.locator('.arrange-bar .board-save').click();
      await page.locator('.arrange-bar').waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
      const now = await get('/api/app-order');
      check('an app another device added meanwhile keeps its live number', !!now.stats?.['Added later'] && !!now.stats?.Plex && now.apps[group].includes('Added later'), JSON.stringify(Object.keys(now.stats ?? {})));
      check('and the phone order saved there stays', now.phone?.groups?.[0] === added.phone.groups[0], JSON.stringify(now.phone));
      await put('/api/app-order', JSON.parse(whole));
      await context.close();
    }
    // Another device saves while Edit apps is open: Save asks which to keep, and nothing is replaced before that.
    for (const [pick, mine] of [['Use theirs and discard mine', false], ['Save mine over theirs', true]]) {
      const { context, page } = await fresh();
      await page.goto(`${base}/apps`);
      await page.getByRole('button', { name: 'Edit apps', exact: true }).first().click();
      await page.locator('.arrange-bar').waitFor();
      const theirs = JSON.parse(whole);
      theirs.groups.reverse();
      await put('/api/app-order', theirs);
      const saved = JSON.stringify(await get('/api/app-order'));
      await page.locator('.arrange-bar .board-save').click();
      const ask = page.getByRole('alertdialog');
      check(`Save asks when another device saved meanwhile (${pick})`, await shows(ask));
      check(`and nothing is replaced yet (${pick})`, JSON.stringify(await get('/api/app-order')) === saved);
      await ask.getByRole('button', { name: 'Go back to my changes' }).click();
      check(`going back keeps the draft (${pick})`, (await page.locator('.arrange-bar').count()) === 1);
      await page.locator('.arrange-bar .board-save').click();
      await ask.getByRole('button', { name: pick }).click();
      await page.locator('.arrange-bar').waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
      check(`${pick} does that`, (JSON.stringify(await get('/api/app-order')) === saved) !== mine);
      await put('/api/app-order', JSON.parse(whole));
      await context.close();
    }
    // Pressed twice, and the first answer comes last: it doesn't open the editor over what was done since.
    {
      const { context, page } = await fresh();
      let first = true;
      await page.route('**/api/app-order', async (r) => {
        if (first) {
          first = false;
          await new Promise((go) => setTimeout(go, 2500));
        }
        await r.continue();
      });
      await page.goto(`${base}/apps`);
      const edit = page.getByRole('button', { name: 'Edit apps', exact: true }).first();
      await edit.click();
      await edit.click();
      await page.locator('.arrange-bar').getByRole('button', { name: 'Cancel', exact: true }).click();
      await page.waitForTimeout(3000);
      check('a slow answer to an earlier press opens nothing', (await page.locator('.arrange-bar').count()) === 0);
      await context.close();
    }
    // One app's sheet: opened from a link that couldn't read the layout, then a read that fails at Done.
    const { context, page } = await failing('/api/app-order', 'cut off');
    await page.goto(`${base}/apps?app=Plex`);
    check("an app's sheet waits for the saved layout", (await shows(cant(page))) && (await page.locator('.widget-settings').count()) === 0);
    page.bad = '';
    await page.locator('.load-failed button').click({ timeout: 3000 }).catch(() => {});
    check('and Try again opens it', await shows(page.locator('.widget-settings')));
    await page.goto(`${base}/apps?app=${encodeURIComponent(other)}`);
    await page.locator('.widget-settings').waitFor();
    for (const how of Object.keys(BAD)) {
      page.bad = how;
      const before = page.asked;
      // The words from the time before don't count.
      await page.evaluate(() => document.querySelector('.widget-settings [role="alert"]')?.setAttribute('data-old', ''));
      await page.locator('.widget-settings').getByRole('button', { name: 'Done', exact: true }).click({ timeout: 3000 }).catch(() => {});
      await until(() => page.asked > before);
      await page.waitForTimeout(500);
      check(`Done says it couldn't read the layout (${how})`, await shows(page.locator('.widget-settings [role="alert"]:not([data-old])')));
      check(`and nothing is saved (${how})`, await same());
    }
    // Another device's live number arrives while the sheet waits: Done lays this one app over it.
    const more = JSON.parse(whole);
    more.stats.Plex = { ...live, interval: 120 };
    await put('/api/app-order', more);
    page.bad = '';
    await page.locator('.widget-settings').getByRole('button', { name: 'Done', exact: true }).click({ timeout: 3000 }).catch(() => {});
    await page.locator('.widget-settings').waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
    check("Done after that keeps the other device's newer live number", (await get('/api/app-order')).stats?.Plex?.interval === 120);
    await context.close();
    await fetch(`${base}/api/app-order`, { method: 'DELETE', headers: { 'X-Patchboard': 'action' } });
  }
  // ---- Saves that never arrive: the reason shows and the button works again
  for (const how of ['cut off', 'a proxy page']) {
    const { context, page, errors } = await fresh();
    await page.route('**/api/**', (r) => (r.request().method() === 'GET' ? r.fallback() : how === 'cut off' ? r.abort('connectionreset') : r.fulfill({ status: 502, contentType: 'text/html', body: '<h1>Bad gateway</h1>' })));
    const alert = () => page.locator('[role=alert]').filter({ visible: true }).first().waitFor({ timeout: 8000 }).then(() => true, () => false);
    await page.goto(`${base}/settings?tab=devices`);
    await page.locator('#device-name').fill('Hall tablet');
    const link = page.getByRole('button', { name: 'Make a link' });
    await link.click();
    check(`a device that couldn't be added says why (${how})`, await alert());
    check(`and keeps its name, with the button ready (${how})`, (await page.locator('#device-name').inputValue()) === 'Hall tablet' && (await link.isEnabled()));
    await page.goto(`${base}/settings`);
    const name = page.locator('input[maxlength]').first();
    await name.fill('Other');
    await name.press('Enter');
    await name.blur();
    check(`a server name that wasn't saved says why (${how})`, await alert());
    check(`no script errors (${how})`, !errors.length, errors.join());
    await context.close();
  }

  // A switch that was saved while its answer got lost shows what the server holds.
  {
    const { context, page, errors } = await fresh();
    const before = (await get('/api/household-settings')).names;
    if (!(await get('/api/household')).length) await fetch(`${base}/api/household`, { method: 'POST', headers: { 'X-Patchboard': 'action', 'Content-Type': 'application/json' }, body: '{"name":"Hall tablet"}' });
    await page.route('**/api/household-settings', async (r) => {
      if (r.request().method() === 'GET') return r.fallback();
      await r.fetch();
      await r.abort('connectionreset');
    });
    await page.goto(`${base}/settings?tab=devices`);
    const box = page.locator('.device-names input');
    await box.click();
    await page.locator('[role=alert]').filter({ visible: true }).first().waitFor({ timeout: 8000 }).catch(() => {});
    check('a switch saved without an answer shows what was saved', (await get('/api/household-settings')).names === !before && (await until(async () => (await box.isChecked()) === !before)));
    check('and throws nothing', !errors.length, errors.join());
    await put('/api/household-settings', { names: before });
    await context.close();
  }

  // A link to one connection works with the list already open: Jump to's here.
  {
    const { context, page } = await fresh();
    await page.goto(`${base}/settings?tab=connections`);
    await page.locator('.integration').first().waitFor();
    await page.keyboard.press('Control+k');
    await page.locator('.palette-input').fill('connect emby');
    await page.locator('.palette-results [role=option]').first().waitFor();
    await page.keyboard.press('Enter');
    check('a link to a connection opens it with the list on screen', await page.locator('.integration.is-open').waitFor({ timeout: 4000 }).then(() => true, () => false), page.url());
    await context.close();
  }

  // A board with a header of its own: Edit header leads there, not to choices that change nothing.
  {
    const was = await get('/api/boards/home');
    await put('/api/boards/home', { ...was.board, look: { header: { status: 'small', server: 'hidden', clock: 'small', weather: 'hidden' } } });
    const { context, page, errors } = await fresh();
    await page.goto(`${base}/`);
    await page.getByRole('button', { name: 'Board options', exact: true }).click();
    await page.getByRole('button', { name: 'Edit header', exact: true }).click();
    await page.getByText('This board has its own header, the same on every device.').waitFor({ timeout: 4000 }).catch(() => {});
    check("Edit header says the board has its own, and shows none of this browser's", (await page.locator('.header-panel').getByText('This board has its own header').count()) === 1 && !(await page.locator('.header-panel input').count()));
    await page.getByRole('button', { name: "Edit this board's header", exact: true }).click();
    check('and opens the look of the board, being arranged', await page.locator('.look-tray').waitFor({ timeout: 8000 }).then(() => page.locator('.board-wrap.is-arranging').isVisible(), () => false));
    check('and throws nothing', !errors.length, errors.join());
    await context.close();
    // On a phone the panel is longer than the screen: it opens at the header's choices.
    const small = await browser.newContext({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true });
    const phone = await small.newPage();
    await phone.goto(`${base}/`);
    await phone.getByRole('button', { name: 'Board options', exact: true }).tap();
    await phone.getByRole('button', { name: 'Edit header', exact: true }).tap();
    await phone.getByRole('button', { name: "Edit this board's header", exact: true }).tap();
    const box = phone.locator('.look-tray').getByLabel('Show weather', { exact: true });
    await box.waitFor({ timeout: 8000 }).catch(() => {});
    await phone.waitForTimeout(600);
    check("and on a phone the header's choices are in view", await box.evaluate((e) => (({ top, bottom }) => top > 0 && bottom < innerHeight && !!e.closest('label').contains(document.elementFromPoint(e.getBoundingClientRect().x + 4, (top + bottom) / 2)))(e.getBoundingClientRect())).catch(() => false));
    await small.close();
    if (was.custom) await put('/api/boards/home', was.board);
    else await fetch(`${base}/api/boards/home`, { method: 'DELETE', headers: { 'X-Patchboard': 'action' } });
  }

  // The look every new browser starts from.
  {
    const saved = { theme: 'forest', density: 'compact', font: 'system', homeServer: 'hidden' };
    const stored = async () => (await get('/api/appearance')).appearance;
    const kept = (a, but = {}) => Object.entries({ ...saved, ...but }).every(([k, v]) => a?.[k] === v);
    const dark = (page) => page.getByRole('button', { name: 'Dark', exact: true }).first();
    for (const how of Object.keys(BAD)) {
      await put('/api/appearance', saved);
      const { context, page, errors } = await failing('/api/appearance', how);
      await page.goto(`${base}/settings?tab=look`);
      await dark(page).click();
      await page.waitForTimeout(1500);
      check(`a change after a failed read leaves the saved look alone (${how})`, kept(await stored()), JSON.stringify(await stored()));
      check(`and still shows here (${how})`, (await page.evaluate(() => document.documentElement.dataset.scheme)) === 'dark');
      // Closed and opened again before the server answers: still not a look of its own.
      await page.reload();
      await page.getByRole('button', { name: 'Light', exact: true }).first().click();
      await page.waitForTimeout(1500);
      check(`nor after loading the page again (${how})`, kept(await stored()), JSON.stringify(await stored()));
      // Someone saves another theme meanwhile. It counts, and so does the change made here.
      await put('/api/appearance', { ...saved, theme: 'dusk' });
      page.bad = '';
      check(`the change joins the look the server has once it's read (${how})`, await until(async () => (await stored()).scheme === 'light', 30_000));
      check(`which keeps the rest of it (${how})`, kept(await stored(), { theme: 'dusk' }), JSON.stringify(await stored()));
      check(`and this browser takes it (${how})`, await until(() => page.evaluate(() => JSON.parse(localStorage.getItem('pb-appearance')).theme === 'dusk' && !localStorage.getItem('pb-appearance-waiting'))));
      check(`no script errors (${how})`, !errors.length, errors.join());
      await context.close();
    }
    // The color picker changes one color, and only that one.
    {
      const custom = { bg: '#ffffff', ink: '#222222', accent: '#cc0000' };
      await put('/api/appearance', { ...saved, theme: 'custom', custom });
      const { context, page } = await failing('/api/appearance', 'cut off');
      await page.goto(`${base}/settings?tab=look`);
      await page.getByRole('button', { name: 'Custom', exact: true }).first().click();
      await page.locator('.custom-builder input[type="color"]').nth(2).fill('#00aaff');
      page.bad = '';
      await until(async () => (await stored()).custom?.accent === '#00aaff', 30_000);
      const now = (await stored()).custom;
      check('one custom color changed after a failed read leaves the others', now?.bg === custom.bg && now?.ink === custom.ink && now?.accent === '#00aaff', JSON.stringify(now));
      await context.close();
    }
    // Nothing changed here: the look arrives late, and nothing is sent.
    await put('/api/appearance', saved);
    const late = await failing('/api/appearance', 'cut off');
    let sent = 0;
    late.page.on('request', (r) => r.method() === 'PUT' && r.url().endsWith('/api/appearance') && sent++);
    await late.page.goto(`${base}/`);
    await until(() => late.page.asked > 0);
    late.page.bad = '';
    check('a look that loads late is taken', await until(() => late.page.evaluate(() => JSON.parse(localStorage.getItem('pb-appearance') ?? '{}').theme === 'forest')));
    await late.page.waitForTimeout(1000);
    check('without sending anything back', sent === 0);
    // A browser with a look of its own works as before: no read, and a change is shared.
    const asked = late.page.asked;
    await late.page.goto(`${base}/settings?tab=look`);
    await dark(late.page).click();
    check('a browser with its own look shares a change', await until(async () => (await stored()).scheme === 'dark'));
    check('and keeps the rest', kept(await stored()) && late.page.asked === asked);
    // One that can't be read is not a look of its own.
    await late.page.evaluate(() => localStorage.setItem('pb-appearance', '{"theme":'));
    late.page.bad = 'cut off';
    await late.page.reload();
    await late.page.getByRole('button', { name: 'Light', exact: true }).first().click();
    await late.page.waitForTimeout(1500);
    check("a damaged copy here isn't saved over the shared look", kept(await stored()), JSON.stringify(await stored()));
    await late.context.close();
  }
} finally {
  await browser?.close();
  await server.stop();
}
if (failed) {
  console.error(`${failed} of ${failed + passed} Settings checks failed.`);
  process.exit(1);
}
console.log(`Settings holds up: ${passed} checks of navigation, failed loads in nine sections three ways, a refusal, a failed save, and saves after a failed read.`);
