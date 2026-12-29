-- GitHub sync lanes repoint to the exact-naming repos (2026-12-30):
-- mwa-pub = gemquota/mwa-pub (was gemquota/muse), mwa-dev =
-- gemquota/mwa-dev (was gemquota/muse-dev). Branch records and the
-- sync log carry over under the new repo names (lane continuity;
-- parked/requested feature-branch records survive, active records
-- re-verify against GitHub on the next sync). Tracked commits and
-- recorded baselines were derived from the old repos, so they are
-- cleared rather than misattributed — the next sync repopulates
-- them from the new repos. Meta keys move github_muse_* ->
-- github_mwa_pub_* / github_muse_dev_* -> github_mwa_dev_* by
-- clearing the old derived values and stamping the repoint note.
UPDATE github_branches SET repo = 'gemquota/mwa-pub', head_sha = '' WHERE repo = 'gemquota/muse';
--> statement-breakpoint
UPDATE github_branches SET repo = 'gemquota/mwa-dev', head_sha = '' WHERE repo = 'gemquota/muse-dev';
--> statement-breakpoint
UPDATE github_sync_log SET repo = 'gemquota/mwa-pub' WHERE repo = 'gemquota/muse';
--> statement-breakpoint
UPDATE github_sync_log SET repo = 'gemquota/mwa-dev' WHERE repo = 'gemquota/muse-dev';
--> statement-breakpoint
DELETE FROM github_commits WHERE repo IN ('gemquota/muse', 'gemquota/muse-dev');
--> statement-breakpoint
DELETE FROM meta WHERE key = 'github_live_lanes' OR key LIKE 'github_muse\_%' ESCAPE '\';
--> statement-breakpoint
INSERT INTO meta (key, value) VALUES
  ('github_mwa_pub_sync_note', 'Repointed 2026-12-30: mwa-pub now syncs gemquota/mwa-pub (was gemquota/muse). Old baseline/commits cleared; press Sync repos to set the new baseline.'),
  ('github_mwa_dev_sync_note', 'Repointed 2026-12-30: mwa-dev now syncs gemquota/mwa-dev (was gemquota/muse-dev). Old baseline/commits cleared; press Sync repos to check the new repo.')
ON CONFLICT(key) DO UPDATE SET value = excluded.value;
--> statement-breakpoint
INSERT INTO github_sync_log (repo, kind, detail, evidence, created_at) VALUES
  ('gemquota/mwa-pub', 'repoint', 'mwa-pub lane repointed gemquota/muse -> gemquota/mwa-pub; branch records carried over, old baseline and tracked commits cleared for re-sync.', 'Exact-naming repos created 2026-12-29; live check 2026-12-30', CAST(strftime('%s', 'now') AS INTEGER) * 1000),
  ('gemquota/mwa-dev', 'repoint', 'mwa-dev lane repointed gemquota/muse-dev -> gemquota/mwa-dev; branch records carried over, old baseline and tracked commits cleared for re-sync.', 'Exact-naming repos created 2026-12-29; live check 2026-12-30', CAST(strftime('%s', 'now') AS INTEGER) * 1000);
