/** Watched tokens live in this browser only. */
export interface Watched { mint: string; addedAt: number; startRatio: number | null }
const KEY = 'fillable.watch';
export const MAX_WATCHED = 10;
export function readWatch(): Watched[] {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x?.mint === 'string').slice(0, MAX_WATCHED) : []; } catch { return []; }
}
export function writeWatch(list: Watched[]) { try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_WATCHED))); } catch { /* storage blocked */ } }
