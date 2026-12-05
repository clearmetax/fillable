import { type Line, type Trade, unmeasured } from './types.js';
import { sum } from './stats.js';

export interface Funding { funder: string | null; exchange: boolean }
export interface OutsideMoney {
  outsideShare: number;
  checkedBuyers: number;
  checkedVolumeShare: number;
  returningShare: number;
  /** null when funder links were not checked. */
  linkedShare: number | null;
  unverifiedShare: number;
}
export const MAX_BUYERS = 50;
export const HUB_THRESHOLD = 15;

/** Largest buyers in [windowStart, now]; "seenBefore" are wallets that traded the token earlier. */
export function topBuyers(trades: Trade[], windowStart: number, max = MAX_BUYERS) {
  const by = new Map<string, number>();
  let total = 0;
  for (const t of trades) {
    if (t.side !== 'buy' || t.ts < windowStart) continue;
    by.set(t.wallet, (by.get(t.wallet) ?? 0) + t.volumeUsd);
    total += t.volumeUsd;
  }
  const top = [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, max);
  const seenBefore = new Set(trades.filter((t) => t.ts < windowStart).map((t) => t.wallet));
  return { top, total, seenBefore };
}

export function outsideMoney(
  trades: Trade[], windowStart: number, funding: Map<string, Funding | undefined>, truncated = false,
  max = MAX_BUYERS,
  opts: { prior?: Map<string, boolean | undefined>; linksChecked?: boolean } = {},
): Line<OutsideMoney> {
  const links = opts.linksChecked !== false;
  const { top, total, seenBefore } = topBuyers(trades, windowStart, max);
  if (!top.length || !(total > 0)) return unmeasured('No buys in the window.');
  const funderCount = new Map<string, number>();
  for (const [w] of top) {
    const f = funding.get(w);
    if (f?.funder && !f.exchange) funderCount.set(f.funder, (funderCount.get(f.funder) ?? 0) + 1);
  }
  const buyerSet = new Set(top.map(([w]) => w));
  let outside = 0, returning = 0, linked = 0, unverified = 0;
  for (const [w, usd] of top) {
    const f = funding.get(w);
    if (seenBefore.has(w) || opts.prior?.get(w) === true) { returning += usd; continue; }
    if (opts.prior && opts.prior.get(w) === undefined) { unverified += usd; continue; }
    if (!links) { outside += usd; continue; }
    if (!f) { unverified += usd; continue; }
    const n = f.funder ? (funderCount.get(f.funder) ?? 0) : 0;
    const shared = !!f.funder && !f.exchange && n >= 2 && n <= HUB_THRESHOLD;
    const fundedByBuyer = !!f.funder && buyerSet.has(f.funder);
    if (shared || fundedByBuyer) linked += usd; else outside += usd;
  }
  const checked = sum(top.map(([, v]) => v));
  if (unverified / checked > 0.5) return unmeasured('Buyer histories could not be checked for most buy dollars.');
  const caveats = [
    opts.prior ? '"New" means no trade of this token by that wallet in the previous 29 days.' : '"New" means not seen trading this token earlier in the fetched history.',
    links ? 'Only first-funder links are checked; other links can exist.' : 'Funder links were not checked (no Helius key), so some new wallets may belong together. Read this as an upper bound.',
  ];
  if (truncated) caveats.push('Trade history was cut off at the page limit, so some returning wallets may look new.');
  return {
    measured: true,
    value: {
      outsideShare: outside / checked,
      checkedBuyers: top.length,
      checkedVolumeShare: checked / total,
      returningShare: returning / checked,
      linkedShare: links ? linked / checked : null,
      unverifiedShare: unverified / checked,
    },
    coverage: `${top.length} largest buyers, ${Math.round((checked / total) * 100)}% of buy dollars`,
    confidence: truncated || unverified / checked > 0.2 ? 'low' : links && checked / total > 0.7 ? 'high' : 'medium',
    caveats,
  };
}
