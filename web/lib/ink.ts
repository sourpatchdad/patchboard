// Which app icons would vanish on the card behind them: black artwork on a
// dark theme, white artwork on a light one or on e-ink. Those two are drawn
// in the opposite shade (styles.css, [data-ink]). A brand's color is never
// turned, and an icon that brings its own plate never is either.
//
// Pure, on pixel values, so server/test can run it.

/**
 * dark: black artwork, turned on a dark card. light: white artwork, turned on
 * a light one. dim: mostly dark with a mark that shows, given a hairline along
 * its edge. fine: drawn as it comes.
 */
export type Ink = 'dark' | 'light' | 'dim' | 'fine';

/** The side of the square an icon is read at. */
export const INK_SIZE = 32;

const lin = (v: number) => (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4);

/** Read an icon's pixels: red, green, blue and alpha, 0 to 255 each. */
export function inkOf(px: ArrayLike<number>): Ink {
  let all = 0;
  let dark = 0;
  let pale = 0;
  let color = 0;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    all++;
    const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
    const light = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    // Less than 2 to 1 against the card behind it, dark or light.
    if (light < 0.067) dark++;
    if (light > 0.475) pale++;
    if (Math.max(r, g, b) - Math.min(r, g, b) > 24) color++;
  }
  if (!all) return 'fine';
  // Filling its square, an icon is a plate of its own: turned over it would be a white tile.
  const plain = color / all < 0.02 && all / (px.length / 4) <= 0.7;
  if (plain && dark / all > 0.92) return 'dark';
  if (plain && pale / all > 0.92) return 'light';
  return dark / all > 0.55 ? 'dim' : 'fine';
}

const known = new Map<string, Ink>();

/** What an address turned out to be, once it was read. */
export const inkFor = (src: string): Ink | undefined => known.get(src);

/** Read a loaded icon once and keep the answer by its address. */
export function readInk(img: HTMLImageElement, src: string): Ink {
  const was = known.get(src);
  if (was) return was;
  let ink: Ink = 'fine';
  try {
    const box = document.createElement('canvas');
    box.width = box.height = INK_SIZE;
    const pen = box.getContext('2d', { willReadFrequently: true })!;
    pen.drawImage(img, 0, 0, INK_SIZE, INK_SIZE);
    ink = inkOf(pen.getImageData(0, 0, INK_SIZE, INK_SIZE).data);
  } catch {
    // Pixels it isn't allowed to read: drawn as it comes.
  }
  known.set(src, ink);
  return ink;
}
