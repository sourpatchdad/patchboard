// Can a finger hit it? Presses outward from the middle of every control, on
// every page and in every sheet, until something else answers: what it measures
// is what a finger gets, not what is drawn. Less than 43 real pixels either way
// fails, or 40 at the compact density. A link inside a sentence is let off, as WCAG 2.5.8 does.
//
//   npm run build && node scripts/check-touch.mjs
//   --only=home,gallery        some pages or sheets
//   --screen=phone             phone, tablet or small (a phone at the compact density)

import { chromium } from 'playwright-core';
import { knownFlags, pick } from './pick.ts';
import { HERE, openSheet, SHEETS } from './sheets.mjs';
import { startServer } from './start-server.ts';

const args = process.argv.slice(2);
knownFlags(args, [], ['--only', '--screen']);
const LEAST = { phone: 43, tablet: 43, small: 40 };
const AT_ONCE = 5;
const VIEW_MS = 40_000;
const PAGES = { home: '/', apps: '/apps', stacks: '/stacks', container: '/c/jellyfin', server: '/server', logs: '/logs', upcoming: '/upcoming', reading: '/reading', media: '/media', downloads: '/downloads', library: '/library', requests: '/requests', blocking: '/blocking', monitor: '/monitor', weather: '/weather', look: '/settings?tab=look', homeset: '/settings?tab=home', devices: '/settings?tab=devices', alerts: '/settings?tab=alerts', connections: '/settings?tab=connections', activity: '/settings?tab=activity' };
// A page's other views: their rows and buttons are not the first view's.
for (const [page, key, views] of [['library', 'view', ['wanted', 'queue', 'history', 'subtitles', 'indexers', 'add']], ['media', 'view', ['libraries']], ['requests', 'view', ['coming', 'ask']], ['blocking', 'view', ['lists']], ['server', 'show', ['backups']]]) {
  for (const v of views) PAGES[`${page}-${v}`] = `${PAGES[page]}?${key}=${v}`;
}
const touch = { hasTouch: true, isMobile: true, reducedMotion: 'reduce', serviceWorkers: 'block' };
const SCREENS = {
  phone: { viewport: { width: 402, height: 874 }, ...touch },
  tablet: { viewport: { width: 820, height: 1180 }, ...touch },
  small: { viewport: { width: 402, height: 874 }, ...touch },
};

/** Runs in the page: every control a finger is given too little of. */
function short([least, sheet]) {
  const root = (sheet && [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].at(-1)) || document;
  const out = [];
  for (const e of root.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=slider]')) {
    if (e.disabled || e.closest('[inert], [aria-hidden=true]')) continue;
    // Inside a closed <details>: it has a size, and nobody sees it.
    if (!e.checkVisibility()) continue;
    // Names under a heading on a wide screen stand two to a finger's height.
    if (innerWidth > 760 && e.closest('.now-block, .stream')) continue;
    // A box takes its label's room.
    const whole = e.matches('input[type=checkbox], input[type=radio], input[type=color], input[type=file]') ? (e.closest('label') ?? e) : e;
    const css = getComputedStyle(whole);
    if (css.visibility === 'hidden' || css.pointerEvents === 'none' || Number(css.opacity) < 0.05) continue;
    if (whole.getBoundingClientRect().width < 2 || whole.getBoundingClientRect().height < 2) continue;
    whole.scrollIntoView({ block: 'center', inline: 'nearest' });
    const r = whole.getBoundingClientRect();
    const on = (x, y) => {
      const t = document.elementFromPoint(x, y);
      return !!t && (t === whole || whole.contains(t) || t.contains(whole) === false && t.closest('label') === whole.closest('label') && !!whole.closest('label'));
    };
    const y = r.top + r.height / 2;
    // A word can wrap or sit beside its own picture: try the middle, then nearer the start.
    const x = [r.left + r.width / 2, r.left + Math.min(12, r.width / 2)].find((at) => on(at, y));
    if (x === undefined) {
      // On screen, and something lies over it: a tap never gets there.
      const over = document.elementFromPoint(r.left + r.width / 2, y);
      const clipped = !over || over.contains(whole);
      if (!clipped) out.push({ stop: `${over.tagName.toLowerCase()}.${(typeof over.className === 'string' ? over.className : '').split(' ')[0]}`, kind: `covered ${(typeof e.className === 'string' ? e.className : '').split(' ').slice(0, 2).join('.') || e.tagName.toLowerCase()}`, wide: 0, tall: 0, says: (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 24) });
      continue;
    }
    let [up, down, left, right] = [0, 0, 0, 0];
    while (up < 30 && on(x, y - up - 1)) up++;
    while (down < 30 && on(x, y + down + 1)) down++;
    while (left < 60 && on(x - left - 1, y)) left++;
    while (right < 60 && on(x + right + 1, y)) right++;
    const [wide, tall] = [left + right + 1, up + down + 1];
    if (wide >= least && tall >= least) continue;
    if (e.tagName === 'A' && css.display === 'inline') {
      let line = e.parentElement;
      while (getComputedStyle(line).display.startsWith('inline')) line = line.parentElement;
      const rest = line.cloneNode(true);
      for (const x of rest.querySelectorAll('a, button')) x.remove();
      if (/[a-z]{2}/i.test(rest.textContent)) continue;
    }
    const kind = (typeof e.className === 'string' ? e.className : '').split(' ').filter((c) => c && !c.startsWith('is-') && c !== 'active').slice(0, 2).join('.') || `${e.tagName.toLowerCase()} in ${(e.parentElement.className || e.parentElement.tagName).toString().split(' ')[0]}`;
    const tag = (n) => (n ? `${n.tagName.toLowerCase()}.${(typeof n.className === 'string' ? n.className : '').split(' ')[0]}` : 'the edge');
    const by = wide < least && tall >= least ? [[x - left - 1, y], [x + right + 1, y]] : [[x, y - up - 1], [x, y + down + 1]];
    out.push({ stop: [...new Set(by.map(([a, b]) => tag(document.elementFromPoint(a, b))))].join(' and '), kind, wide, tall, says: (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 24) });
  }
  return out;
}

const server = await startServer({ vars: { DEMO: '1' } });
let browser;
for (const options of [{ channel: 'chrome' }, { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' }, {}]) {
  try {
    browser = await chromium.launch(options);
    break;
  } catch {}
}
if (!browser) {
  await server.stop();
  throw new Error('Install Chrome/Chromium or set CHROMIUM_PATH');
}
const found = new Map();
const failed = [];
let seen = 0;
try {
  const names = pick(args, '--only', [...Object.keys(PAGES), ...Object.keys(SHEETS), 'arrange'], 'page');
  const views = pick(args, '--screen', Object.keys(SCREENS), 'screen').flatMap((screen) => names.filter((n) => !HERE[n] || (screen !== 'tablet' && HERE[n].includes('phone'))).map((name) => ({ screen, name })));
  const total = views.length;
  if (!total) throw new Error('That sheet opens on no touch screen, so there is nothing to check.');
  const look = async (page, { screen, name }) => {
    if (screen === 'small') await page.addInitScript(() => localStorage.setItem('pb-appearance', JSON.stringify({ density: 'compact' })));
    await page.goto(server.base + (PAGES[name] ?? SHEETS[name]?.[0] ?? '/?arrange=1'));
    await page.locator('main h1, main h2, .board .cell').first().waitFor({ state: 'attached' });
    await page.waitForTimeout(1200);
    if (name in SHEETS) await openSheet(page, name);
    if (name === 'arrange') await page.locator('.is-editing .board-bar').waitFor();
    if (!(name in PAGES)) await page.waitForTimeout(600);
    for (const f of await page.evaluate(short, [LEAST[screen], name in SHEETS])) {
      const key = `${screen} ${f.kind}`;
      const x = found.get(key) ?? { ...f, n: 0, on: new Set() };
      Object.assign(x, { n: x.n + 1, wide: Math.min(x.wide, f.wide), tall: Math.min(x.tall, f.tall) });
      x.on.add(name);
      found.set(key, x);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (views.length) {
      const view = views.shift();
      const context = await browser.newContext(SCREENS[view.screen]);
      context.setDefaultTimeout(12_000);
      let late;
      try {
        await Promise.race([look(await context.newPage(), view), new Promise((_, no) => (late = setTimeout(() => no(new Error(`took more than ${VIEW_MS / 1000} seconds`)), VIEW_MS)))]);
      } catch (e) {
        failed.push(`${view.name} on ${view.screen}: ${e.message.split('\n')[0]}`);
      }
      clearTimeout(late);
      await Promise.race([context.close(), new Promise((go) => setTimeout(go, 10_000))]).catch(() => {});
      if (++seen % 20 === 0) console.log(`${new Date().toLocaleTimeString('en-US')} ${seen} of ${total}`);
    }
  }));
} finally {
  await browser.close();
  await server.stop();
}
for (const [key, x] of [...found].sort()) console.log(`${key}: ${x.wide} by ${x.tall}, ${x.n} times, "${x.says}", stopped by ${x.stop}, on ${[...x.on].join(', ')}`);
if (failed.length) console.error(failed.join('\n'));
if (found.size || failed.length) process.exitCode = 1;
else console.log(`${seen} views, every control gives a finger enough.`);
