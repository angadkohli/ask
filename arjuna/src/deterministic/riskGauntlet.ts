// Risk+Decision Gauntlet (spec §6.5): one deterministic pass, every
// rejection logged with a reason code. Pure — callers gather the DB facts,
// this module only judges. R01-R12 in order; first failure short-circuits
// (spec: "one deterministic pass") but the caller may want to see all
// failures for a rejection record, so runGauntlet returns every failing
// check, not just the first.
export interface GauntletInput {
  R01_instrumentState: 'NORMAL' | 'PRICE_BREACH' | 'THESIS_AT_RISK' | 'THESIS_BROKEN' | 'UNRECONCILED';
  R01_humanOverrideAtRisk: boolean;
  R02_strategyEnabledForMode: boolean;
  R03_dataQualityOk: boolean;
  R03_sufficiencyOk: boolean;
  R04_sleeveHeadroomPct: number; // remaining headroom as % of cap; must be > 0
  R05_postTradeSingleNamePct: number;
  R05_singleNameCapPct: number;
  R05_postTradeSectorPct: number;
  R05_sectorCapPct: number;
  R06_book: 'INVEST' | 'TRADE';
  R06_qty: number;
  R06_stopDistance: number; // price units, TRADE book only
  R06_navValue: number;
  R06_tradeBookMaxLossPct: number; // e.g. 0.5
  R06_investTrancheOk: boolean; // INVEST book: tranche rule satisfied
  R07_orderValue: number;
  R07_median20dTradedValue: number;
  R07_observedSpreadPct: number;
  R08_isTradeEntry: boolean;
  R08_strategyId: string;
  R08_withinEventWindow: boolean; // true if inside 2 sessions of a known binary event
  R09_regimeVetoActive: boolean;
  R10_duplicateOpenProposal: boolean;
  R11_dayPnlPct: number; // negative = loss
  R12_navDrawdownPct: number; // positive = % below peak
  R12_tradeBookDisabled: boolean;
}

export interface GauntletFailure {
  check: string;
  reason_code: string;
  detail: string;
}

export function runGauntlet(inp: GauntletInput): GauntletFailure[] {
  const fails: GauntletFailure[] = [];

  if (inp.R01_instrumentState !== 'NORMAL') {
    if (!(inp.R01_instrumentState === 'THESIS_AT_RISK' && inp.R01_humanOverrideAtRisk)) {
      fails.push({ check: 'R01', reason_code: 'INSTRUMENT_STATE_NOT_NORMAL', detail: inp.R01_instrumentState });
    }
  }
  if (!inp.R02_strategyEnabledForMode) {
    fails.push({ check: 'R02', reason_code: 'STRATEGY_DISABLED_FOR_MODE', detail: '' });
  }
  if (!inp.R03_dataQualityOk) fails.push({ check: 'R03', reason_code: 'DATA_QUALITY', detail: '' });
  if (!inp.R03_sufficiencyOk) fails.push({ check: 'R03', reason_code: 'INSUFFICIENT', detail: '' });
  if (inp.R04_sleeveHeadroomPct <= 0) {
    fails.push({ check: 'R04', reason_code: 'NO_SLEEVE_HEADROOM', detail: `headroom=${inp.R04_sleeveHeadroomPct.toFixed(2)}%` });
  }
  if (inp.R05_postTradeSingleNamePct > inp.R05_singleNameCapPct) {
    fails.push({ check: 'R05', reason_code: 'SINGLE_NAME_CAP', detail: `${inp.R05_postTradeSingleNamePct.toFixed(2)}% > ${inp.R05_singleNameCapPct}%` });
  }
  if (inp.R05_postTradeSectorPct > inp.R05_sectorCapPct) {
    fails.push({ check: 'R05', reason_code: 'SECTOR_CAP', detail: `${inp.R05_postTradeSectorPct.toFixed(2)}% > ${inp.R05_sectorCapPct}%` });
  }
  if (inp.R06_book === 'TRADE') {
    const riskPct = inp.R06_navValue > 0 ? ((inp.R06_qty * inp.R06_stopDistance) / inp.R06_navValue) * 100 : Infinity;
    if (riskPct > inp.R06_tradeBookMaxLossPct) {
      fails.push({ check: 'R06', reason_code: 'MAX_LOSS_BUDGET', detail: `${riskPct.toFixed(3)}% > ${inp.R06_tradeBookMaxLossPct}%` });
    }
  } else if (!inp.R06_investTrancheOk) {
    fails.push({ check: 'R06', reason_code: 'TRANCHE_RULE', detail: '' });
  }
  if (inp.R07_orderValue > 0.05 * inp.R07_median20dTradedValue) {
    fails.push({ check: 'R07', reason_code: 'LIQUIDITY_VALUE_CAP', detail: `order > 5% of 20d median traded value` });
  }
  if (inp.R07_median20dTradedValue < 5_00_00_000) {
    fails.push({ check: 'R07', reason_code: 'LIQUIDITY_MEDIAN_FLOOR', detail: `20d median traded value < ₹5 Cr` });
  }
  if (inp.R07_observedSpreadPct > 0.5) {
    fails.push({ check: 'R07', reason_code: 'LIQUIDITY_SPREAD', detail: `spread ${inp.R07_observedSpreadPct.toFixed(2)}% > 0.5%` });
  }
  if (inp.R08_isTradeEntry && inp.R08_withinEventWindow && inp.R08_strategyId !== 'EVENT_DRIVEN') {
    fails.push({ check: 'R08', reason_code: 'EVENT_RISK_WINDOW', detail: '' });
  }
  if (inp.R09_regimeVetoActive) fails.push({ check: 'R09', reason_code: 'REGIME_VETO', detail: '' });
  if (inp.R10_duplicateOpenProposal) fails.push({ check: 'R10', reason_code: 'DUPLICATE_PROPOSAL', detail: '' });
  if (inp.R11_dayPnlPct <= -2) fails.push({ check: 'R11', reason_code: 'DAILY_LOSS_CIRCUIT', detail: `${inp.R11_dayPnlPct.toFixed(2)}%` });
  if (inp.R12_navDrawdownPct > 10 || inp.R12_tradeBookDisabled) {
    fails.push({ check: 'R12', reason_code: 'DRAWDOWN_GOVERNOR', detail: `DD ${inp.R12_navDrawdownPct.toFixed(2)}%` });
  }
  return fails;
}

export function passesGauntlet(inp: GauntletInput): boolean {
  return runGauntlet(inp).length === 0;
}

// --- SIZING (spec §6.5) ---------------------------------------------------
export type ConvictionMultiplier = 0.75 | 1.0 | 1.25;

export interface SizingInput {
  zoneTrancheQty: number;
  riskBudgetQty: number; // from R06 max-loss budget
  concentrationCapQty: number; // from R05
  liquidityCapQty: number; // from R07
  conviction: ConvictionMultiplier;
  /** multiplier >1 only permitted if forecast class BSS grade >= good AND mode >= LIVE_SIGNAL */
  multiplierAllowed: boolean;
}

export interface SizingResult {
  qty: number;
  binding: 'zone' | 'risk' | 'concentration' | 'liquidity';
  conviction: ConvictionMultiplier;
}

/** size = min(zone/tranche, R06 risk-budget, R05 cap, R07 cap) × conviction. */
export function computeSize(inp: SizingInput): SizingResult {
  const caps: Array<[SizingResult['binding'], number]> = [
    ['zone', inp.zoneTrancheQty],
    ['risk', inp.riskBudgetQty],
    ['concentration', inp.concentrationCapQty],
    ['liquidity', inp.liquidityCapQty],
  ];
  let binding: SizingResult['binding'] = 'zone';
  let min = Infinity;
  for (const [name, val] of caps) {
    if (val < min) {
      min = val;
      binding = name;
    }
  }
  const conviction = inp.multiplierAllowed ? inp.conviction : Math.min(inp.conviction, 1.0) as ConvictionMultiplier;
  const qty = Math.max(0, Math.floor(min * conviction));
  return { qty, binding, conviction };
}
