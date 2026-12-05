import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { Config } from '../server/config.js';
import type { Store } from '../server/store.js';
import type { Asset, LpEvent, LpFlow, WalletPnl, Wrapper, Exchange, MarketToken, PoolVenue, RadarView, TokenContext, TokenHit, TrendingToken, Venues, Wallet } from './market.js';
import type { Trade } from '../engine/types.js';
import { type Provider, type TokenInfo, UserError } from './types.js';

const BASES = {
  pro: 'https://pro-api.coingecko.com/api/v3',
  demo: 'https://api.coingecko.com/api/v3',
  public: 'https://api.geckoterminal.com/api/v2',
} as const;
type Plan = keyof typeof BASES;
const POOL_PAGE = 300;
/** Remembered across requests so a Demo key is only detected once. */
let detected: Plan | undefined;
/** The keyless API is tightly rate limited, so calls to it are spaced out process-wide. */
let publicQueue: Promise<void> = Promise.resolve();
const publicSlot = () => { const mine = publicQueue; publicQueue = mine.then(() => new Promise((r) => setTimeout(r, 2200))); return mine; };
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

export function seal(key: Buffer, data: unknown): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(JSON.stringify(data)), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}
export function open(key: Buffer, buf: Buffer): unknown {
  const d = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString());
}

export function parseTrade(mint: string, a: any): Trade | null {
  const buy = a?.to_token_address === mint;
  if (!buy && a?.from_token_address !== mint) return null;
  const t: Trade = {
    ts: Math.floor(Date.parse(a.block_timestamp) / 1000),
    side: buy ? 'buy' : 'sell',
    priceUsd: Number(buy ? a.price_to_in_usd : a.price_from_in_usd),
    volumeUsd: Number(a.volume_in_usd),
    wallet: String(a.tx_from_address),
    tx: String(a.tx_hash),
  };
  return Number.isFinite(t.ts) && t.priceUsd > 0 && t.volumeUsd > 0 ? t : null;
}

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const picture = (v: unknown) => (typeof v === 'string' && v.startsWith('https://') ? v : null);

/** One row per base token, keeping its deepest pool. */
export function parsePools(body: any): TrendingToken[] {
  const tokens = new Map<string, any>((body?.included ?? []).map((i: any) => [i.id, i.attributes]));
  const best = new Map<string, TrendingToken>();
  for (const p of body?.data ?? []) {
    const t = tokens.get(p.relationships?.base_token?.data?.id);
    const priceUsd = num(p.attributes?.base_token_price_usd);
    if (!t?.address || !priceUsd || !Number.isInteger(t.decimals)) continue;
    const liquidityUsd = num(p.attributes.reserve_in_usd);
    const prev = best.get(t.address);
    if (prev && (prev.liquidityUsd ?? 0) >= (liquidityUsd ?? 0)) continue;
    const h24 = p.attributes.transactions?.h24;
    const change = num(p.attributes.price_change_percentage?.h24);
    best.set(t.address, {
      mint: t.address, symbol: String(t.symbol).slice(0, 20), name: String(t.name).slice(0, 60), image: picture(t.image_url), decimals: t.decimals, priceUsd,
      liquidityUsd, volume24hUsd: num(p.attributes.volume_usd?.h24), change24h: change === null ? null : change / 100,
      buyers24h: num(h24?.buyers), sellers24h: num(h24?.sellers),
    });
  }
  return [...best.values()];
}

const SOL_MINT = 'So11111111111111111111111111111111111111112';

export function parseWallet(body: any): Wallet {
  const a = body?.data?.attributes;
  const holdings = (a?.balances ?? []).flatMap((b: any) => {
    const native = b.token_type === 'native';
    const mint = native ? SOL_MINT : String(b.address ?? '');
    const valueUsd = num(b.value_usd), priceUsd = num(b.price_usd);
    if (!mint || !valueUsd || !priceUsd || !Number.isInteger(b.decimals) || !/^\d+$/.test(String(b.balance_raw))) return [];
    return [{ mint, symbol: String(b.symbol ?? '?').slice(0, 20), image: null, decimals: b.decimals, raw: String(b.balance_raw), valueUsd, priceUsd, native }];
  });
  return { totalValueUsd: num(a?.total_value_usd) ?? 0, totalHoldings: num(a?.total_holdings) ?? holdings.length, holdings };
}

const POOL_LISTS: Record<Exclude<RadarView, 'screen'>, [string, number]> = {
  trending: ['trending_pools?include=base_token,quote_token&page=1&duration=24h', 300],
  new: ['new_pools?include=base_token,quote_token&page=1', 60],
  volume: ['pools?include=base_token,quote_token&page=1&sort=h24_volume_usd_desc', 300],
};

const LP_DEXES = new Set(['pumpswap', 'meteora-damm-v2']);
const LP_WINDOW = 7 * 86400;
/** Coin id to Solana mint. Large and slow-changing, so parsed once and kept in memory. */
let platforms: { at: number; map: Map<string, string> } | undefined;

export function parsePnl(body: any): WalletPnl {
  const a = body?.data?.attributes;
  const byMint: WalletPnl['byMint'] = {};
  for (const t of a?.token_stats ?? []) if (t?.address) byMint[t.address] = { unrealizedUsd: num(t.unrealized_pnl_usd), averageBuyUsd: num(t.average_buy_price_usd) };
  return { realizedUsd: num(a?.total_realized_pnl_usd), unrealizedUsd: num(a?.total_unrealized_pnl_usd), byMint };
}

export function parseLiquidity(bodies: any[], holders: any, now: number): LpFlow {
  const share = new Map<string, number>((holders?.data?.attributes?.holders ?? []).map((h: any) => [String(h.address), Number(h.percentage) / 100]));
  let since = now - LP_WINDOW;
  let truncated = false;
  const all: LpEvent[] = [];
  for (const body of bodies) {
    const rows: LpEvent[] = (body?.data ?? []).flatMap((d: any) => {
      const a = d.attributes;
      const ts = Math.floor(Date.parse(a?.block_timestamp) / 1000), usd = num(a?.volume_in_usd);
      if (!Number.isFinite(ts) || usd === null || (a.kind !== 'add' && a.kind !== 'remove')) return [];
      return [{ ts, kind: a.kind, usd, wallet: String(a.tx_from_address), tx: String(a.tx_hash), holderShare: share.get(String(a.tx_from_address)) ?? null }];
    });
    // A full page that does not reach back a week narrows the window every pool is compared over.
    if (body?.meta?.next_cursor && rows.length) { const oldest = Math.min(...rows.map((r) => r.ts)); if (oldest > since) { since = oldest; truncated = true; } }
    all.push(...rows);
  }
  const events = all.filter((e) => e.ts >= since).sort((a, b) => b.ts - a.ts);
  const total = (k: string) => events.filter((e) => e.kind === k).reduce((s, e) => s + e.usd, 0);
  return { pools: bodies.length, since, truncated, addedUsd: total('add'), removedUsd: total('remove'), events: [...events].sort((a, b) => b.usd - a.usd).slice(0, 6) };
}

export function parseTokens(body: any): MarketToken[] {
  return (body?.data ?? []).flatMap((d: any) => {
    const a = d.attributes;
    const priceUsd = num(a?.price_usd);
    if (!a?.address || !priceUsd || !Number.isInteger(a.decimals)) return [];
    return [{ mint: a.address, symbol: String(a.symbol).slice(0, 20), image: picture(a.image_url), decimals: a.decimals, priceUsd, liquidityUsd: num(a.total_reserve_in_usd), volume24hUsd: num(a.volume_usd?.h24) }];
  });
}

/** Requests actually sent to CoinGecko by this process, by endpoint shape. No addresses are kept. */
const sent = new Map<string, number>();
const since = Math.floor(Date.now() / 1000);
export const endpointShape = (path: string) => path.split('?')[0]!
  .replace(/\/tokens\/multi\/[^/]+/, '/tokens/multi/{addresses}')
  .replace(/\/(tokens|pools|wallets)\/(?!multi)[1-9A-HJ-NP-Za-km-z]{32,44}/g, '/$1/{address}')
  .replace(/^\/coins\/(?!list)[^/]+/, '/coins/{id}')
  .replace(/^\/rwas\/(?!markets)[^/]+/, '/rwas/{id}');
export const usage = () => ({ since, endpoints: [...sent].map(([endpoint, requests]) => ({ endpoint, requests })).sort((a, b) => b.requests - a.requests) });

export class LiveProvider implements Provider {
  calls = 0;
  route = 'Jupiter';
  tradeNote?: string;
  constructor(private cfg: Config, private store: Store, private fetchFn: typeof fetch = fetch) {}
  get fundingAvailable() { return !!this.cfg.heliusKey; }

  get plan(): Plan {
    if (this.cfg.source === 'geckoterminal') return 'public';
    return this.cfg.coingeckoPlan === 'auto' ? (detected ?? 'pro') : this.cfg.coingeckoPlan;
  }
  get attribution() { return this.plan === 'public' ? 'Data by GeckoTerminal (keyless preview)' : 'Data by Coingecko API'; }

  private async json(url: string, headers: Record<string, string>, backoff = 600): Promise<{ status: number; body: any }> {
    for (let attempt = 0; ; attempt++) {
      const res = await this.fetchFn(url, { headers, signal: AbortSignal.timeout(15000) });
      if ((res.status === 429 || res.status >= 500) && attempt < 2) { await new Promise((r) => setTimeout(r, backoff * 2 ** attempt)); continue; }
      return { status: res.status, body: await res.json().catch(() => null) };
    }
  }
  /** CoinGecko GET with an encrypted, short-lived cache and a global daily budget. */
  private async cg(path: string, ttl: number): Promise<any> {
    for (;;) {
      const plan = this.plan;
      const url = BASES[plan] + (plan === 'public' ? path.replace(/^\/onchain/, '') : path);
      const key = createHash('sha256').update(url).digest('hex');
      const hit = await this.store.cacheGet(key);
      if (hit) { try { return open(this.cfg.cacheKey, hit); } catch { /* secret rotated */ } }
      const day = new Date().toISOString().slice(0, 10);
      if (!(await this.store.take(`cg:${day}`, 1, this.cfg.dailyCallBudget))) throw new UserError('Daily data budget reached. Try again after 00:00 UTC.', 503);
      this.calls++;
      sent.set(endpointShape(path), (sent.get(endpointShape(path)) ?? 0) + 1);
      const headers: Record<string, string> = { accept: 'application/json' };
      if (plan !== 'public') headers[plan === 'pro' ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key'] = this.cfg.coingeckoKey;
      if (plan === 'public') await publicSlot();
      const { status, body } = await this.json(url, headers, plan === 'public' ? 5000 : 600);
      // CoinGecko answers a Demo key sent to the paid host with error 10011.
      if (plan === 'pro' && this.cfg.coingeckoPlan === 'auto' && (body?.error_code ?? body?.status?.error_code) === 10011) { detected = 'demo'; continue; }
      if (status === 404) throw new UserError('CoinGecko has no data for this token.', 404);
      if (status === 401 || status === 403) throw new UserError('The data provider rejected the API key or plan.', 502);
      if (status === 429) throw new UserError('The data provider is rate limiting. Wait a minute and try again.', 503);
      if (status !== 200) throw new UserError(`Data provider error (${status}).`, 502);
      await this.store.cacheSet(key, seal(this.cfg.cacheKey, body), Math.min(ttl, 86400));
      return body;
    }
  }
  async token(mint: string): Promise<TokenInfo> {
    const body = await this.cg(`/onchain/networks/solana/tokens/${mint}/pools?include=base_token,quote_token&page=1`, 60);
    const pool = body?.data?.[0];
    if (!pool) throw new UserError('No pool was found for this token.', 404);
    const baseId = pool.relationships?.base_token?.data?.id as string;
    const quoteId = pool.relationships?.quote_token?.data?.id as string;
    const isBase = baseId === `solana_${mint}`;
    const included: any[] = body.included ?? [];
    const me = included.find((i) => i.id === (isBase ? baseId : quoteId))?.attributes;
    const other = included.find((i) => i.id === (isBase ? quoteId : baseId))?.attributes;
    const priceUsd = Number(pool.attributes?.token_price_usd ?? (isBase ? pool.attributes?.base_token_price_usd : pool.attributes?.quote_token_price_usd));
    if (!me || !(priceUsd > 0) || !Number.isInteger(me.decimals)) throw new UserError('Token metadata or price is missing.', 404);
    return { mint, symbol: String(me.symbol).slice(0, 20), decimals: me.decimals, priceUsd, pool: pool.attributes.address, quoteSymbol: String(other?.symbol ?? '?').slice(0, 20), coinId: me.coingecko_coin_id ?? null };
  }
  /** Plans without the token-wide endpoint: the latest 300 trades (at most 24h) of the top pool. */
  private async poolTrades(mint: string, sinceTs: number) {
    const now = Math.floor(Date.now() / 1000);
    const { pool } = await this.token(mint);
    const body = await this.cg(`/onchain/networks/solana/pools/${pool}/trades?token=${mint}`, 120);
    const rows: any[] = body?.data ?? [];
    const trades = rows.map((d) => parseTrade(mint, d.attributes)).filter((t): t is Trade => !!t).sort((a, b) => a.ts - b.ts);
    const historyStart = rows.length >= POOL_PAGE ? (trades[0]?.ts ?? now) : Math.max(now - 86400, sinceTs);
    this.tradeNote = `Top pool only, latest ${rows.length} trades. A paid CoinGecko plan covers every pool for 30 days.`;
    return { trades, truncated: historyStart > sinceTs, historyStart };
  }
  async trades(mint: string, sinceTs: number) {
    if (this.plan !== 'pro') return this.poolTrades(mint, sinceTs);
    try { return await this.tokenTrades(mint, sinceTs); } catch (e) {
      if (e instanceof UserError && /key or plan/.test(e.message)) return this.poolTrades(mint, sinceTs);
      throw e;
    }
  }
  private async tokenTrades(mint: string, sinceTs: number) {
    if (this.plan !== 'pro') return this.poolTrades(mint, sinceTs);
    const now = Math.floor(Date.now() / 1000);
    const age = now - sinceTs;
    const period = age <= 86400 ? '1d' : age <= 7 * 86400 ? '7d' : '30d';
    const periodStart = now - { '1d': 1, '7d': 7, '30d': 30 }[period] * 86400;
    const trades: Trade[] = [];
    let cursor: string | null = null;
    let reached = false;
    for (let page = 0; page < this.cfg.maxTradePages; page++) {
      const q = new URLSearchParams({ trading_period: period, per_page: '300' });
      if (cursor) q.set('cursor', cursor);
      const body: any = await this.cg(`/onchain/networks/solana/tokens/${mint}/trades?${q}`, 120);
      for (const d of body?.data ?? []) { const t = parseTrade(mint, d.attributes); if (t) trades.push(t); }
      cursor = body?.meta?.next_cursor ?? null;
      const oldest = trades.reduce((m, t) => Math.min(m, t.ts), Infinity);
      if (!cursor || oldest < sinceTs) { reached = true; break; }
    }
    trades.sort((a, b) => a.ts - b.ts);
    return { trades, truncated: !reached, historyStart: reached ? Math.max(periodStart, sinceTs) : (trades[0]?.ts ?? now) };
  }
  async legs(token: TokenInfo, hours: number) {
    const series = async (currency: 'usd' | 'token') => {
      const q = new URLSearchParams({ aggregate: '1', limit: String(hours + 1), currency, token: token.mint });
      const body = await this.cg(`/onchain/networks/solana/pools/${token.pool}/ohlcv/hour?${q}`, 300);
      const list: number[][] = [...(body?.data?.attributes?.ohlcv_list ?? [])].sort((a, b) => a[0]! - b[0]!);
      if (list.length < 2) throw new UserError('Not enough candle history.', 404);
      return list;
    };
    const usd = await series('usd');
    const rel = await series('token');
    const common = usd.filter((u) => rel.some((r) => r[0] === u[0]));
    if (common.length < 2) throw new UserError('Candle series do not overlap.', 404);
    const at = (list: number[][], ts: number) => list.find((x) => x[0] === ts)![4]!;
    const a = common[0]![0]!, b = common[common.length - 1]![0]!;
    return {
      tokenUsd: { start: at(usd, a), end: at(usd, b) },
      quoteUsd: { start: at(usd, a) / at(rel, a), end: at(usd, b) / at(rel, b) },
    };
  }
  async headlines(coinId: string) {
    if (this.plan === 'public') throw new UserError('News needs a CoinGecko API key.');
    const out = [];
    for (let page = 1; page <= 3; page++) {
      const body = await this.cg(`/news?coin_id=${encodeURIComponent(coinId)}&per_page=20&page=${page}&type=news`, 900);
      const items: any[] = Array.isArray(body) ? body : (body?.data ?? []);
      for (const i of items) {
        const postedAt = Math.floor(Date.parse(i.posted_at) / 1000);
        if (Number.isFinite(postedAt) && /^https?:\/\//.test(i.url)) out.push({ postedAt, title: String(i.title).slice(0, 200), url: String(i.url), source: String(i.source_name ?? '').slice(0, 80) });
      }
      if (items.length < 20) break;
    }
    return out;
  }
  async search(query: string): Promise<TokenHit[]> {
    const q = new URLSearchParams({ query, network: 'solana', include: 'base_token' });
    // Most traded first: reported liquidity is easy to inflate.
    return parsePools(await this.cg(`/onchain/search/pools?${q}`, 60)).sort((a, b) => (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0)).slice(0, 8)
      .map(({ mint, symbol, name, image, liquidityUsd, volume24hUsd }) => ({ mint, symbol, name, image, liquidityUsd, volume24hUsd }));
  }
  async trending(view: RadarView = 'trending') {
    if (view === 'screen') {
      this.needPro('The screen');
      return parsePools(await this.cg('/onchain/pools/megafilter?networks=solana&include=base_token,quote_token&page=1&sort=h24_volume_usd_desc&reserve_in_usd_min=50000&pool_created_hour_max=48', 120));
    }
    const [path, ttl] = POOL_LISTS[view];
    return parsePools(await this.cg(`/onchain/networks/solana/${path}`, ttl));
  }
  private needPro(what: string) { if (this.plan !== 'pro') throw new UserError(`${what} needs a paid CoinGecko plan (Analyst or higher).`, 501); }
  async pnl(address: string) {
    this.needPro('Profit and loss');
    return parsePnl(await this.cg(`/onchain/wallets/${address}/pnl?networks=solana&per_page=300&sort=unrealized_pnl_usd_desc`, 120));
  }
  async assets(): Promise<Asset[]> {
    this.needPro('Tokenized assets');
    const body = await this.cg('/rwas/markets?order=volume_desc&per_page=40&page=1', 300);
    return (Array.isArray(body) ? body : []).map((a: any) => ({
      id: String(a.id), symbol: String(a.symbol).toUpperCase().slice(0, 12), name: String(a.name).slice(0, 60), type: String(a.asset_type), image: picture(a.image),
      priceUsd: num(a.tokenized_market_data?.current_price), volume24hUsd: num(a.tokenized_market_data?.total_volume),
      change24h: num(a.tokenized_market_data?.price_change_percentage_24h) === null ? null : Number(a.tokenized_market_data.price_change_percentage_24h) / 100,
    }));
  }
  async wrappers(assetId: string): Promise<Wrapper[]> {
    this.needPro('Tokenized assets');
    if (!platforms || Date.now() - platforms.at > 6 * 3600_000) {
      const list = await this.cg('/coins/list?include_platform=true', 86400);
      platforms = { at: Date.now(), map: new Map((Array.isArray(list) ? list : []).flatMap((c: any) => (c?.platforms?.solana ? [[String(c.id), String(c.platforms.solana)] as [string, string]] : []))) };
    }
    const body = await this.cg(`/rwas/${encodeURIComponent(assetId)}/tickers`, 300);
    const ids = [...new Set<string>((body?.tickers ?? []).map((t: any) => String(t.coin_id)))];
    return ids.flatMap((coinId) => { const mint = platforms!.map.get(coinId); return mint && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint) ? [{ coinId, mint }] : []; });
  }
  async liquidity(token: TokenInfo): Promise<LpFlow | null> {
    if (this.plan !== 'pro') return null;
    const listed = await this.cg(`/onchain/networks/solana/tokens/${token.mint}/pools?include=dex&page=1`, 120);
    const pools: string[] = (listed?.data ?? []).filter((p: any) => LP_DEXES.has(p.relationships?.dex?.data?.id))
      .sort((a: any, b: any) => (num(b.attributes?.volume_usd?.h24) ?? 0) - (num(a.attributes?.volume_usd?.h24) ?? 0)).slice(0, 2).map((p: any) => String(p.attributes.address));
    if (!pools.length) return null;
    const bodies = await Promise.all(pools.map((a) => this.cg(`/onchain/networks/solana/pools/${a}/liquidity_events?per_page=50`, 120)));
    const holders = await this.cg(`/onchain/networks/solana/tokens/${token.mint}/top_holders?holders=40`, 3600).catch(() => null);
    return parseLiquidity(bodies, holders, Math.floor(Date.now() / 1000));
  }
  async tokens(mints: string[]) {
    return parseTokens(await this.cg(`/onchain/networks/solana/tokens/multi/${mints.join(',')}`, 60));
  }
  async wallet(address: string): Promise<Wallet> {
    if (this.plan !== 'pro') throw new UserError('Bag Check needs a paid CoinGecko plan (Analyst or higher).', 501);
    return parseWallet(await this.cg(`/onchain/wallets/${address}/balances?networks=solana&value_usd_min=5&per_page=40&sort=value_usd_desc`, 60));
  }
  /** Where else the token trades: its other pools, and listed markets with the cost of moving price down 2%. */
  async venues(token: TokenInfo): Promise<Venues> {
    const soft = (path: string, ttl: number) => this.cg(path, ttl).catch((e) => { if (e instanceof UserError && e.status === 503) throw e; return null; });
    const [pools, tickers] = await Promise.all([
      soft(`/onchain/networks/solana/tokens/${token.mint}/pools?include=dex&page=1`, 120),
      token.coinId && this.plan !== 'public' ? soft(`/coins/${encodeURIComponent(token.coinId)}/tickers?depth=true&order=volume_desc`, 300) : null,
    ]);
    const dexes = new Map<string, string>((pools?.included ?? []).map((i: any) => [i.id, String(i.attributes?.name ?? i.id)]));
    const list: PoolVenue[] = (pools?.data ?? []).map((p: any) => ({
      dex: String(dexes.get(p.relationships?.dex?.data?.id) ?? p.relationships?.dex?.data?.id ?? 'DEX').slice(0, 30), pair: String(p.attributes?.name ?? '').slice(0, 40),
      liquidityUsd: num(p.attributes?.reserve_in_usd), volume24hUsd: num(p.attributes?.volume_usd?.h24),
    }));
    const exchanges: Exchange[] = (tickers?.tickers ?? []).filter((t: any) => !t.is_anomaly && !t.is_stale).slice(0, 8).map((t: any) => ({
      name: String(t.market?.name ?? '?').slice(0, 30), target: String(t.target ?? '').length > 10 ? (t.target_coin_id === 'wrapped-solana' ? 'SOL' : String(t.target_coin_id ?? '').slice(0, 20)) : String(t.target ?? ''),
      volume24hUsd: num(t.converted_volume?.usd), depthDownUsd: num(t.cost_to_move_down_usd),
    }));
    return { pools: list.sort((a, b) => (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0)).slice(0, 6), exchanges };
  }
  async context(token: TokenInfo): Promise<TokenContext> {
    const base = `/onchain/networks/solana/tokens/${token.mint}`;
    const soft = (path: string, ttl: number) => this.cg(path, ttl).catch((e) => { if (e instanceof UserError && e.status === 503) throw e; return null; });
    const [info, market, holders] = await Promise.all([soft(`${base}/info`, 3600), soft(base, 60), this.plan === 'pro' ? soft(`${base}/holders_chart?days=7`, 3600) : null]);
    const i = info?.data?.attributes ?? {};
    const m = market?.data?.attributes ?? {};
    const series: [string, number][] = holders?.data?.attributes?.token_holders_list ?? [];
    const sorted = [...series].sort((a, b) => Date.parse(a[0]) - Date.parse(b[0]));
    const first = num(sorted[0]?.[1]), last = num(sorted[sorted.length - 1]?.[1]);
    const top10 = num(i.holders?.distribution_percentage?.top_10);
    return {
      name: String(i.name ?? m.name ?? token.symbol).slice(0, 60), image: picture(i.image_url ?? m.image_url),
      marketCapUsd: num(m.market_cap_usd), fdvUsd: num(m.fdv_usd), liquidityUsd: num(m.total_reserve_in_usd), volume24hUsd: num(m.volume_usd?.h24),
      holders: num(i.holders?.count), top10Share: top10 === null ? null : top10 / 100,
      holdersChange7d: first && last && sorted.length > 1 ? last / first - 1 : null,
      gtScore: num(i.gt_score), mintAuthority: i.mint_authority ?? null, freezeAuthority: i.freeze_authority ?? null,
    };
  }
  async volumeCandles(token: TokenInfo) {
    const q = new URLSearchParams({ aggregate: '1', limit: '1000', currency: 'usd', token: token.mint, include_empty_intervals: 'true' });
    const body = await this.cg(`/onchain/networks/solana/pools/${token.pool}/ohlcv/hour?${q}`, 900);
    const list: number[][] = body?.data?.attributes?.ohlcv_list ?? [];
    return list.map((c) => ({ ts: c[0]!, open: c[1]!, close: c[4]!, volumeUsd: c[5]! })).filter((c) => c.open > 0 && c.close > 0 && c.volumeUsd >= 0);
  }
  /** Wallet trade history needs Analyst or above. */
  get historyCheckAvailable() { return this.plan === 'pro'; }
  async tradedBefore(wallet: string, mint: string, from: number, to: number) {
    if (!this.historyCheckAvailable || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return undefined;
    const q = new URLSearchParams({ token: mint, from: String(from), to: String(to), per_page: '1' });
    try {
      const body = await this.cg(`/onchain/networks/solana/wallets/${wallet}/trades?${q}`, 900);
      return Array.isArray(body?.data) ? body.data.length > 0 : undefined;
    } catch (e) {
      if (e instanceof UserError && e.status === 503) throw e;
      return undefined;
    }
  }
  async sellQuote(token: Pick<TokenInfo, 'mint' | 'decimals' | 'priceUsd'>, raw: bigint) {
    if (raw <= 0n) return null;
    if (token.mint === USDC) return Number(raw) / 1e6;
    const q = new URLSearchParams({ inputMint: token.mint, outputMint: USDC, amount: raw.toString(), slippageBps: '100' });
    const { status, body } = await this.json(`${this.cfg.jupiterBase}/quote?${q}`, this.cfg.jupiterKey ? { 'x-api-key': this.cfg.jupiterKey } : {});
    if (status === 400 || status === 404) return null;
    if (status !== 200 || !body?.outAmount) throw new UserError(`Quote service error (${status}). A Jupiter API key may be required.`, 502);
    return Number(body.outAmount) / 1e6;
  }
  async funding(wallet: string) {
    if (!this.cfg.heliusKey || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) return undefined;
    const key = `fund:${wallet}`;
    const hit = await this.store.cacheGet(key);
    if (hit) { try { return open(this.cfg.cacheKey, hit) as any; } catch { /* rotated */ } }
    const { status, body } = await this.json(`https://api.helius.xyz/v1/wallet/${wallet}/funded-by`, { 'X-Api-Key': this.cfg.heliusKey });
    if (status !== 200 && status !== 404) return undefined;
    const type = String(body?.funderType ?? '').toLowerCase();
    const f = { funder: status === 200 ? (body?.funder ?? null) : null, exchange: type.includes('exchange') };
    await this.store.cacheSet(key, seal(this.cfg.cacheKey, f), 86400);
    return f;
  }
}
