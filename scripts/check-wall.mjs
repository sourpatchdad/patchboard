// Wall boards, as a household tablet shows them, against an isolated demo
// database: every wall layout at three landscape and three upright tablet
// sizes, in English, German at the large text size and Dutch, and at the
// smallest tablet in every language at every text size. The house wall runs
// twice: as it starts, with its Home Assistant card empty, and with seven
// tiles pinned. On each it looks for words that run into other words, text
// that spills out of its card, and a card or words below the bottom of the
// screen, which nobody scrolls to on a wall. It waits for Fit to mark the
// board settled, fails one that hasn't within five seconds of showing, and
// measures it twice, a second apart, failing one that is still moving.
// Pictures under their captions (cameras, the car, the weather chart) are
// meant to sit there and are left out; text hidden for screen readers too.
// Screenshots of a failing view go to the folder in WALL_SHOTS, if set.
//
// Upright tablets are here because the site's wall screenshots found the sun
// and moon card drawing the moon over its own times on one.
//
// A view listed in KNOWN is a failure not yet fixed: it is reported and does
// not fail the check, and the check fails once it passes, so the list stays
// true.
//
// The server's clock stands at a fixed time, and the browser's starts there
// for each size and look, in one time zone, so the check draws the same
// boards whenever it runs and however long it has been running: the demo's
// forecast, clocks, progress and times ago all come from the time. The weather wall then runs
// again on fixed forecasts, the day's highest temperature just before
// sunset, at sunset, just after it and just after sunrise, where its label
// meets the marker's.
//
// Last, the media wall opens a dozen times with the page's frames and timers held
// back by turns, from a fixed list of numbers. Fit and the wall fill take turns
// measuring the board, and one order of them left it 6px past the screen for good:
// a busy machine met it once in 432 views, and this meets it in most runs.
//
// `--only=wall-clock` checks one layout. `--live-clock` runs on the real
// clock instead, without the forecasts, to see the boards as they are now;
// it reports every failure and fails on new ones only.

import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { STARTERS } from '../shared/board.ts';
import { knownFlags, pick } from './pick.ts';
import { startServer } from './start-server.ts';

const args = process.argv.slice(2);
knownFlags(args, ['--live-clock'], ['--only']);
const live = args.includes('--live-clock');
// A Wednesday afternoon in March, in one time zone for the server, the browser and the forecasts made here.
const CLOCK = '2026-03-18T14:05:00-05:00';
const ZONE = 'America/Chicago';
process.env.TZ = ZONE;
const shots = process.env.WALL_SHOTS;
const STARTS = STARTERS.filter((s) => s.id.startsWith('wall-')).map((s) => s.id);
// The house wall with its Home Assistant card filled: seven tiles, four rows of them.
const HOUSE7 = 'light.living_room,light.kitchen,light.porch,scene.movie_night,lock.front_door,cover.garage_door,sensor.living_room_temperature';
const WALLS = [...STARTS, 'wall-house-7'];
const CHECKED = pick(args, '--only', WALLS, 'wall layout');
const SIZES = [[960, 600], [1280, 800], [1920, 1080], [768, 1024], [800, 1280], [600, 960]];
const LOOKS = [{ lang: 'en', density: 'comfortable' }, { lang: 'de', density: 'large' }, { lang: 'nl', density: 'comfortable' }];
const LANGS = ['en', 'de', 'es', 'fr', 'it', 'nl', 'pt'];
const DENSITIES = ['compact', 'comfortable', 'large'];
// The smallest tablet in every language at every text size, besides the looks above.
const RUNS = [
  ...LOOKS.flatMap((look) => SIZES.map((size) => ({ look, size }))),
  ...LANGS.flatMap((lang) => DENSITIES.map((density) => ({ look: { lang, density }, size: [960, 600] }))).filter(({ look }) => !LOOKS.some((l) => l.lang === look.lang && l.density === look.density)),
];
/**
 * Views that fail today, as `layout size lang density`, each to be fixed.
 * None at the moment: a view that fails goes here with its cause, not out
 * of the check.
 */
const KNOWN = new Set([]);

const clock = live ? [] : ['--import', pathToFileURL('scripts/fixed-clock.mjs').href];
const server = await startServer({ node: clock, vars: { DEMO: '1', TZ: ZONE, ...(live ? {} : { FIXED_CLOCK: CLOCK }) } });
const base = server.base;
// The server's time, for the browser to start from: it stands still there.
const serverNow = () => (live ? Date.now() : Date.parse(CLOCK));

// Forecasts with the day's highest temperature where its label meets a
// marker's, in hours from the start of this one: to the peak, and to
// today's sunset or tomorrow's sunrise. Labels are written every third hour.
const FORECASTS = {
  'peak before sunset': { peak: 3, sunset: 4.5 },
  'peak at sunset': { peak: 4.33, sunset: 4.33 },
  'peak after sunset': { peak: 3, sunset: 1.5 },
  'peak after sunrise': { peak: 18.5, sunrise: 17 },
};
const local = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
function forecast(demo, { peak, sunset, sunrise }) {
  const h0 = new Date(serverNow());
  h0.setMinutes(0, 0, 0);
  const at = (hours) => h0.getTime() + hours * 3_600_000;
  const hours = Array.from({ length: 24 }, (_, i) => ({ ...demo.hours[i % demo.hours.length], time: local(at(i)), temp: Math.round(14 + 9 * Math.cos(((i - peak) / 24) * 2 * Math.PI)) }));
  const days = demo.days.map((d, i) => ({
    ...d,
    sunrise: i === 1 && sunrise != null ? local(at(sunrise)) : d.sunrise,
    sunset: i === 0 && sunset != null ? local(at(sunset)) : d.sunset,
  }));
  return { ...demo, tempNow: hours[0].temp, hours, days };
}
// In the page, before it loads: the weather source's data replaced with a forecast, in the snapshot and the event stream both.
function useForecast(weather) {
  const swap = (s) => (s && s.id === 'weather' ? { ...s, data: weather } : s);
  const snapshot = (s) => (s?.sources?.weather ? { ...s, sources: { ...s.sources, weather: swap(s.sources.weather) } } : s);
  const send = window.fetch;
  window.fetch = async (url, ...rest) => {
    const res = await send(url, ...rest);
    if (!String(url).endsWith('/api/snapshot') || !res.ok) return res;
    return new Response(JSON.stringify(snapshot(await res.json())), { status: res.status, headers: res.headers });
  };
  const Source = window.EventSource;
  window.EventSource = class extends Source {
    set onmessage(fn) {
      super.onmessage = (m) => {
        const e = JSON.parse(m.data);
        const out = e.type === 'source' ? { ...e, state: swap(e.state) } : e.type === 'sources' ? { ...e, sources: snapshot({ sources: e.sources }).sources } : e;
        fn(new MessageEvent('message', { data: JSON.stringify(out) }));
      };
    }
    get onmessage() {
      return super.onmessage;
    }
  };
}
// In the page, before it loads: some frames and short timers come late, the same ones for the same seed.
function heldBack(seed) {
  let n = seed;
  const next = () => {
    n = (n + 0x6d2b79f5) | 0;
    let t = Math.imul(n ^ (n >>> 15), 1 | n);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const frame = window.requestAnimationFrame.bind(window);
  const cancel = window.cancelAnimationFrame.bind(window);
  const waiting = new Map();
  let ids = 1e6;
  window.requestAnimationFrame = (fn) => {
    const id = ++ids;
    let left = next() < 0.5 ? 0 : Math.floor(next() * 5);
    const step = (at) => {
      if (left-- > 0) return void waiting.set(id, frame(step));
      waiting.delete(id);
      fn(at);
    };
    waiting.set(id, frame(step));
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    cancel(waiting.get(id) ?? id);
    waiting.delete(id);
  };
  const timer = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms, ...rest) => timer(fn, (ms ?? 0) + (ms < 200 ? next() * 40 : 0), ...rest);
}
const HELD_BACK = 12;
const H = { 'Content-Type': 'application/json', 'X-Patchboard': 'action' };

// In the page: each card's words that collide or leave the card, and anything below the screen.
function inspect() {
  const bad = [];
  const screen = window.innerHeight;
  const shown = (e) => {
    if (e.closest('.sr-only')) return false;
    // Kept for screen readers only, the way .sr-only does it.
    for (let a = e; a; a = a.parentElement) if (getComputedStyle(a).clipPath === 'inset(50%)') return false;
    const s = getComputedStyle(e);
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05 && e.getClientRects().length > 0;
  };
  const label = (e) => (e.textContent || '').trim().slice(0, 28);
  const ink = document.createElement('canvas').getContext('2d');
  // Every card: the first version of this check looked only at cards grown to the bottom, and missed one pushed past it.
  for (const cell of document.querySelectorAll('main .cell')) {
    if (!shown(cell)) continue;
    const box = cell.getBoundingClientRect();
    const name = cell.dataset.type;
    // Nobody scrolls a wall: a card past the bottom of the screen is cut off there.
    if (box.bottom > screen + 1) bad.push(`${name}: the card ends ${Math.round(box.bottom - screen)}px below the screen`);
    const words = [...cell.querySelectorAll('*')]
      .filter((e) => shown(e) && !e.closest('svg') && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
      .map((e) => {
        // The element's own words; a child (a clock's smaller PM) is measured on its own.
        const own = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim());
        const rs = own.flatMap((n) => {
          const range = document.createRange();
          range.selectNodeContents(n);
          return [...range.getClientRects()];
        }).filter((r) => r.width > 1 && r.height > 1);
        if (!rs.length) return null;
        const t = Math.min(...rs.map((r) => r.top));
        const b = Math.max(...rs.map((r) => r.bottom));
        // Where the letters themselves are, not the font's whole height: a clock's
        // 120px digits sit well below the top of their box, which reached the heading above.
        const s = getComputedStyle(e);
        ink.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
        const m = ink.measureText(own.map((n) => n.textContent).join('').trim());
        const zoom = parseFloat(getComputedStyle(document.body).zoom) || 1;
        // One line, though React may write it as several pieces of text: "63" and "°".
        const lines = rs.every((r) => Math.abs(r.top - rs[0].top) < 1 && Math.abs(r.bottom - rs[0].bottom) < 1) ? 1 : 0;
        const top = lines ? t + (m.fontBoundingBoxAscent - m.actualBoundingBoxAscent) * zoom : t;
        const bottom = lines ? t + (m.fontBoundingBoxAscent + m.actualBoundingBoxDescent) * zoom : b;
        return { e, l: Math.min(...rs.map((r) => r.left)), r: Math.max(...rs.map((r) => r.right)), t, b, it: Math.max(t, top), ib: Math.min(b, bottom) };
      })
      .filter(Boolean);
    for (const w of words) {
      // Cut off on purpose (an ellipsis, a list that scrolls) is not a spill.
      let held = false;
      for (let a = w.e.parentElement; a && a !== cell; a = a.parentElement) {
        const s = getComputedStyle(a);
        if (s.overflow !== 'visible' || s.textOverflow === 'ellipsis') {
          held = true;
          break;
        }
      }
      if (!held && (w.r > box.right + 2 || w.l < box.left - 2 || w.b > box.bottom + 2)) bad.push(`${name}: "${label(w.e)}" leaves its card`);
      if (w.b > screen + 1) bad.push(`${name}: "${label(w.e)}" falls below the screen`);
    }
    for (let i = 0; i < words.length; i++) {
      for (let j = i + 1; j < words.length; j++) {
        const a = words[i];
        const c = words[j];
        if (a.e.contains(c.e) || c.e.contains(a.e)) continue;
        const across = Math.min(a.r, c.r) - Math.max(a.l, c.l);
        const down = Math.min(a.ib, c.ib) - Math.max(a.it, c.it);
        // Letters that meet, by more than a hairline.
        if (across > 4 && down > 1) bad.push(`${name}: "${label(a.e)}" runs into "${label(c.e)}"`);
      }
    }
  }
  if (document.documentElement.scrollWidth > innerWidth) bad.push('the page scrolls sideways');
  if (document.documentElement.scrollHeight > screen + 1) bad.push(`the page scrolls: ${document.documentElement.scrollHeight - screen}px below the screen`);
  return [...new Set(bad)];
}

// In the page, before it loads: what arrives and when, so a board that moves after Fit
// settled says why. Fonts, images and other files, and each message from the server.
function record() {
  const arrived = (window.__arrived = []);
  const at = () => Math.round(performance.now());
  document.fonts?.addEventListener('loadingdone', (e) => arrived.push([at(), `font ${e.fontfaces.map((f) => f.family).join(', ')}`]));
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) arrived.push([at(), `${e.initiatorType} ${e.name.replace(location.origin, '').slice(0, 60)}`]);
  }).observe({ type: 'resource', buffered: true });
  const Source = window.EventSource;
  window.EventSource = class extends Source {
    constructor(...args) {
      super(...args);
      this.addEventListener('message', (m) => {
        try {
          const e = JSON.parse(m.data);
          arrived.push([at(), `data ${e.type}${e.state?.id ? ` ${e.state.id}` : ''}`]);
        } catch {}
      });
    }
  };
}

// In the page: whether Fit and the wall fill have both finished with the board on screen
// (Board.tsx marks it settled and, while the fill is still growing cards, filling).
const settled = () => {
  const b = [...document.querySelectorAll('main .board[data-fit]')].find((x) => x.getClientRects().length && x.getBoundingClientRect().left > -innerWidth / 2 && x.getBoundingClientRect().left < innerWidth / 2);
  // The address changes before the board does: for a moment the last one is still up, settled long ago.
  return !!b && b.dataset.board === location.pathname.split('/b/')[1] && b.dataset.settled !== undefined && b.dataset.filling === undefined;
};
const SETTLE_MS = 5000;

// In the page: where every card of the board on screen is, to tell a board that has settled
// from one still moving. Only that board: a household device keeps its other pages drawn,
// hidden, with cards of the same names, and one of them drawing read as this one moving.
const where = () => {
  const b = [...document.querySelectorAll('main .board')].find((x) => x.getClientRects().length && x.getBoundingClientRect().left > -innerWidth / 2 && x.getBoundingClientRect().left < innerWidth / 2);
  return b ? [...b.querySelectorAll(':scope > .cell')].map((c) => { const r = c.getBoundingClientRect(); return `${c.id}:${Math.round(r.top)},${Math.round(r.height)}`; }).join(' ') : '';
};
// What moved between two of where()'s answers: each card, from and to.
const moved = (a, b) => {
  const was = Object.fromEntries(a.split(' ').map((x) => x.split(':')));
  return b.split(' ').map((x) => x.split(':')).filter(([id, v]) => was[id] !== v).map(([id, v]) => {
    const [t0, h0] = (was[id] ?? '?,?').split(',');
    const [t1, h1] = v.split(',');
    return `${id.replace(/^w-/, '')} top ${t0} to ${t1}, height ${h0} to ${h1}`;
  });
};

let browser;
let failed = 0;
let known = 0;
let views = 0;
let slowest = { ms: 0, key: '' };
const fixed = [];
// One view, shown at `shown`: settled, measured twice a second apart, then held against KNOWN.
async function check(page, key, title, shown) {
  views++;
  const done = await page.waitForFunction(settled, null, { timeout: SETTLE_MS, polling: 50 }).then(() => true, () => false);
  const took = Date.now() - shown;
  if (done && took > slowest.ms) slowest = { ms: took, key };
  const [before, since] = await page.evaluate(`[(${where})(), performance.now()]`);
  await page.waitForTimeout(1000);
  const bad = await page.evaluate(inspect);
  if (!done) bad.unshift(`Fit has not settled ${SETTLE_MS / 1000} seconds after the board showed`);
  const after = await page.evaluate(where);
  if (before !== after) {
    bad.push('the cards are still moving a second later');
    for (const m of moved(before, after)) bad.push(`  moved: ${m}`);
    const late = await page.evaluate((t) => (window.__arrived ?? []).filter(([at]) => at >= t).map(([at, what]) => `+${Math.round(at - t)}ms ${what}`), since);
    bad.push(late.length ? `  arrived after it settled: ${late.slice(0, 8).join('; ')}` : '  nothing arrived after it settled');
  }
  if (KNOWN.has(key)) {
    if (bad.length) known++;
    else if (!live) fixed.push(key);
  } else if (bad.length) failed++;
  if (bad.length) {
    console.error(`${KNOWN.has(key) ? '(known) ' : ''}${title}:\n  ${bad.slice(0, 12).join('\n  ')}`);
    if (shots) await page.screenshot({ path: join(shots, `${key.replace(/ /g, '-')}.png`) });
  }
}
try {
  const made = {};
  for (const id of WALLS) {
    const st = STARTERS.find((s) => s.id === id.replace('-7', ''));
    const widgets = id === 'wall-house-7' ? st.board.widgets.map((w) => (w.type === 'homeassistant' ? { ...w, config: { ...w.config, entities: HOUSE7 } } : w)) : st.board.widgets;
    const res = await fetch(`${base}/api/boards`, { method: 'POST', headers: H, body: JSON.stringify({ ...st.board, widgets, name: st.name }) });
    made[id] = (await res.json()).id;
  }
  const { path: link } = await (await fetch(`${base}/api/household`, { method: 'POST', headers: H, body: JSON.stringify({ name: 'Wall check' }) })).json();
  const device = (await (await fetch(`${base}/api/household`)).json()).find((d) => d.name === 'Wall check').id;
  // A second device that opens on the weather wall, for the forecasts.
  const { path: weatherLink } = await (await fetch(`${base}/api/household`, { method: 'POST', headers: H, body: JSON.stringify({ name: 'Weather check' }) })).json();
  const weatherDevice = (await (await fetch(`${base}/api/household`)).json()).find((d) => d.name === 'Weather check').id;
  // And one on the media wall, for the late frames.
  const { path: mediaLink } = await (await fetch(`${base}/api/household`, { method: 'POST', headers: H, body: JSON.stringify({ name: 'Late frames' }) })).json();
  const mediaDevice = (await (await fetch(`${base}/api/household`)).json()).find((d) => d.name === 'Late frames').id;
  const demoWeather = (await (await fetch(`${base}/api/snapshot`)).json()).sources.weather.data;
  for (const options of [{ channel: 'chrome' }, { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' }, {}]) {
    try {
      browser = await chromium.launch(options);
      break;
    } catch {}
  }
  if (!browser) throw new Error('Install Chrome/Chromium or set CHROMIUM_PATH');
  const pages = { opens: `/b/${made[WALLS[0]]}`, pages: WALLS.slice(1).map((id) => `/b/${made[id]}`) };
  let set = '';
  for (const { look, size: [w, h] } of RUNS) {
    if (set !== JSON.stringify(look)) {
      set = JSON.stringify(look);
      await fetch(`${base}/api/household/${device}`, { method: 'PUT', headers: H, body: JSON.stringify({ ...pages, look }) });
      await fetch(`${base}/api/household/${weatherDevice}`, { method: 'PUT', headers: H, body: JSON.stringify({ opens: `/b/${made['wall-weather']}`, pages: [], look }) });
    }
    {
      const context = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: 'dark', hasTouch: true, timezoneId: ZONE });
      await context.clock.install({ time: serverNow() });
      await context.addInitScript(record);
      const page = await context.newPage();
      await page.goto(base + link);
      await page.waitForURL(/\/b\//);
      let shown = Date.now();
      // A household device goes back to the page it opens on when sent anywhere else,
      // so each layout is reached the way a person does: the next page, by arrow key.
      for (const [i, id] of WALLS.entries()) {
        // This board on screen before anything is measured or the next arrow pressed: a
        // press while a swipe is still under way is lost, and the next board measured
        // would be the one before it. A press that was lost is made again, once.
        const at = (path, ms) => page.waitForFunction((p) => location.pathname === p, path, { timeout: ms }).then(() => true, () => false);
        if (!(await at(`/b/${made[id]}`, 2500))) {
          const path = await page.evaluate(() => location.pathname);
          if (i && path === `/b/${made[WALLS[i - 1]]}`) {
            await page.keyboard.press('ArrowRight');
            shown = Date.now();
          }
          if (!(await at(`/b/${made[id]}`, 5000))) throw new Error(`${id} never came on screen at ${w}x${h}, ${look.lang} ${look.density}: the page is at ${await page.evaluate(() => location.pathname)}`);
        }
        if (CHECKED.includes(id)) await check(page, `${id} ${w}x${h} ${look.lang} ${look.density}`, `${id} at ${w}x${h}, ${look.lang} ${look.density}`, shown);
        await page.keyboard.press('ArrowRight');
        shown = Date.now();
        // The swipe itself.
        await page.waitForTimeout(300);
      }
      await page.close();
      // The weather wall again, on each forecast.
      if (!live && CHECKED.includes('wall-weather')) {
        for (const [name, f] of Object.entries(FORECASTS)) {
          const page = await context.newPage();
          await page.addInitScript(useForecast, forecast(demoWeather, f));
          await page.goto(base + weatherLink);
          await page.waitForURL(/\/b\//);
          await check(page, `wall-weather ${w}x${h} ${look.lang} ${look.density} ${name}`, `wall-weather with the ${name} at ${w}x${h}, ${look.lang} ${look.density}`, Date.now());
          await page.close();
        }
      }
      await context.close();
    }
  }
  if (!live && CHECKED.includes('wall-media')) {
    await fetch(`${base}/api/household/${mediaDevice}`, { method: 'PUT', headers: H, body: JSON.stringify({ opens: `/b/${made['wall-media']}`, pages: [], look: LOOKS[0] }) });
    for (let seed = 1; seed <= HELD_BACK; seed++) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', hasTouch: true, timezoneId: ZONE });
      await context.clock.install({ time: serverNow() });
      await context.addInitScript(record);
      await context.addInitScript(heldBack, seed);
      const page = await context.newPage();
      await page.goto(base + mediaLink);
      await page.waitForURL(/\/b\//);
      await check(page, `wall-media 1280x800 late frames ${seed}`, `wall-media at 1280x800 with late frames, seed ${seed}`, Date.now());
      await context.close();
    }
  }
  // One widget that can't draw what it was sent, on a screen nobody touches: it comes back
  // by itself within a minute, and the board still fits before and after.
  if (!live && CHECKED.includes('wall-media')) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', hasTouch: true, serviceWorkers: 'block' });
    await context.clock.install();
    const page = await context.newPage();
    const board = await (await fetch(`${base}/api/boards/${made['wall-media']}`)).json();
    const { id } = await (await fetch(`${base}/api/boards`, { method: 'POST', headers: H, body: JSON.stringify({ ...board.board, name: 'Broken', widgets: [...board.board.widgets, { id: 'power', type: 'power', size: 's' }] }) })).json();
    let bad = true;
    await page.route('**/api/events', (r) => (bad ? r.abort() : r.continue()));
    await page.route('**/api/snapshot', async (r) => {
      const response = await r.fetch();
      const snapshot = await response.json();
      if (bad) snapshot.sources.nut = { ...snapshot.sources.nut, data: { ups: [null] } };
      await r.fulfill({ response, json: snapshot });
    });
    await page.goto(`${base}/b/${id}`);
    const broke = page.locator('.cell[data-type="power"] .broke');
    await broke.waitFor();
    await check(page, 'wall-media broken widget', 'a wall with a widget that broke', Date.now());
    bad = false;
    await Promise.all([page.waitForResponse((r) => r.url().endsWith('/api/snapshot')), page.evaluate(() => window.dispatchEvent(new Event('online')))]);
    await page.clock.runFor(61_000);
    const back = await broke.waitFor({ state: 'detached', timeout: 5000 }).then(() => true, () => false);
    if (!back) {
      failed++;
      console.error('A widget that broke on a wall did not come back by itself within a minute.');
    }
    // The board starts over for the widget's new height, a step at a time, and the mark from before it
    // came back is still on for the first of them: measured once the cards have held still for half a second.
    let [was, held] = ['', Date.now()];
    for (const from = Date.now(); Date.now() - held < 500 && Date.now() - from < SETTLE_MS; await page.waitForTimeout(50)) {
      const now = await page.evaluate(where);
      if (now !== was) [was, held] = [now, Date.now()];
    }
    await check(page, 'wall-media widget back', 'a wall with a widget that came back', Date.now());
    await context.close();
  }
} finally {
  await browser?.close();
  await server.stop();
}
if (fixed.length) console.error(`These views pass now; take them out of KNOWN:\n  ${fixed.join('\n  ')}`);
if (failed || fixed.length) {
  if (failed) console.error(`${failed} wall views have words that collide, leave their card or fall below the screen.`);
  process.exit(1);
}
if (!views) throw new Error('No wall view was measured.');
console.log(`Wall boards fit: ${CHECKED.length} layouts in ${RUNS.length} sizes and looks${live ? ' on the real clock' : `, and the weather wall on ${Object.keys(FORECASTS).length} forecasts, the media wall with late frames`}, ${views} views${known ? `, with ${known} known failures` : ''}. The slowest settled in ${(slowest.ms / 1000).toFixed(1)}s: ${slowest.key}.`);
