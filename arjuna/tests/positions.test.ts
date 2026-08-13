import { describe, it, expect } from 'vitest';
import { derivePositions, marketValue, unrealizedPnl, type Txn } from '../src/deterministic/positions.js';
import type { CorporateAction } from '../src/deterministic/corporateActions.js';

const zeroCharges = { brokerage: 0, stt: 0, exch_charges: 0, gst: 0, stamp: 0, sebi_fee: 0, dp_charge: 0, slippage: 0 };

function buy(symbol: string, qty: number, price: number, date: string): Txn {
  return { symbol, side: 'BUY', qty, price, trade_date: date, ...zeroCharges };
}
function sell(symbol: string, qty: number, price: number, date: string): Txn {
  return { symbol, side: 'SELL', qty, price, trade_date: date, ...zeroCharges };
}

describe('position derivation (spec §2.7: positions are DERIVED, never declared)', () => {
  it('single buy establishes qty and avg cost', () => {
    const pos = derivePositions([buy('M&M', 100, 3100, '2026-08-01')], []);
    const p = pos.get('M&M')!;
    expect(p.qty).toBe(100);
    expect(p.avgCost).toBeCloseTo(3100, 6);
  });

  it('two buys blend avg cost by weighted quantity', () => {
    const pos = derivePositions(
      [buy('M&M', 100, 3000, '2026-08-01'), buy('M&M', 100, 3200, '2026-08-05')],
      []
    );
    const p = pos.get('M&M')!;
    expect(p.qty).toBe(200);
    expect(p.avgCost).toBeCloseTo(3100, 6); // (100*3000+100*3200)/200
  });

  it('FIFO sell realizes P&L against the oldest lot first', () => {
    const pos = derivePositions(
      [
        buy('M&M', 100, 3000, '2026-08-01'),
        buy('M&M', 100, 3200, '2026-08-05'),
        sell('M&M', 100, 3500, '2026-09-01'),
      ],
      []
    );
    const p = pos.get('M&M')!;
    expect(p.qty).toBe(100);
    expect(p.realizedPnl).toBeCloseTo(100 * (3500 - 3000), 6); // consumed the 3000 lot first
    expect(p.lots).toHaveLength(1);
    expect(p.lots[0].cost).toBeCloseTo(3200, 6);
  });

  it('buy-side charges raise cost basis; sell-side charges reduce proceeds', () => {
    const pos = derivePositions(
      [
        { symbol: 'X', side: 'BUY', qty: 100, price: 100, trade_date: '2026-01-01', ...zeroCharges, brokerage: 100 },
        { symbol: 'X', side: 'SELL', qty: 100, price: 110, trade_date: '2026-02-01', ...zeroCharges, stt: 50 },
      ],
      []
    );
    const p = pos.get('X')!;
    // cost basis = 100 + 100/100 = 101; net proceeds = 110 - 50/100 = 109.5
    expect(p.realizedPnl).toBeCloseTo(100 * (109.5 - 101), 6);
  });

  it('a 1:4 bonus mid-holding scales position without changing value (CI invariant, portfolio-level)', () => {
    const buyTxn = buy('M&M', 100, 3200, '2026-08-01');
    const ca: CorporateAction & { symbol: string } = { symbol: 'M&M', ca_type: 'bonus', ratio: '1:4', ex_date: '2026-09-01' };
    const withCa = derivePositions([buyTxn], [ca]).get('M&M')!;
    const withoutCa = derivePositions([buyTxn], []).get('M&M')!;
    expect(withCa.qty).toBeCloseTo(withoutCa.qty / 0.8, 6); // 125
    expect(withCa.qty * withCa.avgCost).toBeCloseTo(withoutCa.qty * withoutCa.avgCost, 6); // value conserved
  });

  it('corporate action before the buy date does not apply (ex_date ordering)', () => {
    const ca: CorporateAction & { symbol: string } = { symbol: 'M&M', ca_type: 'bonus', ratio: '1:4', ex_date: '2026-01-01' };
    const pos = derivePositions([buy('M&M', 100, 3200, '2026-08-01')], [ca]);
    expect(pos.get('M&M')!.qty).toBe(100); // unaffected — bought after ex-date
  });

  it('market value and unrealized P&L helpers', () => {
    const pos = derivePositions([buy('M&M', 100, 3000, '2026-08-01')], []).get('M&M')!;
    expect(marketValue(pos, 3400)).toBe(340_000);
    expect(unrealizedPnl(pos, 3400)).toBeCloseTo(100 * 400, 6);
  });
});
