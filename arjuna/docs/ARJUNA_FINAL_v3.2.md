# ARJUNA — FINAL CONSOLIDATED SPECIFICATION v3.2
## Single source of truth. Supersedes v2.1, v3.0, v3.1 and all prior drafts.
## Owner: Angad | Aug 2026 | SPEC IS FROZEN — next reviewer is running code.
### Workflow: approval-gated. Build ONE step, show acceptance evidence, WAIT.

---

# PART 1 — PHILOSOPHY & INVARIANTS

1.1 ARJUNA is an intelligence + decision-support system that can grow,
through evidence gates, into a personal investment and swing-trading
system. It estimates in probabilities; it never claims prediction.
Its three edges: know earlier · judge against written theses/setups ·
enforce pre-committed rules. "Do nothing" is a first-class, measured
outcome.

1.2 THE TEN INVARIANTS (non-negotiable, enforced in code):
I1  The LLM never touches the broker or authoritative portfolio state.
I2  Hard risk limits cannot be overridden by the LLM or by any prompt.
I3  Broker/account state is authoritative for live holdings; the ledger
    is authoritative for history and attribution.
I4  UNRECONCILED state locks all live execution instantly.
I5  Every live order passes deterministic validation; none originate
    from free text.
I6  Idempotency: the same signal cannot produce duplicate execution.
I7  Audit is append-only; every decision and order is reconstructable.
I8  LIVE_AUTO is disabled by default; enabling needs met gates + signed
    env intent + per-session unlock; /halt kill switch persists restarts.
I9  Stale, conflicting or INSUFFICIENT data blocks action (reason-coded).
I10 Forecasts and rejections are immutable once written.

1.3 AI/DETERMINISM WALL (architectural, not documentary):
- LLM MAY: interpret news/filings, extract structured events, compare
  evidence to thesis/setup, generate hypotheses and probability
  assessments, draft research, explain signals, write forecast rationale.
- LLM MAY NOT (pure tested functions only): exposure/cash/P&L math,
  position sizing, risk checks, order validation, duplicate detection,
  reconciliation, corporate-action adjustment, config changes.
- Enforcement: /src/deterministic/** cannot import the LLM client; CI
  grep-check fails the build on violation.
- Canonical flow (the only flow): MarketData → DeterministicCalc → AI
  Interpretation → Structured Proposal(JSON) → Risk Engine → Sizing →
  Mode Gate → {Observe|Paper ledger|Human approval|Execution}.
  MarketData → LLM → Broker is impossible by construction.

1.4 LANGUAGE GUARDRAIL: banned in all outputs: "guaranteed", "sure",
"sure-shot", "definitely will", "target hit certain". Point predictions
without distributions are banned. Every outbound ends: "Not advice.
Your rules, applied."

1.5 SILENCE: max 3 instant alerts/day; overflow → evening digest.
The most valuable daily sentence is usually "Do nothing."

---

# PART 2 — INFRASTRUCTURE

2.1 Stack: Node.js 20+ (TypeScript preferred) on Railway · Postgres
(Neon) · Anthropic API claude-sonnet-4-6 (temperature 0 for judgments)
· Telegram Bot API · node-cron, TZ=Asia/Kolkata.

2.2 Environment (.env.example must list): DATABASE_URL,
ANTHROPIC_API_KEY, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, MODE_DEFAULT
=OBSERVE, ALERT_DAILY_CAP=3, NSE_SCRAPE_ENABLED=true,
LIVE_AUTO_SIGNED_INTENT= (empty = impossible).

2.3 Error doctrine: all external calls timeout 15s, retry x3 (2s/8s/30s);
final failure → one system note per source per 6h; no worker exception
may kill the scheduler; NSE 429 → 10-min backoff, >24h blocked →
suggest disabling scraper.

2.4 Security: secrets only in Railway env; bot answers only
TELEGRAM_CHAT_ID; logs contain no secrets; monthly journal CSV export
sent to Telegram (self-custody); Neon backups on.

2.5 Core schema (migration 001):
```sql
CREATE TABLE quotes(id BIGSERIAL PRIMARY KEY, symbol TEXT, price NUMERIC,
 change_pct NUMERIC, captured_at TIMESTAMPTZ DEFAULT now(),
 session_tag TEXT, adj_factor NUMERIC DEFAULT 1,
 quality_flag TEXT DEFAULT 'ok');            -- ok|stale|conflicting|missing
CREATE INDEX ON quotes(symbol, captured_at DESC);
CREATE TABLE items(id BIGSERIAL PRIMARY KEY, source_rung SMALLINT,
 source_name TEXT, url TEXT UNIQUE, title TEXT, body_excerpt TEXT,
 tags TEXT[], published_at TIMESTAMPTZ, ingested_at TIMESTAMPTZ
 DEFAULT now(), judged BOOLEAN DEFAULT false);
CREATE TABLE judgments(id BIGSERIAL PRIMARY KEY, item_id BIGINT
 REFERENCES items(id), memo_symbol TEXT, relevance TEXT,
 trigger_matched TEXT, thesis_impact TEXT, one_line TEXT,
 suggested_action TEXT, confidence TEXT, policy_channel TEXT,
 event JSONB, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE journal(id BIGSERIAL PRIMARY KEY, kind TEXT,
 memo_symbol TEXT, content TEXT, price_at_alert NUMERIC,
 sent_at TIMESTAMPTZ DEFAULT now(), human_response TEXT,
 responded_at TIMESTAMPTZ);
CREATE TABLE fii_dii(trade_date DATE PRIMARY KEY, fii_net_cr NUMERIC,
 dii_net_cr NUMERIC);
CREATE TABLE events_calendar(id BIGSERIAL PRIMARY KEY,
 event_at TIMESTAMPTZ, name TEXT, importance SMALLINT, region TEXT,
 source TEXT);
CREATE TABLE regime_tags(tag TEXT PRIMARY KEY, active BOOLEAN,
 activated_at TIMESTAMPTZ, note TEXT);
CREATE TABLE instrument_state(symbol TEXT PRIMARY KEY,
 state TEXT DEFAULT 'NORMAL',   -- NORMAL|PRICE_BREACH|THESIS_AT_RISK|
                                -- THESIS_BROKEN|UNRECONCILED
 substate TEXT,                 -- e.g. MARKET_DRIVEN
 last_alert_at TIMESTAMPTZ, memo_version TEXT);
```

2.6 Forecast & measurement schema (migration 002):
```sql
CREATE TABLE forecasts(id BIGSERIAL PRIMARY KEY, memo_symbol TEXT,
 strategy_id TEXT, regime_set TEXT[], memo_version TEXT,
 question TEXT NOT NULL, scenarios JSONB NOT NULL,  -- probs sum 1.0
 market_implied JSONB, edge_note TEXT, basis TEXT[],
 created_at TIMESTAMPTZ DEFAULT now(), resolve_by TIMESTAMPTZ NOT NULL,
 resolved BOOLEAN DEFAULT false, outcome TEXT, brier NUMERIC,
 reference_brier NUMERIC);      -- base-rate forecast's brier for BSS
-- DB trigger: deny UPDATE on resolved rows except outcome/brier fields.
CREATE TABLE base_rates(id BIGSERIAL PRIMARY KEY, pattern TEXT,
 horizon_days INT, sample_n INT, outcome_stats JSONB,
 last_computed TIMESTAMPTZ);
CREATE TABLE rejections(id BIGSERIAL PRIMARY KEY, ts TIMESTAMPTZ
 DEFAULT now(), symbol TEXT, strategy_id TEXT, proposal_json JSONB,
 failed_check TEXT, reason_code TEXT, price_at_rejection NUMERIC,
 review_price_90d NUMERIC, would_have_pnl NUMERIC);
```

2.7 Portfolio schema (migration 003 — built at Phase 4):
```sql
CREATE TABLE accounts(id TEXT PRIMARY KEY, broker TEXT, label TEXT);
CREATE TABLE transactions(txn_id BIGSERIAL PRIMARY KEY, account_id TEXT,
 symbol TEXT, side TEXT, qty NUMERIC, price NUMERIC, order_id TEXT,
 fill_id TEXT, trade_date DATE, settle_date DATE, broker TEXT,
 brokerage NUMERIC, stt NUMERIC, exch_charges NUMERIC, gst NUMERIC,
 stamp NUMERIC, sebi_fee NUMERIC, dp_charge NUMERIC, slippage NUMERIC,
 tax_provision NUMERIC,          -- STCG/LTCG accrual (see 8.4)
 strategy_id TEXT, forecast_id BIGINT, memo_version TEXT, mode TEXT,
 status TEXT DEFAULT 'confirmed',-- pending|confirmed (ACTED = pending)
 created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE corporate_actions(id BIGSERIAL PRIMARY KEY, symbol TEXT,
 ca_type TEXT, ratio TEXT, ex_date DATE, details JSONB,
 applied BOOLEAN DEFAULT false);
CREATE TABLE portfolio_snapshots(snap_date DATE, account_id TEXT,
 nav NUMERIC, weights JSONB, sector_exposure JSONB,
 strategy_exposure JSONB, realized_pnl NUMERIC, unrealized_pnl NUMERIC,
 headroom JSONB, PRIMARY KEY(snap_date, account_id));
CREATE TABLE decision_records(id BIGSERIAL PRIMARY KEY,
 ts TIMESTAMPTZ DEFAULT now(), proposal_json JSONB, data_snapshot_ids
 JSONB, memo_version TEXT, regimes TEXT[], strategy_id TEXT,
 forecast_id BIGINT, risk_results JSONB, sizing_trace JSONB, mode TEXT,
 approval TEXT, order_id TEXT, outcome_ref TEXT); -- append-only
```
Positions are DERIVED: fold(confirmed transactions, corporate_actions).
Never declared, never edited directly.

---

# PART 3 — THE CLOCK & INGESTION

3.1 Cron matrix (IST):
| Cron | Worker | Purpose |
|---|---|---|
| 30 1 * * 2-6 | us_close | US close set |
| 40 5 * * 1-5 | asia_open | Nikkei/KOSPI |
| 40 6 * * 1-5 | asia_open2 | HSI/Shanghai/STI + GIFT Nifty |
| 45 7 * * 1-5 | morning_report | §7.1 |
| 8 9 * * 1-5 | preopen | NSE pre-open; gap note if |gap|>0.7% |
| */15 9-15 * * 1-5 | prices | quotes + zone/state checks (09:15-15:30 guard) |
| */30 9-16 * * 1-5 | nse_filings | filings per memo symbol |
| 0 */2 * * * | news_rss | 3-tier news |
| 0 8,14,20 * * * | govt_feeds | PIB/RBI/SEBI |
| 45 17 * * 1-5 | fii_dii | provisional flows |
| 0 7,18 * * * | macro | FX/cmdty/yields + regime recompute |
| 0 19 * * 1-5 | us_open | US open pulse |
| 0 21 * * * | digest | §7.2 |
| 0 20 * * 0 | weekly | §7.3 |
| 0 23 * * * | amfi + resolve | NAVs, drift; resolve due forecasts |
| 0 2 * * * | base_rates + ca_scan | recompute analogs; corporate actions |
| 0 9 1 * * | monthly | SIP/step-up line + journal stats |

3.2 Market data (Yahoo v8 chart API,
`https://query1.finance.yahoo.com/v8/finance/chart/<SYM>?interval=1d&range=1d`):
US ^GSPC ^IXIC ^DJI ^TNX ^VIX DX-Y.NYB · Asia ^N225 ^KS11 ^HSI
000001.SS ^STI · EU ^FTSE ^GDAXI ^STOXX50E · Cmdty/FX BZ=F GC=F INR=X
JPY=X BTC-USD · India ^NSEI ^NSEBANK ^CNXAUTO + memo symbols (M&M.NS).
GIFT Nifty: NSE IX scrape; fallback business page; final "(GIFT n/a)".
NEVER fabricate a missing datapoint.

3.3 NSE filings: `https://www.nseindia.com/api/corporate-announcements?
index=equities&symbol=<SYM>` with cookie-priming GET + realistic headers.
Highest-value feed; filings precede news.

3.4 News:
- Google News RSS `https://news.google.com/rss/search?q=<Q>&hl=en-IN&gl=IN&ceid=IN:en`
  T1: each memo's NEWS QUERY SET · T2: "Sensex Nifty","FII selling
  India","SEBI circular","RBI" · T3: "Fed impact India","China stimulus
  India","crude oil India economy","yen carry trade","US tariff India".
- Direct publisher feeds (rung 5): ET_MARKETS_RSS =
  economictimes.indiatimes.com/markets/stocks/rssfeeds/2146842.cms ·
  optional later PL_RESEARCH_RSS (rung 6).
- BANNED sources: tip sites, "sure shot" advisories, technical-astrology
  blogs, SEBI-unregistered advisories; loader refuses such URLs.
- Dedupe: canonical URL, then title trigram similarity > 0.85.

3.5 Govt/regulatory: PIB all-ministries RSS
(`pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Regid=3`) filtered to Finance,
Commerce, Heavy Industries, Road Transport, Power, Corporate Affairs
(tag GOVT) · RBI `rbi.org.in/pressreleases_rss.xml` + MPC calendar ·
SEBI press listing scrape · Budget/GST window: ±14 days raises
fiscal-item sensitivity.

3.6 FII/DII: NSE fiidiiTradeReact API (cookie regime), fallback
moneycontrol scrape. Macro calendar: tradingeconomics scrape,
US/IN/CN/JP/EU/GB importance≥2, 7-day window, nightly.

3.7 AMFI: `amfiindia.com/spages/NAVAll.txt`, parse the 5 SIP scheme
codes (config), compute 80/20 drift ±5% band.

3.8 Regime computation: oil_shock Brent 5s>+5% · yen_carry_stress
USDJPY 5s<−2% · fii_risk_off 5d net<−₹15,000 Cr · us_yield_pressure
^TNX 5s>+25bp · fomc_week/boj_week/budget_window from calendar.
Documented distribution shifts: fii_risk_off widens downside tail;
event weeks widen both tails.

3.9 DATA QUALITY & SUFFICIENCY:
Every datapoint carries source, rung, fetched_at, as_of, quality_flag.
Staleness: quotes 20m in-session; FII 26h; filings 2h on market days.
SUFFICIENCY (pre-trade gate): before any TRADE-book entry, symbol's
last-24h filings queue fully judged AND corporate-action state current;
else flag INSUFFICIENT → block (I9). Conflicting sources → prefer
higher rung, note in morning report.

---

# PART 4 — INTELLIGENCE (judgment · extraction · forecasting)

4.1 Judgment call (per item): model claude-sonnet-4-6, temp 0,
max_tokens 400. System prompt = matched memo(s)/Setup Card +
portfolio_rules.md + active regimes + next-48h events + OUTPUT CONTRACT.
JSON contract:
```json
{"relevance":"high|medium|low|noise","trigger_matched":"...|none",
 "thesis_impact":"confirms|challenges|breaks|neutral",
 "one_line":"<=30 words","suggested_action":"none|watch|review_entry_
 zones|review_thesis","confidence":"low|medium|high",
 "policy_channel":"tax|tariff|subsidy|regulation|capex|null",
 "event":{"entity":"","event_type":"CAPEX|ORDER_WIN|RESULT|GUIDANCE|
 REGULATION|MGMT_CHANGE|CORP_ACTION|LITIGATION|MACRO|RATING|
 STAKE_CHANGE|OTHER","amount":null,"currency":null,"direction":null,
 "already_anticipated":false,"source_rung":0}}
```
Deterministic router consumes event.event_type FIRST: CORP_ACTION →
corporate-actions intake; RESULT/REGULATION → event-risk calendar.
Items with no memo match are judged against /memos/_MARKET.md only.
Parse failure → one retry "JSON only" → log, mark judged, move on.
Routing: noise/low → journal · medium → digest · high → instant ·
'breaks' → instant + state machinery (Part 6).

4.2 Base rates are COMPUTED ONLY (nightly from own tables): pattern,
horizon, sample_n, outcome_stats {median, p25, p75, hit_rate}. Prompt
clause: "If base_rates lacks this pattern say 'no analog data'; never
estimate historical statistics." n<8 → widen distributions, mark
'insufficient_analogs'.

4.3 FORECASTS: every forecast = scenario distribution + resolve date;
unresolvable questions cannot be stored. Standing forecasts:
F-A weekly Nifty 3-way {up>1%, ±1%, down>1%} (calibration trainer) ·
F-B per results event T-7: 5-bucket post-results move + margin binary ·
F-C quarterly per-trigger probabilities · F-D annual per-memo scenario
distribution (memo §SCENARIOS becomes live forecast).
Format in messages:
```
📐 FORECAST — <question> (resolves <date>)
Scenarios: <label p% | ...>   Basis: <cited>
Market seems to price: <line|n/c>   Our edge: <line|"no edge">
Calibration: BSS <x.xx> over <n> resolved (<grade>)
```
"No edge" forecasts may not carry action suggestions.

4.4 CALIBRATION — Brier Skill Score (replaces raw-Brier thresholds):
brier = Σ(p_i−o_i)²/2. reference_brier = same question scored with
base-rate/climatology probabilities. BSS = 1 − brier/reference_brier
(aggregated over resolved set). Grades: BSS>0.15 strong · 0.05-0.15
good · 0-0.05 marginal · ≤0 no-skill. Minimum n=30 resolved before any
grade is stated; below that print "insufficient sample (n=X)".
Calibration curves by probability bucket = diagnostic display only.
Per-class BSS ≤ 0 for a quarter → that forecast class auto-downgrades
to informational (no sizing influence) until it recovers.
Quarterly synthesis must include "Where we were most wrong".

---

# PART 5 — STRATEGY LAYER

5.1 Registry (config): strategy_id, name, book {INVEST|TRADE},
horizon_floor (≥7 days — sub-week is out of scope in every mode),
max_mode, rules_ref. Seed: LT_VALUE, QUALITY_COMPOUNDER, EVENT_DRIVEN,
SPECIAL_SITUATION (INVEST) · SWING_MOMENTUM, MEAN_REVERSION (TRADE,
max_mode=PAPER until promoted).

5.2 TWO GATES, no duplication:
- INVEST → MEMO GATE: full thesis memo (Part 10 contract). No memo,
  no action — the only permitted output is "no thesis on file".
- TRADE → SETUP CARD (one page, /setups/<id>.md): setup_type, symbol,
  entry zone, stop, target, risk_reward (must be ≥2), invalidation
  condition, holding window, liquidity check result, event-calendar
  clearance, strategy_id, created/expiry dates. No card, no trade.

5.3 EXIT DISCIPLINE:
- TRADE book: every position carries stop, target, and TIME-STOP —
  auto-flag for close review at 2× intended holding window.
- INVEST book: exits governed solely by memo trim-zones and thesis
  states; no stop-losses on thesis positions (volatility ≠ falsification).

5.4 Attribution: every signal, forecast, rejection, transaction and
decision_record carries strategy_id (+ regime_set, memo_version/setup
id). The measurement layer must be able to answer: which strategy makes
money, in which regime, and which rejections were wrong.

---

# PART 6 — STATES, PORTFOLIO, RISK & DECISION

6.1 INSTRUMENT STATES (price ≠ thesis):
NORMAL → PRICE_BREACH → THESIS_AT_RISK → THESIS_BROKEN (+UNRECONCILED)
- PRICE_BREACH (auto: adjusted price < thesis_break_below): buys
  suspend; Breach Investigation runs within one cycle: (a) corporate-
  action check — if CA explains it, adjust, revert, log "false breach";
  (b) market-wide check — index down comparably → substate
  MARKET_DRIVEN; (c) 14-day judgment sweep vs each thesis claim.
  Breach Report → Telegram.
- THESIS_AT_RISK (auto: sweep finds high-confidence 'challenges' OR any
  trigger 🔴): buys stay suspended; enhanced review; featured in weekly.
- THESIS_BROKEN (human-set /mark_broken or human-confirmed 'breaks'):
  no accumulation until memo version increments + /confirm_review.
- MARKET_DRIVEN breaches with intact triggers: human /reset_breach
  <SYM> <reason> allowed. All transitions journaled with reason codes.

6.2 CORPORATE ACTIONS ENGINE: sources = NSE/BSE announcements +
manual /ca add. Types: split, bonus, dividend, rights, merger,
demerger, spinoff, symbol change. Effects: adjustment factors on quote
history; qty/avg-cost transforms on positions; base rates use adjusted
series only. CI INVARIANT TEST: seeded 1:4 bonus ⇒ zero P&L change,
zero state change. "A split is never a 50% loss."

6.3 RECONCILIATION (I3/I4): when Kite read access exists, nightly diff
broker holdings vs derived positions. ANY mismatch → instrument (or
account) state UNRECONCILED → all live execution locked instantly →
alert with diff table → human resolves via explicit correcting entries
(/reconcile commands). The system NEVER trades to fix a difference and
NEVER silently edits the ledger. ACTED notes create status='pending'
transactions; only confirmation/reconciliation promotes them.

6.4 MALFUNCTION vs DEGRADATION (two response classes):
- MALFUNCTION (same-cycle EXECUTION_LOCK + instant alert): duplicate
  order detected · reconciliation mismatch · corrupted/impossible data
  (negative price, >20% tick without CA) · broker/API failure ·
  order-state anomaly · feed failure at decision time.
  EXECUTION_LOCK persists until human /unlock with note.
- DEGRADATION (periodic): performance decay handled by quarterly
  demotion review (Part 9). Never wait a quarter for a malfunction.

6.5 RISK+DECISION GAUNTLET (one deterministic pass; every rejection
logged with reason code):
R01 instrument state NORMAL (AT_RISK needs explicit human override)
R02 strategy enabled for current mode
R03 data quality ok AND sufficiency ok (3.9)
R04 sleeve headroom (portfolio_rules caps) — headroom printed on alert
R05 concentration: post-trade single-name and sector weight caps
R06 max-loss budget: TRADE book qty×stop-distance ≤ 0.5% NAV/trade;
    INVEST book follows tranche rules
R07 LIQUIDITY (traded value, not volume): order value ≤ 5% of 20-day
    median traded value AND symbol 20-day median traded value ≥ ₹5 Cr
    AND observed spread ≤ 0.5% (else skip)
R08 event risk: no TRADE entries within 2 sessions of known binary
    events unless strategy=EVENT_DRIVEN
R09 regime veto list per strategy (config)
R10 duplicate/conflicting open proposal check (idempotency key)
R11 daily loss circuit: day P&L ≤ −2% NAV → no new entries today
R12 drawdown governor: NAV DD >10% from peak → TRADE book disabled
    pending human /reenable with note
SIZING (deterministic caps dominate): size = min(zone/tranche rule,
R06 risk-budget size, R05 cap, R07 cap) × conviction multiplier
{0.75 | 1.0 | 1.25} — multiplier >1 only if strategy's forecast class
BSS grade ≥ good AND mode ≥ LIVE_SIGNAL.

6.6 REJECTION ENGINE: every gauntlet failure and every human SKIP →
rejections row. 90-day job fills counterfactual price/would-have P&L.
Quarterly report: "rejected-but-would-have-worked" vs "rightly
rejected" — the empirical answer to too-tight/too-loose gates.

---

# PART 7 — DELIVERY (Telegram)

7.0 Commands: /status <SYM|all> · /zones · /flows · /calendar ·
/memo <SYM> · /setup <id> · /mute 24h (breaker/malfunction exempt) ·
/mark_broken · /confirm_review · /reset_breach · /reconcile · /halt ·
/resume · /unlock · /reenable · /ca add · /quote <UNLISTED> <price>.
Plain ACTED/SKIPPED replies attach to the latest journal row → "Logged."

7.1 MORNING REPORT — 07:45 IST (≤15 lines, exact shape):
```
☀️ ARJUNA MORNING — {ddd dd MMM}
US o/n: S&P {±%} · Nasdaq {±%} · 10Y {%} ({±bp}) · VIX {} · DXY {}
Asia: Nikkei {} · HSI {} · SHComp {} · KOSPI {} · STI {}
GIFT Nifty: {level} ({±%}) → {gap-up|flat|soft} open likely
FX/Cmdty: USDINR {} · Brent ${} ({±%}) · Gold ${} · USDJPY {}
Regimes: {[tags]|none}
Govt/Policy: {top GOVT one-liner|—}
Today: {IN events · memo results} · Tonight: {US events}
Watchlist: {SYM price — x.x% above/below nearest zone · state} ...
Line of the day: {one sentence; usually "Do nothing." + reason}
Not advice. Your rules, applied.
```
Missing feed → "(n/a)". Never invent.

7.2 EVENING DIGEST — 21:00: India close + sector for memo sectors ·
FII/DII · memo prices vs zones+states · ≤5 medium judgments (source
rung shown) · tomorrow calendar · US open pulse · overflow items.

7.3 WEEKLY — Sun 20:00: per-memo trigger scorecard 🟢🟡🔴 · global→India
transmission paragraph · policy map by policy_channel · MANDATORY
contrarian paragraph (steelman against current stances) · F-A forecast
with BSS line · one suggested deep-dive · journal stats · (quarterly:
calibration report + "Where we were most wrong" + rejection review).

7.4 INSTANT: zone crossings (with pre-written memo action line +
headroom) · high relevance · state transitions · malfunctions.
Cooldown: same symbol+direction 48h except state changes.

---

# PART 8 — MODES, COSTS, BACKTESTING

8.1 MODES (per-strategy, not only global):
OBSERVE — signals+forecasts, no positions.
PAPER — full pipeline vs live prices; simulated fills with FULL cost
model (8.3) + taxes (8.4); paper ledger = same schema, mode='PAPER'.
LIVE_SIGNAL — real sized instructions; human executes; ACTED → pending
txn → reconciled.
LIVE_AUTO — execution engine may place orders. Default off (I8).
Requires: Phase-8 gates + LIVE_AUTO_SIGNED_INTENT env + per-session
/unlock + auto-breakers (8.5) live.

8.2 First 90 days system-wide = OBSERVE with "🕶 OBSERVE" header; day-90
job produces first measurement report; any promotion is manual.

8.3 COST MODEL (Indian delivery/swing; live from PAPER onward — a gate
computed on fake costs is a fake gate): brokerage ₹0 delivery (Zerodha)
/ actual if intraday-style ever allowed (it isn't) · STT 0.1% buy+sell
(delivery) · exchange charges ~0.00297% · SEBI ₹10/crore · stamp 0.015%
buy · GST 18% on brokerage+exchange · DP charge ~₹13.5+GST per sell
scrip-day · slippage = half-spread + 10bp. BT-lite may simplify ONLY in
Phase-5 exploratory runs; verdict runs use the full stack.

8.4 TAXES IN EXPECTANCY: net expectancy is post-tax. TRADE book: STCG
20% provision on realized gains <12m. INVEST: LTCG 12.5% >12m (₹1.25L
exemption ignored conservatively). tax_provision column carries it;
promotion gates use post-tax strategy returns vs pre-tax benchmark TRI
(conservative by construction).

8.5 LIVE_AUTO BREAKERS (minimum set, all deterministic):
B1 max single-order value (config, e.g. ₹1L) · B2 max daily order count
(e.g. 5) · B3 daily-loss lock (=R11) · B4 price sanity: limit price
within ±10% of last quality=ok quote else reject (fat-finger guard) ·
B5 reconciliation-failure → EXECUTION_LOCK (=I4) · B6 feed-failure at
decision time → EXECUTION_LOCK. /halt overrides everything, persists
restarts, /resume requires note.

8.6 BACKTEST-LITE (Phase 5): replay adjusted quotes over rule-based
strategies with full costs+taxes. Metrics: total return, CAGR, maxDD,
vol, Sharpe, Sortino, win rate, avg win/loss, per-trade expectancy
(diagnostic), profit factor, turnover, exposure, worst day/month,
recovery. Benchmark: NIFTY50 TRI + buy-and-hold of same symbols.
MANDATORY verdict line: "Beats benchmark after costs & taxes: YES/NO."
NO → strategy stays OBSERVE. Overfitting control (rules are hand-
written, not fitted): NO parameter tuning against the verdict dataset;
any tuned rule re-runs verdict on a held-out period. Walk-forward
infrastructure: only if fitted strategies ever exist. BT-FULL (point-
in-time fundamentals, survivorship-free universe): only if BT-lite-
proven strategies demonstrably need it.

---

# PART 9 — PHASES & PROMOTION GATES

PH1 FOUNDATIONS: skeleton, migrations 001-002, Telegram (+chat-id
handshake), Clock, global+India quotes with quality flags, Morning
Report, M&M zones + full state model, journal.
 Accept: bot online; two consecutive correct 07:45 reports; simulated
 zone crossing alerts correctly; seeded PRICE_BREACH runs Breach
 Investigation and reports.
PH2 INTELLIGENCE: news tiers + ET RSS, judgment+extraction, digest,
NSE filings, GOVT feeds, FII/DII, macro calendar, regimes, weekly.
 Accept: real filing (rung1) and PIB item (rung2) flow end-to-end;
 evening digest correct; regime activates on seeded history.
PH3 SAFETY & ACTIONS: corporate-actions engine, sufficiency gate,
data-quality blocking.
 GATE→PH4: 30 days zero unexplained quality failures; bonus invariant
 test passes; a real dividend/CA ingested correctly.
PH4 PORTFOLIO & MEASUREMENT: migration 003, derived positions, pending-
txn flow, rejection engine, Part-K forecasts live, /quote unlisted,
AMFI drift, OBSERVE mode formalized, decision_records.
 GATE→PH5: 60 days OBSERVE; ≥20 resolved forecasts; reconciliation of
 ledger vs manual records clean; rejections logging with codes.
PH5 BACKTEST-LITE per registered strategy.
 GATE→PH6 (per strategy): verdict YES over ≥3yr replay incl. one
 drawdown period, untuned rules, full costs+taxes.
PH6 PAPER (promoted strategies):
 GATE→PH7 (per strategy): evidence scaled by cadence — TRADE book ≥40
 closed trades OR 12 months (later of); EVENT_DRIVEN ≥15 events across
 ≥2 regimes; INVEST book = process-adherence audit (zone discipline,
 review compliance) + trigger-forecast BSS, NOT trade counts. PLUS all:
 paper annualized TWR > NIFTY50-TRI + 2% (post-cost, post-tax) ·
 maxDD within R12 · strategy forecast BSS > 0.05 with n≥30 · 30 days
 zero MALFUNCTION locks · zero risk-engine bypasses.
PH7 LIVE_SIGNAL: small capital (≤10% of intended sleeve), human
executes, full reconciliation live.
 GATE→PH8 (per strategy): 6 months; live results 70–130% of paper
 expectancy (slippage-honesty band) · zero reconciliation breaks ·
 zero unexplained order events · breaker set B1-B6 implemented+tested.
PH8 LIVE_AUTO (optional, per-strategy): execution engine + broker
adapter (Part 11) audited; enable per 8.1 controls.
DEMOTION: any gate metric failing for a quarter → automatic demotion
one phase, journaled. Demotion is designed-in, not shameful.

---

# PART 10 — MEMO & SETUP CONTRACTS

10.1 MEMO (/memos/<SYM>.md) parseable front-matter:
symbol · version · exchange_symbol · status · accumulate_below ·
strong_buy_below · trim_above · thesis_break_below · max_position_pct ·
sector_index · results_months.
Free sections: THESIS (falsifiable claims with FALSIFIED-IF) · ZONES &
PRE-COMMITTED ACTIONS (tranche thirds) · VALUATION MODEL (dated) ·
TRIGGERS with 🟢🟡🔴 thresholds · COMPETITIVE/MGMT MAP · NEWS QUERY SET ·
EVIDENCE LOG (append-only) · RISKS ranked · STANDING CONTRARIAN
PARAGRAPH (re-shown on every buy alert). _MARKET.md = standing pseudo-
memo, no zones. Invalid memo → excluded + system note. Unlisted
instruments: zones checked on /quote entries only.

10.2 SETUP CARD (/setups/<id>.md): per 5.2 fields; expires; archived on
close with outcome for attribution.

10.3 portfolio_rules.md (bot reads live):
total_financial_assets_ref (owner updates quarterly) ·
satellite_direct_equity_cap_pct 10 · single_stock_cap_pct 4 ·
sector_cap_pct 25 · unlisted_sleeve_cap_pct 5 · tranche_style thirds ·
per_trade_risk_pct 0.5 · daily_loss_pct 2 · max_drawdown_pct 10 ·
sip_monthly 350000 · sip_stepup Jan 10% · equity_debt_target 80/20.

---

# PART 11 — EXECUTION & BROKER (designed now, built PH7+)

11.1 Broker interface (only what ARJUNA needs, no multi-broker
framework): getHoldings, getPositions, getFunds, getQuote, placeOrder,
modifyOrder, cancelOrder, getOrderState, getFills. Adapter #1: Zerodha
Kite Connect. Core stays broker-agnostic; no Kite types outside the
adapter.
11.2 Execution engine (pure deterministic; no LLM import path — CI
enforced): order construction from validated proposal · validation vs
proposal hash · idempotency keys · state machine NEW→PLACED→PARTIAL→
FILLED|REJECTED|CANCELLED|STALE · retries · disconnect handling
(reconcile-before-anything on reconnect) · stale-order TTL · fill→
ledger write. Manual trades done outside ARJUNA surface at
reconciliation as diffs → human classifies via /reconcile.

---

# PART 12 — MEASUREMENT (the product is the scoreboard)

Quarterly report: strategy P&L attribution by strategy_id × regime ·
BSS by forecast class with n · calibration curves (diagnostic) ·
rejection counterfactual review · hit-rate of high-relevance alerts ·
"Where we were most wrong" · gate status per strategy · demotions/
promotions log. Morning reports archived for retrospectives. No
retroactive edits anywhere; corrections are new records.

# PART 13 — COSTS & ROADMAP
Run cost: Railway ₹0-500 · Neon free · Anthropic ₹500-1,500/mo ·
Telegram free. Ceiling ≈ ₹2,000/mo.
Roadmap (post-PH4, only as evidence justifies): Kite read-only context
· SDOF statement parser · sector memos (AUTO/CAFE, AMC) · concall
summarizer · BT-FULL · additional broker adapter · family multi-chat.

# PART 14 — SPEC FREEZE
Three review cycles converged (structural → parametric → nil-new).
Architecture churn ends here. Changes henceforth require: a running-
system failure, a gate result, or a regulatory change — each entering
via a dated CHANGELOG section appended below, never by silent edit.

# PART 15 — WEB DASHBOARD (v3.2 addition)

15.1 Read-only web UI served by the same Railway service at /app.
Auth: 6-digit PIN (env DASHBOARD_PIN) + signed session cookie; rate-
limited; no account system. HTTPS via Railway default.
15.2 Pages (server-rendered or single-file React, builder's choice;
consult frontend-design conventions for quality):
- HOME: watchlist cards (price, % to nearest zone, state colour chip),
  active regime tags, today's Morning Report rendered.
- INSTRUMENT /app/i/<SYM>: price chart (adjusted series) with zone
  lines drawn; trigger scorecard 🟢🟡🔴; state history; evidence log;
  last 20 judgments with source rungs.
- FORECASTS: open + resolved lists; BSS scoreboard by class with n;
  calibration curve (diagnostic).
- JOURNAL: alerts stream, ACTED/SKIPPED status, rejection log with
  reason codes and 90-day counterfactuals.
- (PH4+) PORTFOLIO: snapshots, weights, drift vs 80/20, headroom.
15.3 STRICTLY READ-ONLY through PH6: no mutating endpoint may exist in
the dashboard router (CI check mirrors the LLM wall). Commands remain
Telegram-only. At PH7+, controls may migrate behind confirmation
dialogs, same deterministic paths as Telegram commands, PIN re-entry
per action.
15.4 Build placement: skeleton page in PH1 (report + watchlist);
full pages land with their data (forecasts page in PH4, portfolio in
PH4). Dashboard failures never block the engine (separate router,
wrapped errors).

## CHANGELOG
- v3.2 (13 Aug 2026): Part 15 Web Dashboard added per owner requirement.
  Header version label corrected v3.1→v3.2 (caught in external review).
  Read-only through PH6; Telegram remains sole command channel until
  PH7. No change to invariants, gates, or engine architecture.
- v3.1 (13 Aug 2026): consolidated v2.1+v3.0+final review decisions.
  BSS replaces raw Brier thresholds; annualized TWR gates; traded-value
  liquidity; malfunction locks; reconciliation invariant; Setup Cards;
  sufficiency gate; full cost+tax stack from PAPER; breaker set B1-B6;
  exit discipline & time-stops; cadence-scaled evidence gates.
