import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { billable, type Receipt, type Tier } from '../engine/receipt.js';
import { LiveProvider } from '../providers/live.js';
import { SyntheticProvider } from '../providers/synthetic.js';
import { type Provider, UserError } from '../providers/types.js';
import { type Assets, type Bag, type Board, type Dossier, type Radar, type StockExits, assets, bag, board, dossier, memo, radar, stockExits } from '../service/market.js';
import { usage } from '../providers/live.js';
import type { RadarView } from '../providers/market.js';
import { buildReceipt, exitLine } from '../service/receipts.js';
import { digest, scorecard } from './agent.js';
import { createAuth } from './auth.js';
import type { Config } from './config.js';
import { registerRemoteMcp } from './mcpRemote.js';
import { PRICES, type PaymentServer, type Product, runPaid } from './payments.js';
import { assetId, bagBody, boardBody, mint as mintSchema, radarView, keepBody, receiptBody, rpcBody, searchQuery, watchBody } from './schemas.js';
import { createSigner } from './sign.js';
import type { SignedReceipt, Store } from './store.js';
import { parseWebhook } from './webhooks.js';

export interface Deps { cfg: Config; store: Store; payments: PaymentServer | null; provider?: () => Provider }
export const providerFactory = (cfg: Config, store: Store) => (): Provider => (cfg.dataMode === 'live' ? new LiveProvider(cfg, store) : new SyntheticProvider());

export async function buildApp({ cfg, store, payments, provider = providerFactory(cfg, store) }: Deps) {
  const app = Fastify({ bodyLimit: 16 * 1024, logger: false });
  const auth = createAuth(cfg);
  const signer = createSigner(cfg.signingSeed);
  const clientIp = (req: FastifyRequest) => (cfg.trustProxy && typeof req.headers['cf-connecting-ip'] === 'string' ? req.headers['cf-connecting-ip'] : req.ip);
  await app.register(rateLimit, { max: 60, timeWindow: '1 minute', keyGenerator: clientIp });

  app.addHook('onSend', async (_req, reply) => {
    reply.header('x-content-type-options', 'nosniff').header('referrer-policy', 'no-referrer').header('x-frame-options', 'DENY');
  });
  app.setErrorHandler((err: any, _req, reply) => {
    if (err instanceof UserError) return reply.code(err.status).send({ error: err.message });
    if (err?.name === 'ZodError') return reply.code(400).send({ error: err.issues?.[0] ? `${err.issues[0].path.join('.')}: ${err.issues[0].message}` : 'Invalid request' });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.message });
    console.error('request failed:', err.message);
    return reply.code(500).send({ error: 'Something went wrong. You were not charged unless the response says so.' });
  });

  /** Free quota for signed-in people (or anonymous use when explicitly allowed). */
  async function free(req: FastifyRequest, product: Product): Promise<{ ok: true; key: string } | { ok: false; error: string } | null> {
    const limit = product === 'quick' ? cfg.freeQuick : cfg.freeFull;
    if (limit <= 0) return null;
    const user = await auth.user(req.headers.authorization);
    let who = user;
    if (!who) {
      if (!cfg.allowAnonFree) return null;
      const token = req.headers['cf-turnstile-response'];
      if (!(await auth.turnstile(typeof token === 'string' ? token : undefined, clientIp(req)))) return { ok: false, error: 'Human check failed. Reload and try again.' };
      who = `ip:${clientIp(req)}`;
    }
    const kind = product === 'quick' ? 'quick' : 'full';
    const key = `free:${new Date().toISOString().slice(0, 10)}:${kind}:${who}`;
    if (!(await store.take(key, 1, limit))) return { ok: false, error: 'Free quota used up for today. Pay per call with x402, or come back after 00:00 UTC.' };
    return { ok: true, key };
  }

  async function metered(req: FastifyRequest, reply: FastifyReply, product: Product, request: unknown, work: () => Promise<{ body: object; billable: boolean; commit?: () => Promise<void> }>, deliver: (body: object) => Promise<object> = async (b) => b) {
    const header = typeof req.headers['payment-signature'] === 'string' ? req.headers['payment-signature'] : undefined;
    let refusal: string | undefined;
    if (!header) {
      const f = await free(req, product);
      if (f?.ok) {
        const r = await work();
        await r.commit?.();
        return reply.send(await deliver({ ...r.body, charged: false, access: 'free quota' }));
      }
      if (f && !payments) return reply.code(429).send({ error: f.error });
      refusal = f?.error;
    }
    if (!payments) return reply.code(402).send({ error: 'Paid calls are not enabled on this server, and no free quota applies. Sign in, or set X402_PAY_TO.' });
    const r = await runPaid({ server: payments, store, cfg, product, path: req.url.split('?')[0]!, request, header, work, refusal });
    return reply.code(r.status).headers(r.headers ?? {}).send(r.status === 200 ? await deliver(r.body as object) : r.body);
  }

  /** Files a delivered receipt under the signed-in account. It never fails a request: the receipt may already be paid for. */
  async function keep(req: FastifyRequest, body: object) {
    const signed = (body as { receipt?: SignedReceipt }).receipt;
    const user = signed && (await auth.user(req.headers.authorization));
    if (!user) return body;
    try { await store.saveReceipt(user, signed); return { ...body, saved: true }; }
    catch (e) { console.error('receipt not saved:', (e as Error).message); return { ...body, saved: false }; }
  }

  const receipt = (tier: Tier) => async (req: FastifyRequest, reply: FastifyReply) => {
    const q = receiptBody.parse(req.body);
    if (q.callTs && q.callTs > Date.now() / 1000) throw new UserError('The call time is in the future.', 400);
    return metered(req, reply, tier, q, async () => {
      const r: Receipt = await buildReceipt(provider(), tier, q, cfg.dataMode);
      return { body: { receipt: signer.sign(r) }, billable: billable(r) };
    }, (body) => keep(req, body));
  };
  app.post('/v1/receipt/quick', receipt('quick'));
  app.post('/v1/receipt/full', receipt('full'));

  const account = async (req: FastifyRequest) => {
    const user = await auth.user(req.headers.authorization);
    if (!user) throw new UserError('Sign in to see the receipts saved to your account.', 401);
    return user;
  };
  app.get('/v1/receipts', async (req, reply) => reply.header('cache-control', 'private, no-store').send({ receipts: await store.receipts(await account(req), 50) }));
  // Adds a receipt obtained while signed out. Only receipts carrying this server's signature are accepted.
  app.post('/v1/receipts', { bodyLimit: 64 * 1024 }, async (req) => {
    const user = await account(req);
    const { receipt: r } = keepBody.parse(req.body);
    if (r.publicKey !== signer.publicKey || !signer.verify(r.data, r.signature)) throw new UserError('That receipt was not signed by this server.', 400);
    await store.saveReceipt(user, r as unknown as SignedReceipt);
    return { saved: true };
  });

  app.post('/v1/watch', async (req, reply) => {
    const q = watchBody.parse(req.body);
    if (!parseWebhook(q.webhookUrl)) throw new UserError('The webhook must be a public https URL on port 443.', 400);
    return metered(req, reply, 'watch', q, async () => {
      const p = provider();
      const line = await exitLine(p, await p.token(q.mint), q.positionUsd);
      const id = randomUUID();
      const secret = randomBytes(32).toString('hex');
      const expiresAt = Math.floor(Date.now() / 1000) + 86400;
      const ratio = line.value?.quotes.find((x) => x.fraction === 1)?.ratio;
      if (ratio === undefined) return { body: { error: 'No sell route, so no watch was created.' }, billable: false };
      return { body: { watchId: id, webhookSecret: secret, expiresAt, exitRatio: ratio }, billable: true, commit: () => store.addWatch({ id, ...q, secret, expiresAt, lastRatio: ratio }) };
    });
  });

  // Free research views. Results are shared between callers, and their data use is capped separately from paid calls.
  const boardMemo = memo<Board>(60_000);
  const bagMemo = memo<Bag>(60_000);
  const radarMemo = memo<Radar>(5 * 60_000);
  const dossierMemo = memo<Dossier>(2 * 60_000);
  const searchMemo = memo<unknown>(60_000);
  const assetsMemo = memo<Assets>(5 * 60_000);
  const stockMemo = memo<StockExits>(2 * 60_000);
  const budget = async () => {
    if (!(await store.take(`market:${new Date().toISOString().slice(0, 10)}`, 1, cfg.marketViewsPerDay))) throw new UserError('Free research views are used up for today. Receipts still work.', 429);
  };
  const limited = { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };
  const research = {
    search: (q: string) => searchMemo(q.toLowerCase(), async () => { await budget(); const p = provider(); return { results: await p.search(q), attribution: p.attribution }; }),
    radar: (view: RadarView = 'trending') => radarMemo(view, async () => { await budget(); return radar(provider(), view); }),
    bag: (wallet: string) => bagMemo(wallet, async () => { await budget(); return bag(provider(), wallet); }),
    board: (mints: string[], positionUsd = 1000) => { const list = [...new Set(mints)].sort(); return boardMemo(`${positionUsd}:${list}`, async () => { await budget(); return board(provider(), list, positionUsd); }); },
    token: (m: string) => dossierMemo(m, async () => { await budget(); return dossier(provider(), m); }),
    assets: () => assetsMemo('all', async () => { await budget(); return assets(provider()); }),
    stock: (id: string) => stockMemo(id, async () => { await budget(); return stockExits(provider(), id); }),
  };
  app.get('/v1/search', limited, async (req) => research.search(searchQuery.parse((req.query as { q?: string }).q)));
  app.get('/v1/radar', limited, (req) => research.radar(radarView.parse((req.query as { view?: string }).view)));
  // POST keeps wallet addresses out of URLs and access logs.
  app.post('/v1/bag', { config: { rateLimit: { max: 6, timeWindow: '1 minute' } } }, async (req) => research.bag(bagBody.parse(req.body).wallet));
  app.get<{ Params: { mint: string } }>('/v1/token/:mint', limited, async (req) => research.token(mintSchema.parse(req.params.mint)));

  app.post('/v1/board', limited, async (req) => { const q = boardBody.parse(req.body); return research.board(q.mints, q.positionUsd); });
  app.get('/v1/stocks', limited, () => research.assets());
  app.get<{ Params: { id: string } }>('/v1/stocks/:id', limited, async (req) => research.stock(assetId.parse(req.params.id)));
  app.get('/v1/usage', () => usage());

  // Public Solana RPC endpoints refuse browser origins, so wallet payments read through here. Read-only methods only.
  app.post('/v1/rpc', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const q = rpcBody.parse(req.body);
    try {
      const r = await fetch(cfg.rpcUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(q), signal: AbortSignal.timeout(10_000) });
      return reply.code(r.status).type('application/json').send(await r.text());
    } catch {
      return reply.code(502).send({ error: 'The Solana RPC did not answer. Try again.' });
    }
  });

  app.get('/v1/scorecard', () => scorecard(store));
  app.get<{ Params: { day: string } }>('/v1/claims/:day', async (req) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(req.params.day)) throw new UserError('Use YYYY-MM-DD.', 400);
    return digest(req.params.day, await store.snapshots(5000));
  });
  app.get('/v1/config', async () => ({
    dataMode: cfg.dataMode, source: cfg.source, prices: PRICES, paidEnabled: !!payments, network: cfg.network,
    privyAppId: cfg.privyAppId || null, turnstileSiteKey: cfg.turnstileSite || null, anonFree: cfg.allowAnonFree,
    free: { quick: cfg.freeQuick, full: cfg.freeFull }, receiptPublicKey: signer.publicKey,
  }));
  app.get('/health', async () => ({ ok: true }));
  app.get('/openapi.json', async () => (await import('./openapi.js')).openapi(cfg.publicUrl));
  registerRemoteMcp(app, { scorecard: () => scorecard(store), ...research });

  const web = resolve(process.cwd(), 'web/dist');
  if (existsSync(web)) await app.register(fastifyStatic, { root: web });
  return app;
}
