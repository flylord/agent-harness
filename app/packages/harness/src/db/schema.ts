export const SCHEMA = `
CREATE TABLE IF NOT EXISTS projects (
  pm_project_id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  repo_path TEXT NOT NULL,
  base_branch TEXT NOT NULL,
  check_command TEXT,
  in_progress_list_name TEXT NOT NULL,
  in_review_list_name TEXT NOT NULL,
  in_progress_list_id INTEGER,
  in_review_list_id INTEGER,
  blocked_list_id INTEGER,
  enabled INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS lanes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pm_project_id INTEGER NOT NULL,
  pm_task_list_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  model TEXT NOT NULL,
  effort TEXT NOT NULL,
  enabled INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phase TEXT NOT NULL DEFAULT 'implement',
  lane_id INTEGER NOT NULL,
  pm_task_id INTEGER NOT NULL,
  task_name TEXT NOT NULL,
  model TEXT NOT NULL,
  effort TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  error TEXT,
  branch TEXT NOT NULL,
  worktree_path TEXT NOT NULL,
  cost_usd REAL,
  cancel_requested INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS runs_lane_status ON runs (lane_id, status);
CREATE TABLE IF NOT EXISTS run_events (
  run_id INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  ts TEXT NOT NULL,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  raw TEXT NOT NULL,
  PRIMARY KEY (run_id, seq)
);
CREATE TABLE IF NOT EXISTS blocks (
  pm_task_id INTEGER PRIMARY KEY,
  run_id INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS catalog_jobs (
  pm_project_id INTEGER PRIMARY KEY,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  error TEXT
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;
