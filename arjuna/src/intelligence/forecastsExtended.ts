// F-B/F-C/F-D forecasts (spec §4.3), live from PH4. F-A (weekly Nifty) is
// in forecasts.ts. All three here are per-memo/per-trigger and therefore
// depend on the memo's own content — they read structure the memo already
// carries (results_months, TRIGGERS section, valuation SCENARIOS section)
// rather than inventing new schema per memo.
import { query } from '../db.js';
import { log } from '../log.js';
import { validScenarios, type ScenarioProb } from '../deterministic/bss.js';
import { getInstrumentMemos } from '../memoService.js';
import type { Memo } from '../memoslib/loader.js';
import { activeRegimeTags } from './regimeService.js';

const RESULT_BUCKETS = ['down_gt_5pct', 'down_1to5pct', 'flat_1pct', 'up_1to5pct', 'up_gt_5pct'] as const;

/** F-B per results event T-7: 5-bucket post-results move + margin binary.
 * Triggered by the calendar worker 7 days before a memo's results_months
 * hit. Baseline is uniform-ish + a slight center-bias unless base_rates has
 * an analog (spec §4.2: "no analog data" otherwise). */
export async function createResultsEventForecast(memo: Memo, resultsDate: string): Promise<number | null> {
  const base = await query<{ outcome_stats: Record<string, number> }>(
    `SELECT outcome_stats FROM base_rates WHERE pattern=$1 ORDER BY last_computed DESC LIMIT 1`,
    [`results_move:${memo.symbol}`]
  );
  let scenarios: ScenarioProb[];
  let basis: string[];
  if (base.rows[0]?.outcome_stats && typeof base.rows[0].outcome_stats.flat_1pct === 'number') {
    scenarios = RESULT_BUCKETS.map((b) => ({ label: b, p: base.rows[0].outcome_stats[b] }));
    basis = [`base_rates:results_move:${memo.symbol}`];
  } else {
    scenarios = [
      { label: 'down_gt_5pct', p: 0.1 },
      { label: 'down_1to5pct', p: 0.2 },
      { label: 'flat_1pct', p: 0.4 },
      { label: 'up_1to5pct', p: 0.2 },
      { label: 'up_gt_5pct', p: 0.1 },
    ];
    basis = ['no analog data — uniform-ish prior'];
  }
  if (!validScenarios(scenarios)) return null;
  const marginBinary: ScenarioProb[] = [
    { label: 'margin_beat_or_inline', p: 0.55 },
    { label: 'margin_miss', p: 0.45 },
  ];
  const regimes = await activeRegimeTags();
  const resolveBy = new Date(resultsDate);
  resolveBy.setDate(resolveBy.getDate() + 2); // resolves on post-results price action, T+2
  const r = await query<{ id: number }>(
    `INSERT INTO forecasts(memo_symbol, strategy_id, regime_set, memo_version, question, scenarios, basis, resolve_by)
     VALUES($1,NULL,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [
      memo.symbol,
      regimes,
      memo.version,
      `${memo.symbol} post-results move + margin outcome, results ~${resultsDate}`,
      JSON.stringify({ scenarios, marginBinary }),
      basis,
      resolveBy,
    ]
  );
  return r.rows[0]?.id ?? null;
}

/** F-C quarterly per-trigger probabilities: for each 🟢🟡🔴 trigger in the
 * memo, a probability the trigger reads 🟢 by the next quarter's review. */
export async function createQuarterlyTriggerForecasts(memo: Memo): Promise<number[]> {
  const triggerMatches = [...memo.body.matchAll(/^T\d+\s+([A-Z0-9 /_-]+):/gm)].map((m) => m[1].trim());
  if (!triggerMatches.length) return [];
  const regimes = await activeRegimeTags();
  const resolveBy = new Date();
  resolveBy.setMonth(resolveBy.getMonth() + 3);
  const ids: number[] = [];
  for (const trigger of triggerMatches) {
    const recentReads = await query<{ n: string; green: string }>(
      `SELECT count(*) AS n, count(*) FILTER (WHERE thesis_impact='confirms') AS green
       FROM judgments WHERE memo_symbol=$1 AND trigger_matched=$2 AND created_at > now() - interval '90 days'`,
      [memo.symbol, trigger]
    );
    const n = Number(recentReads.rows[0]?.n ?? 0);
    const green = Number(recentReads.rows[0]?.green ?? 0);
    const pGreen = n >= 3 ? green / n : 0.5; // insufficient own history → uninformative prior
    const scenarios: ScenarioProb[] = [
      { label: 'green_by_next_quarter', p: Math.min(0.95, Math.max(0.05, pGreen)) },
      { label: 'not_green_by_next_quarter', p: 1 - Math.min(0.95, Math.max(0.05, pGreen)) },
    ];
    const r = await query<{ id: number }>(
      `INSERT INTO forecasts(memo_symbol, strategy_id, regime_set, memo_version, question, scenarios, basis, resolve_by)
       VALUES($1,NULL,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [
        memo.symbol,
        regimes,
        memo.version,
        `${memo.symbol} trigger ${trigger} reads 🟢 by next quarterly review`,
        JSON.stringify({ scenarios }),
        n >= 3 ? [`own history n=${n}`] : ['no analog data — uninformative 50/50 prior'],
        resolveBy,
      ]
    );
    ids.push(r.rows[0].id);
  }
  return ids;
}

/** Pure: parses the BASE/BULL/BEAR percentages already written in a memo's
 * §VALUATION MODEL scenario list — never invents new numbers. Returns null
 * if fewer than two scenarios are found or they don't sum to 1.0. */
export function parseMemoScenarios(memoBody: string): ScenarioProb[] | null {
  const scenarioMatches = [...memoBody.matchAll(/-\s*(BASE|BULL|BEAR)\s+(\d+(?:\.\d+)?)%/gi)];
  if (scenarioMatches.length < 2) return null;
  const scenarios: ScenarioProb[] = scenarioMatches.map((m) => ({ label: m[1].toUpperCase(), p: Number(m[2]) / 100 }));
  return validScenarios(scenarios) ? scenarios : null;
}

/** F-D annual per-memo scenario distribution: the memo's own §3 SCENARIOS
 * become a live forecast (spec §4.3: "memo §SCENARIOS becomes live
 * forecast"). */
export async function createAnnualMemoScenarioForecast(memo: Memo): Promise<number | null> {
  const scenarios = parseMemoScenarios(memo.body);
  if (!scenarios) {
    log.warn('forecast', `${memo.symbol}: memo SCENARIOS not found or don't sum to 1.0 — skipped F-D`);
    return null;
  }
  const regimes = await activeRegimeTags();
  const resolveBy = new Date();
  resolveBy.setFullYear(resolveBy.getFullYear() + 1);
  const r = await query<{ id: number }>(
    `INSERT INTO forecasts(memo_symbol, strategy_id, regime_set, memo_version, question, scenarios, basis, resolve_by)
     VALUES($1,NULL,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [
      memo.symbol,
      regimes,
      memo.version,
      `${memo.symbol} annual scenario (memo §VALUATION MODEL) as of ${new Date().toISOString().slice(0, 10)}`,
      JSON.stringify({ scenarios }),
      [`memo v${memo.version} §VALUATION MODEL`],
      resolveBy,
    ]
  );
  return r.rows[0]?.id ?? null;
}

/** Nightly: refresh F-D once per memo per quarter (cheap, memo-content
 * driven — no point re-issuing daily). */
export async function refreshAnnualScenarioForecasts(): Promise<void> {
  for (const memo of getInstrumentMemos()) {
    const recent = await query(
      `SELECT 1 FROM forecasts WHERE memo_symbol=$1 AND question LIKE 'annual scenario%' OR (memo_symbol=$1 AND question LIKE $2)
       AND created_at > now() - interval '80 days' LIMIT 1`,
      [memo.symbol, `${memo.symbol} annual scenario%`]
    );
    if (recent.rowCount) continue;
    await createAnnualMemoScenarioForecast(memo);
  }
}
