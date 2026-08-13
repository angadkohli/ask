import { describe, it, expect } from 'vitest';
import {
  evaluatePh3ToPh4,
  evaluatePh4ToPh5,
  evaluatePh5ToPh6,
  evaluatePh6ToPh7,
  evaluatePh7ToPh8,
  demotionCheck,
} from '../src/deterministic/gates.js';

describe('phase promotion gates (spec Part 9)', () => {
  it('PH3→PH4: all three criteria required', () => {
    const pass = evaluatePh3ToPh4({ daysZeroUnexplainedQualityFailures: 30, bonusInvariantTestPasses: true, realCaIngestedCorrectly: true });
    expect(pass.pass).toBe(true);
    const fail = evaluatePh3ToPh4({ daysZeroUnexplainedQualityFailures: 29, bonusInvariantTestPasses: true, realCaIngestedCorrectly: true });
    expect(fail.pass).toBe(false);
    expect(fail.missing).toContain('30 days zero unexplained quality failures');
  });

  it('PH4→PH5: 60 days, 20 forecasts, clean reconciliation, coded rejections', () => {
    const pass = evaluatePh4ToPh5({ observeDays: 60, resolvedForecasts: 20, reconciliationClean: true, rejectionsLoggedWithCodes: true });
    expect(pass.pass).toBe(true);
    const fail = evaluatePh4ToPh5({ observeDays: 45, resolvedForecasts: 10, reconciliationClean: false, rejectionsLoggedWithCodes: true });
    expect(fail.missing).toHaveLength(3);
  });

  it('PH5→PH6: verdict YES, ≥3yr window, drawdown coverage, untuned rules', () => {
    const pass = evaluatePh5ToPh6({ verdictBeatsBenchmark: true, windowYears: 3.2, includesDrawdownPeriod: true, rulesUntuned: true });
    expect(pass.pass).toBe(true);
    const fail = evaluatePh5ToPh6({ verdictBeatsBenchmark: false, windowYears: 1, includesDrawdownPeriod: false, rulesUntuned: true });
    expect(fail.pass).toBe(false);
  });

  it('PH6→PH7: TRADE book cadence is 40 trades OR 12 months, whichever criterion is met', () => {
    const byTrades = evaluatePh6ToPh7({
      book: 'TRADE', strategyId: 'SWING_MOMENTUM', closedTrades: 45, paperMonths: 3,
      eventDrivenEvents: 0, eventDrivenRegimes: 0, processAdherenceOk: false,
      paperTwrPct: 20, benchmarkTriPct: 12, maxDdPct: 5, maxDdCapPct: 10,
      forecastBss: 0.1, forecastN: 40, malfunctionFreeDays: 30, riskEngineBypasses: 0,
    });
    expect(byTrades.pass).toBe(true);
    const byMonths = evaluatePh6ToPh7({
      book: 'TRADE', strategyId: 'SWING_MOMENTUM', closedTrades: 10, paperMonths: 12,
      eventDrivenEvents: 0, eventDrivenRegimes: 0, processAdherenceOk: false,
      paperTwrPct: 20, benchmarkTriPct: 12, maxDdPct: 5, maxDdCapPct: 10,
      forecastBss: 0.1, forecastN: 40, malfunctionFreeDays: 30, riskEngineBypasses: 0,
    });
    expect(byMonths.pass).toBe(true);
    const neither = evaluatePh6ToPh7({
      book: 'TRADE', strategyId: 'SWING_MOMENTUM', closedTrades: 10, paperMonths: 3,
      eventDrivenEvents: 0, eventDrivenRegimes: 0, processAdherenceOk: false,
      paperTwrPct: 20, benchmarkTriPct: 12, maxDdPct: 5, maxDdCapPct: 10,
      forecastBss: 0.1, forecastN: 40, malfunctionFreeDays: 30, riskEngineBypasses: 0,
    });
    expect(neither.pass).toBe(false);
  });

  it('PH6→PH7: EVENT_DRIVEN uses event/regime count instead of trade count', () => {
    const v = evaluatePh6ToPh7({
      book: 'INVEST', strategyId: 'EVENT_DRIVEN', closedTrades: 0, paperMonths: 1,
      eventDrivenEvents: 16, eventDrivenRegimes: 2, processAdherenceOk: false,
      paperTwrPct: 20, benchmarkTriPct: 12, maxDdPct: 5, maxDdCapPct: 10,
      forecastBss: 0.1, forecastN: 40, malfunctionFreeDays: 30, riskEngineBypasses: 0,
    });
    expect(v.pass).toBe(true);
  });

  it('PH6→PH7: INVEST book (non-event) uses process-adherence audit, not trade counts', () => {
    const v = evaluatePh6ToPh7({
      book: 'INVEST', strategyId: 'LT_VALUE', closedTrades: 0, paperMonths: 1,
      eventDrivenEvents: 0, eventDrivenRegimes: 0, processAdherenceOk: true,
      paperTwrPct: 20, benchmarkTriPct: 12, maxDdPct: 5, maxDdCapPct: 10,
      forecastBss: 0.1, forecastN: 40, malfunctionFreeDays: 30, riskEngineBypasses: 0,
    });
    expect(v.pass).toBe(true);
  });

  it('PH6→PH7: BSS below 0.05 or n<30 fails even if returns look good', () => {
    const v = evaluatePh6ToPh7({
      book: 'TRADE', strategyId: 'SWING_MOMENTUM', closedTrades: 45, paperMonths: 3,
      eventDrivenEvents: 0, eventDrivenRegimes: 0, processAdherenceOk: false,
      paperTwrPct: 30, benchmarkTriPct: 12, maxDdPct: 5, maxDdCapPct: 10,
      forecastBss: 0.03, forecastN: 40, malfunctionFreeDays: 30, riskEngineBypasses: 0,
    });
    expect(v.pass).toBe(false);
    expect(v.missing).toContain('strategy forecast BSS > 0.05 with n≥30');
  });

  it('PH7→PH8: slippage-honesty band is 70-130% of paper expectancy', () => {
    const inBand = evaluatePh7ToPh8({ liveMonths: 6, liveVsPaperExpectancyPct: 90, reconciliationBreaks: 0, unexplainedOrderEvents: 0, breakersImplementedAndTested: true });
    expect(inBand.pass).toBe(true);
    const tooLow = evaluatePh7ToPh8({ liveMonths: 6, liveVsPaperExpectancyPct: 50, reconciliationBreaks: 0, unexplainedOrderEvents: 0, breakersImplementedAndTested: true });
    expect(tooLow.pass).toBe(false);
    const tooHigh = evaluatePh7ToPh8({ liveMonths: 6, liveVsPaperExpectancyPct: 150, reconciliationBreaks: 0, unexplainedOrderEvents: 0, breakersImplementedAndTested: true });
    expect(tooHigh.pass).toBe(false);
  });

  it('demotion: a currently-passing gate never demotes; a failing gate steps back exactly one phase', () => {
    const passing = evaluatePh4ToPh5({ observeDays: 90, resolvedForecasts: 30, reconciliationClean: true, rejectionsLoggedWithCodes: true });
    expect(demotionCheck('PH5', passing)).toEqual({ demote: false, toPhase: null });
    const failing = evaluatePh4ToPh5({ observeDays: 10, resolvedForecasts: 0, reconciliationClean: false, rejectionsLoggedWithCodes: false });
    expect(demotionCheck('PH6', failing)).toEqual({ demote: true, toPhase: 'PH5' });
    expect(demotionCheck('PH4', failing)).toEqual({ demote: true, toPhase: 'PH4' }); // floor at PH4
  });
});
