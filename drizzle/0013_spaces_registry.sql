CREATE TABLE space_registry (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  description_source TEXT NOT NULL DEFAULT 'registry',
  category TEXT NOT NULL DEFAULT 'Other',
  status TEXT NOT NULL DEFAULT 'active',
  notes TEXT NOT NULL DEFAULT '',
  pinned INTEGER NOT NULL DEFAULT 0,
  runtime TEXT NOT NULL DEFAULT '',
  placement TEXT NOT NULL DEFAULT 'library',
  present INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);
