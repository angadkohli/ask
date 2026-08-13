// Dashboard router (spec Part 15) — STRICTLY READ-ONLY. Only GET routes and
// only SELECT queries may appear in this file; scripts/check-dashboard-
// readonly.mjs fails CI otherwise (mirror of the LLM wall check).
import { Router } from 'express';
import { query } from '../db.js';
import { requireAuth, mountAuth } from './auth.js';
import { getInstrumentMemos } from '../memoService.js';
import { nearestZone } from '../deterministic/zones.js';
import { aggregateBss, bssGrade } from '../deterministic/bss.js';
import { env } from '../env.js';
import { page, statChip, svgPriceChart, esc } from './render.js';
import { num, pct } from '../util/text.js';

export const dashboardRouter = Router();
mountAuth(dashboardRouter);

dashboardRouter.get('/app', async (req, res) => {
  if (!requireAuth(req, res)) return;
  const memos = getInstrumentMemos();
  const cards: string[] = [];
  for (const m of memos) {
    const r = await query<{ price: string; change_pct: string | null }>(
      `SELECT price, change_pct FROM quotes WHERE symbol=$1 AND quality_flag='ok' AND price IS NOT NULL ORDER BY captured_at DESC LIMIT 1`,
      [m.exchange_symbol]
    );
    const st = await query<{ state: string; substate: string | null }>(
      `SELECT state, substate FROM instrument_state WHERE symbol=$1`,
      [m.symbol]
    );
    const state = st.rows[0]?.state ?? 'NORMAL';
    const price = r.rows[0] ? Number(r.rows[0].price) : null;
    const chg = r.rows[0]?.change_pct === null || !r.rows[0] ? null : Number(r.rows[0].change_pct);
    const nz = price !== null ? nearestZone(price, m.zones) : null;
    cards.push(`<a class="card" href="/app/i/${encodeURIComponent(m.symbol)}">
      <div class="row"><span class="sym">${esc(m.symbol)}</span>${statChip(state)}</div>
      <div class="px mono">${price !== null ? num(price, 2) : '(n/a)'} <span class="${chg !== null && chg < 0 ? 'dn' : 'up'}">${chg !== null ? pct(chg) : ''}</span></div>
      ${nz ? `<div class="zone mono">${Math.abs(nz.distPct).toFixed(1)}% ${nz.distPct >= 0 ? 'above' : 'below'} ${nz.zone}</div>` : ''}
    </a>`);
  }
  const regimes = await query<{ tag: string }>(`SELECT tag FROM regime_tags WHERE active=true ORDER BY tag`);
  const morning = await query<{ content: string; sent_at: Date }>(
    `SELECT content, sent_at FROM journal WHERE kind IN ('morning_report','morning_report_manual') ORDER BY sent_at DESC LIMIT 1`
  );
  const lineOfDay = morning.rows[0]?.content.match(/Line of the day: (.*)/)?.[1] ?? 'No report yet.';
  res.send(
    page('ARJUNA', 'home', `
    <section class="lineofday"><span class="lod-label">Line of the day</span><p>${esc(lineOfDay)}</p></section>
    <section class="regimes">${regimes.rows.length ? regimes.rows.map((r) => `<span class="regime">${esc(r.tag)}</span>`).join('') : '<span class="regime none">no active regimes</span>'}</section>
    <section class="cards">${cards.join('') || '<p class="empty">No memos loaded.</p>'}</section>
    <section class="report"><h2>Morning report</h2><pre class="mono">${esc(morning.rows[0]?.content ?? '(no report yet)')}</pre></section>
  `, env.MODE_DEFAULT)
  );
});

dashboardRouter.get('/app/i/:sym', async (req, res) => {
  if (!requireAuth(req, res)) return;
  const memo = getInstrumentMemos().find((m) => m.symbol === req.params.sym);
  if (!memo) {
    res.status(404).send(page('ARJUNA', 'home', '<p class="empty">No memo on file.</p>', env.MODE_DEFAULT));
    return;
  }
  const series = await query<{ day: string; px: string }>(
    `SELECT captured_at::date::text AS day, (price*adj_factor)::text AS px
     FROM quotes WHERE symbol=$1 AND quality_flag='ok' AND price IS NOT NULL
     ORDER BY captured_at ASC LIMIT 500`,
    [memo.exchange_symbol]
  );
  const points = series.rows.map((r) => ({ day: r.day, price: Number(r.px) }));
  const transitions = await query<{ from_state: string; to_state: string; reason_code: string; ts: Date }>(
    `SELECT from_state, to_state, reason_code, ts FROM state_transitions WHERE symbol=$1 ORDER BY ts DESC LIMIT 20`,
    [memo.symbol]
  );
  const judgments = await query<{ one_line: string; relevance: string; thesis_impact: string; trigger_matched: string; created_at: Date; event: { source_rung?: number } }>(
    `SELECT one_line, relevance, thesis_impact, trigger_matched, created_at, event FROM judgments WHERE memo_symbol=$1 ORDER BY created_at DESC LIMIT 20`,
    [memo.symbol]
  );
  const weekJ = await query<{ trigger_matched: string; thesis_impact: string }>(
    `SELECT trigger_matched, thesis_impact FROM judgments
     WHERE memo_symbol=$1 AND created_at > now() - interval '7 days' AND trigger_matched <> 'none'`,
    [memo.symbol]
  );
  const lights = new Map<string, string>();
  for (const j of weekJ.rows) {
    const l = j.thesis_impact === 'breaks' ? '🔴' : j.thesis_impact === 'challenges' ? '🟡' : '🟢';
    const prev = lights.get(j.trigger_matched);
    if (!prev || l === '🔴' || (l === '🟡' && prev === '🟢')) lights.set(j.trigger_matched, l);
  }
  const evidence = memo.body.match(/#+\s*\d*\.?\s*EVIDENCE LOG[^\n]*\n([\s\S]*?)(?=\n#+\s|\s*$)/i)?.[1] ?? '';
  res.send(
    page(`${memo.symbol} · ARJUNA`, 'instrument', `
    <h1 class="sym-h">${esc(memo.symbol)} <span class="ver">memo v${esc(memo.version)}</span></h1>
    ${svgPriceChart(points, memo.zones)}
    <section><h2>Trigger scorecard (7d)</h2>
      <p class="mono">${[...lights.entries()].map(([t, l]) => `${esc(t)} ${l}`).join(' · ') || 'no trigger-relevant judgments this week'}</p></section>
    <section><h2>State history</h2>
      <ul class="list mono">${transitions.rows.map((t) => `<li>${t.ts.toISOString().slice(0, 16)} ${esc(t.from_state)}→${esc(t.to_state)} <span class="dim">${esc(t.reason_code)}</span></li>`).join('') || '<li>NORMAL since inception</li>'}</ul></section>
    <section><h2>Last 20 judgments</h2>
      <ul class="list">${judgments.rows.map((j) => `<li><span class="mono dim">r${j.event?.source_rung ?? '?'} ${esc(j.relevance)}/${esc(j.thesis_impact)}</span> ${esc(j.one_line)}</li>`).join('') || '<li>none yet</li>'}</ul></section>
    <section><h2>Evidence log</h2><pre class="mono">${esc(evidence.trim())}</pre></section>
  `, env.MODE_DEFAULT)
  );
});

dashboardRouter.get('/app/forecasts', async (req, res) => {
  if (!requireAuth(req, res)) return;
  const open = await query<{ question: string; resolve_by: Date; scenarios: { scenarios?: Array<{ label: string; p: number }> } }>(
    `SELECT question, resolve_by, scenarios FROM forecasts WHERE resolved=false ORDER BY resolve_by LIMIT 20`
  );
  const resolved = await query<{ question: string; outcome: string; brier: string; reference_brier: string }>(
    `SELECT question, outcome, brier, reference_brier FROM forecasts WHERE resolved=true ORDER BY resolve_by DESC LIMIT 50`
  );
  const scored = resolved.rows
    .filter((r) => r.brier !== null && r.reference_brier !== null)
    .map((r) => ({ brier: Number(r.brier), reference_brier: Number(r.reference_brier) }));
  const bss = aggregateBss(scored);
  res.send(
    page('Forecasts · ARJUNA', 'forecasts', `
    <h1>Forecasts</h1>
    <section class="scoreboard mono">BSS ${bss === null ? '—' : bss.toFixed(2)} · n=${scored.length} · ${esc(bssGrade(bss, scored.length))}</section>
    <section><h2>Open</h2><ul class="list">${open.rows.map((f) => `<li>${esc(f.question)}<br><span class="mono dim">${(f.scenarios?.scenarios ?? []).map((s) => `${esc(s.label)} ${(s.p * 100).toFixed(0)}%`).join(' | ')} · resolves ${f.resolve_by.toISOString().slice(0, 10)}</span></li>`).join('') || '<li>none open</li>'}</ul></section>
    <section><h2>Resolved</h2><ul class="list">${resolved.rows.map((f) => `<li>${esc(f.question)}<br><span class="mono dim">outcome ${esc(f.outcome ?? '—')} · brier ${Number(f.brier).toFixed(3)}</span></li>`).join('') || '<li>none resolved</li>'}</ul></section>
  `, env.MODE_DEFAULT)
  );
});

dashboardRouter.get('/app/journal', async (req, res) => {
  if (!requireAuth(req, res)) return;
  const rows = await query<{ kind: string; memo_symbol: string | null; content: string; sent_at: Date; human_response: string | null }>(
    `SELECT kind, memo_symbol, content, sent_at, human_response FROM journal ORDER BY sent_at DESC LIMIT 100`
  );
  const rejections = await query<{ symbol: string; reason_code: string; ts: Date; would_have_pnl: string | null }>(
    `SELECT symbol, reason_code, ts, would_have_pnl FROM rejections ORDER BY ts DESC LIMIT 50`
  );
  res.send(
    page('Journal · ARJUNA', 'journal', `
    <h1>Journal</h1>
    <ul class="list">${rows.rows.map((r) => `<li><span class="mono dim">${r.sent_at.toISOString().slice(0, 16)} ${esc(r.kind)}${r.memo_symbol ? ' ' + esc(r.memo_symbol) : ''}${r.human_response ? ' · ' + esc(r.human_response) : ''}</span><br>${esc(r.content.split('\n')[0].slice(0, 160))}</li>`).join('') || '<li>empty</li>'}</ul>
    <section><h2>Rejection log</h2>
    <ul class="list mono">${rejections.rows.map((r) => `<li>${r.ts.toISOString().slice(0, 10)} ${esc(r.symbol)} ${esc(r.reason_code)}${r.would_have_pnl !== null ? ` · 90d counterfactual ₹${esc(String(r.would_have_pnl))}` : ''}</li>`).join('') || '<li>none — rejections begin with the PH4 gauntlet</li>'}</ul></section>
  `, env.MODE_DEFAULT)
  );
});

dashboardRouter.get('/app/portfolio', async (req, res) => {
  if (!requireAuth(req, res)) return;
  const snap = await query<{
    snap_date: string;
    nav: string;
    weights: Record<string, number>;
    sector_exposure: Record<string, number>;
    strategy_exposure: Record<string, number>;
    realized_pnl: string;
    unrealized_pnl: string;
    headroom: Record<string, number>;
  }>(
    `SELECT snap_date::text, nav, weights, sector_exposure, strategy_exposure, realized_pnl, unrealized_pnl, headroom
     FROM portfolio_snapshots ORDER BY snap_date DESC LIMIT 1`
  );
  const s = snap.rows[0];
  const history = await query<{ snap_date: string; nav: string }>(
    `SELECT snap_date::text, nav FROM portfolio_snapshots ORDER BY snap_date DESC LIMIT 30`
  );
  const pending = await query<{ symbol: string; side: string; qty: string; price: string; created_at: Date }>(
    `SELECT symbol, side, qty, price, created_at FROM transactions WHERE status='pending' ORDER BY created_at DESC LIMIT 20`
  );
  const gates = await query<{ strategy_id: string; phase: string; note: string | null; promoted_at: Date }>(
    `SELECT strategy_id, phase, note, promoted_at FROM strategy_phase ORDER BY strategy_id`
  );
  res.send(
    page('Portfolio · ARJUNA', 'portfolio', `
    <h1>Portfolio</h1>
    ${s
      ? `<section class="scoreboard mono">NAV ₹${esc(num(Number(s.nav)))} (${esc(s.snap_date)})<br>
         Realized P&L ₹${esc(num(Number(s.realized_pnl)))} · Unrealized ₹${esc(num(Number(s.unrealized_pnl)))}</section>
      <section><h2>Weights</h2><ul class="list mono">${Object.entries(s.weights ?? {}).map(([sym, w]) => `<li>${esc(sym)}: ${(w as number).toFixed(1)}%</li>`).join('') || '<li>no positions</li>'}</ul></section>
      <section><h2>Sector exposure</h2><ul class="list mono">${Object.entries(s.sector_exposure ?? {}).map(([sec, w]) => `<li>${esc(sec)}: ${(w as number).toFixed(1)}%</li>`).join('') || '<li>none</li>'}</ul></section>
      <section><h2>Strategy exposure</h2><ul class="list mono">${Object.entries(s.strategy_exposure ?? {}).map(([st, w]) => `<li>${esc(st)}: ${(w as number).toFixed(1)}%</li>`).join('') || '<li>none</li>'}</ul></section>
      <section><h2>Headroom vs portfolio_rules.md</h2><ul class="list mono">${Object.entries(s.headroom ?? {}).map(([k, v]) => `<li>${esc(k)}: ${(v as number).toFixed(1)}%</li>`).join('') || '<li>none</li>'}</ul></section>`
      : `<p class="empty">No snapshot yet — the nightly snapshot worker writes the first one after any confirmed transaction exists.</p>`}
    <section><h2>NAV history (30d)</h2><ul class="list mono">${history.rows.map((h) => `<li>${esc(h.snap_date)}: ₹${esc(num(Number(h.nav)))}</li>`).join('') || '<li>none</li>'}</ul></section>
    <section><h2>Pending transactions</h2><ul class="list mono">${pending.rows.map((p) => `<li>${p.created_at.toISOString().slice(0, 16)} ${esc(p.side)} ${esc(String(p.qty))} ${esc(p.symbol)} @ ${esc(String(p.price))}</li>`).join('') || '<li>none — /reconcile confirms pending fills</li>'}</ul></section>
    <section><h2>Strategy phase / gate status</h2><ul class="list mono">${gates.rows.map((g) => `<li>${esc(g.strategy_id)}: ${esc(g.phase)}${g.note ? ' — ' + esc(g.note) : ''}</li>`).join('') || '<li>all strategies start at PH4</li>'}</ul></section>
  `, env.MODE_DEFAULT)
  );
});
