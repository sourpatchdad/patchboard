import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { sourceOf } from '../markets.ts';

test('coin tickers people type go to CoinGecko, the rest to stocks', () => {
  assert.deepEqual(sourceOf('BTC'), { kind: 'coin', id: 'bitcoin' });
  assert.deepEqual(sourceOf('xmr'), { kind: 'coin', id: 'monero' });
  // Nano trades as XNO; without the entry it was asked of the stock feed.
  assert.deepEqual(sourceOf('XNO'), { kind: 'coin', id: 'nano' });
  assert.deepEqual(sourceOf('nano'), { kind: 'coin', id: 'nano' });
  assert.deepEqual(sourceOf('AAPL'), { kind: 'stock', symbol: 'AAPL' });
  assert.deepEqual(sourceOf('EUR/USD'), { kind: 'fx', from: 'EUR', to: 'USD' });
});
