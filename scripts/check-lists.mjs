// What Fit holds back, and gives back. Opening a shortened list must leave the
// page, that card's top and every card beside it where they were, and closing
// it must restore the board exactly. Fit itself must settle: no list may keep
// growing and shrinking. On the demo's Home and on a fuller one.
//
// An upright tablet keeps three rows of every list and a bar for everything
// that's playing, and gives up space, never the size of text or a control.
// With Fit off nothing is shortened.
//
//   npm run build && node scripts/check-lists.mjs
//   --screen=desktop           upright, small, middle, large, side or desktop

import { chromium } from 'playwright-core';
import { knownFlags, pick } from './pick.ts';
import { startServer } from './start-server.ts';

const args = process.argv.slice(2);
knownFlags(args, [], ['--screen']);
const SCREENS = { upright: [820, 1180, true], small: [768, 1024, true], middle: [834, 1194, true], large: [1024, 1366, true], side: [1180, 820, true], desktop: [1440, 900, false] };
const BOARDS = { home: [], fuller: ['books', 'inbox'] };
const ONE_MS = 75_000;
/** A list may be cut, given back and cut once more; past that it is going round. */
const TURNS = 2;
const SETTLED_MS = 6_000;

const bad = [];
let passed = 0;
/** Shortened lists that were given room. */
let roomed = 0;
/** Of those, beside a column that ran past the end. */
let beside = 0;
const is = (what, ok, was = '') => (ok ? passed++ : bad.push(`${what}${was ? `: ${was}` : ''}`));

/** In the page: every card's place on the page, and how many rows it shows. */
const cards = () => ({
  y: Math.round(scrollY),
  all: [...document.querySelectorAll('.board > .cell')].map((c) => {
    const r = c.getBoundingClientRect();
    return { id: c.id, left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top + scrollY), height: Math.round(r.height), rows: c.querySelectorAll('li').length };
  }),
});

/** In the page, before anything loads: notes each change in how many rows the lists show. */
function watch() {
  window.__rows = [];
  // The page's own live line, so a check can send it news.
  const Line = window.EventSource;
  window.EventSource = class extends Line {
    constructor(...a) {
      super(...a);
      if (String(a[0]).endsWith('/api/events')) window.__line = this;
    }
  };
  let last = '';
  const look = () => {
    const now = {};
    for (const c of document.querySelectorAll('.board > .cell')) now[c.id] = c.querySelectorAll('li').length;
    const text = JSON.stringify(now);
    if (text !== last && text !== '{}') window.__rows.push([Math.round(performance.now()), JSON.parse((last = text))]);
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

/** Waits until Fit says it has nothing left to do and stays that way. */
const settled = async (page) => {
  await page.evaluate(() => void (window.__was = ''));
  await page.waitForFunction(() => {
    const now = `${document.querySelector('.board')?.dataset.settled !== undefined} ${[...document.querySelectorAll('.board > .cell')].map((c) => `${c.id}${Math.round(c.getBoundingClientRect().height)}`)}`;
    if (now !== window.__was || !now.startsWith('true')) (window.__was = now), (window.__at = performance.now());
    return performance.now() - window.__at > 700;
  }, undefined, { timeout: 20_000, polling: 100 });
};

/** In the page: how big text and controls are drawn, by kind, and what is playing. */
const drawn = () => {
  const size = {};
  for (const e of document.querySelectorAll('.home :is(h2, li, a, button, p, .status-line, .jack, .jack-label)')) {
    if (!e.getClientRects().length || e.closest('.cell-more')) continue;
    size[`${e.tagName} ${e.className}`.trim()] = parseFloat(getComputedStyle(e).fontSize);
  }
  return { size, rows: document.querySelectorAll('.cell[data-type="now"] .stream.playback').length };
};

async function check(browser, base, board, screen) {
  const [width, height, touch] = SCREENS[screen];
  const tag = `${board} ${screen}`;
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    page.on('pageerror', (e) => bad.push(`${tag}: ${e.message}`));
    await page.addInitScript(watch);
    await page.goto(base);
    await settled(page);

    const seen = await page.evaluate(() => window.__rows);
    const turned = {};
    const going = {};
    for (let i = 1; i < seen.length; i++) {
      for (const [id, rows] of Object.entries(seen[i][1])) {
        const way = Math.sign(rows - (seen[i - 1][1][id] ?? rows));
        if (!way) continue;
        if (going[id] && going[id] !== way) turned[id] = (turned[id] ?? 0) + 1;
        going[id] = way;
      }
    }
    is(`${tag}: a list went back and forth`, Object.values(turned).every((n) => n <= TURNS), JSON.stringify(turned));
    is(`${tag}: Fit was slow to settle`, seen.at(-1)[0] < SETTLED_MS, `${seen.at(-1)[0]} ms`);

    if (height > width) {
      const lists = await page.evaluate(() => [...document.querySelectorAll('.cell:has(.cell-more)')].map((c) => [c.id, [...c.querySelectorAll('.cell-body li')].filter((li) => li.getClientRects().length).length]));
      is(`${tag}: a list went under three rows`, lists.every(([, n]) => n >= 3), JSON.stringify(lists));
      const fitted = await page.evaluate(drawn);
      const loose = await context.newPage();
      loose.setDefaultTimeout(10_000);
      await loose.route('**/api/boards/home', async (r) => {
        const got = await (await r.fetch()).json();
        await r.fulfill({ json: { ...got, board: { ...got.board, fit: undefined } } });
      });
      await loose.goto(base);
      await loose.locator('.board > .cell').first().waitFor();
      await loose.waitForTimeout(1500);
      is(`${tag}: Fit is off and a list is short`, !(await loose.locator('.cell-more').count()));
      is(`${tag}: Fit is off and space is tightened`, !(await loose.locator('.board[data-snug]').count()));
      const whole = await loose.evaluate(drawn);
      const smaller = Object.keys(fitted.size).filter((k) => whole.size[k] && fitted.size[k] < whole.size[k]);
      is(`${tag}: Fit made text smaller`, !smaller.length, smaller.join(', '));
      is(`${tag}: Fit hid something that's playing`, whole.rows > 0 && fitted.rows >= Math.min(3, whole.rows), `${whole.rows} rows, then ${fitted.rows}`);
      await loose.close();
    }

    const press = (l) => (touch ? l.tap() : l.click());
    const ids = await page.evaluate(() => [...document.querySelectorAll('.cell:has(.cell-more)')].map((c) => c.id));
    for (const id of ids) {
      for (const from of ['top', 'end']) {
        const at = `${tag}, ${id} from the ${from}`;
        const button = page.locator(`#${id} .cell-more`);
        await page.evaluate((f) => scrollTo(0, f === 'end' ? 1e6 : 0), from);
        await button.scrollIntoViewIfNeeded();
        await page.waitForTimeout(150);
        const before = await page.evaluate(cards);
        const says = Number((await button.textContent()).match(/\d+/)?.[0]);
        await press(button);
        let moved = 0;
        for (let i = 0; i < 8; i++) {
          moved = Math.max(moved, Math.abs((await page.evaluate(() => Math.round(scrollY))) - before.y));
          await page.waitForTimeout(60);
        }
        const open = await page.evaluate(cards);
        const mine = (s) => s.all.find((c) => c.id === id);
        is(`${at}: the page moved`, moved <= 1, `${moved}px`);
        is(`${at}: the card's top moved`, mine(open).top === mine(before).top, `${mine(before).top} to ${mine(open).top}`);
        is(`${at}: nothing more showed`, mine(open).rows > mine(before).rows, `${mine(before).rows} rows, then ${mine(open).rows}`);
        is(`${at}: the button's number was wrong`, mine(open).rows - mine(before).rows === says, `it said ${says}, ${mine(open).rows - mine(before).rows} came`);
        // Only what the longer list reaches may move, and only down.
        const reached = new Set([id]);
        for (let more = true; more; ) {
          more = false;
          for (const c of before.all) {
            if (reached.has(c.id) || !before.all.some((o) => reached.has(o.id) && c.top > o.top && c.left < o.right && c.right > o.left)) continue;
            reached.add(c.id);
            more = true;
          }
        }
        for (const c of before.all) {
          if (c.id === id) continue;
          const now = open.all.find((o) => o.id === c.id);
          is(`${at}: ${c.id} changed`, ['left', 'right', 'height', 'rows'].every((k) => now[k] === c[k]), JSON.stringify([c, now]));
          is(`${at}: ${c.id} moved`, reached.has(c.id) ? now.top >= c.top : now.top === c.top, `${c.top} to ${now.top}`);
        }
        await button.scrollIntoViewIfNeeded();
        await press(button);
        await settled(page);
        const after = await page.evaluate(cards);
        is(`${at}: closing didn't restore the board`, JSON.stringify(after.all) === JSON.stringify(before.all), before.all.map((c, i) => [c, after.all[i]]).filter(([a, b]) => JSON.stringify(a) !== JSON.stringify(b)).map(([a, b]) => `${a.id} top ${a.top} to ${b?.top}, height ${a.height} to ${b?.height}, rows ${a.rows} to ${b?.rows}`).join('; '));
        is(`${at}: focus left the button`, await button.evaluate((b) => b === document.activeElement));
      }
    }
    // Fewer changes than when Fit counted them: the number follows, and never promises rows that aren't there.
    if (ids.includes('w-changes')) {
      const label = page.locator('#w-changes .cell-more');
      const was = await label.textContent();
      const all = (await (await fetch(`${base}/api/snapshot`)).json()).changes;
      await page.evaluate((changes) => window.__line.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type: 'changes', changes }) })), all.slice(0, Math.ceil(all.length / 2)));
      await page.waitForFunction((t) => document.querySelector('#w-changes .cell-more')?.textContent !== t, was, { timeout: 15_000 }).catch(() => {});
      await settled(page);
      const says = (await label.count()) ? Number((await label.textContent()).match(/\d+/)?.[0]) : 0;
      const short = (await page.evaluate(cards)).all.find((c) => c.id === 'w-changes').rows;
      if (says) await press(label);
      await page.waitForTimeout(400);
      const whole = (await page.evaluate(cards)).all.find((c) => c.id === 'w-changes').rows;
      is(`${tag}: after fewer changes the number was wrong`, whole - short === says, `${was}, then ${says}; ${whole - short} came`);
      if (says) await press(label);
      await settled(page);
    }
    if (ids.length) {
      const rows = () => page.evaluate(() => [...document.querySelectorAll('.board > .cell')].map((c) => `${c.id} ${c.querySelectorAll('li').length}`).join(', '));
      const button = page.locator(`#${ids[0]} .cell-more`);
      await button.scrollIntoViewIfNeeded();
      await press(button);
      await page.waitForTimeout(300);
      const open = await rows();
      // A browser's own bar comes and goes as the page scrolls.
      await page.setViewportSize({ width, height: height - 70 });
      await page.waitForTimeout(700);
      is(`${tag}: a shorter window changed an open list`, (await rows()) === open, `${open} | ${await rows()}`);
      await page.setViewportSize({ width: width - 60, height });
      await settled(page);
      is(`${tag}: a narrower window left a list open`, !(await page.locator('.cell-more[aria-expanded="true"]').count()));
    }
    // Room opens under a shortened list: its rows come back, also while a card in another column runs past the end.
    for (const crowded of [false, true]) {
      await page.setViewportSize({ width, height });
      await page.reload();
      await settled(page);
      const at = `${tag}: ${crowded ? 'with another column too long, ' : ''}room came`;
      const plan = await page.evaluate(() => {
        const all = [...document.querySelectorAll('.board > .cell')].map((c) => ({ id: c.id, r: c.getBoundingClientRect(), short: !!c.querySelector('.cell-more'), rows: c.querySelectorAll('.cell-body li').length }));
        const beside = (a, b) => a.r.left < b.r.right - 1 && a.r.right > b.r.left + 1;
        for (const list of all.filter((c) => c.short)) {
          const gives = all.filter((c) => c !== list && !c.short && beside(c, list) && c.r.height > 90).sort((a, b) => b.r.height - a.r.height)[0];
          const far = all.filter((c) => !c.short && !beside(c, list) && (!gives || !beside(c, gives))).sort((a, b) => b.r.bottom - a.r.bottom)[0];
          if (gives) return { list: list.id, rows: list.rows, gives: gives.id, far: far?.id };
        }
        return null;
      });
      if (!plan || (crowded && !plan.far)) continue;
      if (crowded) {
        await page.evaluate((id) => {
          const c = document.getElementById(id);
          const end = Math.max(...[...document.querySelectorAll('.board > .cell')].map((o) => o.getBoundingClientRect().bottom));
          c.querySelector('.cell-body').style.minHeight = `${c.querySelector('.cell-body').offsetHeight + end - c.getBoundingClientRect().bottom + 40}px`;
        }, plan.far);
        await settled(page);
        // Too far past the window, Fit gives up and shows every list whole: there are no rows to come back.
        if (!(await page.locator(`#${plan.list} .cell-more`).count())) continue;
      }
      const rows = () => page.evaluate((id) => document.querySelectorAll(`#${id} .cell-body li`).length, plan.list);
      const before = await rows();
      await page.evaluate((id) => void (document.querySelector(`#${id} .cell-body`).style.display = 'none'), plan.gives);
      await settled(page);
      const now = await rows();
      roomed++;
      if (crowded) beside++;
      is(`${at}, and ${plan.list} stayed short`, now > before, `${before} rows, then ${now}, after ${plan.gives} went`);
    }
    return ids.length;
  } finally {
    await context.close().catch(() => {});
  }
}

const server = await startServer({ vars: { DEMO: '1' } });
let browser;
let lists = 0;
try {
  for (const options of [{ channel: 'chrome' }, { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' }, {}]) {
    try { browser = await chromium.launch(options); break; } catch {}
  }
  if (!browser) throw new Error('Install Chrome/Chromium or set CHROMIUM_PATH');
  const api = `${server.base}/api/boards/home`;
  const { board: home } = await (await fetch(api)).json();
  for (const [board, extra] of Object.entries(BOARDS)) {
    if (extra.length) {
      const put = await fetch(api, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-patchboard': 'action' }, body: JSON.stringify({ ...home, widgets: [...home.widgets, ...extra.map((type) => ({ id: type, type, size: 'm' }))] }) });
      if (!put.ok) throw new Error(`The fuller board didn't save: ${put.status}`);
    }
    await Promise.all(pick(args, '--screen', Object.keys(SCREENS), 'screen').map(async (screen) => {
      let late;
      try {
        const n = await Promise.race([check(browser, server.base, board, screen), new Promise((_, no) => (late = setTimeout(() => no(new Error(`took more than ${ONE_MS / 1000} seconds`)), ONE_MS)))]);
        lists += n;
        console.log(`  ${board} ${screen}: ${n} shortened`);
      } catch (e) {
        bad.push(`${board} ${screen}: ${e.message.split('\n')[0]}`);
      } finally {
        clearTimeout(late);
      }
    }));
  }
  if (!roomed) bad.push('No shortened list was given room, so that was not checked');
  else if (!beside && args.length === 0) bad.push('No list was given room beside a column that runs past the end, so that was not checked');
  if (!lists) bad.push('No list was shortened, so nothing was checked');
} finally {
  await browser?.close().catch(() => {});
  await server.stop();
}
for (const b of bad) console.log(`FAIL ${b}`);
console.log(bad.length ? `${bad.length} failed, ${passed} passed` : `Fit's lists open and close in place: ${lists} lists, ${passed} checks.`);
process.exitCode = bad.length ? 1 : 0;
