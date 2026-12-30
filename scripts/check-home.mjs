// Uses an isolated demo database. Run after building, with Chrome or Chromium.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { checkStalePages } from './stale-pages.mjs';
import { startServer } from './start-server.ts';

const server = await startServer({ vars: { DEMO: '1' } });
const base = server.base;
let browser;
try {
  for (const options of [{ channel: 'chrome' }, { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' }, {}]) {
    try { browser = await chromium.launch(options); break; } catch {}
  }
  assert(browser, 'Install Chrome/Chromium or set CHROMIUM_PATH');
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, colorScheme: 'dark' });
  let headerCase = 'demo';
  await page.route('**/api/snapshot', async (route) => {
    const response = await route.fetch();
    const snapshot = await response.json();
    snapshot.sources.miniflux.data.unread = 1006;
    if (headerCase !== 'demo') {
      snapshot.alerts = headerCase === 'blind' ? [{ id: 'src-nextcloud', source: 'nextcloud', level: 'info', title: "Can't reach Nextcloud", detail: 'Timed out after 8s', since: Date.now() - 120000, href: '/settings?tab=connections' }] : headerCase === 'note' || headerCase === 'mixed' ? [
        ...(headerCase === 'mixed' ? [{ id: 'ups', source: 'nut', level: 'warn', title: 'On battery', since: Date.now() - 120000, href: '/server' }] : []),
        { id: 'images', source: 'docker', level: 'info', title: 'An image update is available for sonarr', since: Date.now() - 120000, href: '/stacks' },
      ] : [];
      const sample = snapshot.sources.docker.data.containers[0];
      snapshot.sources.docker.data.containers = Array.from({ length: 60 }, (_, i) => ({ ...sample, name: `container-${i}`, state: 'running' }));
      snapshot.sources.weather.data.alerts = [];
    }
    await route.fulfill({ response, json: snapshot });
  });
  await page.route('**/api/events', (route) => route.abort());
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const go = async (path = '/') => { await page.goto(base + path); await page.locator('.board .cell').first().waitFor(); };
  const board = async () => (await page.request.get(`${base}/api/boards/home`)).json();
  const action = async (path, data) => {
    const res = await page.request.put(base + path, { data, headers: { 'X-Patchboard': 'action' } });
    assert(res.ok(), `${path}: ${await res.text()}`);
  };
  const fits = () => page.waitForFunction(() => {
    const cards = [...document.querySelectorAll('.board .cell')];
    return cards.length > 0 && Math.max(...cards.map((c) => c.getBoundingClientRect().bottom + window.scrollY)) <= innerHeight && document.documentElement.scrollHeight <= innerHeight + 1;
  });
  const editHeader = async () => {
    await page.getByRole('button', { name: 'Board options', exact: true }).click();
    await page.getByRole('button', { name: 'Edit header', exact: true }).click();
  };
  const created = await page.request.post(`${base}/api/boards`, {
    data: { version: 1, name: 'Other board', widgets: [] }, headers: { 'X-Patchboard': 'action' },
  });
  assert(created.ok(), 'a second board adds the tabs above Home');
  await go();
  await fits();
  await page.waitForTimeout(800);
  const original = await board();
  assert(!original.board.widgets.some((w) => w.type === 'vitals'), 'a fresh board uses header stats without a duplicate Server card');
  headerCase = 'quiet';
  await go();
  for (const width of [2048, 1920, 1440, 1280]) {
    await page.setViewportSize({ width, height: 1080 });
    await page.waitForTimeout(300);
    const geometry = await page.evaluate(() => {
      const header = document.querySelector('.masthead');
      const status = header.querySelector('.status-line');
      const clock = header.querySelector('.hs-clock .hs-big').getBoundingClientRect();
      const date = header.querySelector('.hs-clock .hs-sub').getBoundingClientRect();
      return { height: header.getBoundingClientRect().height, lineHeight: parseFloat(getComputedStyle(status).lineHeight), statusHeight: status.getBoundingClientRect().height, timeBottom: clock.bottom, dateTop: date.top, overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth) };
    });
    assert.match(await page.locator('.status-line').innerText(), /All quiet. 60 containers running./);
    assert(geometry.statusHeight <= geometry.lineHeight * 1.2, `${width}px quiet status stays on one line`);
    assert(geometry.height <= 100, `${width}px default header stays compact: ${geometry.height}px`);
    assert(geometry.timeBottom <= geometry.dateTop + 1, 'the date sits under the time');
    const parts = await page.evaluate(() => {
      // Where the words of each region stand, read from the letters and not from their boxes.
      const foot = (el) => { const mark = document.createElement('i'); mark.style.cssText = 'display:inline-block;width:0;height:0'; el.append(mark); const y = mark.getBoundingClientRect().bottom; mark.remove(); return y; };
      const header = document.querySelector('.home-header');
      const boxes = ['.masthead-status', '.hs-more', ...[...header.querySelectorAll('.hs-reading')].map((_, i) => `.hs-reading:nth-child(${i + 1})`), '.hs-clock', '.hs-weather'].map((sel) => {
        const words = document.createRange(); words.selectNodeContents(header.querySelector(sel));
        const r = words.getBoundingClientRect();
        return { sel, left: r.left, right: r.right };
      });
      const frames = [...header.children].map((el) => { const s = getComputedStyle(el); return { surface: s.backgroundColor, edge: s.boxShadow }; });
      return {
        boxes, frames,
        big: ['.status-line', '.hs-name', '.hs-clock .hs-big', '.hs-weather .hs-big'].map((s) => foot(header.querySelector(s))),
        small: ['.hs-more small', '.hs-reading .hs-label', '.hs-clock .hs-sub', '.hs-weather .hs-sub'].map((s) => foot(header.querySelector(s))),
        rules: [...header.querySelectorAll('.hs-line')].map((el) => el.getBoundingClientRect().bottom),
        end: innerWidth - header.querySelector('.hs-weather').getBoundingClientRect().right, start: header.querySelector('.status-line').getBoundingClientRect().left,
      };
    });
    const spread = (list) => Math.max(...list) - Math.min(...list);
    assert(parts.frames.every((r) => r.surface === 'rgba(0, 0, 0, 0)' && r.edge === 'none'), 'a quiet header stands on the page, with no box');
    assert(spread(parts.big.slice(2)) < 1, `${width}px time and temperature share one line`);
    assert(spread(parts.small) < 1.1, `${width}px the lines under the figures are level: ${parts.small}`);
    assert(spread(parts.rules) < 1, `${width}px every reading ends on one rule`);
    for (const [i, b] of parts.boxes.entries()) if (i) assert(b.left - parts.boxes[i - 1].right >= 10, `${width}px ${b.sel} keeps clear of ${parts.boxes[i - 1].sel}: ${(b.left - parts.boxes[i - 1].right).toFixed(1)}px`);
    assert.equal(geometry.overflow, 0);
  }
  await page.setViewportSize({ width: 402, height: 874 });
  await page.waitForTimeout(300);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'default header fits a phone without sideways scrolling');
  // A note has no light, so it starts where the lines around it start. Beside a problem it keeps the light's place.
  const starts = () => page.evaluate(() => {
    const left = (el) => { const words = document.createRange(); words.selectNodeContents(el); return words.getBoundingClientRect().left; };
    return { line: left(document.querySelector('.status-line')), titles: [...document.querySelectorAll('.head-alerts > li:not(.head-alert-more) .head-alert-title')].map(left) };
  });
  for (const width of [402, 360, 1440]) {
    await page.setViewportSize({ width, height: 874 });
    headerCase = 'note';
    await go();
    const note = await starts();
    assert.equal(note.titles.length, 1, `${width}px the note is in the header`);
    assert(Math.abs(note.titles[0] - note.line) < 1.5, `${width}px a note alone starts under the line above it: ${note.titles[0]} beside ${note.line}`);
    headerCase = 'mixed';
    await go();
    const mixed = await starts();
    assert.equal(mixed.titles.length, 2, `${width}px the problem and the note are in the header`);
    if (width < 760) assert(Math.abs(mixed.titles[0] - mixed.titles[1]) < 1, `${width}px the note lines up with the problem: ${mixed.titles}`);
  }
  await page.setViewportSize({ width: 1920, height: 1080 });
  headerCase = 'blind';
  await go();
  assert.equal(await page.locator('.status-line').innerText(), "Can't reach Nextcloud.");
  assert(!await page.locator('.home').innerText().then((text) => text.includes('Nothing wrong')));
  await page.evaluate(() => localStorage.setItem('pb-appearance', JSON.stringify({ homeStatusSize: 'hidden', homeServer: 'card' })));
  await go();
  assert.equal(await page.locator('.attention .all-clear strong').innerText(), 'Connection problem.');
  await page.evaluate(() => localStorage.setItem('pb-appearance', JSON.stringify({ homeServer: 'summary' })));
  headerCase = 'demo';
  await go();
  assert.equal(await page.locator('.hs-server').count(), 1, 'older numeric preferences adopt the graphical header');
  await fits();
  const settled = () => page.waitForFunction(() => document.querySelector('.board[data-settled]'));
  await page.waitForTimeout(500);
  // Fit may still be giving rows back: compared once the board has come to rest.
  await settled();
  const positions = () => page.locator('.board > .cell').evaluateAll((cells) => Object.fromEntries(cells.map((cell) => {
    const r = cell.getBoundingClientRect();
    return [cell.id, { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height }];
  })));
  const viewing = await positions();
  await page.getByRole('button', { name: /^Arrange board/ }).click();
  await page.waitForTimeout(300);
  const editing = await positions();
  const outlines = await page.locator('.board > .cell').evaluateAll((cells) => cells.map((cell) => {
    const r = cell.getBoundingClientRect(); const s = getComputedStyle(cell, '::after');
    return { left: r.left + parseFloat(s.left), right: r.right - parseFloat(s.right), top: r.top + parseFloat(s.top), bottom: r.bottom - parseFloat(s.bottom) };
  }));
  for (let i = 0; i < outlines.length; i++) for (let j = i + 1; j < outlines.length; j++) {
    const a = outlines[i], b = outlines[j];
    assert(Math.min(a.right, b.right) <= Math.max(a.left, b.left) || Math.min(a.bottom, b.bottom) <= Math.max(a.top, b.top), 'editing outlines leave clear gutters');
  }
  assert.deepEqual(Object.keys(editing), Object.keys(viewing), 'Customize does not add placeholder widgets');
  for (const id of Object.keys(viewing)) for (const axis of ['x', 'y', 'width', 'height']) {
    assert(Math.abs(viewing[id][axis] - editing[id][axis]) < 4, `${id} keeps its ${axis} when Customize opens: ${viewing[id][axis]} vs ${editing[id][axis]}`);
  }
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: /^Arrange board/ }).click();
  await page.locator('#w-feeds').hover();
  const grip = await page.locator('#w-feeds .cell-handle').boundingBox();
  const grid = await page.locator('.board').boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grid.x + grid.width * 0.84, Math.max(140, grip.y - 100), { steps: 12 });
  await page.mouse.up();
  assert.equal(await page.locator('#w-feeds').evaluate((el) => getComputedStyle(el).gridColumnStart), '3', 'dragging places Reading in the selected column');
  // Fit takes a step at a time after a card moves: measured once the board has come to rest.
  await page.waitForTimeout(400);
  await settled();
  const arranged = await positions();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: /^Arrange board/ }).waitFor();
  assert.equal((await board()).board.widgets.find((w) => w.id === 'feeds').column, 3, 'the selected column is saved');
  await page.waitForTimeout(250);
  await settled();
  const afterSave = await positions();
  for (const id of Object.keys(arranged)) for (const axis of ['x', 'y', 'width', 'height']) {
    assert(Math.abs(arranged[id][axis] - afterSave[id][axis]) < 4, `${id} matches its arranged preview after Save: ${axis} ${arranged[id][axis]} then ${afterSave[id][axis]}`);
  }
  // Cards glide to their places once one is set down. Drawn fifty times slower, Fit still goes by where they land.
  {
    const cdp = await page.context().newCDPSession(page);
    for (const to of [0.5, 0.16, 0.84]) {
      await page.getByRole('button', { name: /^Arrange board/ }).click();
      await page.waitForTimeout(300);
      await page.locator('#w-feeds').hover();
      const from = await page.locator('#w-feeds .cell-handle').boundingBox();
      const on = await page.locator('.board').boundingBox();
      await cdp.send('Animation.enable');
      await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.02 });
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(on.x + on.width * to, Math.max(140, from.y - 100), { steps: 12 });
      await page.mouse.up();
      await page.waitForTimeout(700);
      await settled();
      await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 });
      const shown = await positions();
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await page.getByRole('button', { name: /^Arrange board/ }).waitFor();
      await page.waitForTimeout(250);
      await settled();
      const kept = await positions();
      for (const id of Object.keys(shown)) assert(Math.abs(shown[id].height - kept[id].height) < 4, `${id} keeps the height it had when a card was set down at ${to}: ${shown[id].height} then ${kept[id].height}`);
    }
  }
  if (original.custom) await action('/api/boards/home', original.board);
  else await page.request.delete(base + '/api/boards/home', { headers: { 'X-Patchboard': 'action' } });
  await go();
  assert.equal(await page.locator('[data-nav="/reading"] .nav-badge').innerText(), '1,006');
  assert.match(await page.locator('#w-feeds .section-count').innerText(), /1,006 unread/);
  await page.goto(base + '/settings?tab=home');
  await page.getByLabel('Show server details', { exact: true }).uncheck();
  await go();
  assert.equal(await page.locator('.hs-server').count(), 0, 'header stats can be turned off');
  await editHeader();
  await page.getByLabel('Show server details', { exact: true }).check();
  await page.getByLabel('Show time and date', { exact: true }).uncheck();
  await page.getByLabel('Show weather', { exact: true }).uncheck();
  await go();
  assert.equal(await page.locator('.hs-day').count(), 0, 'turning time and weather off leaves no empty column');
  await editHeader();
  for (const label of ['Show status', 'Show server details', 'Show time and date', 'Show weather']) await page.getByLabel(label, { exact: true }).uncheck();
  await go();
  assert.equal(await page.locator('.masthead').count(), 0, 'all header parts can be switched off');
  await editHeader();
  await page.getByRole('button', { name: 'Restore default header', exact: true }).click();
  await go();
  const headerCard = page.locator('.hs-server');
  await headerCard.waitFor();
  assert.equal(await headerCard.locator('.hs-reading').count(), 4, 'the header keeps CPU, memory, storage and the demo UPS');
  assert.equal(await headerCard.getByRole('link', { name: /^Server, up / }).count(), 1, 'the name leads to the Server page and says how long it has been up');
  await headerCard.locator('.spark-wrap').waitFor();
  assert.equal(await headerCard.locator('.spark-wrap').count(), 1, 'CPU history remains visible');
  assert.equal(await headerCard.locator('.split').count(), 1, 'memory breakdown remains visible');
  assert.equal(await headerCard.getByRole('meter', { name: /^Storage used/ }).count(), 1, 'storage bar remains visible');
  assert.equal(await headerCard.getByRole('meter', { name: /battery charge/ }).count(), 1, 'the UPS charge sits beside it');
  assert.deepEqual(await board(), original, 'choosing a header card does not remove the board copy');
  await page.goto(base + '/settings?tab=home');
  await page.getByRole('button', { name: 'Restore default header', exact: true }).click();
  await go();
  await fits();
  const initialFeeds = await page.locator('#w-feeds li').count();
  // Changing available space above the board must trim, then restore rows.
  await page.evaluate(() => {
    const welcome = document.createElement('section');
    welcome.id = 'fit-room-check';
    welcome.style.height = '300px';
    document.querySelector('.home').insertBefore(welcome, document.querySelector('.board-wrap'));
  });
  await page.waitForFunction((count) => document.querySelectorAll('#w-feeds li').length < count, initialFeeds);
  await page.evaluate(() => document.getElementById('fit-room-check').remove());
  await page.waitForFunction((count) => document.querySelectorAll('#w-feeds li').length >= count, initialFeeds);
  await fits();
  // Header choices are device preferences and must not rewrite a saved board.
  await page.evaluate(() => localStorage.setItem('pb-appearance', JSON.stringify({ homeStatusSize: 'hidden', homeServer: 'hidden', homeWeather: 'hidden', homeClockSize: 'large' })));
  await go();
  await page.locator('#w-attention').waitFor();
  assert.deepEqual(await board(), original);
  assert.equal(await page.locator('#w-attention').count(), 1);
  // A horizontal shelf keeps its complete configured row, even in a short window.
  const shelf = { version: 1, name: 'Preserved board', columns: 3, fit: true, widgets: [
    { id: 'recent', type: 'recent', size: 'xl', span: 3, config: { limit: '12' } },
    { id: 'feeds', type: 'feeds', size: 'm', config: { limit: '6' } },
  ] };
  await action('/api/boards/home', shelf);
  await go();
  const saved = await board();
  const posters = await page.locator('#w-recent li').count();
  assert(posters > 1, 'demo has a full poster shelf');
  await page.setViewportSize({ width: 1920, height: 600 });
  await page.waitForTimeout(1600);
  assert.equal(await page.locator('#w-recent li').count(), posters);
  assert.deepEqual(await board(), saved, 'Fit never persists its temporary limits');
  for (const viewport of [{ width: 1440, height: 900 }, { width: 402, height: 874 }]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(600);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${viewport.width}px has no horizontal page overflow`);
  }
  assert.deepEqual(await board(), saved);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.getByRole('button', { name: 'New board', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New board', exact: true });
  await dialog.waitFor();
  assert.equal(await dialog.getAttribute('aria-modal'), 'true');
  await dialog.getByLabel('Board name').fill('Keyboard board');
  await page.keyboard.press('Control+k');
  assert.equal(await page.getByRole('dialog').count(), 1, 'page shortcuts do not open a second overlay');
  const last = dialog.getByRole('button', { name: 'Create board', exact: true });
  await last.focus();
  await page.keyboard.press('Tab');
  assert(await dialog.evaluate((el) => el.contains(document.activeElement)), 'Tab stays in drawer');
  await page.keyboard.press('Shift+Tab');
  assert(await last.evaluate((el) => el === document.activeElement), 'Shift+Tab wraps');
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  assert(await page.getByRole('button', { name: 'New board', exact: true }).evaluate((el) => el === document.activeElement), 'focus returns to New board');
  // One toolbar: every action is on screen once, and nothing is left at the foot of the board.
  for (const name of ['Add widget', 'New board', 'Board options']) assert.equal(await page.getByRole('button', { name, exact: true }).count(), 1, `${name} is on Home once`);
  assert.equal(await page.locator('.board-foot button').filter({ visible: true }).count(), 0, "nothing to press at the board's foot");
  {
    const dots = page.getByRole('button', { name: 'Board options', exact: true });
    const list = page.locator('.board-menu-list');
    const on = () => page.evaluate(() => document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent.trim());
    await dots.focus();
    await page.keyboard.press('Enter');
    await list.waitFor();
    assert.equal(await dots.getAttribute('aria-expanded'), 'true');
    assert.deepEqual(await list.locator('button').allInnerTexts(), ['Edit header', 'Look', 'Saved versions'], 'the plus has New board, so the menu leaves it out');
    await page.keyboard.press('Tab');
    assert.equal(await on(), 'Edit header', 'Tab goes into the menu');
    await page.keyboard.press('Escape');
    assert.equal(await list.count(), 0, 'Escape closes it');
    assert.equal(await on(), 'Board options', 'and focus is back on its button');
    await page.keyboard.press('Enter');
    for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
    await list.waitFor({ state: 'detached', timeout: 2000 });
    await dots.click();
    await page.mouse.click(4, 600);
    await list.waitFor({ state: 'detached', timeout: 2000 });
    // Look and Saved versions work from the board at rest, and leave it as it was.
    await dots.click();
    await list.getByRole('button', { name: 'Saved versions' }).click();
    await page.getByRole('dialog', { name: 'Saved versions' }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog', { name: 'Saved versions' }).waitFor({ state: 'detached' });
    assert.equal(await on(), 'Board options', 'closing Saved versions gives focus back');
    await dots.click();
    await list.getByRole('button', { name: 'Look' }).click();
    await page.locator('.look-tray').waitFor();
    await page.locator('.board-bar').getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.locator('.board-bar').waitFor({ state: 'detached' });
    assert.deepEqual(await board(), saved, 'opening either one changed nothing');
  }
  await page.getByRole('button', { name: /^Arrange board/ }).click();
  await page.getByRole('button', { name: 'Edit Reading', exact: true }).focus();
  await page.getByRole('button', { name: 'Edit Reading', exact: true }).click();
  await page.getByRole('dialog', { name: 'Edit Reading' }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Add widget', exact: true }).click();
  await page.getByRole('dialog', { name: 'Add widget' }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.deepEqual(await board(), saved, 'Cancel leaves the saved board intact');
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Jump to' }).fill('server');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('[inert]').count(), 0, 'closing overlays restores the page');
  await page.locator('.skip-link').focus();
  await page.keyboard.press('Enter');
  // It gets there, and nothing that was closing takes it away again.
  await page.waitForFunction(() => document.activeElement?.id === 'main-content', null, { timeout: 2000 }).catch(() => {});
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => document.activeElement?.id || document.activeElement?.outerHTML.slice(0, 160)), 'main-content', 'Skip to content moves focus to main');
  // Pressed as Arrange closes, with the step that puts focus back on Arrange held up: the key wins.
  {
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await p.addInitScript(() => { const later = window.setTimeout; window.setTimeout = (f, ms, ...rest) => later(f, ms === 50 ? 500 : ms, ...rest); });
    for (const key of [true, false]) {
      await p.goto(base + '/');
      await p.getByRole('button', { name: /^Arrange board/ }).click();
      await p.getByRole('button', { name: 'Cancel', exact: true }).click();
      if (key) { await p.locator('.skip-link').focus(); await p.keyboard.press('Enter'); }
      await p.waitForTimeout(700);
      assert.equal(await p.evaluate(() => document.activeElement?.id || document.activeElement?.getAttribute('aria-label')), key ? 'main-content' : 'Arrange board', key ? 'Skip to content is kept after Arrange closes' : 'focus is back on Arrange');
    }
    await p.close();
  }
  // The remaining editors use the same blocking-dialog contract.
  const setupState = async () => {
    const { exportedAt, ...state } = await (await page.request.get(base + '/api/setup')).json();
    return state;
  };
  const unedited = await setupState();
  const checkOverlay = async (name, opener, lastName) => {
    const overlay = page.getByRole('dialog', { name, exact: true });
    await overlay.waitFor();
    assert.equal(await overlay.getAttribute('aria-modal'), 'true', `${name} is modal`);
    assert(await overlay.evaluate((el) => el.contains(document.activeElement)), `${name} receives focus`);
    assert(await page.locator('html').evaluate((el) => el.classList.contains('is-locked')), `${name} locks background scrolling`);
    const first = overlay.getByRole('button', { name: name === 'Help' ? 'Close' : 'Cancel', exact: true });
    // Help ends on its last link, Report a problem; every other editor on a button.
    const last = name === 'Help' ? overlay.getByRole('link', { name: 'Report a problem', exact: true }) : overlay.getByRole('button', { name: lastName, exact: true });
    await first.focus();
    await page.keyboard.press('Shift+Tab');
    assert(await last.evaluate((el) => el === document.activeElement), `${name} wraps backwards`);
    await page.keyboard.press('Tab');
    assert(await first.evaluate((el) => el === document.activeElement), `${name} wraps forwards`);
    await page.keyboard.press('Control+k');
    assert.equal(await page.getByRole('dialog').count(), 1, `${name} blocks background shortcuts`);
    await page.keyboard.press('Escape');
    await overlay.waitFor({ state: 'detached' });
    assert(await opener.evaluate((el) => el === document.activeElement), `${name} returns focus`);
    assert.equal(await page.locator('[inert]').count(), 0);
    assert(!await page.locator('html').evaluate((el) => el.classList.contains('is-locked')), `${name} unlocks the page`);
  };
  await page.goto(base + '/server');
  const customize = page.getByRole('button', { name: 'Customize', exact: true });
  await customize.click();
  const panel = page.getByRole('dialog', { name: 'Customize Server' });
  const setting = panel.locator('input[type="checkbox"]').first();
  await setting.setChecked(!await setting.isChecked());
  await checkOverlay('Customize Server', customize, 'Save');
  assert.deepEqual(await setupState(), unedited, 'Escape discards page customization');
  await page.goto(base + '/apps');
  await page.getByRole('button', { name: 'Edit apps', exact: true }).first().click();
  const editMenu = page.getByLabel('Immich: edit, hide or move');
  await editMenu.focus();
  await editMenu.selectOption('edit');
  await page.getByRole('dialog', { name: 'Edit Immich' }).getByLabel('Icon name or URL').fill('keyboard-draft');
  await checkOverlay('Edit Immich', editMenu, 'Apply');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.deepEqual(await setupState(), unedited, 'Escape leaves app settings untouched');
  await page.goto(base + '/settings?tab=connections&part=backup');
  const setupImport = page.getByRole('button', { name: 'Restore a setup file', exact: true });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), setupImport.press('Enter')]);
  await chooser.setFiles([]);
  assert.deepEqual(await setupState(), unedited, 'canceling the keyboard file picker preserves setup');
  // A restore, as a screen reader meets it: focus goes to the preview and back, and the result is
  // announced. The status has to be on the page before its words are: one that arrives with them can go unread.
  const setupSection = page.locator('.section').filter({ has: setupImport });
  const restored = setupSection.locator('> [role="status"]');
  const restoreFrom = async () => {
    const [files] = await Promise.all([page.waitForEvent('filechooser'), setupImport.press('Enter')]);
    await files.setFiles({ name: 'setup.json', mimeType: 'application/json', buffer: Buffer.from(await (await fetch(base + '/api/setup')).text()) });
    await page.getByRole('group', { name: 'What this file brings' }).waitFor();
    assert(await setupSection.locator('.setup-preview-focus').evaluate((el) => el === document.activeElement), 'the preview takes focus');
  };
  const backOnRestore = () => setupImport.evaluate((el) => el === document.activeElement);
  assert.equal(await restored.count(), 1, 'the restore result has a status region before there is a result');
  assert.equal((await restored.textContent()).trim(), '', 'the status region starts empty');
  assert.equal(await restored.evaluate((el) => el.getBoundingClientRect().height), 0, 'an empty status region takes no room');
  await restored.evaluate((el) => { window.restoreStatus = el; });
  await restoreFrom();
  await setupSection.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert(await backOnRestore(), 'canceling a restore returns focus');
  assert.equal((await restored.textContent()).trim(), '', 'canceling announces no result');
  await restoreFrom();
  // A plain click with no pointer is how a screen reader presses: once arms Replace, twice confirms.
  const replace = setupSection.locator('.hold');
  await replace.evaluate((el) => el.click());
  await setupSection.getByText(/again to confirm\.$/).waitFor({ state: 'attached' });
  await replace.evaluate((el) => el.click());
  await setupSection.getByText('Replaced. Every open tab shows the new boards.', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.restoreStatus.isConnected && window.restoreStatus.textContent.trim()), 'Replaced. Every open tab shows the new boards.', 'the result is announced in the region that was already there');
  assert(await backOnRestore(), 'a finished restore returns focus');
  assert.deepEqual(await setupState(), unedited, 'restoring the setup it already has changes nothing');
  await page.goto(base + '/settings?tab=connections&part=apps');
  const importButton = page.getByRole('button', { name: 'Import from Homepage', exact: true });
  await importButton.click();
  await page.getByRole('dialog', { name: 'Import from Homepage' }).getByLabel('services.yaml', { exact: true }).fill('- Test:\n    - Keyboard fixture:\n        href: https://example.org/');
  await page.getByRole('button', { name: 'Add to Patchboard', exact: true }).waitFor();
  await checkOverlay('Import from Homepage', importButton, 'Add to Patchboard');
  assert.deepEqual(await setupState(), unedited, 'previewing then canceling imports changes no saved setup');
  const helpOrigin = page.locator('.wordmark');
  await helpOrigin.focus();
  await page.keyboard.press('?');
  await checkOverlay('Help', helpOrigin, 'Close');
  await page.keyboard.press('?');
  await page.getByRole('dialog', { name: 'Help' }).getByRole('button', { name: 'Close', exact: true }).click();
  assert.equal(await page.getByRole('dialog').count(), 0, 'keyboard help also has a pointer-accessible Close');
  await page.keyboard.press('?');
  await page.keyboard.press('?');
  assert.equal(await page.getByRole('dialog').count(), 0, '? also closes the foreground help dialog');
  await page.setViewportSize({ width: 1920, height: 700 });
  await action('/api/boards/home', { version: 1, columns: 3, widgets: [
    { id: 'feeds', type: 'feeds', size: 'm', span: 1, config: { limit: '3' } },
    { id: 'upcoming', type: 'upcoming', size: 'm', span: 1, config: { limit: '4' } },
    { id: 'recent', type: 'recent', size: 'xl', span: 3, config: { limit: '12' } },
  ] });
  await go();
  await page.waitForTimeout(300);
  const readingRows = await page.locator('#w-feeds .feedlist a').evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height));
  assert(Math.max(...readingRows) - Math.min(...readingRows) < 1, 'Reading rows use a consistent height');
  const ages = await page.locator('#w-feeds .feed-meta time').evaluateAll((times) => times.map((time) => time.getBoundingClientRect().right));
  assert(Math.max(...ages) - Math.min(...ages) < 1, 'Reading ages line up in one column');
  const edges = await page.locator('#w-feeds .cell-body, #w-upcoming .cell-body').evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect().bottom));
  assert(Math.abs(edges[0] - edges[1]) < 2, 'Reading and This week align when their content is close in height');
  const shelfTop = await page.locator('#w-recent').evaluate((card) => card.getBoundingClientRect().top);
  assert(Math.max(...edges) < shelfTop, 'aligning card edges preserves the full-width row below');
  // The snapshot works and everything else fails: each page says so, keeps what still works, and claims nothing.
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
    const p = await context.newPage();
    const thrown = [];
    p.on('pageerror', (e) => thrown.push(e.message));
    let down = true;
    await p.route('**/api/**', (r) => (down && !/\/api\/(snapshot|events|boards)/.test(r.request().url()) ? r.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"Could not reach the app"}' }) : r.continue()));
    await p.goto(base + '/c/jellyfin');
    await p.getByRole('button', { name: /^Restart/ }).first().waitFor({ timeout: 8000 });
    await p.getByText("Couldn't read its log.").waitFor();
    await p.goto(base + '/logs/immich-server');
    await p.getByText("Couldn't read its log.").waitFor();
    assert.equal(await p.getByText('It has written nothing yet.').count(), 0, "a log that couldn't be read is not an empty one");
    await p.goto(base + '/downloads');
    await p.locator('.dlp-clients .crit-text').first().waitFor();
    assert.equal(await p.getByText('Nothing in any client.').count(), 0, "a client that couldn't be read is not an empty one");
    for (const path of ['/library', '/library?view=history', '/requests', '/blocking', '/media?view=libraries']) {
      down = true;
      await p.goto(base + path);
      const failed = p.locator('main .load-failed').first();
      await failed.waitFor();
      down = false;
      await failed.getByRole('button', { name: 'Try again' }).click();
      await failed.waitFor({ state: 'detached', timeout: 5000 });
    }
    assert.deepEqual(thrown, [], 'no page falls over');
    await context.close();
  }
  // Nothing turns or fades for ever on a page at rest: on a phone that is battery.
  for (const width of [402, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 874 }, ...(width < 500 ? { isMobile: true, hasTouch: true } : {}) });
    const p = await context.newPage();
    for (const path of ['/', '/server', '/stacks', '/apps', '/downloads', '/library']) {
      await p.goto(base + path);
      await p.locator('main h1, .board .cell').first().waitFor();
      await p.waitForTimeout(700);
      const turning = await p.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect.getComputedTiming().iterations === Infinity).map((a) => `${a.animationName} on .${a.effect.target.className}`));
      assert.deepEqual([...new Set(turning)], [], `${path} at ${width} is still at rest`);
    }
    await context.close();
  }
  // Home left alone, with streams playing: counted by the browser, whatever the cause. It was 60 a second.
  // On the default Home, which has them: the board above holds none.
  const shelves = (await board()).board;
  await page.request.delete(base + '/api/boards/home', { headers: { 'X-Patchboard': 'action' } });
  await Promise.all([[402, 874], [1920, 1080]].map(async ([width, height]) => {
    const context = await browser.newContext({ viewport: { width, height }, ...(width < 500 ? { isMobile: true, hasTouch: true } : {}) });
    const p = await context.newPage();
    const cdp = await context.newCDPSession(p);
    await cdp.send('Performance.enable');
    await p.goto(base + '/');
    await p.locator('.stream .meter').first().waitFor();
    await p.waitForTimeout(3000);
    const layouts = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'LayoutCount').value;
    const before = await layouts();
    await p.waitForTimeout(10_000);
    const rate = ((await layouts()) - before) / 10;
    assert(rate < 12, `Home at ${width} lays itself out ${rate} times a second while nobody touches it`);
    await context.close();
  }));
  await action('/api/boards/home', shelves);
  // The toolbar on a phone: a whole fingertip each, on screen, in every language.
  for (const [width, language] of [[402, 'en'], [360, 'en'], [360, 'de'], [360, 'fr'], [360, 'es'], [360, 'it'], [360, 'nl'], [360, 'pt']]) {
    const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true });
    const p = await context.newPage();
    await p.addInitScript((l) => localStorage.setItem('pb-appearance', JSON.stringify({ lang: l })), language);
    await p.goto(base + '/');
    await p.locator('.board .cell').first().waitFor();
    await p.locator('.board-act-arrange:not([data-off])').waitFor();
    await p.locator('.board-menu-open').tap();
    await p.locator('.board-menu-list').waitFor();
    const at = `${width} ${language}`;
    const small = await p.evaluate(() => {
      const bad = [];
      const boxes = [...document.querySelectorAll('.board-acts button')].map((e) => [e.getAttribute('aria-label') ?? e.textContent, e.getBoundingClientRect(), e]);
      for (const [name, b] of boxes) if (b.width < 43.5 || b.height < 43.5) bad.push(`${name} is ${Math.round(b.width)} by ${Math.round(b.height)}`);
      for (const [name, b, e] of boxes) {
        const words = document.createRange();
        words.selectNodeContents(e);
        const w = words.getBoundingClientRect();
        if (b.left < 0 || b.right > innerWidth || w.left < b.left - 1 || w.right > b.right + 1) bad.push(`${name} is cut off`);
      }
      const top = boxes.slice(0, 3);
      for (let i = 1; i < top.length; i++) if (top[i][1].left < top[i - 1][1].right - 0.5) bad.push(`${top[i - 1][0]} and ${top[i][0]} overlap`);
      const tabs = document.querySelector('.board-tabs').getBoundingClientRect().width;
      if (tabs < 120) bad.push(`the boards have ${Math.round(tabs)}px`);
      if (document.documentElement.scrollWidth > innerWidth) bad.push('the page scrolls sideways');
      return bad;
    });
    assert.deepEqual(small, [], `the toolbar at ${at}`);
    assert.equal(await p.locator('.board-menu-item').count(), 4, `${at}: New board is in the menu where there is no plus`);
    assert.equal(await p.locator('.board-new').count(), 0, `${at}: and only there`);
    await context.close();
  }
  // On a phone, Add widget lives under More in the arrange bar: opening it keeps every tool on screen.
  // A short phone screen: the bar's height cap is what used to push the tools off the side.
  await page.setViewportSize({ width: 390, height: 640 });
  await go();
  await page.getByRole('button', { name: /^Arrange board/ }).click();
  await page.getByRole('button', { name: 'More', exact: true }).last().click();
  const bar = await page.locator('.board-bar').evaluate((el) => ({ sw: el.scrollWidth, w: el.clientWidth }));
  assert(bar.sw <= bar.w + 1, `the phone's arrange bar doesn't scroll sideways (${bar.sw} > ${bar.w})`);
  const add = await page.locator('.board-add-phone').evaluate((el) => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; });
  assert(add, "the phone's Add widget is on screen once More is open");
  await page.getByRole('button', { name: 'Cancel', exact: true }).last().click();
  // Settings opened cold on a slow connection renders before the server's
  // first answer: a hook after an early return breaks the page only then.
  const cold = await browser.newPage({ viewport: { width: 402, height: 874 } });
  cold.on('pageerror', (err) => errors.push(err.message));
  await cold.route('**/api/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue();
  });
  // On a phone each part is a page of its own, headed by its name.
  for (const [tab, name] of [['look', 'Look'], ['home', 'Home'], ['connections', 'All connections']]) {
    await cold.goto(`${base}/settings?tab=${tab}`);
    await cold.waitForTimeout(2500);
    assert.equal(await cold.locator('h1').textContent(), name, `Settings, ${tab}, opens cold`);
  }
  await cold.close();
  // Clocks, typed with real key presses: the card redraws after each one,
  // and a time zone that isn't finished yet must never reach the clock.
  const keys = await browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const typist = await keys.newPage();
  typist.on('pageerror', (err) => errors.push(err.message));
  const sheet = typist.locator('.editor');
  const places = sheet.locator('textarea');
  const shown = () => typist.locator('.cell.is-set .clock-place').allInnerTexts();
  const problem = sheet.locator('.ws-form [role="alert"]');
  const alive = async (at) => {
    assert.deepEqual(errors, [], `Clocks, after ${at}`);
    assert.equal(await sheet.count(), 1, `the Clocks settings are still open after ${at}`);
  };
  const type = async (text) => {
    for (const ch of text) {
      await typist.keyboard.press(ch === '\n' ? 'Enter' : ch === ' ' ? 'Space' : ch);
      await alive(`typing ${JSON.stringify(ch)} of ${JSON.stringify(text)}`);
      assert.equal(await problem.count(), 0, `no error while typing ${JSON.stringify(text)}, at ${JSON.stringify(ch)}`);
    }
  };
  const clear = async () => { await typist.keyboard.press('Control+A'); await typist.keyboard.press('Delete'); await alive('clearing'); };
  const paste = async (text) => { await typist.evaluate((x) => navigator.clipboard.writeText(x), text); await typist.keyboard.press('Control+V'); await alive(`pasting ${JSON.stringify(text)}`); };
  await typist.goto(base + '/');
  await typist.locator('.board .cell').first().waitFor();
  for (const look of ['List', 'Big clock']) {
    await typist.getByRole('button', { name: 'Add widget' }).first().click();
    await typist.locator('.gallery-card button').filter({ has: typist.locator('strong', { hasText: /^\s*Clocks/ }) }).first().click();
    await typist.locator('.size-add').first().click();
    await sheet.getByRole('button', { name: look, exact: true }).click();
    await sheet.getByText('Edit as text').click();
    await places.click();
    await type('Uncle=Europe/London');
    assert.deepEqual(await shown(), ['Uncle'], `${look}: the finished place shows`);
    await type('\nAunt May=Asia/Tokyo');
    assert.deepEqual(await shown(), ['Uncle', 'Aunt May'], `${look}: a second line, with a space in its name`);
    for (let i = 0; i < 'Asia/Tokyo'.length; i++) { await typist.keyboard.press('Backspace'); await alive('deleting'); assert.equal(await problem.count(), 0, 'no error while deleting'); }
    assert.deepEqual(await shown(), ['Uncle'], `${look}: the other place stays while this one is edited`);
    await type('Mars/Base');
    // Leaving the line, then the field, names the entry. Going back to it keeps the error until it is edited.
    await typist.keyboard.press('ArrowUp');
    await problem.waitFor();
    assert.match(await problem.innerText(), /^Can't use "Aunt May=Mars\/Base"\./, 'the wrong entry is named once its line is left');
    await sheet.locator('.editor-foot').getByRole('button', { name: 'Save', exact: true }).click();
    await alive('Save with a wrong entry');
    await typist.waitForTimeout(150);
    assert.equal(await problem.count(), 1, 'a wrong entry keeps the settings open and says why');
    assert(await places.evaluate((el) => el === document.activeElement && el.getAttribute('aria-invalid') === 'true'), 'and goes back to the field');
    assert.equal(await places.inputValue(), 'Uncle=Europe/London\nAunt May=Mars/Base', 'with everything typed still there');
    await clear();
    assert.equal(await problem.count(), 0, 'an empty field is not an error');
    await type('  \n ');
    await clear();
    await paste('Home=America/Chicago\nNowhere/Land\n\n  Tokyo = Asia/Tokyo ');
    assert.deepEqual(await shown(), ['Home', 'Tokyo'], `${look}: what can be used of a paste shows`);
    assert.match(await problem.innerText(), /"Nowhere\/Land"/, 'a wrong line in a paste is named');
    await clear();
    await paste('Home=America/Chicago\nAmerica/New_York\n  Aunt May = Asia/Tokyo ');
    await typist.keyboard.press('Tab');
    assert.equal(await problem.count(), 0, 'valid entries have no error once the field is left');
    assert.deepEqual(await shown(), ['Home', 'New York', 'Aunt May']);
    await sheet.locator('.editor-foot').getByRole('button', { name: 'Save', exact: true }).click();
    await sheet.waitFor({ state: 'detached' });
    const saved = async () => (await (await typist.request.get(`${base}/api/boards/home`)).json()).board.widgets.filter((w) => w.type === 'clocks').at(-1);
    for (let i = 0; i < 40 && (await saved())?.config?.style !== (look === 'List' ? undefined : 'big'); i++) await typist.waitForTimeout(100);
    for (let i = 0; i < 40 && !(await saved()); i++) await typist.waitForTimeout(100);
    assert.equal((await saved()).config.zones, 'Home=America/Chicago\nAmerica/New_York\nAunt May = Asia/Tokyo', `${look}: names and order are saved`);
  }
  // A board that already holds a zone this browser doesn't know: that place says so and the rest keep time.
  await typist.route('**/api/boards/home', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    for (const w of body.board?.widgets ?? []) if (w.type === 'clocks') w.config.zones = 'Uncle=U\nHome=America/Chicago';
    await route.fulfill({ response, json: body });
  });
  await typist.reload();
  await typist.locator('.board .clocks .clock-unknown').nth(1).waitFor();
  assert.equal(await typist.locator('.board .clocks .clock-time').count(), 2, 'List and Big clock both keep the place that works');
  await keys.close();

  // A board that didn't load: it says so, asks again, and nothing can be saved over the one on the server.
  const kept = { version: 1, columns: 3, name: 'Kept', widgets: ['attention', 'clocks', 'search'].map((type) => ({ id: type, type, size: 'm', span: 1 })) };
  const ways = {
    'a cut connection': (route) => route.abort('connectionreset'),
    'a proxy error page': (route) => route.fulfill({ status: 502, contentType: 'text/html', body: '<h1>Bad gateway</h1>' }),
    'a sign-in page': (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Sign in</h1>' }),
    'a proxy without the page': (route) => route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>Not found</h1>' }),
    'a server error': (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Internal"}' }),
    'an answer without a board': (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }),
  };
  const opened = async (options = {}) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', ...options });
    const p = await context.newPage();
    p.on('pageerror', (err) => errors.push(err.message));
    p.failing = '';
    p.failed = 0;
    await p.route('**/api/boards/home', (route) => {
      if (route.request().method() !== 'GET' || !p.failing) return route.continue();
      p.failed++;
      return ways[p.failing](route);
    });
    return p;
  };
  // A phone, pulled down with a finger. An installed iPhone app asks nothing before a reload, so neither does this page.
  {
    await action('/api/boards/home', kept);
    const p = await opened({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true });
    await p.addInitScript(() => addEventListener('beforeunload', (e) => e.stopImmediatePropagation(), true));
    await p.goto(base + '/?arrange=1');
    await p.locator('.board-name').fill('Not saved yet');
    const pull = () => p.evaluate(async () => {
      window.scrollTo(0, 0);
      const el = document.getElementById('main-content');
      const at = (y) => [new Touch({ identifier: 1, target: el, clientX: 200, clientY: y })];
      const fire = (type, y) => el.dispatchEvent(new TouchEvent(type, { bubbles: true, touches: type === 'touchend' ? [] : at(y), changedTouches: at(y) }));
      window.samePage = true;
      fire('touchstart', 100);
      for (let y = 100; y <= 400; y += 50) fire('touchmove', y);
      fire('touchend', 400);
    });
    await pull();
    await p.waitForTimeout(1500);
    assert.equal(await p.evaluate(() => window.samePage), true, 'pulling down with a draft open does not reload');
    assert.equal(await p.locator('.board-name').inputValue(), 'Not saved yet');
    const discard = p.locator('.board-bar').getByRole('button', { name: 'Discard changes' });
    await discard.dispatchEvent('click');
    await discard.dispatchEvent('click');
    await p.locator('.board-bar').waitFor({ state: 'detached' });
    await Promise.all([p.waitForEvent('load'), pull()]);
    await p.locator('.board .cell').first().waitFor();
    assert.equal(await p.evaluate(() => window.samePage), undefined, 'with nothing unsaved it reloads');
    await p.context().close();
  }
  const failsAgain = async (p, why) => {
    const before = p.failed;
    for (let i = 0; i < 150 && p.failed === before; i++) await p.waitForTimeout(100);
    assert(p.failed > before, `${why}: the board was asked for again`);
  };
  const names = async () => { const { board: b } = await board(); return [b.name, ...b.widgets.map((w) => w.type)].join(); };
  const editors = (p) => p.locator('.board-acts button, .board-foot button, .board-start').filter({ hasText: /Arrange|Add widget/, visible: true });
  const asleep = (p) => p.locator('.load-failed', { hasText: "Can't load" });
  for (const [at, how] of Object.keys(ways).entries()) {
    await action('/api/boards/home', kept);
    // Every other one on a phone, and arriving on a link that opens Arrange.
    const p = await opened(at % 2 ? { viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true } : {});
    p.failing = how;
    await p.goto(base + (at % 2 ? '/?arrange=1' : '/'));
    await asleep(p).waitFor({ timeout: 10_000 });
    assert.equal(await p.locator('.board .cell').count(), 0, `${how}: no other board stands in for the one that didn't load`);
    assert.equal(await editors(p).count() + await p.locator('.board-bar').count(), 0, `${how}: nothing to arrange or save`);
    // Right after it asked by itself, so the next request within a second is the button's.
    await failsAgain(p, how);
    await p.waitForTimeout(200);
    const before = p.failed;
    await p.getByRole('button', { name: 'Try again' }).click();
    await p.waitForTimeout(1000);
    assert(p.failed > before, `${how}: Try again asks again`);
    assert.equal(await names(), 'Kept,attention,clocks,search', `${how}: the saved board is untouched`);
    p.failing = '';
    // It may have come back by itself just before the press.
    await p.getByRole('button', { name: 'Try again' }).click({ timeout: 2000 }).catch(() => {});
    await p.locator('.board .cell[data-type="clocks"]').waitFor();
    assert.equal(await asleep(p).count(), 0, `${how}: the message goes once it loads`);
    await (at % 2 ? p.locator('.board-bar') : editors(p).first()).waitFor();
    await p.context().close();
  }
  // A proxy's 404 is not a deleted board; Patchboard's own is.
  {
    const p = await opened();
    await p.route('**/api/boards/other-board', (route) => (p.failing ? ways[p.failing](route) : route.continue()));
    p.failing = 'a proxy without the page';
    await p.goto(base + '/b/other-board');
    await asleep(p).waitFor({ timeout: 10_000 });
    p.failing = '';
    await p.locator('.board-start').waitFor({ timeout: 15_000 });
    await p.goto(base + '/b/nothing-here');
    await p.getByText('That board was deleted.').waitFor();
    await p.context().close();
  }
  // It comes back without a tap, for a screen nobody touches: Home, and a page showing one widget.
  for (const path of ['/', '/w/home/clocks']) {
    const p = await opened();
    p.failing = 'a cut connection';
    await p.goto(base + path);
    await asleep(p).waitFor({ timeout: 10_000 });
    p.failing = '';
    await p.locator('.clocks').first().waitFor({ timeout: 15_000 });
    await p.context().close();
  }
  // Saved on another device, and the new version doesn't load here: the cards stay, and saving waits for it.
  {
    const p = await opened();
    await p.goto(base + '/');
    await p.locator('.board .cell[data-type="clocks"]').waitFor();
    await p.waitForTimeout(1000);
    p.failing = 'a cut connection';
    await action('/api/boards/home', { ...kept, name: 'Elsewhere' });
    await asleep(p).waitFor({ timeout: 10_000 });
    assert.equal(await p.locator('.board .cell[data-type="clocks"]').count(), 1, 'a failed refresh keeps the cards');
    assert.equal(await editors(p).count(), 0, 'and no arranging from the old version');
    p.failing = '';
    await editors(p).first().waitFor({ timeout: 15_000 });
    // The same while arranging: Save says why, and keeps the draft.
    await p.getByRole('button', { name: 'Arrange board' }).click();
    p.failing = 'a server error';
    await Promise.all([failsAgain(p, 'saved elsewhere while arranging'), action('/api/boards/home', { ...kept, name: 'Elsewhere again' })]);
    await p.waitForTimeout(300);
    await p.locator('.board-name').fill('From here');
    await p.locator('.board-bar .board-save').click();
    await p.locator('.board-bar [role="alert"]').waitFor();
    assert.match(await names(), /^Elsewhere again,/, 'a draft of the old version is not saved over the new one');
    assert.equal(await p.locator('.board-name').inputValue(), 'From here', 'and what was typed stays');
    // Once the new version has loaded, the draft is still older than it: Save asks, and nothing is lost until someone picks.
    p.failing = '';
    await p.waitForResponse((r) => r.url().endsWith('/api/boards/home') && r.ok(), { timeout: 15_000 });
    await p.waitForTimeout(300);
    const ask = p.getByRole('alertdialog');
    const saveIt = () => p.locator('.board-bar .board-save').click();
    await saveIt();
    await ask.waitFor();
    assert(await ask.evaluate((el) => el.contains(document.activeElement)), 'the question takes focus');
    assert.match(await names(), /^Elsewhere again,/, 'nothing is replaced before anyone picks');
    await ask.getByRole('button', { name: 'Go back to my changes' }).click();
    assert.equal(await p.locator('.board-name').inputValue(), 'From here', 'going back keeps the draft');
    await saveIt();
    await ask.getByRole('button', { name: 'Keep mine as a new board' }).click();
    await p.waitForURL(/\/b\//);
    assert.match(await names(), /^Elsewhere again,/, 'theirs stays as it was');
    const copy = await (await p.request.get(`${base}/api/boards/${p.url().split('/b/')[1]}`)).json();
    assert.equal(copy.board.name, 'From here, my version');
    // The other two ways out.
    for (const [pick, after] of [['Use theirs and discard mine', /^Theirs Use,/], ['Save mine over theirs', /^Mine,/]]) {
      await p.goto(base + '/');
      await p.getByRole('button', { name: 'Arrange board' }).click();
      await p.locator('.board-name').fill('Mine');
      await action('/api/boards/home', { ...kept, name: `Theirs ${pick.slice(0, 3)}` });
      await saveIt();
      await ask.getByRole('button', { name: pick }).click();
      await ask.waitFor({ state: 'detached' });
      await p.locator('.board-bar').waitFor({ state: 'detached' });
      assert.match(await names(), after, pick);
    }
    await p.context().close();
  }
  // Nobody has saved a Home yet: the default still shows, ready to arrange.
  {
    assert((await page.request.delete(`${base}/api/boards/home`, { headers: { 'X-Patchboard': 'action' } })).ok());
    const p = await opened();
    await p.goto(base + '/');
    await p.locator('.board .cell').first().waitFor();
    await editors(p).first().waitFor();
    assert.equal(await asleep(p).count(), 0, 'a Home nobody has saved is not a failed load');
    await p.context().close();
  }
  // A widget from a newer Patchboard: a plain card that moves, with its settings kept.
  {
    const config = { orbit: { deep: [1, 'two'] }, title: { en: 'Later' } };
    const later = { id: 'later-1', type: 'fromthefuture', size: 'm', glow: true, config };
    await action('/api/boards/home', { version: 1, columns: 3, widgets: [later, { id: 'clocks', type: 'clocks', size: 'm' }, { id: 'storage', type: 'storage', size: 'm' }] });
    for (const width of [402, 1440]) {
      const p = await opened();
      await p.setViewportSize({ width, height: 900 });
      await p.goto(base + '/');
      const card = p.locator('.cell[data-type="fromthefuture"]');
      await card.getByText('This widget needs a newer Patchboard.').waitFor();
      assert(await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `the plain card fits at ${width}`);
      if (width === 1440) {
        await p.getByRole('button', { name: 'Arrange board' }).click();
        await card.hover();
        await card.getByRole('button', { name: 'Move later' }).click();
        await p.locator('.board-bar .board-save').click();
        await p.locator('.board-bar').waitFor({ state: 'detached' });
        const kept = (await board()).board.widgets.find((w) => w.id === 'later-1');
        assert.deepEqual(kept.config, config, 'its settings survive a save');
        assert.equal(kept.glow, true);
      }
      await p.context().close();
    }
  }
  // One widget that can't draw what it was sent: its card says so, the rest works, and Try again brings it back.
  {
    await action('/api/boards/home', { version: 1, columns: 3, widgets: [{ id: 'power', type: 'power', size: 'm' }, { id: 'clocks', type: 'clocks', size: 'm' }, { id: 'storage', type: 'storage', size: 'm' }] });
    for (const width of [402, 1440]) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      const p = await context.newPage();
      let bad = true;
      await p.route('**/api/events', (route) => (bad ? route.abort() : route.continue()));
      await p.route('**/api/snapshot', async (route) => {
        const response = await route.fetch();
        const snapshot = await response.json();
        if (bad) snapshot.sources.nut = { ...snapshot.sources.nut, data: { ups: [null] } };
        await route.fulfill({ response, json: snapshot });
      });
      await p.goto(base + '/');
      const card = p.locator('.cell[data-type="power"]');
      await card.getByText('This widget hit an error.').waitFor();
      assert.equal(await p.locator('.cell[data-type="clocks"]').count(), 1, 'the other cards stay');
      assert.equal(await p.locator('.cell[data-type="storage"]').count(), 1);
      assert(await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `its card fits at ${width}`);
      // Good readings arrive, and the card stays put until someone asks: this is no wall.
      bad = false;
      await Promise.all([p.waitForResponse((r) => r.url().endsWith('/api/snapshot')), p.evaluate(() => window.dispatchEvent(new Event('online')))]);
      await card.getByRole('button', { name: 'Try again' }).click();
      await card.getByText('This widget hit an error.').waitFor({ state: 'detached' });
      assert.equal(await card.locator('.broke').count(), 0);
      await context.close();
    }
  }
  // Saves that never arrive: the reason shows, the button works again, and what was typed stays.
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const p = await context.newPage();
    const thrown = [];
    p.on('pageerror', (e) => thrown.push(e.message));
    for (const how of ['cut off', 'a proxy page']) {
      await p.route('**/api/**', (r) => (r.request().method() === 'GET' ? r.fallback() : how === 'cut off' ? r.abort('connectionreset') : r.fulfill({ status: 502, contentType: 'text/html', body: '<h1>Bad gateway</h1>' })));
      await p.goto(base + '/');
      await p.getByRole('button', { name: 'New board' }).click();
      const dialog = p.locator('[role=dialog]');
      await dialog.locator('input').first().fill('Kitchen');
      const make = dialog.locator('button[type=submit]');
      await make.click();
      await dialog.locator('[role=alert]').first().waitFor();
      assert(await make.isEnabled(), `New board can be tried again (${how})`);
      assert.equal(await dialog.locator('input').first().inputValue(), 'Kitchen');
      await p.goto(base + '/apps');
      await p.getByRole('button', { name: 'Edit apps', exact: true }).first().click();
      await p.locator('.arrange-bar .board-save').click();
      await p.locator('[role=alert]').filter({ visible: true }).first().waitFor();
      assert(await p.locator('.arrange-bar .board-save').isEnabled(), `Edit apps stays open and can be saved again (${how})`);
      await p.unroute('**/api/**');
    }
    assert.deepEqual(thrown, []);
    await context.close();
  }
  // The arranging bar on a small phone, in every language: changed, and after a failed save, everything in it stays on it.
  {
    const cut = [];
    await Promise.all(['en', 'de', 'es', 'fr', 'it', 'nl', 'pt'].map(async (lang) => {
      const context = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: 'dark', serviceWorkers: 'block' });
      await context.addInitScript((l) => localStorage.setItem('pb-appearance', JSON.stringify({ lang: l })), lang);
      const p = await context.newPage();
      const bar = () => p.evaluate(() => {
        const b = document.querySelector('.board-bar').getBoundingClientRect();
        const out = [...document.querySelectorAll('.board-bar-row > :is(button, input)')].filter((e) => e.getClientRects().length).map((e) => [e.textContent || 'the name', e.getBoundingClientRect()]);
        // Two rows on a phone: the name and Save, then undo, More and Discard. Never a third, and nothing over anything else.
        const mids = out.map(([, r]) => r.top + r.height / 2).sort((x, y) => x - y);
        const rows = mids.filter((y, i) => !i || y - mids[i - 1] > 12).length;
        const over = ([, r]) => out.some(([, o]) => o !== r && Math.min(o.right, r.right) - Math.max(o.left, r.left) > 1 && Math.min(o.bottom, r.bottom) - Math.max(o.top, r.top) > 1);
        return out.filter(([what, r]) => rows > 2 || r.left < b.left || r.right > b.right || r.top < b.top || r.bottom > Math.min(b.bottom, innerHeight) + 1 || (what === 'the name' && r.width < 50) || over([what, r])).map(([what, r]) => `${what} ${Math.round(r.left)} to ${Math.round(r.right)} of ${Math.round(b.right)}`);
      });
      await p.route(/\/api\/boards\/home/, (r) => (r.request().method() === 'PUT' ? r.abort() : r.continue()));
      await p.goto(base + '/?arrange=1');
      await p.locator('.board-bar .board-name').fill('Mine');
      await p.locator('.board-bar-row > .hold').waitFor();
      cut.push(...(await bar()).map((x) => `${lang}, changed: ${x}`));
      await p.locator('.board-bar .board-save').click();
      await p.locator('.board-bar [role=alert]').waitFor();
      cut.push(...(await bar()).map((x) => `${lang}, not saved: ${x}`));
      if (process.env.BAR_SHOTS) await p.screenshot({ path: `${process.env.BAR_SHOTS}/save-failed-360-${lang}.png` });
      await context.close();
    }));
    assert.deepEqual(cut, [], 'the arranging bar cuts nothing off');
  }
  // A container ignored on purpose is down nowhere. Before that it is down on every one of these pages.
  {
    const name = 'immich-server';
    // The default Home, with its app icons.
    await page.request.delete(`${base}/api/boards/home`, { headers: { 'X-Patchboard': 'action' } });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const p = await context.newPage();
    const states = async () => {
      const out = {};
      await p.goto(base + '/');
      out.home = await p.locator('.jack[data-name^="Immich"]').first().getAttribute('data-state');
      await p.goto(base + '/apps');
      const tile = p.locator('.tile', { has: p.locator('.tile-name', { hasText: /^Immich$/ }) }).first();
      out.apps = await tile.getAttribute('data-tone');
      await p.goto(base + '/stacks');
      const row = p.locator(`.stacks a[href="/c/${name}"]`).first();
      await row.waitFor();
      out.stacks = await row.evaluate((a) => (a.closest('[data-state]') ?? a.closest('li, tr').querySelector('[data-state]')).dataset.state);
      await p.goto(base + '/monitor');
      out.monitor = await p.locator(`.mon-fleet i[title^="${name}"]`).getAttribute('class');
      return out;
    };
    const bad = /down|crit/;
    const ignore = async (body) => assert((await p.request.post(`${base}/api/containers/${name}/ignore`, { data: body, headers: { 'X-Patchboard': 'action' } })).ok());
    await ignore({ ignore: false });
    for (const [page_, state] of Object.entries(await states())) assert.match(state ?? '', bad, `${page_}: a stopped container is down`);
    for (const always of [false, true]) {
      await ignore({ ignore: true, always });
      for (const [page_, state] of Object.entries(await states())) assert.doesNotMatch(state ?? '', bad, `${page_}: an ignored one is not (always: ${always})`);
      await ignore({ ignore: false });
    }
    await context.close();
  }
  // A phone on its side: the server, the hours and the date step aside, whatever its width.
  for (const width of [667, 844]) {
    const context = await browser.newContext({ viewport: { width, height: 375 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const p = await context.newPage();
    await p.goto(base);
    await p.locator('.home-header .hs-weather .hs-big b').first().waitFor();
    const left = await p.locator('.home-header :is(.hs-server, .hs-clock, .hs-range, .hs-hours, .hs-more-weather, .overnight)').evaluateAll((l) => l.filter((e) => e.getClientRects().length).map((e) => e.className));
    assert.deepEqual(left, [], `${width} on its side keeps only the temperature and the sky`);
    await context.close();
  }
  assert.deepEqual(errors, []);
  await checkStalePages();
  console.log('Compact header, clear failure states, settings toggles, aligned lists, editing gutters, saved placement, poster rows, keyboard paths, typing into Clocks and a failed board load passed.');
} finally {
  await browser?.close();
  await server.stop();
}
