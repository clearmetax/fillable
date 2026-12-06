import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodePaymentSignatureHeader } from '@x402/core/http';
import { exportSPKI, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, it, vi } from 'vitest';
import { createSpendGuard } from '../src/mcp/spend.js';
import { LiveProvider, open, parseTrade, seal } from '../src/providers/live.js';
import { SyntheticProvider } from '../src/providers/synthetic.js';
import { createAgent, digest, scorecard } from '../src/server/agent.js';
import { buildApp } from '../src/server/app.js';
import { createAuth } from '../src/server/auth.js';
import { loadConfig } from '../src/server/config.js';
import type { PaymentServer } from '../src/server/payments.js';
import { createSigner } from '../src/server/sign.js';
import { MemoryStore } from '../src/server/store.js';
import { reply } from '../src/server/telegram.js';
import { isPublicAddress, parseWebhook } from '../src/server/webhooks.js';

const MINT = 'So11111111111111111111111111111111111111112';
const cfg = (e: Record<string, string> = {}) => loadConfig({ ...e });
const accepts = [{ scheme: 'exact', network: 'solana:test', amount: '20000' }];
function fakePayments(o: { valid?: boolean; settle?: 'ok' | 'fail' | 'throw' } = {}) {
  const settle = vi.fn(async () => { if (o.settle === 'throw') throw new Error('timeout'); return { success: o.settle !== 'fail', transaction: 'sig', network: 'solana:test' }; });
  return {
    settle,
    server: {
      buildPaymentRequirements: async () => accepts,
      createPaymentRequiredResponse: async (_a: unknown, _b: unknown, error: string) => ({ x402Version: 2, error, accepts }),
      findMatchingRequirements: () => accepts[0],
      verifyPayment: async () => ({ isValid: o.valid !== false, invalidReason: 'bad' }),
      settlePayment: settle,
    } as unknown as PaymentServer,
  };
}
const pay = (tx: string) => ({ 'payment-signature': encodePaymentSignatureHeader({ x402Version: 2, accepted: accepts[0], payload: { transaction: tx } } as never) });
const app = (c = cfg(), payments: PaymentServer | null = null) => buildApp({ cfg: c, store: new MemoryStore(), payments });
const post = (a: Awaited<ReturnType<typeof app>>, url: string, payload: object, headers = {}) => a.inject({ method: 'POST', url, payload, headers });

describe('config', () => {
  it('locks mainnet billing until confirmed', () => {
    expect(() => cfg({ X402_NETWORK: 'mainnet', X402_PAY_TO: 'x' })).toThrow(/locked/);
    expect(cfg({ X402_NETWORK: 'mainnet', X402_PAY_TO: 'x', COINGECKO_PAID_USE_CONFIRMED: 'true' }).network).toBe('mainnet');
  });
});

describe('free access', () => {
  it('is closed by default', async () => expect((await post(await app(), '/v1/receipt/quick', { mint: MINT })).statusCode).toBe(402));
  it('counts down and returns a verifiable synthetic receipt', async () => {
    const seed = 'ab'.repeat(32);
    const a = await app(cfg({ ALLOW_ANON_FREE: 'true', FREE_QUICK_PER_DAY: '1', FREE_FULL_PER_DAY: '1', RECEIPT_SIGNING_SEED: seed }));
    const r = await post(a, '/v1/receipt/quick', { mint: MINT });
    expect(r.statusCode).toBe(200);
    const s = r.json().receipt;
    expect(createSigner(seed).verify(s.data, s.signature)).toBe(true);
    expect(s.data.dataMode).toBe('synthetic');
    expect(s.data.attribution).toMatch(/Synthetic/);
    expect((await post(a, '/v1/receipt/quick', { mint: MINT })).statusCode).toBe(429);
    const full = (await post(a, '/v1/receipt/full', { mint: MINT, callTs: Math.floor(Date.now() / 1000) - 3 * 86400 })).json().receipt.data;
    for (const [k, l] of Object.entries<any>(full.lines)) expect(l.measured, `${k}: ${l.reason}`).toBe(true);
  });
  it('rejects bad input', async () => {
    const a = await app();
    expect((await post(a, '/v1/receipt/quick', { mint: 'nope' })).statusCode).toBe(400);
    expect((await post(a, '/v1/receipt/quick', { mint: MINT, extra: 1 })).statusCode).toBe(400);
    expect((await post(a, '/v1/watch', { mint: MINT, webhookUrl: 'https://127.0.0.1/x' })).statusCode).toBe(400);
  });
});

describe('paid access', () => {
  const c = () => cfg({ X402_PAY_TO: 'payee' });
  it('says why free access was refused when asking for payment', async () => {
    const a = await app(cfg({ X402_PAY_TO: 'payee', ALLOW_ANON_FREE: 'true', FREE_QUICK_PER_DAY: '1' }), fakePayments().server);
    expect((await post(a, '/v1/receipt/quick', { mint: MINT })).statusCode).toBe(200);
    const r = await post(a, '/v1/receipt/quick', { mint: MINT });
    expect(r.statusCode).toBe(402); expect(r.json().error).toMatch(/Free quota used up/);
  });
  it('asks for payment, settles once, and replays without charging again', async () => {
    const f = fakePayments(); const a = await app(c(), f.server);
    const ask = await post(a, '/v1/receipt/quick', { mint: MINT });
    expect(ask.statusCode).toBe(402); expect(ask.headers['payment-required']).toBeTruthy();
    const one = await post(a, '/v1/receipt/quick', { mint: MINT }, pay('t1'));
    expect(one.json().charged).toBe(true); expect(one.headers['payment-response']).toBeTruthy();
    const two = await post(a, '/v1/receipt/quick', { mint: MINT }, pay('t1'));
    expect(two.json()).toEqual(one.json()); expect(f.settle).toHaveBeenCalledTimes(1);
    expect((await post(a, '/v1/receipt/quick', { mint: MINT, positionUsd: 50 }, pay('t1'))).statusCode).toBe(409);
    expect((await post(a, '/v1/receipt/full', { mint: MINT }, pay('t1'))).statusCode).toBe(409);
  });
  it('runs one of two simultaneous uses', async () => {
    const f = fakePayments(); const a = await app(c(), f.server);
    const codes = (await Promise.all([1, 2].map(() => post(a, '/v1/receipt/quick', { mint: MINT }, pay('t2'))))).map((r) => r.statusCode);
    expect(codes).toContain(200); expect(f.settle).toHaveBeenCalledTimes(1);
  });
  it('does not settle an invalid payment', async () => {
    const f = fakePayments({ valid: false });
    expect((await post(await app(c(), f.server), '/v1/receipt/quick', { mint: MINT }, pay('t3'))).statusCode).toBe(402);
    expect(f.settle).not.toHaveBeenCalled();
  });
  it('withholds the result when settlement fails or is unknown', async () => {
    for (const [mode, code] of [['fail', 402], ['throw', 502]] as const) {
      const a = await app(c(), fakePayments({ settle: mode }).server);
      const r = await post(a, '/v1/receipt/quick', { mint: MINT }, pay('t4'));
      expect(r.statusCode).toBe(code); expect(r.body).not.toContain('signature":');
      if (mode === 'throw') expect((await post(a, '/v1/receipt/quick', { mint: MINT }, pay('t4'))).statusCode).toBe(409);
    }
  });
});

describe('auth', () => {
  it('accepts only a correctly signed Privy token', async () => {
    const { publicKey, privateKey } = await generateKeyPair('ES256', { extractable: true });
    const auth = createAuth(cfg({ PRIVY_APP_ID: 'app', PRIVY_VERIFICATION_KEY: await exportSPKI(publicKey) }));
    const make = (aud: string) => new SignJWT({}).setProtectedHeader({ alg: 'ES256' }).setIssuer('privy.io').setAudience(aud).setSubject('did:privy:1').setExpirationTime('1h').sign(privateKey);
    expect(await auth.user(`Bearer ${await make('app')}`)).toBe('did:privy:1');
    expect(await auth.user(`Bearer ${await make('other')}`)).toBeNull();
    expect(await auth.user('Bearer junk')).toBeNull();
  });
});

describe('safety', () => {
  it('blocks private webhook targets', () => {
    for (const ip of ['127.0.0.1', '10.1.1.1', '169.254.169.254', '192.168.1.1', '::1', 'fd00::1', '::ffff:127.0.0.1']) expect(isPublicAddress(ip), ip).toBe(false);
    expect(isPublicAddress('8.8.8.8')).toBe(true);
    for (const u of ['http://a.com', 'https://localhost', 'https://x.local/a', 'https://a.com:8080', 'https://u:p@a.com']) expect(parseWebhook(u), u).toBeNull();
  });
  it('encrypts the cache', () => {
    const k = Buffer.alloc(32, 1);
    const s = seal(k, { secretPrice: 5 });
    expect(s.toString()).not.toContain('secretPrice');
    expect(open(k, s)).toEqual({ secretPrice: 5 });
  });
  it('caps spending', () => {
    const dir = mkdtempSync(join(tmpdir(), 'f-'));
    const o = { dailyCapUsd: 0.05, maxCallUsd: 0.02, network: 'n', asset: 'usdc', ledger: join(dir, 'l.json') };
    const g = createSpendGuard(o);
    const r = { network: 'n', asset: 'usdc', amount: '20000' };
    expect([g.reserve(r), g.reserve(r)]).toEqual([null, null]);
    expect(g.reserve(r)).toMatch(/cap/);
    expect(g.reserve({ ...r, amount: '30000' })).toMatch(/per-call/);
    expect(g.reserve({ ...r, asset: 'x' })).toMatch(/USDC/);
    writeFileSync(o.ledger, 'broken');
    expect(() => g.reserve(r)).toThrow();
  });
});

describe('live provider', () => {
  it('reads trade direction from the token side', () => {
    const a = { to_token_address: 'M', from_token_address: 'S', price_to_in_usd: '2', price_from_in_usd: '150', volume_in_usd: '10', tx_from_address: 'w', tx_hash: 'h', block_timestamp: '2026-12-01T00:00:00Z' };
    expect(parseTrade('M', a)).toMatchObject({ side: 'buy', priceUsd: 2 });
    expect(parseTrade('S', a)).toMatchObject({ side: 'sell', priceUsd: 150 });
    expect(parseTrade('Z', a)).toBeNull();
  });
  it('sends the key as a header only, caches, and respects the budget', async () => {
    const seen: { url: string; headers: any }[] = [];
    const f = (async (url: string, init: any) => { seen.push({ url, headers: init.headers }); return new Response(JSON.stringify([]), { status: 200 }); }) as unknown as typeof fetch;
    const p = new LiveProvider(cfg({ COINGECKO_API_KEY: 'test-key-value', CACHE_SECRET: 's', DAILY_CALL_BUDGET: '1' }), new MemoryStore(), f);
    await p.headlines('coin'); await p.headlines('coin');
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).not.toContain('test-key-value');
    expect(seen[0]!.headers['x-cg-pro-api-key']).toBe('test-key-value');
    await expect(p.headlines('other')).rejects.toThrow(/budget/);
  });
});

describe('agent', () => {
  it('records, grades inside the window only, and scores', async () => {
    const store = new MemoryStore(); let now = 1_000_000;
    const agent = createAgent(store, () => new SyntheticProvider(), [MINT], () => now);
    await agent.snapshot();
    now += 90 * 3600; await agent.grade();
    expect((await scorecard(store)).graded).toBe(0);
    await agent.snapshot(); now += 86400 + 60; await agent.grade();
    const s = await scorecard(store);
    expect(s.graded).toBe(1); expect(s.sampleWarning).toBeTruthy();
    const day = new Date(1_000_000 * 1000).toISOString().slice(0, 10);
    expect(digest(day, await store.snapshots(10)).count).toBeGreaterThan(0);
  });
  it('answers Telegram within a limit', async () => {
    const store = new MemoryStore();
    expect(await reply(`/doorway ${MINT} 500`, 1, store, () => new SyntheticProvider(), true)).toContain('Synthetic');
    expect(await reply('hello', 1, store, () => new SyntheticProvider(), true)).toContain('Send:');
  });
});

describe('research views', () => {
  it('serves search, radar and a token dossier, and caps uncached views', async () => {
    const a = await app(cfg({ MARKET_VIEWS_PER_DAY: '3' }));
    const s = await a.inject('/v1/search?q=syn'); expect(s.json().results.length).toBeGreaterThan(0);
    const r = (await a.inject('/v1/radar')).json();
    expect(r.rows.length).toBe(10);
    const ratios = r.rows.map((x: any) => x.exitRatio); expect(ratios).toEqual([...ratios].sort((x, y) => y - x));
    const t = (await a.inject(`/v1/token/${MINT}`)).json();
    expect(t.curve.map((c: any) => c.positionUsd)).toEqual([100, 1000, 10000, 50000]);
    expect(t.chart.length).toBeGreaterThan(24); expect(t.headlines.length).toBeGreaterThan(0);
    expect((await a.inject('/v1/radar')).statusCode).toBe(200); // cached, costs nothing
    expect((await a.inject('/v1/search?q=other')).statusCode).toBe(429);
    expect((await a.inject('/v1/search?q=a')).statusCode).toBe(400);
    expect((await a.inject('/v1/token/nope')).statusCode).toBe(400);
  });
});

describe('bag check and radar views', () => {
  it('values a wallet against live quotes and offers three radar lists', async () => {
    const a = await app(cfg());
    const b = (await a.inject({ method: 'POST', url: '/v1/bag', payload: { wallet: MINT } })).json();
    expect(b.rows.length).toBe(4);
    expect(b.fetchUsd).toBeGreaterThan(0); expect(b.fetchUsd).toBeLessThanOrEqual(b.checkedMarkedUsd * 1.05);
    expect((await a.inject('/v1/radar?view=new')).json().view).toBe('new');
    expect((await a.inject('/v1/radar?view=bad')).statusCode).toBe(400);
    expect((await a.inject({ method: 'POST', url: '/v1/bag', payload: { wallet: 'nope' } })).statusCode).toBe(400);
    const t = (await a.inject(`/v1/token/${MINT}`)).json();
    expect(t.venues.pools.length).toBeGreaterThan(0);
  });
});

describe('watch board and exit ceiling', () => {
  it('quotes a watched list and says how large an exit can be', async () => {
    const a = await app(cfg());
    const b = (await a.inject({ method: 'POST', url: '/v1/board', payload: { mints: [MINT, MINT] } })).json();
    expect(b.rows.length).toBe(1); expect(b.rows[0].status).toBe('quoted');
    expect((await a.inject({ method: 'POST', url: '/v1/board', payload: { mints: [] } })).statusCode).toBe(400);
    const t = (await a.inject(`/v1/token/${MINT}`)).json();
    expect(['at least', 'about', 'under']).toContain(t.ceiling.bound);
    expect((await a.inject('/v1/usage')).json().endpoints).toBeDefined();
  });
});

describe('rpc proxy', () => {
  it('forwards only the read methods wallet payments need', async () => {
    const upstream = vi.fn(async () => new Response('{"jsonrpc":"2.0","id":1,"result":{}}'));
    vi.stubGlobal('fetch', upstream);
    const a = await app();
    expect((await post(a, '/v1/rpc', { jsonrpc: '2.0', id: 1, method: 'sendTransaction', params: ['x'] })).statusCode).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
    expect((await post(a, '/v1/rpc', { jsonrpc: '2.0', id: 1, method: 'getLatestBlockhash' })).statusCode).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

describe('blank env values', () => {
  it('fall back to defaults, as .env files list unused settings as empty', () => {
    const c = loadConfig({ SOLANA_RPC_URL: '', X402_NETWORK: 'mainnet' });
    expect(c.rpcUrl).toBe('https://api.mainnet-beta.solana.com');
  });
});

describe('saved receipts', () => {
  async function setup() {
    const keys = await generateKeyPair('ES256', { extractable: true });
    const c = cfg({ PRIVY_APP_ID: 'app', PRIVY_VERIFICATION_KEY: await exportSPKI(keys.publicKey), FREE_QUICK_PER_DAY: '5', ALLOW_ANON_FREE: 'true', RECEIPT_SIGNING_SEED: 'cd'.repeat(32) });
    const bearer = async (sub: string) => ({ authorization: `Bearer ${await new SignJWT({}).setProtectedHeader({ alg: 'ES256' }).setIssuer('privy.io').setAudience('app').setSubject(sub).setExpirationTime('5m').sign(keys.privateKey)}` });
    return { c, alice: await bearer('alice'), bob: await bearer('bob') };
  }
  const list = (a: Awaited<ReturnType<typeof app>>, headers = {}) => a.inject({ method: 'GET', url: '/v1/receipts', headers });

  it('files free and paid receipts under the signed-in account only', async () => {
    const { c, alice, bob } = await setup();
    const a = await app(c, fakePayments().server);
    const free = await post(a, '/v1/receipt/quick', { mint: MINT }, alice);
    expect(free.json().saved).toBe(true);
    const paid = await post(a, '/v1/receipt/quick', { mint: MINT }, { ...alice, ...pay('one') });
    expect(paid.json()).toMatchObject({ charged: true, saved: true });
    const mine = (await list(a, alice)).json().receipts;
    expect(mine.map((r: any) => r.data.id).sort()).toEqual([free, paid].map((r) => r.json().receipt.data.id).sort());
    expect((await list(a, bob)).json().receipts).toEqual([]);
    expect((await list(a)).statusCode).toBe(401);
  });
  it('accepts an earlier receipt only with a valid server signature', async () => {
    const { c, alice } = await setup();
    const a = await app(c);
    const anon = await post(a, '/v1/receipt/quick', { mint: MINT });
    expect(anon.json().saved).toBeUndefined();
    const r = anon.json().receipt;
    expect((await post(a, '/v1/receipts', { receipt: { ...r, data: { ...r.data, symbol: 'FAKE' } } }, alice)).statusCode).toBe(400);
    expect((await post(a, '/v1/receipts', { receipt: r })).statusCode).toBe(401);
    expect((await post(a, '/v1/receipts', { receipt: r }, alice)).statusCode).toBe(200);
    await post(a, '/v1/receipts', { receipt: r }, alice);
    expect((await list(a, alice)).json().receipts).toEqual([r]);
  });
});
