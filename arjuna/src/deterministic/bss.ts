// Calibration math (spec §4.4): Brier and Brier Skill Score. Pure.
export interface ScenarioProb {
  label: string;
  p: number;
}

/** brier = Σ(p_i − o_i)² / 2 over the scenario vector (multi-class, halved). */
export function brierScore(scenarios: ScenarioProb[], outcomeLabel: string): number {
  let sum = 0;
  for (const s of scenarios) {
    const o = s.label === outcomeLabel ? 1 : 0;
    sum += (s.p - o) ** 2;
  }
  return sum / 2;
}

/** Validate a scenario set: probs in [0,1], sum ≈ 1.0 (±0.001). */
export function validScenarios(scenarios: ScenarioProb[]): boolean {
  if (scenarios.length < 2) return false;
  if (scenarios.some((s) => s.p < 0 || s.p > 1 || Number.isNaN(s.p))) return false;
  const sum = scenarios.reduce((a, s) => a + s.p, 0);
  return Math.abs(sum - 1) <= 0.001;
}

export interface ResolvedForecast {
  brier: number;
  reference_brier: number;
}

/** Aggregate BSS = 1 − mean(brier)/mean(reference_brier). */
export function aggregateBss(resolved: ResolvedForecast[]): number | null {
  if (resolved.length === 0) return null;
  const mb = resolved.reduce((a, r) => a + r.brier, 0) / resolved.length;
  const mr = resolved.reduce((a, r) => a + r.reference_brier, 0) / resolved.length;
  if (mr === 0) return null;
  return 1 - mb / mr;
}

export const MIN_N_FOR_GRADE = 30;

export function bssGrade(bss: number | null, n: number): string {
  if (bss === null || n < MIN_N_FOR_GRADE) return `insufficient sample (n=${n})`;
  if (bss > 0.15) return 'strong';
  if (bss > 0.05) return 'good';
  if (bss > 0) return 'marginal';
  return 'no-skill';
}

/** Calibration line for message format §4.3. */
export function calibrationLine(resolved: ResolvedForecast[]): string {
  const n = resolved.length;
  const bss = aggregateBss(resolved);
  if (bss === null || n < MIN_N_FOR_GRADE) return `Calibration: insufficient sample (n=${n})`;
  return `Calibration: BSS ${bss.toFixed(2)} over ${n} resolved (${bssGrade(bss, n)})`;
}
