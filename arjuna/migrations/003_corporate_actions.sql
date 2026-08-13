-- ARJUNA migration 003 (PH3) — corporate actions intake (spec §6.2).
-- NOTE: this is NOT the portfolio migration from spec §2.7 (that is built at
-- PH4 and is out of scope for this sprint). Corporate actions are needed in
-- PH3 for quote-history adjustment and false-breach detection; the position
-- qty/avg-cost transforms activate only when the PH4 ledger exists.
CREATE TABLE IF NOT EXISTS corporate_actions(
  id BIGSERIAL PRIMARY KEY,
  symbol TEXT,
  ca_type TEXT,                  -- split|bonus|dividend|rights|merger|demerger|spinoff|symbol_change
  ratio TEXT,
  ex_date DATE,
  details JSONB,
  applied BOOLEAN DEFAULT false
);
