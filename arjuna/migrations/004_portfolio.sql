-- ARJUNA migration 004 (PH4) — portfolio & measurement (spec §2.7).
-- corporate_actions already exists (migration 003). This adds the rest of
-- the §2.7 schema: accounts, transactions, portfolio_snapshots,
-- decision_records. Positions remain DERIVED — never a table.
CREATE TABLE IF NOT EXISTS accounts(
  id TEXT PRIMARY KEY,
  broker TEXT,
  label TEXT
);

CREATE TABLE IF NOT EXISTS transactions(
  txn_id BIGSERIAL PRIMARY KEY,
  account_id TEXT,
  symbol TEXT,
  side TEXT,                      -- BUY|SELL
  qty NUMERIC,
  price NUMERIC,
  order_id TEXT,
  fill_id TEXT,
  trade_date DATE,
  settle_date DATE,
  broker TEXT,
  brokerage NUMERIC,
  stt NUMERIC,
  exch_charges NUMERIC,
  gst NUMERIC,
  stamp NUMERIC,
  sebi_fee NUMERIC,
  dp_charge NUMERIC,
  slippage NUMERIC,
  tax_provision NUMERIC,          -- STCG/LTCG accrual (spec §8.4)
  strategy_id TEXT,
  forecast_id BIGINT REFERENCES forecasts(id),
  memo_version TEXT,
  mode TEXT,                      -- PAPER|LIVE_SIGNAL
  status TEXT DEFAULT 'confirmed',-- pending|confirmed (ACTED = pending)
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS transactions_symbol_idx ON transactions(symbol, trade_date);
CREATE INDEX IF NOT EXISTS transactions_status_idx ON transactions(status);

CREATE TABLE IF NOT EXISTS portfolio_snapshots(
  snap_date DATE,
  account_id TEXT,
  nav NUMERIC,
  weights JSONB,
  sector_exposure JSONB,
  strategy_exposure JSONB,
  realized_pnl NUMERIC,
  unrealized_pnl NUMERIC,
  headroom JSONB,
  PRIMARY KEY(snap_date, account_id)
);

-- append-only (I7): every decision reconstructable
CREATE TABLE IF NOT EXISTS decision_records(
  id BIGSERIAL PRIMARY KEY,
  ts TIMESTAMPTZ DEFAULT now(),
  proposal_json JSONB,
  data_snapshot_ids JSONB,
  memo_version TEXT,
  regimes TEXT[],
  strategy_id TEXT,
  forecast_id BIGINT REFERENCES forecasts(id),
  risk_results JSONB,
  sizing_trace JSONB,
  mode TEXT,
  approval TEXT,
  order_id TEXT,
  outcome_ref TEXT
);
CREATE OR REPLACE FUNCTION decision_records_guard() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'decision_records is append-only (I7)';
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS decision_records_guard_trg ON decision_records;
CREATE TRIGGER decision_records_guard_trg BEFORE UPDATE OR DELETE ON decision_records
  FOR EACH ROW EXECUTE FUNCTION decision_records_guard();

-- Links an alert (journal row) to the decision_record that produced it, so
-- a plain "ACTED" reply can find the sizing/proposal without re-parsing
-- free text (spec §7.0, §6.3 "ACTED notes create status='pending' txns").
ALTER TABLE journal ADD COLUMN IF NOT EXISTS decision_record_id BIGINT REFERENCES decision_records(id);

-- Per-strategy phase tracking (spec Part 9: phases/gates apply per strategy,
-- not only globally). Not in the original schema list; needed so mode
-- gating (max_mode from config/strategies.json AND current evidence) can be
-- enforced without re-deriving gate status from scratch on every check.
CREATE TABLE IF NOT EXISTS strategy_phase(
  strategy_id TEXT PRIMARY KEY,
  phase TEXT DEFAULT 'PH4',       -- PH4|PH5|PH6|PH7|PH8
  promoted_at TIMESTAMPTZ DEFAULT now(),
  note TEXT,
  -- DEMOTION (spec Part 9): "any gate metric failing for a quarter →
  -- automatic demotion." Set the first time the current gate is observed
  -- failing; cleared the moment it passes again. Demotion only fires once
  -- this has stayed non-null for ~90 days — a single bad night must not
  -- demote a strategy.
  gate_failing_since TIMESTAMPTZ
);
