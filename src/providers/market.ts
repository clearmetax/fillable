/** Display data about tokens, as returned by a provider. */
export interface TokenHit { mint: string; symbol: string; name: string; image: string | null; liquidityUsd: number | null; volume24hUsd: number | null }
export interface TrendingToken extends TokenHit { decimals: number; priceUsd: number; change24h: number | null; buyers24h: number | null; sellers24h: number | null }
export interface TokenContext {
  name: string; image: string | null; marketCapUsd: number | null; fdvUsd: number | null; liquidityUsd: number | null; volume24hUsd: number | null;
  holders: number | null; top10Share: number | null; holdersChange7d: number | null; gtScore: number | null;
  mintAuthority: string | null; freezeAuthority: string | null;
}

/** A large reported pool that almost nobody trades is a common look-alike trick. */
export const implausibleLiquidity = (h: { liquidityUsd: number | null; volume24hUsd: number | null }) => (h.liquidityUsd ?? 0) > 1_000_000 && (h.volume24hUsd ?? 0) < h.liquidityUsd! * 0.005;

export type RadarView = 'trending' | 'new' | 'volume' | 'screen';
export interface Holding { mint: string; symbol: string; image: string | null; decimals: number; raw: string; valueUsd: number; priceUsd: number; native: boolean }
export interface Wallet { totalValueUsd: number; totalHoldings: number; holdings: Holding[] }
export interface PoolVenue { dex: string; pair: string; liquidityUsd: number | null; volume24hUsd: number | null }
export interface Exchange { name: string; target: string; volume24hUsd: number | null; depthDownUsd: number | null }
export interface Venues { pools: PoolVenue[]; exchanges: Exchange[] }
export interface MarketToken { mint: string; symbol: string; image: string | null; decimals: number; priceUsd: number; liquidityUsd: number | null; volume24hUsd: number | null }

export interface Asset { id: string; symbol: string; name: string; type: string; image: string | null; priceUsd: number | null; volume24hUsd: number | null; change24h: number | null }
export interface Wrapper { coinId: string; mint: string }
export interface TokenPnl { unrealizedUsd: number | null; averageBuyUsd: number | null }
export interface WalletPnl { realizedUsd: number | null; unrealizedUsd: number | null; byMint: Record<string, TokenPnl> }
export interface LpEvent { ts: number; kind: 'add' | 'remove'; usd: number; wallet: string; tx: string; holderShare: number | null }
export interface LpFlow { pools: number; since: number; truncated: boolean; addedUsd: number; removedUsd: number; events: LpEvent[] }
