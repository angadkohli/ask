// Regime recompute worker (spec §3.8): pulls series, computes tags via the
// deterministic module, persists to regime_tags, alerts on activation.
import { query } from '../db.js';
import { computeRegimes } from '../deterministic/regimes.js';
import { recentCloses } from '../ingest/marketData.js';
import { calendarRegimeFlags } from '../ingest/macroCalendar.js';
import { sendInstant } from '../stateEngine.js';
import { istDate } from '../util/time.js';

const ALL_TAGS = [
  'oil_shock',
  'yen_carry_stress',
  'fii_risk_off',
  'us_yield_pressure',
  'fomc_week',
  'boj_week',
  'budget_window',
];

export async function recomputeRegimes(): Promise<string[]> {
  const [brent, usdjpy, tnx] = await Promise.all([
    recentCloses('BZ=F', 6),
    recentCloses('JPY=X', 6),
    recentCloses('^TNX', 6),
  ]);
  const fii = await query<{ fii_net_cr: string }>(
    `SELECT fii_net_cr FROM fii_dii ORDER BY trade_date DESC LIMIT 5`
  );
  const fiiNet5d = fii.rows.map((r) => Number(r.fii_net_cr));
  const flags = await calendarRegimeFlags();
  // budget window: ±14 days around Feb 1 (union budget) — deterministic
  const today = istDate();
  const [y, m, d] = today.split('-').map(Number);
  const budgetWindow = (m === 1 && d >= 18) || (m === 2 && d <= 15);

  const active = computeRegimes({
    brent: brent.length === 6 ? brent : undefined,
    usdjpy: usdjpy.length === 6 ? usdjpy : undefined,
    fiiNet5d: fiiNet5d.length === 5 ? fiiNet5d : undefined,
    tnx: tnx.length === 6 ? tnx : undefined,
    fomcWeek: flags.fomcWeek,
    bojWeek: flags.bojWeek,
    budgetWindow,
  });
  const prev = await activeRegimeTags();
  for (const tag of ALL_TAGS) {
    const isActive = active.includes(tag);
    await query(
      `INSERT INTO regime_tags(tag, active, activated_at, note) VALUES($1,$2, CASE WHEN $2 THEN now() ELSE NULL END, NULL)
       ON CONFLICT(tag) DO UPDATE SET active=$2,
         activated_at=CASE WHEN $2 AND NOT regime_tags.active THEN now() ELSE regime_tags.activated_at END`,
      [tag, isActive]
    );
    if (isActive && !prev.includes(tag)) {
      await sendInstant(`regime:${tag}`, `🌐 Regime activated: ${tag}`, { isStateTransition: true });
    }
  }
  return active;
}

export async function activeRegimeTags(): Promise<string[]> {
  const r = await query<{ tag: string }>(`SELECT tag FROM regime_tags WHERE active=true ORDER BY tag`);
  return r.rows.map((x) => x.tag);
}
