// Did a change that should show nothing change a picture? Takes the main pages
// of a build in the demo, with the clock, the readings and the motion held
// still, and compares two sets pixel by pixel. Screens differ from machine to
// machine, so take both sets on one, and commit neither.
//
//   npm run build && node scripts/compare-looks.mjs take <folder>
//   node scripts/compare-looks.mjs compare <before> <after> [folder for the differences]
//
// `take` photographs every view twice and stops at one that isn't the same both
// times: a page that moves by itself proves nothing. `--only=home,wall-media`
// takes some pages.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { STARTERS } from '../shared/board.ts';
import { knownFlags, pick } from './pick.ts';
import { startServer } from './start-server.ts';

const flags = process.argv.slice(2).filter((a) => a.startsWith('--'));
const [what, a, b, out] = process.argv.slice(2).filter((x) => !x.startsWith('--'));
knownFlags(flags, [], ['--only']);
const TIME = new Date(2026, 5, 17, 16, 18);

const PAGES = { home: '/', server: '/server', apps: '/apps', stacks: '/stacks', container: '/c/jellyfin', media: '/media', downloads: '/downloads', requests: '/requests', upcoming: '/upcoming', library: '/library', reading: '/reading', monitor: '/monitor', look: '/settings?tab=look', alerts: '/settings?tab=alerts', connections: '/settings?tab=connections' };
const WALLS = ['wall-clock', 'wall-house', 'wall-media'];
const SIZES = { desktop: { viewport: { width: 1440, height: 900 } }, phone: { viewport: { width: 402, height: 874 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } };
const WALL = { wall: { viewport: { width: 1280, height: 800 }, hasTouch: true } };
const LOOKS = {
  graphite: { theme: 'graphite', scheme: 'dark' },
  paper: { theme: 'paper', scheme: 'light' },
  custom: { theme: 'custom', custom: { bg: '#1b2430', ink: '#d7dde5', accent: '#c98a3a' } },
  eink: { theme: 'graphite', scheme: 'light', eink: true },
};

async function launch() {
  for (const options of [{ channel: 'chrome' }, { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' }, {}]) {
    try {
      return await chromium.launch(options);
    } catch {}
  }
  throw new Error('Install Chrome/Chromium or set CHROMIUM_PATH');
}

/** How two pictures differ, worked out in the browser: nothing here decodes a PNG. */
async function differ(page, x, y) {
  return page.evaluate(async ([X, Y]) => {
    const load = async (s) => {
      const i = new Image();
      i.src = `data:image/png;base64,${s}`;
      await i.decode();
      return i;
    };
    const [p, q] = await Promise.all([load(X), load(Y)]);
    if (p.width !== q.width || p.height !== q.height) return { size: `${p.width}x${p.height}, now ${q.width}x${q.height}` };
    const c = document.createElement('canvas');
    c.width = p.width;
    c.height = p.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(p, 0, 0);
    const before = g.getImageData(0, 0, c.width, c.height).data;
    g.drawImage(q, 0, 0);
    const img = g.getImageData(0, 0, c.width, c.height);
    const box = [c.width, c.height, -1, -1];
    let pixels = 0;
    for (let i = 0; i < before.length; i += 4) {
      if (before[i] === img.data[i] && before[i + 1] === img.data[i + 1] && before[i + 2] === img.data[i + 2]) continue;
      pixels++;
      const at = [(i / 4) % c.width, Math.floor(i / 4 / c.width)];
      box[0] = Math.min(box[0], at[0]);
      box[1] = Math.min(box[1], at[1]);
      box[2] = Math.max(box[2], at[0]);
      box[3] = Math.max(box[3], at[1]);
      img.data.set([255, 0, 255], i);
    }
    g.putImageData(img, 0, 0);
    return { pixels, box, picture: pixels ? c.toDataURL('image/png').split(',')[1] : '' };
  }, [x.toString('base64'), y.toString('base64')]);
}

async function take(folder) {
  mkdirSync(folder, { recursive: true });
  const server = await startServer({ vars: { DEMO: '1', FIXED_CLOCK: TIME.toISOString() }, node: ['--import', './scripts/fixed-clock.mjs', '--import', './scripts/still.mjs'] });
  const browser = await launch();
  const moving = [];
  let n = 0;
  try {
    const boards = {};
    for (const id of WALLS) {
      const st = STARTERS.find((s) => s.id === id);
      const r = await fetch(`${server.base}/api/boards`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' }, body: JSON.stringify({ ...st.board, name: id }) });
      if (!r.ok) throw new Error(`${id} was not made: ${r.status}`);
      boards[id] = `/b/${(await r.json()).id}`;
    }
    const all = { ...PAGES, ...boards };
    for (const name of pick(flags, '--only', Object.keys(all), 'page')) {
      for (const [size, screen] of Object.entries(name in boards ? WALL : SIZES)) {
        for (const [look, appearance] of Object.entries(LOOKS)) {
          const context = await browser.newContext({ ...screen, reducedMotion: 'reduce', colorScheme: 'dark' });
          await context.clock.setFixedTime(TIME);
          await context.addInitScript((l) => {
            localStorage.setItem('pb-appearance', JSON.stringify(l));
            Math.random = () => 0.5;
          }, appearance);
          const page = await context.newPage();
          const shoot = async () => {
            await page.goto(server.base + all[name]);
            await page.evaluate(() => document.fonts.ready);
            // Until nothing has moved for a second: Fit shortens lists in steps.
            await page.evaluate(async () => {
              let last = '';
              for (let same = 0, i = 0; same < 5 && i < 75; i++) {
                await new Promise((done) => setTimeout(done, 200));
                const now = `${document.documentElement.scrollHeight} ${document.querySelectorAll('main *').length}`;
                same = now === last ? same + 1 : 0;
                last = now;
              }
              await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
            });
            return page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' });
          };
          const [first, second] = [await shoot(), await shoot()];
          const file = `${name}-${size}-${look}`;
          if (!first.equals(second)) {
            const d = await differ(page, first, second);
            if (d.size || d.pixels) {
              moving.push(`${file}: ${d.size ?? `${d.pixels} pixels in ${d.box}`}`);
              if (d.picture) writeFileSync(join(folder, `moving-${file}.png`), Buffer.from(d.picture, 'base64'));
            }
          }
          writeFileSync(join(folder, `${file}.png`), first);
          n++;
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
    await server.stop();
  }
  if (moving.length) throw new Error(`Not the same twice, so not to be compared:\n${moving.join('\n')}`);
  console.log(`${n} pictures, each the same twice.`);
}

async function compare(before, after) {
  const names = (f) => readdirSync(f).filter((x) => x.endsWith('.png') && !x.startsWith('moving-')).sort();
  const [x, y] = [names(before), names(after)];
  const wrong = [...x.filter((n) => !y.includes(n)).map((n) => `${n}: only before`), ...y.filter((n) => !x.includes(n)).map((n) => `${n}: only after`)];
  if (!x.length) wrong.push(`${before} holds no pictures`);
  if (out) mkdirSync(out, { recursive: true });
  const browser = await launch();
  try {
    const page = await browser.newPage();
    for (const n of x.filter((f) => y.includes(f))) {
      const [p, q] = [readFileSync(join(before, n)), readFileSync(join(after, n))];
      if (p.equals(q)) continue;
      const d = await differ(page, p, q);
      if (d.size) wrong.push(`${n}: ${d.size}`);
      else if (d.pixels) {
        wrong.push(`${n}: ${d.pixels} pixels in ${d.box}`);
        if (out) writeFileSync(join(out, n), Buffer.from(d.picture, 'base64'));
      }
    }
  } finally {
    await browser.close();
  }
  if (wrong.length) {
    console.error(wrong.join('\n'));
    process.exitCode = 1;
  } else console.log(`${x.length} pictures, no pixel changed.`);
}

if (what === 'take' && a && !b) await take(a);
else if (what === 'compare' && a && b) await compare(a, b);
else throw new Error('Say: take <folder>, or compare <before> <after> [folder for the differences]');
