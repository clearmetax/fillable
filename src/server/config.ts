import { createHash, randomBytes } from 'node:crypto';
const env = process.env;
const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);
const bool = (v: string | undefined, d: boolean) => (v ? v === 'true' : d);

export function loadConfig(o: NodeJS.ProcessEnv = env) {
  const source: 'coingecko' | 'geckoterminal' | 'sample' =
    o.DATA_MODE === 'synthetic' || o.DATA_SOURCE === 'sample' ? 'sample'
      : o.COINGECKO_API_KEY ? 'coingecko'
        : o.DATA_SOURCE === 'public' ? 'geckoterminal' : 'sample';
  const production = o.NODE_ENV === 'production' && bool(o.PUBLIC_DEPLOYMENT, false);
  const network = o.X402_NETWORK === 'mainnet' ? 'mainnet' : 'devnet';
  const cfg = {
    port: num(o.PORT, 8787),
    host: o.HOST ?? '0.0.0.0',
    publicUrl: o.PUBLIC_URL ?? `http://localhost:${num(o.PORT, 8787)}`,
    production,
    source,
    dataMode: (source === 'sample' ? 'synthetic' : 'live') as 'live' | 'synthetic',
    coingeckoPlan: (o.COINGECKO_PLAN === 'pro' || o.COINGECKO_PLAN === 'demo' ? o.COINGECKO_PLAN : 'auto') as 'auto' | 'pro' | 'demo',
    coingeckoKey: o.COINGECKO_API_KEY ?? '',
    jupiterKey: o.JUPITER_API_KEY ?? '',
    jupiterBase: o.JUPITER_BASE_URL ?? 'https://api.jup.ag/swap/v1',
    heliusKey: o.HELIUS_API_KEY ?? '',
    databaseUrl: o.DATABASE_URL ?? '',
    cacheKey: createHash('sha256').update(o.CACHE_SECRET || randomBytes(32)).digest(),
    signingSeed: o.RECEIPT_SIGNING_SEED ?? '',
    privyAppId: o.PRIVY_APP_ID ?? '',
    privyKey: (o.PRIVY_VERIFICATION_KEY ?? '').replace(/\\n/g, '\n'),
    turnstileSite: o.TURNSTILE_SITE_KEY ?? '',
    turnstileSecret: o.TURNSTILE_SECRET_KEY ?? '',
    allowAnonFree: bool(o.ALLOW_ANON_FREE, false),
    freeQuick: num(o.FREE_QUICK_PER_DAY, 5),
    freeFull: num(o.FREE_FULL_PER_DAY, 0),
    trustProxy: bool(o.TRUST_CLOUDFLARE, false),
    payTo: o.X402_PAY_TO ?? '',
    network,
    mainnetConfirmed: bool(o.COINGECKO_PAID_USE_CONFIRMED, false),
    facilitatorUrl: o.X402_FACILITATOR_URL ?? 'https://facilitator.payai.network',
    payaiKeyId: o.PAYAI_API_KEY_ID ?? '',
    payaiKeySecret: o.PAYAI_API_KEY_SECRET ?? '',
    dailyCallBudget: num(o.DAILY_CALL_BUDGET, 15000),
    marketViewsPerDay: num(o.MARKET_VIEWS_PER_DAY, 600),
    maxTradePages: Math.max(1, num(o.MAX_TRADE_PAGES, 20)),
    watchlist: (o.AGENT_WATCHLIST ?? '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 20),
    agentIntervalMin: Math.max(5, num(o.AGENT_INTERVAL_MIN, 60)),
    telegramToken: o.TELEGRAM_BOT_TOKEN ?? '',
    memoSecret: o.SOLANA_MEMO_SECRET ?? '',
    rpcUrl: o.SOLANA_RPC_URL ?? (network === 'mainnet' ? 'https://api.mainnet-beta.solana.com' : 'https://api.devnet.solana.com'),
  };
  if (cfg.network === 'mainnet' && cfg.payTo && !cfg.mainnetConfirmed) {
    throw new Error('Mainnet billing is locked. Set COINGECKO_PAID_USE_CONFIRMED=true only after CoinGecko confirms paid agent use in writing.');
  }
  if (cfg.source === 'geckoterminal' && cfg.payTo && cfg.network === 'mainnet') {
    throw new Error('Keyless public data is for preview only and cannot be sold. Add a CoinGecko key.');
  }
  if (cfg.production) {
    for (const [k, v] of [['RECEIPT_SIGNING_SEED', cfg.signingSeed], ['CACHE_SECRET', o.CACHE_SECRET], ['DATABASE_URL', cfg.databaseUrl]] as const)
      if (!v) throw new Error(`${k} is required for a public deployment.`);
    if (cfg.allowAnonFree && !cfg.turnstileSecret) throw new Error('Anonymous free use on a public deployment needs Turnstile.');
  }
  return cfg;
}
export type Config = ReturnType<typeof loadConfig>;
