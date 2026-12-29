CREATE TABLE integration_records (
  record_id TEXT PRIMARY KEY,
  data TEXT NOT NULL DEFAULT '{}',
  revision INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE TABLE integration_commands (
  command_id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  origin TEXT NOT NULL,
  identity TEXT NOT NULL,
  operation TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}',
  expected_revision INTEGER,
  status TEXT NOT NULL DEFAULT 'QUEUED',
  history TEXT NOT NULL DEFAULT '[]',
  evidence TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  resulting_revision INTEGER,
  correlation_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  ack_published_path TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE TABLE integration_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,
  entity TEXT NOT NULL,
  operation TEXT NOT NULL,
  revision INTEGER NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}',
  correlation_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  published_path TEXT NOT NULL DEFAULT ''
);
