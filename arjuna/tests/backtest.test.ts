import { describe, it, expect } from 'vitest';
import { runZoneStrategyBacktest, runSetupStrategyBacktest, computeBenchmarks, buildReport } from '../src/intelligence/backtest.js';
import type { HistoricalPoint } from '../src/ingest/historicalData.js';
import type { MemoZones } from '../src/deterministic/zones.js';
import type { SetupCard } from '../src/setupslib/loader.js';

function series(prices: number[], startDate = '2024-01-01'): HistoricalPoint[] {
  const start = new Date(startDate);
  return prices.map((close, i) => {
    const d = new Date(start.getTime() + i * 86_400_000);
    return { date: d.toISOString().slice(0, 10), close, volume: 1_000_000 };
  });
}

describe('zone-based backtest replay (INVEST book, spec §8.6)', () => {
  const zones: MemoZones = { accumulate_below: 100, strong_buy_below: 90, trim_above: 150, thesis_break_below: 70 };
  // 120 (no entry) → 95 (tranche1) → 85 (tranche2) → 160 (trim, exits everything)
  const prices = series([120, 110, 95, 92, 85, 88, 100, 130, 160, 155]);

  it('buys both tranches, then trims fully above trim_above, leaving zero holdings', () => {
    const run = runZoneStrategyBacktest(prices, zones, 3_000_000);
    expect(run.trades.length).toBeGreaterThanOrEqual(2); // two lots consumed by the trim sell
    const lastDay = run.inPositionByDay[run.inPositionByDay.length - 1];
    expect(lastDay).toBe(false); // fully exited by the end
    expect(run.curve).toHaveLength(prices.length);
  });

  it('never sells below thesis_break (spec §5.3: no stop-losses on thesis positions)', () => {
    const crashSeries = series([120, 95, 60, 55, 50]); // dives through thesis_break=70, never recovers
    const run = runZoneStrategyBacktest(crashSeries, zones, 3_000_000);
    // only buys happened (accumulate at 95); no sells at all since price never exceeded trim_above
    expect(run.trades).toEqual([]);
    expect(run.inPositionByDay[run.inPositionByDay.length - 1]).toBe(true); // still holding through the crash
  });
});

describe('setup-based backtest replay (TRADE book, spec §8.6, §5.3 time-stop)', () => {
  const setup: SetupCard = {
    id: 'TEST-01',
    setup_type: 'SWING_MOMENTUM',
    symbol: 'X',
    entry_low: 100,
    entry_high: 105,
    stop: 90,
    target: 130,
    risk_reward: 2,
    invalidation_condition: 'x',
    holding_window_days: 5,
    liquidity_check_result: 'pass',
    event_calendar_clearance: 'clear',
    strategy_id: 'SWING_MOMENTUM',
    created: '2024-01-01',
    expiry: '2024-12-31',
    file: 'test',
  };

  it('enters in the zone, exits at target with a win, re-enters, exits at stop with a loss', () => {
    const prices = series([110, 103, 108, 115, 132, 110, 102, 85]);
    const run = runSetupStrategyBacktest(prices, setup, 1_000_000);
    expect(run.trades).toHaveLength(2);
    expect(run.trades[0].pnl).toBeGreaterThan(0); // target hit
    expect(run.trades[1].pnl).toBeLessThan(0); // stop hit
  });

  it('time-stop exits a stagnant position at 2x the holding window', () => {
    // enters at 103, then sits flat inside [90,130] for >10 days (2x window=10)
    const flatPrices = Array.from({ length: 14 }, () => 103);
    const prices = series(flatPrices);
    const run = runSetupStrategyBacktest(prices, setup, 1_000_000);
    expect(run.trades).toHaveLength(1);
    expect(run.trades[0].exposureDays).toBeGreaterThanOrEqual(10);
  });
});

describe('benchmark comparison and mandatory verdict line (spec §8.6)', () => {
  it('computes buy-and-hold CAGR for both the symbol and the NIFTY proxy', () => {
    const symbolSeries = series(Array.from({ length: 253 }, (_, i) => 100 * (1 + i / 252)));
    const benchSeries = series(Array.from({ length: 253 }, (_, i) => 100 * (1 + 0.1 * i / 252)));
    const bench = computeBenchmarks(symbolSeries, benchSeries);
    expect(bench.buyAndHoldSameSymbolCagr).toBeGreaterThan(bench.niftyTriProxyCagr);
  });

  it('buildReport emits the exact mandatory verdict format and flags drawdown coverage', () => {
    const zones: MemoZones = { accumulate_below: 100, strong_buy_below: 90, trim_above: 150, thesis_break_below: 70 };
    const prices = series([120, 95, 85, 160]);
    const run = runZoneStrategyBacktest(prices, zones, 3_000_000);
    const benchWithDrawdown = series([100, 100, 85, 105]); // -15% dip = a real drawdown period
    const report = buildReport(run, benchWithDrawdown, prices);
    expect(report.verdict).toMatch(/^Beats benchmark after costs & taxes: (YES|NO)$/);
    expect(report.includesDrawdownPeriod).toBe(true);
    expect(report.overfittingNote).toMatch(/not fitted to this dataset/);
  });
});
