// Phase promotion gates (spec Part 9). Pure evaluators — callers gather the
// evidence, this module only judges pass/fail with named missing criteria.
// DEMOTION ("any gate metric failing for a quarter → automatic demotion")
// is symmetric: the same evaluators, run on a strategy already promoted,
// tell the caller whether it still clears its current gate.

export interface GateVerdict {
  pass: boolean;
  missing: string[];
}

function verdict(checks: Array<[boolean, string]>): GateVerdict {
  const missing = checks.filter(([ok]) => !ok).map(([, name]) => name);
  return { pass: missing.length === 0, missing };
}

// PH3 → PH4 (spec Part 9)
export interface Ph3ToPh4Input {
  daysZeroUnexplainedQualityFailures: number;
  bonusInvariantTestPasses: boolean;
  realCaIngestedCorrectly: boolean;
}
export function evaluatePh3ToPh4(inp: Ph3ToPh4Input): GateVerdict {
  return verdict([
    [inp.daysZeroUnexplainedQualityFailures >= 30, '30 days zero unexplained quality failures'],
    [inp.bonusInvariantTestPasses, 'bonus invariant CI test passing'],
    [inp.realCaIngestedCorrectly, 'a real dividend/CA ingested correctly'],
  ]);
}

// PH4 → PH5
export interface Ph4ToPh5Input {
  observeDays: number;
  resolvedForecasts: number;
  reconciliationClean: boolean;
  rejectionsLoggedWithCodes: boolean;
}
export function evaluatePh4ToPh5(inp: Ph4ToPh5Input): GateVerdict {
  return verdict([
    [inp.observeDays >= 60, '60 days OBSERVE'],
    [inp.resolvedForecasts >= 20, '≥20 resolved forecasts'],
    [inp.reconciliationClean, 'reconciliation of ledger vs manual records clean'],
    [inp.rejectionsLoggedWithCodes, 'rejections logging with reason codes'],
  ]);
}

// PH5 → PH6 (per strategy)
export interface Ph5ToPh6Input {
  verdictBeatsBenchmark: boolean;
  windowYears: number;
  includesDrawdownPeriod: boolean;
  rulesUntuned: boolean;
}
export function evaluatePh5ToPh6(inp: Ph5ToPh6Input): GateVerdict {
  return verdict([
    [inp.verdictBeatsBenchmark, 'verdict YES (beats benchmark after costs & taxes)'],
    [inp.windowYears >= 3, '≥3yr replay window'],
    [inp.includesDrawdownPeriod, 'window includes one drawdown period'],
    [inp.rulesUntuned, 'rules untuned against the verdict dataset'],
  ]);
}

// PH6 → PH7 (per strategy, cadence-scaled evidence)
export interface Ph6ToPh7Input {
  book: 'INVEST' | 'TRADE';
  strategyId: string;
  closedTrades: number;
  paperMonths: number;
  eventDrivenEvents: number;
  eventDrivenRegimes: number;
  processAdherenceOk: boolean;
  paperTwrPct: number;
  benchmarkTriPct: number;
  maxDdPct: number;
  maxDdCapPct: number;
  forecastBss: number | null;
  forecastN: number;
  malfunctionFreeDays: number;
  riskEngineBypasses: number;
}
export function evaluatePh6ToPh7(inp: Ph6ToPh7Input): GateVerdict {
  const cadenceChecks: Array<[boolean, string]> =
    inp.strategyId === 'EVENT_DRIVEN'
      ? [[inp.eventDrivenEvents >= 15 && inp.eventDrivenRegimes >= 2, '≥15 EVENT_DRIVEN events across ≥2 regimes']]
      : inp.book === 'TRADE'
        ? [[inp.closedTrades >= 40 || inp.paperMonths >= 12, 'TRADE book ≥40 closed trades OR 12 months']]
        : [[inp.processAdherenceOk, 'INVEST book process-adherence audit passes']];
  return verdict([
    ...cadenceChecks,
    [inp.paperTwrPct > inp.benchmarkTriPct + 2, 'paper annualized TWR > NIFTY50-TRI + 2% (post-cost, post-tax)'],
    [inp.maxDdPct <= inp.maxDdCapPct, 'maxDD within R12 drawdown governor cap'],
    [inp.forecastBss !== null && inp.forecastBss > 0.05 && inp.forecastN >= 30, 'strategy forecast BSS > 0.05 with n≥30'],
    [inp.malfunctionFreeDays >= 30, '30 days zero MALFUNCTION locks'],
    [inp.riskEngineBypasses === 0, 'zero risk-engine bypasses'],
  ]);
}

// PH7 → PH8 (per strategy)
export interface Ph7ToPh8Input {
  liveMonths: number;
  liveVsPaperExpectancyPct: number; // e.g. 85 means live = 85% of paper
  reconciliationBreaks: number;
  unexplainedOrderEvents: number;
  breakersImplementedAndTested: boolean;
}
export function evaluatePh7ToPh8(inp: Ph7ToPh8Input): GateVerdict {
  return verdict([
    [inp.liveMonths >= 6, '6 months live'],
    [inp.liveVsPaperExpectancyPct >= 70 && inp.liveVsPaperExpectancyPct <= 130, 'live results 70-130% of paper expectancy'],
    [inp.reconciliationBreaks === 0, 'zero reconciliation breaks'],
    [inp.unexplainedOrderEvents === 0, 'zero unexplained order events'],
    [inp.breakersImplementedAndTested, 'breaker set B1-B6 implemented and tested'],
  ]);
}

export type Phase = 'PH4' | 'PH5' | 'PH6' | 'PH7' | 'PH8';

/** DEMOTION (spec Part 9): "any gate metric failing for a quarter →
 * automatic demotion one phase." A strategy currently AT phase P is
 * demoted if it no longer clears the gate that got it there. */
export function demotionCheck(currentPhase: Phase, currentGateVerdict: GateVerdict): { demote: boolean; toPhase: Phase | null } {
  if (currentGateVerdict.pass) return { demote: false, toPhase: null };
  const order: Phase[] = ['PH4', 'PH5', 'PH6', 'PH7', 'PH8'];
  const idx = order.indexOf(currentPhase);
  return { demote: true, toPhase: idx > 0 ? order[idx - 1] : 'PH4' };
}
