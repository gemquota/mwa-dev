CREATE TABLE github_branches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo TEXT NOT NULL DEFAULT 'gemquota/muse',
  name TEXT NOT NULL,
  base TEXT NOT NULL DEFAULT 'main',
  head_sha TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  note TEXT NOT NULL DEFAULT '',
  evidence TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE github_commits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo TEXT NOT NULL DEFAULT 'gemquota/muse',
  sha TEXT NOT NULL,
  branch TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  author TEXT NOT NULL DEFAULT '',
  committed_at TEXT NOT NULL DEFAULT '',
  recorded_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE github_sync_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo TEXT NOT NULL DEFAULT 'gemquota/muse',
  kind TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  evidence TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX github_branches_repo_name ON github_branches (repo, name);
--> statement-breakpoint
CREATE UNIQUE INDEX github_commits_repo_sha ON github_commits (repo, sha);
