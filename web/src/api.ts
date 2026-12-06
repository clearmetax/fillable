export interface Config {
  dataMode: 'live' | 'synthetic'; source: 'coingecko' | 'geckoterminal' | 'sample'; prices: { quick: string; full: string; watch: string }; paidEnabled: boolean; network: string;
  privyAppId: string | null; turnstileSiteKey: string | null; anonFree: boolean; free: { quick: number; full: number }; receiptPublicKey: string;
}
export type { Assets as AssetList, StockExits, Bag as WalletBag, Board as WatchBoard, Dossier as TokenDossier, Radar as TokenRadar } from '../../src/service/market';
export type { RadarView, TokenHit } from '../../src/providers/market';
export type { Receipt } from '../../src/engine/receipt';
export type Signed = { data: import('../../src/engine/receipt').Receipt; signature: string; publicKey: string };
export interface Scorecard {
  claim: string; graded: number; flagged: number; open: number; flaggedHitRate: number | null; baselineRate: number | null; sampleWarning: string | null;
  recent: { mint: string; at: number; exitRatio: number; flagged: boolean; outcome: string }[];
}
export async function api<T>(path: string, body?: unknown, headers: Record<string, string> = {}, fetchFn: typeof fetch = fetch): Promise<T> {
  let res: Response;
  try { res = await fetchFn(path, body ? { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) } : { headers }); }
  catch (e) {
    if (e instanceof TypeError) throw new Error('Cannot reach the server. Check that it is running.');
    throw e;
  }
  const json = await res.json().catch(() => null);
  if (!res.ok || !json) throw new Error(json?.error ?? `Request failed (${res.status}).`);
  return json as T;
}
