# portfolio_rules.md — read live by the bot (spec §10.3)
# Owner updates total_financial_assets_ref quarterly.

```
total_financial_assets_ref: 0        # owner sets; 0 = not yet provided
satellite_direct_equity_cap_pct: 10
single_stock_cap_pct: 4
sector_cap_pct: 25
unlisted_sleeve_cap_pct: 5
tranche_style: thirds
per_trade_risk_pct: 0.5
daily_loss_pct: 2
max_drawdown_pct: 10
sip_monthly: 350000
sip_stepup: Jan 10%
equity_debt_target: 80/20
```

These caps feed the deterministic risk gauntlet (spec §6.5) from PH4 onward;
in PH1-PH3 they are context for the judgment layer and reports only.
