// Forecast machinery (spec §4.3-4.4). Standing forecast F-A (weekly Nifty
// 3-way) is fully automated in this sprint; F-B/F-C/F-D activate as their
// data sources mature (results calendar, memo triggers, memo scenarios).
import { query } from '../db.js';
import { log } from '../log.js';
import { latestQuote } from '../ingest/marketData.js';
import { validScenarios, brierScore, calibrationLine, type ScenarioProb } from '../deterministic/bss.js';
import { activeRegimeTags } from './regimeService.js';

export const FA_LABELS = ['up_gt_1pct', 'within_1pct', 'down_gt_1pct'] as const;

/** Create the weekly F-A forecast (called from the weekly worker). Baseline
 * probabilities come from base_rates when available; else climatology-ish
 * defaults marked as such. */
export async function createWeeklyNiftyForecast(): Promise<number | null> {
  const nifty = await latestQuote('^NSEI');
  if (!nifty) {
    log.warn('forecast', 'F-A skipped: no ^NSEI quote');
    return null;
  }
  const base = await query<{ outcome_stats: Record<string, number> }>(
    `SELECT outcome_stats FROM base_rates WHERE pattern='nifty_weekly_3way' ORDER BY last_computed DESC LIMIT 1`
  );
  let scenarios: ScenarioProb[];
  let basis: string[];
  if (base.rows[0]?.outcome_stats && typeof base.rows[0].outcome_stats.up_gt_1pct === 'number') {
    const s = base.rows[0].outcome_stats;
    scenarios = FA_LABELS.map((l) => ({ label: l, p: s[l] }));
    basis = ['base_rates:nifty_weekly_3way'];
  } else {
    scenarios = [
      { label: 'up_gt_1pct', p: 0.35 },
      { label: 'within_1pct', p: 0.3 },
      { label: 'down_gt_1pct', p: 0.35 },
    ];
    basis = ['no analog data — uniform-ish prior'];
  }
  if (!validScenarios(scenarios)) return null;
  const regimes = await activeRegimeTags();
  const resolveBy = new Date(Date.now() + 7 * 86_400_000);
  const r = await query<{ id: number }>(
    `INSERT INTO forecasts(memo_symbol, strategy_id, regime_set, question, scenarios, basis, resolve_by)
     VALUES('_MARKET', NULL, $1, $2, $3, $4, $5) RETURNING id`,
    [
      regimes,
      `Nifty weekly move from ${nifty.price.toFixed(0)} by ${resolveBy.toISOString().slice(0, 10)}: up>1% / ±1% / down>1%`,
      JSON.stringify({ anchor: nifty.price, scenarios }),
      basis,
      resolveBy,
    ]
  );
  return r.rows[0]?.id ?? null;
}

/** Nightly resolver: score forecasts past resolve_by (spec §3.1 `resolve`). */
export async function resolveDueForecasts(): Promise<number> {
  const due = await query<{ id: number; scenarios: { anchor: number; scenarios: ScenarioProb[] }; question: string }>(
    `SELECT id, scenarios, question FROM forecasts WHERE resolved=false AND resolve_by <= now()`
  );
  let resolvedCount = 0;
  for (const f of due.rows) {
    const anchor = f.scenarios?.anchor;
    if (typeof anchor !== 'number') continue;
    const nifty = await latestQuote('^NSEI');
    if (!nifty) continue; // resolve when a quote exists; never fabricate
    const movePct = ((nifty.price - anchor) / anchor) * 100;
    const outcome = movePct > 1 ? 'up_gt_1pct' : movePct < -1 ? 'down_gt_1pct' : 'within_1pct';
    const scen = f.scenarios.scenarios;
    if (!Array.isArray(scen)) continue;
    const brier = brierScore(scen, outcome);
    // reference: base-rate probabilities for the same question
    const base = await query<{ outcome_stats: Record<string, number> }>(
      `SELECT outcome_stats FROM base_rates WHERE pattern='nifty_weekly_3way' ORDER BY last_computed DESC LIMIT 1`
    );
    const ref: ScenarioProb[] =
      base.rows[0]?.outcome_stats && typeof base.rows[0].outcome_stats.up_gt_1pct === 'number'
        ? FA_LABELS.map((l) => ({ label: l, p: base.rows[0].outcome_stats[l] }))
        : FA_LABELS.map((l) => ({ label: l, p: 1 / 3 }));
    const referenceBrier = brierScore(ref, outcome);
    await query(
      `UPDATE forecasts SET resolved=true, outcome=$2, brier=$3, reference_brier=$4 WHERE id=$1`,
      [f.id, outcome, brier, referenceBrier]
    );
    resolvedCount++;
  }
  if (resolvedCount) log.info('forecast', `resolved ${resolvedCount}`);
  return resolvedCount;
}

/** Format per spec §4.3 for the weekly message. */
export async function formatLatestFaForecast(): Promise<string> {
  const f = await query<{ question: string; scenarios: { scenarios: ScenarioProb[] }; resolve_by: Date; basis: string[] }>(
    `SELECT question, scenarios, resolve_by, basis FROM forecasts
     WHERE memo_symbol='_MARKET' AND resolved=false ORDER BY created_at DESC LIMIT 1`
  );
  const resolved = await query<{ brier: string; reference_brier: string }>(
    `SELECT brier, reference_brier FROM forecasts WHERE resolved=true AND brier IS NOT NULL AND reference_brier IS NOT NULL`
  );
  const calib = calibrationLine(
    resolved.rows.map((r) => ({ brier: Number(r.brier), reference_brier: Number(r.reference_brier) }))
  );
  if (!f.rows[0]) return `📐 FORECAST — none open\n${calib}`;
  const row = f.rows[0];
  const scenLine = row.scenarios.scenarios.map((s) => `${s.label} ${(s.p * 100).toFixed(0)}%`).join(' | ');
  return [
    `📐 FORECAST — ${row.question} (resolves ${new Date(row.resolve_by).toISOString().slice(0, 10)})`,
    `Scenarios: ${scenLine}   Basis: ${(row.basis ?? []).join('; ')}`,
    `Market seems to price: n/c   Our edge: no edge`,
    calib,
  ].join('\n');
}
