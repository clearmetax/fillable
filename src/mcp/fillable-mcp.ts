#!/usr/bin/env node
/** Local MCP server. Holds YOUR payer key, on your machine, under a hard daily cap. */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createKeyPairSignerFromBytes, getBase58Encoder } from '@solana/kit';
import { wrapFetchWithPayment } from '@x402/fetch';
import { x402Client } from '@x402/core/client';
import { SOLANA_DEVNET_CAIP2, SOLANA_MAINNET_CAIP2, USDC_DEVNET_ADDRESS, USDC_MAINNET_ADDRESS } from '@x402/svm';
import { ExactSvmScheme } from '@x402/svm/exact/client';
import { z } from 'zod';
import { fillableClient } from '../sdk/client.js';
import { mint, receiptBody, watchBody } from '../server/schemas.js';
import { createSpendGuard } from './spend.js';

const env = process.env;
const mainnet = env.X402_NETWORK === 'mainnet';
const net = (mainnet ? SOLANA_MAINNET_CAIP2 : SOLANA_DEVNET_CAIP2) as `${string}:${string}`;
const guard = createSpendGuard({
  dailyCapUsd: Number(env.FILLABLE_DAILY_CAP_USD ?? 1), maxCallUsd: Number(env.FILLABLE_MAX_CALL_USD ?? 0.75),
  network: net, asset: mainnet ? USDC_MAINNET_ADDRESS : USDC_DEVNET_ADDRESS, ledger: env.FILLABLE_LEDGER ?? join(homedir(), '.fillable-spend.json'),
});
let payingFetch: typeof fetch = fetch;
if (env.FILLABLE_PAYER_SECRET) {
  const signer = await createKeyPairSignerFromBytes(getBase58Encoder().encode(env.FILLABLE_PAYER_SECRET));
  const client = new x402Client().register(net, new ExactSvmScheme(signer));
  client.onBeforePaymentCreation(async ({ selectedRequirements }) => {
    const reason = guard.reserve(selectedRequirements as any);
    return reason ? { abort: true as const, reason } : undefined;
  });
  payingFetch = wrapFetchWithPayment(fetch, client) as typeof fetch;
}
const api = fillableClient(env.FILLABLE_URL ?? 'http://localhost:8787', payingFetch);
const server = new McpServer({ name: 'fillable-mcp', version: '0.1.0' });
const run = async (fn: () => Promise<unknown>) => {
  try { return { content: [{ type: 'text' as const, text: JSON.stringify(await fn()) }] }; }
  catch (e) { return { isError: true, content: [{ type: 'text' as const, text: (e as Error).message }] }; }
};
const shape = { mint, positionUsd: z.number().optional(), hours: z.number().optional(), callTs: z.number().optional(), cohortSize: z.number().optional(), sizeUsd: z.number().optional() };
server.registerTool('receipt_quick', { description: 'Doorway and Both Legs. Costs 0.02 USDC unless free quota applies.', inputSchema: shape }, (a) => run(() => api.quick(receiptBody.parse(a))));
server.registerTool('receipt_full', { description: 'All five lines. Costs 0.15 USDC.', inputSchema: shape }, (a) => run(() => api.full(receiptBody.parse(a))));
server.registerTool('watch_day', { description: '24h watch with signed webhook. Costs 0.75 USDC.', inputSchema: { mint, positionUsd: z.number().optional(), webhookUrl: z.string() } }, (a) => run(() => api.watch(watchBody.parse(a))));
server.registerTool('scorecard', { description: 'Graded claims. Free.' }, () => run(() => api.scorecard()));
server.registerTool('spend_today', { description: 'USDC reserved today against the cap.' }, () => run(async () => ({ spentUsd: guard.spentUsd() })));
await server.connect(new StdioServerTransport());
