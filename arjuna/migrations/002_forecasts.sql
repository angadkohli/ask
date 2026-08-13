-- ARJUNA migration 002 — forecasts & measurement (spec §2.6)
CREATE TABLE IF NOT EXISTS forecasts(
  id BIGSERIAL PRIMARY KEY,
  memo_symbol TEXT,
  strategy_id TEXT,
  regime_set TEXT[],
  memo_version TEXT,
  question TEXT NOT NULL,
  scenarios JSONB NOT NULL,      -- probs sum 1.0
  market_implied JSONB,
  edge_note TEXT,
  basis TEXT[],
  created_at TIMESTAMPTZ DEFAULT now(),
  resolve_by TIMESTAMPTZ NOT NULL,
  resolved BOOLEAN DEFAULT false,
  outcome TEXT,
  brier NUMERIC,
  reference_brier NUMERIC        -- base-rate forecast's brier for BSS
);

-- I10: forecasts immutable once written; resolved rows accept only
-- resolution fields (resolved/outcome/brier/reference_brier).
CREATE OR REPLACE FUNCTION forecasts_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'forecasts are append-only (I10)';
  END IF;
  IF NEW.question    IS DISTINCT FROM OLD.question
  OR NEW.scenarios   IS DISTINCT FROM OLD.scenarios
  OR NEW.resolve_by  IS DISTINCT FROM OLD.resolve_by
  OR NEW.memo_symbol IS DISTINCT FROM OLD.memo_symbol
  OR NEW.strategy_id IS DISTINCT FROM OLD.strategy_id
  OR NEW.created_at  IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'forecast core fields are immutable (I10)';
  END IF;
  IF OLD.resolved THEN
    RAISE EXCEPTION 'resolved forecasts cannot be updated (I10)';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS forecasts_guard_trg ON forecasts;
CREATE TRIGGER forecasts_guard_trg BEFORE UPDATE OR DELETE ON forecasts
  FOR EACH ROW EXECUTE FUNCTION forecasts_guard();

CREATE TABLE IF NOT EXISTS base_rates(
  id BIGSERIAL PRIMARY KEY,
  pattern TEXT,
  horizon_days INT,
  sample_n INT,
  outcome_stats JSONB,
  last_computed TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS rejections(
  id BIGSERIAL PRIMARY KEY,
  ts TIMESTAMPTZ DEFAULT now(),
  symbol TEXT,
  strategy_id TEXT,
  proposal_json JSONB,
  failed_check TEXT,
  reason_code TEXT,
  price_at_rejection NUMERIC,
  review_price_90d NUMERIC,
  would_have_pnl NUMERIC
);

-- I10: rejections immutable except the 90-day counterfactual fields
CREATE OR REPLACE FUNCTION rejections_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'rejections are append-only (I10)';
  END IF;
  IF NEW.symbol       IS DISTINCT FROM OLD.symbol
  OR NEW.strategy_id  IS DISTINCT FROM OLD.strategy_id
  OR NEW.proposal_json IS DISTINCT FROM OLD.proposal_json
  OR NEW.failed_check IS DISTINCT FROM OLD.failed_check
  OR NEW.reason_code  IS DISTINCT FROM OLD.reason_code
  OR NEW.price_at_rejection IS DISTINCT FROM OLD.price_at_rejection
  OR NEW.ts           IS DISTINCT FROM OLD.ts THEN
    RAISE EXCEPTION 'rejection core fields are immutable (I10)';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS rejections_guard_trg ON rejections;
CREATE TRIGGER rejections_guard_trg BEFORE UPDATE OR DELETE ON rejections
  FOR EACH ROW EXECUTE FUNCTION rejections_guard();
