// Nightly portfolio snapshot (spec §2.7 portfolio_snapshots, §15.2 PORTFOLIO
// page). NAV, weights, sector/strategy exposure, headroom vs portfolio_rules.
import { query } from '../db.js';
import { currentPositions, DEFAULT_ACCOUNT_ID } from './ledger.js';
import { latestQuote } from '../ingest/marketData.js';
import { getInstrumentMemos } from '../memoService.js';
import { istDate } from '../util/time.js';
import { getPortfolioRulesParsed } from './rules.js';

export async function computeSnapshot(accountId = DEFAULT_ACCOUNT_ID): Promise<{
  nav: number;
  weights: Record<string, number>;
  sectorExposure: Record<string, number>;
  strategyExposure: Record<string, number>;
  realizedPnl: number;
  unrealizedPnl: number;
  headroom: Record<string, number>;
}> {
  const positions = await currentPositions(accountId);
  const memos = getInstrumentMemos();
  const memoBySymbol = new Map(memos.map((m) => [m.symbol, m]));
  const rules = await getPortfolioRulesParsed();

  let nav = 0;
  let realizedPnl = 0;
  let unrealizedPnl = 0;
  const marketValues = new Map<string, number>();
  for (const [symbol, pos] of positions) {
    if (Math.abs(pos.qty) < 1e-9) continue;
    const memo = memoBySymbol.get(symbol);
    const quote = memo ? await latestQuote(memo.exchange_symbol) : null;
    const price = quote?.price ?? pos.avgCost; // fall back to cost basis if quote missing — never fabricate a market move
    const mv = pos.qty * price;
    marketValues.set(symbol, mv);
    nav += mv;
    realizedPnl += pos.realizedPnl;
    unrealizedPnl += pos.qty * (price - pos.avgCost);
  }

  const weights: Record<string, number> = {};
  const sectorExposure: Record<string, number> = {};
  for (const [symbol, mv] of marketValues) {
    weights[symbol] = nav > 0 ? (mv / nav) * 100 : 0;
    const memo = memoBySymbol.get(symbol);
    if (memo?.sector_index) {
      sectorExposure[memo.sector_index] = (sectorExposure[memo.sector_index] ?? 0) + (nav > 0 ? (mv / nav) * 100 : 0);
    }
  }

  const strategyRows = await query<{ strategy_id: string | null; symbol: string }>(
    `SELECT DISTINCT ON (symbol) strategy_id, symbol FROM transactions
     WHERE account_id=$1 AND status='confirmed' ORDER BY symbol, created_at DESC`,
    [accountId]
  );
  const strategyBySymbol = new Map(strategyRows.rows.map((r) => [r.symbol, r.strategy_id ?? 'UNASSIGNED']));
  const strategyExposure: Record<string, number> = {};
  for (const [symbol, mv] of marketValues) {
    const sid = strategyBySymbol.get(symbol) ?? 'UNASSIGNED';
    strategyExposure[sid] = (strategyExposure[sid] ?? 0) + (nav > 0 ? (mv / nav) * 100 : 0);
  }

  const totalRef = rules.total_financial_assets_ref;
  const satelliteCapPct = rules.satellite_direct_equity_cap_pct;
  const singleCapPct = rules.single_stock_cap_pct;
  const headroom: Record<string, number> = {
    satellite_pct_used: totalRef > 0 ? (nav / totalRef) * 100 : 0,
    satellite_headroom_pct: totalRef > 0 ? satelliteCapPct - (nav / totalRef) * 100 : satelliteCapPct,
  };
  for (const [symbol, w] of Object.entries(weights)) {
    headroom[`${symbol}_headroom_pct`] = singleCapPct - w;
  }

  return { nav, weights, sectorExposure, strategyExposure, realizedPnl, unrealizedPnl, headroom };
}

export async function writeSnapshot(accountId = DEFAULT_ACCOUNT_ID): Promise<void> {
  const snap = await computeSnapshot(accountId);
  const date = istDate();
  await query(
    `INSERT INTO portfolio_snapshots(snap_date, account_id, nav, weights, sector_exposure, strategy_exposure, realized_pnl, unrealized_pnl, headroom)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT(snap_date, account_id) DO UPDATE SET nav=$3, weights=$4, sector_exposure=$5, strategy_exposure=$6, realized_pnl=$7, unrealized_pnl=$8, headroom=$9`,
    [
      date,
      accountId,
      snap.nav,
      JSON.stringify(snap.weights),
      JSON.stringify(snap.sectorExposure),
      JSON.stringify(snap.strategyExposure),
      snap.realizedPnl,
      snap.unrealizedPnl,
      JSON.stringify(snap.headroom),
    ]
  );
}
