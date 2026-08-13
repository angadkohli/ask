# _MARKET — standing pseudo-memo (spec §10.1)
## Items with no instrument-memo match are judged against this. No zones.

## STANDING FRAME
The system's owner runs a core of index SIPs (Nifty 50 heavy, 80/20
equity/debt target) with a satellite direct-equity sleeve capped at 10% of
total financial assets. Market-wide items matter when they:
1. shift the FII/DII flow regime (fii_risk_off threshold: 5-day net < −₹15,000 Cr),
2. move rates/currency channels (Fed, RBI MPC, USDINR, US 10Y),
3. change regulation that touches watchlist sectors (auto/CAFE, NBFC, AMC),
4. mark genuine macro regime shifts (oil shock, yen carry stress, budget window).

## JUDGMENT GUIDANCE
- relevance 'high' is reserved for items that plausibly change a regime tag
  or an event-calendar entry within 2 weeks.
- India transmission first: a US datapoint matters only through flows,
  rates, USDINR, or commodity channels.
- policy_channel must be tagged for anything from PIB/RBI/SEBI.

## TRIGGERS
T-M1 FII 5-day cumulative flows vs −₹15,000 Cr line.
T-M2 RBI MPC decisions and stance changes.
T-M3 Union Budget / GST Council windows (fiscal items ±14 days sensitive).
T-M4 Brent 5-session move > +5% (oil_shock).
T-M5 USDJPY 5-session move < −2% (yen_carry_stress).
