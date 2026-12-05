import { type Line, type Trade, unmeasured } from './types.js';
import { sum } from './stats.js';

export interface FillableHigh {
  entryPriceUsd: number;
  peakPriceUsd: number;
  peakMultiple: number;
  sellUsdNearPeak: number; // sells executed at >= 80% of peak
  cohortUsd: number;
  fillableMultiple: number;
  filledFraction: number; // share of the cohort target that real sells covered
}
export interface FillableInput {
  trades: Trade[];
  callTs: number;
  cohortSize: number;
  sizeUsd: number;
  truncated?: boolean;
}
/** Trades below this size are ignored when picking the peak, so dust cannot set it. */
export const MIN_PEAK_TRADE_USD = 10;

export function fillableHigh(input: FillableInput): Line<FillableHigh> {
  const { trades, callTs, cohortSize, sizeUsd } = input;
  const valid = trades.filter((t) => t.priceUsd > 0 && t.volumeUsd > 0);
  const entryTrades = valid.filter((t) => t.ts >= callTs && t.ts < callTs + 60);
  if (!entryTrades.length) return unmeasured('No trades in the 60 seconds after the call.');
  const tokens = sum(entryTrades.map((t) => t.volumeUsd / t.priceUsd));
  const entry = sum(entryTrades.map((t) => t.volumeUsd)) / tokens;
  const after = valid.filter((t) => t.ts >= callTs + 60);
  const peakPool = after.filter((t) => t.volumeUsd >= MIN_PEAK_TRADE_USD);
  if (!peakPool.length) return unmeasured('No trades after the entry window.');
  const peak = peakPool.reduce((m, t) => Math.max(m, t.priceUsd), 0);
  const sells = after.filter((t) => t.side === 'sell').sort((a, b) => b.priceUsd - a.priceUsd);
  const target = cohortSize * sizeUsd;
  let filled = 0;
  let filledTokens = 0;
  for (const s of sells) {
    if (filled >= target) break;
    const take = Math.min(s.volumeUsd, target - filled);
    filled += take;
    filledTokens += take / s.priceUsd;
  }
  if (!(filled > 0)) return unmeasured('No sells after the entry window.');
  const caveats = ['Upper bound: extra sellers would have pushed the price down.'];
  if (filled < target) caveats.push('Real sells did not cover the whole cohort.');
  if (input.truncated) caveats.push('Trade history was cut off at the page limit.');
  return {
    measured: true,
    value: {
      entryPriceUsd: entry,
      peakPriceUsd: peak,
      peakMultiple: peak / entry,
      sellUsdNearPeak: sum(sells.filter((s) => s.priceUsd >= 0.8 * peak).map((s) => s.volumeUsd)),
      cohortUsd: target,
      fillableMultiple: filled / filledTokens / entry,
      filledFraction: filled / target,
    },
    coverage: `${after.length} trades after entry, ${sells.length} sells`,
    confidence: input.truncated || filled < target ? 'low' : entryTrades.length >= 5 ? 'high' : 'medium',
    caveats,
  };
}
