import './isolate.ts';
import { strict as assert } from 'node:assert';
import { beforeEach, mock, test } from 'node:test';

// The look every new browser starts from, when it can't be read at first.
// Each `tab` loads web/lib/appearance.ts afresh over one browser's storage.

type Look = Record<string, unknown> & { custom?: Record<string, string> };
interface Tab {
  initAppearance: () => void;
  setAppearance: (patch: Look, o?: { push?: boolean }) => void;
  resetAppearance: () => void;
  followLook: (look: Look) => boolean;
  getAppearance: () => Look;
}

const store = new Map<string, string>();
let server: Look | null;
let down: boolean;
let puts: Look[];

const set = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
set('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
set('document', { documentElement: { style: { setProperty() {} }, dataset: {} }, querySelectorAll: () => [], querySelector: () => null });
set('fetch', async (_: string, o: { method?: string; body?: string } = {}) => {
  if (o.method === 'PUT') {
    server = JSON.parse(o.body!) as Look;
    puts.push(server);
    return Response.json({ ok: true });
  }
  if (down) throw new TypeError('no answer');
  return Response.json({ appearance: server });
});
// A signal that never fires, so no real 20 second timer outlives the test.
mock.method(AbortSignal, 'timeout', () => new AbortController().signal);

let n = 0;
const tab = async (): Promise<Tab> => {
  const at = `../../web/lib/appearance.ts?tab=${++n}`;
  const t = (await import(at)) as Tab;
  t.initAppearance();
  await settle();
  return t;
};
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  await new Promise((r) => setImmediate(r));
};
const pass = async (ms: number) => {
  for (let left = ms; left > 0; left -= 500) {
    mock.timers.tick(500);
    await settle();
  }
};
const stored = () => JSON.parse(store.get('pb-appearance') ?? 'null') as Look | null;

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout'] });
  store.clear();
  puts = [];
  down = true;
  server = { theme: 'forest', density: 'compact', custom: { bg: '#ffffff', ink: '#222222', accent: '#cc0000' } };
});

test('one custom color changed while the shared look is unread leaves the other colors', async () => {
  const t = await tab();
  t.setAppearance({ theme: 'custom', custom: { accent: '#00aaff' } });
  await pass(3000);
  assert.equal(puts.length, 0, 'nothing is saved over a look nobody here has read');
  down = false;
  await pass(20_000);
  assert.deepEqual(server?.custom, { bg: '#ffffff', ink: '#222222', accent: '#00aaff' });
  assert.equal(server?.density, 'compact');
  assert.equal(store.has('pb-appearance-waiting'), false);
});

test('starting over while the shared look is unread is a choice of every setting', async () => {
  const t = await tab();
  t.resetAppearance();
  down = false;
  await pass(20_000);
  assert.equal(server?.theme, 'graphite');
  assert.equal(server?.custom?.bg, '#101214');
});

test('with nothing saved on the server, a change is shared once it says so', async () => {
  server = null;
  const t = await tab();
  t.setAppearance({ scheme: 'dark' });
  await pass(3000);
  assert.equal(puts.length, 0);
  down = false;
  await pass(20_000);
  assert.equal(server!.scheme, 'dark');
});

test('a household device keeps its own look where it matches the default, and never shares it', async () => {
  const t = await tab();
  const look = { theme: 'graphite', scheme: 'dark' };
  t.followLook(look);
  down = false;
  await pass(20_000);
  const now = t.getAppearance();
  assert.deepEqual([now.theme, now.scheme, now.density], ['graphite', 'dark', 'compact']);
  assert.equal(puts.length, 0);
});

test('a household language that is already shown never asks for another load', async () => {
  assert.equal((await tab()).followLook({ lang: 'fr' }), true);
  // Loaded again, still unread.
  assert.equal((await tab()).followLook({ lang: 'fr' }), false);
});

test('two tabs that both waited keep what either changed', async () => {
  const a = await tab();
  const b = await tab();
  a.setAppearance({ eink: true });
  down = false;
  await pass(20_000);
  assert.equal(stored()?.eink, true, 'the e-ink setting of this browser survives the other tab');
  assert.equal(b.getAppearance().theme, 'forest');
  assert.equal(server?.eink, undefined, 'and is not shared');
});

test('a stored look that holds nothing is not a look of its own', async () => {
  store.set('pb-appearance', 'null');
  const t = await tab();
  down = false;
  await pass(20_000);
  t.setAppearance({ scheme: 'dark' });
  await pass(1000);
  assert.deepEqual([server?.theme, server?.density, server?.scheme], ['forest', 'compact', 'dark']);
});

test('a browser with a look of its own does not wait', async () => {
  store.set('pb-appearance', JSON.stringify({ theme: 'dusk' }));
  const t = await tab();
  t.setAppearance({ scheme: 'dark' });
  await pass(1000);
  assert.deepEqual([server?.theme, server?.scheme], ['dusk', 'dark']);
});
