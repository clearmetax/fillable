import { randomUUID } from 'node:crypto';
import type { Provider } from '../providers/types.js';
import { exitLine } from '../service/receipts.js';
import { canonical, sha256 } from './sign.js';
import type { Snapshot, Store } from './store.js';
import { deliver } from './webhooks.js';

export const CLAIM = {
  positionUsd: 1000,
  flagBelow: 0.9,
  dropToHit: 0.2,
  horizonSec: 86400,
  graceSec: 2 * 3600,
  text: 'When selling $1,000 returns under 90% of its marked value, the price is at least 20% lower 24 hours later. Compared with the same outcome across every snapshot, flagged or not.',
};
export const WATCH_CHANGE = 0.1;

export function createAgent(store: Store, provider: () => Provider, watchlist: string[], now = () => Math.floor(Date.now() / 1000)) {
  async function measure(mint: string, usd: number) {
    const p = provider();
    const token = await p.token(mint);
    const line = await exitLine(p, token, usd);
    const full = line.value?.quotes.find((q) => q.fraction === 1);
    return { token, ratio: full?.ratio };
  }
  const log = (what: string) => (e: unknown) => console.error(`${what}:`, (e as Error).message);
  return {
    /** Records one dated claim per watched token, flagged or not. */
    async snapshot() {
      for (const mint of watchlist) {
        await measure(mint, CLAIM.positionUsd).then(async ({ token, ratio }) => {
          if (ratio === undefined) return;
          await store.addSnapshot({ id: randomUUID(), mint, ts: now(), priceUsd: token.priceUsd, exitRatio: ratio, flagged: ratio < CLAIM.flagBelow });
        }).catch(log('snapshot'));
      }
    },
    /** Grades only inside the grace window, so a late grade never stands in for a 24h price. */
    async grade() {
      const t = now();
      for (const s of await store.openSnapshots(t - CLAIM.horizonSec - CLAIM.graceSec, t - CLAIM.horizonSec)) {
        await provider().token(s.mint).then((tk) => store.gradeSnapshot(s.id, tk.priceUsd <= s.priceUsd * (1 - CLAIM.dropToHit), tk.priceUsd)).catch(log('grade'));
      }
    },
    async watches() {
      for (const w of await store.activeWatches(now())) {
        await measure(w.mint, w.positionUsd).then(async ({ ratio }) => {
          if (ratio === undefined) return;
          if (w.lastRatio !== undefined && Math.abs(ratio - w.lastRatio) < WATCH_CHANGE) return;
          if (w.lastRatio !== undefined && !(await deliver(w.webhookUrl, w.secret, { watchId: w.id, mint: w.mint, exitRatio: ratio, previous: w.lastRatio, at: now() }))) return;
          await store.setWatchRatio(w.id, ratio);
        }).catch(log('watch'));
      }
    },
  };
}
export async function scorecard(store: Store) {
  const c = await store.scoreCounts();
  const recent = (await store.snapshots(50)).map((s) => ({ mint: s.mint, at: s.ts, exitRatio: s.exitRatio, flagged: s.flagged, outcome: s.outcome === undefined ? 'open' : s.outcome ? 'fell 20%+' : 'did not' }));
  return {
    claim: CLAIM.text, ...c,
    flaggedHitRate: c.flagged ? c.flaggedHits / c.flagged : null,
    baselineRate: c.graded ? c.hits / c.graded : null,
    sampleWarning: c.flagged < 30 ? 'Fewer than 30 graded flags: too few to conclude anything.' : null,
    recent,
  };
}
/** Digest of every claim made on one UTC day, fixed at claim time (outcomes excluded). */
export function digest(day: string, snaps: Snapshot[]) {
  const rows = snaps.filter((s) => new Date(s.ts * 1000).toISOString().slice(0, 10) === day)
    .sort((a, b) => (a.id < b.id ? -1 : 1)).map(({ id, mint, ts, priceUsd, exitRatio, flagged }) => ({ id, mint, ts, priceUsd, exitRatio, flagged }));
  return { day, count: rows.length, sha256: sha256(canonical(rows)) };
}
