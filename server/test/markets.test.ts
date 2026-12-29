import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { symbolsField } from '../../shared/fields.ts';
import { COINS, parseLine, SHARED, sourceOf } from '../markets.ts';

test('coin tickers people type go to CoinGecko, the rest to stocks', () => {
  assert.deepEqual(sourceOf('BTC'), { kind: 'coin', id: 'bitcoin' });
  assert.deepEqual(sourceOf('xmr'), { kind: 'coin', id: 'monero' });
  // Nano trades as XNO; without the entry it was asked of the stock feed.
  assert.deepEqual(sourceOf('XNO'), { kind: 'coin', id: 'nano' });
  // NANO is Forge Nano on Nasdaq, so the coin's name stays with the stock.
  assert.deepEqual(sourceOf('nano'), { kind: 'stock', symbol: 'NANO' });
  assert.deepEqual(sourceOf('AAPL'), { kind: 'stock', symbol: 'AAPL' });
  assert.deepEqual(sourceOf('EUR/USD'), { kind: 'fx', from: 'EUR', to: 'USD' });
});

// Stocks and funds that share a ticker, or a CoinGecko name, with a coin. From
// Nasdaq Trader's symbol directory and Yahoo Finance on 2026-12-28.
const LISTED: Record<string, string> = {
  ARB: 'AltShares Merger Arbitrage ETF',
  ATOM: 'Atomera',
  BDX: 'Becton Dickinson',
  BGB: 'Blackstone Strategic Credit 2027 Term Fund',
  CAKE: 'Cheesecake Factory',
  CC: 'Chemours',
  DASH: 'DoorDash',
  GRAM: 'Gold Flora',
  GT: 'Goodyear',
  JAAA: 'Janus Henderson AAA CLO ETF',
  JUST: 'Goldman Sachs JUST U.S. Large Cap Equity ETF',
  LEO: 'BNY Mellon Strategic Municipals',
  LIT: 'Global X Lithium & Battery Tech ETF',
  M: "Macy's",
  NANO: 'Forge Nano',
  NEAR: 'iShares Short Duration Bond Active ETF',
  PAXG: 'Pine Tree Acquisition',
  PI: 'Impinj',
  PUMP: 'ProPetro',
  QNT: 'Quantinuum',
  RAIN: 'Rain Enhancement Technologies',
  SKY: 'Champion Homes',
  STRK: 'Strategy preferred stock',
  SUI: 'Sun Communities',
  U: 'Unity Software',
  USDE: 'StablecoinX',
  USTB: 'VictoryShares Short-Term Bond ETF',
  VVV: 'Valvoline',
};

test('a listed stock or fund never turns into a coin', () => {
  for (const [symbol, name] of Object.entries(LISTED)) {
    assert.ok(!(symbol in COINS), `${symbol} is ${name}`);
    assert.deepEqual(sourceOf(symbol), { kind: 'stock', symbol }, name);
    assert.deepEqual(sourceOf(symbol.toLowerCase()), { kind: 'stock', symbol }, name);
  }
  for (const symbol of Object.keys(SHARED)) assert.ok(symbol in LISTED, `${symbol} is in the list above`);
});

test('what went to stocks, indexes, funds and currencies still does', () => {
  for (const symbol of ['AAPL', 'VTI', '^GSPC', 'BRK-B', 'COIN', 'EURUSD=X', 'CAKE-USD', 'DASH-USD', 'USUAL-USD', 'NOPE-COIN', '-COIN']) assert.deepEqual(sourceOf(symbol), { kind: 'stock', symbol });
  assert.deepEqual(sourceOf('mnt/usd'), { kind: 'fx', from: 'MNT', to: 'USD' });
});

test('the coins that worked before the top 100 still do, by ticker and by name', () => {
  const before = {
    BTC: 'bitcoin', ETH: 'ethereum', SOL: 'solana', XRP: 'ripple', ADA: 'cardano', DOGE: 'dogecoin', LTC: 'litecoin', DOT: 'polkadot', XMR: 'monero',
    BNB: 'binancecoin', AVAX: 'avalanche-2', LINK: 'chainlink', TRX: 'tron', XLM: 'stellar', BCH: 'bitcoin-cash', USDT: 'tether', USDC: 'usd-coin',
  };
  for (const [ticker, id] of Object.entries(before)) {
    assert.deepEqual(sourceOf(ticker), { kind: 'coin', id });
    assert.deepEqual(sourceOf(id.toUpperCase()), { kind: 'coin', id });
  }
});

test('every coin in the tables is reached by something the field accepts', () => {
  const reach = (typed: string, id: string) => {
    assert.equal(symbolsField.check(typed), typed);
    assert.deepEqual(sourceOf(typed), { kind: 'coin', id });
  };
  for (const [ticker, id] of Object.entries(COINS)) {
    reach(ticker, id);
    reach(`${ticker}-COIN`, id);
  }
  for (const [ticker, id] of Object.entries(SHARED)) reach(`${ticker}-COIN`, id);
  reach('FIGURE-HELOC', 'figure-heloc');
  reach('BIANRENSHENG', 'bianrensheng');
  assert.deepEqual(sourceOf('pancakeswap-token'), { kind: 'coin', id: 'pancakeswap-token' });
  const ids = [...Object.values(COINS), ...Object.values(SHARED)];
  assert.equal(new Set(ids).size, ids.length, 'one ticker a coin');
});

test('a label keeps its line, whichever form follows it', () => {
  assert.deepEqual(parseLine('Dash=DASH-USD'), { label: 'Dash', symbol: 'DASH-USD' });
  assert.deepEqual(parseLine('Pancake=CAKE-COIN'), { label: 'Pancake', symbol: 'CAKE-COIN' });
  assert.equal(symbolsField.check('Pancake = cake-coin'), 'Pancake=CAKE-COIN');
});
