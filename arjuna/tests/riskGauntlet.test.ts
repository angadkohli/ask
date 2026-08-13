import { describe, it, expect } from 'vitest';
import { runGauntlet, passesGauntlet, computeSize, type GauntletInput } from '../src/deterministic/riskGauntlet.js';

const OK: GauntletInput = {
  R01_instrumentState: 'NORMAL',
  R01_humanOverrideAtRisk: false,
  R02_strategyEnabledForMode: true,
  R03_dataQualityOk: true,
  R03_sufficiencyOk: true,
  R04_sleeveHeadroomPct: 5,
  R05_postTradeSingleNamePct: 3,
  R05_singleNameCapPct: 4,
  R05_postTradeSectorPct: 20,
  R05_sectorCapPct: 25,
  R06_book: 'TRADE',
  R06_qty: 100,
  R06_stopDistance: 5,
  R06_navValue: 20_00_000, // 100*5=500 risk / 20L nav = 0.25%
  R06_tradeBookMaxLossPct: 0.5,
  R06_investTrancheOk: true,
  R07_orderValue: 3_00_000,
  R07_median20dTradedValue: 10_00_00_000, // 3L / 10Cr = 3% < 5%, and > 5Cr floor
  R07_observedSpreadPct: 0.2,
  R08_isTradeEntry: false,
  R08_strategyId: 'SWING_MOMENTUM',
  R08_withinEventWindow: false,
  R09_regimeVetoActive: false,
  R10_duplicateOpenProposal: false,
  R11_dayPnlPct: 0,
  R12_navDrawdownPct: 2,
  R12_tradeBookDisabled: false,
};

describe('risk+decision gauntlet (spec §6.5)', () => {
  it('a clean proposal passes with zero failures', () => {
    expect(runGauntlet(OK)).toEqual([]);
    expect(passesGauntlet(OK)).toBe(true);
  });

  it('R01: non-NORMAL state blocks unless AT_RISK with explicit human override', () => {
    expect(runGauntlet({ ...OK, R01_instrumentState: 'PRICE_BREACH' })[0].reason_code).toBe('INSTRUMENT_STATE_NOT_NORMAL');
    expect(passesGauntlet({ ...OK, R01_instrumentState: 'THESIS_AT_RISK', R01_humanOverrideAtRisk: true })).toBe(true);
    expect(passesGauntlet({ ...OK, R01_instrumentState: 'THESIS_AT_RISK', R01_humanOverrideAtRisk: false })).toBe(false);
  });

  it('R06 TRADE book: qty*stopDistance must stay <=0.5% of NAV', () => {
    const tooRisky = { ...OK, R06_qty: 3000 }; // 3000*5=15,000 / 20L = 0.75% > 0.5%
    expect(runGauntlet(tooRisky).some((f) => f.reason_code === 'MAX_LOSS_BUDGET')).toBe(true);
  });

  it('R07 liquidity: order>5% of median, median<5Cr floor, spread>0.5% all fail independently', () => {
    expect(runGauntlet({ ...OK, R07_orderValue: 1_00_00_000 }).some((f) => f.reason_code === 'LIQUIDITY_VALUE_CAP')).toBe(true);
    expect(runGauntlet({ ...OK, R07_median20dTradedValue: 1_00_00_000 }).some((f) => f.reason_code === 'LIQUIDITY_MEDIAN_FLOOR')).toBe(true);
    expect(runGauntlet({ ...OK, R07_observedSpreadPct: 0.8 }).some((f) => f.reason_code === 'LIQUIDITY_SPREAD')).toBe(true);
  });

  it('R08 event risk: TRADE entries within 2 sessions of a binary event blocked unless EVENT_DRIVEN', () => {
    const near = { ...OK, R08_isTradeEntry: true, R08_withinEventWindow: true };
    expect(passesGauntlet(near)).toBe(false);
    expect(passesGauntlet({ ...near, R08_strategyId: 'EVENT_DRIVEN' })).toBe(true);
  });

  it('R11 daily loss circuit at -2% NAV blocks all new entries', () => {
    expect(passesGauntlet({ ...OK, R11_dayPnlPct: -2.5 })).toBe(false);
    expect(passesGauntlet({ ...OK, R11_dayPnlPct: -1.9 })).toBe(true);
  });

  it('R12 drawdown governor: >10% DD or explicit disable blocks TRADE book', () => {
    expect(passesGauntlet({ ...OK, R12_navDrawdownPct: 11 })).toBe(false);
    expect(passesGauntlet({ ...OK, R12_tradeBookDisabled: true })).toBe(false);
  });

  it('multiple simultaneous failures are all reported (not just the first)', () => {
    const bad = { ...OK, R09_regimeVetoActive: true, R10_duplicateOpenProposal: true };
    const fails = runGauntlet(bad);
    expect(fails.map((f) => f.reason_code)).toEqual(expect.arrayContaining(['REGIME_VETO', 'DUPLICATE_PROPOSAL']));
  });
});

describe('sizing (spec §6.5: deterministic caps dominate)', () => {
  it('binds to the tightest cap and applies conviction', () => {
    const r = computeSize({
      zoneTrancheQty: 200,
      riskBudgetQty: 100,
      concentrationCapQty: 150,
      liquidityCapQty: 300,
      conviction: 1.0,
      multiplierAllowed: false,
    });
    expect(r.binding).toBe('risk');
    expect(r.qty).toBe(100);
  });

  it('conviction multiplier >1 only applied when explicitly allowed', () => {
    const allowed = computeSize({
      zoneTrancheQty: 100,
      riskBudgetQty: 200,
      concentrationCapQty: 200,
      liquidityCapQty: 200,
      conviction: 1.25,
      multiplierAllowed: true,
    });
    expect(allowed.qty).toBe(125);
    const disallowed = computeSize({
      zoneTrancheQty: 100,
      riskBudgetQty: 200,
      concentrationCapQty: 200,
      liquidityCapQty: 200,
      conviction: 1.25,
      multiplierAllowed: false,
    });
    expect(disallowed.qty).toBe(100); // capped to 1.0x
  });
});
