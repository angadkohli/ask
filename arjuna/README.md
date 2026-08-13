# ARJUNA

Intelligence + decision-support system per `docs/ARJUNA_FINAL_v3.2.md`
(frozen spec). This build covers **PH1–PH3**: observation, judgment,
forecasting, safety rails. Mode is **OBSERVE** — it watches, judges, and
messages; it holds nothing, sizes nothing, executes nothing.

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
`/setup <id>` · `/report` · `/mute 24h` · `/mark_broken <SYM>` ·
`/confirm_review <SYM>` · `/reset_breach <SYM> <reason>` · `/halt` ·
`/resume <note>` · `/unlock <note>` · `/ca add <SYM> <type> <a:b> <date>` ·
`/quote <SYM> <price>` — and plain `ACTED`/`SKIPPED` replies to any alert.

## Development
```bash
npm install
npm run ci        # wall checks + build + tests (what GitHub Actions runs)
npm test          # vitest only
npm run dev       # tsx src/index.ts (needs .env)
```

Structure: `src/deterministic/` is the LLM-free core (CI-enforced — it can
never import the AI client); `src/ai/` is the only place the Anthropic SDK
exists; `src/dashboard/` is read-only (CI-enforced). Memos live in `memos/`
per the §10.1 contract; invalid memos are excluded with a system note.

## What this build does NOT do (by design)
No portfolio ledger, no positions, no sizing, no risk gauntlet execution,
no broker code, no paper/live modes — that is PH4+ and starts as a new
approved session per `docs/BUILD_INSTRUCTIONS.md`.
