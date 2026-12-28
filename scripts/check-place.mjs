// Does web/board/layout.ts put each card where the browser's grid does? Draws
// the default Home and every starter in the demo, reads each card's real
// height, works the board out with place(), and compares the two: columns and
// tops, to the pixel. A card one row out fails. At six widths, in all three densities, walls included.
//
// `--only=home` checks one board.

import { chromium } from 'playwright-core';
import { STARTERS } from '../shared/board.ts';
import { place, ROW_PX } from '../web/board/layout.ts';
import { knownFlags, pick } from './pick.ts';
import { startServer } from './start-server.ts';

const args = process.argv.slice(2);
knownFlags(args, [], ['--only']);
const WIDTHS = [[402, 874], [820, 1180], [1280, 800], [1440, 900], [1920, 1080], [2560, 1440]];
const DENSITIES = ['compact', 'comfortable', 'large'];
const names = pick(args, '--only', ['home', ...STARTERS.map((s) => s.id)], 'board');

const server = await startServer({ vars: { DEMO: '1' } });
const wrong = [];
let seen = 0;
let browser;
try {
  for (const options of [{ channel: 'chrome' }, { executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium' }, {}]) {
    try {
      browser = await chromium.launch(options);
      break;
    } catch {}
  }
  if (!browser) throw new Error('Install Chrome/Chromium or set CHROMIUM_PATH');
  for (const name of names) {
    let path = '/';
    let id;
    if (name !== 'home') {
      const r = await fetch(`${server.base}/api/boards`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Patchboard': 'action' }, body: JSON.stringify({ ...STARTERS.find((s) => s.id === name).board, name: name.slice(0, 24) }) });
      if (!r.ok) throw new Error(`${name} was not made: ${r.status} ${await r.text()}`);
      id = (await r.json()).id;
      path = `/b/${id}`;
    }
    const saved = await (await fetch(`${server.base}/api/boards/${id ?? 'home'}`)).json();
    const board = saved.board;
    // The three densities side by side, each view with a time limit: one that hangs fails the check.
    await Promise.all(DENSITIES.map(async (density) => {
      const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
      context.setDefaultTimeout(15_000);
      await context.addInitScript((d) => localStorage.setItem('pb-appearance', JSON.stringify({ density: d })), density);
      const page = await context.newPage();
      // Playwright's own limits don't cover what runs inside the page.
      const late = setTimeout(() => (wrong.push(`${name}, ${density}: took more than 60 seconds`), void context.close().catch(() => {})), 60_000);
      for (const [width, height] of WIDTHS) {
        await page.setViewportSize({ width, height });
        await page.goto(server.base + path);
        await page.waitForSelector('.board .cell');
        await page.waitForTimeout(1200);
        const drawn = await page.evaluate(() => {
          const zoom = parseFloat(getComputedStyle(document.body).zoom) || 1;
          const grid = document.querySelector('.board');
          const from = grid.getBoundingClientRect();
          const style = getComputedStyle(grid);
          return {
            cols: style.gridTemplateColumns.split(' ').length,
            gap: parseFloat(style.columnGap),
            rows: style.gridTemplateRows.split(' ').map(parseFloat),
            width: from.width / zoom,
            cells: [...grid.querySelectorAll(':scope > .cell')].filter((c) => c.getClientRects().length).map((c) => {
              const r = c.getBoundingClientRect();
              return { id: c.id.slice(2), span: Number(c.dataset.span), rows: Number(/span (\d+)/.exec(c.style.gridRowEnd)[1]), top: (r.top - from.top) / zoom, left: (r.left - from.left) / zoom };
            }),
          };
        });
        const got = place(drawn.cells.map((c) => ({ id: c.id, span: c.span, column: board.widgets.find((w) => w.id === c.id)?.column, height: c.rows * ROW_PX })), { cols: drawn.cols, chosen: board.columns ?? 3 });
        // Chrome rounds a zoomed row down by up to 1/64 px, which adds up over a long board: use the row it drew.
        const rowPx = drawn.rows.reduce((x, y) => x + y, 0) / drawn.rows.length;
        if (Math.abs(rowPx - ROW_PX) > 0.05) wrong.push(`${name} at ${width} wide, ${density}: a row is ${rowPx} px, not ${ROW_PX}`);
        const step = (drawn.width + drawn.gap) / drawn.cols;
        seen++;
        for (const [i, p] of got.entries()) {
          const c = drawn.cells[i];
          const [top, left] = [(p.row - 1) * rowPx, (p.column - 1) * step];
          if (Math.abs(top - c.top) > 1 || Math.abs(left - c.left) > 1) {
            wrong.push(`${name} at ${width} wide, ${density}: ${p.id} belongs at ${Math.round(left)},${Math.round(top)} and is at ${Math.round(c.left)},${Math.round(c.top)}`);
            break;
          }
        }
      }
      clearTimeout(late);
      await context.close();
    }));
    console.log(`${new Date().toLocaleTimeString('en-US')} ${name}`);
    if (id) await fetch(`${server.base}/api/boards/${id}`, { method: 'DELETE', headers: { 'X-Patchboard': 'action' } });
  }
} finally {
  await browser?.close();
  await server.stop();
}
if (wrong.length) {
  console.error(wrong.join('\n'));
  process.exitCode = 1;
} else console.log(`${seen} boards drawn, every card where place() says.`);
