// A widget's coins are asked of CoinGecko in one request. No network: fetch is
// stood in for, and each test uses its own currency so the cache starts empty.

import { strict as assert } from 'node:assert';
import { afterEach, mock, test } from 'node:test';
import { quotes } from '../markets.ts';

const row = (id: string) => ({ id, name: id.toUpperCase(), current_price: id.length, price_change_percentage_24h: 1.5, sparkline_in_7d: { price: [1, 2, 3] } });

/** Every list of coins asked for, in order. `answer` says what comes back. */
function gecko(answer: (ids: string[]) => Response = (ids) => Response.json(ids.map(row))) {
  const asked: string[][] = [];
  mock.method(globalThis, 'fetch', async (url: string) => {
    const u = new URL(url);
    if (u.host !== 'api.coingecko.com') return new Response('', { status: 503 });
    const ids = u.searchParams.get('ids')!.split(',');
    asked.push(ids);
    return answer(ids);
  });
  return asked;
}

afterEach(() => {
  mock.restoreAll();
  mock.timers.reset();
});

test('one request for all of a widget\'s coins, answered in the order of its lines', async () => {
  // CoinGecko answers by market value, not in the order asked.
  const asked = gecko((ids) => Response.json(ids.map(row).reverse()));
  const got = await quotes(['ETH', 'Mine=BTC', 'CAKE-COIN', 'bitcoin'], 'AAA');
  assert.deepEqual(asked, [['ethereum', 'bitcoin', 'pancakeswap-token']]);
  assert.deepEqual(got.map((q) => [q.label, q.symbol, q.name, q.price, q.currency]), [
    [undefined, 'ETH', 'ETHEREUM', 8, 'AAA'],
    ['Mine', 'BTC', 'BITCOIN', 7, 'AAA'],
    [undefined, 'CAKE-COIN', 'PANCAKESWAP-TOKEN', 17, 'AAA'],
    [undefined, 'bitcoin', 'BITCOIN', 7, 'AAA'],
  ]);
});

test('a coin CoinGecko doesn\'t know fails alone', async () => {
  gecko((ids) => Response.json(ids.filter((id) => id !== 'solana').map(row)));
  const got = await quotes(['BTC', 'SOL', 'ETH'], 'BBB');
  assert.deepEqual(got.map((q) => q.failed), [undefined, 'no such coin', undefined]);
});

test('only the coins not asked lately go in the next request', async () => {
  const asked = gecko();
  await quotes(['BTC', 'ETH'], 'CCC');
  await quotes(['BTC', 'SOL', 'ETH', 'ADA'], 'CCC');
  await quotes(['ADA', 'BTC'], 'CCC');
  assert.deepEqual(asked, [['bitcoin', 'ethereum'], ['solana', 'cardano']]);
  // Another currency is another price.
  await quotes(['BTC'], 'CCD');
  assert.equal(asked.length, 3);
});

test('two screens at the same moment share the coins they have in common', async () => {
  const asked = gecko();
  const [a, b] = await Promise.all([quotes(['BTC', 'ETH'], 'DDD'), quotes(['ETH', 'SOL'], 'DDD')]);
  assert.deepEqual(asked, [['bitcoin', 'ethereum'], ['solana']]);
  assert.deepEqual([...a, ...b].map((q) => q.failed), [undefined, undefined, undefined, undefined]);
});

test('a failed request says so on each of its coins, and is asked again after 30 seconds', async () => {
  mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  let busy = true;
  const asked = gecko((ids) => (busy ? new Response('', { status: 429 }) : Response.json(ids.map(row))));
  assert.deepEqual((await quotes(['BTC', 'ETH'], 'EEE')).map((q) => q.failed), ['busy, try again soon', 'busy, try again soon']);
  busy = false;
  mock.timers.tick(29_000);
  await quotes(['BTC', 'ETH'], 'EEE');
  assert.equal(asked.length, 1, 'not before 30 seconds');
  mock.timers.tick(2_000);
  assert.deepEqual((await quotes(['BTC', 'ETH'], 'EEE')).map((q) => q.failed), [undefined, undefined]);
  assert.equal(asked.length, 2);
});

test('a widget without coins asks CoinGecko nothing', async () => {
  const asked = gecko();
  await quotes(['AAPL'], 'FFF');
  assert.deepEqual(asked, []);
});
