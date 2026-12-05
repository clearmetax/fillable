import { type Line, type Trade, unmeasured } from './types.js';
import { bhDiscoveries, binomialTail, median, robustZ } from './stats.js';

export interface Headline { postedAt: number; title: string; url: string; source: string }
export interface LeakMeter {
  headline: Headline;
  /** 'net buying' uses individual trades; 'volume' is the candle fallback and says nothing about side. */
  basis: 'net buying' | 'volume';
  netBuyUsd?: number;
  volumeUsd?: number;
  priceChange?: number;
  baselineMedianUsd: number;
  z: number;
  verdict: 'early buying' | 'unusual selling' | 'unusual volume, price up' | 'unusual volume, price down' | 'nothing unusual';
  baselineDays: number;
  /** Wallets that bought early before several headlines more often than chance. Count only. */
  repeatEarlyWallets: number | null;
}
const WINDOW = 2 * 3600;
const DAY = 86400;
export const MIN_BASELINE_DAYS = 5;
export const Z_THRESHOLD = 3;

function netBuy(trades: Trade[], from: number, to: number) {
  let n = 0;
  for (const t of trades) if (t.ts >= from && t.ts < to) n += t.side === 'buy' ? t.volumeUsd : -t.volumeUsd;
  return n;
}

export function leakMeter(trades: Trade[], headlines: Headline[], historyStart: number): Line<LeakMeter> {
  const usable = headlines
    .filter((h) => h.postedAt - WINDOW - MIN_BASELINE_DAYS * DAY >= historyStart)
    .sort((a, b) => b.postedAt - a.postedAt);
  if (!headlines.length) return unmeasured('No headline found for this coin.');
  if (!usable.length) return unmeasured('No headline has enough earlier trade history for a baseline.');
  const h = usable[0]!;
  const baseline: number[] = [];
  for (let d = 1; d <= 14; d++) {
    const from = h.postedAt - WINDOW - d * DAY;
    if (from < historyStart) break;
    // Skip days whose window overlaps another headline's run-up.
    if (headlines.some((o) => o !== h && Math.abs(o.postedAt - (h.postedAt - d * DAY)) < WINDOW)) continue;
    baseline.push(netBuy(trades, from, from + WINDOW));
  }
  if (baseline.length < MIN_BASELINE_DAYS) return unmeasured('Too few clean baseline days.');
  const x = netBuy(trades, h.postedAt - WINDOW, h.postedAt);
  const z = robustZ(x, baseline);
  if (z === null) return unmeasured('The baseline has no variation, so no score is meaningful.');

  // Repeat early buyers across distinct headlines, tested against each wallet's base rate.
  const distinct: Headline[] = [];
  for (const u of usable) if (distinct.every((d) => Math.abs(d.postedAt - u.postedAt) >= DAY)) distinct.push(u);
  let repeat: number | null = null;
  if (distinct.length >= 3) {
    const slots = Math.max(1, Math.floor((trades.reduce((m, t) => Math.max(m, t.ts), h.postedAt) - historyStart) / WINDOW));
    const active = new Map<string, Set<number>>();
    for (const t of trades) {
      if (t.side !== 'buy') continue;
      const s = active.get(t.wallet) ?? new Set<number>();
      s.add(Math.floor((t.ts - historyStart) / WINDOW));
      active.set(t.wallet, s);
    }
    const early = distinct.map((d) => new Set(trades.filter((t) => t.side === 'buy' && t.ts >= d.postedAt - WINDOW && t.ts < d.postedAt).map((t) => t.wallet)));
    const ps: number[] = [];
    for (const [w, s] of active) {
      const hits = early.filter((e) => e.has(w)).length;
      if (hits >= 2) ps.push(binomialTail(hits, distinct.length, Math.min(1, s.size / slots)));
    }
    // Correct over every active wallet, not only the ones that hit.
    const all = ps.concat(Array(Math.max(0, active.size - ps.length)).fill(1));
    repeat = bhDiscoveries(all);
  }
  return {
    measured: true,
    value: {
      headline: h, basis: 'net buying', netBuyUsd: x, baselineMedianUsd: median(baseline), z, baselineDays: baseline.length,
      verdict: z >= Z_THRESHOLD ? 'early buying' : z <= -Z_THRESHOLD ? 'unusual selling' : 'nothing unusual',
      repeatEarlyWallets: repeat,
    },
    coverage: `${baseline.length} baseline days, ${distinct.length} headlines`,
    confidence: baseline.length >= 10 ? 'medium' : 'low',
    caveats: [
      'A publication time is not the first time news was public.',
      'Early buying has many innocent causes and shows nothing about any person.',
    ],
  };
}

export interface VolumeCandle { ts: number; open: number; close: number; volumeUsd: number }
const HOUR = 3600;

/** Fallback when trades do not reach far enough back: compare hourly volume with the same hours on earlier days. */
export function leakMeterFromCandles(candles: VolumeCandle[], headlines: Headline[]): Line<LeakMeter> {
  if (!headlines.length) return unmeasured('No headline found for this coin.');
  if (!candles.length) return unmeasured('No candle history for this pool.');
  const sorted = [...candles].sort((a, b) => a.ts - b.ts);
  const start = sorted[0]!.ts;
  const last = sorted[sorted.length - 1]!.ts + HOUR;
  const slice = (end: number) => sorted.filter((c) => c.ts >= end - WINDOW && c.ts < end);
  const volume = (end: number) => slice(end).reduce((n, c) => n + c.volumeUsd, 0);
  // The window ends on the hour at or before publication, so no later trading leaks into it.
  const endOf = (h: Headline) => Math.floor(h.postedAt / HOUR) * HOUR;
  for (const h of [...headlines].sort((a, b) => b.postedAt - a.postedAt)) {
    const end = endOf(h);
    if (end > last || end - WINDOW - MIN_BASELINE_DAYS * DAY < start) continue;
    const window = slice(end);
    if (!window.length) continue;
    const baseline: number[] = [];
    for (let d = 1; d <= 14; d++) {
      const e = end - d * DAY;
      if (e - WINDOW < start) break;
      if (headlines.some((o) => o !== h && Math.abs(o.postedAt - (h.postedAt - d * DAY)) < WINDOW)) continue;
      baseline.push(volume(e));
    }
    if (baseline.length < MIN_BASELINE_DAYS) continue;
    const x = volume(end);
    const z = robustZ(x, baseline);
    if (z === null) continue;
    const priceChange = window[window.length - 1]!.close / window[0]!.open - 1;
    return {
      measured: true,
      value: {
        headline: h, basis: 'volume', volumeUsd: x, priceChange, baselineMedianUsd: median(baseline), z, baselineDays: baseline.length,
        verdict: z >= Z_THRESHOLD ? (priceChange >= 0 ? 'unusual volume, price up' : 'unusual volume, price down') : 'nothing unusual',
        repeatEarlyWallets: null,
      },
      coverage: `${baseline.length} baseline days, hourly candles, top pool`,
      confidence: 'low',
      caveats: [
        'Measured from total volume because trades did not reach far enough back; volume does not show who was buying.',
        'A publication time is not the first time news was public.',
        'Unusual volume has many innocent causes and shows nothing about any person.',
      ],
    };
  }
  return unmeasured('No headline has enough earlier candle history for a baseline.');
}
