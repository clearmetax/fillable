import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from '@x402/core/http';
import { HTTPFacilitatorClient, x402ResourceServer } from '@x402/core/server';
import { createFacilitatorConfig } from '@payai/facilitator';
import { SOLANA_DEVNET_CAIP2, SOLANA_MAINNET_CAIP2 } from '@x402/svm';
import { ExactSvmScheme } from '@x402/svm/exact/server';
import type { Config } from './config.js';
import { canonical, sha256 } from './sign.js';
import type { Store } from './store.js';

export const PRICES = { quick: '0.02', full: '0.15', watch: '0.75' } as const;
export type Product = keyof typeof PRICES;

/** The slice of x402ResourceServer this app uses, so tests can substitute it. */
export type PaymentServer = Pick<x402ResourceServer, 'buildPaymentRequirements' | 'createPaymentRequiredResponse' | 'findMatchingRequirements' | 'verifyPayment' | 'settlePayment'>;

export async function createPaymentServer(cfg: Config): Promise<PaymentServer | null> {
  if (!cfg.payTo) return null;
  const facilitator = cfg.payaiKeyId ? createFacilitatorConfig(cfg.payaiKeyId, cfg.payaiKeySecret) : {};
  const server = new x402ResourceServer(new HTTPFacilitatorClient({ ...facilitator, url: cfg.facilitatorUrl, timeoutMs: 30000 }));
  server.register(network(cfg), new ExactSvmScheme());
  await server.initialize();
  return server;
}
export const network = (cfg: Config) => (cfg.network === 'mainnet' ? SOLANA_MAINNET_CAIP2 : SOLANA_DEVNET_CAIP2) as `${string}:${string}`;

export interface PaidResult { status: number; body: unknown; headers?: Record<string, string> }

/** Verify, do the work, then settle only if the result is worth charging for. */
export async function runPaid(a: {
  server: PaymentServer; store: Store; cfg: Config; product: Product; path: string; request: unknown; header: string | undefined;
  /** Why free access was refused, shown to people who have not attached a payment. */
  refusal?: string;
  work: () => Promise<{ body: unknown; billable: boolean; commit?: () => Promise<void> }>;
}): Promise<PaidResult> {
  const { server, store, cfg, product } = a;
  const accepts = await server.buildPaymentRequirements({ scheme: 'exact', network: network(cfg), payTo: cfg.payTo, price: `$${PRICES[product]}`, maxTimeoutSeconds: 120 });
  const required = async (error: string): Promise<PaidResult> => {
    const body = await server.createPaymentRequiredResponse(accepts, { url: `${cfg.publicUrl}${a.path}`, description: `Fillable ${product}`, mimeType: 'application/json' }, error);
    return { status: 402, body, headers: { 'payment-required': encodePaymentRequiredHeader(body) } };
  };
  if (!a.header) return required(a.refusal ?? 'Payment required');
  let payload;
  try { payload = decodePaymentSignatureHeader(a.header); } catch { return required('Unreadable payment header'); }
  const match = server.findMatchingRequirements(accepts, payload);
  if (!match) return required('Payment does not match the current price or network');
  const id = sha256(canonical(payload.payload));
  const fingerprint = sha256(canonical({ path: a.path, request: a.request }));
  const claim = await store.claimPayment(id, fingerprint);
  if (!claim.claimed) {
    const row = claim.row;
    if (row.fingerprint !== fingerprint) return { status: 409, body: { error: 'This payment was already used for a different request.' } };
    if (row.status === 'done') return { status: 200, body: row.response, headers: row.settlement ? { 'payment-response': row.settlement } : undefined };
    return { status: 409, body: { error: row.status === 'working' ? 'This request is still running.' : 'Settlement outcome is unknown. Check your wallet before paying again.' } };
  }
  let settling = false;
  try {
    const verified = await server.verifyPayment(payload, match);
    if (!verified.isValid) { await store.releasePayment(id); return required(verified.invalidReason ?? 'Payment is not valid'); }
    const result = await a.work();
    if (!result.billable) { await store.releasePayment(id); return { status: 200, body: { ...(result.body as object), charged: false } }; }
    settling = true;
    const settled = await server.settlePayment(payload, match);
    if (!settled.success) { settling = false; await store.releasePayment(id); return required(settled.errorReason ?? 'Settlement failed'); }
    const body = { ...(result.body as object), charged: true };
    const settlement = encodePaymentResponseHeader(settled);
    await store.updatePayment(id, { fingerprint, status: 'done', response: body, settlement });
    await result.commit?.();
    return { status: 200, body, headers: { 'payment-response': settlement } };
  } catch (e) {
    if (settling) { await store.updatePayment(id, { fingerprint, status: 'settle_unknown' }); return { status: 502, body: { error: 'Settlement outcome is unknown. Check your wallet before paying again.' } }; }
    await store.releasePayment(id);
    throw e;
  }
}
