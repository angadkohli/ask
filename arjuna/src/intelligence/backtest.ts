// Backtest-lite engine (spec §8.6, Phase 5). Replays a rule-based strategy
// over ARJUNA's own historical series with the FULL cost+tax stack — "a
// gate computed on fake costs is a fake gate." Two strategy shapes exist
// today: zone-based (INVEST book, from a memo's tranche zones) and
// setup-based (TRADE book, from a Setup Card's entry/stop/target). Rules
// are hand-written from the memo/card, never fitted to this dataset
// (overfitting control, spec §8.6: "no parameter tuning against the
// verdict dataset").
import type { HistoricalPoint } from '../ingest/historicalData.js';
import { computeCosts } from '../deterministic/costModel.js';
import { taxProvisionForLot, type Book } from '../deterministic/taxModel.js';
import {
  computeAllMetrics,
  cagr as cagrOf,
  maxDrawdown,
  verdictLine,
  type EquityPoint,
  type TradeResult,
  type BacktestMetrics,
} from '../deterministic/backtestMetrics.js';
import type { MemoZones } from '../deterministic/zones.js';
import type { SetupCard } from '../setupslib/loader.js';

interface Lot {
  qty: number;
  cost: number; // per-share, buy-side-charge-inclusive
  entryDate: string;
}

interface RunResult {
  curve: EquityPoint[];
  trades: TradeResult[];
  totalTradedValue: number;
  inPositionByDay: boolean[];
}

/** Largest qty whose turnover PLUS buy-side costs still fits the budget.
 * A naive floor(budget/price) can overshoot once STT/GST/stamp are added;
 * decrementing by 1 converges immediately since costs are a small fraction
 * of turnover. */
function maxAffordableQty(budget: number, price: number): number {
  let qty = Math.floor(budget / price);
  while (qty > 0) {
    const costs = computeCosts({ side: 'BUY', price, qty });
    if (qty * price + costs.total <= budget) return qty;
    qty--;
  }
  return 0;
}

function sellLotsFifo(
  lots: Lot[],
  qtyToSell: number,
  price: number,
  date: string,
  book: Book
): { trades: TradeResult[]; proceeds: number; tradedValue: number } {
  const costs = computeCosts({ side: 'SELL', price, qty: qtyToSell });
  const netPricePerShare = price - costs.total / qtyToSell;
  let remaining = qtyToSell;
  const trades: TradeResult[] = [];
  while (remaining > 1e-9 && lots.length > 0) {
    const lot = lots[0];
    const take = Math.min(lot.qty, remaining);
    const grossPnl = take * (netPricePerShare - lot.cost);
    const tax = taxProvisionForLot({
      book,
      sellDate: date,
      sellPricePerShare: netPricePerShare,
      lots: [],
      lot: { qty: take, costPerShare: lot.cost, buyDate: lot.entryDate },
    }).provision;
    const exposureDays = Math.round((new Date(date).getTime() - new Date(lot.entryDate).getTime()) / 86_400_000);
    trades.push({ pnl: grossPnl - tax, entryDate: lot.entryDate, exitDate: date, exposureDays });
    lot.qty -= take;
    remaining -= take;
    if (lot.qty <= 1e-9) lots.shift();
  }
  return { trades, proceeds: qtyToSell * netPricePerShare, tradedValue: qtyToSell * price };
}

/** Zone-based replay (INVEST book): buys thirds into accumulate/strong-buy
 * zones, trims above trim_above, never sells below thesis_break (spec
 * §5.3: INVEST exits are memo-governed, not stop-losses). */
export function runZoneStrategyBacktest(
  series: HistoricalPoint[],
  zones: MemoZones,
  initialCapital: number,
  trancheFraction = 1 / 3
): RunResult {
  let cash = initialCapital;
  let lots: Lot[] = [];
  let tranche1Used = false;
  let tranche2Used = false;
  const curve: EquityPoint[] = [];
  const trades: TradeResult[] = [];
  const inPositionByDay: boolean[] = [];
  let totalTradedValue = 0;

  for (const point of series) {
    const { date, close: price } = point;
    if (!tranche1Used && price < zones.accumulate_below && cash > 0) {
      const budget = Math.min(initialCapital * trancheFraction, cash);
      const qty = maxAffordableQty(budget, price);
      if (qty > 0) {
        const costs = computeCosts({ side: 'BUY', price, qty });
        const totalCost = qty * price + costs.total;
        cash -= totalCost;
        lots.push({ qty, cost: price + costs.total / qty, entryDate: date });
        totalTradedValue += qty * price;
        tranche1Used = true;
      }
    }
    if (!tranche2Used && price < zones.strong_buy_below && cash > 0) {
      const budget = Math.min(initialCapital * trancheFraction, cash);
      const qty = maxAffordableQty(budget, price);
      if (qty > 0) {
        const costs = computeCosts({ side: 'BUY', price, qty });
        const totalCost = qty * price + costs.total;
        cash -= totalCost;
        lots.push({ qty, cost: price + costs.total / qty, entryDate: date });
        totalTradedValue += qty * price;
        tranche2Used = true;
      }
    }
    const heldQty = lots.reduce((a, l) => a + l.qty, 0);
    if (price > zones.trim_above && heldQty > 0) {
      const { trades: t, proceeds, tradedValue } = sellLotsFifo(lots, heldQty, price, date, 'INVEST');
      cash += proceeds;
      trades.push(...t);
      totalTradedValue += tradedValue;
    }
    const qtyNow = lots.reduce((a, l) => a + l.qty, 0);
    const equity = cash + qtyNow * price;
    curve.push({ date, equity });
    inPositionByDay.push(qtyNow > 0);
  }
  return { curve, trades, totalTradedValue, inPositionByDay };
}

/** Setup-based replay (TRADE book): enters once inside [entry_low,
 * entry_high], exits at stop, target, or the 2x-holding-window time-stop
 * (spec §5.3). Repeats: re-enters whenever price re-visits the entry band
 * after a prior exit (a fresh "signal" each time — approximates a live
 * setup being re-issued from the same card's rules). */
export function runSetupStrategyBacktest(series: HistoricalPoint[], setup: SetupCard, initialCapital: number): RunResult {
  let cash = initialCapital;
  let lot: Lot | null = null;
  const curve: EquityPoint[] = [];
  const trades: TradeResult[] = [];
  const inPositionByDay: boolean[] = [];
  let totalTradedValue = 0;

  for (const point of series) {
    const { date, close: price } = point;
    if (!lot && price >= setup.entry_low && price <= setup.entry_high && cash > 0) {
      const qty = maxAffordableQty(cash, price);
      if (qty > 0) {
        const costs = computeCosts({ side: 'BUY', price, qty });
        const totalCost = qty * price + costs.total;
        cash -= totalCost;
        lot = { qty, cost: price + costs.total / qty, entryDate: date };
        totalTradedValue += qty * price;
      }
    } else if (lot) {
      const daysHeld = Math.round((new Date(date).getTime() - new Date(lot.entryDate).getTime()) / 86_400_000);
      const hitStop = price <= setup.stop;
      const hitTarget = price >= setup.target;
      const timeStop = daysHeld >= 2 * setup.holding_window_days;
      if (hitStop || hitTarget || timeStop) {
        const { trades: t, proceeds, tradedValue } = sellLotsFifo([lot], lot.qty, price, date, 'TRADE');
        cash += proceeds;
        trades.push(...t);
        totalTradedValue += tradedValue;
        lot = null;
      }
    }
    const qtyNow = lot?.qty ?? 0;
    const equity = cash + qtyNow * price;
    curve.push({ date, equity });
    inPositionByDay.push(qtyNow > 0);
  }
  return { curve, trades, totalTradedValue, inPositionByDay };
}

export interface BenchmarkResult {
  buyAndHoldSameSymbolCagr: number;
  niftyTriProxyCagr: number;
}

export function computeBenchmarks(series: HistoricalPoint[], benchmarkSeries: HistoricalPoint[]): BenchmarkResult {
  const symbolCurve: EquityPoint[] = series.map((p) => ({ date: p.date, equity: p.close }));
  const benchCurve: EquityPoint[] = benchmarkSeries.map((p) => ({ date: p.date, equity: p.close }));
  return {
    buyAndHoldSameSymbolCagr: cagrOf(symbolCurve),
    niftyTriProxyCagr: cagrOf(benchCurve),
  };
}

export interface BacktestReport {
  metrics: BacktestMetrics;
  benchmark: BenchmarkResult;
  verdict: string;
  includesDrawdownPeriod: boolean;
  windowYears: number;
  overfittingNote: string;
}

export function buildReport(
  run: RunResult,
  benchmarkSeries: HistoricalPoint[],
  symbolSeries: HistoricalPoint[]
): BacktestReport {
  const metrics = computeAllMetrics(run.curve, run.trades, run.totalTradedValue, run.inPositionByDay);
  const benchmark = computeBenchmarks(symbolSeries, benchmarkSeries);
  // benchmark for the verdict is the stricter of the two per spec §8.6:
  // "Benchmark: NIFTY50 TRI + buy-and-hold of same symbols" — beats BOTH.
  const benchmarkCagr = Math.max(benchmark.buyAndHoldSameSymbolCagr, benchmark.niftyTriProxyCagr);
  const verdict = verdictLine(metrics.cagr, benchmarkCagr);
  const benchCurve: EquityPoint[] = benchmarkSeries.map((p) => ({ date: p.date, equity: p.close }));
  const includesDrawdownPeriod = maxDrawdown(benchCurve) >= 0.1; // one real drawdown period in the window
  const windowYears = run.curve.length / 252;
  return {
    metrics,
    benchmark,
    verdict,
    includesDrawdownPeriod,
    windowYears,
    overfittingNote:
      'Rules are hand-written from the memo/setup card, not fitted to this dataset (spec §8.6). Any future tuned rule must re-run its verdict on a held-out period before promotion.',
  };
}
