import { type Line, unmeasured } from './types.js';

export interface ExitQuote { fraction: number; markUsd: number; outUsd: number; ratio: number }
export interface Doorway { positionUsd: number; quotes: ExitQuote[]; route: string }

export function doorway(positionUsd: number, quoted: { fraction: number; outUsd: number | null }[], route: string): Line<Doorway> {
  const quotes = quoted
    .filter((q): q is { fraction: number; outUsd: number } => q.outUsd !== null && q.outUsd >= 0)
    .map((q) => ({ fraction: q.fraction, markUsd: positionUsd * q.fraction, outUsd: q.outUsd, ratio: q.outUsd / (positionUsd * q.fraction) }));
  if (!quotes.length) return unmeasured('No executable sell route was returned.');
  const caveats = ['A quote is a snapshot; the price can move before a sale lands.'];
  if (quotes.some((q) => q.ratio > 1.05)) caveats.push('Quote exceeds the mark by over 5%, so the mark may be stale.');
  if (quotes.length < quoted.length) caveats.push('One sell size had no route.');
  return {
    measured: true,
    value: { positionUsd, quotes, route },
    coverage: `${quotes.length} of ${quoted.length} sell sizes quoted`,
    confidence: caveats.length > 1 ? 'low' : 'high',
    caveats,
  };
}
