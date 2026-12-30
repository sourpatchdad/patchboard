// Fit, tap and hover checks against an isolated demo database: every page at
// desktop, laptop, tablet and phone sizes, in the default look and a wide one
// (mono font, large density). On each page, and inside everything a button
// opens, it looks for:
//   - the page scrolling sideways;
//   - a box that scrolls further than what's in it (an invisible tap area or
//     hint stretching it, as a stream's card once did);
//   - text cut off without an ellipsis, or a word broken in the middle;
//   - anything opened that leaves the screen;
//   - on touch, a control that answers less than 44px around its middle, or
//     one another control's tap area covers;
//   - on desktop, a hover that makes anything scroll.
// `--full` adds a small phone, an iPad on its side, a wall tablet, a 1080p
// kiosk and the light Paper theme. `--only=/path` checks one page;
// `--size=iphone,tablet` and `--look=wide` check those only (CI runs one of
// each per job, in parallel).
// FIT_BASE=https://your.patchboard FIT_PASSWORD=... checks a running install
// instead, with its own look and data. The page may only read there: every
// request that would change something is blocked.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { knownFlags, pick } from './pick.ts';
import { startServer } from './start-server.ts';

const args = process.argv.slice(2);
knownFlags(args, ['--full'], ['--only', '--size', '--look']);
const full = args.includes('--full');

const PAGES = [
  '/', '/server', '/stacks', '/reading', '/upcoming', '/apps', '/logs', '/weather', '/monitor',
  '/media', '/media?view=libraries', '/downloads', '/library', '/library?view=wanted', '/library?view=queue',
  '/library?view=history', '/library?view=subtitles', '/library?view=indexers', '/library?view=add',
  '/requests', '/requests?view=coming', '/requests?view=ask', '/blocking', '/blocking?view=lists',
  '/c/plex', '/c/sonarr', '/c/qbittorrent',
  '/settings?tab=look', '/settings?tab=home', '/settings?tab=devices', '/settings?tab=alerts',
  '/settings?tab=connections', '/settings?tab=connections&part=access', '/settings?tab=connections&part=apps',
  '/settings?tab=connections&part=backup', '/settings?tab=activity',
];
/** Runs in the page. An update's buttons move along their line with its words
    ("found 9 minutes ago"), and the line under it has to answer below each of
    them: pressed 12px above its middle, at 40 lengths. */
function noticeSweep() {
  const notice = document.querySelector('.update-notice');
  const line = document.querySelector('.update-notes summary');
  if (!notice || !line) return ['no update with release notes to press'];
  line.scrollIntoView({ block: 'center' });
  const [words, was] = [notice.firstChild, notice.firstChild.data];
  const bad = new Set();
  for (let n = 0; n < 40; n++) {
    words.data = was + ' x'.repeat(n);
    const r = line.getBoundingClientRect();
    for (const b of notice.querySelectorAll('a, button')) {
      const q = b.getBoundingClientRect();
      const x = q.left + q.width / 2;
      if (x < r.right && !line.contains(document.elementFromPoint(x, r.top + r.height / 2 - 12))) bad.add(`"${b.textContent}" answers for the release notes under it`);
      if (!b.contains(document.elementFromPoint(x, q.top + q.height / 2 + 11))) bad.add(`"${b.textContent}" loses its lower edge`);
    }
  }
  words.data = was;
  return [...bad];
}
const touch = { isMobile: true, hasTouch: true };
const SIZES = [
  { name: 'desktop', viewport: { width: 1440, height: 900 } },
  { name: 'laptop', viewport: { width: 1280, height: 720 } },
  { name: 'tablet', viewport: { width: 820, height: 1180 }, ...touch },
  { name: 'iphone', viewport: { width: 402, height: 874 }, ...touch },
  ...(full
    ? [
        { name: 'small phone', viewport: { width: 360, height: 740 }, ...touch },
        { name: 'ipad landscape', viewport: { width: 1180, height: 820 }, ...touch },
        { name: 'wall tablet', viewport: { width: 960, height: 600 }, ...touch },
        { name: 'kiosk', viewport: { width: 1920, height: 1080 } },
      ]
    : []),
];
const live = process.env.FIT_BASE?.replace(/\/+$/, '');
const LOOKS = [
  { name: live ? 'yours' : 'default', look: null },
  { name: 'wide', look: { font: 'mono', density: 'large' } },
  ...(full && !live ? [{ name: 'compact', look: { density: 'compact' } }] : []),
  ...(full && !live ? [{ name: 'paper', look: { theme: 'paper', scheme: 'light' } }] : []),
];
// A name that isn't there fails here, before a server or a browser starts.
const inFull = () => (full ? '' : ' Some sizes and looks run only with --full.');
const pages = pick(args, '--only', PAGES, 'page');
const sizes = pick(args, '--size', SIZES.map((s) => s.name), 'size', inFull).map((n) => SIZES.find((s) => s.name === n));
const looks = pick(args, '--look', LOOKS.map((l) => l.name), 'look', inFull).map((n) => LOOKS.find((l) => l.name === n));
// Openers to leave alone: they leave the page or change saved settings.
const SKIP_OPEN = '[data-fit-skip], .lib-open-file, [aria-haspopup="dialog"][data-danger]';

const server = live ? null : await startServer({ vars: { DEMO: '1' } });
const base = live ?? server.base;

// In the page: what doesn't fit right now, within `scope` (the page, or one opened panel).
function inspect({ scope, touch }) {
  const root = scope ? document.querySelector(scope) : document.body;
  if (!root) return [];
  const bad = [];
  const vw = document.documentElement.clientWidth;
  const vh = innerHeight;
  const name = (el) => {
    const text = (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 32);
    const cls = String(el.className && el.className.baseVal === undefined ? el.className : '').split(' ').filter(Boolean)[0];
    return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}${text ? ` "${text}"` : ''}`;
  };
  const shown = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && el.getClientRects().length > 0;

  if (!scope && document.documentElement.scrollWidth > vw + 1) bad.push(`page scrolls sideways (${document.documentElement.scrollWidth}px wide)`);

  // Boxes that scroll further than anything visible in them reaches.
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (el === document.body || !shown(el)) continue;
    const cs = getComputedStyle(el);
    const sx = /auto|scroll/.test(cs.overflowX);
    const sy = /auto|scroll/.test(cs.overflowY);
    if (!sx && !sy) continue;
    const dx = el.scrollWidth - el.clientWidth;
    const dy = el.scrollHeight - el.clientHeight;
    if ((!sx || dx <= 1) && (!sy || dy <= 1)) continue;
    // A live log gains lines between one measure and the next.
    if (el.matches('textarea, pre, code, [role=log]')) continue;
    const r = el.getBoundingClientRect();
    // Density zooms the page: boxes measure zoomed, scroll sizes don't.
    // Chrome says the zoom outright; dividing two sizes would carry their rounding.
    const z = el.currentCSSZoom || 1;
    let right = 0;
    let bottom = 0;
    for (const d of el.querySelectorAll('*')) {
      if (!shown(d)) continue;
      const b = d.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      const m = getComputedStyle(d);
      right = Math.max(right, (b.right - r.left) / z + Math.max(0, parseFloat(m.marginRight)) - el.clientLeft + el.scrollLeft);
      bottom = Math.max(bottom, (b.bottom - r.top) / z + Math.max(0, parseFloat(m.marginBottom)) - el.clientTop + el.scrollTop);
    }
    const reachX = right + parseFloat(cs.paddingRight);
    const reachY = bottom + parseFloat(cs.paddingBottom);
    if (sx && dx > 1 && el.scrollWidth > reachX + 2) bad.push(`${name(el)} scrolls sideways past its content (${el.scrollWidth} > ${Math.round(reachX)})`);
    if (sy && dy > 1 && el.scrollHeight > reachY + 2) bad.push(`${name(el)} scrolls down past its content (${el.scrollHeight} > ${Math.round(reachY)})`);
  }

  // Text cut by overflow without an ellipsis.
  for (const el of root.querySelectorAll('*')) {
    if (!el.childNodes.length || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const cs = getComputedStyle(el);
    if (cs.overflowX !== 'hidden' && cs.overflowX !== 'clip') continue;
    if (cs.textOverflow === 'ellipsis' || cs.display === 'inline' || /\d/.test(cs.webkitLineClamp) || !shown(el)) continue;
    // Text for screen readers only is meant to be clipped to a pixel.
    if (el.clientWidth <= 1 || el.closest('.sr-only, .visually-hidden')) continue;
    if (el.scrollWidth > el.clientWidth + 2) bad.push(`${name(el)} cuts its text off`);
  }

  // A word broken in the middle: text wraps between words, and its box makes room for the longest.
  const range = document.createRange();
  for (const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); walk.nextNode(); ) {
    const node = walk.currentNode;
    const el = node.parentElement;
    // Addresses, commands and log lines may break anywhere.
    if (!node.data.trim() || !shown(el) || el.closest('.sr-only, .visually-hidden, pre, code, textarea, [role=log]')) continue;
    for (const word of node.data.matchAll(/\p{L}{4,}/gu)) {
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      const lines = new Set([...range.getClientRects()].filter((r) => r.width > 0.5).map((r) => Math.round(r.top)));
      if (lines.size > 1) bad.push(`${name(el)} breaks the word ${word[0]}`);
    }
  }

  // Icons cut in half by the edge of a box that clips or scrolls sideways.
  // (A picture row that swipes, like posters, is meant to run past its edge; an icon isn't.)
  for (const el of root.querySelectorAll('img, svg, .jack-socket')) {
    if (!shown(el)) continue;
    const b = el.getBoundingClientRect();
    if (b.width < 8 || b.height < 8 || b.width > 72 || b.height > 72) continue;
    if (el.closest('.sr-only, .visually-hidden, [aria-hidden=true][inert]')) continue;
    for (let box = el.parentElement; box && box !== document.documentElement; box = box.parentElement) {
      if (!/hidden|clip|auto|scroll/.test(getComputedStyle(box).overflowX)) continue;
      const r = box.getBoundingClientRect();
      const cut = Math.max(r.left - b.left, b.right - r.right);
      // Wholly outside is scrolled away, not cut; a pixel or two is a rounded corner.
      if (cut > 3 && cut < b.width - 1 && b.bottom > r.top && b.top < r.bottom) {
        bad.push(`${name(el)} is cut off by the edge of ${name(box)} (${Math.round(cut)}px hidden)`);
        break;
      }
    }
  }

  // An opened panel stays on screen.
  if (scope) {
    const r = root.getBoundingClientRect();
    if (r.left < -1 || r.right > vw + 1 || r.top < -1 || r.bottom > vh + 1) bad.push(`${name(root)} leaves the screen (${Math.round(r.left)},${Math.round(r.top)} to ${Math.round(r.right)},${Math.round(r.bottom)})`);
  }

  // Touch: each control answers 22px each side of its middle (or its whole
  // self when bigger), and nothing else's tap area lies on top of it.
  if (touch) {
    const controls = [...root.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab]')].filter((el) => shown(el) && !el.disabled && !el.closest('[inert], [aria-hidden=true]'));
    // Bars pinned across the top or bottom of the screen cover what scrolls under them.
    const bars = [...document.querySelectorAll('body *')].filter((h) => /fixed|sticky/.test(getComputedStyle(h).position) && h.getBoundingClientRect().width > vw / 2 && !(scope && h.closest(scope)));
    const fixedTop = Math.max(0, ...bars.map((h) => h.getBoundingClientRect()).filter((b) => b.top < vh / 3 && b.bottom < vh / 3).map((b) => b.bottom));
    const fixedBottom = Math.min(vh, ...bars.map((h) => h.getBoundingClientRect()).filter((b) => b.top > (vh * 2) / 3).map((b) => b.top));
    const owns = (el, hit) => !!hit && (el === hit || el.contains(hit) || hit.contains(el) || [...(el.labels ?? [])].some((l) => l.contains(hit)));
    for (const el of controls) {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      if (cy - 22 < (scope ? 0 : fixedTop) || cy + 22 > (scope ? vh : fixedBottom) || cx < 0 || cx > vw) continue;
      // Scrolled out of a box that scrolls, as in a panel with more than fits:
      // it is checked once scrolled into the box, not where it hides.
      let hidden = false;
      for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) {
        if (!/auto|scroll/.test(getComputedStyle(box).overflowY) || box.scrollHeight <= box.clientHeight) continue;
        const b = box.getBoundingClientRect();
        if (cy < b.top || cy > b.bottom) { hidden = true; break; }
      }
      if (hidden) continue;
      // Words linked inside a sentence are exempt (WCAG 2.5.8, inline).
      if (el.matches('a') && el.closest('p, .settings-note, .lib-total, li.alert-detail') && !el.matches('.text-button, .section-action, .button')) continue;
      const hit = document.elementFromPoint(cx, cy);
      if (!owns(el, hit)) {
        const other = hit?.closest('button, a[href], input, select, textarea, label, summary');
        if (other) bad.push(`tap on ${name(el)} lands on ${name(other)}`);
        continue;
      }
      // 44px when nothing else is there; a neighbor may come within 12px of
      // the middle (WCAG 2.5.8's 24px spacing), never closer.
      const control = 'button, a[href], input, select, textarea, label, summary';
      const at = (x, y) => document.elementFromPoint(cx + x, cy + y);
      const dirs = [[0, -1, r.height], [0, 1, r.height], [-1, 0, r.width], [1, 0, r.width]];
      for (const [ux, uy, span] of dirs) {
        const near = Math.max(0, 12 - span / 2);
        const far = Math.max(0, 21 - span / 2);
        const nearHit = at(ux * near, uy * near);
        if (near && !owns(el, nearHit)) {
          const by = nearHit?.closest(control);
          bad.push(by ? `${name(el)}'s tap area is covered by ${name(by)}` : `${name(el)} is a small tap target (${Math.round(r.width)}x${Math.round(r.height)})`);
          break;
        }
        const farHit = at(ux * far, uy * far);
        if (far && !owns(el, farHit) && !farHit?.closest(control)) {
          bad.push(`${name(el)} is a small tap target (${Math.round(r.width)}x${Math.round(r.height)})`);
          break;
        }
      }
    }
  }
  return bad;
}

// The app has drawn: a main region, or a full-screen page such as Monitor.
const rendered = (page) => page.waitForSelector('main, [role=main], .monitor, .wall', { state: 'attached', timeout: 15000 }).then(() => true, () => false);

let browser;
let measured = 0;
const found = new Map();
const note = (where, problems) => {
  for (const p of problems) {
    if (!found.has(p)) found.set(p, new Set());
    found.get(p).add(where);
  }
};

try {
  if (live) assert(await fetch(`${base}/api/session`, { signal: AbortSignal.timeout(10_000) }).then((r) => r.ok, () => false), `${base} answers`);
  for (const options of [{ channel: 'chrome' }, { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' }, {}]) {
    try { browser = await chromium.launch(options); break; } catch {}
  }
  assert(browser, 'Install Chrome/Chromium or set CHROMIUM_PATH');

  // A running install: sign in once, and share that session with every size.
  // One with sign-in off has nothing to sign in to.
  let session;
  const open = live && (await (await fetch(`${base}/api/session`)).json()).auth === 'none';
  if (live && !open) {
    const ctx = await browser.newContext();
    const res = await ctx.request.post(`${base}/api/login`, { data: { password: process.env.FIT_PASSWORD ?? '' }, headers: { 'x-patchboard': 'action' } });
    assert(res.ok(), `sign-in at ${base} answered ${res.status()}`);
    session = await ctx.storageState();
    await ctx.close();
  }

  for (const look of looks) {
    for (const size of sizes) {
      const ctx = await browser.newContext({ viewport: size.viewport, isMobile: !!size.isMobile, hasTouch: !!size.hasTouch, reducedMotion: 'reduce', storageState: session });
      if (live) await ctx.route('**/*', (route) => (['GET', 'HEAD'].includes(route.request().method()) ? route.continue() : route.abort()));
      if (look.look) await ctx.addInitScript((l) => { try { localStorage.setItem('pb-appearance', JSON.stringify(l)); } catch {} }, look.look);
      const page = await ctx.newPage();
      const errors = [];
      // Settled: no request in flight (the live stream aside) and the page
      // unchanged for 100ms, or `cap` ms, whichever comes first. Most pages
      // settle well before the cap, which is what the old fixed waits were.
      const inflight = new Set();
      page.on('request', (r) => { if (!['eventsource', 'websocket'].includes(r.resourceType())) inflight.add(r); });
      page.on('requestfinished', (r) => inflight.delete(r));
      page.on('requestfailed', (r) => inflight.delete(r));
      // Then two frames, so what is measured is what was drawn. A board card
      // that just grew takes its new rows as the frame is drawn; measured
      // before that, it lies over the card below it, which nobody ever sees.
      const drawn = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))).catch(() => {});
      const settle = async (cap) => {
        const end = Date.now() + cap;
        while (Date.now() < end) {
          if (inflight.size) { await page.waitForTimeout(50); continue; }
          const still = await page.evaluate(() => new Promise((done) => {
            let changed = false;
            const o = new MutationObserver(() => { changed = true; });
            o.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
            setTimeout(() => { o.disconnect(); done(!changed); }, 100);
          })).catch(() => false);
          if (still && !inflight.size) return drawn();
        }
        await drawn();
      };
      page.on('pageerror', (e) => errors.push(e.message.split('\n')[0]));
      // A live update can land between the drawn frame and the measurement,
      // with a card's new height not yet given its rows. A real problem is
      // still there a frame later; only those are reported.
      const check = async (arg) => {
        const bad = await page.evaluate(inspect, arg);
        if (!bad.length) return bad;
        await drawn();
        const again = await page.evaluate(inspect, arg);
        return bad.filter((p) => again.includes(p));
      };
      const isTouch = !!size.hasTouch;
      for (const path of pages) {
        if (process.env.FIT_PROGRESS) console.log(`${look.name} ${size.name} ${path}`);
        const where = `${path} ${size.name} ${look.name}`;
        await page.goto(base + path);
        if (!(await rendered(page))) {
          note(where, ['the page never rendered']);
          continue;
        }
        await settle(900);
        note(where, await check({ scope: null, touch: isTouch }));
        measured++;
        if (isTouch && !live && path === '/c/sonarr') {
          // The notes come after the notice.
          await page.waitForSelector('.update-notes summary', { timeout: 10_000 }).catch(() => {});
          note(where, await page.evaluate(noticeSweep));
        }

        // Everything a button opens, one at a time, then closed again.
        const openers = await page.evaluate((skip) => {
          const seen = new Set();
          return [...document.querySelectorAll('button[aria-expanded="false"], button[aria-haspopup]:not([aria-expanded="true"])')]
            .filter((b) => b.checkVisibility() && !b.disabled && !b.matches(skip))
            .map((b, i) => {
              b.dataset.fitOpener = String(i);
              const kind = `${b.className}|${b.closest('[class]')?.className ?? ''}`;
              if (seen.has(kind)) return null;
              seen.add(kind);
              return String(i);
            })
            .filter(Boolean)
            .slice(0, 14);
        }, SKIP_OPEN);
        for (const id of openers) {
          const btn = page.locator(`[data-fit-opener="${id}"]`);
          if (!(await btn.count()) || !(await btn.isVisible())) continue;
          const label = ((await btn.getAttribute('aria-label')) || (await btn.textContent()) || '').trim().replace(/\s+/g, ' ').slice(0, 30);
          const before = page.url();
          await btn.scrollIntoViewIfNeeded().catch(() => {});
          await page.evaluate(() => { for (const el of document.querySelectorAll('body *')) el.dataset.fitBefore = ''; });
          try {
            if (isTouch) await btn.tap({ timeout: 2000 }); else await btn.click({ timeout: 2000 });
          } catch {
            await page.evaluate(() => document.querySelectorAll('[data-fit-before]').forEach((el) => delete el.dataset.fitBefore));
            continue;
          }
          await settle(450);
          // What appeared floating over the page is the opened panel.
          const panel = await page.evaluate(() => {
            const fresh = [...document.querySelectorAll('body *:not([data-fit-before])')].filter((el) => {
              const p = getComputedStyle(el).position;
              return (p === 'fixed' || p === 'absolute') && el.checkVisibility() && el.getBoundingClientRect().width > 40 && el.getBoundingClientRect().height > 30 && !el.parentElement.closest('body *:not([data-fit-before])');
            });
            document.querySelectorAll('[data-fit-before]').forEach((el) => delete el.dataset.fitBefore);
            if (!fresh.length) return null;
            fresh[0].dataset.fitPanel = '';
            return '[data-fit-panel]';
          });
          const at = `${where}, opened "${label}"`;
          note(at, (await check({ scope: null, touch: false })).filter((p) => p.startsWith('page')));
          if (panel) {
            note(at, await check({ scope: panel, touch: isTouch }));
            await page.evaluate(() => document.querySelector('[data-fit-panel]')?.removeAttribute('data-fit-panel'));
          }
          if (page.url() !== before) {
            await page.goto(before);
            await rendered(page);
            await settle(600);
            continue;
          }
          await page.keyboard.press('Escape');
          await page.waitForTimeout(150);
          if ((await btn.count()) && (await btn.getAttribute('aria-expanded')) === 'true') {
            if (isTouch) await btn.tap({ timeout: 2000 }).catch(() => {}); else await btn.click({ timeout: 2000 }).catch(() => {});
            await page.waitForTimeout(150);
          }
        }

        // Desktop hovers: a hold button's hint and a chart's reading.
        if (!isTouch) {
          const targets = await page.evaluate(() => {
            const pick = [...document.querySelectorAll('.hold:not(:disabled)')].filter((el) => el.checkVisibility()).slice(0, 6);
            pick.push(...[...document.querySelectorAll('.spark-wrap, .mon-chart-wrap')].filter((el) => el.checkVisibility()).slice(0, 2));
            return pick.map((el, i) => { el.dataset.fitHover = String(i); return String(i); });
          });
          for (const id of targets) {
            const el = page.locator(`[data-fit-hover="${id}"]`);
            await el.scrollIntoViewIfNeeded().catch(() => {});
            await el.hover({ timeout: 2000 }).catch(() => {});
            await page.waitForTimeout(500);
            const label = ((await el.textContent().catch(() => '')) || '').trim().slice(0, 24);
            note(`${where}, hovering "${label}"`, (await check({ scope: null, touch: false })).filter((p) => !p.includes('cuts its text')));
          }
          await page.mouse.move(0, 0);
        }
      }
      if (errors.length) note(`${size.name} ${look.name}`, [...new Set(errors)].map((e) => `page error: ${e}`));
      await ctx.close();
    }
  }

  const report = [...found].map(([problem, where]) => `${problem}\n    ${[...where].slice(0, 4).join('\n    ')}${where.size > 4 ? `\n    and ${where.size - 4} more` : ''}`);
  assert.deepEqual(report, [], `Fit problems:\n${report.join('\n')}`);
  assert.equal(measured, pages.length * sizes.length * looks.length, 'every page was measured at every size and look');
  console.log(`Fit, taps and hovers pass on ${pages.length} pages at ${sizes.length} sizes in ${looks.length} looks.`);
} finally {
  await browser?.close();
  await server?.stop();
}
