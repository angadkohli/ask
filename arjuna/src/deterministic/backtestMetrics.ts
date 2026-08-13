// Backtest metrics (spec §8.6). Pure math over an equity curve / trade list.
// No I/O, no strategy logic — the replay engine (src/intelligence/backtest.ts)
// produces the inputs this module scores.
export interface EquityPoint {
  date: string; // YYYY-MM-DD
  equity: number;
}

export interface TradeResult {
  pnl: number; // post-cost, post-tax
  entryDate: string;
  exitDate: string;
  exposureDays: number;
}

function dailyReturns(curve: EquityPoint[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < curve.length; i++) {
    if (curve[i - 1].equity > 0) out.push(curve[i].equity / curve[i - 1].equity - 1);
  }
  return out;
}

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

function stdev(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

const TRADING_DAYS_PER_YEAR = 252;

export function totalReturn(curve: EquityPoint[]): number {
  if (curve.length < 2 || curve[0].equity === 0) return 0;
  return curve[curve.length - 1].equity / curve[0].equity - 1;
}

export function cagr(curve: EquityPoint[]): number {
  if (curve.length < 2) return 0;
  const years = curve.length / TRADING_DAYS_PER_YEAR;
  const tr = totalReturn(curve);
  if (years <= 0 || tr <= -1) return -1;
  return (1 + tr) ** (1 / years) - 1;
}

export function maxDrawdown(curve: EquityPoint[]): number {
  let peak = -Infinity;
  let maxDd = 0;
  for (const p of curve) {
    peak = Math.max(peak, p.equity);
    if (peak > 0) maxDd = Math.max(maxDd, (peak - p.equity) / peak);
  }
  return maxDd;
}

export function annualizedVol(curve: EquityPoint[]): number {
  return stdev(dailyReturns(curve)) * Math.sqrt(TRADING_DAYS_PER_YEAR);
}

export function sharpeRatio(curve: EquityPoint[], riskFreeAnnualPct = 0): number {
  const rets = dailyReturns(curve);
  const rfDaily = riskFreeAnnualPct / 100 / TRADING_DAYS_PER_YEAR;
  const excess = rets.map((r) => r - rfDaily);
  const sd = stdev(excess);
  if (sd === 0) return 0;
  return (mean(excess) / sd) * Math.sqrt(TRADING_DAYS_PER_YEAR);
}

export function sortinoRatio(curve: EquityPoint[], riskFreeAnnualPct = 0): number {
  const rets = dailyReturns(curve);
  const rfDaily = riskFreeAnnualPct / 100 / TRADING_DAYS_PER_YEAR;
  const excess = rets.map((r) => r - rfDaily);
  const downside = excess.filter((r) => r < 0);
  const downsideDev = downside.length ? Math.sqrt(downside.reduce((a, r) => a + r ** 2, 0) / excess.length) : 0;
  if (downsideDev === 0) return 0;
  return (mean(excess) / downsideDev) * Math.sqrt(TRADING_DAYS_PER_YEAR);
}

export function winRate(trades: TradeResult[]): number {
  if (!trades.length) return 0;
  return trades.filter((t) => t.pnl > 0).length / trades.length;
}

export function avgWinLoss(trades: TradeResult[]): { avgWin: number; avgLoss: number } {
  const wins = trades.filter((t) => t.pnl > 0).map((t) => t.pnl);
  const losses = trades.filter((t) => t.pnl < 0).map((t) => t.pnl);
  return { avgWin: mean(wins), avgLoss: mean(losses) };
}

/** Per-trade expectancy — diagnostic only, per spec §8.6. */
export function expectancyPerTrade(trades: TradeResult[]): number {
  return mean(trades.map((t) => t.pnl));
}

export function profitFactor(trades: TradeResult[]): number {
  const grossProfit = trades.filter((t) => t.pnl > 0).reduce((a, t) => a + t.pnl, 0);
  const grossLoss = Math.abs(trades.filter((t) => t.pnl < 0).reduce((a, t) => a + t.pnl, 0));
  if (grossLoss === 0) return grossProfit > 0 ? Infinity : 0;
  return grossProfit / grossLoss;
}

/** Turnover = total traded value / average equity (annualized proxy: caller
 * passes the window's totals). */
export function turnover(totalTradedValue: number, avgEquity: number): number {
  return avgEquity > 0 ? totalTradedValue / avgEquity : 0;
}

/** Exposure = fraction of days with a non-zero position, from a daily
 * in-position boolean series. */
export function exposure(inPositionByDay: boolean[]): number {
  if (!inPositionByDay.length) return 0;
  return inPositionByDay.filter(Boolean).length / inPositionByDay.length;
}

export function worstDay(curve: EquityPoint[]): { date: string; ret: number } | null {
  let worst: { date: string; ret: number } | null = null;
  for (let i = 1; i < curve.length; i++) {
    if (curve[i - 1].equity <= 0) continue;
    const ret = curve[i].equity / curve[i - 1].equity - 1;
    if (!worst || ret < worst.ret) worst = { date: curve[i].date, ret };
  }
  return worst;
}

export function worstMonth(curve: EquityPoint[]): { month: string; ret: number } | null {
  const byMonth = new Map<string, EquityPoint[]>();
  for (const p of curve) {
    const m = p.date.slice(0, 7);
    const list = byMonth.get(m) ?? [];
    list.push(p);
    byMonth.set(m, list);
  }
  let worst: { month: string; ret: number } | null = null;
  for (const [month, pts] of byMonth) {
    if (pts.length < 2 || pts[0].equity <= 0) continue;
    const ret = pts[pts.length - 1].equity / pts[0].equity - 1;
    if (!worst || ret < worst.ret) worst = { month, ret };
  }
  return worst;
}

/** Recovery: trading days from the trough of the MAX-drawdown episode (the
 * same episode maxDrawdown() measures) back to that episode's peak level;
 * null if it has not yet recovered by the end of the curve, 0 if the curve
 * never drew down. A later, higher peak does not erase the episode being
 * measured — only a deeper drawdown replaces it. */
export function recoveryDays(curve: EquityPoint[]): number | null {
  let peak = -Infinity;
  let curPeakIdx = 0;
  let maxDd = 0;
  let peakIdxAtMaxDd = -1;
  let troughIdxAtMaxDd = -1;
  for (let i = 0; i < curve.length; i++) {
    if (curve[i].equity > peak) {
      peak = curve[i].equity;
      curPeakIdx = i;
    } else if (peak > 0) {
      const dd = (peak - curve[i].equity) / peak;
      if (dd > maxDd) {
        maxDd = dd;
        troughIdxAtMaxDd = i;
        peakIdxAtMaxDd = curPeakIdx;
      }
    }
  }
  if (troughIdxAtMaxDd === -1) return 0; // never drew down
  const peakLevel = curve[peakIdxAtMaxDd].equity;
  for (let i = troughIdxAtMaxDd + 1; i < curve.length; i++) {
    if (curve[i].equity >= peakLevel) return i - troughIdxAtMaxDd;
  }
  return null; // not recovered within the window
}

export interface BacktestMetrics {
  totalReturn: number;
  cagr: number;
  maxDD: number;
  vol: number;
  sharpe: number;
  sortino: number;
  winRate: number;
  avgWin: number;
  avgLoss: number;
  expectancyPerTrade: number;
  profitFactor: number;
  turnover: number;
  exposure: number;
  worstDay: { date: string; ret: number } | null;
  worstMonth: { month: string; ret: number } | null;
  recoveryDays: number | null;
}

export function computeAllMetrics(
  curve: EquityPoint[],
  trades: TradeResult[],
  totalTradedValue: number,
  inPositionByDay: boolean[]
): BacktestMetrics {
  const avgEquity = mean(curve.map((p) => p.equity));
  const { avgWin, avgLoss } = avgWinLoss(trades);
  return {
    totalReturn: totalReturn(curve),
    cagr: cagr(curve),
    maxDD: maxDrawdown(curve),
    vol: annualizedVol(curve),
    sharpe: sharpeRatio(curve),
    sortino: sortinoRatio(curve),
    winRate: winRate(trades),
    avgWin,
    avgLoss,
    expectancyPerTrade: expectancyPerTrade(trades),
    profitFactor: profitFactor(trades),
    turnover: turnover(totalTradedValue, avgEquity),
    exposure: exposure(inPositionByDay),
    worstDay: worstDay(curve),
    worstMonth: worstMonth(curve),
    recoveryDays: recoveryDays(curve),
  };
}

/** MANDATORY verdict line (spec §8.6): "Beats benchmark after costs & taxes: YES/NO." */
export function verdictLine(strategyCagr: number, benchmarkCagr: number): string {
  const beats = strategyCagr > benchmarkCagr;
  return `Beats benchmark after costs & taxes: ${beats ? 'YES' : 'NO'}`;
}
