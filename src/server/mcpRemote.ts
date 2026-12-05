import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { RadarView } from '../providers/market.js';
import { assetId, boardBody, mint, radarView, searchQuery } from './schemas.js';
import { PRICES } from './payments.js';

const text = (v: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(v) }] });

/** Free tools only. Paid calls go through the local fillable-mcp package, which holds the caller's own wallet. */
export function registerRemoteMcp(app: FastifyInstance, tools: { scorecard: () => Promise<unknown>; search: (q: string) => Promise<unknown>; radar: (view?: RadarView) => Promise<unknown>; bag: (wallet: string) => Promise<unknown>; board: (mints: string[], positionUsd?: number) => Promise<unknown>; token: (mint: string) => Promise<unknown>; assets: () => Promise<unknown>; stock: (id: string) => Promise<unknown> }) {
  app.post('/mcp', async (req, reply) => {
    const server = new McpServer({ name: 'fillable', version: '0.1.0' });
    server.registerTool('pricing', { description: 'Prices in USDC and how to pay.' }, async () => text({ prices: PRICES, pay: 'x402 on Solana via the fillable-mcp package or REST' }));
    server.registerTool('scorecard', { description: 'Graded public claims against the baseline.' }, async () => text(await tools.scorecard()));
    server.registerTool('search_tokens', { description: 'Find Solana tokens by name or symbol (CoinGecko).', inputSchema: { query: searchQuery } }, async (a: any) => text(await tools.search(a.query)));
    server.registerTool('exit_radar', { description: 'Trending, newest or highest-volume Solana tokens ranked by how much of a $1,000 position survives an immediate sale.', inputSchema: { view: radarView } }, async (a: any) => text(await tools.radar(a.view)));
    server.registerTool('exit_board', { description: 'Exit quality right now for up to 10 mints.', inputSchema: boardBody.shape }, async (a: any) => text(await tools.board(a.mints, a.positionUsd)));
    server.registerTool('bag_check', { description: 'What a Solana wallet is marked at against what each holding would fetch if sold now.', inputSchema: { wallet: mint } }, async (a: any) => text(await tools.bag(a.wallet)));
    server.registerTool('token_dossier', { description: 'Market context, holder concentration, exit curve and headlines for a mint.', inputSchema: { mint } }, async (a: any) => text(await tools.token(a.mint)));
    server.registerTool('stock_list', { description: 'Tokenized stocks, ETFs and commodities by onchain volume (CoinGecko RWA data).' }, async () => text(await tools.assets()));
    server.registerTool('stock_exits', { description: 'Every Solana token for one real-world asset (id from stock_list), with what selling $1k and $25k would return now.', inputSchema: { id: assetId } }, async (a: any) => text(await tools.stock(a.id)));
    server.registerTool('quick_receipt', { description: 'Free-quota Doorway and Both Legs receipt for a Solana mint.', inputSchema: { mint, positionUsd: z.number().min(10).max(1_000_000).default(1000) } }, async (args: any) => {
      const res = await app.inject({ method: 'POST', url: '/v1/receipt/quick', payload: { mint: args.mint, positionUsd: args.positionUsd }, headers: forward(req.headers), remoteAddress: req.ip });
      return text(res.json());
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    reply.hijack();
    reply.raw.on('close', () => { void transport.close(); void server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req.raw, reply.raw, req.body);
  });
}
const forward = (h: Record<string, unknown>) => Object.fromEntries(['authorization', 'cf-connecting-ip'].filter((k) => h[k]).map((k) => [k, String(h[k])]));
