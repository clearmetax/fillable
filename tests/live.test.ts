import { describe, expect, it } from 'vitest';
import { implausibleLiquidity } from '../src/providers/market.js';
import { LiveProvider, endpointShape, parsePools, parseWallet } from '../src/providers/live.js';
import { loadConfig } from '../src/server/config.js';
import { MemoryStore } from '../src/server/store.js';

const MINT = 'GJAFwWjJ3vnTsrQVabjBVK2TYB1YtRCQXRDfDgUnpump';
const SOL = 'So11111111111111111111111111111111111111112';
// Shapes copied from real responses.
const pools = {
  data: [{ attributes: { address: 'POOL', token_price_usd: '0.0093' }, relationships: { base_token: { data: { id: `solana_${MINT}` } }, quote_token: { data: { id: `solana_${SOL}` } } } }],
  included: [{ id: `solana_${MINT}`, attributes: { symbol: 'ACT', decimals: 6, coingecko_coin_id: 'act' } }, { id: `solana_${SOL}`, attributes: { symbol: 'SOL', decimals: 9 } }],
};
const trade = (i: number, base: number) => ({ attributes: { block_timestamp: new Date((base + i) * 1000).toISOString(), tx_hash: `t${i}`, tx_from_address: `w${i}`, from_token_address: MINT, to_token_address: SOL, price_from_in_usd: '0.0093', price_to_in_usd: '57', volume_in_usd: '9.3' } });
function fake(reply: (url: string, headers: Record<string, string>) => [number, unknown]) {
  const seen: { url: string; headers: Record<string, string> }[] = [];
  const f = (async (url: string, init: { headers: Record<string, string> }) => { seen.push({ url, headers: init.headers }); const [status, body] = reply(url, init.headers); return new Response(JSON.stringify(body), { status }); }) as unknown as typeof fetch;
  return { f, seen };
}

describe('data sources', () => {
  it('uses the keyless API only when asked, with no key header', async () => {
    expect(loadConfig({}).source).toBe('sample');
    const cfg = loadConfig({ DATA_SOURCE: 'public' });
    expect(cfg.dataMode).toBe('live');
    const { f, seen } = fake(() => [200, pools]);
    const p = new LiveProvider(cfg, new MemoryStore(), f);
    expect((await p.token(MINT)).symbol).toBe('ACT');
    expect(seen[0]!.url).toMatch(/^https:\/\/api\.geckoterminal\.com\/api\/v2\/networks\/solana\//);
    expect(Object.keys(seen[0]!.headers)).toEqual(['accept']);
    expect(p.attribution).toMatch(/GeckoTerminal/);
    await expect(p.headlines('act')).rejects.toThrow(/key/);
  });
  it('will not sell keyless data on mainnet', () => {
    expect(() => loadConfig({ DATA_SOURCE: 'public', X402_NETWORK: 'mainnet', X402_PAY_TO: 'x', COINGECKO_PAID_USE_CONFIRMED: 'true' })).toThrow(/preview/);
  });
  it('reads only the covered window from pool trades', async () => {
    const base = Math.floor(Date.now() / 1000) - 600;
    const { f } = fake((u) => [200, u.includes('/trades') ? { data: Array.from({ length: 300 }, (_, i) => trade(i, base)) } : pools]);
    const p = new LiveProvider(loadConfig({ COINGECKO_API_KEY: 'k', COINGECKO_PLAN: 'demo' }), new MemoryStore(), f);
    const h = await p.trades(MINT, base - 86400);
    expect(h.historyStart).toBe(base);
    expect(h.truncated).toBe(true);
    expect(p.tradeNote).toMatch(/Top pool only/);
  });
  it('checks wallet history and reads hourly candles with the paid key', async () => {
    const wallet = 'EA9evGkk3haX4DbbjjJ3TmaesVzDi9zWeHsDCqXFyKQs';
    const { f, seen } = fake((u) => [200, u.includes('/wallets/') ? { data: [{}] } : { data: { attributes: { ohlcv_list: [[3600, 1, 2, 1, 1.5, 42]] } } }]);
    const p = new LiveProvider(loadConfig({ COINGECKO_API_KEY: 'k', COINGECKO_PLAN: 'pro' }), new MemoryStore(), f);
    expect(await p.tradedBefore(wallet, MINT, 1, 2)).toBe(true);
    expect(seen[0]!.url).toContain(`/wallets/${wallet}/trades?token=${MINT}&from=1&to=2&per_page=1`);
    expect(await p.volumeCandles({ mint: MINT, pool: 'POOL' } as never)).toEqual([{ ts: 3600, open: 1, close: 1.5, volumeUsd: 42 }]);
  });
  it('keeps the deepest pool per token from pool lists', () => {
    const pool = (liq: string) => ({ attributes: { base_token_price_usd: '2', reserve_in_usd: liq, volume_usd: { h24: '10' }, price_change_percentage: { h24: '50' }, transactions: { h24: { buyers: 3, sellers: 1 } } }, relationships: { base_token: { data: { id: 'x' } } } });
    const [t, ...rest] = parsePools({ data: [pool('5'), pool('9')], included: [{ id: 'x', attributes: { address: MINT, symbol: 'ACT', name: 'Act', decimals: 6, image_url: 'javascript:alert(1)' } }] });
    expect(rest).toEqual([]);
    expect([t!.liquidityUsd, t!.change24h, t!.image]).toEqual([9, 0.5, null]);
  });
  it('flags large pools that nobody trades', () => {
    expect(implausibleLiquidity({ liquidityUsd: 3e8, volume24hUsd: 100 })).toBe(true);
    expect(implausibleLiquidity({ liquidityUsd: 1.5e6, volume24hUsd: 6e5 })).toBe(false);
  });
  it('reads wallet balances, mapping native SOL to its mint', () => {
    const w = parseWallet({ data: { attributes: { total_value_usd: '30', total_holdings: 3, balances: [
      { token_type: 'native', symbol: 'SOL', decimals: 9, balance_raw: '1000000000', value_usd: '20', price_usd: '20' },
      { token_type: 'spl', address: MINT, symbol: 'ACT', decimals: 6, balance_raw: '5000000', value_usd: '10', price_usd: '2' },
      { token_type: 'spl', address: MINT, symbol: 'BAD', decimals: 6, balance_raw: '1.5', value_usd: '10', price_usd: '2' },
    ] } } });
    expect(w.holdings.map((h) => [h.symbol, h.mint.slice(0, 4)])).toEqual([['SOL', 'So11'], ['ACT', MINT.slice(0, 4)]]);
  });
  it('names endpoint shapes without keeping addresses', () => {
    expect(endpointShape(`/onchain/networks/solana/tokens/${MINT}/pools?page=1`)).toBe('/onchain/networks/solana/tokens/{address}/pools');
    expect(endpointShape(`/onchain/networks/solana/tokens/multi/${MINT},${MINT}`)).toBe('/onchain/networks/solana/tokens/multi/{addresses}');
    expect(endpointShape(`/onchain/wallets/${MINT}/balances?networks=solana`)).toBe('/onchain/wallets/{address}/balances');
    expect(endpointShape('/coins/troll-2/tickers?depth=true')).toBe('/coins/{id}/tickers');
  });
  // Runs last: a detected Demo key is remembered for the life of the process.
  it('detects a Demo key and switches host and header', async () => {
    const { f, seen } = fake((u) => (u.startsWith('https://pro-api') ? [400, { status: { error_code: 10011 } }] : [200, pools]));
    const p = new LiveProvider(loadConfig({ COINGECKO_API_KEY: 'k' }), new MemoryStore(), f);
    await p.token(MINT);
    expect(seen[1]!.url).toMatch(/^https:\/\/api\.coingecko\.com\/api\/v3\/onchain\//);
    expect(seen[1]!.headers['x-cg-demo-api-key']).toBe('k');
    expect(seen.every((s) => !s.url.includes('k=') )).toBe(true);
  });
});
