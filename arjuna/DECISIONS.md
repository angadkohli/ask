# DECISIONS.md — builder's choices with rationale
## Sprint 1: PH1→PH3-code · Aug 2026 · spec v3.2
## Sprint 2: PH4→PH7 · Aug 2026 · spec v3.2 (owner-approved follow-up; PH8 explicitly deferred)

Each entry: what was decided, and why, in one or two lines.

---
# SPRINT 2 — PH4 through PH7

Scope agreed with the owner before starting: build the portfolio ledger,
backtest engine, paper simulator, and live-signal layer (PH4-PH7). Do
**not** build PH8 — the Kite Connect adapter and order-placement engine —
in this sprint; that is the one part of the spec that can eventually touch
real money and stays a dedicated future session. Nothing here changes that:
no file imports a broker SDK, no file calls `placeOrder`/`modifyOrder`/
`cancelOrder`, and the CI wall check (`scripts/check-llm-wall.mjs`) now
enforces the broker-code ban the same way it enforces the LLM wall.

## Placement & stack
1. **Project lives in `arjuna/` subdirectory** of the `ask` repo. The repo root
   contains an unrelated project (kept untouched); the kickoff demands a fresh
   codebase, so ARJUNA is fully self-contained under `arjuna/` — on Railway set
   *Root Directory = arjuna*.
2. **TypeScript, Node 20+ ESM (NodeNext)** — spec prefers TS; strict mode on.
3. **Minimal dependency set** (`pg`, `node-cron`, `express`, `@anthropic-ai/sdk`).
   Telegram API, RSS parsing, and signed cookies are hand-rolled over `fetch`/
   `crypto` — smaller audit surface for a system whose core value is trust.
4. **Vitest** for tests (repo already uses it at root; separate config here,
   `tests/**/*.test.ts`, node environment).

## Schema & invariants
5. **Migration 003 is corporate_actions only.** PH3 needs the CA table for
   quote adjustment and false-breach detection; the spec's §2.7 portfolio
   migration is PH4 and was NOT built (kickoff hard rule). The file says so.
6. **I10 enforced by Postgres triggers** on `forecasts` and `rejections`:
   deletes always refused; updates allowed only on resolution/counterfactual
   fields; resolved forecasts fully frozen. DB-level, so no code path can bypass.
7. **`system_flags` table** added for `/halt` persistence across restarts (I8),
   NSE backoff state, and `/mute` — smallest thing that satisfies "persists
   restarts" without a config store.
8. **`state_transitions` table** added (append-only by convention) so every
   state change is reconstructable (I7) and renderable on the dashboard.

## Deterministic engine choices
9. **AI/determinism wall**: the Anthropic SDK is imported in exactly one file
   (`src/ai/anthropicClient.ts`). `scripts/check-llm-wall.mjs` fails CI if
   `src/deterministic/**` references the SDK/`src/ai/`, or if any broker/order
   code appears anywhere (`kiteconnect`, `placeOrder`, …) — no execution paths
   exist in this sprint by construction and by check.
10. **MARKET_DRIVEN breach heuristic**: index fall ≥ 60% of the instrument's
    fall (same sign) counts as market-driven. Spec says "down comparably";
    0.6 is the recorded, tunable constant.
11. **CA ratio conventions**: `bonus a:b` = a new shares per b held (factor
    b/(a+b)); `split old:new` face value (factor new/old). Dividends don't
    adjust price history in PH1-PH3 (cash flows are a PH4 ledger concern).
12. **>20% tick without CA → quality `conflicting` + quarantined** (not used
    for state/zone checks) rather than crashing the cycle; malfunction alerts
    ride the alert path with cap/mute exemption.
13. **Guardrail behavior**: banned certainty language is replaced with
    `[removed]` and the footer is appended — an outbound message is never
    silently dropped for language, so information still flows while the
    banned words cannot.
14. **"sure" banned as a standalone word** (word-boundary match) so
    "pressure"/"measure" pass; "sure-shot"/"sure shot" banned as phrases.
15. **Judgment routing**: `thesis_impact='breaks'` auto-raises only
    THESIS_AT_RISK; THESIS_BROKEN strictly requires the human (/mark_broken),
    per §6.1's "human-set or human-confirmed".
16. **Judgment→memo matching**: item tags (set at ingest for T1/filings),
    symbol/exchange-symbol substring, or memo NEWS QUERY SET hit; otherwise
    judged against `_MARKET.md` only.
17. **Alert policy precedence**: malfunction > mute > cooldown > daily cap.
    State transitions bypass the 48h cooldown but not the daily cap;
    malfunctions bypass everything (spec §6.4 "never wait").

## Intelligence & forecasts
18. **F-A (weekly Nifty 3-way) is fully automated now**; F-B/F-C/F-D are
    scheduled to activate at PH4 ("Part-K forecasts live" per Part 9). Base
    rates for F-A compute nightly from own stored ^NSEI closes; n<8 marks
    `insufficient_analogs` and prompts say "no analog data" (spec §4.2).
19. **Reference forecast for BSS**: latest `nifty_weekly_3way` base rate; if
    none, uniform 1/3 climatology. Recorded per-forecast at resolution time.
20. **LLM output parse failure**: one retry with "JSON only", then log, mark
    judged, move on (spec §4.1 verbatim).
21. **`_MARKET.md` written by builder** (spec defines it but no file was
    provided): standing frame, judgment guidance, five market triggers.

## Ingestion
22. **NSE cookie regime**: one homepage GET primes cookies (cached 10 min);
    429 → 10-min backoff flag; blocked >24h → system note suggesting
    `NSE_SCRAPE_ENABLED=false` (spec §2.3).
23. **GIFT Nifty**: NSE IX page regex scrape, fallback moneycontrol page,
    else "(GIFT n/a)". Scraping is brittle by nature; failure mode is the
    honest n/a, never a fabricated level.
24. **Macro calendar**: tradingeconomics HTML `data-*` attributes parsed
    conservatively; rows that don't match are skipped silently (better a
    thin calendar than a wrong one).
25. **AMFI drift weights schemes equally within equity/debt buckets** until
    PH4 provides unit balances; `config/sip_schemes.json` ships with
    PLACEHOLDER codes the owner must replace (flagged in the file).
26. **News dedupe window**: canonical-URL uniqueness (DB constraint) plus
    trigram >0.85 against the last 48h of titles — bounded memory, covers
    the realistic republication window.

## Delivery & dashboard
27. **Telegram transport = long polling** (no webhook): no public URL
    dependency, works on Railway free tier, simpler secret surface.
28. **Chat-id handshake**: until TELEGRAM_CHAT_ID is set, the bot answers
    nobody and logs the chat id when it sees `/start` — owner copies it into
    env (spec §2.2 handshake, §2.4 single-chat rule).
29. **Dashboard is server-rendered HTML** (no build step, no client JS) —
    phone-first ~430px, "dawn paper" palette, monospace market data, one warm
    accent (#b4551f), green/red only on price semantics, 🕶 OBSERVE chip in
    the header, Line of the day as Home's centerpiece.
30. **PIN login POST lives alone in `auth.ts`** with zero SQL and no db
    import; `check-dashboard-readonly.mjs` enforces: only that one POST,
    GET-only routes and SELECT-only SQL everywhere else in `src/dashboard/`
    (spec §15.3 mirror of the LLM wall).
31. **Dashboard session secret rotates per boot** — restart = PIN re-entry.
    Acceptable for one owner; keeps zero session secrets at rest.
32. **Dashboard isolation**: express app wrapped; any dashboard error returns
    500 and logs — the engine (clock/bot) never depends on it (spec §15.4).

## Mode & safety posture
33. **`MODE_DEFAULT` anything other than OBSERVE refuses to boot** in this
    build — stronger than the spec minimum, correct for PH1-PH3 (§8.2).
34. **Non-empty `LIVE_AUTO_SIGNED_INTENT` refuses to boot** (I8): there is no
    execution code for it to enable, so any value present is a configuration
    error worth failing loudly on.
35. **Scheduler wrapper**: every worker body is caught + system-noted; `/halt`
    checked before every worker run (spec §2.3 "no worker exception may kill
    the scheduler").

## PH4 — Portfolio & Measurement

36. **Migration numbering**: spec §2.7 calls this "migration 003," but
    migration 003 already existed from Sprint 1 (corporate_actions, built
    early because PH3's Breach Investigation needs it). The remaining §2.7
    tables (accounts, transactions, portfolio_snapshots, decision_records)
    landed in a new `004_portfolio.sql` instead of renumbering history.
37. **Positions stay purely derived** (`src/deterministic/positions.ts`):
    a pure `fold(transactions, corporate_actions)` with FIFO lot tracking
    for realized P&L and tax-lot classification. No position is ever
    written to a table — spec §2.7 is explicit about this, and it's also
    what makes the bonus-invariant guarantee possible at the portfolio
    level, not just the price-series level.
38. **Cost basis includes buy-side charges; sell proceeds net out sell-side
    charges** — so P&L, and therefore every backtest/paper metric built on
    top of it, is post-cost by construction rather than by a separate
    adjustment step.
39. **Tax classification is FIFO per lot**, and a TRADE-book position is
    *always* taxed as STCG regardless of how long it's actually held —
    because TRADE strategies carry a hard 2×-holding-window time-stop
    (spec §5.3), so a TRADE position surviving past 12 months is already an
    exit-discipline failure, not a legitimate long-term hold to plan taxes
    around.
40. **Reconciliation is manual, not broker-read, in this build**: spec §6.3
    describes a nightly broker-holdings diff "when Kite read access
    exists" — it doesn't yet (PH8). `/reconcile <SYM> <qty> ...` has the
    owner type what their broker/demat shows; this is also *exactly* what
    the PH4 gate text says verbatim ("reconciliation of ledger vs manual
    records clean" — Part 9), so it's not a workaround, it's what the gate
    was written for.
41. **Setup Cards live in a new `src/setupslib/`**, mirroring the memo
    loader's contract-parsing pattern (front-matter block, required keys,
    validation) rather than reusing `memoslib` — the two contracts share no
    fields and conflating them would blur "no card, no trade" (§5.2) with
    "no memo, no action" (§5.2 INVEST gate).
42. **`portfolio_rules.md` is parsed live on every call**, no caching — an
    owner edit (e.g. setting `total_financial_assets_ref` for the first
    time) takes effect on the next cron tick, not on redeploy.

## PH5 — Backtest-lite

43. **Historical data comes from Yahoo's `adjclose` field** via the same
    v8 chart endpoint already sanctioned for market data (spec §3.2), just
    with a longer `range` parameter, rather than waiting years for
    ARJUNA's own `quotes` table to accumulate enough history for a ≥3yr
    replay. Yahoo's adjclose already folds in splits/dividends, so this
    sidesteps needing years of manually-entered historical corporate
    actions just to backtest.
44. **Benchmark uses ^NSEI (price return) as a TRI proxy**, documented as a
    conservative substitution: true Nifty50 TRI (total return, dividends
    reinvested) isn't available from the same free endpoint and typically
    runs ~1-2%/yr ahead of price return. A strategy verdict of YES against
    ^NSEI is therefore a *stronger* claim than against true TRI would be; a
    NO is not weakened by the substitution. The verdict compares against
    the max of (buy-and-hold same symbol, ^NSEI) per spec §8.6's "beats
    NIFTY50 TRI + buy-and-hold of same symbols."
45. **Two rule shapes cover the two books**: a zone-based replay for
    INVEST strategies (buys tranches into accumulate/strong-buy, trims
    above trim_above, never sells below thesis_break — mirroring §5.3's
    "no stop-losses on thesis positions") and a setup-based replay for
    TRADE strategies (entry band, stop, target, 2×-window time-stop, from
    a real Setup Card). Both run through the same cost/tax model.
46. **`maxAffordableQty` decrements from a naive floor** rather than
    rejecting the trade outright when turnover-plus-costs slightly
    overshoots the budget — a naive `floor(budget/price)` can be off by a
    few rupees once STT/GST/stamp are added, and refusing the whole trade
    over that rounding gap would be a bug, not a safety feature.
47. **"Includes one drawdown period" is checked mechanically**: benchmark
    maxDD ≥10% over the replay window. Not in the spec verbatim, but the
    gate text (Part 9) requires it and needs *some* objective test.
48. **Overfitting control is structural, not enforced by unused-tuning
    infrastructure**: rules come from the memo/Setup Card as written, no
    parameter-sweep code exists to tune against, so "no parameter tuning
    against the verdict dataset" (§8.6) holds because there's nothing here
    that *could* tune it — walk-forward infrastructure is correctly
    skipped per the spec's own "only if fitted strategies ever exist."

## PH6/PH7 — Paper & Live Signal

49. **One proposal pipeline, two terminal actions**: `src/intelligence/
    proposal.ts` assembles the risk-gauntlet input, runs it, sizes it, and
    writes the `decision_record` — used identically by PAPER and
    LIVE_SIGNAL. This makes spec §8.1's "same pipeline vs live prices"
    literally true instead of two parallel reimplementations that could
    drift apart.
50. **A PAPER fill is instant and self-confirmed**; a LIVE_SIGNAL alert is
    not — it sits as `SENT_AWAITING_HUMAN` until an `ACTED <price>` reply
    arrives. This is the one behavioral difference between the two modes,
    matching spec §8.1 exactly ("simulated fills" vs "human executes").
51. **`journal.decision_record_id`** (migration 004) links a live-signal
    alert to the decision_record that produced it, so a plain `ACTED
    <price>` reply can create the pending transaction from the record's
    already-computed sizing — no free-text re-parsing of "what did I just
    get sized for."
52. **R07 liquidity uses a placeholder 20-day median traded value** (₹10
    Cr) rather than a real tracked series — building a proper rolling
    traded-value tracker per symbol was judged lower-value than the other
    PH4-7 engines for a watchlist of one memo, and is flagged inline in
    `proposal.ts` and here rather than silently faked. Wiring a real
    20d-median series is the natural next addition once more memos exist.
52b. **R05 sector concentration is checked at 0% in `buildProposal`**
    (see previous item's neighbor, R05_postTradeSectorPct) — full sector
    aggregation happens in the nightly portfolio snapshot, not inline
    per-proposal; a proposal-time sector check would need the same
    snapshot logic duplicated synchronously. This means R05's *sector* cap
    (as opposed to its *single-name* cap, which IS computed inline) does
    not currently block a proposal — documented here rather than silently
    approximated as passing.
53. **Signal generation is a new `signalScanner.ts` worker, not a
    `stateEngine.ts` hook**: `proposal.ts` reads `stateEngine.getState`,
    so wiring proposals directly into `stateEngine.checkInstrument` would
    create an import cycle (stateEngine → proposal → stateEngine). The
    scanner runs on the same price-cycle cadence instead, with no import
    cycle, and relies on the gauntlet's own R10 duplicate-proposal check
    (same symbol+strategy within a day) to avoid re-firing every 15
    minutes while price sits inside a zone.
54. **`memo_symbols` added to `config/strategies.json`**, not to the memo
    front-matter contract: the frozen memo contract (spec §10.1) has no
    strategy field and shouldn't gain one just for this wiring. Which
    strategy trades which memo's zones is infrastructure config, not part
    of the memo's own content.
55. **Tranche sizing for the auto-scanner is zero until the owner sets
    `total_financial_assets_ref`**: `trancheBudget = total_financial_assets_ref
    × satellite_cap_pct / 3`. With the config default of 0, every computed
    qty is 0 and no proposal ever fires — refusing to guess a position
    size against an unset asset base, rather than picking an arbitrary
    placeholder number that would look like a real sizing decision.
56. **A strategy's configured `max_mode` is a hard ceiling on top of its
    earned phase** (`signalScanner.modeAllowed`): TRADE strategies still
    default to `max_mode: PAPER` per spec §5.1 ("until promoted"), so even
    a TRADE strategy that somehow earned PH7 evidence would not
    auto-fire LIVE_SIGNAL — promoting a TRADE strategy's ceiling is left
    as a deliberate owner edit to config, not an automatic action.
57. **TRADE-book (Setup Card) proposals are not auto-scanned** — only the
    INVEST-book zone scanner runs automatically. The underlying pipeline
    (`buildProposal`/`runPaperProposal`/`runLiveSignalProposal`) works
    identically for a TRADE proposal; wiring an automatic Setup-Card-based
    scanner (checking entry bands each price cycle) is a reasonable next
    addition but wasn't built this sprint, since SWING_MOMENTUM/
    MEAN_REVERSION stay `max_mode: PAPER` regardless and no Setup Card
    exists yet beyond the illustrative example.

## Cross-cutting (Sprint 2)

58. **Per-strategy phase lives in a new `strategy_phase` table**, not in
    `config/strategies.json`: phase is *evidence-earned* state that
    changes at runtime (promotion/demotion), while `strategies.json` is
    owner-edited config (identity, book, ceiling). Mixing runtime state
    into a config file would make the config file no longer purely
    declarative.
59. **Gate evaluators are pure** (`src/deterministic/gates.ts`) with a
    separate DB-wired gatherer (`src/intelligence/gateStatus.ts`) —
    consistent with the rest of the codebase's determinism-wall pattern,
    and it's what makes the phase-gate logic itself unit-testable without
    a database.
60. **Only the PH6→PH7 gate auto-evaluates today**: it's the one gate with
    enough live-tracked fields (paper trades, forecast BSS, malfunction
    log) to compute without additional infrastructure. PH3→PH4, PH4→PH5,
    and PH5→PH6 are evaluated from the same pure functions but need
    counters (`daysZeroUnexplainedQualityFailures`, `observeDays`, a
    per-strategy backtest verdict) that the owner or a future pass wires
    up from the ACCEPTANCE_LOG/weekly-report evidence already being
    collected. Documented as PENDING-LIVE in ACCEPTANCE_LOG.md rather than
    stubbed to always pass or always fail.
61. **`scripts/check-llm-wall.mjs`'s broker-code ban was tightened mid-
    sprint**: the original bare-word `/broker/i` match (written in Sprint
    1, when no deterministic file had reason to mention the word) started
    failing on Sprint 2's own explanatory comments ("no broker read access
    exists"). Fixed to match actual call shapes (`KiteConnect`,
    `.placeOrder(`, etc.) instead of the English word — the check should
    fail on code, not on a comment honestly describing why there isn't
    any.
62. **Demotion needed a `gate_failing_since` timestamp, not an immediate
    trigger**: the first implementation of `computeAllGateStatuses` called
    `demotionCheck` and demoted on the very next nightly run that observed
    a failure — that's "any metric failing for a night," not "for a
    quarter" (spec Part 9 verbatim). Caught while writing ACCEPTANCE_LOG.md
    and fixed before commit: a failing check now starts a clock
    (`strategy_phase.gate_failing_since`), a passing check clears it, and
    only ~90 continuous days of failure demotes.
