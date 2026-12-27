-- Kakuin Cloudflare D1 Schema (0001_init.sql)
-- Matches the exact normalized domain model of src/db.rs

CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  task TEXT NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('low', 'standard', 'high')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'vetoed', 'sealed')),
  jev_json TEXT NOT NULL DEFAULT '{}',
  spec_md TEXT NOT NULL DEFAULT '',
  report_md TEXT NOT NULL DEFAULT '',
  rework_count INTEGER NOT NULL DEFAULT 0,
  created_at REAL NOT NULL,
  updated_at REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  run_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  role TEXT NOT NULL,
  mode TEXT NOT NULL,
  depends_on TEXT NOT NULL DEFAULT '[]',
  wave INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'pending',
  summary TEXT NOT NULL DEFAULT '',
  updated_at REAL NOT NULL,
  PRIMARY KEY (run_id, task_id),
  FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_tasks_run_role ON tasks(run_id, role);

CREATE TABLE IF NOT EXISTS verdicts (
  run_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  role TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pass', 'fail', 'veto', 'needs_info')),
  summary TEXT NOT NULL DEFAULT '',
  evidence_json TEXT NOT NULL DEFAULT '[]',
  created_at REAL NOT NULL,
  PRIMARY KEY (run_id, task_id),
  FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_verdicts_role ON verdicts(role);

CREATE TABLE IF NOT EXISTS gate_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT,
  tier TEXT NOT NULL,
  allow_unverified INTEGER NOT NULL DEFAULT 0,
  ok INTEGER NOT NULL,
  exit_code INTEGER NOT NULL,
  results_json TEXT NOT NULL,
  created_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gate_runs_created ON gate_runs(created_at DESC);

CREATE TABLE IF NOT EXISTS inbox_messages (
  id TEXT PRIMARY KEY,
  run_id TEXT,
  role TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'directive',
  text TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'ui',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'acked')),
  acked_by TEXT,
  acked_at TEXT,
  reply TEXT,
  created_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_inbox_status ON inbox_messages(status);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts REAL NOT NULL,
  run_id TEXT,
  event_type TEXT NOT NULL,
  role TEXT,
  payload_json TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_run ON events(run_id, id DESC);

CREATE TABLE IF NOT EXISTS project_checks (
  check_key TEXT PRIMARY KEY,
  command TEXT NOT NULL,
  updated_at REAL NOT NULL
);
