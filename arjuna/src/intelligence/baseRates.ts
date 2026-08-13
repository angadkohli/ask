// Base rates are COMPUTED ONLY, nightly, from ARJUNA's own tables (spec
// §4.2). Never estimated by the LLM. n<8 → marked insufficient_analogs.
import { query } from '../db.js';
import { log } from '../log.js';

/** Compute the nifty_weekly_3way pattern from stored ^NSEI daily closes. */
export async function computeBaseRates(): Promise<void> {
  const r = await query<{ day: string; price: string }>(
    `SELECT DISTINCT ON (captured_at::date) captured_at::date::text AS day, price
     FROM quotes WHERE symbol='^NSEI' AND quality_flag='ok' AND price IS NOT NULL
     ORDER BY captured_at::date ASC, captured_at DESC`
  );
  const closes = r.rows.map((row) => Number(row.price));
  const outcomes = { up_gt_1pct: 0, within_1pct: 0, down_gt_1pct: 0 };
  let n = 0;
  for (let i = 0; i + 5 < closes.length; i += 5) {
    const move = ((closes[i + 5] - closes[i]) / closes[i]) * 100;
    if (move > 1) outcomes.up_gt_1pct++;
    else if (move < -1) outcomes.down_gt_1pct++;
    else outcomes.within_1pct++;
    n++;
  }
  const stats: Record<string, number | string> = {};
  if (n >= 8) {
    stats.up_gt_1pct = outcomes.up_gt_1pct / n;
    stats.within_1pct = outcomes.within_1pct / n;
    stats.down_gt_1pct = outcomes.down_gt_1pct / n;
  } else {
    stats.note = 'insufficient_analogs';
  }
  await query(
    `INSERT INTO base_rates(pattern, horizon_days, sample_n, outcome_stats, last_computed)
     VALUES('nifty_weekly_3way', 7, $1, $2, now())`,
    [n, JSON.stringify(stats)]
  );
  log.info('base_rates', `nifty_weekly_3way n=${n}${n < 8 ? ' (insufficient_analogs)' : ''}`);
}

export async function baseRateClause(pattern: string): Promise<string> {
  const r = await query<{ sample_n: number; outcome_stats: Record<string, unknown> }>(
    `SELECT sample_n, outcome_stats FROM base_rates WHERE pattern=$1 ORDER BY last_computed DESC LIMIT 1`,
    [pattern]
  );
  if (!r.rows[0] || r.rows[0].sample_n < 8) return `base_rates(${pattern}): no analog data`;
  return `base_rates(${pattern}) n=${r.rows[0].sample_n}: ${JSON.stringify(r.rows[0].outcome_stats)}`;
}
