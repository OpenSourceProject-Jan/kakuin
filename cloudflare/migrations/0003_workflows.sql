-- Kakuin D1 Migration 0003: User Workflows & Live MCP Agent Activity
CREATE TABLE IF NOT EXISTS workflows (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  tier TEXT NOT NULL DEFAULT 'standard',
  active INTEGER NOT NULL DEFAULT 0,
  builtin INTEGER NOT NULL DEFAULT 0,
  config_json TEXT NOT NULL,
  updated_at REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_activities (
  id TEXT PRIMARY KEY,
  ts REAL NOT NULL,
  role TEXT NOT NULL,
  agent TEXT NOT NULL,
  action TEXT NOT NULL,
  status TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  file TEXT,
  run_id TEXT,
  task_id TEXT,
  workflow_id TEXT,
  step_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_agent_activities_ts ON agent_activities(ts DESC);
CREATE INDEX IF NOT EXISTS idx_agent_activities_role ON agent_activities(role);
