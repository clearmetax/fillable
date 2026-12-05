import { randomUUID } from 'node:crypto';
import { bothLegs } from '../engine/bothLegs.js';
import { doorway } from '../engine/doorway.js';
import { fillableHigh } from '../engine/fillableHigh.js';
import { leakMeter, leakMeterFromCandles } from '../engine/leakMeter.js';
import { outsideMoney, topBuyers } from '../engine/outsideMoney.js';
import type { Receipt, Tier } from '../engine/receipt.js';
import { type Line, unmeasured } from '../engine/types.js';
import { type Provider, type TokenInfo, UserError } from '../providers/types.js';

export interface ReceiptRequest { mint: string; positionUsd: number; hours: number; callTs?: number; cohortSize: number; sizeUsd: number }

const duration = (s: number) => (s >= 5400 ? `${Math.round(s / 3600)} hours` : `${Math.max(1, Math.round(s / 60))} minutes`);

/** A failed line is reported as unmeasured; it never takes down the rest of the receipt. */
async function safe<T>(fn: () => Promise<Line<T>>): Promise<Line<T>> {
  try { return await fn(); } catch (e) {
    if (e instanceof UserError && e.status === 503) throw e;
    if (!(e instanceof UserError)) console.error('line failed:', (e as Error).message);
    return unmeasured(e instanceof UserError ? e.message : 'This line failed to compute.');
  }
}
export async function exitLine(p: Provider, token: TokenInfo, positionUsd: number) {
  const quoted = [];
  for (const fraction of [0.25, 1]) {
    const raw = BigInt(Math.floor(((positionUsd * fraction) / token.priceUsd) * 10 ** token.decimals));
    quoted.push({ fraction, outUsd: await p.sellQuote(token, raw) });
  }
  return doorway(positionUsd, quoted, p.route);
}
export async function buildReceipt(p: Provider, tier: Tier, q: ReceiptRequest, dataMode: 'live' | 'synthetic', now = Math.floor(Date.now() / 1000)): Promise<Receipt> {
  const token = await p.token(q.mint);
  const lines: Receipt['lines'] = {
    doorway: await safe(() => exitLine(p, token, q.positionUsd)),
    bothLegs: await safe(async () => bothLegs({ ...(await p.legs(token, q.hours)), quoteSymbol: token.quoteSymbol, hours: q.hours })),
  };
  if (tier === 'full') {
    let history: Awaited<ReturnType<Provider['trades']>> | undefined;
    let failure = 'Trade history is unavailable.';
    try {
      const since = Math.min(now - 15 * 86400, q.callTs ?? now);
      history = await p.trades(q.mint, Math.max(since, now - 30 * 86400));
    } catch (e) {
      if (e instanceof UserError && e.status === 503) throw e;
      if (e instanceof UserError) failure = e.message;
    }
    const h = history;
    lines.fillableHigh = await safe(async () => {
      if (!q.callTs) return unmeasured('No call time was given.');
      if (!h) return unmeasured(failure);
      if (q.callTs < h.historyStart) return unmeasured('The call is older than the available trade history.');
      return fillableHigh({ trades: h.trades, callTs: q.callTs, cohortSize: q.cohortSize, sizeUsd: q.sizeUsd, truncated: false });
    });
    lines.outsideMoney = await safe(async () => {
      if (!h) return unmeasured(failure);
      const history = p.historyCheckAvailable;
      if (!history && !p.fundingAvailable) return unmeasured('Needs a CoinGecko Analyst key (wallet history) or a Helius key.');
      // With per-wallet history checks the window can shrink to what the trades cover.
      const windowStart = history ? Math.max(now - 86400, h.historyStart) : now - 86400;
      if (!history && h.historyStart > windowStart - 86400) return unmeasured('Less than a day of earlier history, so new wallets cannot be told from returning ones.');
      const { top, seenBefore } = topBuyers(h.trades, windowStart);
      const need = top.map(([w]) => w).filter((w) => !seenBefore.has(w));
      const prior = history ? new Map<string, boolean | undefined>() : undefined;
      const funding = new Map();
      for (let i = 0; i < need.length; i += 10) await Promise.all(need.slice(i, i + 10).map(async (w) => {
        const before = prior ? await p.tradedBefore(w, q.mint, windowStart - 29 * 86400, windowStart - 1) : undefined;
        prior?.set(w, before);
        if (p.fundingAvailable && before !== true) funding.set(w, await p.funding(w).catch(() => undefined));
      }));
      const line = outsideMoney(h.trades, windowStart, funding, history ? false : h.truncated, undefined, { prior, linksChecked: p.fundingAvailable });
      if (line.measured) line.coverage += `, last ${duration(now - windowStart)}`;
      return line;
    });
    lines.leakMeter = await safe(async () => {
      if (!token.coinId) return unmeasured('This token is not a listed coin, so it has no news feed.');
      const headlines = (await p.headlines(token.coinId)).filter((x) => x.postedAt <= now);
      if (h) {
        const exact = leakMeter(h.trades, headlines, h.historyStart);
        if (exact.measured) return exact;
      }
      return leakMeterFromCandles(await p.volumeCandles(token), headlines);
    });
  }
  const note = p.tradeNote;
  if (note) for (const l of [lines.fillableHigh, lines.outsideMoney, lines.leakMeter?.value?.basis === 'volume' ? undefined : lines.leakMeter]) if (l?.measured) { l.caveats.push(note); l.confidence = 'low'; }
  return {
    version: 1, id: randomUUID(), tier, mint: q.mint, symbol: token.symbol, issuedAt: new Date(now * 1000).toISOString(), dataMode, lines,
    providerCalls: p.calls, attribution: p.attribution,
    disclaimer: 'Measurements, not financial advice. Nothing here accuses any person or wallet.',
  };
}
