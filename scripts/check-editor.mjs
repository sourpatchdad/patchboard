// Changing a board without moving its cards: unsaved changes that survive a
// reload, saved versions to look at and go back to, a widget's settings beside
// its card, Clocks by city, a board's own look, and widgets dragged out of Add
// widget. A board deleted elsewhere, a change made during a slow save, and an
// entry that can't be used each keep what was typed. Counts what the everyday
// change takes. On the demo.
//
//   npm run build && node scripts/check-editor.mjs
//   --only=draft,clocks        some of the parts
//   --engine=webkit            Safari's engine instead of Chrome

import { chromium, webkit } from 'playwright-core';
import { knownFlags, pick } from './pick.ts';
import { startServer } from './start-server.ts';

const args = process.argv.slice(2);
knownFlags(args, [], ['--only', '--engine']);
const engine = pick(args, '--engine', ['chrome', 'webkit'], 'engine').length === 2 ? 'chrome' : pick(args, '--engine', ['chrome', 'webkit'], 'engine')[0];
const ONE_MS = engine === 'webkit' ? 120_000 : 60_000;

const bad = [];
let passed = 0;
let part = '';
const is = (what, ok, was = '') => (ok ? passed++ : bad.push(`${part}: ${what}${was === '' ? '' : `: ${was}`}`));

const server = await startServer({ vars: { DEMO: '1' } });
const send = { 'content-type': 'application/json', 'x-patchboard': 'action' };
const api = `${server.base}/api/boards/home`;
const get = async () => (await fetch(api)).json();
const first = (await get()).board;
const put = async (board) => {
  const r = await fetch(api, { method: 'PUT', headers: send, body: JSON.stringify(board) });
  if (!r.ok) throw new Error(`The board didn't save: ${r.status} ${(await r.text()).slice(0, 120)}`);
};

const ids = (page) => page.evaluate(() => [...document.querySelectorAll('.board > .cell')].map((c) => c.dataset.lift).join());
const box = (page, at) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom }; }, at);
/** Glides and settling take 240 ms. */
const quiet = (page) => page.waitForTimeout(450);
const focused = (page) => page.evaluate(() => { const e = document.activeElement; return `${e.tagName} ${e.getAttribute('aria-label') ?? e.textContent.slice(0, 40)}`; });
const arrange = async (page, tap = false) => {
  const b = page.getByRole('button', { name: 'Arrange board' });
  await (tap ? b.tap() : b.click());
  await quiet(page);
};
/** Presses one of a card's own controls, which a mouse only sees over the card. */
const key = async (page, at) => {
  await page.locator(at).focus({ timeout: 2_000 }).catch(() => {});
  await page.keyboard.press('Enter');
};
const more = (page) => page.locator('.board-tools-toggle').click();
const undo = (page) => page.locator('.board-turn button').first();
const editor = (page) => page.locator('.editor');
const saved = async (id) => (await get()).board.widgets.find((w) => w.id === id);
const atRest = (page) => page.locator('.is-arranging').waitFor({ state: 'detached' });
/** Opens a card's settings from the board at rest. */
const quick = async (page, id) => {
  await page.locator(`#w-${id}`).scrollIntoViewIfNeeded();
  await page.hover(`#w-${id} .cell-body`, { position: { x: 30, y: 30 } });
  await page.locator(`#w-${id} .cell-edit`).click();
  await editor(page).waitFor();
  await quiet(page);
};

const PARTS = {
  // Arranged, reloaded, gone on with: nothing lost, and one undo step at a time still.
  async draft(open) {
    const page = await open(1440, 900);
    const was = await ids(page);
    await arrange(page);
    for (const id of ['upcoming', 'feeds']) {
      await page.locator(`#w-${id} .cell-remove`).focus();
      await page.keyboard.press('Enter');
      await quiet(page);
    }
    const mine = await ids(page);
    await page.reload();
    const waiting = page.locator('.board-waiting');
    await waiting.waitFor();
    await quiet(page);
    is('the board comes back as it was saved', (await ids(page)) === was);
    is('and says what is waiting', /Removed/.test(await waiting.textContent()), await waiting.textContent());
    await waiting.getByRole('button', { name: 'Go on with them' }).click();
    await quiet(page);
    is('going on brings the changes back', (await ids(page)) === mine);
    await undo(page).click();
    await quiet(page);
    is('with their undo steps', (await ids(page)).split(',').length === was.split(',').length - 1);
    await page.locator('.board-bar .board-save').click();
    await atRest(page);
    is('saved', !(await get()).board.widgets.some((w) => w.id === 'upcoming'));
    await page.reload();
    await page.locator('.board > .cell').first().waitFor();
    await page.waitForTimeout(700);
    is('once saved, nothing is offered', !(await waiting.count()));
  },

  // Someone else saved meanwhile: it says so, asks at Save, and both can be kept.
  async clash(open) {
    const page = await open(1440, 900);
    await arrange(page);
    await page.locator('#w-upcoming .cell-remove').focus();
    await page.keyboard.press('Enter');
    await quiet(page);
    await page.goto('about:blank');
    const now = (await get()).board;
    await put({ ...now, widgets: now.widgets.filter((w) => w.id !== 'feeds') });
    await page.goto(server.base);
    const waiting = page.locator('.board-waiting');
    await waiting.waitFor();
    is('it says the board was saved since', /saved again since/.test(await waiting.textContent()));
    await waiting.getByRole('button', { name: 'Go on with them' }).click();
    await quiet(page);
    await page.locator('.board-bar .board-save').click();
    const asks = page.getByRole('alertdialog', { name: /also changed on another device/ });
    await asks.waitFor();
    is('Save asks', await asks.count());
    is('and has overwritten nothing', !(await get()).board.widgets.some((w) => w.id === 'feeds'));
    await asks.getByRole('button', { name: /new board/i }).click();
    await page.waitForURL(/\/b\//);
    await quiet(page);
    const home = (await get()).board.widgets.map((w) => w.id);
    const both = await ids(page);
    is('both are kept', home.includes('upcoming') && !home.includes('feeds') && both.includes('feeds') && !both.includes('upcoming'), `${home} | ${both}`);
    await fetch(`${server.base}/api/boards/${page.url().split('/b/')[1]}`, { method: 'DELETE', headers: send });
  },

  async versions(open) {
    const page = await open(1440, 900);
    const was = await ids(page);
    await arrange(page);
    await page.locator('#w-changes .cell-remove').focus();
    await page.keyboard.press('Enter');
    await page.locator('.board-bar .board-save').click();
    await atRest(page);
    await quiet(page);
    const now = await ids(page);
    await arrange(page);
    await more(page);
    await page.getByRole('button', { name: 'Saved versions' }).click();
    const list = page.locator('.version-list li');
    await list.first().waitFor();
    is('the newest says what changed', /Removed/.test(await list.first().textContent()), await list.first().textContent());
    is('and is on the board now', await list.first().locator('button').isDisabled());
    await list.nth(1).locator('button').click();
    await page.locator('.board-viewing').waitFor();
    await quiet(page);
    is('picking one shows it on the board', (await ids(page)) === was, `${await ids(page)} | ${was}`);
    is('and saves nothing', !(await get()).board.widgets.some((w) => w.id === 'changes'));
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Escape');
    await quiet(page);
    is('Escape goes back to arranging', !(await page.locator('.board-viewing').count()) && (await page.locator('.is-arranging').count()) === 1);
    if (!(await page.locator('.is-arranging').count())) await arrange(page);
    if (!(await page.getByRole('button', { name: 'Saved versions' }).isVisible())) await more(page);
    await page.getByRole('button', { name: 'Saved versions' }).click();
    await list.nth(1).locator('button').click();
    await page.locator('.board-viewing').waitFor();
    await page.locator('.board-viewing').getByRole('button', { name: 'Cancel' }).click();
    await quiet(page);
    is('Cancel goes back to the board', (await ids(page)) === now);
    await more(page).catch(() => {});
    if (!(await page.getByRole('button', { name: 'Saved versions' }).isVisible())) await more(page);
    await page.getByRole('button', { name: 'Saved versions' }).click();
    await list.nth(1).locator('button').click();
    await page.getByRole('button', { name: 'Use this version' }).click();
    await quiet(page);
    is('using it puts it on the board', (await ids(page)) === was);
    is('and still saves nothing', !(await get()).board.widgets.some((w) => w.id === 'changes'));
    await undo(page).click();
    await quiet(page);
    is('which one undo takes back', (await ids(page)) === now);
    await page.locator('.board-turn button').nth(1).click();
    await quiet(page);
    await page.locator('.board-bar .board-save').click();
    await atRest(page);
    is('Save keeps it', (await get()).board.widgets.some((w) => w.id === 'changes'));
  },

  // From the board at rest, in three actions: Edit, the change, Save.
  async beside(open) {
    const page = await open(1440, 900);
    const was = JSON.stringify((await get()).board);
    await quick(page, 'upcoming');
    is('the board stays at rest', !(await page.locator('.is-arranging').count()));
    is('the settings have focus', await editor(page).evaluate((e) => e === document.activeElement), await focused(page));
    is('and a name', (await editor(page).getAttribute('aria-label'))?.startsWith('Edit '));
    const [e, c] = [await box(page, '.editor'), await box(page, '#w-upcoming .cell-inner')];
    is('they lie clear of the card', e.x >= c.right - 1 || e.right <= c.x + 1 || e.y >= c.bottom - 1, JSON.stringify([e, c]));
    is('no taller than what is in them', await page.locator('.editor-body').evaluate((b) => b.clientHeight - b.scrollHeight < 1 && b.lastElementChild.getBoundingClientRect().bottom > b.getBoundingClientRect().bottom - 40));
    is('and inside the window', e.x >= 0 && e.right <= 1440 && e.bottom <= 900, JSON.stringify(e));
    const rows = () => page.locator('#w-upcoming .cell-body li').count();
    const long = await rows();
    await editor(page).locator('.stepper input').fill('3');
    await quiet(page);
    is('the card follows', (await rows()) < long, `${long} | ${await rows()}`);
    is('nothing is saved yet', JSON.stringify((await get()).board) === was);
    await editor(page).getByRole('button', { name: 'Save', exact: true }).click();
    await editor(page).waitFor({ state: 'detached' });
    is('three actions change it and save it', !!(await saved('upcoming')).config?.limit, JSON.stringify(await saved('upcoming')));
    await page.waitForTimeout(120);
    is('focus goes back to what opened it', /^BUTTON Edit /.test(await focused(page)), await focused(page));

    // Canceled: as it was.
    const before = JSON.stringify((await get()).board);
    await quick(page, 'now');
    await editor(page).getByLabel('Name', { exact: true }).fill('Elsewhere');
    is('the name shows on the card', /Elsewhere/.test(await page.locator('#w-now .section-head').first().textContent()));
    await editor(page).getByRole('button', { name: 'Cancel', exact: true }).click();
    await quiet(page);
    is('Cancel drops it', !/Elsewhere/.test(await page.locator('#w-now').textContent()) && JSON.stringify((await get()).board) === before);
  },

  async keys(open) {
    const page = await open(1440, 900);
    await page.locator('#w-now .cell-edit').focus();
    await quiet(page);
    is('Edit shows when the keyboard reaches it', await page.locator('#w-now .cell-edit').evaluate((b) => +getComputedStyle(b).opacity > 0.9));
    await page.keyboard.press('Enter');
    await editor(page).waitFor();
    await quiet(page);
    await page.keyboard.press('Tab');
    is('Tab goes into the settings', await editor(page).evaluate((e) => e.contains(document.activeElement)));
    is('the page behind is not cut off', !(await page.locator('main [inert], main[inert]').filter({ has: page.locator('.board') }).count()));
    await page.keyboard.press('Escape');
    await editor(page).waitFor({ state: 'detached' });
    await page.waitForTimeout(120);
    is('Escape closes them, back on Edit', /^BUTTON Edit /.test(await focused(page)), await focused(page));
    await page.keyboard.press('Enter');
    await editor(page).waitFor();
    await editor(page).getByLabel('Name', { exact: true }).fill('Typed');
    await page.keyboard.press('Escape');
    const asks = page.getByRole('alertdialog', { name: 'Leave without saving?' });
    await asks.waitFor();
    is('Escape over a change asks first', await asks.isVisible());
    await asks.getByRole('button', { name: 'Keep editing' }).click();
    is('and what was typed is there', (await editor(page).getByLabel('Name', { exact: true }).inputValue()) === 'Typed');
    // While arranging: Done, and one undo for the whole name.
    await page.reload();
    await page.locator('.board > .cell').first().waitFor();
    await page.waitForTimeout(700);
    const drop = page.locator('.board-waiting');
    is('a change opened from rest is offered back too', await drop.count());
    await drop.getByRole('button', { name: 'Go on with them' }).click();
    await quiet(page);
    await page.locator('#w-now .cell-settings').focus();
    await page.keyboard.press('Enter');
    await editor(page).waitFor();
    const name = editor(page).getByLabel('Name', { exact: true });
    const old = await name.inputValue();
    await name.press('End');
    await page.keyboard.type(' twice', { delay: 20 });
    await editor(page).getByRole('button', { name: 'Done' }).click();
    await page.waitForTimeout(120);
    is('Done goes back to the card', /^BUTTON Edit /.test(await focused(page)), await focused(page));
    await undo(page).click();
    await quiet(page);
    await page.locator('#w-now .cell-settings').focus();
    await page.keyboard.press('Enter');
    is('a name typed is one undo', (await editor(page).getByLabel('Name', { exact: true }).inputValue()) === old);
  },

  // A card removed with its settings open: Undo brings the card, not the settings.
  async gone(open) {
    const page = await open(1440, 900);
    await arrange(page);
    await key(page, '#w-now .cell-settings');
    await editor(page).waitFor();
    await page.locator('#w-now .cell-remove').focus();
    await page.keyboard.press('Enter');
    await quiet(page);
    is('the settings go with the card', !(await editor(page).count()));
    await undo(page).click();
    await quiet(page);
    is('Undo brings back the card alone', (await ids(page)).includes('now') && !(await editor(page).count()));
  },

  // On a phone: Arrange, the card, the change, Save.
  async phone(open) {
    const page = await open(402, 874, true);
    await arrange(page, true);
    await page.locator('#w-upcoming').scrollIntoViewIfNeeded();
    await page.locator('#w-upcoming .cell-settings').tap();
    await editor(page).waitFor();
    await page.waitForTimeout(700);
    const e = await box(page, '.editor');
    is('a sheet across the bottom', e.x <= 0.5 && e.w >= 401 && Math.abs(e.bottom - 874) < 1.5, JSON.stringify(e));
    const c = await box(page, '#w-upcoming .cell-body');
    is('the card stays in sight above it', c.y < e.y - 80 && c.bottom > 60, JSON.stringify([c, e]));
    is('no keyboard opens by itself', !(await page.evaluate(() => /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))));
    const thin = await editor(page).evaluate((el) => [...el.querySelectorAll('.drawer-head button, .stepper button, summary, select, .editor-foot button')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 43).map((b) => `${Math.round(b.getBoundingClientRect().height)} ${b.textContent.slice(0, 20)}`).join());
    is('every button is as tall as a finger', !thin, thin);
    await editor(page).locator('.stepper button').first().tap();
    await editor(page).getByRole('button', { name: 'Save', exact: true }).tap();
    await atRest(page);
    is('four actions change it and save it', !!(await saved('upcoming')).config?.limit);
    is('nothing runs off the side', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  },

  // A tablet: names over the cards, and settings that leave the card in sight.
  async tablet(open) {
    const page = await open(820, 1180, true);
    await arrange(page, true);
    const cut = await page.evaluate(() => [...document.querySelectorAll('.cell-name')].filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.textContent).join());
    is('every card says its whole name', !cut, cut);
    const over = await page.evaluate(() => {
      const cells = [...document.querySelectorAll('.board > .cell')].map((c) => ({ id: c.id, r: c.getBoundingClientRect() }));
      return cells.flatMap((a, i) => cells.slice(i + 1).filter((b) => a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1).map((b) => `${a.id} ${b.id}`)).join();
    });
    is('no card lies over another', !over, over);
    await page.locator('#w-upcoming').scrollIntoViewIfNeeded();
    await page.locator('#w-upcoming .cell-settings').tap();
    await editor(page).waitFor();
    await page.waitForTimeout(700);
    const [e, c] = [await box(page, '.editor'), await box(page, '#w-upcoming .cell-body')];
    is('the settings lie clear of the card', e.x >= c.right - 1 || e.right <= c.x + 1 || e.y >= c.y + 160, JSON.stringify([e, c]));
    is('and inside the window', e.x >= 0 && e.right <= 821 && e.y >= 0 && e.bottom <= 1181, JSON.stringify(e));
  },

  async gallery(open) {
    const page = await open(1440, 900);
    const was = (await ids(page)).split(',');
    await page.locator('.board-foot').getByRole('button', { name: 'Add widget' }).click();
    const card = (name) => page.locator('.gallery-card button').filter({ has: page.locator('strong', { hasText: new RegExp(`^\\s*${name}\\s*$`) }) }).first();
    await page.getByLabel('Search widgets').fill('notes');
    await quiet(page);
    await card('Notes').click();
    const sizes = page.locator('.size-card');
    await sizes.first().waitFor();
    await quiet(page);
    is('there is a way back and a way out', (await page.locator('.gallery').getByRole('button', { name: 'All widgets' }).count()) && (await page.locator('.gallery').getByRole('button', { name: 'Cancel', exact: true }).count()));
    is('each size has a picture', (await sizes.count()) > 1 && (await sizes.locator('.section, .cell-body, [class*=preview]').count()) >= (await sizes.count()), await sizes.count());
    is('and its own button', (await sizes.locator('button.size-add').count()) === (await sizes.count()));
    // By its button: onto the board, with its settings beside it, unsaved.
    await sizes.first().locator('button.size-add').click();
    await editor(page).waitFor();
    await quiet(page);
    const added = (await ids(page)).split(',').filter((x) => !was.includes(x));
    is('the button puts it on the board', added.length === 1, added.join());
    is('nothing is saved until Save', !(await saved(added[0])));
    await page.keyboard.press('Escape');
    if (await page.getByRole('button', { name: 'Leave without saving' }).count()) await page.getByRole('button', { name: 'Leave without saving' }).click();
    await quiet(page);
    is('Escape takes it back', (await ids(page)) === was.join(), await ids(page));

    // By hand.
    await page.evaluate(() => scrollTo(0, 0));
    await arrange(page);
    await page.locator('.board-add').click();
    await page.getByLabel('Search widgets').fill('notes');
    await quiet(page);
    await card('Notes').click();
    await sizes.first().waitFor();
    await quiet(page);
    const s = await box(page, '.size-card');
    await page.mouse.move(s.x + 60, s.y + 40);
    await page.mouse.down();
    await page.mouse.move(s.x + 80, s.y + 50, { steps: 3 });
    await page.waitForTimeout(150);
    is('the gallery makes way', await page.locator('.is-carrying').evaluate((e) => +getComputedStyle(e).opacity < 0.05));
    is('and a card is in hand', (await page.locator('.is-dragging').count()) === 1);
    const target = await box(page, '#w-now');
    await page.mouse.move(target.x + 120, target.y + 60, { steps: 10 });
    await quiet(page);
    const slot = await box(page, '.is-dragging');
    const hand = await box(page, '.is-dragging > .cell-inner');
    is('a space opens near the pointer', Math.abs(slot.x - target.x) < 40 && slot.y < target.bottom, JSON.stringify([slot, target]));
    is('the card is under the pointer', hand.x < target.x + 121 && hand.right > target.x + 119, JSON.stringify(hand));
    await page.mouse.up();
    await quiet(page);
    is('it lands on the board', (await ids(page)).split(',').length === was.length + 1);
    is('with the gallery gone', !(await page.locator('.gallery').count()));
    await undo(page).click();
    await quiet(page);
    is('one undo takes it back', (await ids(page)) === was.join(), await ids(page));

    // Given up halfway: the gallery is where it was.
    await page.locator('.board-add').click();
    await page.getByLabel('Search widgets').fill('notes');
    await quiet(page);
    const g = await box(page, '.gallery-card button');
    await page.mouse.move(g.x + 60, g.y + 40);
    await page.mouse.down();
    await page.mouse.move(g.x + 90, g.y + 60, { steps: 4 });
    await page.waitForTimeout(150);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await quiet(page);
    is('Escape leaves the board alone', (await ids(page)) === was.join());
    is('and brings the gallery back', await page.locator('.gallery').first().isVisible());
  },

  // Let go of before it was really moving: the gallery is back, and the page still answers.
  async letgo(open) {
    const picture = async (page) => {
      await page.getByLabel('Search widgets').fill('notes');
      await quiet(page);
      await page.locator('.gallery-card button').filter({ has: page.locator('strong', { hasText: /^\s*Notes\s*$/ }) }).first().click();
      await page.locator('.size-card').first().waitFor();
      await quiet(page);
      return box(page, '.size-card');
    };
    const answers = async (page, how, was) => {
      await quiet(page);
      is(`${how}: nothing is left in hand`, !(await page.locator('.is-carrying, .is-dragging').count()));
      is(`${how}: no card was added`, (await ids(page)) === was, await ids(page));
      is(`${how}: the gallery is in sight`, await page.locator('.gallery').first().evaluate((e) => { let o = 1; for (let n = e; n; n = n.parentElement) o *= +getComputedStyle(n).opacity; return o > 0.9; }));
      await page.locator('.gallery').getByRole('button', { name: 'Cancel', exact: true }).click({ timeout: 2_000 }).catch(() => {});
      await quiet(page);
      await key(page, '#w-upcoming .cell-remove');
      await quiet(page);
      is(`${how}: the page answers`, !(await ids(page)).includes('upcoming'));
      await undo(page).click({ timeout: 2_000 }).catch(() => {});
      await quiet(page);
      is(`${how}: and Undo works`, (await ids(page)) === was, await ids(page));
    };
    for (const far of [6, 8]) {
      const page = await open(1440, 900);
      const was = await ids(page);
      await arrange(page);
      await page.locator('.board-add').click();
      const s = await picture(page);
      await page.mouse.move(s.x + 60, s.y + 40);
      await page.mouse.down();
      await page.mouse.move(s.x + 60 + far, s.y + 40, { steps: far === 8 ? 2 : 1 });
      await page.mouse.up();
      await answers(page, `mouse, ${far} px`, was);
    }
    // A held finger can only be sent as the browser's own touch in Chrome.
    if (engine === 'webkit') return;
    const page = await open(820, 1180, true);
    const was = await ids(page);
    await arrange(page, true);
    await page.locator('.board-add').click();
    const s = await picture(page);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
    await touch('touchStart', { x: s.x + 60, y: s.y + 40 });
    await page.waitForTimeout(700);
    is('a finger held has the card', await page.locator('.is-carrying').count());
    await touch('touchEnd');
    await answers(page, 'finger', was);
  },

  // The board is deleted on another device while it is being arranged: the changes are offered there and then.
  async deleted(open) {
    const made = await (await fetch(`${server.base}/api/boards`, { method: 'POST', headers: send, body: JSON.stringify({ ...first, name: 'Cabin' }) })).json();
    if (!made.id) throw new Error(`No board: ${JSON.stringify(made).slice(0, 120)}`);
    const page = await open(1440, 900);
    await page.goto(`${server.base}/b/${made.id}`);
    await page.locator('.board > .cell').first().waitFor();
    await page.waitForTimeout(900);
    await arrange(page);
    await key(page, '#w-upcoming .cell-remove');
    await quiet(page);
    await key(page, '#w-now .cell-settings');
    await editor(page).getByLabel('Name', { exact: true }).fill('Playing');
    await fetch(`${server.base}/api/boards/${made.id}`, { method: 'DELETE', headers: send });
    await page.getByText('That board was deleted.').waitFor();
    await quiet(page);
    const waiting = page.locator('.board-waiting');
    is('what was changed is offered at once', /Removed/.test(await waiting.textContent({ timeout: 1_500 }).catch(() => '')));
    await page.locator('.topbar').getByRole('link', { name: 'Server', exact: true }).click();
    const asks = page.getByRole('alertdialog', { name: 'Leave without saving?' });
    is('leaving asks first', await asks.waitFor({ timeout: 2_000 }).then(() => true, () => false));
    await asks.getByRole('button', { name: 'Keep editing' }).click({ timeout: 2_000 });
    await waiting.getByRole('button', { name: 'Keep them as a new board' }).click();
    await page.locator('.board > .cell').first().waitFor();
    await quiet(page);
    is('kept as a new board', !(await ids(page)).includes('upcoming') && /Playing/.test(await page.locator('#w-now').textContent()), await ids(page));
    is('and nothing is left waiting', !(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('pb-draft:')).join())));
    await fetch(`${server.base}/api/boards/${page.url().split('/b/')[1]}`, { method: 'DELETE', headers: send });
  },

  // Changed while the save was on its way: the save counts, and so does the change.
  async slow(open) {
    const page = await open(1440, 900);
    let hold = 1_500;
    await page.route(/\/api\/boards\/home(\?|$)/, async (r) => {
      if (r.request().method() === 'PUT') await new Promise((ok) => setTimeout(ok, hold));
      await r.continue().catch(() => {});
    });
    await arrange(page);
    await key(page, '#w-upcoming .cell-remove');
    await key(page, '#w-now .cell-settings');
    await editor(page).waitFor();
    await page.locator('.board-bar .board-save').click();
    await page.waitForTimeout(200);
    await editor(page).getByLabel('Name', { exact: true }).fill('Late');
    await page.waitForTimeout(2_000);
    const now = (await get()).board.widgets;
    is('what was sent is saved', !now.some((w) => w.id === 'upcoming') && !now.some((w) => w.config?.title === 'Late'));
    is('Arrange stays open', await page.locator('.is-arranging').count());
    is('with the later change on the card', /Late/.test(await page.locator('#w-now .section-head').first().textContent()));
    is('and says so', await page.getByText('Saved, without what you changed since.').count());
    hold = 0;
    await page.locator('.board-bar .board-save').click();
    await atRest(page).catch(() => {});
    is('Save again keeps it, and asks nothing', (await saved('now')).config?.title === 'Late' && !(await page.getByRole('alertdialog').count()), JSON.stringify(await saved('now')));
    // The same from a card's own settings, with the board at rest.
    await quiet(page);
    hold = 1_500;
    await quick(page, 'feeds');
    const name = editor(page).getByLabel('Name', { exact: true });
    await name.fill('One');
    await editor(page).getByRole('button', { name: 'Save', exact: true }).click();
    await page.waitForTimeout(200);
    await name.fill('Two');
    await page.waitForTimeout(2_000);
    is('from a card at rest: the first is saved', (await saved('feeds')).config?.title === 'One', JSON.stringify(await saved('feeds')));
    is('and the second still there to save', (await editor(page).count()) === 1 && (await name.inputValue()) === 'Two');
    // Typed the moment the save comes back, before the page has drawn again: kept, or the field is gone already.
    for (const from of ['Arrange', 'a card at rest']) {
      await put(first);
      await page.goto('about:blank');
      await page.goto(server.base);
      await page.locator('#w-now').waitFor();
      await quiet(page);
      hold = 0;
      if (from === 'Arrange') {
        await arrange(page);
        await key(page, '#w-upcoming .cell-remove');
        await key(page, '#w-now .cell-settings');
        await editor(page).waitFor();
      } else {
        await quick(page, 'now');
        await editor(page).getByLabel('Name', { exact: true }).fill('One');
      }
      const typed = await page.evaluate(async (from) => {
        const field = [...document.querySelectorAll('.editor label')].find((l) => l.querySelector('span')?.textContent === 'Name').querySelector('input');
        const real = window.fetch;
        const type = () => {
          if (!field.isConnected) return 'too late';
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, 'Late');
          field.dispatchEvent(new Event('input', { bubbles: true }));
          return 'typed';
        };
        const done = new Promise((ok) => {
          window.fetch = async (at, init) => {
            const res = await real(at, init);
            if (init?.method !== 'PUT') return res;
            window.fetch = real;
            for (const read of ['json', 'text']) {
              const was = res[read].bind(res);
              res[read] = async () => {
                const v = await was();
                // In line ahead of the redraw this answer sets off.
                const line = new MessageChannel();
                line.port1.onmessage = () => ok(type());
                line.port2.postMessage(0);
                return v;
              };
            }
            return res;
          };
        });
        const root = from === 'Arrange' ? '.board-bar' : '.editor';
        [...document.querySelectorAll(`${root} button`)].find((b) => b.textContent.trim() === 'Save').click();
        const how = await done;
        await new Promise((ok) => setTimeout(ok, 600));
        return how === 'too late' ? how : /Late/.test(document.querySelector('#w-now .section-head').textContent) ? 'kept' : 'lost';
      }, from);
      is(`typed as the save comes back, from ${from}`, typed !== 'lost', typed);
    }
  },

  // An entry that would be dropped stops Save, and says which it is.
  async entries(open) {
    await put({ ...first, widgets: [{ id: 'countdown-1', type: 'countdown', size: 's', config: { events: 'Vacation=2027-03-14' } }, { id: 'frame-1', type: 'frame', size: 's' }, ...first.widgets] });
    const page = await open(1440, 900);
    await arrange(page);
    const before = JSON.stringify((await get()).board);
    await key(page, '#w-countdown-1 .cell-settings');
    await editor(page).getByLabel('Days to count to').fill('Vacation=2027-03-14\nTrip=2027-3-5\nMom=June 21');
    await editor(page).getByRole('button', { name: 'Done' }).click();
    await page.locator('.board-bar .board-save').click();
    await quiet(page);
    is('Save stops', JSON.stringify((await get()).board) === before);
    const said = await editor(page).textContent({ timeout: 1_500 }).catch(() => '');
    is('and names each at the field', /"Trip=2027-3-5", "Mom=June 21"/.test(said) && !/"Vacation/.test(said), said.slice(0, 300));
    is('where the cursor is', /TEXTAREA/.test(await focused(page)), await focused(page));
    await editor(page).getByLabel('Days to count to').fill('Vacation=2027-03-14', { timeout: 1_500 }).catch(() => {});
    await editor(page).getByRole('button', { name: 'Done' }).click({ timeout: 1_500 }).catch(() => {});
    await key(page, '#w-frame-1 .cell-settings');
    await editor(page).getByLabel('Address').fill('grafana.example.com', { timeout: 1_500 }).catch(() => {});
    await page.locator('.board-bar .board-save').click({ timeout: 1_500 }).catch(() => {});
    await quiet(page);
    is('so does an address that can’t be used', (await page.locator('.is-arranging').count()) && (await editor(page).locator('[aria-invalid]').count()));
  },

  // From Jump to, with that board already open.
  async jump(open) {
    const page = await open(1440, 900);
    const was = await ids(page);
    const jump = async (words) => {
      await page.keyboard.press('Control+k');
      await page.locator('.palette input, [role=combobox]').first().waitFor();
      await page.keyboard.type(words);
      await page.waitForTimeout(300);
      await page.keyboard.press('Enter');
      await quiet(page);
    };
    await jump('add widget: notes');
    is('Add widget opens on that widget', (await page.locator('.gallery').count()) && (await page.getByLabel('Search widgets').inputValue().catch(() => '')) === 'Notes');
    is('and the address is clean', !/arrange|add=/.test(page.url()), page.url());
    if (await page.locator('.gallery').count()) await page.keyboard.press('Escape');
    await quiet(page);
    // Again while arranging: what was changed stays.
    if (!(await page.locator('.is-arranging').count())) await arrange(page);
    await key(page, '#w-upcoming .cell-remove');
    await quiet(page);
    await jump('add widget: clocks');
    is('it works twice, over changes', (await page.getByLabel('Search widgets').inputValue().catch(() => '')) === 'Clocks' && !(await ids(page)).includes('upcoming') && was.includes('upcoming'));
    is('and leaves no address behind', !/arrange|add=/.test(page.url()), page.url());
  },

  // Two of three columns: a card's column without dragging, kept for this width only.
  async column(open) {
    const page = await open(820, 1180, true);
    const before = (await get()).board;
    await arrange(page, true);
    await page.locator('#w-feeds .cell-settings').tap();
    await editor(page).waitFor();
    await editor(page).locator('summary').filter({ hasText: 'More' }).tap({ timeout: 1_500 }).catch(() => {});
    const pickCol = editor(page).getByRole('combobox', { name: /^Column/ });
    is('Column is there', await pickCol.isVisible());
    const x = () => page.locator('#w-feeds').evaluate((c) => c.offsetLeft);
    const at = await x();
    const old = await pickCol.inputValue({ timeout: 1_500 }).catch(() => '');
    is('and says where the card is', old === (at > 100 ? '2' : '1'), `${old} at ${at}`);
    await pickCol.selectOption(old === '2' ? '1' : '2', { timeout: 1_500 }).catch(() => {});
    await quiet(page);
    const now = await x();
    is('picking the other moves it', Math.abs(now - at) > 100, `${at} ${now}`);
    await editor(page).getByRole('button', { name: 'Save', exact: true }).or(page.locator('.board-bar .board-save')).first().tap();
    await atRest(page);
    const after = (await get()).board;
    is('the wide layout is as it was', JSON.stringify(after.widgets) === JSON.stringify(before.widgets));
    is('this width has its own', after.narrow?.[2]?.find((s) => s.id === 'feeds')?.column === (old === '2' ? 1 : 2), JSON.stringify(after.narrow));
    await page.reload();
    await page.locator('.board > .cell').first().waitFor();
    await page.waitForTimeout(900);
    is('and keeps it', Math.abs((await x()) - now) < 2, `${now} ${await x()}`);
  },

  async clocks(open) {
    await put({ ...first, widgets: [{ id: 'clocks-1', type: 'clocks', size: 'm', config: { zones: 'Home=America/Chicago' } }, ...first.widgets] });
    const page = await open(1440, 900);
    const out = [];
    page.on('request', (r) => new URL(r.url()).origin !== new URL(server.base).origin && /^http/.test(r.url()) && out.push(r.url()));
    await quick(page, 'clocks-1');
    const find = editor(page).getByRole('combobox');
    const places = () => page.locator('#w-clocks-1 .clock-place').allInnerTexts();
    await find.fill('dallas');
    is('a city is found by name', /Dallas/.test(await page.getByRole('option').first().textContent()));
    await page.keyboard.press('Enter');
    await quiet(page);
    is('Enter adds it, and the card has it', (await places()).join() === 'Home,Dallas', (await places()).join());
    is('ready for the next', await find.evaluate((e) => e === document.activeElement && e.value === ''));
    await find.fill('japan');
    await page.getByRole('option').first().click();
    await find.fill('zzzz');
    is('nothing found says so', await editor(page).getByText('No city by that name.').count());
    await page.keyboard.press('Escape');
    is('Escape clears the search, not the settings', (await find.inputValue()) === '' && (await editor(page).count()) === 1);
    await quiet(page);
    is('a country finds its city', (await places()).join() === 'Home,Dallas,Tokyo', (await places()).join());
    // Named, moved by hand and by key, removed.
    const row = (i) => editor(page).locator('.clock-rows > li').nth(i);
    await row(1).getByRole('button', { name: /^Edit/ }).click();
    await row(1).getByLabel('Name').fill('Mom');
    await quiet(page);
    is('a name shows on the card', (await places()).join() === 'Home,Mom,Tokyo', (await places()).join());
    await row(1).getByRole('button', { name: /^Edit/ }).click();
    const g = await row(2).locator('.clock-grip').boundingBox();
    const top = await row(0).boundingBox();
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    await page.mouse.down();
    await page.mouse.move(g.x + g.width / 2, g.y - 10, { steps: 4 });
    await page.mouse.move(g.x + g.width / 2, top.y + 4, { steps: 8 });
    await page.waitForTimeout(100);
    await page.mouse.up();
    await quiet(page);
    is('dragging changes the order', (await places()).join() === 'Tokyo,Home,Mom', (await places()).join());
    await row(0).locator('.clock-grip').focus();
    await page.keyboard.press('ArrowDown');
    await quiet(page);
    is('so does an arrow key', (await places()).join() === 'Home,Tokyo,Mom', (await places()).join());
    is('and focus stays on the grip', /Move Tokyo/.test(await focused(page)), await focused(page));
    await row(0).getByRole('button', { name: /^Edit/ }).click();
    await row(0).getByRole('button', { name: 'Remove Home' }).click();
    await quiet(page);
    is('Remove takes one out', (await places()).join() === 'Tokyo,Mom');
    is('focus goes to the search', await find.evaluate((e) => e === document.activeElement), await focused(page));
    await editor(page).getByText('Edit as text').click();
    is('the lines are what they always were', (await editor(page).locator('textarea').inputValue()) === 'Asia/Tokyo\nMom=America/Chicago', await editor(page).locator('textarea').inputValue());
    await editor(page).getByRole('button', { name: 'Save', exact: true }).click();
    await editor(page).waitFor({ state: 'detached' });
    is('saved as lines', (await saved('clocks-1')).config.zones === 'Asia/Tokyo\nMom=America/Chicago', JSON.stringify(await saved('clocks-1')));
    is('and nobody else was asked', !out.length, out.join());
  },

  // A board's own look, live, undone in one step, and over this browser's own only there.
  async look(open) {
    const page = await open(1440, 900);
    const html = () => page.evaluate(() => { const h = document.documentElement; const s = getComputedStyle(h); return { theme: h.dataset.theme, density: h.dataset.density, play: h.dataset.play, face: s.getPropertyValue('--f-display'), first: document.querySelector('.home-header')?.firstElementChild?.className ?? '' }; });
    const was = await html();
    await arrange(page);
    await more(page);
    await page.locator('#board-tools').getByRole('button', { name: 'Look', exact: true }).click();
    const tray = page.getByRole('dialog', { name: "This board's look" });
    await tray.waitFor();
    await quiet(page);
    const t = await box(page, '.look-tray');
    is('every choice in it is in sight', await page.locator('.look-tray .editor-body').evaluate((e) => e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1), await page.locator('.look-tray .editor-body').evaluate((e) => `${e.scrollHeight} in ${e.clientHeight}`));
    is('a low tray over the bar', t.h <= 304 && t.bottom <= (await box(page, '.board-bar')).y + 2, JSON.stringify(t));
    await tray.getByLabel('Theme', { exact: true }).selectOption({ index: 3 });
    await tray.getByLabel('Headings').selectOption('system');
    await tray.getByRole('group', { name: 'Density' }).getByRole('button', { name: 'Compact' }).click();
    await tray.getByRole('group', { name: 'Playback bars' }).getByRole('button', { name: was.play === 'gray' ? 'Muted color' : 'Grayscale' }).click();
    await tray.getByRole('group', { name: 'The header starts with' }).getByRole('button', { name: 'The day' }).click();
    await quiet(page);
    const now = await html();
    is('each shows at once', now.theme !== was.theme && now.density === 'compact' && now.play !== was.play && now.face !== was.face && /\bhs-day\b/.test(now.first), JSON.stringify([was, now]));
    await tray.getByRole('button', { name: 'Done' }).click();
    await page.waitForTimeout(150);
    is('focus goes back to More', /BUTTON More/.test(await focused(page)), await focused(page));
    await undo(page).click();
    await quiet(page);
    is('one undo, one choice', !/\bhs-day\b/.test((await html()).first) && (await html()).density === 'compact');
    await page.locator('.board-turn button').nth(1).click();
    await page.locator('.board-bar .board-save').click();
    await atRest(page);
    const kept = (await get()).board.look;
    is('it is saved with the board', kept.density === 'compact' && kept.lead === 'day' && kept.heading === 'system', JSON.stringify(kept));
    await page.reload();
    await page.locator('.board > .cell').first().waitFor();
    is('and there at the next visit', (await html()).density === 'compact' && /\bhs-day\b/.test((await html()).first));
    is("this browser's own is untouched", await page.evaluate(() => { const a = JSON.parse(localStorage.getItem('pb-appearance') ?? localStorage.getItem('patchboard.appearance') ?? '{}'); return !a.density || a.density === 'comfortable'; }));
    await page.goto(`${server.base}/server`);
    await page.waitForTimeout(600);
    const off = await html();
    is('other pages keep their own', off.theme === was.theme && off.density === was.density && off.face === was.face, JSON.stringify(off));
    const phone = await open(402, 874, true);
    is('a phone keeps its density', (await phone.evaluate(() => document.documentElement.dataset.density)) !== 'compact');
  },
};

let browser;
try {
  const ways = engine === 'webkit' ? [[webkit, {}]] : [[chromium, { channel: 'chrome' }], [chromium, { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' }], [chromium, {}]];
  for (const [kind, options] of ways) {
    try { browser = await kind.launch({ timeout: 30_000, ...options }); break; } catch {}
  }
  if (!browser) throw new Error('Install Chrome/Chromium or set CHROMIUM_PATH');
  for (const name of pick(args, '--only', Object.keys(PARTS), 'part')) {
    part = name;
    await put(first);
    const contexts = [];
    const open = async (width, height, touch = false) => {
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' });
      contexts.push(context);
      const page = await context.newPage();
      page.setDefaultTimeout(8_000);
      page.on('pageerror', (e) => /ResizeObserver loop/.test(e.message) || bad.push(`${name}: ${e.message}`));
      page.on('dialog', (d) => d.accept().catch(() => {}));
      await page.goto(server.base);
      await page.locator('.board > .cell').first().waitFor();
      await page.waitForTimeout(900);
      // Fit takes a step at a time: a card pressed before it is done can move from under the pointer.
      await page.locator('.board[data-settled], .board:not([data-fit])').first().waitFor({ timeout: 5_000 }).catch(() => {});
      return page;
    };
    let late;
    const [ok, wrong] = [passed, bad.length];
    try {
      await Promise.race([PARTS[name](open), new Promise((_, no) => (late = setTimeout(() => no(new Error(`took more than ${ONE_MS / 1000} seconds`)), ONE_MS)))]);
    } catch (e) {
      bad.push(`${name}: ${e.message.split('\n').slice(0, 3).join(' ')} ${/check-editor\.mjs:\d+/.exec(e.stack ?? '')?.[0] ?? ''}`);
    } finally {
      clearTimeout(late);
      await Promise.race([Promise.all(contexts.map((c) => c.close().catch(() => {}))), new Promise((r) => setTimeout(r, 5_000).unref())]);
    }
    console.log(`  ${name}: ${passed - ok} passed${bad.length > wrong ? `, ${bad.length - wrong} failed` : ''}`);
  }
} finally {
  await Promise.race([browser?.close().catch(() => {}), new Promise((r) => setTimeout(r, 5_000).unref())]);
  await server.stop();
}
for (const b of bad) console.log(`FAIL ${b}`);
console.log(bad.length ? `${bad.length} failed, ${passed} passed` : `Changing a board holds: ${passed} checks.`);
process.exitCode = bad.length ? 1 : 0;
