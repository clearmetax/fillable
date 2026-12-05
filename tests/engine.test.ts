import { exitCeiling } from '../src/service/market.js';
import { describe, expect, it } from 'vitest';
import { bothLegs } from '../src/engine/bothLegs.js';
import { doorway } from '../src/engine/doorway.js';
import { fillableHigh } from '../src/engine/fillableHigh.js';
import { leakMeter, leakMeterFromCandles } from '../src/engine/leakMeter.js';
import { outsideMoney, type Funding } from '../src/engine/outsideMoney.js';
import { bhDiscoveries, binomialTail, robustZ } from '../src/engine/stats.js';
import type { Trade } from '../src/engine/types.js';

const t = (ts: number, side: 'buy' | 'sell', priceUsd: number, volumeUsd: number, wallet = 'w'): Trade => ({ ts, side, priceUsd, volumeUsd, wallet, tx: `${ts}${wallet}` });

describe('stats', () => {
  it('computes tails, z and discoveries', () => {
    expect(binomialTail(2, 2, 0.5)).toBeCloseTo(0.25);
    expect(binomialTail(0, 5, 0.1)).toBe(1);
    expect(robustZ(10, [1, 1, 1])).toBeNull();
    expect(robustZ(5, [1, 2, 3])).toBeCloseTo(3 / 1.4826);
    expect(bhDiscoveries([0.001, 0.9, 0.8])).toBe(1);
  });
});

describe('fillable high', () => {
  const trades = [t(1000, 'buy', 1, 100), t(1100, 'sell', 10, 200), t(1200, 'sell', 5, 300), t(1300, 'sell', 9, 100), t(1400, 'buy', 12, 5)];
  it('walks sells from the top and ignores dust for the peak', () => {
    const r = fillableHigh({ trades, callTs: 1000, cohortSize: 4, sizeUsd: 100 });
    expect(r.value!.peakMultiple).toBe(10);
    expect(r.value!.sellUsdNearPeak).toBe(300);
    // 200 @10 + 100 @9 + 100 @5
    expect(r.value!.fillableMultiple).toBeCloseTo(400 / (20 + 100 / 9 + 20));
    expect(r.value!.filledFraction).toBe(1);
  });
  it('flags an unfilled cohort', () => {
    const r = fillableHigh({ trades, callTs: 1000, cohortSize: 100, sizeUsd: 100 });
    expect(r.value!.filledFraction).toBeCloseTo(0.06);
    expect(r.confidence).toBe('low');
  });
  it('refuses without an entry', () => expect(fillableHigh({ trades, callTs: 10, cohortSize: 1, sizeUsd: 1 }).measured).toBe(false));
});

describe('doorway', () => {
  it('divides the quote by the mark', () => {
    const r = doorway(1000, [{ fraction: 0.25, outUsd: 240 }, { fraction: 1, outUsd: 700 }], 'x');
    expect(r.value!.quotes.map((q) => q.ratio)).toEqual([0.96, 0.7]);
  });
  it('says when there is no route', () => expect(doorway(1000, [{ fraction: 1, outUsd: null }], 'x').measured).toBe(false));
});

describe('outside money', () => {
  const trades = [t(10, 'buy', 1, 50, 'old'), t(100, 'buy', 1, 100, 'old'), t(101, 'buy', 1, 100, 'a'), t(102, 'buy', 1, 100, 'b'), t(103, 'buy', 1, 100, 'c'), t(104, 'buy', 1, 100, 'd')];
  const f = new Map<string, Funding>([['a', { funder: 'x', exchange: false }], ['b', { funder: 'x', exchange: false }], ['c', { funder: 'cex', exchange: true }], ['d', { funder: 'a', exchange: false }]]);
  it('separates returning, linked and outside dollars', () => {
    const v = outsideMoney(trades, 100, f).value!;
    expect([v.returningShare, v.linkedShare, v.outsideShare]).toEqual([0.2, 0.6, 0.2]);
  });
  it('uses wallet history and says links were not checked', () => {
    const prior = new Map([['a', true], ['b', false], ['c', false], ['d', false]]);
    const v = outsideMoney(trades, 100, new Map(), false, undefined, { prior, linksChecked: false });
    expect([v.value!.returningShare, v.value!.outsideShare, v.value!.linkedShare]).toEqual([0.4, 0.6, null]);
    expect(v.caveats.join(' ')).toMatch(/upper bound/);
    expect(outsideMoney(trades, 100, new Map(), false, undefined, { prior: new Map(), linksChecked: false }).measured).toBe(false);
  });
  it('refuses when funding is mostly unknown', () => expect(outsideMoney(trades, 100, new Map()).measured).toBe(false));
});

describe('both legs', () => {
  it('multiplies back to the dollar return', () => {
    const v = bothLegs({ tokenUsd: { start: 1, end: 1.5 }, quoteUsd: { start: 100, end: 120 }, share: { start: 100, end: 110 }, quoteSymbol: 'X', hours: 24 }).value!;
    expect((1 + v.tokenVsQuote) * (1 + v.share!) * (1 + v.premium!) - 1).toBeCloseTo(v.returnUsd);
  });
});

describe('leak meter', () => {
  const day = 86400, posted = 20 * day;
  const trades: Trade[] = [];
  for (let d = 1; d <= 14; d++) trades.push(t(posted - d * day - 3600, 'buy', 1, 100 + d * 3, `base${d}`));
  trades.push(t(posted - 3600, 'buy', 1, 5000, 'early'));
  const h = { postedAt: posted, title: 't', url: 'https://x.y', source: 's' };
  it('scores the run-up against earlier days', () => {
    const v = leakMeter(trades, [h], 0).value!;
    expect(v.verdict).toBe('early buying');
    expect(v.repeatEarlyWallets).toBeNull();
    expect(JSON.stringify(v)).not.toContain('early"');
  });
  it('refuses without headlines or baseline', () => {
    expect(leakMeter(trades, [], 0).measured).toBe(false);
    expect(leakMeter(trades, [h], posted - day).measured).toBe(false);
  });
});

describe('leak meter from candles', () => {
  const posted = 20 * 86400 + 1800;
  const candles = Array.from({ length: 20 * 24 }, (_, i) => ({ ts: i * 3600, open: 1, close: 1, volumeUsd: 100 + (Math.floor(i / 24) % 5) }));
  const end = 20 * 86400;
  for (const c of candles) if (c.ts >= end - 7200) { c.volumeUsd = 5000; c.close = 1.2; }
  const h = { postedAt: posted, title: 't', url: 'https://x.y', source: 's' };
  it('flags a volume surge and labels it as volume', () => {
    const v = leakMeterFromCandles(candles, [h]).value!;
    expect([v.basis, v.verdict, v.volumeUsd, v.netBuyUsd]).toEqual(['volume', 'unusual volume, price up', 10000, undefined]);
  });
  it('refuses without enough candle days', () => expect(leakMeterFromCandles(candles.filter((c) => c.ts > end - 3 * 86400), [h]).measured).toBe(false));
});

describe('exit ceiling', () => {
  it('narrows the largest sale that keeps 95%', async () => {
    // Pool where the share returned is 1 - size / 100000, so 95% is kept up to $5,000.
    const p = { sellQuote: async (_t: unknown, raw: bigint) => { const usd = Number(raw) / 1e6; return usd * (1 - usd / 100000); } } as any;
    const curve = [100, 1000, 10000].map((positionUsd) => ({ positionUsd, ratio: 1 - positionUsd / 100000 }));
    const c = await exitCeiling(p, { mint: 'm', decimals: 6, priceUsd: 1 }, curve);
    expect(c.bound).toBe('about'); expect(c.usd).toBeGreaterThan(4000); expect(c.usd).toBeLessThanOrEqual(5000);
  });
});
