# ARJUNA — BUILD KICKOFF INSTRUCTIONS
## Read this first. Then read ARJUNA_FINAL_v3.2.md (the full spec). Then build.

## Project identity
Fresh project. No relation to any other codebase. The complete
specification is ARJUNA_FINAL_v3.2.md (frozen). No dashboard visual
reference is provided — design Part 15 yourself per the constraints in
the kickoff prompt. The first memo is memos/memo_MM.md.

## Build mode: CONTINUOUS HEADLESS SPRINT
Deviation from the spec's per-step approval workflow, authorized by
the owner for the CODING portion only:

- Build Phases PH1 → PH2 → PH3-code CONTINUOUSLY without stopping for
  approval between steps. Do not pause to ask questions; where the
  spec allows builder's choice, choose and record the choice in
  DECISIONS.md.
- Self-verify each acceptance criterion that is verifiable without
  live market hours (unit tests, seeded data, simulated crossings,
  the bonus-invariant test). Record pass/fail evidence in
  ACCEPTANCE_LOG.md as you go.
- Criteria that REQUIRE live market days (two consecutive real 07:45
  reports, real filing flow, 30-day quality window) cannot be
  self-verified — mark them PENDING-LIVE in ACCEPTANCE_LOG.md and
  continue building. The owner verifies those from Telegram over the
  following days.
- STOP conditions (the only reasons to halt and report):
  (a) a spec contradiction discovered in practice,
  (b) an external credential/env value only the owner can supply,
  (c) end of PH3 code — do NOT begin PH4 (portfolio/ledger) in this
      sprint; it starts a new approved session.
- At sprint end deliver: working deploy on Railway config (or full
  deploy-ready repo with one-command instructions), DECISIONS.md,
  ACCEPTANCE_LOG.md, README with env-var setup steps, and a final
  summary message.

## Owner-supplied values (build around placeholders until provided)
DATABASE_URL (Neon), ANTHROPIC_API_KEY, TELEGRAM_BOT_TOKEN,
TELEGRAM_CHAT_ID (capture via /start handshake), DASHBOARD_PIN.
Scaffold .env.example fully; never hardcode.

## Non-negotiables during the sprint (verbatim from spec)
- Ten Invariants (Part 1.2) and the AI/determinism CI wall (1.3)
  are implemented from the FIRST commit, not retrofitted.
- MODE starts OBSERVE. No execution code paths exist in this sprint.
- Never fabricate data: missing feed prints "(n/a)".
- All crons IST. All outputs end "Not advice. Your rules, applied."
