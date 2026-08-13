// Regime computation (spec §3.8). Pure: inputs are recent series, output is
// the active tag set. "5s" = 5 sessions.
export interface RegimeInputs {
  /** Brent last 6 closes (oldest first) — needs 5-session change */
  brent?: number[];
  /** USDJPY last 6 closes (oldest first) */
  usdjpy?: number[];
  /** FII net ₹Cr for last 5 trade days */
  fiiNet5d?: number[];
  /** ^TNX (10Y yield, in %) last 6 closes */
  tnx?: number[];
  /** calendar-driven flags */
  fomcWeek?: boolean;
  bojWeek?: boolean;
  budgetWindow?: boolean;
}

function change5s(series?: number[]): number | null {
  if (!series || series.length < 6) return null;
  const a = series[series.length - 6];
  const b = series[series.length - 1];
  if (!a) return null;
  return ((b - a) / a) * 100;
}

export function computeRegimes(inp: RegimeInputs): string[] {
  const tags: string[] = [];
  const brent = change5s(inp.brent);
  if (brent !== null && brent > 5) tags.push('oil_shock');
  const jpy = change5s(inp.usdjpy);
  if (jpy !== null && jpy < -2) tags.push('yen_carry_stress');
  if (inp.fiiNet5d && inp.fiiNet5d.length === 5) {
    const net = inp.fiiNet5d.reduce((s, v) => s + v, 0);
    if (net < -15_000) tags.push('fii_risk_off');
  }
  if (inp.tnx && inp.tnx.length >= 6) {
    // +25bp on a yield quoted in % = +0.25 absolute
    const delta = inp.tnx[inp.tnx.length - 1] - inp.tnx[inp.tnx.length - 6];
    if (delta > 0.25) tags.push('us_yield_pressure');
  }
  if (inp.fomcWeek) tags.push('fomc_week');
  if (inp.bojWeek) tags.push('boj_week');
  if (inp.budgetWindow) tags.push('budget_window');
  return tags;
}

/** Documented distribution shifts (spec §3.8) — consumed by forecast prompts. */
export function distributionShiftNotes(tags: string[]): string[] {
  const notes: string[] = [];
  if (tags.includes('fii_risk_off')) notes.push('fii_risk_off active: widen downside tail');
  if (tags.some((t) => ['fomc_week', 'boj_week', 'budget_window'].includes(t)))
    notes.push('event week active: widen both tails');
  return notes;
}
