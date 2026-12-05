import type { Trade } from '../engine/types.js';
import type { Headline, VolumeCandle } from '../engine/leakMeter.js';
import type { Funding } from '../engine/outsideMoney.js';
import type { Asset, LpFlow, WalletPnl, Wrapper, MarketToken, RadarView, TokenContext, TokenHit, TrendingToken, Venues, Wallet } from './market.js';
import type { PricePoint } from '../engine/bothLegs.js';

export interface TokenInfo { mint: string; symbol: string; decimals: number; priceUsd: number; pool: string; quoteSymbol: string; coinId: string | null }
export interface TradeHistory { trades: Trade[]; truncated: boolean; historyStart: number }
/** One instance per request, so `calls` meters that request. */
export interface Provider {
  calls: number;
  token(mint: string): Promise<TokenInfo>;
  trades(mint: string, sinceTs: number): Promise<TradeHistory>;
  legs(token: TokenInfo, hours: number): Promise<{ tokenUsd: PricePoint; quoteUsd: PricePoint }>;
  headlines(coinId: string): Promise<Headline[]>;
  /** USDC received for selling `amount` raw units, or null if there is no route. */
  sellQuote(token: Pick<TokenInfo, 'mint' | 'decimals' | 'priceUsd'>, rawAmount: bigint): Promise<number | null>;
  search(query: string): Promise<TokenHit[]>;
  trending(view?: RadarView): Promise<TrendingToken[]>;
  wallet(address: string): Promise<Wallet>;
  /** Profit and loss per token, from the wallet's DEX trades. */
  pnl(address: string): Promise<WalletPnl>;
  /** Tokenized stocks, funds and commodities. */
  assets(): Promise<Asset[]>;
  /** The Solana tokens that represent one such asset. */
  wrappers(assetId: string): Promise<Wrapper[]>;
  /** Liquidity added to and removed from the token's pools; null when its venues do not report it. */
  liquidity(token: TokenInfo): Promise<LpFlow | null>;
  /** Current price and market figures for up to 30 mints in one request. */
  tokens(mints: string[]): Promise<MarketToken[]>;
  venues(token: TokenInfo): Promise<Venues>;
  context(token: TokenInfo): Promise<TokenContext>;
  /** Hourly candles for the top pool, up to about 41 days. */
  volumeCandles(token: TokenInfo): Promise<VolumeCandle[]>;
  /** Whether the wallet traded the token in [from, to]; undefined if it could not be checked. */
  tradedBefore(wallet: string, mint: string, from: number, to: number): Promise<boolean | undefined>;
  readonly historyCheckAvailable: boolean;
  funding(wallet: string): Promise<Funding | undefined>;
  readonly fundingAvailable: boolean;
  readonly route: string;
  readonly attribution: string;
  /** Set when trade history is narrower than every pool for the token. */
  tradeNote?: string;
}
export class UserError extends Error { constructor(message: string, public status = 422) { super(message); } }
