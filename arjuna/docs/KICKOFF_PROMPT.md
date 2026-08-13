# ARJUNA — BUILD KICKOFF PROMPT
## Paste this as the FIRST message to the coding agent (Codex / Claude Code).
## Repo must contain: ARJUNA_FINAL_v3.2.md · BUILD_INSTRUCTIONS.md · memos/memo_MM.md

---

Fresh project — no relation to any other codebase of mine.

STEP 0 — READ, IN THIS ORDER, IN FULL, BEFORE WRITING ANY CODE:
1. BUILD_INSTRUCTIONS.md — the sprint authorization and stop conditions.
2. ARJUNA_FINAL_v3.2.md — the complete, frozen specification (v3.2).
   This is the single source of truth. Where BUILD_INSTRUCTIONS.md and
   the spec conflict on workflow, BUILD_INSTRUCTIONS.md wins; on
   architecture, the spec wins.
3. memos/memo_MM.md — the first instrument memo (the memo-contract
   example the loader must parse per spec Part 10).

STEP 1 — CONTINUOUS HEADLESS SPRINT:
Build Phases PH1 → PH2 → PH3-code continuously, without pausing for
approvals or questions. Where the spec allows builder's choice, decide
yourself and record every decision with one-line rationale in
DECISIONS.md.

STEP 2 — SELF-VERIFICATION:
For every acceptance criterion in spec Part 9 that is testable without
live market hours (unit tests, seeded data, simulated zone crossings,
the corporate-action bonus-invariant test, state-machine transitions),
run the verification and record pass/fail evidence in
ACCEPTANCE_LOG.md as you go. Criteria that require real market days
(live 07:45 reports on trading days, real filing flow, multi-day data
windows) — mark PENDING-LIVE with the exact verification step the
owner will perform from Telegram, and continue building.

STEP 3 — DASHBOARD (spec Part 15):
No visual reference file is provided. Design the read-only dashboard
yourself to a high standard from the Part 15 page list. Constraints:
phone-first (~430px), light "dawn paper" palette, monospace for all
market data, one warm accent colour, green/red reserved strictly for
market semantics, an always-visible mode chip (🕶 OBSERVE), and the
"Line of the day" as the visual centrepiece of Home. Strictly
read-only: the dashboard router must contain no mutating endpoint
(mirror the CI check used for the LLM wall).

HARD RULES FOR THIS SPRINT (verbatim intent from the spec):
- The Ten Invariants (spec Part 1.2) and the AI/determinism wall
  (Part 1.3, including the CI import check on /src/deterministic/**)
  are implemented from the FIRST commit, not retrofitted.
- MODE starts OBSERVE. No execution code paths, no broker-order code,
  no LIVE_AUTO scaffolding exist in this sprint.
- Never fabricate data: any missing feed renders "(n/a)".
- All schedules in IST (TZ=Asia/Kolkata). All outbound messages end:
  "Not advice. Your rules, applied."
- Secrets only via environment variables; scaffold a complete
  .env.example; never hardcode any credential.
- Do NOT begin PH4 (portfolio/transaction ledger) in this sprint.

STOP CONDITIONS — the ONLY reasons to halt and report:
(a) a genuine contradiction discovered in the spec while implementing;
(b) an external credential or env value only the owner can supply —
    list ALL of them together in one message, with exact instructions
    for where the owner obtains each (Neon DATABASE_URL, Anthropic
    API key, Telegram bot token via @BotFather, TELEGRAM_CHAT_ID via
    /start handshake, DASHBOARD_PIN), then continue building
    everything that doesn't depend on them;
(c) completion of PH3-code.

DELIVERABLES AT SPRINT END:
- Deploy-ready repository for Railway (Node 20+, Postgres/Neon),
  with a one-command or click-by-click deploy README written for a
  non-technical owner operating from a phone.
- DECISIONS.md — every builder's choice with rationale.
- ACCEPTANCE_LOG.md — every Part 9 PH1-PH3 criterion: PASS with
  evidence, or PENDING-LIVE with the owner's verification step.
- A final summary message: what was built, what awaits credentials,
  what awaits live-market verification, and the exact next actions
  for the owner in order.

Begin now with STEP 0.
