// Weekly synthesis (spec §7.3) — Sun 20:00 IST. Trigger scorecard, global
// transmission, policy map, MANDATORY contrarian paragraph, F-A forecast
// with BSS line, deep-dive suggestion, journal stats. On the first Sunday
// of a quarter: calibration report + "Where we were most wrong" +
// rejection review + per-strategy gate status (spec §7.3 quarterly, §12).
import { query } from '../db.js';
import { getInstrumentMemos } from '../memoService.js';
import { latestQuote } from '../ingest/marketData.js';
import { activeRegimeTags } from '../intelligence/regimeService.js';
import { formatLatestFaForecast, createWeeklyNiftyForecast } from '../intelligence/forecasts.js';
import { istDayLabel, istDate } from '../util/time.js';
import { num } from '../util/text.js';
import { aggregateBss, bssGrade, MIN_N_FOR_GRADE } from '../deterministic/bss.js';
import { summarizeRejectionReview } from '../intelligence/rejectionReview.js';
import { computeAllGateStatuses } from '../intelligence/gateStatus.js';

export function isFirstSundayOfQuarter(date = new Date()): boolean {
  const d = new Date(date);
  const month = d.getUTCMonth(); // 0-indexed
  if (![0, 3, 6, 9].includes(month)) return false;
  return d.getUTCDate() <= 7;
}

async function buildQuarterlySection(): Promise<string[]> {
  const lines: string[] = ['', '📊 QUARTERLY SYNTHESIS'];

  // Calibration report — per-class BSS with n, per spec §4.4
  const byClass = await query<{ strategy_id: string | null; brier: string; reference_brier: string }>(
    `SELECT strategy_id, brier, reference_brier FROM forecasts WHERE resolved=true AND brier IS NOT NULL AND reference_brier IS NOT NULL`
  );
  const grouped = new Map<string, Array<{ brier: number; reference_brier: number }>>();
  for (const r of byClass.rows) {
    const key = r.strategy_id ?? 'F-A_market';
    const list = grouped.get(key) ?? [];
    list.push({ brier: Number(r.brier), reference_brier: Number(r.reference_brier) });
    grouped.set(key, list);
  }
  lines.push('Calibration by class:');
  for (const [cls, scored] of grouped) {
    const bss = aggregateBss(scored);
    lines.push(`  ${cls}: ${bssGrade(bss, scored.length)}${bss !== null ? ` (BSS ${bss.toFixed(2)})` : ''}`);
    if (bss !== null && scored.length >= MIN_N_FOR_GRADE && bss <= 0) {
      lines.push(`  → ${cls} auto-downgraded to informational (no sizing influence) until it recovers (spec §4.4).`);
    }
  }
  if (grouped.size === 0) lines.push('  no resolved forecasts with scoring yet');

  // "Where we were most wrong" — worst-scored resolved forecasts
  const worst = await query<{ question: string; brier: string; outcome: string }>(
    `SELECT question, brier, outcome FROM forecasts WHERE resolved=true AND brier IS NOT NULL ORDER BY brier DESC LIMIT 3`
  );
  lines.push('Where we were most wrong:');
  for (const w of worst.rows) lines.push(`  · ${w.question} (brier ${Number(w.brier).toFixed(2)}, outcome ${w.outcome})`);
  if (!worst.rowCount) lines.push('  no resolved forecasts yet');

  // Rejection review
  const review = await summarizeRejectionReview();
  lines.push(
    `Rejection review (90d counterfactuals): ${review.totalReviewed} reviewed — ${review.wouldHaveWorked} would have worked, ${review.rightlyRejected} rightly rejected.`
  );

  // Per-strategy gate status
  const gates = await computeAllGateStatuses();
  lines.push('Gate status:');
  for (const g of gates) {
    const gateLine = g.gateTowardNext ? (g.gateTowardNext.pass ? 'gate cleared' : `missing: ${g.gateTowardNext.missing.join('; ')}`) : 'no active gate check for this phase';
    lines.push(`  ${g.strategyId}: ${g.phase}${g.demoted ? ' (DEMOTED this quarter)' : ''} — ${gateLine}`);
  }

  return lines;
}

export async function buildWeeklyReport(): Promise<string> {
  const lines: string[] = [`📅 ARJUNA WEEKLY — ${istDayLabel()}`];
  const memos = getInstrumentMemos();

  // Per-memo trigger scorecard from the week's judgments
  for (const m of memos) {
    const js = await query<{ trigger_matched: string; thesis_impact: string; confidence: string }>(
      `SELECT trigger_matched, thesis_impact, confidence FROM judgments
       WHERE memo_symbol=$1 AND created_at > now() - interval '7 days' AND trigger_matched <> 'none'`,
      [m.symbol]
    );
    const byTrigger = new Map<string, string>();
    for (const j of js.rows) {
      const light = j.thesis_impact === 'breaks' ? '🔴' : j.thesis_impact === 'challenges' ? '🟡' : '🟢';
      const prev = byTrigger.get(j.trigger_matched);
      // worst light wins
      if (!prev || light === '🔴' || (light === '🟡' && prev === '🟢')) byTrigger.set(j.trigger_matched, light);
    }
    const scorecard = [...byTrigger.entries()].map(([t, l]) => `${t}${l}`).join(' ') || 'no trigger-relevant items this week';
    const quote = await latestQuote(m.exchange_symbol);
    lines.push(`${m.symbol} (${quote ? num(quote.price, 0) : '(n/a)'}): ${scorecard}`);
  }

  // Global→India transmission paragraph (deterministic summary of the week)
  const regimes = await activeRegimeTags();
  const sp = await latestQuote('^GSPC');
  const brent = await latestQuote('BZ=F');
  lines.push(
    `Transmission: regimes ${regimes.length ? regimes.join(', ') : 'none'} · S&P ${sp ? num(sp.price, 0) : '(n/a)'} · Brent $${brent ? num(brent.price, 1) : '(n/a)'}. FII flow prints and regime tags above are this week's main India channels.`
  );

  // Policy map by policy_channel
  const policy = await query<{ policy_channel: string; n: string }>(
    `SELECT policy_channel, count(*) AS n FROM judgments
     WHERE policy_channel IS NOT NULL AND policy_channel <> 'null' AND created_at > now() - interval '7 days'
     GROUP BY policy_channel ORDER BY n DESC`
  );
  lines.push(
    `Policy map: ${policy.rows.map((p) => `${p.policy_channel}×${p.n}`).join(' · ') || 'no policy-tagged items'}`
  );

  // MANDATORY contrarian paragraph — steelman from each memo's standing section
  lines.push(`⚖️ Contrarian (mandatory):`);
  for (const m of memos) {
    if (m.contrarian) lines.push(`${m.symbol}: ${m.contrarian.split('\n').join(' ').slice(0, 400)}`);
    else lines.push(`${m.symbol}: (memo has no standing contrarian paragraph — fix the memo)`);
  }

  // F-A forecast: create next week's, then show it with calibration line
  await createWeeklyNiftyForecast();
  lines.push(await formatLatestFaForecast());

  // Suggested deep-dive: the memo trigger with most 🟡/🔴 this week
  const risky = await query<{ memo_symbol: string; trigger_matched: string; n: string }>(
    `SELECT memo_symbol, trigger_matched, count(*) AS n FROM judgments
     WHERE thesis_impact IN ('challenges','breaks') AND created_at > now() - interval '7 days' AND trigger_matched <> 'none'
     GROUP BY memo_symbol, trigger_matched ORDER BY n DESC LIMIT 1`
  );
  lines.push(
    risky.rows[0]
      ? `Deep-dive suggestion: ${risky.rows[0].memo_symbol} ${risky.rows[0].trigger_matched} (${risky.rows[0].n} challenging items)`
      : `Deep-dive suggestion: none forced this week — pick a memo claim and re-verify it.`
  );

  // Journal stats
  const stats = await query<{ kind: string; n: string }>(
    `SELECT kind, count(*) AS n FROM journal WHERE sent_at > now() - interval '7 days' GROUP BY kind ORDER BY n DESC`
  );
  lines.push(`Journal: ${stats.rows.map((s) => `${s.kind}×${s.n}`).join(' · ') || 'quiet week'}`);

  if (isFirstSundayOfQuarter(new Date(istDate()))) {
    lines.push(...(await buildQuarterlySection()));
  }

  return lines.join('\n');
}
