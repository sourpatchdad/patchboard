// Who gets left behind: the keyboard after what it was on is gone, two fingers
// that want the page larger, high-contrast colors that drop a background, and a
// finger that can't drag. Run by check-accessibility.mjs, or on its own:
//   npm run build && node scripts/reach-cases.mjs
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { startServer } from './start-server.ts';

const STEP = 8000;

export async function reachCases(browser, base) {
  const wrong = [];
  const run = async (name, options, work) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', reducedMotion: 'reduce', ...options });
    context.setDefaultTimeout(STEP);
    const page = await context.newPage();
    const say = (ok, what) => ok || wrong.push(`${name}: ${what}`);
    page.on('pageerror', (e) => wrong.push(`${name}: ${e.message}`));
    let late;
    try {
      await Promise.race([work(page, say), new Promise((_, no) => (late = setTimeout(() => no(new Error('took more than 45 seconds')), 45_000)))]);
    } catch (e) {
      wrong.push(`${name}: ${e.message.split('\n')[0]}`);
    } finally {
      clearTimeout(late);
      await Promise.race([context.close(), new Promise((go) => setTimeout(go, 10_000))]).catch(() => {});
    }
  };
  const settle = (page) => page.waitForTimeout(150);
  const ACTION = { 'Content-Type': 'application/json', 'X-Patchboard': 'action' };
  /** A board no other case touches. */
  const ownBoard = async () => {
    const board = { version: 1, name: 'A case', columns: 3, widgets: ['now', 'changes', 'upcoming'].map((type) => ({ id: type, type, size: 'm' })) };
    const r = await fetch(`${base}/api/boards`, { method: 'POST', headers: ACTION, body: JSON.stringify(board) });
    if (!r.ok) throw new Error(`no board: ${r.status} ${await r.text()}`);
    return { id: (await r.json()).id, board };
  };
  const removeOne = async (page) => {
    await page.getByRole('button', { name: /^Remove / }).first().focus();
    await page.keyboard.press('Enter');
  };
  const slowSaves = (page) => page.route('**/api/boards/*', async (r) => {
    if (r.request().method() === 'PUT') await new Promise((go) => setTimeout(go, 1500));
    await r.continue();
  });
  /** Where the keyboard is, in words. */
  const at = (page) => page.evaluate(() => {
    const e = document.activeElement;
    return !e || e === document.body ? 'the page' : `${e.tagName.toLowerCase()} ${(e.getAttribute('aria-label') || e.textContent || e.id).trim().slice(0, 40)}`;
  });
  const kept = async (page, say, after) => {
    await settle(page);
    say((await at(page)) !== 'the page', `focus falls to the page after ${after}`);
  };
  const dialog = async (page, say, step) => {
    const d = page.locator('[role=dialog]');
    await d.waitFor();
    await settle(page);
    say((await d.getAttribute('aria-modal')) === 'true', `${step} isn't a modal dialog`);
    for (const key of ['Shift+Tab', 'Tab', 'Tab']) {
      await page.keyboard.press(key);
      say(await d.evaluate((el) => el.contains(document.activeElement)), `${step}: ${key} leaves the dialog`);
    }
    say(await page.evaluate(() => !!document.querySelector('[role=dialog]') && [...document.querySelectorAll('main')].every((m) => m.closest('[inert]') || m.querySelector('[role=dialog], [inert]'))), `${step}: the page behind it is live`);
  };
  const locked = (page) => page.evaluate(() => document.documentElement.classList.contains('is-locked') || !!document.querySelector('.topbar')?.closest('[inert]'));

  await Promise.all([
    run('Add widget', {}, async (page, say) => {
      await page.goto(base);
      const add = page.locator('.board-act-add');
      await add.click();
      await dialog(page, say, 'the gallery');
      // One that comes in more than one size, so it opens on its own page.
      const card = page.locator('.gallery-card button').filter({ has: page.locator('strong', { hasText: /^\s*Notes/ }) }).first();
      await card.click();
      await page.getByRole('button', { name: 'All widgets' }).waitFor();
      await dialog(page, say, 'a widget');
      await page.getByRole('button', { name: 'All widgets' }).click();
      await page.locator('.gallery-grid').first().waitFor();
      await dialog(page, say, 'the gallery again');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('[role=dialog]'), null, { timeout: 2000 }).catch(() => say(false, "Escape doesn't close the gallery after All widgets"));
      if (await page.locator('[role=dialog]').count()) return;
      await kept(page, say, 'closing the gallery');
      say(!(await locked(page)), 'the page stays out of reach after the gallery');
      await page.locator('.board-acts, .board-bar').getByRole('button', { name: 'Add widget' }).first().click();
      await card.click();
      await page.getByRole('button', { name: 'All widgets' }).waitFor();
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('[role=dialog]'));
      await kept(page, say, 'Escape from a widget');
      say(!(await locked(page)), 'the page stays out of reach after a widget');
    }),
    run('Arrange', {}, async (page, say) => {
      await page.goto(base);
      await page.getByRole('button', { name: 'Arrange board' }).click();
      const cells = page.locator('.cell-remove');
      await cells.first().waitFor();
      const n = await cells.count();
      for (const i of [0, Math.floor(n / 2), n - 2]) {
        const b = cells.nth(i);
        const name = await b.getAttribute('aria-label');
        await b.focus();
        await page.keyboard.press('Enter');
        await kept(page, say, name);
        const undo = page.locator('.board-turn button').first();
        await undo.focus();
        await page.keyboard.press('Enter');
        await kept(page, say, `Undo of "${name}"`);
      }
    }),
    run('Leaving', {}, async (page, say) => {
      page.on('dialog', (d) => (wrong.push("Leaving: the browser's own dialog showed"), d.dismiss()));
      await page.goto(base);
      await page.getByRole('button', { name: 'Arrange board' }).click();
      await page.getByRole('button', { name: /^Remove / }).first().focus();
      await page.keyboard.press('Enter');
      const link = page.getByRole('link', { name: 'Server', exact: true }).first();
      const ask = page.getByRole('alertdialog', { name: 'Leave without saving?' });
      await link.click();
      await ask.waitFor();
      say(new URL(page.url()).pathname === '/', 'the page left before the answer');
      await settle(page);
      say((await at(page)) === 'button Keep editing', `the keyboard starts on ${await at(page)}`);
      await page.keyboard.press('Escape');
      await ask.waitFor({ state: 'detached' });
      say(await page.locator('.board-bar').isVisible(), 'Escape lost the draft');
      await kept(page, say, 'staying');
      await link.click();
      await ask.getByRole('button', { name: 'Leave without saving' }).click();
      await page.waitForURL('**/server');
      say((await ask.count()) === 0, 'the question stays after leaving');
    }),
    run('Leaving mid-save', {}, async (page, say) => {
      const b = await ownBoard();
      await page.goto(`${base}/b/${b.id}?arrange=1&back=${encodeURIComponent('/settings?tab=devices')}`);
      await removeOne(page);
      await slowSaves(page);
      const ask = page.getByRole('alertdialog', { name: 'Leave without saving?' });
      await page.locator('.board-bar .board-save').click();
      await page.getByRole('link', { name: 'Stacks', exact: true }).first().click();
      await ask.waitFor();
      // The save lands under the question: nothing is left to lose, so it goes and so do they.
      await ask.waitFor({ state: 'detached' });
      await page.waitForURL((u) => u.pathname !== `/b/${b.id}`);
      say((await ask.count()) === 0, 'the question came along to the next page');
    }),
    run('Saving a board opened from Devices', {}, async (page, say) => {
      const b = await ownBoard();
      await page.goto(`${base}/b/${b.id}?arrange=1&back=${encodeURIComponent('/settings?tab=devices')}`);
      await removeOne(page);
      await page.locator('.board-bar .board-save').click();
      await page.waitForURL('**/settings?tab=devices');
      say((await page.getByRole('alertdialog').count()) === 0, 'a saved board still asks');
    }),
    run('Two versions', {}, async (page, say) => {
      const b = await ownBoard();
      await page.goto(`${base}/b/${b.id}?arrange=1`);
      await removeOne(page);
      const theirs = await fetch(`${base}/api/boards/${b.id}`, { method: 'PUT', headers: ACTION, body: JSON.stringify({ ...b.board, name: 'Theirs' }) });
      if (!theirs.ok) throw new Error(`the other save failed: ${theirs.status}`);
      await page.locator('.board-bar .board-save').click();
      const clash = page.getByRole('alertdialog');
      await clash.waitFor();
      await slowSaves(page);
      await clash.getByRole('button', { name: 'Save mine over theirs' }).click();
      await page.keyboard.press('Escape');
      await settle(page);
      say((await clash.count()) === 1, 'Escape opens the draft again under a save');
      await clash.waitFor({ state: 'detached' });
    }),
    run('Requests', {}, async (page, say) => {
      const approve = page.getByRole('button', { name: /^Approve / });
      // The next row takes the keyboard as the old one goes, whatever becomes of the new list. Nothing is approved for real yet.
      const LATE = { slow: (r) => setTimeout(() => void r.continue().catch(() => {}), 4000), failing: (r) => r.fulfill({ status: 502, json: { error: 'No answer' } }) };
      for (const [how, answer] of Object.entries(LATE)) {
        await page.route('**/api/requests/*/approve', (r) => r.fulfill({ json: { ok: true } }));
        await page.goto(`${base}/requests`);
        await approve.first().waitFor();
        await page.route('**/api/requests/waiting', answer);
        await approve.first().focus();
        await page.keyboard.press('Enter');
        await page.locator('.lib-gone').waitFor();
        await kept(page, say, `Approve with a ${how} list`);
        await page.unrouteAll({ behavior: 'ignoreErrors' });
      }
      await page.goto(`${base}/requests`);
      await approve.first().waitFor();
      for (let left = await approve.count(); left > 0; left--) {
        await approve.first().focus();
        await page.keyboard.press('Enter');
        await page.waitForTimeout(700);
        await kept(page, say, 'Approve');
        if ((await approve.count()) >= left) break;
      }
    }),
    run('More', {}, async (page, say) => {
      await page.goto(base);
      const more = page.locator('[aria-controls="nav-over-list"]');
      await more.focus();
      await page.keyboard.press('Enter');
      await page.locator('#nav-over-list a').first().waitFor();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Escape');
      await settle(page);
      say(await more.evaluate((e) => e === document.activeElement), `Escape in More goes to ${await at(page)}, not back to More`);
    }),
    run('Tabs', {}, async (page, say) => {
      for (const path of ['/server', '/reading']) {
        await page.goto(base + path);
        await page.locator('main h1, main h2').first().waitFor();
        await page.waitForTimeout(400);
        const found = await page.evaluate(() => [...document.querySelectorAll('[role=tablist]')].flatMap((list) => {
          const name = list.getAttribute('aria-label');
          const tabs = [...list.querySelectorAll('[role=tab]')];
          const bad = [];
          if (tabs.filter((t) => t.tabIndex >= 0).length !== 1) bad.push(`${name} has ${tabs.filter((t) => t.tabIndex >= 0).length} Tab stops`);
          const chosen = tabs.find((t) => t.getAttribute('aria-selected') === 'true');
          const panel = chosen && document.getElementById(chosen.getAttribute('aria-controls') ?? '');
          if (panel?.getAttribute('role') !== 'tabpanel' || !panel.getAttribute('aria-label')) bad.push(`${name} names no panel`);
          return bad;
        }));
        for (const f of found) say(false, `${path}: ${f}`);
        const first = page.locator('[role=tablist] [role=tab][tabindex="0"]').first();
        if (!(await first.count())) continue;
        const was = await first.textContent();
        await first.focus();
        await page.keyboard.press('ArrowRight');
        await settle(page);
        say((await page.evaluate(() => document.activeElement.getAttribute('aria-selected') === 'true' && document.activeElement.textContent)) !== was, `${path}: the arrow keys don't move`);
      }
    }),
    run('Zoom', { viewport: { width: 402, height: 874 }, hasTouch: true, isMobile: true }, async (page, say) => {
      for (const path of ['/', '/server', '/settings?tab=look', '/monitor']) {
        await page.goto(base + path);
        await page.locator('h1').first().waitFor({ state: 'attached' });
        const found = await page.evaluate(() => ({
          view: document.querySelector('meta[name=viewport]').content,
          kept: [...document.querySelectorAll('html, body, main, main *')].filter((e) => e.getClientRects().length && !e.closest('[data-grip]') && !/^(auto|manipulation)$|pinch-zoom/.test(getComputedStyle(e).touchAction)).map((e) => e.className || e.tagName).slice(0, 3),
        }));
        say(!/user-scalable|maximum-scale/.test(found.view), 'the page forbids it');
        say(!found.kept.length, `${path}: two fingers do nothing on ${found.kept.join(', ')}`);
      }
    }),
    run('Phone tabs', { viewport: { width: 402, height: 874 }, hasTouch: true, isMobile: true }, async (page, say) => {
      await page.goto(`${base}/settings?tab=look`);
      const rows = page.locator('.tab-row.is-in');
      await rows.first().waitFor();
      const found = await page.evaluate(() => [...document.querySelectorAll('.tab-row.is-in')].map((row) => {
        const r = [...row.querySelectorAll('.arrange-btns button')].map((b) => b.getBoundingClientRect());
        const box = row.getBoundingClientRect();
        return { seen: r.length === 2 && r.every((x) => x.width >= 43 && x.height >= 43 && x.left >= box.left && x.right <= box.right), wide: row.scrollWidth > row.clientWidth + 1 };
      }));
      say(found.every((f) => f.seen), 'a row has no arrows a finger can press');
      say(!found.some((f) => f.wide), 'a row is wider than its list');
      const names = () => rows.locator('.tab-name').allTextContents();
      const was = await names();
      await rows.nth(1).locator('.arrange-btns button').first().tap();
      await settle(page);
      const now = await names();
      say(now[0] === was[1] && now[1] === was[0], "the arrow doesn't move the row");
    }),
    run('High contrast', { forcedColors: 'active' }, async (page, say) => {
      for (const path of ['/', '/settings?tab=look', '/server']) {
        await page.goto(base + path);
        await page.locator('main h1, main h2').first().waitFor();
        await page.waitForTimeout(500);
        const bare = new Set();
        for (let i = 0; i < 45; i++) {
          await page.keyboard.press('Tab');
          const b = await page.evaluate(() => {
            const e = document.activeElement;
            if (!e || e === document.body || !e.matches(':focus-visible')) return '';
            // A box that isn't drawn has its label carry the ring.
            const on = [e, e.closest('label'), e.nextElementSibling, e.parentElement].filter(Boolean);
            return on.some((x) => getComputedStyle(x).outlineStyle !== 'none' && parseFloat(getComputedStyle(x).outlineWidth) >= 1) ? '' : `${e.tagName} ${e.className}`.slice(0, 50);
          });
          if (b) bare.add(b);
        }
        say(!bare.size, `${path}: no ring on ${[...bare].join(', ')}`);
      }
      await page.goto(`${base}/settings?tab=look`);
      await page.locator('.theme-card').first().waitFor();
      const same = await page.evaluate(() => {
        const look = (e) => { const c = getComputedStyle(e); return [c.backgroundColor, c.outlineStyle, c.outlineWidth, c.borderWidth].join(); };
        const bad = new Set();
        for (const on of document.querySelectorAll('main :is([aria-pressed=true], [aria-selected=true])')) {
          const attr = on.hasAttribute('aria-pressed') ? 'aria-pressed' : 'aria-selected';
          const off = [...on.parentElement.children].find((x) => x.getAttribute(attr) === 'false');
          if (off && !on.matches('.swatch') && look(on) === look(off)) bad.add(on.className || on.textContent.trim());
          if (off && on.matches('.swatch') && getComputedStyle(on).outlineStyle === getComputedStyle(off).outlineStyle) bad.add('a color');
        }
        const blank = [...document.querySelectorAll('.swatches .swatch:not(.swatch-pick, .swatch-theme)')].map((x) => getComputedStyle(x).backgroundColor);
        if (new Set(blank).size < 3) bad.add('every color looks alike');
        return [...bad];
      });
      say(!same.length, `chosen looks like not chosen: ${same.join(', ')}`);
    }),
    run('Monitor', {}, async (page, say) => {
      await page.goto(`${base}/monitor`);
      await page.getByRole('heading', { name: 'Monitor' }).waitFor({ state: 'attached' });
      say((await page.getByRole('main').count()) === 1, 'has no main landmark');
    }),
  ]);
  return wrong;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await startServer({ vars: { DEMO: '1' } });
  let browser;
  for (const options of [{ channel: 'chrome' }, { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' }, {}]) {
    try { browser = await chromium.launch(options); break; } catch {}
  }
  const wrong = browser ? await reachCases(browser, server.base) : ['no Chrome'];
  await browser?.close();
  await server.stop();
  console.log(wrong.length ? wrong.join('\n') : 'Focus, zoom, tabs, phone tabs and high contrast passed.');
  process.exitCode = wrong.length ? 1 : 0;
}
