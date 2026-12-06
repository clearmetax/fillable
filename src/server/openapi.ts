import { z } from 'zod';
import { PRICES } from './payments.js';
import { receiptBody, watchBody } from './schemas.js';

const post = (summary: string, schema: z.ZodType, price: string) => ({
  post: { summary, description: `${price} USDC per call via x402 (PAYMENT-SIGNATURE header), or free quota.`,
    requestBody: { required: true, content: { 'application/json': { schema: z.toJSONSchema(schema, { io: 'input' }) } } },
    responses: { '200': { description: 'Result' }, '402': { description: 'Payment required' } } },
});
export const openapi = (url: string) => ({
  openapi: '3.1.0', info: { title: 'Fillable', version: '0.1.0' }, servers: [{ url }],
  paths: {
    '/v1/receipt/quick': post('Doorway and Both Legs', receiptBody, PRICES.quick),
    '/v1/receipt/full': post('All five lines', receiptBody, PRICES.full),
    '/v1/watch': post('24 hour watch with signed webhooks', watchBody, PRICES.watch),
    '/v1/receipts': {
      get: { summary: 'Receipts saved to the signed-in account, newest first (Privy bearer token)', responses: { '200': { description: 'Receipts' }, '401': { description: 'Sign in' } } },
      post: { summary: 'Add a receipt signed by this server to the account (Privy bearer token)', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['receipt'], properties: { receipt: { type: 'object' } } } } } }, responses: { '200': { description: 'Saved' }, '400': { description: 'Not signed by this server' }, '401': { description: 'Sign in' } } },
    },
    '/v1/search': { get: { summary: 'Find tokens by name or symbol (free)', parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Matches' } } } },
    '/v1/board': { post: { summary: 'Exit quality now for up to 10 mints (free)', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['mints'], properties: { mints: { type: 'array', items: { type: 'string' }, maxItems: 10 }, positionUsd: { type: 'number' } } } } } }, responses: { '200': { description: 'Board' } } } },
    '/v1/usage': { get: { summary: 'CoinGecko requests sent since the server started, by endpoint', responses: { '200': { description: 'Usage' } } } },
    '/v1/bag': { post: { summary: 'Whole-wallet exit check (free)', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['wallet'], properties: { wallet: { type: 'string' } } } } } }, responses: { '200': { description: 'Bag' } } } },
    '/v1/radar': { get: { summary: 'Trending, new or top-volume tokens ranked by exit quality (free)', parameters: [{ name: 'view', in: 'query', schema: { type: 'string', enum: ['trending', 'new', 'volume', 'screen'] } }], responses: { '200': { description: 'Radar' } } } },
    '/v1/token/{mint}': { get: { summary: 'Token context, exit curve, chart and headlines (free)', parameters: [{ name: 'mint', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Dossier' } } } },
    '/v1/stocks': { get: { summary: 'Tokenized stocks, ETFs and commodities (free)', responses: { '200': { description: 'Assets' } } } },
    '/v1/stocks/{id}': { get: { summary: 'Solana tokens for one asset and what selling each returns (free)', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { '200': { description: 'Exits' } } } },
    '/v1/scorecard': { get: { summary: 'Graded claims', responses: { '200': { description: 'Scorecard' } } } },
  },
});
