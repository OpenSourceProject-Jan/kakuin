-- Kakuin Cloudflare D1 Schema (0002_user_subagents.sql)
-- Per-user sub-agent configuration overrides & custom sub-agents

CREATE TABLE IF NOT EXISTS user_subagent_configs (
  user_id TEXT PRIMARY KEY,
  config_json TEXT NOT NULL DEFAULT '{}',
  updated_at REAL NOT NULL
);
