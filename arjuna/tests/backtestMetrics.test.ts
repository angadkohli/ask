import { describe, it, expect } from 'vitest';
import {
  totalReturn,
  cagr,
  maxDrawdown,
  sharpeRatio,
  winRate,
  profitFactor,
  worstDay,
  worstMonth,
  recoveryDays,
  verdictLine,
  computeAllMetrics,
  type EquityPoint,
  type TradeResult,
} from '../src/deterministic/backtestMetrics.js';

const flat: EquityPoint[] = Array.from({ length: 253 }, (_, i) => ({
  date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
  equity: 100_000,
}));

const upThenDown: EquityPoint[] = [
  { date: '2026-01-01', equity: 100 },
  { date: '2026-01-02', equity: 120 }, // peak
  { date: '2026-01-03', equity: 90 }, // -25% drawdown, trough
  { date: '2026-01-04', equity: 110 },
  { date: '2026-01-05', equity: 125 }, // recovered past peak
];

describe('backtest metrics (spec §8.6)', () => {
  it('total return and CAGR over a doubling year', () => {
    const curve: EquityPoint[] = Array.from({ length: 253 }, (_, i) => ({
      date: `d${i}`,
      equity: 100 * (1 + i / 252),
    }));
    expect(totalReturn(curve)).toBeCloseTo(1.0, 1);
    expect(cagr(curve)).toBeGreaterThan(0.9);
  });

  it('flat curve has zero return, zero drawdown, zero vol', () => {
    expect(totalReturn(flat)).toBe(0);
    expect(maxDrawdown(flat)).toBe(0);
    expect(sharpeRatio(flat)).toBe(0);
  });

  it('maxDrawdown captures the peak-to-trough fraction', () => {
    expect(maxDrawdown(upThenDown)).toBeCloseTo(0.25, 6);
  });

  it('recovery days counts from trough back to the prior peak', () => {
    expect(recoveryDays(upThenDown)).toBe(2); // trough at idx2, recovers by idx4
  });

  it('worstDay and worstMonth identify the correct point', () => {
    const wd = worstDay(upThenDown)!;
    expect(wd.date).toBe('2026-01-03');
    const wm = worstMonth(upThenDown)!;
    expect(wm.month).toBe('2026-01');
  });

  it('win rate and profit factor from a trade list', () => {
    const trades: TradeResult[] = [
      { pnl: 100, entryDate: 'a', exitDate: 'b', exposureDays: 5 },
      { pnl: -50, entryDate: 'a', exitDate: 'b', exposureDays: 3 },
      { pnl: 200, entryDate: 'a', exitDate: 'b', exposureDays: 7 },
    ];
    expect(winRate(trades)).toBeCloseTo(2 / 3, 6);
    expect(profitFactor(trades)).toBeCloseTo(300 / 50, 6);
  });

  it('MANDATORY verdict line format (spec §8.6 verbatim)', () => {
    expect(verdictLine(0.15, 0.10)).toBe('Beats benchmark after costs & taxes: YES');
    expect(verdictLine(0.08, 0.10)).toBe('Beats benchmark after costs & taxes: NO');
  });

  it('computeAllMetrics assembles the full metrics bundle', () => {
    const trades: TradeResult[] = [{ pnl: 10, entryDate: 'a', exitDate: 'b', exposureDays: 2 }];
    const m = computeAllMetrics(upThenDown, trades, 100_000, [true, true, false, true, false]);
    expect(m.maxDD).toBeCloseTo(0.25, 6);
    expect(m.winRate).toBe(1);
    expect(m.exposure).toBeCloseTo(3 / 5, 6);
  });
});
