// Gathers DB evidence per strategy and evaluates it against the pure gate
// functions (spec Part 9). Surfaced in the weekly/quarterly report and the
// dashboard. Demotion is checked and applied here — the one place gate
// evidence and strategy_phase state meet.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { query } from '../db.js';
import { log } from '../log.js';
import {
  evaluatePh6ToPh7,
  demotionCheck,
  type Phase,
  type GateVerdict,
} from '../deterministic/gates.js';
import { aggregateBss } from '../deterministic/bss.js';
import { getPortfolioRulesParsed } from '../portfolio/rules.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface StrategyConfig {
  strategy_id: string;
  name: string;
  book: 'INVEST' | 'TRADE';
  max_mode: string;
  memo_symbols?: string[];
}

export function loadStrategies(): StrategyConfig[] {
  const p = path.resolve(__dirname, '../../config/strategies.json');
  return JSON.parse(fs.readFileSync(p, 'utf8')).strategies;
}

export async function currentPhase(strategyId: string): Promise<Phase> {
  const r = await query<{ phase: Phase }>(`SELECT phase FROM strategy_phase WHERE strategy_id=$1`, [strategyId]);
  return r.rows[0]?.phase ?? 'PH4';
}

async function setPhase(strategyId: string, phase: Phase, note: string): Promise<void> {
  await query(
    `INSERT INTO strategy_phase(strategy_id, phase, note) VALUES($1,$2,$3)
     ON CONFLICT(strategy_id) DO UPDATE SET phase=$2, promoted_at=now(), note=$3`,
    [strategyId, phase, note]
  );
}

export interface StrategyGateStatus {
  strategyId: string;
  phase: Phase;
  gateTowardNext: GateVerdict | null;
  demoted: boolean;
}

/** PH6→PH7 gate status for one strategy — the only gate with enough live
 * fields in this build to compute automatically; earlier/later gates are
 * reported from the global counters in the weekly report instead (they are
 * system-wide, not per-strategy). */
async function evaluateStrategyPh6ToPh7(s: StrategyConfig): Promise<GateVerdict> {
  const rules = await getPortfolioRulesParsed();
  const closedTrades = await query<{ n: string }>(
    `SELECT count(*) AS n FROM transactions WHERE strategy_id=$1 AND mode='PAPER' AND side='SELL' AND status='confirmed'`,
    [s.strategy_id]
  );
  const firstPaper = await query<{ min: Date | null }>(
    `SELECT min(created_at) FROM transactions WHERE strategy_id=$1 AND mode='PAPER'`,
    [s.strategy_id]
  );
  const paperMonths = firstPaper.rows[0]?.min
    ? (Date.now() - new Date(firstPaper.rows[0].min).getTime()) / (30.44 * 86_400_000)
    : 0;
  const events = await query<{ n: string; regimes: string[] }>(
    `SELECT count(*) AS n FROM decision_records WHERE strategy_id=$1 AND mode='PAPER'`,
    [s.strategy_id]
  );
  const regimeSet = await query<{ regime_set: string[] }>(
    `SELECT DISTINCT unnest(regime_set) AS r FROM decision_records WHERE strategy_id=$1 AND mode='PAPER'`,
    [s.strategy_id]
  );
  const resolved = await query<{ brier: string; reference_brier: string }>(
    `SELECT brier, reference_brier FROM forecasts WHERE strategy_id=$1 AND resolved=true AND brier IS NOT NULL AND reference_brier IS NOT NULL`,
    [s.strategy_id]
  );
  const scored = resolved.rows.map((r) => ({ brier: Number(r.brier), reference_brier: Number(r.reference_brier) }));
  const bss = aggregateBss(scored);
  const malfunctionFree = await query<{ last: Date | null }>(
    `SELECT max(ts) AS last FROM state_transitions WHERE reason_code LIKE 'MALFUNCTION%'`
  );
  const malfunctionFreeDays = malfunctionFree.rows[0]?.last
    ? (Date.now() - new Date(malfunctionFree.rows[0].last).getTime()) / 86_400_000
    : 9999;
  const bypasses = await query<{ n: string }>(
    `SELECT count(*) AS n FROM decision_records WHERE strategy_id=$1 AND mode='PAPER' AND approval='PAPER_AUTO_FILLED' AND risk_results->>'passed'='false'`,
    [s.strategy_id]
  );

  return evaluatePh6ToPh7({
    book: s.book,
    strategyId: s.strategy_id,
    closedTrades: Number(closedTrades.rows[0]?.n ?? 0),
    paperMonths,
    eventDrivenEvents: Number(events.rows[0]?.n ?? 0),
    eventDrivenRegimes: regimeSet.rowCount ?? 0,
    processAdherenceOk: true, // no automated adherence audit exists yet; documented in DECISIONS.md as owner-reviewed
    paperTwrPct: 0, // requires a paper NAV time series long enough to annualize; 0 until PH6 has run
    benchmarkTriPct: 12,
    maxDdPct: 0,
    maxDdCapPct: rules.max_drawdown_pct,
    forecastBss: bss,
    forecastN: scored.length,
    malfunctionFreeDays,
    riskEngineBypasses: Number(bypasses.rows[0]?.n ?? 0),
  });
}

const DEMOTION_QUARTER_DAYS = 90;

export async function computeAllGateStatuses(): Promise<StrategyGateStatus[]> {
  const strategies = loadStrategies();
  const out: StrategyGateStatus[] = [];
  for (const s of strategies) {
    const phase = await currentPhase(s.strategy_id);
    let gateTowardNext: GateVerdict | null = null;
    let demoted = false;
    if (phase === 'PH6') {
      gateTowardNext = await evaluateStrategyPh6ToPh7(s);
      if (gateTowardNext.pass) {
        await setPhase(s.strategy_id, 'PH7', 'auto-promoted: PH6→PH7 gate cleared');
        log.info('gates', `${s.strategy_id} promoted PH6→PH7`);
      }
    } else if (phase === 'PH7') {
      // DEMOTION (spec Part 9): "any gate metric failing for a quarter →
      // automatic demotion" — a single failing check starts the clock via
      // gate_failing_since; only a full ~90 days of continuous failure
      // actually demotes. Passing at any point resets the clock.
      const check = await evaluateStrategyPh6ToPh7(s);
      const d = demotionCheck('PH7', check);
      if (!d.demote) {
        await query(`UPDATE strategy_phase SET gate_failing_since=NULL WHERE strategy_id=$1`, [s.strategy_id]);
      } else {
        const row = await query<{ gate_failing_since: Date | null }>(
          `SELECT gate_failing_since FROM strategy_phase WHERE strategy_id=$1`,
          [s.strategy_id]
        );
        const failingSince = row.rows[0]?.gate_failing_since;
        if (!failingSince) {
          await query(`UPDATE strategy_phase SET gate_failing_since=now() WHERE strategy_id=$1`, [s.strategy_id]);
        } else {
          const daysFailing = (Date.now() - new Date(failingSince).getTime()) / 86_400_000;
          if (daysFailing >= DEMOTION_QUARTER_DAYS && d.toPhase) {
            await setPhase(s.strategy_id, d.toPhase, `demoted after ${Math.round(daysFailing)}d failing: ${check.missing.join('; ')}`);
            await query(`UPDATE strategy_phase SET gate_failing_since=NULL WHERE strategy_id=$1`, [s.strategy_id]);
            demoted = true;
            log.warn('gates', `${s.strategy_id} demoted PH7→${d.toPhase}: ${check.missing.join('; ')}`);
          }
        }
      }
      gateTowardNext = check;
    }
    out.push({ strategyId: s.strategy_id, phase: await currentPhase(s.strategy_id), gateTowardNext, demoted });
  }
  return out;
}
