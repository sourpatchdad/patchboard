// Actual Chromium zoom and minimum-font checks against an isolated demo database.
// Uses a temporary browser profile; never changes the shared browser settings.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { startServer } from './start-server.ts';

const server = await startServer({ vars: { DEMO: '1' } });
const base = server.base;
let context;
try {
  const profile = join(server.dir, 'browser');
  for (const options of [{ channel: 'chrome' }, { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' }, { channel: 'chromium' }]) {
    try {
      context = await chromium.launchPersistentContext(profile, { ...options, headless: true, viewport: null, args: ['--window-size=1440,1000'] });
      break;
    } catch {}
  }
  assert(context, 'Install Chrome/Chromium or set CHROMIUM_PATH');
  const settings = context.pages()[0];
  await settings.goto('chrome://settings/appearance');
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const setup = async () => {
    const { exportedAt, ...saved } = await (await page.request.get(`${base}/api/setup`)).json();
    return saved;
  };
  const before = await setup();
  const paths = ['/', '/server', '/stacks', '/reading', '/upcoming', '/apps', '/downloads', '/library', '/library?view=queue', '/library?view=history', '/library?view=subtitles', '/library?view=indexers', '/requests', '/requests?view=ask', '/media', '/media?view=libraries', '/blocking', '/blocking?view=lists', '/settings?tab=home', '/settings?tab=connections', '/settings?tab=connections&part=access', '/settings?tab=connections&part=apps', '/settings?tab=connections&part=backup'];
  const go = async (path) => {
    await page.goto(base + path);
    await page.waitForFunction(() => !!document.querySelector('main h1, main h2'));
    await page.evaluate(async () => { await document.fonts.ready; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); });
  };
  let baseDpr;
  for (const zoom of [1, 2, 4]) {
    await settings.evaluate((factor) => chrome.settingsPrivate.setDefaultZoom(factor), zoom);
    for (const path of paths) {
      await go(path);
      const metrics = await page.evaluate(() => ({ width: innerWidth, dpr: devicePixelRatio, scroll: document.documentElement.scrollWidth }));
      baseDpr ??= metrics.dpr;
      assert(Math.abs(metrics.dpr / baseDpr - zoom) < 0.01, `${path}: actual browser zoom is ${zoom * 100}%`);
      assert(metrics.scroll <= metrics.width + 1, `${path}: no horizontal document scrolling at ${zoom * 100}%`);
    }
    await go('/server');
    await page.getByRole('button', { name: 'Customize', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Customize Server' });
    assert(await dialog.evaluate((el) => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1; }), `editor fits at ${zoom * 100}%`);
    await dialog.getByRole('button', { name: 'Save', exact: true }).focus();
    assert(await dialog.getByRole('button', { name: 'Save', exact: true }).evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), 'editor actions scroll into view');
    await page.keyboard.press('Escape');
  }
  await settings.evaluate(() => chrome.settingsPrivate.setDefaultZoom(1));
  assert(await settings.evaluate(() => new Promise((resolve) => chrome.settingsPrivate.setPref('webkit.webprefs.minimum_font_size', 24, '', resolve))), 'browser accepts 24px minimum font');
  const font = await settings.evaluate(() => new Promise((resolve) => chrome.settingsPrivate.getPref('webkit.webprefs.minimum_font_size', resolve)));
  assert.equal(font.value, 24, 'browser applies the requested minimum font');
  for (const path of paths) {
    await go(path);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${path}: enlarged text stays within the document`);
  }
  await go('/');
  const overlaps = await page.evaluate(() => {
    const issues = [];
    // Today's card: the date under the time, the sky under the temperature, the range under both.
    const box = (sel) => document.querySelector(`.header-context ${sel}`)?.getBoundingClientRect();
    const [clock, date, temp, sky, range] = ['.clock', '.date', '.temp', '.weather-text', '.today-range'].map(box);
    if (clock && date && clock.bottom > date.top + 1) issues.push('time and date');
    if (temp && sky && temp.bottom > sky.top + 1) issues.push('weather lines');
    if (range && [date, sky].some((r) => r && r.bottom > range.top + 1)) issues.push("today's range");
    if (date && sky && date.right > sky.left + 1) issues.push('date and sky');
    for (const row of document.querySelectorAll('.agenda-compact .rel')) {
      const time = row.querySelector('.rel-time');
      if (!time.textContent.trim()) continue;
      const range = document.createRange(); range.selectNodeContents(time);
      // The time stands at the row's far end, after the title and episode.
      if (row.querySelector('.rel-main').getBoundingClientRect().right > range.getBoundingClientRect().left + 1) issues.push('calendar time');
    }
    const rows = [...document.querySelectorAll('.feedlist a')];
    for (const row of rows) {
      const title = row.querySelector('.feed-title'), meta = row.querySelector('.feed-meta');
      if (title && meta && title.getBoundingClientRect().bottom > meta.getBoundingClientRect().top + 1) issues.push('reading lines');
    }
    return issues;
  });
  assert.deepEqual(overlaps, [], 'enlarged weather, Reading and calendar text does not overlap');
  assert.deepEqual(await setup(), before, 'zoom and canceled editors preserve saved setup');
  assert.deepEqual(errors, [], 'no browser errors');
  console.log('Actual 100/200/400% browser zoom, editor reachability, 24px minimum text and saved setup passed.');
} finally {
  await context?.close();
  await server.stop();
}
