// Deterministic made-up market data, so the app and tests run with no keys. Contains no provider data.
import { createHash } from 'node:crypto';
import type { Trade } from '../engine/types.js';
import type { Provider, TokenInfo } from './types.js';

function rng(seed: string) {
  let s = createHash('sha256').update(seed).digest().readUInt32LE(0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
export class SyntheticProvider implements Provider {
  readonly attribution = 'Synthetic sample data, not market data';
  calls = 0;
  route = 'Synthetic pool';
  fundingAvailable = true;
  historyCheckAvailable = true;
  constructor(private now = () => Math.floor(Date.now() / 1000)) {}
  private hour() { return Math.floor(this.now() / 3600) * 3600; }
  async token(mint: string): Promise<TokenInfo> {
    this.calls++;
    const r = rng(mint);
    return { mint, symbol: `SYN${mint.slice(0, 3).toUpperCase()}`, decimals: 6, priceUsd: 0.001 + r() * 0.05, pool: `pool-${mint.slice(0, 8)}`, quoteSymbol: 'SOL', coinId: `synthetic-${mint.slice(0, 6)}` };
  }
  async trades(mint: string, sinceTs: number) {
    this.calls += 8;
    const end = this.hour();
    const start = end - 20 * 86400;
    const r = rng(`t${mint}`);
    const base = (await this.token(mint)).priceUsd;
    const trades: Trade[] = [];
    const news = this.headlineTimes();
    for (let ts = start, i = 0; ts < end; ts += 25 + Math.floor(r() * 30), i++) {
      const hype = news.some((n) => ts >= n - 7200 && ts < n);
      const wave = 1 + 0.5 * Math.sin((ts - start) / 90000) + 0.2 * r();
      trades.push({ ts, side: r() < (hype ? 0.9 : 0.5) ? 'buy' : 'sell', priceUsd: base * wave, volumeUsd: 15 + r() ** 3 * (hype ? 2500 : 600), wallet: `w${Math.floor(r() * (hype ? 40 : 600))}-${mint.slice(0, 4)}`, tx: `tx${i}` });
    }
    return { trades: trades.filter((t) => t.ts >= Math.max(start, sinceTs)), truncated: false, historyStart: Math.max(start, sinceTs) };
  }
  private headlineTimes() { const d = Math.floor(this.now() / 86400) * 86400; return [d - 2 * 86400, d - 5 * 86400, d - 8 * 86400]; }
  async legs(token: TokenInfo, _hours: number) {
    this.calls += 2;
    const r = rng(`l${token.mint}${this.hour()}`);
    return { tokenUsd: { start: token.priceUsd, end: token.priceUsd * (0.7 + r() * 0.8) }, quoteUsd: { start: 150, end: 150 * (0.95 + r() * 0.1) } };
  }
  async headlines(_coinId: string) {
    this.calls++;
    return this.headlineTimes().map((postedAt, i) => ({ postedAt, title: `Synthetic headline ${i + 1}`, url: 'https://example.com/synthetic', source: 'synthetic' }));
  }
  async sellQuote(token: Pick<TokenInfo, 'mint' | 'decimals' | 'priceUsd'>, raw: bigint) {
    const tokens = Number(raw) / 10 ** token.decimals;
    const reserveUsd = 4000 + rng(`q${token.mint}`)() * 60000;
    const x = reserveUsd / token.priceUsd;
    return (reserveUsd * tokens * 0.997) / (x + tokens * 0.997);
  }
  private sample(i: number) {
    const r = rng(`s${i}`);
    const mint = `Sample${'ABCDEFGHJK'[i]}1111111111111111111111111111111111`.slice(0, 43);
    return { mint, symbol: `SYN${'ABCDEFGHJK'[i]}`, name: `Sample token ${i + 1}`, image: null, decimals: 6, priceUsd: 0.001 + r() * 0.05, liquidityUsd: 8000 + r() * 90000, volume24hUsd: 5000 + r() * 400000, change24h: r() - 0.4, buyers24h: 50 + Math.floor(r() * 500), sellers24h: 50 + Math.floor(r() * 500) };
  }
  async search(query: string) {
    this.calls++;
    return Array.from({ length: 10 }, (_, i) => this.sample(i)).filter((t) => `${t.symbol} ${t.name}`.toLowerCase().includes(query.toLowerCase())).slice(0, 8);
  }
  async trending() { this.calls++; return Array.from({ length: 10 }, (_, i) => this.sample(i)); }
  async tokens(mints: string[]) {
    this.calls++;
    return mints.map((mint, i) => ({ ...this.sample(i % 10), mint }));
  }
  async wallet(address: string) {
    this.calls++;
    const r = rng(`w${address}`);
    const holdings = Array.from({ length: 4 }, (_, i) => { const t = this.sample(i); const valueUsd = 50 + r() * 3000; return { mint: t.mint, symbol: t.symbol, image: null, decimals: t.decimals, raw: String(Math.floor((valueUsd / t.priceUsd) * 10 ** t.decimals)), valueUsd, priceUsd: t.priceUsd, native: false }; });
    return { totalValueUsd: holdings.reduce((s, h) => s + h.valueUsd, 0), totalHoldings: holdings.length, holdings };
  }
  async pnl(address: string) {
    this.calls++;
    const w = await this.wallet(address);
    return { realizedUsd: 420, unrealizedUsd: 900, byMint: Object.fromEntries(w.holdings.map((h) => [h.mint, { unrealizedUsd: h.valueUsd * 0.3, averageBuyUsd: h.priceUsd * 0.7 }])) };
  }
  async assets() {
    this.calls++;
    return [{ id: 'sample-stock', symbol: 'SMPL', name: 'Sample Stock', type: 'stock', image: null, priceUsd: 100, volume24hUsd: 1_000_000, change24h: 0.01 }];
  }
  async wrappers(_assetId: string) {
    this.calls += 2;
    return [0, 1].map((i) => ({ coinId: `sample-stock-issuer${i}`, mint: this.sample(i).mint }));
  }
  async liquidity(token: TokenInfo) {
    this.calls++;
    const ts = this.hour();
    return { pools: 1, since: ts - 7 * 86400, truncated: false, addedUsd: 2000, removedUsd: 9000, events: [{ ts: ts - 3600, kind: 'remove' as const, usd: 9000, wallet: `lp-${token.mint.slice(0, 4)}`, tx: 'sampletx', holderShare: 0.12 }] };
  }
  async venues(token: TokenInfo) {
    this.calls += 2;
    return { pools: [{ dex: 'Sample DEX', pair: `${token.symbol} / SOL`, liquidityUsd: 50000, volume24hUsd: 20000 }], exchanges: [{ name: 'Sample Exchange', target: 'USDT', volume24hUsd: 100000, depthDownUsd: 5000 }] };
  }
  async context(token: TokenInfo) {
    this.calls += 3;
    const r = rng(`c${token.mint}`);
    return { name: `Sample ${token.symbol}`, image: null, marketCapUsd: 1e5 + r() * 1e7, fdvUsd: 2e5 + r() * 1e7, liquidityUsd: 1e4 + r() * 1e5, volume24hUsd: 1e4 + r() * 1e6, holders: 300 + Math.floor(r() * 9000), top10Share: 0.1 + r() * 0.6, holdersChange7d: r() * 0.2 - 0.05, gtScore: 40 + r() * 55, mintAuthority: 'no', freezeAuthority: 'no' };
  }
  async volumeCandles(token: TokenInfo) {
    const { trades } = await this.trades(token.mint, 0);
    const by = new Map<number, { ts: number; open: number; close: number; volumeUsd: number }>();
    for (const t of trades) {
      const ts = Math.floor(t.ts / 3600) * 3600;
      const c = by.get(ts) ?? { ts, open: t.priceUsd, close: t.priceUsd, volumeUsd: 0 };
      c.close = t.priceUsd; c.volumeUsd += t.volumeUsd; by.set(ts, c);
    }
    return [...by.values()];
  }
  async tradedBefore(wallet: string, _mint: string, _from: number, _to: number) {
    this.calls++;
    return rng(`p${wallet}`)() < 0.3;
  }
  async funding(wallet: string) {
    const r = rng(`f${wallet}`);
    const v = r();
    return { funder: v < 0.15 ? 'cluster-funder' : `funder-${wallet}`, exchange: v > 0.9 };
  }
}
