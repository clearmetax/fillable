import { type Line, unmeasured } from './types.js';

export interface PricePoint { start: number; end: number }
export interface BothLegs {
  quoteSymbol: string;
  hours: number;
  returnUsd: number;
  tokenVsQuote: number;
  quoteUsd: number;
  /** Present only when a real share price was supplied. */
  share?: number;
  premium?: number;
}
const ret = (p: PricePoint) => p.end / p.start - 1;
const ok = (p: PricePoint) => p.start > 0 && p.end > 0;

/**
 * (1 + R_usd) = (1 + r_ratio)(1 + r_quote), and for a stock quote
 * (1 + r_quote) = (1 + r_share)(1 + r_premium).
 * `share` prices must already be multiplied by the token's share multiplier.
 */
export function bothLegs(a: {
  tokenUsd: PricePoint; quoteUsd: PricePoint; quoteSymbol: string; hours: number; share?: PricePoint;
}): Line<BothLegs> {
  if (!ok(a.tokenUsd) || !ok(a.quoteUsd)) return unmeasured('Price history is missing for one leg.');
  const R = ret(a.tokenUsd);
  const q = ret(a.quoteUsd);
  const value: BothLegs = {
    quoteSymbol: a.quoteSymbol, hours: a.hours, returnUsd: R, quoteUsd: q, tokenVsQuote: (1 + R) / (1 + q) - 1,
  };
  const caveats: string[] = [];
  if (a.share && ok(a.share)) {
    value.share = ret(a.share);
    value.premium = (1 + q) / (1 + value.share) - 1;
  } else {
    caveats.push('No real share price source is configured, so the quote leg is not split further.');
  }
  return { measured: true, value, coverage: `${a.hours}h window, top pool`, confidence: 'high', caveats };
}
