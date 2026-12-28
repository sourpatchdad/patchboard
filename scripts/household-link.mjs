// Opening a household link in a real browser, on a server with a password:
// the question a signed-in browser gets, its answer, and what the device can
// reach afterward, up to its removal. Clicks and key presses only, because
// the browser decides what a form sends: a request made by hand carried the
// right Origin while the page's own form sent none.
//
// Part of check-household. `node scripts/household-link.mjs` runs it alone.

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { cleanVars, startServer } from './start-server.ts';

const PASSWORD = 'a made-up password';
// A plain http address on a home network, which a browser trusts less than localhost.
const LAN = 'patchboard.lan';

export async function checkHouseholdLink() {
  const server = await startServer({ only: cleanVars(), vars: { PATCHBOARD_PASSWORD: PASSWORD } });
  // Another site, holding a link someone gave away.
  let trap = '';
  const elsewhere = createServer((_, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(trap));
  await new Promise((r) => elsewhere.listen(0, '127.0.0.1', r));
  let browser;
  try {
    for (const options of [{ channel: 'chrome' }, { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' }, {}]) {
      try {
        browser = await chromium.launch({ ...options, args: [`--host-resolver-rules=MAP ${LAN} 127.0.0.1`] });
        break;
      } catch {}
    }
    assert(browser, 'Install Chrome/Chromium or set CHROMIUM_PATH');
    for (const base of [server.base, `http://${LAN}:${server.port}`]) {
      const signIn = async (page) => {
        await page.goto(base);
        await page.locator('input[type="password"]').click();
        await page.keyboard.type(PASSWORD);
        await page.keyboard.press('Enter');
        await page.locator('.masthead, .firstrun, [role="dialog"]').first().waitFor();
      };
      const get = (page, path) => page.evaluate((p) => fetch(p).then((r) => r.status), path);
      const listening = (page) => {
        const lines = { open: 0 };
        page.on('request', (r) => new URL(r.url()).pathname === '/api/events' && lines.open++);
        for (const end of ['requestfinished', 'requestfailed']) page.on(end, (r) => new URL(r.url()).pathname === '/api/events' && lines.open--);
        return lines;
      };
      const owner = await (await browser.newContext()).newPage();
      await signIn(owner);
      const start = owner.getByRole('button', { name: 'Open Patchboard' });
      if (base === server.base) {
        await start.click();
        await start.waitFor({ state: 'detached' });
      }
      // In Settings, Devices, as its owner does it.
      const add = async (name) => {
        await owner.goto(`${base}/settings?tab=devices`);
        await owner.locator('#device-name').click();
        await owner.keyboard.type(name);
        const [res] = await Promise.all([owner.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/household')), owner.getByRole('button', { name: 'Make a link' }).click()]);
        return res.json();
      };
      const made = await add('Kitchen tablet');

      // A signed-in browser is asked first, and can say no.
      const context = await browser.newContext();
      const tablet = await context.newPage();
      const lines = listening(tablet);
      await signIn(tablet);
      const session = (await context.cookies()).find((c) => c.name === 'pb_session');
      assert(session, 'signed in');
      const question = tablet.getByRole('heading', { name: 'Make this browser a household device?' });
      // The worker has to be in charge of the page before the link opens, or it never sees it.
      if (base === server.base) await tablet.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
      await tablet.goto(base + made.path);
      await question.waitFor();
      // An installed app keeps a page for when the server is away: Patchboard, never this question or its link.
      if (base === server.base) {
        const kept = await tablet.evaluate(async () => {
          await navigator.serviceWorker.ready;
          await new Promise((r) => setTimeout(r, 500));
          return (await caches.match('/'))?.text();
        });
        assert(kept?.includes('id="root"') && !kept.includes('household device'), 'the page kept for offline is Patchboard');
      }
      await tablet.getByRole('link', { name: 'Keep this browser as it is' }).click();
      await tablet.waitForURL(`${base}/`);
      assert.equal(await get(tablet, '/api/household'), 200, 'keeping the browser as it is keeps it signed in');
      assert(!(await context.cookies()).some((c) => c.name === 'pb_household'), 'and gives it no household cookie');

      // A link followed from another site comes without the sign-in at first. The question still shows.
      trap = `<!doctype html><a href="${base}${made.path}">Look at this</a>`;
      await tablet.goto(`http://127.0.0.1:${elsewhere.address().port}/`);
      await tablet.getByRole('link').click();
      await question.waitFor();
      assert(!(await context.cookies()).some((c) => c.name === 'pb_household'), 'a link on another site joins nothing by itself');

      // Another site can't answer for it: not with its own name, and not with none.
      for (const policy of ['origin', 'no-referrer']) {
        trap = `<!doctype html><meta name="referrer" content="${policy}"><form method="post" action="${base}${made.path}"><button>Win a prize</button></form>`;
        await tablet.goto(`http://127.0.0.1:${elsewhere.address().port}/`);
        const [answer] = await Promise.all([tablet.waitForResponse((r) => r.request().method() === 'POST'), tablet.getByRole('button').click()]);
        assert.equal(answer.status(), 403, `a form on another site is refused (${policy})`);
        assert(!(await context.cookies()).some((c) => c.name === 'pb_household'), 'and changes nothing');
      }

      // Yes: this browser becomes the device, and stops being the owner's.
      await tablet.goto(base + made.path);
      const [answer] = await Promise.all([tablet.waitForResponse((r) => r.request().method() === 'POST'), tablet.getByRole('button', { name: 'Make it a household device' }).click()]);
      assert.equal(answer.status(), 302, `Make it a household device is accepted (the page sent Origin: ${await answer.request().headerValue('origin')})`);
      await tablet.waitForURL(`${base}/`);
      for (const when of ['after joining', 'after a refresh']) {
        await tablet.locator('.board').first().waitFor();
        assert.equal(await get(tablet, '/api/snapshot'), 200, `it sees the boards ${when}`);
        for (const path of ['/api/household', '/api/setup', '/api/audit']) assert.equal(await get(tablet, path), 403, `${path} is closed to it ${when}`);
        assert(!(await context.cookies()).some((c) => c.name === 'pb_session'), `no sign-in is left in it ${when}`);
        await tablet.reload();
      }
      const old = await fetch(`${server.base}/api/household`, { headers: { cookie: `pb_session=${session.value}` } });
      assert.equal(old.status, 401, 'the sign-in it had is over on the server too');

      // A browser that was never signed in joins at once.
      const phoneMade = await add('Hall phone');
      const phone = await (await browser.newContext()).newPage();
      await phone.goto(base + phoneMade.path);
      await phone.waitForURL(`${base}/`);
      await phone.locator('.board').first().waitFor();
      assert.equal(await get(phone, '/api/household'), 403, 'a fresh browser is a household device too');

      // Removed: its live line ends at once, without a refresh, and stays ended.
      await tablet.locator('.board').first().waitFor();
      for (let i = 0; i < 50 && lines.open < 1; i++) await tablet.waitForTimeout(100);
      assert.equal(lines.open, 1, 'the device has one live line');
      await owner.goto(`${base}/settings?tab=devices`);
      await owner.locator('.device-pick').filter({ hasText: 'Kitchen tablet' }).click();
      const remove = owner.getByRole('button', { name: 'Remove device' });
      await owner.locator('.device-pick[aria-current="true"]').filter({ hasText: 'Kitchen tablet' }).waitFor();
      await remove.hover();
      await owner.mouse.down();
      await owner.locator('.device-pick').filter({ hasText: 'Kitchen tablet' }).waitFor({ state: 'detached' });
      await owner.mouse.up();
      await tablet.locator('.signin').waitFor({ timeout: 5000 });
      assert.equal(await tablet.locator('.board').count(), 0, 'the board leaves the screen');
      assert.equal(await get(tablet, '/api/snapshot'), 401);
      await tablet.waitForTimeout(500);
      assert.equal(lines.open, 0, 'no live line is left or opened again');
      await tablet.reload();
      await tablet.locator('.signin').waitFor();
      assert.equal(await get(tablet, '/api/snapshot'), 401, 'still removed after a refresh');
      await tablet.goto(base + made.path);
      await tablet.getByRole('heading', { name: 'This link no longer works' }).waitFor();
      assert.equal(await get(phone, '/api/snapshot'), 200, 'the other device is left alone');
      // Gone from the list, so the next address starts clean.
      await owner.evaluate((id) => fetch(`/api/household/${id}`, { method: 'DELETE', headers: { 'X-Patchboard': 'action' } }), phoneMade.id);
      for (const page of [owner, tablet, phone]) await page.context().close();
    }
  } finally {
    await browser?.close();
    elsewhere.close();
    await server.stop();
  }
  console.log('Household links: the question, both answers, another site refused, a fresh browser, and removal passed.');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await checkHouseholdLink();
