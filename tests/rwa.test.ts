import { describe, expect, it } from 'vitest';
import { parseLiquidity, parsePnl } from '../src/providers/live.js';
import { SyntheticProvider } from '../src/providers/synthetic.js';
import { bag, dossier, stockExits } from '../src/service/market.js';

const now = 1_800_000_000;
const ev = (ago: number, kind: string, usd: number, wallet = 'W') => ({ attributes: { block_timestamp: new Date((now - ago) * 1000).toISOString(), kind, volume_in_usd: String(usd), tx_from_address: wallet, tx_hash: 'h' } });

describe('liquidity flow', () => {
  it('totals a week and marks the share held by the wallet that moved it', () => {
    const f = parseLiquidity([{ data: [ev(100, 'remove', 500), ev(200, 'add', 100), ev(9 * 86400, 'remove', 999)], meta: {} }], { data: { attributes: { holders: [{ address: 'W', percentage: '25' }] } } }, now);
    expect([f.removedUsd, f.addedUsd, f.truncated, f.events[0]!.holderShare]).toEqual([500, 100, false, 0.25]);
  });
  it('compares pools only over the window every full page covers', () => {
    const f = parseLiquidity([{ data: [ev(100, 'add', 1), ev(1000, 'add', 1)], meta: { next_cursor: 'x' } }, { data: [ev(5000, 'remove', 50)], meta: {} }], null, now);
    expect([f.truncated, f.since, f.removedUsd, f.addedUsd]).toEqual([true, now - 1000, 0, 2]);
  });
});

describe('profit and tokenized assets', () => {
  it('keeps missing profit as unknown', () => {
    expect(parsePnl({ data: { attributes: { token_stats: [{ address: 'a', unrealized_pnl_usd: null }] } } }).byMint.a!.unrealizedUsd).toBeNull();
  });
  it('subtracts what the exit gives up from paper profit', async () => {
    const b = await bag(new SyntheticProvider(), 'Wallet1111111111111111111111111111111111111');
    const r = b.rows[0]!;
    expect(r.takeableUsd).toBeCloseTo(r.paperUsd! - (r.markedUsd - (r.fetchUsd ?? 0)));
    expect(b.profit!.takeableUsd).toBeLessThan(b.profit!.paperUsd);
  });
  it('quotes each version of an asset at both sizes, best large exit first', async () => {
    const s = await stockExits(new SyntheticProvider(), 'sample-stock');
    expect(s.rows).toHaveLength(2);
    expect(s.rows[0]!.exits[1]!.ratio!).toBeGreaterThanOrEqual(s.rows[1]!.exits[1]!.ratio!);
  });
  it('adds liquidity flow to the dossier', async () => {
    expect((await dossier(new SyntheticProvider(), 'So11111111111111111111111111111111111111112')).liquidity!.removedUsd).toBe(9000);
  });
});
