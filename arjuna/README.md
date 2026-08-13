# ARJUNA

Intelligence + decision-support system per `docs/ARJUNA_FINAL_v3.2.md`
(frozen spec). This build covers **PH1–PH7**: observation, judgment,
forecasting, safety rails, a portfolio ledger, a backtest engine, a paper
simulator, and a live-signal layer where sized instructions go to YOU to
execute — ARJUNA never places an order. **PH8 (the broker adapter and
order-placement engine) is intentionally not built.** The system starts
every strategy at PH4 and earns its way through PH5→PH6→PH7 via the exact
evidence gates in spec Part 9 (weeks-to-months of real evidence per gate,
not something a redeploy can skip).

Every outbound message ends: *Not advice. Your rules, applied.*

---

## Deploy (phone-friendly, ~20 minutes)

You need four accounts, all with free tiers: **Neon** (database),
**Railway** (hosting), **Telegram**, **Anthropic** (API).

### 1. Neon — database
1. neon.tech → sign up → *Create project* (name: `arjuna`, region: Singapore).
2. On the project dashboard tap **Connection string** and copy the
   `postgresql://…` URL. That is your `DATABASE_URL`.

### 2. Telegram — bot
1. In Telegram, open **@BotFather** → `/newbot` → pick a name and username.
2. Copy the token BotFather gives you. That is `TELEGRAM_BOT_TOKEN`.
3. Leave `TELEGRAM_CHAT_ID` empty for now — step 5 fills it.

### 3. Anthropic — API key
1. console.anthropic.com → API keys → *Create key*. That is
   `ANTHROPIC_API_KEY`. (Usage at ARJUNA's volume ≈ ₹500–1,500/month.)

### 4. Railway — deploy
1. railway.app → *New Project* → *Deploy from GitHub repo* → pick this repo.
2. In the service **Settings → Root Directory**, set `arjuna`.
3. Build/start are automatic (`npm install && npm run build`, `npm start`).
4. **Variables** tab — add:
   - `DATABASE_URL` = (from step 1)
   - `ANTHROPIC_API_KEY` = (from step 3)
   - `TELEGRAM_BOT_TOKEN` = (from step 2)
   - `TELEGRAM_CHAT_ID` = leave empty for now
   - `DASHBOARD_PIN` = any 6 digits you'll remember
   - `TZ` = `Asia/Kolkata`
   - (defaults are fine for `MODE_DEFAULT=OBSERVE`, `ALERT_DAILY_CAP=3`,
     `NSE_SCRAPE_ENABLED=true`; leave `LIVE_AUTO_SIGNED_INTENT` unset — a
     value there refuses to boot by design)
5. Deploy. Watch **Deployments → Logs** for `ARJUNA online`.

### 5. Chat-id handshake
1. Open your bot in Telegram and send `/start`.
2. In Railway logs find: `handshake: chat id is 123456789`.
3. Put that number in the `TELEGRAM_CHAT_ID` variable → redeploy.
4. Send `/status all` — the bot now answers you, and only you.

### 6. Dashboard
Railway → Settings → **Generate Domain**. Open `https://<domain>/app`,
enter your PIN. Read-only by construction (CI-enforced) through PH6.

---

## First-week checklist (owner verification, from ACCEPTANCE_LOG.md)
- 07:45 IST: morning report arrives, sane numbers, "(n/a)" where feeds miss.
- 21:00 IST: evening digest.
- Sunday 20:00 IST: weekly with trigger scorecard + contrarian paragraph.
- `/report` any time forces a morning report for format checking.
- Replace the placeholder codes in `config/sip_schemes.json` with your real
  5 SIP scheme codes (first column of AMFI NAVAll.txt), commit, redeploy.

## Commands (§7.0)
`/status <SYM|all>` · `/zones` · `/flows` · `/calendar` · `/memo <SYM>` ·
`/setup [<id>]` · `/report` · `/mute 24h` · `/mark_broken <SYM>` ·
`/confirm_review <SYM>` · `/reset_breach <SYM> <reason>` · `/halt` ·
`/resume <note>` · `/unlock <note>` · `/ca add <SYM> <type> <a:b> <date>` ·
`/quote <SYM> <price>` ·
`/reconcile <SYM> <qty> [<SYM> <qty> ...]` (PH4 — type what your broker
shows; any mismatch locks live execution until resolved) —
and plain `ACTED [<fill price>]`/`SKIPPED` replies to any alert. On a
LIVE_SIGNAL alert, `ACTED <price>` also creates a pending transaction that
`/reconcile` later confirms.

## What runs automatically once a strategy earns it (PH4-PH7)
- **PH4** (every strategy starts here): portfolio ledger, position
  derivation, decision records — all logging, no sizing decisions acted on
  yet.
- **PH5**: a backtest can be run per strategy (replay + full costs/taxes +
  the mandatory "Beats benchmark after costs & taxes: YES/NO" verdict).
  YES over a ≥3yr window with a real drawdown period is the gate to PH6.
- **PH6 (PAPER)**: once a strategy clears its PH5 gate, its memo's zone
  crossings (the M&M memo is wired to `LT_VALUE` by default —
  `config/strategies.json`'s `memo_symbols`) generate simulated paper
  fills automatically, full cost/tax model, same schema as real trades.
- **PH7 (LIVE_SIGNAL)**: once PH6's evidence clears (cadence-scaled trade
  counts or months, TWR beating TRI+2% post-tax, forecast BSS >0.05 n≥30,
  30 clean malfunction-free days, zero gauntlet bypasses), the same zone
  crossings send YOU a sized Telegram instruction instead of a paper fill.
  You execute in your own broker app and reply `ACTED <price>`.
- A strategy's `max_mode` in `config/strategies.json` is always a hard
  ceiling on top of whatever its evidence has earned — TRADE strategies
  stay `PAPER`-capped by default until you edit that config yourself.
- Every promotion and any demotion (a gate failing for a full quarter,
  spec Part 9) is logged to `strategy_phase` and shown on `/app/portfolio`
  and in the quarterly section of the Sunday weekly report.

Realistically this is many months of elapsed evidence, not something a
redeploy accelerates — see the phase-gate table this system printed to
chat when it explained the "18 months" figure.

## Development
```bash
npm install
npm run ci        # wall checks + build + tests (what GitHub Actions runs)
npm test          # vitest only (24 files / 133 tests as of PH7)
npm run dev       # tsx src/index.ts (needs .env)
```

Structure: `src/deterministic/` is the LLM-free core (CI-enforced — it can
never import the AI client, and now also may never reference broker/order
APIs); `src/ai/` is the only place the Anthropic SDK exists;
`src/dashboard/` is read-only (CI-enforced, now including `/app/portfolio`).
Memos live in `memos/` per the §10.1 contract; invalid memos are excluded
with a system note. Setup Cards live in `setups/` per §5.2/§10.2 contract
(`src/setupslib/`).

## What this build does NOT do (by design)
No broker adapter, no order placement, no `KiteConnect` import anywhere —
CI (`npm run check:wall`) fails the build if one appears. That is PH8 and
starts as a new approved session, same as PH4 did before this sprint.
