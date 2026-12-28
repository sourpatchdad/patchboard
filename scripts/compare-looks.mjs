// Did a change that should show nothing change a picture? Takes the main pages
// of a build in the demo, with the clock, the readings and the motion held
// still, and compares two sets pixel by pixel. Screens differ from machine to
// machine, so take both sets on one, and commit neither.
//
//   npm run build && node scripts/compare-looks.mjs take <before>
//   (change something) npm run build && node scripts/compare-looks.mjs take <after> --data=<before>
//   node scripts/compare-looks.mjs compare <before> <after> [folder for the differences]
//
// `take` photographs every view twice and stops at one that isn't the same both
// times: a page that moves by itself proves nothing. The demo's readings move on
// with the clock, so each answer from the server is kept the first time it is
// asked for (answers.json, in the folder) and given again after that; `--data`
// gives the second set the first one's. `--only=home,wall-media` takes some pages.
//
// A view has a minute and is tried twice, then the run goes on and fails at the
// end. `--resume` takes only what is missing from a set that was cut off, and
// refuses one taken with another build, another version of this script or other data.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { STARTERS } from '../shared/board.ts';
import { knownFlags, pick } from './pick.ts';
import { startServer } from './start-server.ts';

const flags = process.argv.slice(2).filter((a) => a.startsWith('--'));
const [what, a, b, out] = process.argv.slice(2).filter((x) => !x.startsWith('--'));
knownFlags(flags, ['--resume'], ['--only', '--data']);
const resume = flags.includes('--resume');
const data = flags.find((f) => f.startsWith('--data='))?.slice(7);
const AT_ONCE = 4;
const VIEW_MS = 60_000;
const sha = (x) => createHash('sha256').update(x).digest('hex');
const TIME = new Date(2026, 5, 17, 16, 18);

const PAGES = { home: '/', server: '/server', apps: '/apps', stacks: '/stacks', container: '/c/jellyfin', media: '/media', downloads: '/downloads', requests: '/requests', upcoming: '/upcoming', library: '/library', reading: '/reading', monitor: '/monitor', look: '/settings?tab=look', alerts: '/settings?tab=alerts', connections: '/settings?tab=connections' };
// A sheet over a page: where it is, and what to press, in turn. In two looks, at the size of the window.
const SHEETS = {
  gallery: ['/', '.board-foot button:text-is("Add widget")'],
  widget: ['/', '.board-foot button:text-is("Add widget")', '.gallery-card button:not(:disabled)'],
  numbers: ['/', '.board-foot button:text-is("Add widget")', '.gallery-card button:has(strong:text("API numbers"))'],
  'new-board': ['/', 'button:text-is("New board")'],
  header: ['/', '.board-header-settings'],
  help: ['/', '.topbar-help'],
  more: ['/', 'nav button:has-text("More")'],
  customize: ['/server', 'button:text-is("Customize")'],
  mutes: ['/monitor', '.mon-mute'],
  import: ['/settings?tab=connections&part=apps', 'button:text-is("Import from Homepage")'],
  service: ['/apps?service=plex'],
  'add-app': ['/apps?add=1'],
  'edit-app': ['/apps?app=Immich'],
  'whats-new': ['/settings', '.version-line'],
};
const HERE = { help: ['desktop'], more: ['phone'] };
const WALLS = ['wall-clock', 'wall-house', 'wall-media'];
const SIZES = { desktop: { viewport: { width: 1440, height: 900 } }, phone: { viewport: { width: 402, height: 874 }, hasTouch: true, isMobile: true } };
const WALL = { wall: { viewport: { width: 1280, height: 800 }, hasTouch: true } };
const LOOKS = {
  graphite: { theme: 'graphite', scheme: 'dark' },
  paper: { theme: 'paper', scheme: 'light' },
  custom: { theme: 'custom', custom: { bg: '#1b2430', ink: '#d7dde5', accent: '#c98a3a' } },
  eink: { theme: 'graphite', scheme: 'light', eink: true },
};

// Everything is drawn by the processor, and a picture only once it is decoded:
// the graphics card and Chrome's quick first drafts differ between two takes.
const args = ['--disable-gpu', '--disable-checker-imaging', '--disable-partial-raster', '--force-color-profile=srgb', '--disable-lcd-text'];

async function launch() {
  for (const options of [{ channel: 'chrome' }, { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' }, {}]) {
    try {
      return await chromium.launch({ ...options, args });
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
    let most = 0;
    for (let i = 0; i < before.length; i += 4) {
      if (before[i] === img.data[i] && before[i + 1] === img.data[i + 1] && before[i + 2] === img.data[i + 2]) continue;
      pixels++;
      for (let k = 0; k < 3; k++) most = Math.max(most, Math.abs(before[i + k] - img.data[i + k]));
      const at = [(i / 4) % c.width, Math.floor(i / 4 / c.width)];
      box[0] = Math.min(box[0], at[0]);
      box[1] = Math.min(box[1], at[1]);
      box[2] = Math.max(box[2], at[0]);
      box[3] = Math.max(box[3], at[1]);
      img.data.set([255, 0, 255], i);
    }
    g.putImageData(img, 0, 0);
    return { pixels, most, box, picture: pixels ? c.toDataURL('image/png').split(',')[1] : '' };
  }, [x.toString('base64'), y.toString('base64')]);
}

/** Written beside and then moved over, so a run cut off here leaves the last whole one. */
function save(file, text) {
  writeFileSync(`${file}.new`, text);
  renameSync(`${file}.new`, file);
}

/** `work`, or an error once `ms` have passed: Playwright's own limits don't cover what runs inside a page. */
async function within(ms, what, work) {
  let late;
  try {
    return await Promise.race([work, new Promise((_, no) => (late = setTimeout(() => no(new Error(`${what} took more than ${ms / 1000} seconds`)), ms)))]);
  } finally {
    clearTimeout(late);
  }
}

/** What a set was taken with. Pictures from two of these don't belong together. */
function madeWith() {
  const files = readdirSync('dist/web', { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name)).sort();
  return {
    build: sha(files.map((f) => `${f} ${sha(readFileSync(f))}`).join('\n')),
    script: sha(readFileSync(process.argv[1])),
    data: data ? sha(readFileSync(join(data, 'answers.json'))) : 'its own',
  };
}

async function take(folder) {
  mkdirSync(folder, { recursive: true });
  const record = join(folder, 'taken.json');
  const by = madeWith();
  let taken = { by, done: {} };
  if (existsSync(record)) {
    if (!resume) throw new Error(`${folder} already holds a set: name another folder, or add --resume`);
    taken = JSON.parse(readFileSync(record, 'utf8'));
    const other = Object.keys(by).filter((k) => taken.by[k] !== by[k]);
    if (other.length) throw new Error(`Not resumed: ${other.join(' and ')} changed since ${folder} was taken`);
    for (const [f, was] of Object.entries(taken.done)) if (!existsSync(join(folder, `${f}.png`)) || sha(readFileSync(join(folder, `${f}.png`))) !== was) delete taken.done[f];
  }
  const server = await startServer({ vars: { DEMO: '1', FIXED_CLOCK: TIME.toISOString() }, node: ['--import', './scripts/fixed-clock.mjs', '--import', './scripts/still.mjs'] });
  const browser = await launch();
  const moving = [];
  let n = 0;
  const own = join(folder, 'answers.json');
  const kept = resume && existsSync(own) ? own : data ? join(data, 'answers.json') : '';
  if (kept && !existsSync(kept)) throw new Error(`${kept} is not there: take that set first`);
  const answers = new Map(kept ? Object.entries(JSON.parse(readFileSync(kept, 'utf8'))) : []);
  // Live lines (the readings, a log, an update) stay closed, so nothing arrives after the page has loaded.
  const answer = async (route) => {
    const r = route.request();
    const key = r.url().slice(server.base.length);
    if (r.resourceType() === 'eventsource') return route.abort();
    if (r.method() !== 'GET') return route.continue();
    if (!answers.has(key)) {
      const got = await route.fetch();
      const now = { status: got.status(), type: got.headers()['content-type'] ?? '', body: (await got.body()).toString('base64') };
      if (!answers.has(key)) answers.set(key, now);
    }
    const a = answers.get(key);
    await route.fulfill({ status: a.status, contentType: a.type, body: Buffer.from(a.body, 'base64') });
  };
  try {
    const boards = {};
    for (const id of WALLS) {
      const st = STARTERS.find((s) => s.id === id);
      const r = await fetch(`${server.base}/api/boards`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' }, body: JSON.stringify({ ...st.board, name: id }) });
      if (!r.ok) throw new Error(`${id} was not made: ${r.status}`);
      boards[id] = `/b/${(await r.json()).id}`;
    }
    const views = [];
    const all = { ...PAGES, ...boards, ...Object.fromEntries(Object.entries(SHEETS).map(([k, [path]]) => [k, path])) };
    for (const name of pick(flags, '--only', Object.keys(all), 'page')) {
      for (const [size, screen] of Object.entries(name in boards ? WALL : SIZES)) {
        if (HERE[name] && !HERE[name].includes(size)) continue;
        for (const [look, appearance] of Object.entries(LOOKS)) {
          if (name in SHEETS && !['graphite', 'eink'].includes(look)) continue;
          const file = `${name}-${size}-${look}`;
          if (taken.done[file]) continue;
          const view = async (keep) => {
            const wrong = [];
            const context = await browser.newContext({ ...screen, serviceWorkers: 'block', reducedMotion: 'reduce', colorScheme: 'dark' });
            keep(context);
            await context.clock.setFixedTime(TIME);
            await context.addInitScript((l) => {
              localStorage.setItem('pb-appearance', JSON.stringify(l));
              Math.random = () => 0.5;
            }, appearance);
            let open = 0;
            await context.route('**/api/**', async (route) => {
              open++;
              try {
                await answer(route);
              } catch (e) {
                // Leaving the page ends its requests; anything else is a picture without its data.
                if (!/closed|canceled|cancelled|already handled/i.test(e.message)) wrong.push(e.message.split('\n')[0]);
              } finally {
                open--;
              }
            });
            const page = await context.newPage();
            const shoot = async () => {
              await page.goto(server.base + all[name], { waitUntil: 'networkidle' });
              if (name in SHEETS) {
                for (const press of SHEETS[name].slice(1)) await page.locator(press).locator('visible=true').first().click({ timeout: 10_000 });
                await page.locator('[role="dialog"]').first().waitFor({ timeout: 10_000 });
                // The page behind has scrolled as far as it needed to for the press, which isn't always as far.
                await page.addStyleTag({ content: '.palette-backdrop { background: var(--bg) !important; backdrop-filter: none !important; }' });
              }
              await page.evaluate(() => document.fonts.ready);
              // Until nothing has moved for two seconds: Fit starts late on a busy computer and shortens lists in steps.
              await page.evaluate(async () => {
                let last = '';
                for (let same = 0, i = 0; same < 10 && i < 75; i++) {
                  await new Promise((done) => setTimeout(done, 200));
                  const now = [...document.querySelectorAll('body *')].map((e) => { const r = e.getBoundingClientRect(); return `${r.x},${r.y},${r.width},${r.height}`; }).join(' ');
                  same = now === last ? same + 1 : 0;
                  last = now;
                }
                // A picture further down isn't asked for until it is wanted.
                await Promise.all([...document.images].map((i) => {
                  i.loading = 'eager';
                  return Promise.race([i.decode().catch(() => {}), new Promise((done) => setTimeout(done, 5000))]);
                }));
              });
              // Then until two in a row are the same: a color can still arrive late.
              let seen;
              for (let i = 0; i < 40; i++) {
                if (open) {
                  seen = undefined;
                  await page.waitForTimeout(250);
                  continue;
                }
                const now = await page.screenshot({ fullPage: !(name in SHEETS), animations: 'disabled', caret: 'hide' });
                if (seen?.equals(now)) return now;
                seen = now;
                await page.waitForTimeout(250);
              }
              wrong.push('never held still');
              return page.screenshot({ fullPage: !(name in SHEETS), animations: 'disabled', caret: 'hide' });
            };
            // Once for nothing, so both pictures come from a browser that has the page's files.
            await page.goto(server.base + all[name], { waitUntil: 'networkidle' });
            const [first, second] = [await shoot(), await shoot()];
            if (!first.equals(second)) {
              const d = await differ(page, first, second);
              if (d.size || d.pixels) {
                wrong.push(`${d.size ?? `${d.pixels} pixels in ${d.box}, up to ${d.most} of 255`}`);
                if (d.picture) writeFileSync(join(folder, `moving-${file}.png`), Buffer.from(d.picture, 'base64'));
              }
            }
            if (wrong.length) throw new Error(wrong.join('; '));
            writeFileSync(join(folder, `${file}.png`), first);
            taken.done[file] = sha(first);
          };
          views.push({ file, view });
        }
      }
    }
    const count = views.length;
    if (resume) console.log(`Going on: ${Object.keys(taken.done).length} good, ${count} to take.`);
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      while (views.length) {
        const { file, view } = views.shift();
        for (let go = 1; go <= 2 && !taken.done[file]; go++) {
          let context;
          try {
            await within(VIEW_MS, 'It', view((c) => (context = c)));
          } catch (e) {
            console.log(`${file}, try ${go}: ${e.message.split('\n')[0]}`);
            if (go === 2) moving.push(`${file}: ${e.message.split('\n')[0]}`);
          }
          await within(10_000, 'Closing', context?.close()).catch(() => {});
        }
        // Both after every view, so a run that is cut off can be resumed.
        save(own, JSON.stringify(Object.fromEntries(answers)));
        save(record, JSON.stringify(taken));
        if (++n % 10 === 0 || !views.length) console.log(`${new Date().toLocaleTimeString('en-US')} ${n} of ${count} (${Object.keys(taken.done).length} good)`);
      }
    }));
  } finally {
    await within(15_000, 'Closing Chrome', browser.close()).catch((e) => console.log(e.message));
    await server.stop();
  }
  if (moving.length) throw new Error(`Not taken, so nothing to compare them with:\n${moving.join('\n')}`);
  console.log(`${Object.keys(taken.done).length} pictures, each the same twice.`);
}

async function compare(before, after) {
  // A set that lacks a view, or was given other data, would pass or fail for the wrong reason.
  const read = (f) => JSON.parse(readFileSync(join(f, 'taken.json'), 'utf8'));
  if (![sha(readFileSync(join(before, 'answers.json'))), read(before).by.data].includes(read(after).by.data) && before !== after) throw new Error(`${after} wasn't taken with --data=${before}`);
  const only = pick(flags, '--only', [...Object.keys(PAGES), ...WALLS, ...Object.keys(SHEETS)], 'page');
  const page = (x) => x.replace(/-(desktop|phone|wall)-\w+\.png$/, '');
  const names = (f) => readdirSync(f).filter((x) => x.endsWith('.png') && !x.startsWith('moving-') && only.includes(page(x))).sort();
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
        wrong.push(`${n}: ${d.pixels} pixels in ${d.box}, up to ${d.most} of 255`);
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
