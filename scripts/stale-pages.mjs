// What every kind of page says once the server has been silent for a minute,
// in a real browser with its clock moved on: from when its readings are, never
// an all-clear, in the longest language, inside the page's own width. When
// the server is back it goes, by itself.
//
// Part of check-home. `node scripts/stale-pages.mjs` runs it alone, and
// SHOTS=<folder> keeps a picture of each page.

import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { STARTERS } from '../shared/board.ts';
import { startServer } from './start-server.ts';

const PHONE = { viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const DESK = { viewport: { width: 1440, height: 900 } };
const ALL_CLEAR = /all quiet|nothing needs you|everything is running/i;
const H = { 'content-type': 'application/json', 'x-patchboard': 'action' };

export async function checkStalePages(shots = '') {
  if (shots) mkdirSync(shots, { recursive: true });
  const server = await startServer({ vars: { DEMO: '1' } });
  const { base } = server;
  let browser;
  try {
    for (const options of [{ channel: 'chrome' }, { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' }, {}]) {
      try {
        browser = await chromium.launch(options);
        break;
      } catch {}
    }
    assert(browser, 'Install Chrome/Chromium or set CHROMIUM_PATH');
    const wall = STARTERS.find((s) => s.id === 'wall-house').board;
    const { id } = await (await fetch(`${base}/api/boards`, { method: 'POST', headers: H, body: JSON.stringify({ ...wall, name: 'Hall' }) })).json();
    const pages = [
      ['home phone', PHONE, '/'],
      ['home small phone', { ...PHONE, viewport: { width: 360, height: 740 } }, '/'],
      ['home desktop', DESK, '/'],
      ['home e-ink', { viewport: { width: 960, height: 600 } }, '/', { theme: 'graphite', scheme: 'light', eink: true }],
      ['wall', { viewport: { width: 1280, height: 800 }, hasTouch: true }, `/b/${id}`],
      ['monitor desktop', DESK, '/monitor'],
      ['monitor phone', PHONE, '/monitor'],
      ['one widget', { viewport: { width: 480, height: 320 } }, '/w/home/now'],
      ['containers phone', PHONE, '/stacks'],
      ['server desktop', DESK, '/server'],
    ];
    const one = async ([name, options, path, look]) => {
      for (const [trouble, lang] of [[false, 'en'], [true, 'en'], [true, 'de']]) {
        const key = `${name}, ${trouble ? 'with trouble' : 'quiet'}, ${lang}`;
        const context = await browser.newContext({ ...options, colorScheme: 'dark', serviceWorkers: 'block' });
        try {
          await context.clock.install();
          await context.addInitScript((l) => {
            localStorage.setItem('pb-appearance', JSON.stringify(l));
            // Going offline leaves a line that is already open alone, so the check can hang up itself.
            const Real = EventSource;
            window.lines = [];
            window.EventSource = class extends Real {
              constructor(...a) {
                super(...a);
                window.lines.push(this);
              }
            };
          }, { ...look, lang });
          // A demo that is well, or its own two or three alerts; and one line that stays as it was loaded.
          await context.route('**/api/snapshot', async (route) => {
            try {
              const response = await route.fetch();
              const snapshot = await response.json();
              if (!trouble) snapshot.alerts = snapshot.alerts.filter((a) => a.level === 'info');
              await route.fulfill({ response, json: snapshot });
            } catch {
              await route.abort().catch(() => {});
            }
          });
          let cut = false;
          // The line opens and says nothing, or can't open at all.
          await context.route('**/api/events', (route) => (cut ? route.abort() : route.continue()));
          await context.route('**/api/session', (route) => (cut ? route.abort() : route.continue()));
          const page = await context.newPage();
          const errors = [];
          page.on('pageerror', (e) => errors.push(e.message));
          await page.goto(base + path);
          const said = page.locator('.status-line, .mon-state, .stale-line').filter({ hasText: /Reconnecting|Verbindung/ });
          const main = page.locator('.board .cell, .mon-status, .cell-body, .page, main h1').first();
          await main.waitFor();
          await page.waitForTimeout(400);
          assert.equal(await said.count(), 0, `${key}: nothing yet`);

          cut = true;
          await page.evaluate(() => window.lines.forEach((l) => l.close()));
          await context.setOffline(true);
          // Past the 70 seconds after which a silent line counts as dead, so nothing still on its way brings it back.
          await page.clock.runFor(85_000);
          await said.first().waitFor({ timeout: 5000 });
          assert.equal(await said.count(), 1, `${key}: said once, not ${await said.count()} times`);
          const text = (await said.first().innerText()).trim();
          assert.match(text, /\d{1,2}[:.]\d{2}/, `${key}: with the time (${text})`);
          const body = await page.locator('body').innerText();
          assert.doesNotMatch(body, ALL_CLEAR, `${key}: no all-clear beside it`);
          const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          assert(wide <= 1, `${key}: the page slides ${wide}px sideways`);
          const cutOff = await said.first().evaluate((el) => {
            const r = el.getBoundingClientRect();
            return el.scrollWidth > el.clientWidth + 1 || r.right > innerWidth + 1 || r.left < -1;
          });
          const edge = await page.evaluate(() => {
            const left = (el) => el && el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft);
            const [line, title] = [left(document.querySelector('.main > .stale-line')), left(document.querySelector('.main .page-title'))];
            return line == null || title == null ? 0 : line - title;
          });
          assert(Math.abs(edge) < 1, `${key}: the line starts ${edge}px off the page's own edge`);
          assert(!cutOff, `${key}: the line is cut off (${text})`);
          if (shots) await page.screenshot({ path: join(shots, `${key.replace(/[^\w]+/g, '-')}.png`) });

          // Back: a fresh reading, without a tap.
          cut = false;
          await context.setOffline(false);
          await page.clock.runFor(3000);
          await said.first().waitFor({ state: 'detached', timeout: 10_000 }).catch(() => assert.fail(`${key}: it stays after the server is back`));
          assert.deepEqual(errors, [], key);
        } finally {
          await context.close();
        }
      }
    };
    const queue = [...pages];
    await Promise.all(Array.from({ length: 3 }, async () => {
      while (queue.length) await one(queue.shift());
    }));
    console.log(`Stale pages: ${pages.length} pages say from when they are, quiet and with trouble, in English and German, and stop when the server is back.`);
  } finally {
    await browser?.close();
    await server.stop();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await checkStalePages(process.env.SHOTS);
