// Regenerates docs/screenshots from demo mode: builds the UI, starts two
// demo servers on spare ports (one set up, one a fresh install), drives a
// browser through every page, theme and editor, and writes the PNGs that
// README.md and docs/TOUR.md show.
//
//   npm run screenshots
//   npm run screenshots -- --walls   only the wall tablet pictures
//   npm run screenshots -- --update-run   only Update all part way through, wide and phone
//
// It uses an installed Chrome or Edge. Without either, run
// `npx playwright install chromium` once.

import { execSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { STARTERS } from '../shared/board.ts';

const OUT = 'docs/screenshots';
// 1920x1080 is the size the README shows; the phone is an iPhone 17 Pro.
const DESKTOP = { width: 1920, height: 1080 };
const PHONE = { width: 402, height: 874 };

async function launch() {
  for (const channel of ['chrome', 'msedge', 'chromium', undefined]) {
    try {
      return await chromium.launch(channel === 'chromium' ? { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' } : channel ? { channel } : {});
    } catch {
      /* try the next one */
    }
  }
  throw new Error('No browser found. Install Chrome, or run: npx playwright install chromium');
}

async function server(port, extra = {}, node = []) {
  const dir = mkdtempSync(join(tmpdir(), 'pb-shots-'));
  const proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', ...node, 'server/index.ts'], {
    env: { ...process.env, DEMO: '1', DATA_DIR: dir, PORT: String(port), ...extra },
    stdio: 'ignore',
  });
  const base = `http://localhost:${port}`;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${base}/api/session`)).ok) {
        const stop = async () => {
          // Wait for the server to let go of its database before removing it.
          await new Promise((r) => (proc.exitCode !== null ? r() : (proc.once('exit', r), proc.kill())));
          try {
            rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
          } catch {
            /* a temp folder left behind is harmless */
          }
        };
        return { base, stop };
      }
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  proc.kill();
  throw new Error(`Demo server on ${port} didn't start`);
}

const settle = (page, ms = 1600) => page.waitForTimeout(ms);

/** Saves a PNG capture as WebP, about a quarter of the size, via Chrome's canvas. */
let converter;
async function save(png, name) {
  converter ??= await browser.newPage();
  const url = await converter.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    c.getContext('2d').drawImage(img, 0, 0);
    return c.toDataURL('image/webp', 0.9);
  }, png.toString('base64'));
  writeFileSync(join(OUT, `${name}.webp`), Buffer.from(url.split(',')[1], 'base64'));
  console.log(`  ${name}.webp`);
}

async function shoot(page, name, opts = {}) {
  await save(await page.screenshot(opts), name);
}

/** One element instead of the page. */
async function shootEl(locator, name) {
  await save(await locator.screenshot(), name);
}

/**
 * A browser context with a look saved, as Settings would save it. Icons in
 * color: they read better in a screenshot. Reduced motion, so a number that
 * just changed isn't caught mid-roll. No demo label in the header.
 */
async function context(browser, opts, appearance) {
  const ctx = await browser.newContext({ reducedMotion: 'reduce', ...opts });
  await ctx.addInitScript((a) => localStorage.setItem('pb-appearance', JSON.stringify(a)), { icons: 'color', ...appearance });
  // The demo's own label says it is a demo; a screenshot of Patchboard shouldn't.
  await ctx.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => {
      const s = document.createElement('style');
      s.textContent = '.demo-pill{display:none!important}';
      document.head.append(s);
    });
  });
  return ctx;
}

// The wall boards a kitchen tablet swipes through, made on the demo `page`
// speaks to, and a household device that opens on the clock.
const WALLS = ['wall-clock', 'wall-markets', 'wall-house', 'wall-cameras', 'wall-media', 'wall-car'];
async function makeWalls(page) {
  const made = {};
  // The demo comes with a Car wall of its own; one board to a name.
  await page.evaluate(async () => {
    const { boards } = await (await fetch('/api/boards')).json();
    for (const b of boards.filter((b) => b.name === 'Car')) await fetch(`/api/boards/${b.id}`, { method: 'DELETE', headers: { 'X-Patchboard': 'action' } });
  });
  for (const id of WALLS) {
    const st = STARTERS.find((s) => s.id === id);
    // A new house wall leaves its Home Assistant card for you to fill; the picture shows it filled.
    const ha = 'light.living_room,light.kitchen,light.porch,scene.movie_night,lock.front_door,cover.garage_door';
    const widgets = st.board.widgets.map((w) => (w.type === 'homeassistant' ? { ...w, config: { ...w.config, entities: ha } } : w));
    made[id] = await page.evaluate(async (body) => (await (await fetch('/api/boards', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' }, body: JSON.stringify(body) })).json()).id, { ...st.board, widgets, name: st.name.replace('Wall: ', '').replace(/^./, (c) => c.toUpperCase()) });
  }
  const { path: link, panel } = await page.evaluate(async () => (await fetch('/api/household', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' }, body: JSON.stringify({ name: 'Kitchen tablet' }) })).json());
  const device = await page.evaluate(async () => (await (await fetch('/api/household')).json()).find((d) => d.name === 'Kitchen tablet').id);
  const pages = { opens: `/b/${made['wall-clock']}`, pages: [...WALLS.slice(1).map((id) => `/b/${made[id]}`), '/monitor'] };
  const view = (v) => page.evaluate(async ([id, body]) => fetch(`/api/household/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' }, body: JSON.stringify(body) }), [device, { ...pages, ...v }]);
  await view({});
  return { made, link, panel, device, view };
}

/**
 * The wall tablet pictures, all from demos whose clock stands still
 * (scripts/fixed-clock.mjs) at 4:18 PM, and at 11:40 PM for the night one,
 * on the same day, so the clocks, the forecast's hours and the moon agree
 * from one picture to the next. A household device goes back to its first
 * page when sent anywhere else, so the pages are turned the way a person
 * turns them: the right arrow.
 */
async function wallSet(browser) {
  const day = new Date();
  day.setHours(16, 18, 0, 0);
  const late = new Date(day);
  late.setHours(23, 40, 0, 0);
  const at = async (time, dim, take) => {
    const s = await server(3292, { FIXED_CLOCK: time.toISOString() }, ['--import', './scripts/fixed-clock.mjs']);
    const opened = [];
    const tablet = async (viewport) => {
      const ctx = await context(browser, { viewport, deviceScaleFactor: 2, colorScheme: 'dark' });
      opened.push(ctx);
      await ctx.clock.setFixedTime(time);
      return ctx.newPage();
    };
    try {
      const desk = await browser.newContext({ deviceScaleFactor: 2, colorScheme: 'dark' });
      opened.push(desk);
      await desk.clock.setFixedTime(time);
      const admin = await desk.newPage();
      await admin.goto(s.base + '/');
      const { link, view, made, device } = await makeWalls(admin);
      await view({ dim });
      await take(async (viewport) => {
        const p = await tablet(viewport);
        await p.goto(s.base + link);
        await settle(p, 3500);
        return p;
      }, { admin, view, made, device });
    } finally {
      await Promise.all(opened.map((c) => c.close()));
      await s.stop();
    }
  };
  await at(day, null, async (open, { admin, view, made, device }) => {
    const wp = await open({ width: 960, height: 600 });
    await shoot(wp, 'wall-clock');
    for (const id of [...WALLS.slice(1), 'wall-monitor']) {
      await wp.keyboard.press('ArrowRight');
      await settle(wp, 3500);
      await shoot(wp, id);
    }
    await shoot(await open({ width: 768, height: 1024 }), 'wall-portrait');
    // Settings, Devices for the site, beside the Monitor picture: the same
    // tablet, opened and on, set to open on Monitor, framed from the Devices
    // heading to the end of its Screen settings at 16 by 10.
    await view({ opens: '/monitor', pages: [`/b/${made['wall-clock']}`, `/b/${made['wall-house']}`], rotate: 120, dim: '22-7', tint: 'color' });
    await admin.setViewportSize({ width: 1280, height: 1000 });
    await admin.goto(`${new URL(admin.url()).origin}/settings?tab=devices&device=${device}`);
    await settle(admin, 1500);
    const clip = await admin.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const head = box(document.querySelector('.devices').closest('section').querySelector('h2, h3'));
      const parts = document.querySelectorAll('.device-editor .device-part');
      const end = box(parts[1]).bottom;
      const right = Math.max(...[...document.querySelectorAll('.device-editor .device-part, .device-head')].map((el) => box(el).right));
      const x = Math.max(0, head.left - 24), y = head.top - 24;
      let height = end - y + 24, width = height * 1.6;
      if (width < right - x + 24) { width = right - x + 24; height = width / 1.6; }
      return { x, y: y + scrollY, width: Math.round(width), height: Math.round(height) };
    });
    await shoot(admin, 'wall-settings', { clip, fullPage: true });
  });
  // Under the device's dimming, the 22 to 7 hours.
  await at(late, '22-7', async (open) => shoot(await open({ width: 960, height: 600 }), 'wall-night'));
}

/** Update all part way through a run: one container done, the next one pulling. It
 *  updates for real in the demo, so it runs last, after every page that shows the
 *  waiting updates. */
async function updateRun(browser, base) {
  const ctx = await context(browser, { viewport: DESKTOP, colorScheme: 'dark' });
  const up = await ctx.newPage();
  await up.goto(base + '/stacks');
  await settle(up);
  await up.evaluate(() => fetch('/api/updates/all', { method: 'POST', headers: { 'X-Patchboard': 'action' } }));
  // A demo update takes about six seconds; this lands inside the second one.
  await up.waitForTimeout(7500);
  await shoot(up, 'stacks-running');
  // The same run on a phone, a moment later: the pill in the top bar and the run's card.
  const ph = await context(browser, { viewport: PHONE, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  const pp = await ph.newPage();
  await pp.goto(base + '/stacks');
  await settle(pp);
  await shoot(pp, 'phone-stacks-running');
  await ph.close();
  await ctx.close();
}

console.log('Building the UI...');
execSync('npx vite build', { stdio: 'ignore' });
mkdirSync(OUT, { recursive: true });

const browser = await launch();
if (process.argv.includes('--walls')) {
  try {
    await wallSet(browser);
  } finally {
    await browser.close();
  }
  process.exit(0);
}
if (process.argv.includes('--update-run')) {
  const demo = await server(3290);
  try {
    await updateRun(browser, demo.base);
  } finally {
    await browser.close();
    await demo.stop();
  }
  process.exit(0);
}
const demo = await server(3290);
const fresh = await server(3291, { DEMO_EMPTY: '1' });

try {
  const dark = await context(browser, { viewport: DESKTOP, colorScheme: 'dark' });
  const page = await dark.newPage();
  const go = async (path, ms) => {
    await page.goto(demo.base + path);
    await settle(page, ms);
  };

  console.log('Pages');
  // A second board, so the tabs over the board show.
  await go('/');
  await page.evaluate(() => fetch('/api/boards', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' }, body: JSON.stringify({ version: 1, name: 'Movie night', widgets: [{ id: 'now', type: 'now', size: 'm' }, { id: 'recent', type: 'recent', size: 'xl' }] }) }));
  // The hero: Home as a fresh install arranges it, on one 1920 by 1080 screen.
  await go('/', 3000);
  await shoot(page, 'home');
  await page.getByRole('button', { name: /Plex: Severance/ }).first().hover();
  await settle(page, 400);
  await shoot(page, 'playback-preview');
  await page.keyboard.press('Escape');
  await page.mouse.move(0, 0);
  await go('/server');
  await shoot(page, 'server', { fullPage: true });
  // Monitor, at a Fire HD 8's size: the wall tablet it's built for. Long
  // enough for the feed and the live lines to fill in.
  {
    const wall = await context(browser, { viewport: { width: 960, height: 600 }, deviceScaleFactor: 2, colorScheme: 'dark' });
    const wp = await wall.newPage();
    await wp.goto(demo.base + '/monitor');
    await settle(wp, 9000);
    await shoot(wp, 'monitor');
    await wall.close();
  }
  // The car as a live engineering drawing, alone on a 16:9 screen as a TV
  // shows it, and one part opened onto its own sheet. Demo mode seeds the
  // drawings and the Car board.
  {
    const tv = await context(browser, { viewport: { width: 1920, height: 1080 }, colorScheme: 'light' }, { theme: 'graphite', scheme: 'light' });
    const tp = await tv.newPage();
    await tp.goto(demo.base + '/w/car/car');
    await settle(tp, 3500);
    await shoot(tp, 'car-sheet');
    await tp.getByRole('button', { name: /^Tire pressure:/ }).first().dispatchEvent('click');
    await settle(tp, 1200);
    await shoot(tp, 'car-detail');
    await tv.close();
  }
  // The same household device as an e-paper panel with no browser sees it.
  // The wall pictures themselves come from wallSet, at the end.
  {
    const { made, panel, device } = await makeWalls(page);
    const pic = await fetch(`${demo.base}${panel}`);
    writeFileSync(join(OUT, 'panel.png'), Buffer.from(await pic.arrayBuffer()));
    console.log('  panel.png');
    // The same panel showing one widget: Bitcoin's price from the markets board.
    const one = await fetch(`${demo.base}${panel}?widget=${made['wall-markets']}/markets`);
    writeFileSync(join(OUT, 'panel-widget.png'), Buffer.from(await one.arrayBuffer()));
    console.log('  panel-widget.png');
    // Leave the demo as it was for the shots after this.
    await page.evaluate(async (id) => fetch(`/api/household/${id}`, { method: 'DELETE', headers: { 'X-Patchboard': 'action' } }), device);
    for (const id of Object.values(made)) await page.evaluate(async (id) => fetch(`/api/boards/${id}`, { method: 'DELETE', headers: { 'X-Patchboard': 'action' } }), id);
  }
  // The family's widgets: a Home Assistant list, thermostat, shades and people, and chores.
  {
    const board = { name: 'Family', columns: 4, widgets: [
      { id: 'attention', type: 'attention', size: 'm' },
      { id: 'list', type: 'halist', size: 's', config: { entities: 'todo.shopping_list' } },
      { id: 'thermo', type: 'climate', size: 's', config: { entities: 'climate.thermostat' } },
      { id: 'shades', type: 'shades', size: 's', config: { entities: 'cover.living_room_blinds,cover.office_shade,cover.garage_door' } },
      { id: 'people', type: 'people', size: 's', config: { entities: 'person.sam,person.alex,person.jo,person.riley' } },
      { id: 'chores', type: 'chores', size: 's', config: { chores: ['Water the plants=7', 'Change the furnace filter=90', 'Clean the gutters'].join(String.fromCharCode(10)) } },
    ] };
    const id = await page.evaluate(async (body) => (await (await fetch('/api/boards', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' }, body: JSON.stringify(body) })).json()).id, board);
    await page.evaluate(async (id) => fetch(`/api/chores/${id}/chores`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' }, body: JSON.stringify({ name: 'Water the plants', at: Date.now() - 9 * 86_400_000 }) }), id);
    await go(`/b/${id}`);
    await settle(page, 2500);
    await shoot(page, 'family');
    await page.evaluate(async (id) => fetch(`/api/boards/${id}`, { method: 'DELETE', headers: { 'X-Patchboard': 'action' } }), id);
  }
  // One number: a board of them, and one widget alone on a 480 by 320 Pi screen.
  {
    const n = (id, type, number, extra = {}) => ({ id, type, size: 's', config: { view: 'number', ...(number ? { number } : {}), ...extra } });
    const board = { name: 'Numbers', columns: 4, widgets: [{ id: 'attention', type: 'attention', size: 'm', config: { style: 'card', view: 'number' } }, n('vitals', 'vitals', 'cpu'), n('weather', 'weather', 'now'), n('markets', 'markets', '', { symbols: 'Bitcoin=BTC' }), n('speed', 'speed', 'down'), n('dns', 'dns', 'blocked'), n('countdown', 'countdown', '', { events: 'New Year=01-01' }), n('power', 'power', 'charge')] };
    const id = await page.evaluate(async (body) => (await (await fetch('/api/boards', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' }, body: JSON.stringify(body) })).json()).id, board);
    await go(`/b/${id}`);
    await settle(page, 2500);
    await shoot(page, 'one-number');
    const pi = await context(browser, { viewport: { width: 480, height: 320 }, deviceScaleFactor: 2, colorScheme: 'dark' });
    const pp = await pi.newPage();
    await pp.goto(`${demo.base}/w/${id}/markets`);
    await settle(pp, 3000);
    await shoot(pp, 'one-widget');
    await pi.close();
    await page.evaluate(async (id) => fetch(`/api/boards/${id}`, { method: 'DELETE', headers: { 'X-Patchboard': 'action' } }), id);
  }
  await go('/stacks');
  await shoot(page, 'stacks');
  // The waiting image updates, with Update all beside them.
  await page.getByRole('button', { name: /image update/ }).click();
  await settle(page, 600);
  await shoot(page, 'stacks-updates');
  await page.getByRole('button', { name: /image update/ }).click();
  await go('/c/immich-server');
  await shoot(page, 'container');
  await go('/upcoming');
  await shoot(page, 'upcoming');
  await go('/weather');
  await shoot(page, 'weather');
  await go('/reading');
  await shoot(page, 'reading-edition');
  await go('/reading?e=1');
  await shoot(page, 'reading');

  // The house, then the network, as boards of their own, then back to the default.
  const board = (method, body) =>
    page.evaluate(
      ([m, b]) => fetch('/api/boards/home', { method: m, headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' }, body: b && JSON.stringify(b) }),
      [method, body],
    );
  await go('/');
  await board('PUT', {
    columns: 3,
    widgets: [
      { id: 'attention', type: 'attention', size: 'm', span: 1 },
      { id: 'ha-1', type: 'homeassistant', size: 'm', span: 2, config: { title: 'Downstairs', entities: 'light.living_room,light.kitchen,light.porch,scene.movie_night,switch.coffee_maker,sensor.living_room_temperature,binary_sensor.back_door,lock.front_door,cover.garage_door,sensor.house_power,person.sam,automation.night_lights' } },
      { id: 'car', type: 'car', size: 'm', span: 1 },
      { id: 'cameras-1', type: 'cameras', size: 'w', span: 2 },
      { id: 'wake', type: 'wake', size: 's', span: 1 },
    ],
  });
  await go('/', 1500);
  await shoot(page, 'house', { fullPage: true });

  // The machines: hosts, storage, power, drives, Proxmox, Docker hosts, the network, sync.
  await board('PUT', {
    columns: 3,
    widgets: [
      { id: 'hosts', type: 'hosts', size: 'l', span: 2 },
      { id: 'power', type: 'power', size: 's', span: 1 },
      { id: 'storage', type: 'storage', size: 'm', span: 1 },
      { id: 'proxmox', type: 'proxmox', size: 'm', span: 1 },
      { id: 'drives', type: 'drives', size: 's', span: 1 },
      { id: 'dockerhosts', type: 'dockerhosts', size: 's', span: 1 },
      { id: 'network', type: 'network', size: 's', span: 1 },
      { id: 'photos', type: 'photos', size: 's', span: 1 },
      { id: 'sync', type: 'sync', size: 's', span: 1 },
    ],
  });
  await go('/', 1500);
  await shoot(page, 'machines', { fullPage: true });

  // Widgets that need no setup: bookmarks, search, clocks, feeds, releases.
  await board('PUT', {
    columns: 3,
    widgets: [
      { id: 'search-1', type: 'search', size: 'xl', span: 3 },
      { id: 'bookmarks', type: 'bookmarks', size: 'm', span: 2 },
      { id: 'clocks-1', type: 'clocks', size: 's', span: 1, config: { zones: 'Mum=Europe/London\nTokyo=Asia/Tokyo\nSam=America/Los_Angeles' } },
      { id: 'rss-1', type: 'rss', size: 'm', span: 2, config: { feeds: 'https://example.com/feed.xml\nhttps://example.org/atom.xml' } },
      { id: 'releases-1', type: 'releases', size: 'm', span: 1, config: { repos: 'immich-app/immich\njellyfin/jellyfin\nsourpatchdad/patchboard' } },
    ],
  });
  await go('/', 1500);
  await shoot(page, 'everyday');

  // The household: calendar, a shared note, books and the house itself.
  await page.evaluate(() =>
    fetch('/api/notes/notes-1', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' },
      body: JSON.stringify({ text: 'Groceries\n- [ ] oat milk\n- [x] coffee\n- [ ] dog food\n\nGuest Wi-Fi: otterhouse / riverstones' }),
    }),
  );
  await board('PUT', {
    columns: 3,
    widgets: [
      { id: 'calendar', type: 'calendar', size: 'm', span: 1 },
      { id: 'notes-1', type: 'notes', size: 's', span: 1, config: { title: 'Kitchen' } },
      { id: 'books', type: 'books', size: 's', span: 1 },
      { id: 'watched', type: 'watched', size: 'm', span: 1 },
      { id: 'listening', type: 'listening', size: 'm', span: 1 },
      { id: 'upcoming', type: 'upcoming', size: 'm', span: 1 },
    ],
  });
  await go('/', 1500);
  // Book covers come from Open Library: wait until every image has loaded.
  await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 15_000 }).catch(() => {});
  await shoot(page, 'household', { fullPage: true });

  // The network: requests, speed tests, monitors and ad blocking.
  await board('PUT', {
    columns: 3,
    widgets: [
      { id: 'requests', type: 'requests', size: 'm', span: 1 },
      { id: 'downloads', type: 'downloads', size: 'l', span: 2 },
      { id: 'uptime', type: 'uptime', size: 'm', span: 1 },
      { id: 'speed', type: 'speed', size: 's', span: 1 },
      { id: 'dns', type: 'dns', size: 's', span: 1 },
    ],
  });
  await go('/', 1500);
  await shoot(page, 'network');
  await board('DELETE');
  await go('/logs/plex', 2500);
  await shoot(page, 'logs');
  await go('/downloads', 2500);
  await shoot(page, 'downloads');
  await go('/library', 2500);
  await shoot(page, 'library');
  await go('/library?view=indexers', 2500);
  await shoot(page, 'indexers');
  await go('/media', 2500);
  await shoot(page, 'media');
  await go('/blocking', 2500);
  await shoot(page, 'blocking');
  await go('/requests', 2500);
  await shoot(page, 'requests');
  await go('/');
  await page.keyboard.press('Control+k');
  await page.keyboard.type('plex');
  await settle(page, 500);
  await shoot(page, 'jump-to');
  await page.keyboard.press('Escape');

  await page.locator('.wordmark').focus();
  await page.keyboard.press('?');
  await shootEl(page.getByRole('dialog', { name: 'Help' }), 'keyboard-shortcuts');
  await page.keyboard.press('Escape');

  console.log('Making it yours');
  await go('/');
  await page.getByRole('button', { name: /Arrange board/ }).click();
  // Arrange board keeps the preview in place and floats its bar at the bottom.
  await page.evaluate(() => scrollTo(0, 0));
  await settle(page, 600);
  await shoot(page, 'customize');
  await page.getByRole('button', { name: 'Edit Reading' }).focus();
  await page.getByRole('button', { name: 'Edit Reading' }).click();
  await settle(page, 400);
  await shoot(page, 'widget-settings');
  await page.getByRole('dialog', { name: 'Edit Reading' }).getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Add widget', exact: true }).first().click();
  await page.getByRole('dialog', { name: 'Add widget' }).waitFor();
  await settle(page, 1500);
  await shoot(page, 'widget-gallery');
  await page.keyboard.press('Escape');
  await go('/apps');
  await page.getByRole('button', { name: 'Edit apps' }).first().click();
  await settle(page, 600);
  await shoot(page, 'edit-apps');
  await page.getByLabel('Immich: edit, hide or move').selectOption('edit');
  await page.getByRole('dialog').locator('.live-number select').first().selectOption('immich');
  await settle(page, 300);
  await shoot(page, 'live-number');
  await go('/server');
  await page.getByRole('button', { name: 'Customize' }).click();
  await settle(page, 400);
  await shoot(page, 'page-customize');
  await go('/settings');
  await shoot(page, 'settings-look', { fullPage: true });
  await go('/settings?tab=home');
  await shoot(page, 'settings-home', { fullPage: true });
  // Settings, Devices: a wall tablet's pages and look, set from the desk.
  {
    const made = await page.evaluate(async () => (await fetch('/api/household', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' }, body: JSON.stringify({ name: 'Kitchen tablet' }) })).json());
    await page.evaluate(async (id) => fetch(`/api/household/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' }, body: JSON.stringify({ opens: '/monitor', pages: ['/', '/weather'], rotate: 120, dim: '22-7', tint: 'color', look: { density: 'compact', clock24: false } }) }), made.id);
    await go(`/settings?tab=devices&device=${made.id}`);
    await shoot(page, 'settings-devices', { fullPage: true });
    await page.evaluate(async (id) => fetch(`/api/household/${id}`, { method: 'DELETE', headers: { 'X-Patchboard': 'action' } }), made.id);
  }
  await go('/settings?tab=alerts');
  await shoot(page, 'settings-alerts');
  await go('/settings?tab=connections');
  await shoot(page, 'integrations', { fullPage: true });
  // Connecting an app happens in its sheet, from Apps: Add an app, Emby, Connect.
  await go('/apps');
  await page.getByRole('button', { name: 'Add an app', exact: true }).click();
  const pick = page.getByRole('dialog', { name: 'Add an app' });
  await pick.getByRole('searchbox').fill('emby');
  await pick.locator('.add-app-row', { hasText: 'Emby' }).first().click();
  const emby = page.locator('.widget-settings[role=dialog]');
  await emby.waitFor();
  await emby.getByRole('button', { name: 'Connect', exact: true }).click();
  await emby.getByLabel('Address').fill('http://192.168.1.10:8096');
  await emby.getByLabel('API key').fill('a-key-you-paste');
  await emby.getByRole('button', { name: 'Test connection' }).click();
  await settle(page, 800);
  await shootEl(emby, 'integration-setup');
  await page.keyboard.press('Escape');

  // Coming from Homepage: its services.yaml pasted in, previewed.
  await go('/settings?tab=connections&import=homepage');
  const homepage = page.getByRole('dialog', { name: 'Import from Homepage' });
  await homepage.locator('textarea').first().fill(
    ['- Media:', '    - Plex:', '        href: http://192.168.1.10:32400/web', '        icon: plex.png', '        widget:', '          type: plex', '    - Sonarr:', '        href: http://192.168.1.10:8989', '        icon: sonarr.png', '        widget:', '          type: sonarr', '- Home:', '    - Home Assistant:', '        href: http://192.168.1.30:8123', '        icon: home-assistant.png', '    - Immich:', '        href: http://192.168.1.10:2283', '        icon: immich.png', '        widget:', '          type: immich'].join('\n'),
  );
  await homepage.locator('textarea').nth(1).fill(['- Links:', '    - r/selfhosted:', '        - href: https://reddit.com/r/selfhosted'].join('\n'));
  await settle(page, 900);
  await shootEl(homepage, 'import-homepage');

  console.log('Themes');
  const themes = [
    ['graphite', 'light'],
    ['midnight', 'dark'],
    ['forest', 'dark'],
    ['dusk', 'dark'],
    ['paper', 'light'],
    ['blueprint', 'dark'],
  ];
  for (const [theme, scheme] of themes) {
    const ctx = await context(browser, { viewport: DESKTOP, colorScheme: scheme }, { theme, scheme });
    const p = await ctx.newPage();
    await p.goto(demo.base + '/');
    await settle(p);
    await shoot(p, `theme-${theme}-${scheme}`);
    await ctx.close();
  }

  // Needs attention on its own, at twice the size, for the site's hero.
  const closeUp = await context(browser, { viewport: DESKTOP, deviceScaleFactor: 2, colorScheme: 'dark' });
  const closePage = await closeUp.newPage();
  await closePage.goto(demo.base + '/');
  await settle(closePage, 3000);
  await shootEl(closePage.locator('.masthead-status'), 'needs-you');
  await closeUp.close();

  const cardContext = await context(browser, { viewport: DESKTOP, colorScheme: 'dark' }, { homeServer: 'card' });
  const cardPage = await cardContext.newPage();
  await cardPage.goto(demo.base + '/');
  await settle(cardPage);
  await shootEl(cardPage.locator('.masthead'), 'home-header-server');
  await cardPage.emulateMedia({ forcedColors: 'active' });
  await shootEl(cardPage.locator('.masthead'), 'home-header-contrast');
  await cardContext.close();

  console.log('First run');
  const fp = await dark.newPage();
  await fp.goto(fresh.base + '/?setup=1');
  await settle(fp, 2500);
  await shoot(fp, 'first-run');

  console.log('Phone');
  const phone = await context(browser, { viewport: PHONE, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark' });
  const pp = await phone.newPage();
  for (const [path, name] of [
    ['/', 'phone-home'],
    ['/c/immich-server', 'phone-container'],
    ['/upcoming', 'phone-upcoming'],
    ['/stacks', 'phone-stacks'],
    ['/weather', 'phone-weather'],
    ['/server', 'phone-server'],
  ]) {
    await pp.goto(demo.base + path);
    await settle(pp);
    await shoot(pp, name);
  }
  const basic = await context(browser, { viewport: DESKTOP, colorScheme: 'dark' }, {
    homeStatusSize: 'hidden', homeServer: 'hidden', homeWeather: 'hidden', homeClockSize: 'small',
  });
  const bp = await basic.newPage();
  await bp.goto(demo.base + '/');
  await settle(bp);
  await shoot(bp, 'home-basic', { fullPage: true });
  console.log('Wall tablets');
  await wallSet(browser);
  console.log('Update all');
  await updateRun(browser, demo.base);
} finally {
  await browser.close();
  await Promise.all([demo.stop(), fresh.stop()]);
}
console.log(`Done: ${OUT}`);
