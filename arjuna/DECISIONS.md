# DECISIONS.md — builder's choices with rationale
## ARJUNA sprint PH1→PH3-code · Aug 2026 · spec v3.2

Each entry: what was decided, and why, in one or two lines.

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
