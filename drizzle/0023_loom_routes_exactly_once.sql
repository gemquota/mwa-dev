CREATE TABLE loom_routes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  routing_id TEXT NOT NULL,
  loom_node_id INTEGER NOT NULL,
  target_node_id INTEGER NOT NULL,
  mode TEXT NOT NULL DEFAULT 'auto',
  score REAL NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'claimed',
  target_message_id INTEGER,
  receipt_message_id INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX loom_routes_routing_id_idx ON loom_routes (routing_id);
