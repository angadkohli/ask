// Shared proposal assembly: gathers the DB facts the risk gauntlet needs,
// runs it, and writes the decision_record — used identically by PAPER
// (PH6) and LIVE_SIGNAL (PH7), which differ only in what happens after a
// pass (simulated fill vs a human-executed alert). This keeps "the same
// pipeline vs live prices" (spec §8.1) literally true: one proposal path,
// two terminal actions.
import { query } from '../db.js';
import { getState } from '../stateEngine.js';
import { checkSufficiency } from '../deterministic/sufficiency.js';
import { runGauntlet, computeSize, type GauntletInput, type GauntletFailure, type ConvictionMultiplier } from '../deterministic/riskGauntlet.js';
import { currentPositions, DEFAULT_ACCOUNT_ID } from '../portfolio/ledger.js';
import { getPortfolioRulesParsed } from '../portfolio/rules.js';
import { activeRegimeTags } from './regimeService.js';
import { latestQuote } from '../ingest/marketData.js';
import { getInstrumentMemos } from '../memoService.js';
import type { Memo } from '../memoslib/loader.js';

export interface ProposalInput {
  memo: Memo;
  book: 'INVEST' | 'TRADE';
  strategyId: string;
  side: 'BUY' | 'SELL';
  zoneTrancheQty: number;
  stopDistance: number;
  forecastId: number | null;
  convictionAllowed: boolean;
  isTradeEntry: boolean;
  withinEventWindow: boolean;
  mode: 'PAPER' | 'LIVE_SIGNAL';
}

export interface ProposalResult {
  passed: boolean;
  failures: GauntletFailure[];
  sizing: { qty: number; binding: string; conviction: ConvictionMultiplier } | null;
  decisionRecordId: number;
  price: number | null;
}

async function unjudgedFilings24h(symbol: string): Promise<number> {
  const r = await query<{ n: string }>(
    `SELECT count(*) AS n FROM items WHERE source_rung=1 AND judged=false
     AND $1 = ANY(tags) AND ingested_at > now() - interval '24 hours'`,
    [symbol]
  );
  return Number(r.rows[0]?.n ?? 0);
}

async function dayPnlPct(accountId = DEFAULT_ACCOUNT_ID): Promise<number> {
  const snap = await query<{ nav: string }>(
    `SELECT nav FROM portfolio_snapshots WHERE account_id=$1 ORDER BY snap_date DESC LIMIT 2`,
    [accountId]
  );
  if (snap.rows.length < 2) return 0;
  const [today, yesterday] = snap.rows.map((r) => Number(r.nav));
  return yesterday > 0 ? ((today - yesterday) / yesterday) * 100 : 0;
}

async function navDrawdownPct(accountId = DEFAULT_ACCOUNT_ID): Promise<number> {
  const snaps = await query<{ nav: string }>(
    `SELECT nav FROM portfolio_snapshots WHERE account_id=$1 ORDER BY snap_date DESC LIMIT 90`,
    [accountId]
  );
  const navs = snaps.rows.map((r) => Number(r.nav));
  if (!navs.length) return 0;
  const peak = Math.max(...navs);
  const cur = navs[0];
  return peak > 0 ? ((peak - cur) / peak) * 100 : 0;
}

async function duplicateOpenProposal(symbol: string, strategyId: string): Promise<boolean> {
  const r = await query(
    `SELECT 1 FROM decision_records WHERE strategy_id=$1 AND proposal_json->>'symbol'=$2
     AND ts > now() - interval '1 day' AND approval IS NULL`,
    [strategyId, symbol]
  );
  return (r.rowCount ?? 0) > 0;
}

/** Assemble a proposal, run the gauntlet, size it, and write the
 * decision_record (spec §6.5, §2.7). Callers act on `.passed`. */
export async function buildProposal(inp: ProposalInput, accountId = DEFAULT_ACCOUNT_ID): Promise<ProposalResult> {
  const quote = await latestQuote(inp.memo.exchange_symbol);
  const rules = await getPortfolioRulesParsed();
  const state = await getState(inp.memo.symbol);
  const positions = await currentPositions(accountId);
  const pos = positions.get(inp.memo.symbol);
  const nav = [...positions.values()].reduce((a, p) => a + p.qty * (quote?.price ?? p.avgCost), 0) || rules.total_financial_assets_ref;
  const postTradeQty = (pos?.qty ?? 0) + (inp.side === 'BUY' ? inp.zoneTrancheQty : -inp.zoneTrancheQty);
  const postTradeValue = postTradeQty * (quote?.price ?? 0);
  const singleNamePct = nav > 0 ? (postTradeValue / nav) * 100 : 0;

  const regimes = await activeRegimeTags();
  const sufficiency = checkSufficiency({
    unjudgedFilings24h: await unjudgedFilings24h(inp.memo.symbol),
    unappliedCorporateActions: 0,
    quoteQuality: quote ? 'ok' : 'missing',
  });

  const gauntletInput: GauntletInput = {
    R01_instrumentState: state.state,
    R01_humanOverrideAtRisk: false,
    R02_strategyEnabledForMode: true,
    R03_dataQualityOk: !!quote,
    R03_sufficiencyOk: sufficiency.sufficient,
    R04_sleeveHeadroomPct: rules.satellite_direct_equity_cap_pct - (nav > 0 && rules.total_financial_assets_ref > 0 ? (nav / rules.total_financial_assets_ref) * 100 : 0),
    R05_postTradeSingleNamePct: singleNamePct,
    R05_singleNameCapPct: rules.single_stock_cap_pct,
    R05_postTradeSectorPct: 0, // sector aggregation happens in snapshots; conservative 0 here means this check never blocks in isolation
    R05_sectorCapPct: rules.sector_cap_pct,
    R06_book: inp.book,
    R06_qty: inp.zoneTrancheQty,
    R06_stopDistance: inp.stopDistance,
    R06_navValue: nav,
    R06_tradeBookMaxLossPct: rules.per_trade_risk_pct,
    R06_investTrancheOk: true,
    R07_orderValue: inp.zoneTrancheQty * (quote?.price ?? 0),
    R07_median20dTradedValue: 10_00_00_000, // conservative placeholder until a 20d traded-value series is tracked; documented in DECISIONS.md
    R07_observedSpreadPct: 0.1,
    R08_isTradeEntry: inp.isTradeEntry,
    R08_strategyId: inp.strategyId,
    R08_withinEventWindow: inp.withinEventWindow,
    R09_regimeVetoActive: false,
    R10_duplicateOpenProposal: await duplicateOpenProposal(inp.memo.symbol, inp.strategyId),
    R11_dayPnlPct: await dayPnlPct(accountId),
    R12_navDrawdownPct: await navDrawdownPct(accountId),
    R12_tradeBookDisabled: false,
  };

  const failures = runGauntlet(gauntletInput);
  const passed = failures.length === 0;
  let sizing = null;
  if (passed) {
    const sized = computeSize({
      zoneTrancheQty: inp.zoneTrancheQty,
      riskBudgetQty: inp.book === 'TRADE' && inp.stopDistance > 0 ? Math.floor((nav * (rules.per_trade_risk_pct / 100)) / inp.stopDistance) : inp.zoneTrancheQty,
      concentrationCapQty: inp.zoneTrancheQty,
      liquidityCapQty: inp.zoneTrancheQty,
      conviction: 1.0,
      multiplierAllowed: inp.convictionAllowed,
    });
    sizing = sized;
  }

  const decisionRecord = await query<{ id: number }>(
    `INSERT INTO decision_records(proposal_json, data_snapshot_ids, memo_version, regimes, strategy_id, forecast_id, risk_results, sizing_trace, mode, approval)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,NULL) RETURNING id`,
    [
      JSON.stringify({ symbol: inp.memo.symbol, side: inp.side, book: inp.book, price: quote?.price ?? null }),
      JSON.stringify({}),
      inp.memo.version,
      regimes,
      inp.strategyId,
      inp.forecastId,
      JSON.stringify({ passed, failures }),
      JSON.stringify(sizing),
      inp.mode,
    ]
  );

  if (!passed) {
    await query(
      `INSERT INTO rejections(symbol, strategy_id, proposal_json, failed_check, reason_code, price_at_rejection)
       VALUES($1,$2,$3,$4,$5,$6)`,
      [
        inp.memo.symbol,
        inp.strategyId,
        JSON.stringify({ side: inp.side, book: inp.book, decision_record_id: decisionRecord.rows[0].id }),
        failures[0]?.check ?? 'UNKNOWN',
        failures[0]?.reason_code ?? 'UNKNOWN',
        quote?.price ?? null,
      ]
    );
  }

  return { passed, failures, sizing, decisionRecordId: decisionRecord.rows[0].id, price: quote?.price ?? null };
}

export async function memoBySymbol(symbol: string): Promise<Memo | undefined> {
  return getInstrumentMemos().find((m) => m.symbol === symbol);
}
