// Day-one probe: what does YOUR key actually return? Reads the key from .env and never prints it.
import { writeFileSync } from 'node:fs';
const key = process.env.COINGECKO_API_KEY;
if (!key) { console.error('Put COINGECKO_API_KEY in .env first.'); process.exit(1); }
const base = 'https://pro-api.coingecko.com/api/v3';
let calls = 0;
async function get(path: string) {
  calls++;
  const r = await fetch(base + path, { headers: { 'x-cg-pro-api-key': key!, accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
  await new Promise((s) => setTimeout(s, 300));
  return { status: r.status, body: (await r.json().catch(() => null)) as any };
}
const report: Record<string, unknown> = {};
const trending = await get('/onchain/networks/solana/trending_pools?page=1');
const more = await get('/onchain/networks/solana/pools?page=1');
const third = await get('/onchain/networks/solana/pools?page=2');
const pools: any[] = [trending, more, third].flatMap((x) => x.body?.data ?? []);
const mints = [...new Set(pools.map((p) => String(p.relationships?.base_token?.data?.id ?? '').replace('solana_', '')).filter(Boolean))].slice(0, 50);
report.poolListStatus = trending.status;
const sample = mints[0];
if (sample) {
  const t = await get(`/onchain/networks/solana/tokens/${sample}/trades?trading_period=30d&per_page=300`);
  report.tokenTrades = { status: t.status, rows: t.body?.data?.length ?? 0, hasMorePages: !!t.body?.meta?.next_cursor };
  const wallet = t.body?.data?.[0]?.attributes?.tx_from_address;
  if (wallet) { const w = await get(`/onchain/networks/solana/wallets/${wallet}/trades`); report.walletTrades = { status: w.status }; }
  const pool = pools[0]?.attributes?.address;
  const c = await get(`/onchain/networks/solana/pools/${pool}/ohlcv/minute?limit=1000`);
  const list = c.body?.data?.attributes?.ohlcv_list ?? [];
  report.minuteCandles = { status: c.status, rows: list.length, spanHours: list.length ? Math.round((list[0][0] - list.at(-1)[0]) / 3600) : 0 };
}
let listed = 0, withNews = 0, newsStatus = 0;
for (const mint of mints) {
  const info = await get(`/onchain/networks/solana/tokens/${mint}`);
  const coin = info.body?.data?.attributes?.coingecko_coin_id;
  if (!coin) continue;
  listed++;
  const n = await get(`/news?coin_id=${encodeURIComponent(coin)}&per_page=1`);
  newsStatus = n.status;
  if ((Array.isArray(n.body) ? n.body : n.body?.data ?? []).length) withNews++;
}
report.newsCoverage = { tokensChecked: mints.length, listedCoins: listed, withAnyHeadline: withNews, status: newsStatus };
const rwa = await get('/rwas/markets?per_page=5');
report.rwaMarkets = { status: rwa.status, note: 'Aggregated tokenized prices, not underlying share prices.' };
report.callsUsed = calls;
try { writeFileSync("probe-report.json", JSON.stringify(report, null, 2)); } catch { /* read-only container: the console output is the report */ }
console.log(JSON.stringify(report, null, 2));
