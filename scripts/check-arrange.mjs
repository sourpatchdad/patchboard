// Arranging a board by hand: a card follows the pointer into its open slot and
// the others glide, one drag or resize is one step to undo, Escape and a second
// finger give it back, a hold opens Arrange with that card in hand, and a small
// phone arranges names. What is saved is what was on screen. Editing on a small
// screen leaves the wide layout alone, turning a tablet moves nothing, and a
// crowded board keeps up with the hand. On the demo.
//
//   npm run build && node scripts/check-arrange.mjs
//   --only=drag,resize         some of the parts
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
const first = (await (await fetch(api)).json()).board;

const put = async (board) => {
  const r = await fetch(api, { method: 'PUT', headers: send, body: JSON.stringify(board) });
  if (!r.ok) throw new Error(`The board didn't save: ${r.status} ${(await r.text()).slice(0, 120)}`);
};

/** Every card in its column, top to bottom, with its width. */
const order = (page) => page.evaluate(() => [...document.querySelectorAll('.board > .cell')].map((c) => ({ id: c.dataset.lift, x: c.offsetLeft, y: c.offsetTop, w: c.offsetWidth })).sort((a, b) => a.x - b.x || a.y - b.y).map((c) => `${c.id}:${c.x}:${c.w}`).join(' '));
const box = (page, at) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, at);
/** Glides and settling take 240 ms. */
const quiet = (page) => page.waitForTimeout(450);
const undo = (page) => page.locator('.board-turn button').first();
const arranging = (page) => page.locator('.is-arranging').count();
const finger = (page, type, x, y, id = 5) =>
  page.evaluate(([type, x, y, id]) => (type === 'pointerdown' ? document.elementFromPoint(x, y) : window).dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: id, pointerType: 'touch', isPrimary: id === 5, buttons: 1, bubbles: true, cancelable: true })), [type, x, y, id]);
/** A place on a card that nothing in it answers: the bar's name while arranging. */
const bar = async (page, id) => {
  const b = await box(page, `#w-${id} .cell-name`);
  return [b.x + b.w / 2, b.y + b.h / 2];
};

const PARTS = {
  async drag(open) {
    const page = await open(1440, 900);
    const was = await order(page);
    const id = 'upcoming';
    await page.locator(`#w-${id}`).evaluate((e) => scrollBy({ top: e.getBoundingClientRect().top - 200, behavior: 'instant' }));
    await page.hover(`#w-${id} .section-head`);
    await page.waitForTimeout(250);
    is('the handle shows under a mouse', await page.locator(`#w-${id} .cell-grab`).evaluate((e) => +getComputedStyle(e).opacity > 0.9));
    const at = await box(page, `#w-${id} .cell-inner`);
    const g = await box(page, `#w-${id} .cell-grab`);
    const [gx, gy] = [g.x + g.w / 2, g.y + g.h / 2];
    await page.mouse.move(gx, gy);
    await page.mouse.down();
    await page.mouse.move(gx + 10, gy + 4);
    await page.mouse.move(gx + 40, gy + 10, { steps: 3 });
    await page.waitForTimeout(80);
    const a = await box(page, `#w-${id} .cell-inner`);
    is('dragging the handle opens Arrange', await arranging(page));
    is('the card follows the pointer', Math.abs(a.x - at.x - 40) < 3 && Math.abs(a.y - at.y - 10) < 45, JSON.stringify([at, a]));
    const now = await box(page, '#w-now .cell-inner');
    let glid = false;
    for (const s of [0.25, 0.5, 0.75, 1]) {
      await page.mouse.move(gx + (now.x + now.w / 2 - gx) * s, gy + (now.y + 30 - gy) * s, { steps: 2 });
      await page.waitForTimeout(30);
      glid ||= await page.evaluate(() => [...document.querySelectorAll('.board > .cell:not(.is-dragging)')].some((e) => e.getAnimations().length));
    }
    is('the others glide', glid);
    await quiet(page);
    // Halfway onto the card below, so the two overlap: what's drawn there is the one in hand.
    const under = await page.evaluate((id) => {
      const mine = document.querySelector(`#w-${id} > .cell-inner`);
      const next = [...document.querySelectorAll('.board > .cell:not(.is-dragging)')].map((c) => c.getBoundingClientRect()).find((r) => r.top > 150 && r.top < innerHeight - 200);
      return next && { x: next.left + 90, y: next.top + 30, z: getComputedStyle(mine).position };
    }, id);
    await page.mouse.move(under.x, under.y, { steps: 4 });
    const [top, where] = await page.evaluate((id) => {
      const mine = document.querySelector(`#w-${id} > .cell-inner`);
      const r = mine.getBoundingClientRect();
      document.body.classList.remove('is-lifting');
      mine.style.pointerEvents = 'auto';
      const seen = [];
      for (let y = Math.max(r.top + 12, 90); y < Math.min(r.bottom - 30, innerHeight - 120); y += 12) seen.push(mine.contains(document.elementFromPoint(r.left + r.width / 2, y)));
      mine.style.pointerEvents = '';
      document.body.classList.add('is-lifting');
      return [seen.length > 0 && seen.every(Boolean), getComputedStyle(mine).position];
    }, id);
    is('the card in hand is above the others and its slot', top && where !== 'static', where);
    await page.mouse.move(now.x + now.w / 2, now.y + 30, { steps: 4 });
    await quiet(page);
    await page.mouse.up();
    await quiet(page);
    const moved = await order(page);
    is('the board changed', moved !== was);
    is('the card is in its slot', await page.evaluate((id) => { const c = document.querySelector(`#w-${id}`); const [a, b] = [c.getBoundingClientRect(), c.firstElementChild.getBoundingClientRect()]; return Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1; }, id));
    await page.keyboard.press('Control+z');
    await quiet(page);
    is('one undo puts it back', (await order(page)) === was, `${await order(page)} | ${was}`);
    await page.keyboard.press('Control+Shift+z');
    await quiet(page);
    is('redo moves it again', (await order(page)) === moved);
    const f = await box(page, '#w-now .cell-body');
    await page.mouse.move(f.x + 60, f.y + f.h / 2);
    await page.mouse.down();
    await page.mouse.move(f.x + 300, f.y + 200, { steps: 8 });
    await page.keyboard.press('Escape');
    await quiet(page);
    is('Escape puts it back', (await order(page)) === moved, `${await order(page)} | ${moved}`);
    is('Escape stays in Arrange', await arranging(page));
    await page.mouse.up();
    await page.mouse.move(f.x + 60, f.y + f.h / 2);
    await page.mouse.down();
    await page.mouse.move(f.x + 200, f.y + 90, { steps: 4 });
    await page.evaluate(() => dispatchEvent(new PointerEvent('pointermove', { clientX: 300, clientY: 300, pointerId: 1, pointerType: 'mouse', buttons: 0 })));
    await quiet(page);
    is('a lost release never sticks', !(await page.locator('.is-dragging').count()));
    await page.mouse.up();
    await page.locator('.board-bar .board-save').click();
    await page.locator('.is-arranging').waitFor({ state: 'detached' });
    await page.waitForTimeout(200);
    is('focus returns to Arrange', await page.evaluate(() => document.activeElement.getAttribute('aria-label') === 'Arrange board'), await page.evaluate(() => document.activeElement.outerHTML.slice(0, 90)));
    await page.reload();
    await page.locator('.board > .cell').first().waitFor();
    await page.waitForTimeout(900);
    is('it was saved', (await order(page)) === moved, `${await order(page)} | ${moved}`);
    const { board } = await (await fetch(api)).json();
    is('nothing of the arranging is saved with it', !('sides' in board));
  },

  // Set down, a card makes the others move once, and the board is fitted to the window again. Also after the
  // strip over the board has gone, which starts Fit over while two lists are lined up with each other.
  async settle(open) {
    const page = await open(1440, 1000);
    const end = () => page.evaluate(() => Math.round(document.querySelector('.board').getBoundingClientRect().bottom + scrollY - innerHeight));
    for (const at of ['a drop', 'a drop after unsaved changes were offered']) {
      await page.getByRole('button', { name: 'Arrange board' }).click();
      await page.waitForTimeout(800);
      const [f, t] = [await box(page, '#w-feeds .cell-body'), await box(page, '#w-now .cell-body')];
      await page.mouse.move(f.x + 60, f.y + 12);
      await page.mouse.down();
      await page.mouse.move(f.x + 80, f.y + 20, { steps: 3 });
      await page.mouse.move(t.x + 60, t.y + 20, { steps: 12 });
      await quiet(page);
      const held = await end();
      await page.evaluate(() => {
        const places = () => [...document.querySelectorAll('.board > .cell')].map((c) => `${c.dataset.lift} ${c.offsetLeft} ${c.offsetTop}`).sort().join();
        window.__moves = 0;
        addEventListener('pointerup', () => {
          let was = places();
          const look = () => {
            const now = places();
            if (now !== was) window.__moves++;
            was = now;
            requestAnimationFrame(look);
          };
          look();
        }, { once: true, capture: true });
      });
      await page.mouse.up();
      await page.waitForTimeout(1200);
      const [after, moves] = [await end(), await page.evaluate(() => window.__moves)];
      is(`${at}: the board is fitted again`, held > 150 && after < held - 100, `${held} past the window, then ${after}`);
      // Two frames in a row is one glide to the eye.
      is(`${at}: the others move once`, moves <= 2, `${moves} moves`);
      await page.keyboard.press('Escape');
      await page.reload();
      await page.locator('.board > .cell').first().waitFor();
      await page.waitForTimeout(1200);
      await page.evaluate(() => localStorage.clear());
    }
  },

  async resize(open) {
    const page = await open(1440, 900);
    await page.getByRole('button', { name: 'Arrange board' }).click();
    await quiet(page);
    const was = await order(page);
    const edge = '#w-weather .cell-resize';
    const id = (await page.locator(edge).count()) ? 'weather' : 'upcoming';
    const at = `#w-${id} .cell-resize`;
    await page.hover(`#w-${id}`);
    const r = await box(page, at);
    const unit = await page.evaluate(() => document.querySelector('.board').getBoundingClientRect().width / +document.querySelector('.board').dataset.cols);
    const way = r.x + unit < 1420 ? 1 : -1;
    const pull = async (by) => {
      await page.mouse.move(r.x + r.w / 2, r.y + r.h / 2);
      await page.mouse.down();
      await page.mouse.move(r.x + r.w / 2 + by, r.y + r.h / 2, { steps: 6 });
      await page.waitForTimeout(100);
    };
    await pull(way * unit * 0.4);
    const mid = await box(page, at);
    is('the edge follows the pointer', Math.abs(mid.x - r.x - way * unit * 0.4) < 14, JSON.stringify([r, mid]));
    await page.mouse.move(r.x + way * unit, r.y + r.h / 2, { steps: 4 });
    await page.mouse.up();
    await quiet(page);
    is('it was resized', (await order(page)) !== was);
    await undo(page).click();
    await quiet(page);
    is('one undo gives the width back', (await order(page)) === was);
    await pull(way * unit);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await quiet(page);
    is('Escape gives it up', (await order(page)) === was && !!(await arranging(page)));
    is('and leaves nothing to save', await page.locator('.board-bar').getByRole('button', { name: 'Cancel' }).count());
    await page.locator(at).focus();
    await page.keyboard.press(way > 0 ? 'ArrowRight' : 'ArrowLeft');
    await quiet(page);
    is('arrow keys resize', (await order(page)) !== was);
    is('and focus stays on the edge', await page.locator(at).evaluate((e) => e === document.activeElement));
    await page.keyboard.press('Control+y');
    is('redo with nothing to redo does nothing', await arranging(page));
  },

  async remove(open) {
    const page = await open(1440, 900);
    await page.getByRole('button', { name: 'Arrange board' }).click();
    await quiet(page);
    const was = await order(page);
    const count = () => page.locator('.board > .cell').count();
    const all = await count();
    for (const id of ['upcoming', 'changes']) {
      await page.hover(`#w-${id}`);
      await page.locator(`#w-${id} .cell-remove`).click();
      await page.waitForTimeout(150);
    }
    is('the bar says what went', /removed/.test(await page.locator('.board-bar-hint').textContent()));
    is('two are gone', (await count()) === all - 2);
    await undo(page).click();
    await quiet(page);
    is('two removals are two steps', (await count()) === all - 1);
    await undo(page).click();
    await quiet(page);
    is('both are back in place', (await order(page)) === was);
    await page.locator('.board-name').fill('Testing');
    await page.waitForTimeout(100);
    await undo(page).click();
    is('a name typed is one step', (await page.locator('.board-name').inputValue()) !== 'Testing');
    is('undo with nothing left keeps focus', await undo(page).evaluate((b) => b === document.activeElement || !b.matches(':focus-visible')));
  },

  async keys(open) {
    const page = await open(1440, 900);
    const was = await order(page);
    await page.locator('#w-now .cell-grab').focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    is('Enter on a handle lands on an arrow', /^Move (earlier|later)$/.test(await page.evaluate(() => (document.activeElement.closest('#w-now') ? document.activeElement.getAttribute('aria-label') : ''))));
    await page.keyboard.press('Enter');
    await quiet(page);
    is('which moves the card', (await order(page)) !== was);
  },

  async hold(open) {
    const page = await open(402, 874, true);
    await page.evaluate(() => scrollTo(0, 500));
    await page.waitForTimeout(250);
    const id = await page.evaluate(() => [...document.querySelectorAll('.board > .cell')].find((c) => c.getBoundingClientRect().top > 60 && c.getBoundingClientRect().top < 500).dataset.lift);
    const c = await box(page, `#w-${id} .cell-inner`);
    const [x, y] = [200, c.y + 30];
    await finger(page, 'pointerdown', x, y);
    await page.waitForTimeout(1000);
    const d = await box(page, `#w-${id}`);
    is('holding a card opens Arrange', await arranging(page));
    is('the card stays under the finger', Math.abs(d.y - c.y) < 5, `${c.y} to ${d.y}`);
    for (let i = 1; i < 12; i++) {
      await finger(page, 'pointermove', x, y - i * 6);
      await page.waitForTimeout(12);
    }
    const m = await box(page, `#w-${id} .cell-inner`);
    is('and follows it', Math.abs(m.y - d.y + 66) < 6, `${d.y} to ${m.y}`);
    await finger(page, 'pointerup', x, y - 66);
    await quiet(page);
    is('letting go sets it down', !(await page.locator('.is-dragging').count()));
  },

  async names(open) {
    const page = await open(320, 568, true);
    await page.getByRole('button', { name: 'Arrange board' }).tap();
    await quiet(page);
    is('a small phone starts with names', await page.locator('.arr-list').count());
    is('nothing runs off the side', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const names = () => page.locator('.arr-open span').allTextContents().then((l) => l.join());
    const was = await names();
    await page.locator('.arr-list').evaluate((e) => scrollBy(0, e.getBoundingClientRect().top - 80));
    const g = await page.locator('.arr-grip').evaluateAll((l) => l.map((e) => e.getBoundingClientRect()).map((r) => [r.x + r.width / 2, r.y + r.height / 2, r.width, r.height]));
    is('grips are a whole fingertip', g.every((r) => r[2] >= 43 && r[3] >= 43), JSON.stringify(g));
    const move = async (steps, by) => {
      await finger(page, 'pointerdown', g[0][0], g[0][1]);
      for (let i = 1; i < steps; i++) await finger(page, 'pointermove', g[0][0], g[0][1] + i * by);
    };
    await move(8, 18);
    await finger(page, 'pointerup', g[0][0], g[0][1] + 126);
    await quiet(page);
    is('a finger moves a name', (await names()) !== was);
    await undo(page).tap();
    await quiet(page);
    is('undo puts it back', (await names()) === was);
    await move(6, 22);
    await finger(page, 'pointerdown', 60, 120, 6);
    await quiet(page);
    is('a second finger gives it up', (await names()) === was, await names());
    await finger(page, 'pointerup', g[0][0], 300);
    await page.locator('.arr-grip').first().focus();
    await page.keyboard.press('ArrowDown');
    await quiet(page);
    is('an arrow key moves a name', (await names()) !== was);
    await page.getByRole('button', { name: 'Cards', exact: true }).tap();
    await quiet(page);
    is('Cards is one press away', await page.locator('.board').isVisible());
  },

  // Fewer columns than the board has. Opening Arrange moves no card to the other
  // side and shortens no list, and arranging here leaves the wide layout's columns alone.
  async tablet(open) {
    const rows = (page) => page.evaluate(() => [...document.querySelectorAll('.board > .cell')].map((c) => `${c.id} ${c.querySelectorAll('.cell-body li').length}`).join(', '));
    for (const [w, h] of [[820, 1180], [1180, 820]]) {
      await put(first);
      const page = await open(w, h, true);
      await page.waitForFunction(() => document.querySelector('.board').dataset.settled !== undefined || !document.querySelector('.board').dataset.fit);
      await page.waitForTimeout(500);
      const [was, long] = [await order(page), await rows(page)];
      await page.getByRole('button', { name: 'Arrange board' }).tap();
      await page.waitForTimeout(1200);
      is(`${w}: every card keeps its side`, (await order(page)) === was, `${was} | ${await order(page)}`);
      is(`${w}: every list keeps its length`, (await rows(page)) === long, `${long} | ${await rows(page)}`);
      const cards = await page.locator('.board > .cell').evaluateAll((l) => l.map((c) => c.dataset.lift));
      const over = await page.evaluate(() => [...document.querySelectorAll('.cell-tools')].filter((t) => t.getBoundingClientRect().bottom > t.parentElement.querySelector('.cell-body').getBoundingClientRect().top + 1).length);
      is(`${w}: controls stand clear of the card`, !over, over);
      const [x, y] = await bar(page, cards[0]);
      await finger(page, 'pointerdown', x, y);
      for (let i = 1; i <= 10; i++) await finger(page, 'pointermove', x + 2, y + i * 40);
      await page.waitForTimeout(100);
      await finger(page, 'pointerup', x, y + 400);
      await quiet(page);
      is(`${w}: a card moves by its bar`, (await order(page)) !== was);
      const before = (await (await fetch(api)).json()).board;
      await page.locator('.board-bar .board-save').tap();
      await page.locator('.is-arranging').waitFor({ state: 'detached' });
      const after = (await (await fetch(api)).json()).board;
      const missing = await page.evaluate((n) => +document.querySelector('.board').dataset.cols < n, before.columns ?? 3);
      if (missing) is(`${w}: the wide layout is untouched`, JSON.stringify(after.widgets) === JSON.stringify(before.widgets), JSON.stringify(after.widgets));
    }
  },

  // Across every column and past several cards in one go, with the slot following.
  async columns(open) {
    const page = await open(1440, 900);
    await page.getByRole('button', { name: 'Arrange board' }).click();
    await quiet(page);
    const f = await box(page, '#w-upcoming .cell-body');
    const xs = await page.evaluate(() => { const b = document.querySelector('.board').getBoundingClientRect(); return [0, 1, 2].map((c) => b.x + (b.width + 24) / 3 * c); });
    const [dx, dy] = [40, 60];
    await page.mouse.move(f.x + dx, f.y + dy);
    await page.mouse.down();
    const col = () => page.evaluate(() => { const c = document.querySelector('#w-upcoming'); return Math.round(c.offsetLeft / ((c.parentElement.offsetWidth + 24) / 3)); });
    for (const c of [1, 2, 1, 0]) {
      await page.mouse.move(xs[c] + dx, f.y + dy, { steps: 8 });
      await page.waitForTimeout(60);
      is(`the slot follows into column ${c + 1}`, (await col()) === c, await col());
    }
    // Held still, the board holds still.
    const still = await order(page);
    for (let i = 0; i < 8; i++) {
      await page.mouse.move(xs[0] + dx + (i % 2) * 3, f.y + dy + (i % 2) * 3);
      await page.waitForTimeout(25);
    }
    is('a hand that trembles moves nothing', (await order(page)) === still);
    // Up past the apps, then down past everything in one sweep.
    await page.mouse.move(xs[0] + dx, 90, { steps: 10 });
    await quiet(page);
    const top = await page.evaluate(() => [...document.querySelectorAll('.board > .cell')].sort((a, b) => a.offsetLeft - b.offsetLeft || a.offsetTop - b.offsetTop)[0].dataset.lift);
    is('it goes to the top past a wide card', top === 'upcoming', top);
    await page.mouse.up();
    await quiet(page);
    const slots = await page.evaluate(() => [...document.querySelectorAll('.board > .cell')].map((c) => c.getBoundingClientRect()).map((r) => [r.x, r.y, r.right, r.bottom]));
    is('no two cards overlap', slots.every((a, i) => slots.every((b, j) => i >= j || a[2] <= b[0] + 1 || b[2] <= a[0] + 1 || a[3] <= b[1] + 1 || b[3] <= a[1] + 1)));
  },

  // Near the top or the bar at the bottom the page scrolls, faster the nearer, and stops at once.
  async edges(open) {
    await put({ ...first, fit: undefined, widgets: [...first.widgets, ...['vitals', 'recent', 'inbox', 'books', 'storage'].map((type) => ({ id: type, type, size: 'm', span: 1 }))] });
    const page = await open(1440, 800);
    await page.getByRole('button', { name: 'Arrange board' }).click();
    await quiet(page);
    const f = await box(page, '#w-now .cell-body');
    const y = () => page.evaluate(() => scrollY);
    const floor = await page.evaluate(() => document.querySelector('.board-bar').getBoundingClientRect().top);
    await page.mouse.move(f.x + 40, f.y + 40);
    await page.mouse.down();
    const run = async (at) => {
      await page.mouse.move(f.x + 60, at, { steps: 5 });
      const a = await y();
      await page.waitForTimeout(350);
      return Math.abs((await y()) - a);
    };
    const slow = await run(floor - 55);
    const fast = await run(floor - 8);
    is('it scrolls above the bar', slow > 0 && fast > slow, `${slow} then ${fast}`);
    const b = await box(page, '#w-now .cell-inner');
    is('the card stays with the pointer while it does', Math.abs(b.y + 40 - (floor - 8)) < 30, JSON.stringify([b, floor]));
    await page.mouse.move(f.x + 60, floor / 2, { steps: 3 });
    const a = await y();
    await page.waitForTimeout(250);
    is('and stops away from the edge', (await y()) === a);
    await page.mouse.move(f.x + 60, 30, { steps: 5 });
    await page.waitForFunction(() => scrollY === 0, undefined, { timeout: 6_000 }).catch(() => {});
    is('the top edge scrolls back up', (await y()) === 0, await y());
    await page.keyboard.press('Escape');
    await page.mouse.up();
    // Held at the bottom until there is nothing more to scroll, the page ends where the board does.
    await put(first);
    const low = await open(1600, 900);
    await low.getByRole('button', { name: 'Arrange board' }).click();
    await quiet(low);
    const card = await box(low, '#w-changes .cell-body');
    const foot = await low.evaluate(() => document.querySelector('.board-bar').getBoundingClientRect().top);
    const there = () => low.evaluate(() => ({ y: scrollY, end: document.querySelector('.board').getBoundingClientRect().bottom }));
    await low.mouse.move(card.x + 40, card.y + 20);
    await low.mouse.down();
    await low.mouse.move(card.x - 200, foot - 4, { steps: 8 });
    await low.waitForTimeout(1500);
    const [h1, h2] = [await there(), (await low.waitForTimeout(500), await there())];
    is('at the end of the board the page stops', h1.y === h2.y && h2.end > 450, JSON.stringify([h1, h2]));
    await low.mouse.wheel(0, 3000);
    await low.waitForTimeout(400);
    const h3 = await there();
    is('and the wheel goes no further', Math.abs(h3.y - h2.y) < 2, JSON.stringify([h2, h3]));
    await low.keyboard.press('Escape');
    await low.mouse.up();
    // On a phone, the last card to the top in one hold: past each card once, never back and forth.
    await put(first);
    const phone = await open(402, 874, true);
    const was = await order(phone);
    const last = await phone.evaluate(() => {
      const c = [...document.querySelectorAll('.board > .cell')].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).at(-1);
      scrollBy({ top: c.getBoundingClientRect().top - 400, behavior: 'instant' });
      return c.dataset.lift;
    });
    await quiet(phone);
    const c = await box(phone, `#w-${last} .cell-inner`);
    await finger(phone, 'pointerdown', 150, c.y + 30);
    await phone.waitForTimeout(1000);
    await phone.evaluate((id) => {
      window.places = [];
      const see = () => {
        const cells = [...document.querySelectorAll('.board > .cell')];
        const at = cells.map((e) => [e.dataset.lift, e.getBoundingClientRect().top]).sort((a, b) => a[1] - b[1]).findIndex((e) => e[0] === id);
        if (window.places.at(-1) !== at) window.places.push(at);
        if (document.body.classList.contains('is-lifting') || window.places.length < 2) requestAnimationFrame(see);
      };
      see();
    }, last);
    for (let i = 1; i <= 20; i++) {
      await finger(phone, 'pointermove', 150, c.y + 30 + ((78 - c.y - 30) * i) / 20);
      await phone.waitForTimeout(25);
    }
    await phone.waitForFunction(() => scrollY === 0, undefined, { timeout: 12_000 }).catch(() => {});
    await phone.waitForTimeout(300);
    await finger(phone, 'pointerup', 150, 78);
    await quiet(phone);
    const places = await phone.evaluate(() => window.places);
    is('phone: a card held at the top edge gets to the top', places.at(-1) === 0, `${places} scrolled to ${await phone.evaluate(() => scrollY)}`);
    is('phone: past each card once', places.every((n, i) => !i || n < places[i - 1]), places.join());
    await phone.locator('.board-turn button').first().tap();
    await quiet(phone);
    is('phone: and one undo puts it back', (await order(phone)) === was);
  },

  // Real touches, so the browser's own scrolling takes part.
  async press(open) {
    if (engine === 'webkit') return;
    const page = await open(402, 874, true);
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const swipe = async (x, y, by, wait = 0) => {
      await touch('touchStart', x, y);
      if (wait) await page.waitForTimeout(wait);
      for (let i = 1; i <= 12; i++) {
        await touch('touchMove', x, y + (by * i) / 12);
        await page.waitForTimeout(16);
      }
    };
    const at = await page.evaluate(() => { const c = document.querySelector('#w-now .cell-body').getBoundingClientRect(); scrollBy(0, c.top - 300); return document.querySelector('#w-now .cell-body').getBoundingClientRect().top + 30; });
    await quiet(page);
    const from = await page.evaluate(() => scrollY);
    await swipe(150, at, -150);
    await touch('touchEnd');
    await quiet(page);
    is('a swipe scrolls and picks nothing up', !(await arranging(page)) && (await page.evaluate(() => scrollY)) > from + 40);
    await page.evaluate((y) => scrollTo(0, y), from);
    await quiet(page);
    await swipe(150, at, -120, 250);
    await touch('touchEnd');
    await quiet(page);
    is('a short pause before a swipe is still a swipe', !(await arranging(page)));
    await page.evaluate((y) => scrollTo(0, y), from);
    await quiet(page);
    const was = await order(page);
    const url = page.url();
    await touch('touchStart', 150, at);
    await page.waitForTimeout(800);
    await touch('touchEnd');
    await quiet(page);
    is('a hold opens Arrange', await arranging(page));
    is('and moves nothing by itself', (await order(page)) === was && page.url() === url);
    is('with nothing to save', await page.locator('.board-bar').getByRole('button', { name: 'Cancel' }).count());
    await page.locator('.board-bar').getByRole('button', { name: 'Cancel' }).tap();
    await quiet(page);
    await page.locator('#w-now').evaluate((e) => scrollBy(0, e.getBoundingClientRect().top - 200));
    const c = await box(page, '#w-now .cell-body');
    await swipe(150, c.y + 30, 360, 800);
    const y = await page.evaluate(() => scrollY);
    await page.waitForTimeout(100);
    is('a held card moves with the finger, not the page', await page.locator('.is-dragging').count(), y);
    await touch('touchEnd');
    await quiet(page);
    is('and lands somewhere new', (await order(page)) !== was);
  },

  // Different things done one after another, all the way back and all the way forward.
  async steps(open) {
    const page = await open(1440, 900);
    await page.getByRole('button', { name: 'Arrange board' }).click();
    await quiet(page);
    const seen = [await order(page)];
    const did = async (what) => {
      await quiet(page);
      const now = await order(page);
      is(`${what} changed the board`, now !== seen.at(-1));
      seen.push(now);
    };
    const drag = async (id, x, y) => {
      await page.mouse.move(5, 5);
      const f = await box(page, `#w-${id} .cell-body`);
      const grab = f.y + Math.min(150, f.h - 14); // clear of the bar at the foot
      await page.mouse.move(f.x + 40, grab);
      await page.mouse.down();
      await page.mouse.move(f.x + 40 + x, grab + y, { steps: 10 });
      await page.mouse.up();
    };
    await drag('upcoming', 480, 0);
    await did('a drag');
    await page.locator('#w-feeds .cell-resize').focus();
    await page.keyboard.press('ArrowRight');
    await did('a resize');
    await page.locator('#w-changes .cell-remove').focus();
    await page.keyboard.press('Enter');
    await did('a removal');
    await drag('now', -480, 60);
    await did('another drag');
    await page.mouse.move(5, 5);
    for (let i = seen.length - 2; i >= 0; i--) {
      await page.keyboard.press('Control+z');
      await quiet(page);
      is(`undo ${seen.length - 1 - i}`, (await order(page)) === seen[i], `${await order(page)} | ${seen[i]}`);
    }
    for (let i = 1; i < seen.length; i++) {
      await page.keyboard.press(i % 2 ? 'Control+y' : 'Control+Shift+z');
      await quiet(page);
      is(`redo ${i}`, (await order(page)) === seen[i], `${await order(page)} | ${seen[i]}`);
    }
    // Quickly, as a person who holds the key does.
    for (let i = 0; i < 6; i++) await page.keyboard.press('Control+z');
    await quiet(page);
    is('six quick undos stop at the start', (await order(page)) === seen[0]);
    await page.keyboard.press('Control+y');
    await page.locator('#w-feeds .cell-remove').focus();
    await page.keyboard.press('Enter');
    await quiet(page);
    is('something new after an undo ends the redo', (await page.locator('.board-turn button').last().getAttribute('aria-disabled')) === 'true');
  },

  // Given up, whatever was done to it: nothing is sent, and the saved board is the same.
  async back(open) {
    const page = await open(1440, 900);
    await page.getByRole('button', { name: 'Arrange board' }).click();
    await quiet(page);
    const was = await order(page);
    const f = await box(page, '#w-upcoming .cell-body');
    await page.mouse.move(f.x + 60, f.y + 60);
    await page.mouse.down();
    await page.mouse.move(f.x + 640, f.y + 60, { steps: 8 });
    await page.waitForTimeout(80);
    is('it left its place', (await order(page)) !== was);
    await page.mouse.move(f.x + 60, f.y + 60, { steps: 8 });
    await page.waitForTimeout(80);
    await page.mouse.up();
    await quiet(page);
    is('a card brought back is where it was', (await order(page)) === was, `${await order(page)} | ${was}`);
    is('and leaves nothing to save', await page.locator('.board-bar').getByRole('button', { name: 'Cancel' }).count());
    is('nor to undo', (await undo(page).getAttribute('aria-disabled')) === 'true');
  },

  // What is saved on one screen is what it shows next time, and no other screen moves for it.
  async sizes(open) {
    const at = { desktop: [1440, 900], upright: [820, 1180, true], phone: [402, 874, true] };
    const see = async (name) => {
      const page = await open(...at[name]);
      await page.waitForTimeout(1200);
      return [page, await order(page)];
    };
    // Closed again at once: each page keeps a live line open, and a browser holds six to one server.
    const look = async (name) => {
      const [page, shown] = await see(name);
      await page.context().close();
      return [name, shown];
    };
    const all = async () => {
      const names = Object.keys(at);
      if (engine === 'chrome') return Promise.all(names.map(look));
      const out = [];
      for (const name of names) out.push(await look(name));
      return out;
    };
    const kept = Object.fromEntries(await all());
    // Until it is arranged there, a smaller screen follows the board.
    const own = new Set(['desktop']);
    for (const name of ['upright', 'desktop', 'phone', 'upright']) {
      const [page] = await see(name);
      const [, , touch] = at[name];
      const press = (l) => (touch ? l.tap() : l.click());
      await press(page.getByRole('button', { name: 'Arrange board' }));
      await page.waitForTimeout(900);
      const cards = await page.evaluate(() => [...document.querySelectorAll('.board > .cell')].sort((a, b) => a.offsetTop - b.offsetTop || a.offsetLeft - b.offsetLeft).map((c) => c.dataset.lift));
      const button = page.locator(`#w-${cards[1]} .cell-btn:not(:disabled)`).first();
      if (await button.count()) await press(button);
      if (name === 'upright') await page.locator(`#w-${cards.at(-1)} .cell-sizes button[aria-pressed="false"]`).last().tap();
      await quiet(page);
      await press(page.locator('.board-bar .board-save'));
      await page.locator('.is-arranging').waitFor({ state: 'detached' });
      await page.waitForTimeout(1200);
      const now = await order(page);
      is(`${name}: something moved`, now !== kept[name]);
      kept[name] = now;
      own.add(name);
      await page.context().close();
      for (const [other, shown] of await all()) {
        if (name === 'desktop' && !own.has(other)) kept[other] = shown;
        is(`saved on ${name}, opened on ${other}`, shown === kept[other], `${shown} | ${kept[other]}`);
      }
    }
  },

  // Everything that can end a drag other than letting go, and touches that never were one.
  async gestures(open) {
    const page = await open(402, 874, true);
    await page.getByRole('button', { name: 'Arrange board' }).tap();
    await page.waitForTimeout(900);
    const cards = page.locator('.board-as button').last();
    if (await cards.count()) await cards.tap();
    await quiet(page);
    const was = await order(page);
    const clean = async (what) => {
      await quiet(page);
      is(`${what}: nothing moved`, (await order(page)) === was, `${await order(page)} | ${was}`);
      is(`${what}: nothing is still held`, !(await page.locator('.is-dragging').count()) && !(await page.evaluate(() => document.body.classList.contains('is-lifting'))));
      is(`${what}: nothing to save`, await page.locator('.board-bar').getByRole('button', { name: 'Cancel' }).count());
    };
    const lift = async (by = 420) => {
      await page.evaluate(() => document.querySelector('#w-upcoming').scrollIntoView({ block: 'start' }));
      await page.evaluate(() => scrollBy(0, -160));
      const [x, y] = await bar(page, 'upcoming');
      await finger(page, 'pointerdown', x, y);
      for (let i = 1; i <= 6; i++) await finger(page, 'pointermove', x, y + (by * i) / 6);
      return [x, y];
    };
    let [x, y] = await lift();
    is('it was in hand', await page.locator('.is-dragging').count());
    await finger(page, 'pointercancel', x, y);
    await clean('the system took the finger');
    [x, y] = await lift();
    await finger(page, 'pointerdown', x + 60, y + 60, 6);
    await clean('a second finger');
    await finger(page, 'pointerup', x, y);
    [x, y] = await lift();
    await page.evaluate(() => dispatchEvent(new Event('blur')));
    await clean('another app came to the front');
    await finger(page, 'pointerup', x, y);
    [x, y] = await lift(0);
    await finger(page, 'pointerup', x, y);
    await clean('a tap on the bar');
    [x, y] = await lift(3);
    await finger(page, 'pointerup', x, y);
    await clean('a finger that slipped 3 px');
    // The next drag still works after all of that.
    [x, y] = await lift(560);
    await finger(page, 'pointerup', x, y + 560);
    await quiet(page);
    is('and the next drag lands', (await order(page)) !== was);
    is('as one step', (await undo(page).getAttribute('aria-disabled')) !== 'true');
    await undo(page).tap();
    await clean('undone');
  },

  // One after another without waiting for anything to settle, and the wheel with a card in hand.
  async rapid(open) {
    const page = await open(1440, 900);
    await page.getByRole('button', { name: 'Arrange board' }).click();
    await quiet(page);
    const was = await order(page);
    const seen = [];
    const ids = ['upcoming', 'feeds', 'changes', 'now', 'upcoming', 'changes', 'feeds', 'now'];
    for (const [i, id] of ids.entries()) {
      await page.locator(`#w-${id}`).evaluate((e) => scrollTo({ top: scrollY + e.getBoundingClientRect().top - 260, behavior: 'instant' }));
      const f = await box(page, `#w-${id} .cell-tools`);
      const to = f.x < 400 ? 480 : -480;
      await page.mouse.move(f.x + 60, f.y + 8);
      await page.mouse.down();
      await page.mouse.move(f.x + 60 + to, f.y + 40 + i * 5, { steps: 3 });
      await page.mouse.up();
      seen.push(await order(page));
    }
    await quiet(page);
    is('the last move stands', (await order(page)) === seen.at(-1));
    is('every card is in its slot', await page.evaluate(() => [...document.querySelectorAll('.board > .cell')].every((c) => { const [a, b] = [c.getBoundingClientRect(), c.firstElementChild.getBoundingClientRect()]; return Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1; })));
    const steps = seen.filter((o, i) => o !== (seen[i - 1] ?? was)).length;
    is('most of them moved something', steps >= 6, steps);
    for (let i = 0; i < steps; i++) await page.keyboard.press('Control+z');
    await quiet(page);
    is('as many undos put it all back', (await order(page)) === was, `${await order(page)} | ${was}`);
    is('and leave nothing to save', await page.locator('.board-bar').getByRole('button', { name: 'Cancel' }).count());

    await page.evaluate(() => scrollTo(0, 0));
    const f = await box(page, '#w-now .cell-tools');
    await page.mouse.move(f.x + 60, f.y + 8);
    await page.mouse.down();
    await page.mouse.move(f.x + 40, 450, { steps: 5 });
    const held = await box(page, '#w-now > .cell-inner');
    await page.mouse.wheel(0, 200);
    await page.waitForTimeout(350);
    const [y, after] = [await page.evaluate(() => scrollY), await box(page, '#w-now > .cell-inner')];
    is('the wheel scrolls with a card in hand', y > 60, y);
    is('and the card stays with the pointer', Math.abs(after.y - held.y) < 2 && Math.abs(after.x - held.x) < 2, JSON.stringify([held, after]));
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await quiet(page);
    is('Escape after scrolling puts it back', (await order(page)) === was);
  },

  async cancel(open) {
    const page = await open(1440, 900);
    const sent = [];
    page.on('request', (r) => r.method() !== 'GET' && /boards/.test(r.url()) && sent.push(r.method()));
    const was = await order(page);
    const saved = JSON.stringify((await (await fetch(api)).json()).board);
    await page.getByRole('button', { name: 'Arrange board' }).click();
    await quiet(page);
    await page.locator('#w-feeds .cell-resize').focus();
    await page.keyboard.press('ArrowRight');
    await page.locator('#w-changes .cell-remove').focus();
    await page.keyboard.press('Enter');
    await quiet(page);
    const discard = page.locator('.board-bar .hold').first();
    await discard.hover();
    await page.mouse.down();
    await page.locator('.is-arranging').waitFor({ state: 'detached', timeout: 5_000 });
    await page.mouse.up();
    await page.waitForTimeout(900);
    is('the board is as it was', (await order(page)) === was, `${await order(page)} | ${was}`);
    is('nothing was sent', !sent.length, sent.join());
    is('the saved board is the same', JSON.stringify((await (await fetch(api)).json()).board) === saved);
  },

  // A phone and a wide screen are arranged apart.
  async phone(open) {
    const wide = await open(1440, 900);
    const was = await order(wide);
    const page = await open(402, 874, true);
    await page.getByRole('button', { name: 'Arrange board' }).tap();
    await quiet(page);
    const mine = await order(page);
    const before = (await (await fetch(api)).json()).board;
    await page.locator('#w-now').getByRole('button', { name: 'Move earlier' }).tap();
    await quiet(page);
    is('the phone\'s order changed', (await page.locator('.board > .cell').first().getAttribute('data-lift')) === 'now' || (await order(page)) !== mine);
    await page.locator('.board-bar .board-save').tap();
    await page.locator('.is-arranging').waitFor({ state: 'detached' });
    const after = (await (await fetch(api)).json()).board;
    is('the wide layout wasn\'t saved over', JSON.stringify(after.widgets) === JSON.stringify(before.widgets) && Array.isArray(after.phone));
    await wide.reload();
    await wide.locator('.board > .cell').first().waitFor();
    await wide.waitForTimeout(1200);
    is('and it looks the same', (await order(wide)) === was, `${await order(wide)} | ${was}`);
    // An upright small tablet has the phone's order and room for two columns: a two-column board
    // whose cards were never placed isn't placed from here.
    await put({ ...first, columns: 2, widgets: first.widgets.map(({ column: _, ...w }) => w) });
    const loose = (await (await fetch(api)).json()).board;
    const mini = await open(744, 1133, true);
    await mini.getByRole('button', { name: 'Arrange board' }).tap();
    await quiet(mini);
    is('744: two columns, in the phone\'s order', (await mini.evaluate(() => document.querySelector('.board').dataset.cols)) === '2' && (await mini.locator('.board-as').count()) === 1);
    await mini.locator('#w-now').getByRole('button', { name: 'Move earlier' }).tap();
    await quiet(mini);
    await mini.locator('.board-bar .board-save').tap();
    await mini.locator('.is-arranging').waitFor({ state: 'detached' });
    const kept = (await (await fetch(api)).json()).board;
    is('744: the wide layout wasn\'t saved over', JSON.stringify(kept.widgets) === JSON.stringify(loose.widgets) && Array.isArray(kept.phone), JSON.stringify(kept.widgets.map((w) => `${w.id} ${w.column}`)));
  },

  // Turned and turned back, before, during and with a card in hand.
  async turn(open) {
    for (const [w, h] of [[820, 1180], [1180, 820]]) {
      const page = await open(w, h, true);
      const settle = () => page.waitForTimeout(1500);
      const turn = async (a, b) => (await page.setViewportSize({ width: a, height: b }), await settle());
      await settle();
      const was = await order(page);
      await turn(h, w);
      await turn(w, h);
      is(`${w}: turned and back`, (await order(page)) === was, `${await order(page)} | ${was}`);
      await page.getByRole('button', { name: 'Arrange board' }).tap();
      await settle();
      is(`${w}: Arrange moves nothing`, (await order(page)) === was, `${await order(page)} | ${was}`);
      await turn(h, w);
      const plain = await open(h, w, true);
      await plain.waitForTimeout(1500);
      is(`${w}: arranging, turned: cards sit where they do outside Arrange`, (await order(page)) === (await order(plain)), `${await order(page)} | ${await order(plain)}`);
      is(`${w}: turning is nothing to undo`, (await undo(page).getAttribute('aria-disabled')) === 'true' && !!(await page.locator('.board-bar').getByRole('button', { name: 'Cancel' }).count()));
      await turn(w, h);
      is(`${w}: arranging, turned and back`, (await order(page)) === was, `${await order(page)} | ${was}`);
      await page.evaluate(() => scrollTo(0, 0));
      const [x, y] = await bar(page, 'apps');
      await finger(page, 'pointerdown', x, y);
      for (let i = 1; i <= 8; i++) await finger(page, 'pointermove', x, y + i * 40);
      await page.setViewportSize({ width: h, height: w });
      await settle();
      is(`${w}: turned with a card in hand, it goes back`, !(await page.locator('.is-dragging').count()));
      await finger(page, 'pointerup', x, y);
      await turn(w, h);
      is(`${w}: and nothing moved`, (await order(page)) === was, `${await order(page)} | ${was}`);
    }
  },

  // Every kind of widget at once, on a slower computer: the card keeps up with the hand.
  async crowded(open) {
    const types = ['vitals', 'recent', 'inbox', 'books', 'storage', 'downloads', 'requests', 'watched', 'cameras', 'weather', 'calendar', 'rss', 'releases', 'network', 'hosts', 'drives', 'uptime', 'photos', 'notes', 'speed', 'dns', 'power', 'proxmox', 'sky'];
    await put({ ...first, fit: undefined, widgets: [...first.widgets, ...types.map((type) => ({ id: type, type, size: 'm', span: 1 }))] });
    const page = await open(1440, 900);
    const slower = engine === 'webkit' ? null : await page.context().newCDPSession(page);
    await page.getByRole('button', { name: 'Arrange board' }).click();
    await page.waitForTimeout(1500);
    const n = await page.locator('.board > .cell').count();
    is('the board is crowded', n >= 25, n);
    await slower?.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const f = await box(page, '#w-now .cell-body');
    await page.mouse.move(f.x + 40, f.y + 40);
    await page.mouse.down();
    await page.mouse.move(f.x + 20, f.y + 60, { steps: 3 });
    await page.evaluate(() => {
      window.__frames = [];
      window.__out = 0;
      new MutationObserver((l) => (window.__out += l.reduce((n, m) => n + m.removedNodes.length, 0))).observe(document.querySelector('.board'), { childList: true });
      let last = performance.now();
      const look = (now) => (window.__frames.push(now - last), (last = now), (window.__look = requestAnimationFrame(look)));
      window.__look = requestAnimationFrame(look);
    });
    for (let i = 0; i < 90; i++) {
      const a = (i / 90) * Math.PI * 4;
      await page.mouse.move(f.x - 420 + Math.cos(a) * 440, f.y + 160 + Math.sin(a) * 140);
      await page.waitForTimeout(8);
    }
    const frames = (await page.evaluate(() => (cancelAnimationFrame(window.__look), window.__frames))).sort((a, b) => a - b);
    const of = (p) => Math.round(frames[Math.floor((frames.length - 1) * p)]);
    console.log(`    ${n} cards, four times slower: a frame takes ${of(0.5)} ms, one in twenty ${of(0.95)} ms, the longest ${of(1)} ms`);
    // What made it slow was every card taken out of the page and put back at each step. The times
    // depend on what else the computer is doing, so they only catch a drag that has seized up.
    const out = await page.evaluate(() => window.__out);
    is('no card leaves the page while one is moved', !out, out);
    is('half the frames come within 70 ms', of(0.5) <= 70, of(0.5));
    is('19 in 20 come within 400 ms', of(0.95) <= 400, of(0.95));
    await slower?.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await page.mouse.up();
    await quiet(page);
    is('and it is set down', !(await page.locator('.is-dragging').count()));
  },

  async calm(open) {
    const page = await open(1440, 900, false, 'reduce');
    await page.getByRole('button', { name: 'Arrange board' }).click();
    await quiet(page);
    const f = await box(page, '#w-now .cell-body');
    await page.mouse.move(f.x + 60, f.y + f.h / 2);
    await page.mouse.down();
    await page.mouse.move(f.x + 500, f.y + 60, { steps: 5 });
    is('with less motion asked for, nothing glides', await page.evaluate(() => ![...document.querySelectorAll('.board > .cell')].some((e) => e.getAnimations().length)));
    await page.mouse.up();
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
    const open = async (width, height, touch = false, reducedMotion = 'no-preference') => {
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion, serviceWorkers: 'block' });
      contexts.push(context);
      const page = await context.newPage();
      page.setDefaultTimeout(8_000);
      page.on('pageerror', (e) => /ResizeObserver loop/.test(e.message) || bad.push(`${name}: ${e.message}`));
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
      bad.push(`${name}: ${e.message.split('\n')[0]}`);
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
console.log(bad.length ? `${bad.length} failed, ${passed} passed` : `Arranging by hand holds: ${passed} checks.`);
process.exitCode = bad.length ? 1 : 0;
