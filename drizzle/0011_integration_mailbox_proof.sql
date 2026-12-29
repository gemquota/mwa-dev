ALTER TABLE integration_commands ADD COLUMN mailbox_path TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE integration_commands ADD COLUMN mailbox_hash TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE integration_commands ADD COLUMN envelope_hash TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE integration_commands ADD COLUMN mailbox_verified_at TEXT NOT NULL DEFAULT '';
