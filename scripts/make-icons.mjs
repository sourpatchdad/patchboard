// Draws Patchboard's app icons and favicon from the mark below.
// Run: npm run icons (needs Chrome or Chromium, like npm run screenshots).
//
// The mark is a P drawn on its own 300 by 334 grid: an open bowl in the
// tile's ink, one stroke of 68 all the way round, and a blue stem 76 wide
// that meets the bowl on a slant and ends in a foot slanted the other way.
// It is set on the 512 tile 290 tall, 8 right and 18 below the middle of its
// own box: the bowl carries most of the weight, top left, and a mark centered
// by its edges reads as sitting high and left. Dark and light share the
// geometry; only the tile and the ink change. Mono is for e-ink and comes in
// two: black on white for a light phone, white on black for a dark one, the
// tab a quiet gray instead of blue. The whole
// mark sits inside the circle Android crops maskable icons to, so one file
// serves both purposes.

import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const BOWL = 'M0 12Q0 0 12 0H185A115 115 0 0 1 185 230H76L0 190V162H185A47 47 0 0 0 185 68H12Q0 68 0 56Z';
const TAB = 'M0 190L76 230V290.98A5 5 0 0 1 73.33 295.41L7.33 330.14A5 5 0 0 1 0 325.72Z';
/** Where the mark's own grid sits on the 512 tile. */
const PLACE = 'translate(133.76 129) scale(0.86826)';
const BLUE = '#3b82f6';
const TILES = {
  dark: { tile: '#0b0c0e', ink: '#f1e2cc' },
  light: { tile: '#f7f7f8', ink: '#20252d' },
  mono: { tile: '#ffffff', ink: '#000000', tab: '#b4b4b4' },
  'mono-dark': { tile: '#000000', ink: '#ffffff', tab: '#6e6e6e' },
};

/** The mark on a tile. `scale` grows it about the center; `radius` rounds the tile. */
export const iconSvg = (tone, { scale = 1, radius = 0 } = {}) => {
  const { tile, ink, tab = BLUE } = TILES[tone];
  const mark = `<g transform="${PLACE}"><path fill="${ink}" d="${BOWL}"/><path fill="${tab}" d="${TAB}"/></g>`;
  const grown = scale === 1 ? mark : `<g transform="translate(256 256) scale(${scale}) translate(-256 -256)">${mark}</g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="${radius}" fill="${tile}"/>${grown}</svg>`;
};

/**
 * The mark alone, for a browser's tab and bookmarks bar: no tile, so it sits
 * on the bar's own color. Redrawn on a 16 pixel grid with the app icon's
 * proportions, so every straight edge lands on a pixel at 16 and 32 pixels
 * where a scaled-down app icon blurs.
 */
export const tabSvg = (ink) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill="${ink}" d="M2 1H10.5A4.5 4.5 0 0 1 10.5 10H6L2 8V7H10.5A1.5 1.5 0 0 0 10.5 4H2Z"/><path fill="${BLUE}" d="M2 8L6 10V13L2 15Z"/></svg>`;

const jobs = [
  // Home screens and the install manifest: a full square, as designed.
  ...[180, 192, 512].flatMap((size) => [
    { name: `icon-${size}.png`, svg: iconSvg('dark'), size },
    { name: `icon-light-${size}.png`, svg: iconSvg('light'), size },
    { name: `icon-mono-${size}.png`, svg: iconSvg('mono'), size },
    { name: `icon-mono-dark-${size}.png`, svg: iconSvg('mono-dark'), size },
  ]),
  { name: 'favicon-mono.png', svg: iconSvg('mono', { scale: 1.3, radius: 96 }), size: 64 },
  { name: 'favicon-mono-dark.png', svg: iconSvg('mono-dark', { scale: 1.3, radius: 96 }), size: 64 },
  // The tab icon: the mark alone, in the ink that reads on the browser's
  // bar. favicon.png is for a dark browser, favicon-light.png for a light one.
  { name: 'favicon.png', svg: tabSvg(TILES.dark.ink), size: 64 },
  { name: 'favicon-light.png', svg: tabSvg(TILES.light.ink), size: 64 },
  // favicon.ico can't tell which bar it is on, so it keeps a rounded tile
  // with the mark grown: it reads at 16 pixels on either.
  ...[16, 32, 48].map((size) => ({ name: `ico-${size}`, svg: iconSvg('dark', { scale: 1.3, radius: 96 }), size })),
];

if (process.argv[1]?.endsWith('make-icons.mjs')) {
  const CHROME = process.env.CHROME_PATH ?? (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/chromium');
  const browser = await chromium.launch({ executablePath: CHROME });
  const page = await browser.newPage();
  const ico = [];
  for (const { name, svg, size } of jobs) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
    const buf = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
    if (name.startsWith('ico-')) ico.push([size, buf]);
    else writeFileSync(`web/public/${name}`, buf);
  }
  await browser.close();

  // favicon.ico, for browsers and bookmark bars that ask for it by name: PNGs inside an ICO directory.
  const header = Buffer.alloc(6 + 16 * ico.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(ico.length, 4);
  let offset = header.length;
  ico.forEach(([size, buf], i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(size, e);
    header.writeUInt8(size, e + 1);
    header.writeUInt16LE(1, e + 4);
    header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(buf.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += buf.length;
  });
  writeFileSync('web/public/favicon.ico', Buffer.concat([header, ...ico.map(([, buf]) => buf)]));
  console.log(`Wrote ${jobs.length - ico.length} icons and favicon.ico.`);
}
