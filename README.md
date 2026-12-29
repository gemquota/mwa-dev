# mwa-dev

Development clone of the Mwa hub space (sidebar name "Mwa", slug `muse`),
copied 2026-12-29 from the live space source at `~/workspace/ts-spaces/muse`
(newest build; the `~/workspace/muse-push-after-toggle` and
`~/workspace/mwa-dev-repo` snapshots were older, 22 Dec, and were not used).

- Name and slug are exactly `mwa-dev` (space.json, page title).
- Client, server actions, schema, migrations (0001–0018) and assets are a
  verbatim copy of Mwa at copy time: chats/threads, spaces registry, feed,
  ideas, goals, connectors, library/files, nested folders/cloths, GitHub
  sync UI (mwa-pub / mwa-dev repo lanes) and integration bridge.
- `app.db` starts as a snapshot (SQLite VACUUM INTO) of Mwa's data at copy
  time and diverges independently from here. No blobs existed in the
  original.
- Known partial identity: internal integration/sync records and agent-task
  prompts copied verbatim still self-reference the original slug `muse`
  (integration spaceId, mailbox poll / branch-op prompts, catalog entry for
  Mwa). Repoint those before using integration poll or branch ops from this
  clone, or they will address the original space. The spaces registry data
  likewise describes the sidebar as of copy time and does not yet list
  `mwa-dev` / `mwa-pub` themselves.
- Sibling `mwa-pub` placeholder and any repo pushes are separate work, not
  part of this space.
