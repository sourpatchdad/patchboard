// Every page, opened on a slow line: nothing moves more than a hair as its
// parts arrive, it never says an app isn't set up before it knows, and nothing
// it asks for fails. It has one name, in the same place as every other page's,
// at most one solid button, no words cut and no sideways scroll.
//
//   npm run build && node scripts/check-pages.mjs
//   SHOTS=<folder> keeps a picture of each page, early and settled.
//   --only=/library,/media  --screens=phone,small,tablet,desktop

import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { knownFlags, pick } from './pick.ts';
import { startServer } from './start-server.ts';

const args = process.argv.slice(2);
knownFlags(args, [], ['--only', '--screens']);
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

const touch = { hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const SCREENS = {
  phone: { viewport: { width: 402, height: 874 }, ...touch },
  small: { viewport: { width: 360, height: 740 }, ...touch },
  tablet: { viewport: { width: 820, height: 1180 }, ...touch },
  desktop: { viewport: { width: 1440, height: 900 } },
};
const PAGES = [
  '/server', '/server?show=backups', '/stacks', '/logs', '/apps', '/reading', '/upcoming', '/weather', '/downloads',
  '/requests', '/requests?view=coming', '/requests?view=ask', '/media', '/media?view=libraries',
  '/library', '/library?view=wanted', '/library?view=queue', '/library?view=history', '/library?view=subtitles', '/library?view=indexers', '/library?view=add',
  '/blocking', '/blocking?view=lists', '/c/immich-server', '/c/jellyfin',
];
/** Opened from a list, these start with the way back. */
const DEEPER = (p) => p.startsWith('/c/');
const OP_MS = 10_000;
/** How much may move, as browsers count it: 0.1 is where people notice. */
const MOVED = 0.05;
const failed = [];
let server;
let browser;

async function look(screen, path, tops) {
  const what = `${screen} ${path}`;
  const context = await browser.newContext({ ...SCREENS[screen], serviceWorkers: 'block', reducedMotion: 'reduce' });
  context.setDefaultTimeout(OP_MS);
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${new URL(r.url()).pathname}`));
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
      // Words that are only true once the answers are in.
      window.early = '';
      new MutationObserver(() => {
        const said = document.querySelector('main')?.textContent?.match(/[^.]*(?:not set up|Nothing scheduled|No container by this name)[^.]*/)?.[0];
        if (said) window.early = said;
      }).observe(document, { subtree: true, childList: true, characterData: true });
    });
    // Every answer late, and no two equally: the order is the worst there is.
    let n = 0;
    await page.route('**/api/**', async (r) => {
      await new Promise((go) => setTimeout(go, 250 + (n++ % 5) * 150));
      await r.continue().catch(() => {});
    });
    const name = `${screen}-${path.replace(/[/?=&]+/g, '_').replace(/^_/, '')}`;
    await page.goto(server.base + path, { waitUntil: 'commit' });
    await page.locator('main').waitFor();
    if (shots) {
      await page.waitForTimeout(350);
      await page.screenshot({ path: join(shots, `${name}-early.png`), timeout: OP_MS });
    }
    await page.waitForFunction(() => !document.querySelector('main [aria-busy="true"], main .skeleton'));
    await page.waitForTimeout(1200);
    if (shots) await page.screenshot({ path: join(shots, `${name}.png`), timeout: OP_MS });
    const seen = await page.evaluate(() => {
      const probe = document.body.appendChild(Object.assign(document.createElement('i'), { style: 'color:var(--accent)' }));
      const accent = getComputedStyle(probe).color;
      probe.remove();
      const shown = (q) => [...document.querySelectorAll(q)].filter((e) => e.checkVisibility());
      const h1 = shown('main h1');
      const at = h1[0]?.getBoundingClientRect();
      const texts = [...document.querySelectorAll('main *')].filter((e) => !e.children.length && e.textContent.trim() && e.checkVisibility());
      // The words themselves are measured: a button's own scrollWidth says nothing about a cut label.
      const words = (e, from = 0, to = e.firstChild.length) => {
        const range = document.createRange();
        range.setStart(e.firstChild, from);
        range.setEnd(e.firstChild, to);
        return range;
      };
      const room = (e) => {
        const s = getComputedStyle(e);
        return e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
      };
      return {
        moved: window.moved,
        moves: window.moves,
        early: window.early,
        names: h1.map((e) => e.textContent),
        at: at && [Math.round(at.left), Math.round(at.top + scrollY)],
        solid: shown('main :is(button, a)').filter((e) => getComputedStyle(e).backgroundColor === accent).map((e) => e.textContent.trim()),
        // A name or a state that ends in an ellipsis. Two or three lines of an article may.
        cut: texts
          .filter((e) => getComputedStyle(e).textOverflow === 'ellipsis' && (e.scrollWidth > e.clientWidth + 1 || (e.childNodes.length === 1 && words(e).getBoundingClientRect().width > room(e) + 1)))
          .map((e) => `${e.className}: ${e.textContent.trim()}`),
        // A name or a button's label that goes on in the middle of a word.
        broken: texts
          .filter((e) => e.childNodes.length === 1 && e.matches(':is(h1, h2, h3, button, a, .tile-name, .srow-name, .ctr-name)'))
          .flatMap((e) => [...e.textContent.matchAll(/[\p{L}\p{N}]+/gu)].filter((m) => words(e, m.index, m.index + m[0].length).getClientRects().length > 1).map(() => e.textContent.trim())),
        wide: document.documentElement.scrollWidth - innerWidth,
      };
    });
    console.log(`    ${what}: moved ${seen.moved.toFixed(3)}, "${seen.names.join('", "')}" at ${seen.at}`);
    assert.deepEqual(errors, [], 'no errors');
    assert.equal(seen.names.length, 1, `one name, not ${seen.names.length}`);
    assert.equal(seen.early, '', 'nothing said before it was known');
    assert(seen.moved < MOVED, `moved ${seen.moved.toFixed(3)}: ${seen.moves.join('; ')}`);
    assert(seen.solid.length <= 1, `solid buttons: ${seen.solid.join(', ')}`);
    assert.equal(seen.cut.join('; '), '', 'no words cut');
    assert.equal(seen.broken.join('; '), '', 'no word broken in two');
    assert(seen.wide <= 0, `${seen.wide}px wider than the screen`);
    if (!DEEPER(path)) tops.push([path, ...seen.at]);
  } catch (err) {
    failed.push(what);
    console.log(`FAIL ${what}: ${err.message.split('\n').slice(0, 4).join(' ')}`);
  } finally {
    await context.close();
  }
}

/** With every app unreachable since the start, a page says which it can't reach, and never that there is nothing. */
async function silent(screen, path, id) {
  const what = `${screen} ${path}, nothing answers`;
  const context = await browser.newContext({ ...SCREENS[screen], serviceWorkers: 'block', reducedMotion: 'reduce' });
  context.setDefaultTimeout(OP_MS);
  try {
    const page = await context.newPage();
    const gone = (all) => Object.fromEntries(Object.entries(all).map(([k, v]) => [k, { ...v, ok: false, updatedAt: null, data: null, error: "It didn't answer in 10 seconds" }]));
    await page.route('**/api/events*', (r) => r.abort());
    await page.route('**/api/snapshot*', async (r) => {
      const res = await r.fetch();
      const snap = await res.json();
      await r.fulfill({ response: res, json: { ...snap, sources: gone(snap.sources) } });
    });
    await page.goto(server.base + path, { waitUntil: 'commit' });
    await page.locator('main .page-behind').waitFor();
    if (shots) await page.screenshot({ path: join(shots, `${screen}-silent${path.replaceAll('/', '_')}.png`), timeout: OP_MS });
    const said = await page.locator('main').innerText();
    assert.match(said, /Can't reach/);
    assert.match(await page.locator(`.page-behind a[href*="setup=${id}"]`).innerText(), /Check the connection/);
    assert.doesNotMatch(said, /Nobody is watching|Nothing scheduled|not set up|0 B\/s/);
    assert.equal(await page.locator('main .skeleton').count(), 0, 'nothing keeps loading');
    console.log(`    ${what}: says so`);
  } catch (err) {
    failed.push(what);
    console.log(`FAIL ${what}: ${err.message.split('\n').slice(0, 4).join(' ')}`);
  } finally {
    await context.close();
  }
}

/** Each page's own apps, and one that has to be named on it. */
const SILENT = { '/media': 'jellyfin', '/upcoming': 'sonarr', '/weather': 'weather', '/downloads': 'qbit', '/requests': 'overseerr', '/library': 'sonarr', '/blocking': 'pihole', '/server': 'truenas', '/reading': 'miniflux' };

server = await startServer({ vars: { DEMO: '1' } });
try {
  for (const options of [{ channel: 'chrome' }, { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' }, {}]) {
    try {
      browser = await chromium.launch(options);
      break;
    } catch {}
  }
  assert(browser, 'Install Chrome/Chromium or set CHROMIUM_PATH');
  const pages = pick(args, '--only', PAGES, 'page');
  const screens = args.some((a) => a.startsWith('--screens')) ? pick(args, '--screens', Object.keys(SCREENS), 'screen') : ['phone', 'desktop'];
  for (const screen of screens) {
    const jobs = [...pages];
    const tops = [];
    const work = async () => {
      for (let p; (p = jobs.shift()); ) await look(screen, p, tops);
    };
    await Promise.all([work(), work(), work()]);
    // Going from page to page, the name stays put.
    const places = Map.groupBy(tops, ([, x, y]) => `${x},${y}`);
    if (places.size > 1) {
      failed.push(`${screen}: names`);
      console.log(`FAIL ${screen}: names in ${places.size} places: ${[...places].map(([at, all]) => `${at} on ${all.map((t) => t[0]).join(' ')}`).join('; ')}`);
    }
    if (screen === 'phone' || screen === 'desktop') for (const [path, id] of Object.entries(SILENT)) if (pages.includes(path)) await silent(screen, path, id);
  }
} finally {
  await browser?.close();
  await server.stop();
}
if (failed.length) {
  console.log(`\n${failed.length} failed:\n  ${failed.join('\n  ')}`);
  process.exitCode = 1;
} else console.log('\nEvery page holds still and starts the same way.');
