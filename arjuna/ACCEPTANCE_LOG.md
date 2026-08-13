# ACCEPTANCE_LOG.md — spec Part 9 criteria, PH1–PH3
## PASS = self-verified in this sprint (evidence cited). PENDING-LIVE = needs real market days; owner verification step given.

Test evidence: `npm test` → 12 files, 68 tests, all passing (vitest run,
13 Aug 2026). CI checks: `npm run check:wall`, `npm run check:dashboard` both
passing. Build: `npm run build` clean under strict TypeScript.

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
| Do NOT begin PH4 | PASS | No §2.7 portfolio schema, no transactions/positions/decision_records tables, no sizing/risk-gauntlet execution wiring. |
