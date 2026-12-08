-- Preflight schema. Plain Postgres, no extensions required.
-- Workspaces are "by link": the bearer token is never stored, only its SHA-256.
CREATE TABLE workspaces (
  id           TEXT PRIMARY KEY,
  token_hash   TEXT NOT NULL UNIQUE,
  display_tz   TEXT NOT NULL DEFAULT 'UTC',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Global content-hash cache. Rules extracted from public pages are shared across
-- workspaces; no private workspace data is ever put in this table.
CREATE TABLE extractions (
  content_hash   TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  source_url     TEXT,
  event_name     TEXT,
  result         JSONB NOT NULL,
  providers      TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (content_hash, prompt_version)
);

-- A workspace's tracked hackathons (portfolio).
CREATE TABLE hackathons (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  project      TEXT,
  source_url   TEXT,
  content_hash TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  checklist    JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX hackathons_ws_idx ON hackathons (workspace_id);

-- Rule snapshots for diffing when a rules page changes.
CREATE TABLE snapshots (
  id           BIGSERIAL PRIMARY KEY,
  hackathon_id TEXT NOT NULL REFERENCES hackathons(id) ON DELETE CASCADE,
  content_hash TEXT NOT NULL,
  taken_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX snapshots_h_idx ON snapshots (hackathon_id, taken_at DESC);

CREATE TABLE changes (
  id           BIGSERIAL PRIMARY KEY,
  hackathon_id TEXT NOT NULL REFERENCES hackathons(id) ON DELETE CASCADE,
  summary      JSONB NOT NULL,
  seen         BOOLEAN NOT NULL DEFAULT FALSE,
  detected_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX changes_h_idx ON changes (hackathon_id, detected_at DESC);

-- Budget guard: spend is in micro-USD and is reserved atomically before any AI call.
CREATE TABLE ai_budget (
  month_key  TEXT PRIMARY KEY,           -- e.g. 2026-12
  spent_micro BIGINT NOT NULL DEFAULT 0
);

-- Per-workspace daily analysis counter (abuse and cost control).
CREATE TABLE rate_limits (
  workspace_id TEXT NOT NULL,
  day_key      TEXT NOT NULL,
  analyses     INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id, day_key)
);
