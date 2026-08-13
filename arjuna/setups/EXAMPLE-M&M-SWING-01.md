# SETUP CARD: EXAMPLE-M&M-SWING-01
## Illustrative only — not a live signal. Delete or replace once real Setup
## Cards exist. TRADE book strategies stay max_mode=PAPER until promoted
## (spec §5.1); this card exists so the loader/tests have a real example.

```
setup_type: SWING_MOMENTUM
symbol: M&M
entry_low: 3100
entry_high: 3150
stop: 3020
target: 3310
risk_reward: 2.6
invalidation_condition: close below 3020 on daily chart, or thesis state != NORMAL
holding_window_days: 10
liquidity_check_result: pass
event_calendar_clearance: clear
strategy_id: SWING_MOMENTUM
created: 2026-08-13
expiry: 2026-09-13
```

Notes: entry zone sits just above the memo's accumulate line; stop below
recent swing low; target at prior resistance. R/R measured from entry_low
(the committed entry reference): (3310-3100)/(3100-3020) = 210/80 = 2.625,
rounds to the stated 2.6. Recompute before use if price moves.
