// Every page a household device can be given, as the device shows it: Home,
// Server, Monitor and Weather, and the wall boards beside them, against an
// isolated demo database. It runs at 960x600 and at 961x601, which is what a
// Fire HD 8 in Fully Kiosk reports, by touch and by mouse, in English at two
// text sizes, German at the large text size and Dutch. Server also runs with
// one machine, with two, and with five that have long names.
//
// On each page it looks for:
// - the page scrolling sideways, or words running off the side of the screen;
// - anything under the page dots, with the page scrolled to its end;
// - Server and Monitor, and every wall board, running below the screen at the
//   regular and compact text sizes (at the large size they may scroll, and
//   then the page must still end above the dots);
// - on Server, a container row a household device can't open drawn as a
//   link or held to a tap target's height, and a machine's tab that is short
//   of 44px on touch or missing from the row.
//
// Check-wall measures the wall boards closely (words that collide, cards
// that move); this check is about the pages around them and the device's own
// frame. The Fire tablet found Server drawn as a phone's segments, scrolling
// under the dots, at a size no check ran.
//
// A view listed in KNOWN is a failure not yet fixed: it is reported and does
// not fail the check, and the check fails once it passes, so the list stays
// true. Screenshots of a failing view go to the folder in HOUSEHOLD_SHOTS, if
// set.

import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { STARTERS } from '../shared/board.ts';
import { MAX_PAGES } from '../shared/wall.ts';
import { knownFlags, pick } from './pick.ts';
import { checkHouseholdLink } from './household-link.mjs';
import { startServer } from './start-server.ts';

const CLOCK = '2026-03-18T14:05:00-05:00';
const ZONE = 'America/Chicago';
process.env.TZ = ZONE;
const shots = process.env.HOUSEHOLD_SHOTS;
// `--only=server` checks one page: home, server, monitor, weather or a wall board's id.
const args = process.argv.slice(2);
knownFlags(args, [], ['--only']);
const WALLS = STARTERS.filter((s) => s.id.startsWith('wall-')).map((s) => s.id);
const PAGES = ['/', '/server', '/monitor', '/weather'];
const CHECKED = pick(args, '--only', ['home', 'server', 'monitor', 'weather', ...WALLS], 'page');
// [width, height, device pixel ratio]: a tablet of the usual size, and the Fire HD 8's own.
const SIZES = [[960, 600, 1], [961, 601, 1.33125]];
const INPUTS = ['touch', 'mouse'];
const LOOKS = [{ lang: 'en', density: 'comfortable' }, { lang: 'en', density: 'large' }, { lang: 'de', density: 'large' }, { lang: 'nl', density: 'comfortable' }];
// Server's machines besides this one: none, the demo's own, and five with long names.
const HOSTS = {
  'one machine': [],
  'two machines': null,
  'five machines with long names': ['basement-media-server-01', 'garage-raspberry-pi-4b', 'office-intel-nuc-13-pro', 'offsite-backup-synology', 'pi'],
};
/** Views that fail today, as `page size input lang density`, each with its cause. */
const KNOWN = new Set([]);

// How a browser becomes one of these devices, and stops being one.
if (!args.length) await checkHouseholdLink();

const server = await startServer({ node: ['--import', pathToFileURL('scripts/fixed-clock.mjs').href], vars: { DEMO: '1', TZ: ZONE, FIXED_CLOCK: CLOCK } });
const base = server.base;
const H = { 'Content-Type': 'application/json', 'X-Patchboard': 'action' };

// In the page, before it loads: the Docker source's other machines replaced, in the snapshot and the event stream both.
function useHosts(names) {
  const swap = (s) => (s && s.id === 'docker' && s.data ? { ...s, data: { ...s.data, hosts: names.map((name) => ({ name, ok: true, count: 3 })) } } : s);
  const snapshot = (s) => (s?.sources?.docker ? { ...s, sources: { ...s.sources, docker: swap(s.sources.docker) } } : s);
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

// In the page, scrolled to its end: what is wrong with it, as sentences.
function inspect({ fit, touch }) {
  const bad = [];
  const root = document.documentElement;
  scrollTo(0, root.scrollHeight);
  const shown = (e) => {
    for (let a = e; a; a = a.parentElement) if (a.classList?.contains('sr-only') || getComputedStyle(a).clipPath === 'inset(50%)') return false;
    const s = getComputedStyle(e);
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05 && e.getClientRects().length > 0;
  };
  // Held by something that cuts it off on purpose (an ellipsis, a row that scrolls).
  const held = (e) => {
    for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (s.overflowX !== 'visible' || s.textOverflow === 'ellipsis') return true;
    }
    return false;
  };
  const label = (e) => (e.textContent || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 28);
  const frame = document.querySelector('.monitor, .widget-page') ?? document.querySelector('.shell > main');
  const things = frame ? [...frame.querySelectorAll('*')].filter((e) => shown(e) && !e.closest('.wall-dots') && (e.matches('img, svg, canvas, button, input, select, a') || [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))) : [];
  if (root.scrollWidth > innerWidth + 1) bad.push(`the page scrolls sideways by ${root.scrollWidth - innerWidth}px`);
  for (const e of things) {
    if (e.closest('svg') && !e.matches('svg')) continue;
    const r = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    if ((r.right > innerWidth + 1 || r.left < -1) && !held(e)) bad.push(`"${label(e)}" runs off the side of the screen`);
  }
  const dots = document.querySelector('.wall-dots');
  if (dots) {
    const d = dots.getBoundingClientRect();
    // The dots themselves: the row of buttons, not the band behind them.
    const buttons = [...dots.querySelectorAll('button')].map((b) => b.getBoundingClientRect());
    const zone = { left: Math.min(...buttons.map((b) => b.left)), right: Math.max(...buttons.map((b) => b.right)), top: d.top, bottom: d.bottom };
    for (const e of things) {
      if (e.closest('svg') && !e.matches('svg')) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      // The page's own text and pictures under the dots, by more than a hairline.
      const across = Math.min(r.right, zone.right) - Math.max(r.left, zone.left);
      const down = Math.min(r.bottom, zone.bottom) - Math.max(r.top, zone.top);
      if (across > 2 && down > 2 && !e.contains(dots)) bad.push(`the dots cover "${label(e)}"`);
    }
  }
  if (fit && root.scrollHeight > innerHeight + 1) bad.push(`the page runs ${root.scrollHeight - innerHeight}px below the screen`);
  if (location.pathname === '/server') {
    for (const a of document.querySelectorAll('.server .busiest a')) if (shown(a)) bad.push(`busiest: "${label(a)}" is a link this device can't open`);
    for (const li of document.querySelectorAll('.server .busiest li')) if (shown(li) && li.getBoundingClientRect().height >= 40) bad.push(`busiest: "${label(li)}" is held to a tap target's height`);
    const tabs = [...document.querySelectorAll('.server-hosts button')];
    const want = window.__hosts;
    if (want && tabs.length !== want + 1) bad.push(`the machines' tabs show ${tabs.length} of ${want + 1}`);
    if (touch) for (const b of tabs) if (b.getBoundingClientRect().height < 43.5) bad.push(`the tab "${label(b)}" is ${Math.round(b.getBoundingClientRect().height)}px tall on touch`);
    if (document.querySelector('.server-segs') && innerHeight <= 720 && innerWidth >= 900) bad.push('Server shows the segments of a phone on a short landscape screen');
  }
  return [...new Set(bad)];
}

// In the page: a wall board on screen has settled when Fit and the wall fill have both finished.
const settled = () => {
  const b = [...document.querySelectorAll('main .board[data-fit]')].find((x) => x.getClientRects().length && Math.abs(x.getBoundingClientRect().left) < innerWidth / 2);
  return !b || (b.dataset.settled !== undefined && b.dataset.filling === undefined);
};

let browser;
let failed = 0;
let known = 0;
let views = 0;
const fixed = [];
async function check(page, key, opts) {
  views++;
  await page.waitForFunction(settled, null, { timeout: 6000, polling: 100 }).catch(() => {});
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(700);
  // A page a household device was sent to by the server reloads once; measure the page that stays.
  const bad = await page.evaluate(inspect, opts).catch(async () => {
    await page.waitForLoadState('load');
    await page.waitForTimeout(1500);
    return page.evaluate(inspect, opts);
  });
  if (KNOWN.has(key)) {
    if (bad.length) known++;
    else fixed.push(key);
  } else if (bad.length) failed++;
  if (bad.length) {
    console.error(`${KNOWN.has(key) ? '(known) ' : ''}${key}:\n  ${bad.slice(0, 10).join('\n  ')}`);
    if (shots) await page.screenshot({ path: join(shots, `${key.replace(/[ /]+/g, '-')}.png`) });
  }
}
// The device's link, followed to the page it opens on, after the reload that ends the joining.
async function opened(page, link) {
  await page.goto(base + link);
  await page.waitForURL((u) => !u.pathname.startsWith('/join'));
  await page.waitForLoadState('networkidle').catch(() => {});
}
// Until the page is at `path`; a press lost while the last turn was still under way is made again, once.
async function reach(page, path, from) {
  const at = (ms) => page.waitForFunction((p) => location.pathname === p, path, { timeout: ms }).then(() => true, () => false);
  if (await at(3000)) return;
  if ((await page.evaluate(() => location.pathname)) === from) await page.keyboard.press('ArrowRight');
  if (!(await at(5000))) throw new Error(`${path} never came on screen: the page is at ${await page.evaluate(() => location.pathname)}`);
}
try {
  const made = {};
  for (const id of WALLS) {
    const st = STARTERS.find((s) => s.id === id);
    made[id] = (await (await fetch(`${base}/api/boards`, { method: 'POST', headers: H, body: JSON.stringify({ ...st.board, name: st.name }) })).json()).id;
  }
  // Every page, in devices of up to MAX_PAGES each: the first has Home, Server, Monitor and Weather.
  const all = [...PAGES, ...WALLS.map((id) => `/b/${made[id]}`)];
  const devices = [];
  for (let i = 0; i < all.length; i += MAX_PAGES) {
    const list = all.slice(i, i + MAX_PAGES);
    const name = `Household check ${devices.length + 1}`;
    const { path: link } = await (await fetch(`${base}/api/household`, { method: 'POST', headers: H, body: JSON.stringify({ name }) })).json();
    const id = (await (await fetch(`${base}/api/household`)).json()).find((d) => d.name === name).id;
    devices.push({ link, id, list });
  }
  const pageName = (p) => (p.startsWith('/b/') ? Object.keys(made).find((k) => `/b/${made[k]}` === p) : p === '/' ? 'home' : p.slice(1));
  for (const options of [{ channel: 'chrome' }, { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' }, {}]) {
    try {
      browser = await chromium.launch(options);
      break;
    } catch {}
  }
  if (!browser) throw new Error('Install Chrome/Chromium or set CHROMIUM_PATH');
  for (const look of LOOKS) {
    for (const d of devices) await fetch(`${base}/api/household/${d.id}`, { method: 'PUT', headers: H, body: JSON.stringify({ opens: d.list[0], pages: d.list.slice(1), look }) });
    // Below the large text size, a page that is meant to fit the screen has to.
    const small = look.density !== 'large';
    for (const [w, h, dpr] of SIZES) {
      for (const input of INPUTS) {
        const touch = input === 'touch';
        const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr, hasTouch: touch, isMobile: false, colorScheme: 'dark', timezoneId: ZONE });
        await context.clock.install({ time: Date.parse(CLOCK) });
        const where = `${w}x${h} ${input} ${look.lang} ${look.density}`;
        for (const d of devices) {
          const page = await context.newPage();
          await opened(page, d.link);
          for (const [i, path] of d.list.entries()) {
            await reach(page, path, d.list[i - 1]);
            const name = pageName(path);
            if (CHECKED.includes(name)) await check(page, `${name} ${where}`, { fit: small && (path.startsWith('/b/') || path === '/server' || path === '/monitor'), touch });
            await page.keyboard.press('ArrowRight');
            await page.waitForTimeout(300);
          }
          await page.close();
        }
        // Server again with one machine, and with five long names.
        for (const [what, names] of Object.entries(HOSTS)) {
          if (!names || !CHECKED.includes('server')) continue;
          const page = await context.newPage();
          await page.addInitScript(useHosts, names);
          await page.addInitScript((n) => (window.__hosts = n), names.length);
          await opened(page, devices[0].link);
          await reach(page, '/', null);
          await page.keyboard.press('ArrowRight');
          await reach(page, '/server', '/');
          await check(page, `server ${where} ${what}`, { fit: small, touch });
          await page.close();
        }
        await context.close();
      }
    }
  }
} finally {
  await browser?.close();
  await server.stop();
}
if (fixed.length) console.error(`These views pass now; take them out of KNOWN:\n  ${fixed.join('\n  ')}`);
if (failed || fixed.length) {
  if (failed) console.error(`${failed} household views run off the screen, sit under the dots or offer what the device can't open.`);
  process.exit(1);
}
if (!views) throw new Error('No household view was measured.');
console.log(`Household pages fit: ${views} views of ${CHECKED.length} pages and wall boards at ${SIZES.length} sizes, by touch and mouse, in ${LOOKS.length} looks${CHECKED.includes('server') ? `, and Server with ${Object.keys(HOSTS).length} sets of machines` : ''}${known ? `, with ${known} known failures` : ''}.`);
