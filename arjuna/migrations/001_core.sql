-- ARJUNA migration 001 — core schema (spec §2.5)
CREATE TABLE IF NOT EXISTS quotes(
  id BIGSERIAL PRIMARY KEY,
  symbol TEXT,
  price NUMERIC,
  change_pct NUMERIC,
  captured_at TIMESTAMPTZ DEFAULT now(),
  session_tag TEXT,
  adj_factor NUMERIC DEFAULT 1,
  quality_flag TEXT DEFAULT 'ok'            -- ok|stale|conflicting|missing
);
CREATE INDEX IF NOT EXISTS quotes_symbol_captured_idx ON quotes(symbol, captured_at DESC);

CREATE TABLE IF NOT EXISTS items(
  id BIGSERIAL PRIMARY KEY,
  source_rung SMALLINT,
  source_name TEXT,
  url TEXT UNIQUE,
  title TEXT,
  body_excerpt TEXT,
  tags TEXT[],
  published_at TIMESTAMPTZ,
  ingested_at TIMESTAMPTZ DEFAULT now(),
  judged BOOLEAN DEFAULT false
);

CREATE TABLE IF NOT EXISTS judgments(
  id BIGSERIAL PRIMARY KEY,
  item_id BIGINT REFERENCES items(id),
  memo_symbol TEXT,
  relevance TEXT,
  trigger_matched TEXT,
  thesis_impact TEXT,
  one_line TEXT,
  suggested_action TEXT,
  confidence TEXT,
  policy_channel TEXT,
  event JSONB,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS journal(
  id BIGSERIAL PRIMARY KEY,
  kind TEXT,
  memo_symbol TEXT,
  content TEXT,
  price_at_alert NUMERIC,
  sent_at TIMESTAMPTZ DEFAULT now(),
  human_response TEXT,
  responded_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS fii_dii(
  trade_date DATE PRIMARY KEY,
  fii_net_cr NUMERIC,
  dii_net_cr NUMERIC
);

CREATE TABLE IF NOT EXISTS events_calendar(
  id BIGSERIAL PRIMARY KEY,
  event_at TIMESTAMPTZ,
  name TEXT,
  importance SMALLINT,
  region TEXT,
  source TEXT
);

CREATE TABLE IF NOT EXISTS regime_tags(
  tag TEXT PRIMARY KEY,
  active BOOLEAN,
  activated_at TIMESTAMPTZ,
  note TEXT
);

CREATE TABLE IF NOT EXISTS instrument_state(
  symbol TEXT PRIMARY KEY,
  state TEXT DEFAULT 'NORMAL',   -- NORMAL|PRICE_BREACH|THESIS_AT_RISK|THESIS_BROKEN|UNRECONCILED
  substate TEXT,                 -- e.g. MARKET_DRIVEN
  last_alert_at TIMESTAMPTZ,
  memo_version TEXT
);

-- Operational key/value flags (e.g. /halt persistence — I8) and system notes
CREATE TABLE IF NOT EXISTS system_flags(
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TIMESTAMPTZ DEFAULT now(),
  note TEXT
);

-- State transition audit (I7: reconstructable) — append-only by convention
CREATE TABLE IF NOT EXISTS state_transitions(
  id BIGSERIAL PRIMARY KEY,
  symbol TEXT,
  from_state TEXT,
  to_state TEXT,
  substate TEXT,
  reason_code TEXT,
  detail TEXT,
  ts TIMESTAMPTZ DEFAULT now()
);
