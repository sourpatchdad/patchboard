// Pages that keep moving on their own, against an isolated demo database:
// the main pages at common laptop, desktop, tablet and phone sizes, in all
// three densities, with Chrome's scrollbars showing. Once a page has loaded
// it watches for two seconds and fails if the page's height, its width or
// how many list rows it shows changes back and forth. Home, which Fit trims
// to the window, is also watched at every height from 600 to 1380.
//
// Scrollbars are on because the loop this guards against needs one: Fit
// shortened Home's lists so the page fit, the scrollbar went away, and at
// the compact and large densities the wider page read as new room, so Fit
// put the lists back and the scrollbar returned, several times a second.
// The other checks run Chrome with scrollbars hidden and could not see it.
//
// `--only=/server` checks one page.

import { chromium } from 'playwright-core';
import { knownFlags, pick } from './pick.ts';
import { startServer } from './start-server.ts';

const args = process.argv.slice(2);
knownFlags(args, [], ['--only']);
const PAGES = pick(args, '--only', ['/', '/server', '/stacks', '/reading', '/upcoming', '/apps', '/logs', '/media', '/downloads', '/library', '/requests', '/monitor'], 'page');
// A 1080p and 1440p screen, laptops at 100%, 125% and 150% scaling, a tablet and a phone.
const SIZES = [[1920, 1080], [2560, 1440], [1280, 720], [1536, 864], [1707, 1067], [1366, 768], [820, 1180], [402, 874]];
const DENSITIES = ['compact', 'comfortable', 'large'];
// Fit trims Home to the window's height, so Home also gets every height from 600 to 1380 at three widths.
// At 820 the header's alerts wrap with a scrollbar and not without one, which was a loop of its own.
const HOME = !PAGES.includes('/') ? [] : [820, 1280, 1920].flatMap((w) => Array.from({ length: 14 }, (_, i) => [w, 600 + i * 60]));
const AT_ONCE = 4;

const server = await startServer({ vars: { DEMO: '1' } });
const base = server.base;

// In the page: how often what's drawn changes over two seconds.
async function watch() {
  let last = '';
  const seen = [];
  for (let i = 0; i < 48; i++) {
    await new Promise((done) => requestAnimationFrame(() => setTimeout(done, 40)));
    const now = `${document.documentElement.scrollHeight}px tall, ${document.documentElement.clientWidth}px wide, ${document.querySelectorAll('main li').length} rows`;
    if (now !== last) seen.push(now);
    last = now;
  }
  return seen;
}

let browser;
const failed = [];
try {
  for (const options of [{ channel: 'chrome' }, { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' }, {}]) {
    try {
      browser = await chromium.launch({ ...options, ignoreDefaultArgs: ['--hide-scrollbars'] });
      break;
    } catch {}
  }
  if (!browser) throw new Error('Install Chrome/Chromium or set CHROMIUM_PATH');
  const views = DENSITIES.flatMap((density) => [
    ...SIZES.flatMap(([w, h]) => PAGES.map((path) => ({ density, w, h, path }))),
    ...HOME.filter(([w, h]) => !SIZES.some(([sw, sh]) => sw === w && sh === h)).map(([w, h]) => ({ density, w, h, path: '/' })),
  ]);
  const one = async ({ density, w, h, path }) => {
    const phone = w < 600;
    const context = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: 'dark', hasTouch: phone, isMobile: phone });
    await context.addInitScript((d) => {
      if (!sessionStorage.getItem('steady')) {
        localStorage.setItem('pb-appearance', JSON.stringify({ density: d }));
        sessionStorage.setItem('steady', '1');
      }
    }, density);
    const page = await context.newPage();
    await page.goto(base + path);
    await page.waitForTimeout(3500);
    const seen = await page.evaluate(watch);
    // One change can be new data arriving; a page that keeps going back and forth is a loop.
    if (seen.length > 3) failed.push(`${path} at ${w}x${h}, ${density}: ${seen.length} changes in two seconds (${[...new Set(seen)].slice(0, 3).join('; ')})`);
    await context.close();
  };
  const queue = [...views];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (queue.length) await one(queue.shift());
  }));
  if (failed.length) {
    console.error(failed.join('\n'));
    process.exitCode = 1;
  } else {
    console.log(`Pages hold still: ${PAGES.length} pages at ${SIZES.length} sizes, and Home at ${HOME.length} more, in ${DENSITIES.length} densities.`);
  }
} finally {
  await browser?.close();
  await server.stop();
}
