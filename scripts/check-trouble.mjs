// From trouble to fix, in a real browser: a stopped container's page says what
// happened, since when, when Patchboard noticed and what its log said last,
// with Start in reach, on the first screen of a phone and a desktop. One
// button leads. Nothing moves while a slow server answers. Its 30 days never
// call a day nobody watched a good one. Start from Home takes one press and
// is answered where it was pressed: running only once it has lasted, and
// stopped again as soon as it has. Sign-in stands alone.
//
//   npm run build && node scripts/check-trouble.mjs
//   SHOTS=<folder> keeps a picture of each step.
//   --only=page,states,start,home,fails,update,signin

import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { knownFlags, pick } from './pick.ts';
import { fakeDocker } from './fake-docker.ts';
import { cleanVars, startServer } from './start-server.ts';

const args = process.argv.slice(2);
knownFlags(args, [], ['--only']);
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const touch = { hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const SCREENS = {
  phone: { viewport: { width: 402, height: 874 }, ...touch },
  small: { viewport: { width: 360, height: 740 }, ...touch },
  desktop: { viewport: { width: 1440, height: 900 } },
};
const NAME = 'immich-server';
const OP_MS = 10_000;
const failed = [];
let browser;
let server;

const shot = (page, name, fullPage = false) => (shots ? page.screenshot({ path: join(shots, `${name}.png`), fullPage, timeout: OP_MS }) : null);

async function open(screen, path, { slow = 0, base = server.base } = {}) {
  const context = await browser.newContext({ ...SCREENS[screen], serviceWorkers: 'block', reducedMotion: 'reduce' });
  context.setDefaultTimeout(OP_MS);
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.moved = 0;
    window.moves = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.hadRecentInput) continue;
        window.moved += e.value;
        window.moves.push(`${e.value.toFixed(3)} ${e.sources.map((s) => s.node?.className || s.node?.nodeName).slice(0, 3).join(' | ')}`);
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  // Every answer late, and no two equally: the order is the worst there is.
  let n = 0;
  if (slow) await page.route('**/api/**', async (r) => {
    await new Promise((go) => setTimeout(go, slow + (n++ % 5) * 150));
    await r.continue().catch(() => {});
  });
  await page.goto(base + path, { waitUntil: 'commit' });
  return { page, context };
}

/** Whole and in view, above the tab bar on a phone, without a scroll. */
const inView = (page, locator) =>
  locator.first().evaluate((e) => {
    const r = e.getBoundingClientRect();
    const nav = document.querySelector('nav.nav');
    const bar = nav && getComputedStyle(nav).position === 'fixed' ? nav.getBoundingClientRect().top : innerHeight;
    return r.height > 0 && r.top >= 0 && r.bottom <= Math.min(innerHeight, bar);
  });

/** Solid buttons on the page: the accent fills them. */
const solid = (page) =>
  page.evaluate(() => {
    const probe = document.body.appendChild(Object.assign(document.createElement('i'), { style: 'color:var(--accent)' }));
    const accent = getComputedStyle(probe).color;
    probe.remove();
    return [...document.querySelectorAll('main :is(button, a)')].filter((e) => e.checkVisibility() && getComputedStyle(e).backgroundColor === accent).map((e) => e.textContent.trim());
  });

const PARTS = {
  // M1, M8, M10: what is wrong and what fixes it, on the first screen, holding still.
  async page() {
    for (const screen of Object.keys(SCREENS))
      await step(`${screen}: what happened, on the first screen`, async () => {
        const { page, context } = await open(screen, `/c/${NAME}`, { slow: 250 });
        try {
          const story = page.locator('.story');
          await page.locator('.story-log .ll').last().waitFor();
          await page.waitForTimeout(1500);
          await shot(page, `page-${screen}`);
          await shot(page, `page-${screen}-full`, true);
          const state = page.locator('#ctr-state');
          assert.match(await state.innerText(), /Stopped 2 hours ago with exit code 1\./);
          const start = page.getByRole('button', { name: 'Start', exact: true });
          const see = [['the state', state], ['Start', start]];
          if (screen !== 'small') see.push(['when it was noticed', story.getByText('Patchboard noticed.')], ['the log', page.locator('.story-log')]);
          for (const [what, where] of see) assert(await inView(page, where), `${what} is not on the first screen`);
          assert.match(await page.locator('.story-log .ll').last().innerText(), /FATAL Could not connect/);
          assert(await page.locator('.story-log').evaluate((e) => e.scrollHeight - e.scrollTop - e.clientHeight < 2), 'the last line is in view in the log');
          assert.equal(await page.evaluate(() => scrollY), 0);
          assert.deepEqual((await solid(page)).length, 1, `solid buttons: ${await solid(page)}`);
          const [moved, moves] = await page.evaluate(() => [window.moved, window.moves]);
          assert(moved < 0.05, `the page moved ${moved.toFixed(3)}: ${moves.join('; ')}`);
          assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll');
          console.log(`    moved ${moved.toFixed(3)}`);
        } finally {
          await context.close();
        }
      });
  },

  // The 30-day story, and every state it can be in.
  async states() {
    for (const [name, wants] of [
      [NAME, { marks: ['down', 'warn'], says: /Down for .* in all/ }],
      ['tautulli', { marks: ['off'], says: /No problems while Patchboard was watching/, rows: /Stopped from Patchboard/ }],
      ['frigate', { marks: ['down', 'warn'], says: /Down for 1\sh in all/, rows: /Kept restarting/ }],
    ])
      for (const screen of ['phone', 'desktop'])
        await step(`${screen}: 30 days of ${name}`, async () => {
          const { page, context } = await open(screen, `/c/${name}`);
          try {
            const days = page.locator('.days30');
            await days.locator('.daystrip').waitFor();
            await days.scrollIntoViewIfNeeded();
            await shot(page, `days-${name}-${screen}`);
            const marks = await days.locator('.sq').evaluateAll((all) => all.map((e) => [/sq-(\w+)/.exec(e.className)[1], e.title]));
            assert.equal(marks.length, 30);
            // Watched since 24 days ago, and off for a night 20 days ago.
            assert(marks.slice(0, 5).every(([s]) => s === 'none'), 'days before Patchboard watched are not called healthy');
            assert(marks.slice(8, 11).some(([s, says]) => s === 'part' && /part of the day/.test(says)), 'the night it was off is marked');
            for (const m of wants.marks) assert(marks.some(([s]) => s === m), `a day marked ${m}`);
            assert.match(await days.locator('.days30-sum').innerText(), wants.says);
            const list = days.locator('.days30-list');
            const more = days.getByRole('button', { name: /^Show \d+ more$/ });
            if (await more.count()) await more.click();
            assert.match(await list.innerText(), /Patchboard wasn't watching/);
            if (wants.rows) assert.match(await list.innerText(), wants.rows);
            assert(await days.locator('.daystrip-days').getAttribute('aria-label'), 'the strip has words');
            // The kinds differ in shape, not only in color.
            const tall = Object.fromEntries(await days.locator('.sq').evaluateAll((all) => all.map((e) => [/sq-(\w+)/.exec(e.className)[1], e.getBoundingClientRect().height])));
            if (tall.down) assert(tall.down > tall.up * 2);
          } finally {
            await context.close();
          }
        });
  },

  // Task 1 on its own page, by touch and by keyboard: nothing jumps, and the answer is where the button was.
  async start() {
    for (const screen of ['phone', 'desktop'])
      await step(`${screen}: Start, from its page`, async () => {
        const own = await startServer({ vars: { DEMO: '1' } });
        const { page, context } = await open(screen, `/c/${NAME}`, { base: own.base });
        try {
          await page.locator('.story-log .ll').last().waitFor();
          const start = page.getByRole('button', { name: 'Start', exact: true });
          const before = await page.locator('.story').boundingBox();
          if (screen === 'phone') await start.tap();
          else {
            await start.focus();
            await page.keyboard.press('Enter');
          }
          await page.locator('.ctr-actions-result', { hasText: 'Started.' }).waitFor({ timeout: 30_000 });
          await page.waitForTimeout(500);
          await shot(page, `started-${screen}`);
          assert.match(await page.locator('#ctr-state').innerText(), /Just started/);
          assert.match(await page.locator('.story').innerText(), /Running again\./);
          const after = await page.locator('.story').boundingBox();
          assert(Math.abs(after.y - before.y) < 12, `what happened moved ${after.y - before.y}px under the finger`);
          assert.equal(await page.evaluate(() => document.activeElement?.id), 'ctr-state', 'the keyboard stays by the button');
          assert(!(await solid(page)).includes('Start'));
        } finally {
          await context.close();
          await own.stop();
        }
      });
  },

  // M2: one press on Home, and its answer in the same line.
  async home() {
    for (const screen of ['phone', 'desktop'])
      await step(`${screen}: Start, from Home`, async () => {
        const own = await startServer({ vars: { DEMO: '1' } });
        const { page, context } = await open(screen, '/', { base: own.base });
        try {
          const start = page.getByRole('button', { name: `Start ${NAME}` }).first();
          await start.waitFor();
          await shot(page, `home-${screen}`);
          assert(await inView(page, start), 'Start is on the first screen');
          const at = await start.boundingBox();
          if (screen === 'phone') await start.tap();
          else {
            await start.focus();
            await page.keyboard.press('Enter');
          }
          const said = page.getByText(`${NAME} is running again.`).first();
          await said.waitFor({ timeout: 30_000 });
          await shot(page, `home-started-${screen}`);
          const there = await said.boundingBox();
          assert(Math.abs(there.y - at.y) < 40, `the answer is ${Math.round(there.y - at.y)}px from the button`);
        } finally {
          await context.close();
          await own.stop();
        }
      });
  },

  // One that runs for three seconds and one that stays: every word on the way is read, so nothing untrue is said even for a moment.
  async fails() {
    const WAYS = [['phone', '/'], ['desktop', '/'], ['desktop', '/c/job'], ['desktop', '/stacks'], ['desktop', '/logs/job'], ['desktop', '/', false], ['desktop', '/c/job', false]];
    // Without events, as on another host: nothing tells Patchboard that it stopped, so it has to look.
    for (const [screen, path, events = true] of WAYS) {
        const label = path === '/c/job' ? 'Start' : 'Start job';
        await step(`${screen}: Start on ${path}, and it stops again${events ? '' : ', without events'}`, async () => {
          const docker = await fakeDocker({ job: 3000, web: 0 }, { events });
          const own = await startServer({ only: cleanVars(), vars: { DOCKER_HOST: `tcp://127.0.0.1:${docker.port}` } });
          await fetch(`${own.base}/api/first-run/done`, { method: 'POST', headers: { 'x-patchboard': 'action', 'content-type': 'application/json' }, body: '{"open":true}' });
          const { page, context } = await open(screen, path, { base: own.base });
          try {
            const start = page.getByRole('button', { name: label, exact: true }).first();
            await start.waitFor();
            await page.evaluate(() => {
              window.said = [];
              const read = () => {
                const now = document.querySelector('main')?.innerText ?? '';
                for (const w of ['Starting', 'is running again', 'Started.', 'It stopped again.', 'Running again.']) if (now.includes(w) && !window.said.includes(w)) window.said.push(w);
              };
              new MutationObserver(read).observe(document.body, { subtree: true, childList: true, characterData: true });
            });
            const from = Date.now();
            await start.click();
            await page.getByText('Starting').first().waitFor({ timeout: 3000 });
            await shot(page, `fails-starting-${path.replaceAll('/', '')}-${screen}`);
            await page.getByText('It stopped again.').first().waitFor({ timeout: 9000 });
            const took = Date.now() - from;
            assert(took < (events ? 6000 : 8000), `said it stopped again after ${took} ms; it stopped after 3000`);
            await shot(page, `fails-${path.replaceAll('/', '')}-${screen}`);
            await start.waitFor();
            const said = await page.evaluate(() => window.said);
            assert(!said.includes('is running again') && !said.includes('Started.'), `said on the way: ${said.join(', ')}`);
          } finally {
            await context.close();
            await own.stop();
            docker.close();
          }
        });
    }
    await step("desktop: a start stays with its own container's page", async () => {
      const docker = await fakeDocker({ job: 0, web: 0 });
      const own = await startServer({ only: cleanVars(), vars: { DOCKER_HOST: `tcp://127.0.0.1:${docker.port}` } });
      await fetch(`${own.base}/api/first-run/done`, { method: 'POST', headers: { 'x-patchboard': 'action', 'content-type': 'application/json' }, body: '{"open":true}' });
      const { page, context } = await open('desktop', '/c/job', { base: own.base });
      try {
        const start = page.getByRole('button', { name: 'Start', exact: true });
        await start.click();
        await page.locator('#ctr-state').getByText('Starting').waitFor();
        // As a link does it: the page stays, the container changes.
        const go = (to) => page.evaluate((path) => { history.pushState({}, '', path); dispatchEvent(new PopStateEvent('popstate')); }, to);
        await go('/c/web');
        await page.getByRole('heading', { name: 'web', exact: true }).first().waitFor();
        assert(!(await page.locator('#ctr-state').innerText()).includes('Starting'), 'the other page says Starting');
        assert(await start.isEnabled(), 'its Start is locked');
        await go('/c/job');
        await page.getByText('Started.', { exact: true }).waitFor();
      } finally {
        await context.close();
        await own.stop();
        docker.close();
      }
    });
    await step('desktop: Start on /, and it keeps running', async () => {
      const docker = await fakeDocker({ web: 0 });
      const own = await startServer({ only: cleanVars(), vars: { DOCKER_HOST: `tcp://127.0.0.1:${docker.port}` } });
      await fetch(`${own.base}/api/first-run/done`, { method: 'POST', headers: { 'x-patchboard': 'action', 'content-type': 'application/json' }, body: '{"open":true}' });
      const { page, context } = await open('desktop', '/', { base: own.base });
      try {
        await page.getByRole('button', { name: 'Start web', exact: true }).first().click();
        await page.getByText('Starting web.').first().waitFor({ timeout: 4000 });
        await page.getByText('web is running again.').first().waitFor({ timeout: 9000 });
      } finally {
        await context.close();
        await own.stop();
        docker.close();
      }
    });
  },

  // Updated from the list of updates: the row stays where it was and says it finished.
  async update() {
    for (const screen of ['phone', 'desktop'])
      await step(`${screen}: update a container, and see it finished`, async () => {
        const own = await startServer({ vars: { DEMO: '1' } });
        const { page, context } = await open(screen, '/stacks?updates=1', { base: own.base });
        try {
          const row = page.locator('.stack-rows > li.has-act').first();
          const button = row.getByRole('button', { name: /^Update / });
          await button.waitFor();
          const href = await row.locator('a.srow').getAttribute('href');
          const mine = page.locator('.stack-rows > li', { has: page.locator(`a.srow[href="${href}"]`) });
          await shot(page, `update-${screen}`);
          const at = await mine.boundingBox();
          await button.focus();
          await page.keyboard.down('Enter');
          await mine.locator('.row-update-note').waitFor();
          await page.keyboard.up('Enter');
          await shot(page, `updating-${screen}`);
          await mine.getByText('Updated', { exact: true }).waitFor({ timeout: 30_000 });
          await page.waitForTimeout(500);
          await shot(page, `updated-${screen}`);
          const there = await mine.boundingBox();
          assert(Math.abs(there.y - at.y) < 12, `the row moved ${Math.round(there.y - at.y)}px`);
          assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('href')), href, 'the keyboard stays on the row');
        } finally {
          await context.close();
          await own.stop();
        }
      });
  },

  // Signed out, there are no pages to offer.
  async signin() {
    const own = await startServer({ vars: { DEMO: '1', AUTH: 'password', PATCHBOARD_PASSWORD: 'a made-up password' } });
    try {
      for (const screen of ['phone', 'desktop'])
        await step(`${screen}: sign-in, alone`, async () => {
          const { page, context } = await open(screen, '/stacks', { base: own.base });
          try {
            await page.locator('.signin').waitFor();
            await shot(page, `signin-${screen}`);
            assert.equal(await page.getByRole('navigation').count(), 0, 'no navigation');
            assert.equal(await page.locator('.topbar, .fab').count(), 0);
            const field = page.getByLabel('Password');
            await field.fill('wrong');
            await page.keyboard.press('Enter');
            await page.getByRole('alert').waitFor();
            await shot(page, `signin-wrong-${screen}`);
            await field.fill('a made-up password');
            await page.keyboard.press('Enter');
            await page.getByRole('heading', { name: 'Stacks', exact: true }).first().waitFor();
          } finally {
            await context.close();
          }
        });
    } finally {
      await own.stop();
    }
  },
};

async function step(what, run) {
  const began = Date.now();
  try {
    await run();
    console.log(`ok   ${what} (${((Date.now() - began) / 1000).toFixed(1)} s)`);
  } catch (err) {
    failed.push(what);
    console.log(`FAIL ${what}: ${err.message.split('\n').slice(0, 4).join(' ')}`);
  }
}

server = await startServer({ vars: { DEMO: '1' } });
try {
  for (const options of [{ channel: 'chrome' }, { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' }, {}]) {
    try {
      browser = await chromium.launch(options);
      break;
    } catch {}
  }
  assert(browser, 'Install Chrome/Chromium or set CHROMIUM_PATH');
  for (const part of pick(args, '--only', Object.keys(PARTS), 'part')) await PARTS[part]();
} finally {
  await browser?.close();
  await server.stop();
}
if (failed.length) {
  console.log(`\n${failed.length} failed:\n  ${failed.join('\n  ')}`);
  process.exitCode = 1;
} else console.log('\nFrom trouble to fix: everything holds.');
