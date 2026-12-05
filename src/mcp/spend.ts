import { existsSync, readFileSync, writeFileSync } from 'node:fs';

/** USDC has 6 decimals; all sums are in atomic units. */
export interface Requirement { network: string; asset: string; amount: string }
export function createSpendGuard(o: { dailyCapUsd: number; maxCallUsd: number; network: string; asset: string; ledger: string; today?: () => string }) {
  const today = o.today ?? (() => new Date().toISOString().slice(0, 10));
  const read = (): { day: string; spent: number } => {
    if (!existsSync(o.ledger)) return { day: today(), spent: 0 };
    // A damaged ledger throws, which blocks spending instead of resetting the cap.
    const v = JSON.parse(readFileSync(o.ledger, 'utf8'));
    if (typeof v.spent !== 'number' || typeof v.day !== 'string') throw new Error('Spend ledger is damaged.');
    return v.day === today() ? v : { day: today(), spent: 0 };
  };
  return {
    /** Returns a refusal reason, or null after reserving the amount. */
    reserve(r: Requirement): string | null {
      if (r.network !== o.network) return `Wrong network ${r.network}.`;
      if (r.asset !== o.asset) return 'Payment asset is not USDC.';
      if (!/^\d+$/.test(r.amount)) return 'Unreadable amount.';
      const amount = Number(r.amount);
      if (amount <= 0 || amount > Math.round(o.maxCallUsd * 1e6)) return `Price is above the per-call limit of $${o.maxCallUsd}.`;
      const state = read();
      if (state.spent + amount > Math.round(o.dailyCapUsd * 1e6)) return `Daily spend cap of $${o.dailyCapUsd} reached.`;
      writeFileSync(o.ledger, JSON.stringify({ day: state.day, spent: state.spent + amount }), { mode: 0o600 });
      return null;
    },
    spentUsd: () => read().spent / 1e6,
  };
}
