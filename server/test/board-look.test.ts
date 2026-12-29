import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

// A board's look over this browser's own: what it changes, what it leaves alone, and that none of it is saved as this browser's.

type Mod = typeof import('../../web/lib/appearance.ts');
let store: Map<string, string>;
let wide = true;
const set = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
const vars = new Map<string, string>();
const dataset: Record<string, string> = {};
set('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
set('document', { documentElement: { style: { setProperty: (k: string, v: string) => void vars.set(k, v) }, dataset }, querySelectorAll: () => [], querySelector: () => null });
set('matchMedia', (q: string) => ({ matches: q.includes('min-width') && wide, addEventListener() {} }));
set('fetch', async () => Response.json({ appearance: null }));

let n = 0;
const page = async (path: string, own: object = {}): Promise<Mod> => {
  store.set('pb-appearance', JSON.stringify(own));
  set('location', { pathname: path });
  const at = `../../web/lib/appearance.ts?board=${++n}`;
  const m = (await import(at)) as Mod;
  m.initAppearance();
  return m;
};
beforeEach(() => {
  store = new Map();
  wide = true;
});

test("a board's look is over this browser's own while it is on screen, and never saved as its own", async () => {
  const m = await page('/', { homeClockSize: 'small', play: 'color' });
  const face = vars.get('--f-display');
  const before = store.get('pb-appearance');
  const back = m.holdBoardLook({ heading: 'system', density: 'compact', play: 'gray', lead: 'day', header: { clock: 'large', weather: 'hidden' } });
  assert.deepEqual([m.getShown().homeClockSize, m.getShown().homeWeather, m.getShown().play, m.getShown().dayFirst], ['large', 'hidden', 'gray', true]);
  assert.equal(m.getShown().homeStatusSize, m.getAppearance().homeStatusSize, 'what the board leaves alone is the screen\'s');
  assert.equal(dataset.density, 'compact');
  assert.notEqual(vars.get('--f-display'), face);
  assert.equal(m.getAppearance().homeClockSize, 'small', 'Settings still reads its own');
  assert.equal(store.get('pb-appearance'), before);
  back();
  assert.equal(dataset.density, 'comfortable');
  assert.equal(vars.get('--f-display'), face);
  assert.equal(m.getShown().homeClockSize, 'small');
});

test('Large stays Large, and a phone keeps its own density', async () => {
  (await page('/', { density: 'large' })).holdBoardLook({ density: 'compact' });
  assert.equal(dataset.density, 'large');
  wide = false;
  (await page('/')).holdBoardLook({ density: 'compact' });
  assert.equal(dataset.density, 'comfortable');
});

test("a heading this version doesn't know is left out", async () => {
  const m = await page('/');
  const face = vars.get('--f-display');
  for (const heading of ['constructor', 'fraktur']) m.holdBoardLook({ heading });
  assert.equal(vars.get('--f-display'), face);
});

test('the page a board was last seen on starts in its look; another page does not', async () => {
  (await page('/')).holdBoardLook({ lead: 'day' });
  assert.equal((await page('/')).getShown().dayFirst, true);
  assert.equal((await page('/server')).getShown().dayFirst, undefined);
  const m = await page('/');
  m.dropLastLook();
  assert.equal(m.getShown().dayFirst, undefined, 'a board that never loaded leaves nothing behind');
});
