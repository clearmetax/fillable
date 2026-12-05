/** Minimal TypeScript client. Pass a payment-enabled fetch (see src/mcp/spend.ts) to pay with x402. */
import type { Receipt } from '../engine/receipt.js';
export interface Signed<T> { data: T; signature: string; publicKey: string }
export interface ReceiptInput { mint: string; positionUsd?: number; hours?: number; callTs?: number; cohortSize?: number; sizeUsd?: number }
export function fillableClient(baseUrl: string, fetchFn: typeof fetch = fetch) {
  async function call<T>(path: string, body?: unknown): Promise<T> {
    const res = await fetchFn(`${baseUrl.replace(/\/$/, '')}${path}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) throw new Error(json.error ?? `Fillable returned ${res.status}`);
    return json as T;
  }
  return {
    quick: (q: ReceiptInput) => call<{ receipt: Signed<Receipt>; charged: boolean }>('/v1/receipt/quick', q),
    full: (q: ReceiptInput) => call<{ receipt: Signed<Receipt>; charged: boolean }>('/v1/receipt/full', q),
    watch: (q: { mint: string; positionUsd?: number; webhookUrl: string }) => call<{ watchId: string; webhookSecret: string; expiresAt: number }>('/v1/watch', q),
    scorecard: () => call<unknown>('/v1/scorecard'),
  };
}
