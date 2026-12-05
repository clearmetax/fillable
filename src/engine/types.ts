export interface Trade {
  ts: number; // unix seconds
  side: 'buy' | 'sell'; // from the point of view of the analysed token
  priceUsd: number;
  volumeUsd: number;
  wallet: string;
  tx: string;
}
export interface Candle { ts: number; close: number }
export type Confidence = 'high' | 'medium' | 'low';
export interface Line<T> {
  measured: boolean;
  /** Why the line could not be measured. */
  reason?: string;
  value?: T;
  coverage?: string;
  confidence?: Confidence;
  caveats: string[];
}
export const unmeasured = <T>(reason: string, caveats: string[] = []): Line<T> => ({ measured: false, reason, caveats });
