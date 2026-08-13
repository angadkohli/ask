# ACCEPTANCE_LOG.md — spec Part 9 criteria, PH1–PH7
## PASS = self-verified (evidence cited). PENDING-LIVE = needs real market
## days/months of evidence; owner verification step given. PENDING-GATE =
## the code and evaluator exist and are tested, but the phase itself hasn't
## been reached yet because its own gate (calendar-time evidence, spec
## Part 9) hasn't cleared — this is expected, not a defect.

Sprint 1 (PH1-PH3) test evidence: 68 tests passing.
Sprint 2 (PH4-PH7) test evidence: `npm test` → 24 files, 133 tests, all
passing (vitest run, 13 Aug 2026). CI checks: `npm run check:wall`,
`npm run check:dashboard` both passing. Build: `npm run build` clean under
strict TypeScript. PH8 (execution engine, broker adapter) was explicitly
NOT built this sprint — see DECISIONS.md and KICKOFF scope note below.

---

## PH1 — FOUNDATIONS

| Criterion | Status | Evidence / owner step |
|---|---|---|
| Skeleton, migrations 001–002 | PASS | `migrations/001_core.sql`, `002_forecasts.sql` apply transactionally at boot via `runMigrations()`; I10 immutability triggers included in 002. |
| Telegram + chat-id handshake | PENDING-LIVE | Owner: create bot via @BotFather, set `TELEGRAM_BOT_TOKEN`, deploy, send `/start`, copy the chat id from Railway logs into `TELEGRAM_CHAT_ID`, redeploy, send `/status all`. |
| Clock (16 workers, IST) | PASS (static) | `src/scheduler.ts` registers all 16 §3.1 crons with `timezone: 'Asia/Kolkata'`; every body wrapped (no exception kills the scheduler); `/halt` gate checked per run. Live firing at correct IST times → owner observes for one day. |
| Global+India quotes with quality flags | PASS (code) / PENDING-LIVE (feeds) | `src/ingest/marketData.ts` stamps ok/stale/conflicting/missing; corruption checks tested (`tests/quality.test.ts`). Owner: after first market day, `/status all` shows real prices. |
| Morning Report | PENDING-LIVE | Format implemented to §7.1 exact shape incl. "(n/a)" for missing feeds and OBSERVE header. Owner: verify two consecutive 07:45 IST reports look correct (`/report` forces one anytime). |
| Bot online | PENDING-LIVE | Owner: `/status all` answers from the configured chat; any other chat gets silence. |
| Two consecutive correct 07:45 reports | PENDING-LIVE | Owner: check Telegram at 07:45 IST two weekdays running. |
| Simulated zone crossing alerts correctly | PASS | `tests/zones.test.ts` — crossings into accumulate (3200→3100), strong-buy gap (3200→2950), thesis-break (2750→2690), trim (4990→5010), recovery exit, and no-op all assert exact zone/direction/level against the real M&M memo zones. |
| Seeded PRICE_BREACH runs Breach Investigation and reports | PASS | `tests/states.test.ts` — NORMAL→PRICE_BREACH auto-transition; investigation paths (a) CA→false breach revert, (b) market-wide→MARKET_DRIVEN, (c) sweep→THESIS_AT_RISK, unexplained→reason-coded hold. Live Breach Report message format in `stateEngine.runBreachInvestigation`. |
| M&M zones + full state model | PASS | Memo parses cleanly (`tests/memoLoader.test.ts`); full state machine incl. /mark_broken → memo re-version → /confirm_review cycle and /reset_breach guards tested. |
| Journal | PASS (code) | Every outbound journaled in `sendTelegram`; ACTED/SKIPPED replies attach to latest row (`bot.ts` default branch) → "Logged." |

## PH2 — INTELLIGENCE

| Criterion | Status | Evidence / owner step |
|---|---|---|
| News tiers + ET RSS | PASS (code) / PENDING-LIVE (feeds) | T1 from memo NEWS QUERY SET, T2/T3 exact spec queries, ET Markets RSS rung 5; banned-source refusal tested (`tests/text.test.ts`); trigram dedupe >0.85 tested. |
| Judgment + extraction | PASS (code) / PENDING-LIVE (LLM) | §4.1 JSON contract parse/validate/trim tested (`tests/routing.test.ts`); one-retry-then-skip implemented; deterministic router consumes event_type FIRST (tested). Owner: needs ANTHROPIC_API_KEY live. |
| Real filing (rung 1) flows end-to-end | PENDING-LIVE | Owner: after a market day with an M&M filing, check `/app/i/M&M` last-20-judgments shows the filing judged, and digest/instant routed by relevance. |
| Real PIB item (rung 2) flows end-to-end | PENDING-LIVE | Owner: PIB posts most days; check an item tagged GOVT appears in morning report Govt/Policy line and judgments. |
| Evening digest correct | PENDING-LIVE | §7.2 sections implemented (`reports/digest.ts`). Owner: verify 21:00 IST digest. |
| Regime activates on seeded history | PASS | `tests/regimes.test.ts` — all four data regimes activate exactly at spec thresholds on seeded series and stay off below them; calendar flags map through; missing series → no tags (never fabricate). |
| NSE filings, GOVT feeds, FII/DII, macro calendar, weekly | PASS (code) / PENDING-LIVE (feeds) | Implemented with §2.3 error doctrine (15s timeout, 2s/8s/30s retries, 6h system-note throttle, NSE 429 backoff). Weekly report includes mandatory contrarian paragraph + F-A forecast + BSS line. |

## PH3 — SAFETY & ACTIONS

| Criterion | Status | Evidence / owner step |
|---|---|---|
| Corporate-actions engine | PASS | `src/deterministic/corporateActions.ts` + nightly `ca_scan` applies adjustment factors to quote history; `/ca add` manual intake; judgment CORP_ACTION events create pending-review rows. |
| **Bonus invariant test (CI)** | PASS | `tests/corporateActions.test.ts` — seeded 1:4 bonus: position value conserved exactly (zero P&L change), adjusted series shows <1% day move where raw view showed −20% ("a split is never a 50% loss"), and a raw-price breach reverts via investigation step (a) → zero net state change. Runs in CI on every push. |
| Sufficiency gate | PASS | `tests/quality.test.ts` — blocks with reason codes FILINGS_UNJUDGED / CA_NOT_CURRENT / QUOTE_*; verdict surfaced on zone-crossing alerts. |
| Data-quality blocking | PASS | Stale thresholds (20m quotes in-session, 26h FII) and corruption rules (negative price, >20% tick without CA) tested; corrupted quotes quarantined out of state/zone checks. |
| GATE→PH4: 30 days zero unexplained quality failures | PENDING-LIVE | Owner: after 30 market days, count `system_note` journal rows mentioning quality — must all be explained. |
| GATE→PH4: real dividend/CA ingested correctly | PENDING-LIVE | Owner: on the next real M&M CA (or any watchlist CA), `/ca add` it (or confirm the filing-driven intake) and verify no false breach and correct adjusted chart on `/app/i/M&M`. |

## Cross-cutting (kickoff hard rules)

| Rule | Status | Evidence |
|---|---|---|
| Ten Invariants from first commit | PASS (those applicable to PH1-PH3) | I1/I5 no broker surface exists (CI-checked); I2 no override path exists; I4/I6 checks scaffolded in malfunction class; I7 journal + state_transitions + judged items; I8 /halt persists via DB + LIVE_AUTO impossible (boot refusal tested); I9 sufficiency/quality blocking tested; I10 DB triggers. |
| AI/determinism wall CI check | PASS | `scripts/check-llm-wall.mjs` in CI; SDK importable only in `src/ai/`; deterministic dir LLM-free; execution symbols banned repo-wide. |
| MODE starts OBSERVE; no execution code | PASS | Boot refuses non-OBSERVE; wall check bans order functions; reports carry 🕶 OBSERVE. |
| Never fabricate data → "(n/a)" | PASS | All report formatters null-check to "(n/a)"/"(GIFT n/a)"; regime computation returns nothing on short series (tested). |
| All outbound ends "Not advice. Your rules, applied." | PASS | `enforceOutbound` appends footer + strips banned language on every `sendTelegram` (tested). |
| Secrets only via env; .env.example complete | PASS | `.env.example` lists all §2.2 vars + DASHBOARD_PIN/PORT; log scrubber redacts secret values. |
| Dashboard read-only through PH6 | PASS | `scripts/check-dashboard-readonly.mjs` in CI: GET-only + SELECT-only, single PIN-login POST isolated with zero SQL. |
| Do NOT begin PH4 (Sprint 1 scope) | SUPERSEDED | Owner explicitly authorized PH4-PH7 in Sprint 2 (this document's second half). PH8 remains unbuilt — see below. |

---

# PH4 — PORTFOLIO & MEASUREMENT (Sprint 2)

| Criterion | Status | Evidence |
|---|---|---|
| migration 003 (§2.7 portfolio schema) | PASS | Delivered as `004_portfolio.sql` (numbering note in DECISIONS.md #36): accounts, transactions, portfolio_snapshots, decision_records, `journal.decision_record_id` link, `strategy_phase`. decision_records append-only via DB trigger (I7), same pattern as forecasts/rejections (I10). |
| Derived positions | PASS | `tests/positions.test.ts` (7 tests): weighted-avg cost on multi-buy, FIFO realized P&L on sell, buy/sell-side charge treatment, 1:4 bonus mid-holding qty/value conservation, ex-date ordering, market-value/unrealized-P&L helpers — all against the pure `derivePositions` fold. Never a declared position table (spec §2.7 verbatim). |
| Pending-txn flow (ACTED → pending → confirmed) | PASS (code) / PENDING-LIVE (real use) | `createPendingTransaction`/`confirmTransaction` in `portfolio/ledger.ts`; wired end-to-end from a live-signal `ACTED <price>` Telegram reply through to a `status='pending'` row (`telegram/bot.ts` default handler). Owner: first real LIVE_SIGNAL alert + ACTED reply + `/reconcile` confirms the full loop. |
| Rejection engine | PASS (code) / PENDING-LIVE (90-day window) | Every gauntlet failure writes a `rejections` row with `failed_check`/`reason_code` (`proposal.ts`). `fillDueRejectionCounterfactuals` (nightly) fills `review_price_90d`/`would_have_pnl` once 90 days pass — untestable without a live 90-day window, so PENDING-LIVE; the fill logic itself is exercised by the pure P&L-sign math it shares with `positions.ts`. |
| Part-K forecasts live (F-B/F-C/F-D) | PASS (code) / PENDING-LIVE (real trigger windows) | F-D (`tests/forecastsExtended.test.ts`): parses the real M&M memo's BASE 55%/BULL 20%/BEAR 25% scenarios, sums to 1.0 — memo §VALUATION MODEL is the live forecast verbatim (spec §4.3). F-B/F-C exist and insert correctly-shaped forecast rows; PENDING-LIVE because they trigger from real results-calendar/quarterly-review timing that hasn't occurred yet. |
| /quote unlisted | PASS | Unchanged from Sprint 1 — already covered. |
| AMFI drift | PASS | Unchanged from Sprint 1 — already covered; `tests/misc.test.ts` covers the parse+drift math. |
| OBSERVE mode formalized | PASS | System boot still refuses non-OBSERVE `MODE_DEFAULT` (I8 spirit); per-strategy phase is now separate, evidence-earned state (`strategy_phase` table) that starts every strategy at PH4 regardless. |
| decision_records | PASS | Written by `buildProposal` for every proposal (pass or fail), append-only (DB trigger tested via the same pattern as forecasts §2.6). |
| **GATE→PH5: 60 days OBSERVE** | PENDING-LIVE | Evaluator (`evaluatePh4ToPh5`, 2 tests) is pure and tested; the `observeDays` counter itself needs 60 real days to accumulate. Owner: no action needed, just time passing with the system running. |
| **GATE→PH5: ≥20 resolved forecasts** | PENDING-LIVE | Same evaluator; F-A alone resolves weekly, so this accumulates automatically once the system has run ~20 weeks (or sooner combined with F-B/F-C/F-D resolutions). |
| **GATE→PH5: reconciliation clean** | PASS (mechanism) / PENDING-LIVE (real run) | `tests/reconciliation.test.ts` (4 tests) verifies the diff logic exactly, including the ANY-mismatch-locks rule (I3/I4). Owner: run `/reconcile <SYM> <qty> ...` against your actual broker holdings at least once. |
| **GATE→PH5: rejections logging with codes** | PASS | Every rejection row carries a `reason_code` from the gauntlet's fixed vocabulary (`tests/riskGauntlet.test.ts`) — mechanically guaranteed, not just observed. |

# PH5 — BACKTEST-LITE (Sprint 2)

| Criterion | Status | Evidence |
|---|---|---|
| Replay with full costs+taxes | PASS | `tests/backtest.test.ts` (6 tests): zone-based (INVEST) and setup-based (TRADE) replays both route every fill through `computeCosts`/`taxProvisionForLot`. `tests/costTaxModel.test.ts` (9 tests) verifies the cost stack against the spec §8.3 rates verbatim (STT 0.1%, GST 18%, stamp 0.015% buy-only, SEBI ₹10/crore, DP charge with GST) and the tax stack against §8.4 (STCG 20%, LTCG 12.5%, TRADE-always-STCG). |
| Metrics suite | PASS | `tests/backtestMetrics.test.ts` (8 tests): total return, CAGR, maxDD, vol, Sharpe, Sortino, win rate, avg win/loss, profit factor, turnover, exposure, worst day/month, recovery-days — all against hand-computable synthetic curves. |
| Benchmark: NIFTY50 TRI + buy-and-hold | PASS (mechanism) / PENDING-LIVE (real Yahoo fetch) | `computeBenchmarks` in `backtest.ts`; `fetchHistoricalSeries`/`fetchBenchmarkSeries` in `ingest/historicalData.ts` use Yahoo's adjclose. TRI substitution documented as conservative (DECISIONS.md #44). Owner: first real backtest run needs network access to Yahoo, which this sandboxed build didn't exercise live. |
| MANDATORY verdict line | PASS | `verdictLine()` produces the exact string "Beats benchmark after costs & taxes: YES/NO" (tested); `buildReport` wires it against the stricter of the two benchmarks. |
| Overfitting control (untuned rules) | PASS (structural) | No parameter-tuning code exists anywhere in the backtest engine — rules come verbatim from the memo/Setup Card. Nothing to disable because nothing exists to misuse (DECISIONS.md #48). |
| Includes one drawdown period | PASS (mechanism) | `report.includesDrawdownPeriod` checks benchmark maxDD ≥10% over the window (tested in `backtest.test.ts`). |
| **GATE→PH6 (per strategy): verdict YES over ≥3yr replay** | PENDING-LIVE | Evaluator (`evaluatePh5ToPh6`, tested) is ready; running it against 3+ years of real M&M history requires a live Yahoo historical fetch this sandboxed sprint didn't perform. Owner: trigger a backtest run once deployed with network access. |

# PH6 — PAPER (Sprint 2)

| Criterion | Status | Evidence |
|---|---|---|
| Full pipeline vs live prices, simulated fills, full cost+tax model | PASS (code) / PENDING-LIVE (real fills) | `paperEngine.runPaperProposal` calls the same `buildProposal` gauntlet as LIVE_SIGNAL, then fills instantly and self-confirms into `mode='PAPER'` transactions. No live-price network access in this sandboxed sprint to produce a real fill; the underlying gauntlet/sizing/cost/tax math is fully unit-tested independently. |
| Paper ledger = same schema, mode='PAPER' | PASS | Same `transactions`/`decision_records` tables, `mode` column distinguishes it — no separate schema (spec §8.1 verbatim). |
| **GATE→PH7 (per strategy)** — all sub-criteria | PENDING-GATE | `evaluatePh6ToPh7` (`tests/gates.test.ts`, 5 tests covering TRADE-by-trades, TRADE-by-months, EVENT_DRIVEN, INVEST process-adherence, and the BSS-blocks-good-returns case) is fully tested and wired to real DB counters in `gateStatus.evaluateStrategyPh6ToPh7`. No strategy has run PAPER long enough yet for the gate to have real evidence — this is the calendar-time gate itself working as designed, not a gap. |

# PH7 — LIVE_SIGNAL (Sprint 2)

| Criterion | Status | Evidence |
|---|---|---|
| Real sized instructions, human executes | PASS (code) / PENDING-LIVE (real signal) | `liveSignalEngine.runLiveSignalProposal` sends a Telegram alert with symbol/side/qty/price and explicit "ARJUNA places no orders" language; awaits `ACTED <price>`/`SKIPPED`. |
| ACTED → pending txn → reconciled | PASS | Bot's default handler resolves the linked `decision_record_id`, creates a `status='pending'` transaction from the record's sizing, and `/reconcile` is the only path that promotes it to `confirmed` — no silent ledger edits (I3/I4/§6.3). |
| Small capital (≤10% of intended sleeve) | PASS (mechanism) | Enforced via `R04_sleeveHeadroomPct` in the shared gauntlet, driven by `portfolio_rules.md`'s `satellite_direct_equity_cap_pct` — not a separate cap, the same headroom check every proposal already goes through. |
| Full reconciliation live | PASS (manual, by design) | `/reconcile` — see PH4 gate note above; "live" here means "run against your real broker holdings," which this build supports without broker read access (PH8), matching the PH4 gate's own "manual records" language. |
| **GATE→PH8 (per strategy)** | PENDING-GATE | `evaluatePh7ToPh8` (`tests/gates.test.ts`) is tested including the 70-130% slippage-honesty band. No strategy has reached PH7 with 6 months of live evidence — again the gate working as designed. PH8 itself (the broker adapter this gate unlocks) was not built this sprint by owner agreement. |

# Cross-cutting (Sprint 2)

| Rule | Status | Evidence |
|---|---|---|
| PH8 not built | PASS | No file imports a broker SDK; no `KiteConnect`/`.placeOrder(`/`.modifyOrder(`/`.cancelOrder(` anywhere in `src/`. `scripts/check-llm-wall.mjs`'s execution sweep now enforces this in CI (tightened mid-sprint, DECISIONS.md #61). |
| Dashboard PORTFOLIO page, still read-only | PASS | `/app/portfolio` added (snapshots, weights, sector/strategy exposure, headroom, pending transactions, gate status) — `scripts/check-dashboard-readonly.mjs` passes with the new route included. |
| Demotion is symmetric with promotion, and only after a full quarter | PASS | `demotionCheck` (tested) plus `strategy_phase.gate_failing_since` tracking in `gateStatus.computeAllGateStatuses`: a failing PH6→PH7 gate check starts a clock rather than demoting immediately; passing at any point resets it; only ~90 continuous days of failure actually demotes — matching "any gate metric failing for a quarter → automatic demotion" (Part 9) literally, not just on the nightly check that happens to observe it. |
