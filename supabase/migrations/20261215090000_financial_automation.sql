ALTER TABLE payeven_private.vaults ADD COLUMN IF NOT EXISTS autopilot_reserve_kobo BIGINT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS payeven_private.autopilot_allocations (
  id TEXT PRIMARY KEY,
  vault_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  allocated_kobo BIGINT NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  UNIQUE(vault_id, task_id),
  FOREIGN KEY (vault_id) REFERENCES payeven_private.vaults(id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES payeven_private.agent_tasks(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS payeven_private.autopilot_authorisations (
  id TEXT PRIMARY KEY,
  vault_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  max_amount_kobo BIGINT NOT NULL,
  recurrence TEXT NOT NULL,
  recipient_fingerprint TEXT NOT NULL,
  recipient_summary TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  approved_at TEXT NOT NULL,
  revoked_at TEXT,
  revoked_reason TEXT,
  UNIQUE(vault_id, task_id),
  FOREIGN KEY (vault_id) REFERENCES payeven_private.vaults(id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES payeven_private.agent_tasks(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS payeven_private.autopilot_executions (
  id TEXT PRIMARY KEY,
  vault_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  cycle_key TEXT NOT NULL,
  status TEXT NOT NULL,
  amount_kobo BIGINT NOT NULL,
  ledger_tx_id TEXT,
  receipt_url TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(vault_id, task_id, cycle_key),
  FOREIGN KEY (vault_id) REFERENCES payeven_private.vaults(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS payeven_private.emergency_pauses (
  id TEXT PRIMARY KEY,
  vault_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  released_kobo BIGINT NOT NULL DEFAULT 0,
  paused_at TEXT NOT NULL,
  resumed_at TEXT,
  next_eligible_cycle TEXT,
  FOREIGN KEY (vault_id) REFERENCES payeven_private.vaults(id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES payeven_private.agent_tasks(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS payeven_private.weekly_report_settings (
  vault_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  timezone TEXT NOT NULL DEFAULT 'Africa/Lagos',
  day_of_week INTEGER NOT NULL DEFAULT 1,
  hour_local INTEGER NOT NULL DEFAULT 8,
  unsubscribe_token TEXT NOT NULL UNIQUE,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (vault_id) REFERENCES payeven_private.vaults(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES payeven_private.users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS payeven_private.weekly_report_deliveries (
  id TEXT PRIMARY KEY,
  vault_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  week_key TEXT NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_retry_at TEXT,
  sent_at TEXT,
  email_id TEXT,
  report_text TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(vault_id, week_key),
  FOREIGN KEY (vault_id) REFERENCES payeven_private.vaults(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS autopilot_exec_vault_cycle ON payeven_private.autopilot_executions(vault_id, cycle_key);
CREATE INDEX IF NOT EXISTS emergency_pauses_vault_task ON payeven_private.emergency_pauses(vault_id, task_id, resumed_at);
CREATE INDEX IF NOT EXISTS weekly_report_deliveries_retry ON payeven_private.weekly_report_deliveries(status, next_retry_at);
