import type { BothLegs } from './bothLegs.js';
import type { Doorway } from './doorway.js';
import type { FillableHigh } from './fillableHigh.js';
import type { LeakMeter } from './leakMeter.js';
import type { OutsideMoney } from './outsideMoney.js';
import type { Line } from './types.js';

export type Tier = 'quick' | 'full';
export interface Receipt {
  version: 1;
  id: string;
  tier: Tier;
  mint: string;
  symbol: string;
  issuedAt: string;
  dataMode: 'live' | 'synthetic';
  lines: {
    leakMeter?: Line<LeakMeter>;
    outsideMoney?: Line<OutsideMoney>;
    bothLegs: Line<BothLegs>;
    fillableHigh?: Line<FillableHigh>;
    doorway: Line<Doorway>;
  };
  providerCalls: number;
  attribution: string;
  disclaimer: string;
}
/** A receipt is only billable when enough of it was measured. */
export function billable(r: Receipt): boolean {
  if (r.tier === 'quick') return r.lines.doorway.measured;
  return Object.values(r.lines).filter((l) => l?.measured).length >= 3 && r.lines.doorway.measured;
}
