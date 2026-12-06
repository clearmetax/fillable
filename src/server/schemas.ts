import { z } from 'zod';
export const mint = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, 'Not a Solana mint address');
export const receiptBody = z.object({
  mint,
  positionUsd: z.number().min(10).max(1_000_000).default(1000),
  hours: z.number().int().min(1).max(168).default(24),
  callTs: z.number().int().positive().optional(),
  cohortSize: z.number().int().min(1).max(10000).default(100),
  sizeUsd: z.number().min(1).max(100000).default(100),
}).strict();
export const watchBody = z.object({ mint, positionUsd: z.number().min(10).max(1_000_000).default(1000), webhookUrl: z.string().url().max(500) }).strict();
export const searchQuery = z.string().trim().min(2).max(50);
export const radarView = z.enum(['trending', 'new', 'volume', 'screen']).default('trending');
export const bagBody = z.object({ wallet: mint }).strict();
export const boardBody = z.object({ mints: z.array(mint).min(1).max(10), positionUsd: z.number().min(10).max(1_000_000).default(1000) }).strict();
export const assetId = z.string().regex(/^[a-z0-9-]{1,80}$/);

export const rpcBody = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string().max(40), z.number()]),
  method: z.enum(['getAccountInfo', 'getLatestBlockhash', 'getMultipleAccounts']),
  params: z.array(z.unknown()).max(3).optional(),
});

/** A receipt this server signed earlier. The signature is what makes the contents trustworthy, so the shape check stays loose. */
export const keepBody = z.object({
  receipt: z.object({ data: z.looseObject({ id: z.string().uuid(), issuedAt: z.string().datetime() }), signature: z.string().max(200), publicKey: z.string().max(200) }),
}).strict();
