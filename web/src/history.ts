/** Receipts this browser has printed, so a reload loses nothing even when signed out. */
import type { Signed } from './api';

const KEY = 'fillable.receipts.v1';
const MAX = 30;

export function localReceipts(): Signed[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? (v as Signed[]).filter((r) => r?.data?.id && r.data.lines && r.signature) : [];
  } catch { return []; }
}
export function rememberReceipt(r: Signed): void {
  try { localStorage.setItem(KEY, JSON.stringify(merge([r], localReceipts()).slice(0, MAX))); } catch { /* storage is full or blocked */ }
}
export function forgetReceipts(): void {
  try { localStorage.removeItem(KEY); } catch { /* storage is blocked */ }
}
/** One entry per receipt id, newest first. */
export function merge(...lists: Signed[][]): Signed[] {
  const byId = new Map(lists.flat().map((r) => [r.data.id, r]));
  return [...byId.values()].sort((a, b) => b.data.issuedAt.localeCompare(a.data.issuedAt));
}
