import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { INK_SIZE, inkOf } from '../../web/lib/ink.ts';

type Rgb = [number, number, number];
const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];
/** An icon: `share` of its square drawn in the first color, with `mark` pixels of the second. */
function icon(share: number, color: Rgb, mark = 0, second: Rgb = color) {
  const n = INK_SIZE * INK_SIZE;
  const px = new Uint8ClampedArray(n * 4);
  const drawn = Math.round(n * share);
  for (let i = 0; i < drawn; i++) px.set([...(i < mark ? second : color), 255], i * 4);
  return px;
}

test('black and white artwork is told apart from everything with a color or a plate of its own', () => {
  assert.equal(inkOf(icon(0.4, BLACK)), 'dark');
  assert.equal(inkOf(icon(0.4, [40, 40, 44])), 'dark', 'near black');
  assert.equal(inkOf(icon(0.4, WHITE)), 'light');
  assert.equal(inkOf(icon(0.4, [128, 128, 128])), 'fine', 'a gray shows on both');
  assert.equal(inkOf(icon(0.4, [229, 160, 13])), 'fine', 'a brand color');
  assert.equal(inkOf(icon(0.4, [255, 214, 214])), 'fine', 'a pale color is still a color');
});

test('a dark icon with any color keeps it and gets a hairline', () => {
  assert.equal(inkOf(icon(0.4, [10, 20, 80])), 'dim', 'navy');
  assert.equal(inkOf(icon(0.4, BLACK, 40, [220, 30, 30])), 'dim', 'a black mark with a red dot');
});

test('an icon that fills its square is never turned into a tile of the other shade', () => {
  assert.equal(inkOf(icon(1, BLACK)), 'dim');
  assert.equal(inkOf(icon(1, WHITE)), 'fine');
  assert.equal(inkOf(icon(1, BLACK, 300, WHITE)), 'dim', 'a white mark on a black plate');
});

test('nothing drawn, or barely there, is left alone', () => {
  assert.equal(inkOf(icon(0, BLACK)), 'fine');
  const faint = icon(0.4, BLACK);
  for (let i = 3; i < faint.length; i += 4) faint[i] = Math.min(faint[i], 100);
  assert.equal(inkOf(faint), 'fine');
});
