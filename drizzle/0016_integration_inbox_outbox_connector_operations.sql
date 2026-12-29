CREATE TABLE integration_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  local_system TEXT NOT NULL DEFAULT 'muse',
  local_type TEXT NOT NULL,
  local_id TEXT NOT NULL,
  external_system TEXT NOT NULL,
  external_type TEXT NOT NULL,
  external_id TEXT NOT NULL,
  relationship TEXT NOT NULL DEFAULT 'references',
  sync_policy TEXT NOT NULL DEFAULT 'reference_only',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX integration_links_unique_pair_idx
  ON integration_links (local_system, local_type, local_id, external_system, external_type, external_id, relationship);
--> statement-breakpoint
CREATE INDEX integration_links_external_lookup_idx
  ON integration_links (external_system, external_type, external_id);
--> statement-breakpoint
CREATE TABLE integration_outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  schema_version TEXT NOT NULL DEFAULT '1',
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  aggregate_sequence INTEGER,
  correlation_id TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  state TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 8,
  lease_token TEXT,
  lease_expires_at INTEGER,
  next_attempt_at INTEGER,
  last_error TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  delivered_at INTEGER
);
--> statement-breakpoint
CREATE UNIQUE INDEX integration_outbox_event_id_idx ON integration_outbox (event_id);
--> statement-breakpoint
CREATE UNIQUE INDEX integration_outbox_idempotency_idx ON integration_outbox (idempotency_key);
--> statement-breakpoint
CREATE INDEX integration_outbox_pending_idx ON integration_outbox (state, next_attempt_at, id);
--> statement-breakpoint
CREATE INDEX integration_outbox_aggregate_idx ON integration_outbox (aggregate_type, aggregate_id, aggregate_sequence);
--> statement-breakpoint
CREATE TABLE integration_inbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  source TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  schema_version TEXT NOT NULL DEFAULT '1',
  payload_json TEXT NOT NULL DEFAULT '{}',
  received_at INTEGER NOT NULL,
  processed_at INTEGER,
  next_attempt_at INTEGER,
  max_attempts INTEGER NOT NULL DEFAULT 8,
  attempts INTEGER NOT NULL DEFAULT 0,
  lease_token TEXT,
  lease_expires_at INTEGER,
  state TEXT NOT NULL DEFAULT 'received',
  error TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE UNIQUE INDEX integration_inbox_source_event_idx
  ON integration_inbox (source, provider_event_id);
--> statement-breakpoint
CREATE INDEX integration_inbox_state_received_idx
  ON integration_inbox (state, received_at, id);
--> statement-breakpoint
CREATE TABLE connector_operations (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  operation_key TEXT NOT NULL,
  connector_key TEXT NOT NULL,
  operation TEXT NOT NULL,
  account_ref TEXT NOT NULL DEFAULT '',
  destination TEXT NOT NULL DEFAULT '',
  permission_scope TEXT NOT NULL,
  risk TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  payload_sha256 TEXT NOT NULL,
  approval_digest TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'prepared',
  approved_digest TEXT,
  approved_at INTEGER,
  approved_by TEXT NOT NULL DEFAULT '',
  next_attempt_at INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  lease_token TEXT,
  lease_expires_at INTEGER,
  executor_identity TEXT NOT NULL DEFAULT '',
  dispatched_at INTEGER,
  receipt_json TEXT NOT NULL DEFAULT '{}',
  outcome_evidence TEXT NOT NULL DEFAULT '',
  verifier_identity TEXT NOT NULL DEFAULT '',
  verified_at INTEGER,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX connector_operations_key_idx ON connector_operations (operation_key);
--> statement-breakpoint
CREATE INDEX connector_operations_status_expiry_idx ON connector_operations (status, expires_at, id);
