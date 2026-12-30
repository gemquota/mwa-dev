// Mwa hub schema (slug: muse).
//
// One unified `nodes` table holds every kind of thing Muse manages —
// spaces, chats, ideas, goals, connectors, library items and feed topics —
// so any of them can be filed into the same nested `folders` tree, pinned,
// archived and searched uniformly. Kind-specific fields live in `meta`
// (JSON): goal progress/target date, connector status date, space slug
// placement, etc.

import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const folders = sqliteTable("folders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  parentId: integer("parent_id"),
  name: text("name").notNull(),
  color: text("color").notNull().default(""),
  sort: integer("sort").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const NODE_KINDS = [
  "space",
  "chat",
  "idea",
  "goal",
  "connector",
  "library",
  "feed_topic",
] as const;
export type NodeKind = (typeof NODE_KINDS)[number];

export const nodes = sqliteTable("nodes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind", { enum: NODE_KINDS }).notNull(),
  folderId: integer("folder_id"),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  status: text("status").notNull().default(""),
  externalKey: text("external_key"),
  url: text("url").notNull().default(""),
  pinned: integer("pinned").notNull().default(0),
  archived: integer("archived").notNull().default(0),
  meta: text("meta").notNull().default("{}"),
  sort: integer("sort").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const messages = sqliteTable("messages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  nodeId: integer("node_id").notNull(),
  role: text("role", { enum: ["user", "assistant", "system"] }).notNull(),
  body: text("body").notNull().default(""),
  // text | questionnaire | work — cards carry their form/proposal in payload.
  kind: text("kind", { enum: ["text", "questionnaire", "work"] })
    .notNull()
    .default("text"),
  payload: text("payload").notNull().default("{}"),
  // Imported real Muse history: dedupe key + read-only imported flag.
  externalKey: text("external_key"),
  imported: integer("imported").notNull().default(0),
  state: text("state", { enum: ["done", "pending", "failed"] })
    .notNull()
    .default("done"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const feedItems = sqliteTable("feed_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  topicId: integer("topic_id").notNull(),
  title: text("title").notNull(),
  url: text("url").notNull().default(""),
  source: text("source").notNull().default(""),
  snippet: text("snippet").notNull().default(""),
  publishedAt: text("published_at"),
  state: text("state", { enum: ["new", "saved", "dismissed"] })
    .notNull()
    .default("new"),
  sort: integer("sort").notNull().default(0),
  tileW: integer("tile_w").notNull().default(1),
  tileH: integer("tile_h").notNull().default(1),
  fetchedAt: integer("fetched_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const milestones = sqliteTable("milestones", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  nodeId: integer("node_id").notNull(),
  title: text("title").notNull(),
  done: integer("done").notNull().default(0),
  sort: integer("sort").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const WORK_STATUSES = [
  "queued",
  "working",
  "blocked",
  "done",
  "failed",
  "proposed",
  "accepted",
  "denied",
  "cancelled",
] as const;
export type WorkStatus = (typeof WORK_STATUSES)[number];

// Tracked work is a small task graph: stable keys, parent/child grouping,
// priority, progress, due dates, tags and completion evidence. Agent reports
// are append/update events on the same stable task identity.
export const workItems = sqliteTable("work_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  nodeId: integer("node_id"),
  title: text("title").notNull(),
  status: text("status", { enum: WORK_STATUSES }).notNull().default("queued"),
  detail: text("detail").notNull().default(""),
  // agent | card | sync | edit | system
  source: text("source").notNull().default("agent"),
  // Stable key for upserts (e.g. "msg:123", agent-chosen slug).
  externalKey: text("external_key"),
  // Hierarchical task management. parentKey references another work item's externalKey.
  priority: text("priority").notNull().default("normal"),
  progress: integer("progress").notNull().default(0),
  dueAt: text("due_at"),
  parentKey: text("parent_key"),
  // JSON {"items":[...]} — matches migration 0006's default and the parser.
  tags: text("tags").notNull().default('{"items":[]}'),
  evidence: text("evidence").notNull().default(""),
  startedAt: text("started_at"),
  completedAt: text("completed_at"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Files tab (read-only v1): agent-pushed snapshot of ~/workspace + ~/memory.
// Rows carry a snapshot version; a refresh inserts the new version, flips
// the version pointer in `meta`, then deletes the old rows — readers only
// ever see one complete snapshot, and a bad scan keeps the last good one.
// Secrets are excluded at scan time and re-filtered on ingest; file
// content is never stored by the snapshot, only by an explicit preview.
export const fileEntries = sqliteTable("file_entries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  version: integer("version").notNull(),
  path: text("path").notNull(),
  parent: text("parent").notNull().default(""),
  name: text("name").notNull(),
  type: text("type", { enum: ["dir", "file", "symlink"] }).notNull(),
  size: integer("size"),
  mtime: text("mtime"),
});

export const filePreviews = sqliteTable("file_previews", {
  path: text("path").primaryKey(),
  state: text("state", { enum: ["pending", "done", "failed"] })
    .notNull()
    .default("pending"),
  content: text("content").notNull().default(""),
  truncated: integer("truncated").notNull().default(0),
  note: text("note").notNull().default(""),
  fetchedAt: integer("fetched_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Custom left-drawer items Dayne adds himself: a text label, a line
// divider, an empty spacer divider, or a shortcut to a section, node
// (space/chat/idea/goal/library/connector/feed topic) or folder —
// target_type/target_ref name the destination, text is the label.
// They sit in the same unified long-press order as the Muse entries,
// this Space's entries and the folder tree (layout group
// `items:drawer`, ids `custom:<id>`). Built-in entries Dayne removes
// are recorded in meta `drawer_hidden` (entry ids), so sync/reload
// never resurrects them; re-adding or restoring clears the record.
export const DRAWER_ITEM_KINDS = ["text", "line", "space", "shortcut"] as const;
export type DrawerItemKind = (typeof DRAWER_ITEM_KINDS)[number];

export const drawerItems = sqliteTable("drawer_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind", { enum: DRAWER_ITEM_KINDS }).notNull(),
  text: text("text").notNull().default(""),
  targetType: text("target_type").notNull().default(""),
  targetRef: text("target_ref").notNull().default(""),
  icon: text("icon").notNull().default(""),
  sort: integer("sort").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Bidirectional external integration bridge (2026-12-24). The dedicated
// integration record collection is the ONLY state exported by default —
// never chat content, files or hub nodes. Commands arrive agent-mediated
// from a private GitHub mailbox (no public webhook / Space-action ingress
// exists); every command carries a unique id + idempotency key, an
// allowlisted origin/identity/operation, an optional expected revision
// and an expiry, and moves QUEUED → ACCEPTED → RUNNING → COMPLETED (or
// BLOCKED/FAILED/EXPIRED) with evidence in its ack. Events are an
// append-only log with a monotonic seq for replay/dedupe/reconcile.
// Config (enabled, mailbox repo/branch/path, origin allowlist, export
// scope) and the global revision counter live in `meta`
// (integration_config / integration_revision / integration_* stamps).
export const INTEGRATION_OPERATIONS = [
  "record.upsert",
  "record.delete",
  "snapshot.request",
  "health.ping",
] as const;
export type IntegrationOperation = (typeof INTEGRATION_OPERATIONS)[number];

export const INTEGRATION_STATUSES = [
  "QUEUED",
  "ACCEPTED",
  "RUNNING",
  "COMPLETED",
  "BLOCKED",
  "FAILED",
  "EXPIRED",
] as const;
export type IntegrationStatus = (typeof INTEGRATION_STATUSES)[number];

export const integrationRecords = sqliteTable("integration_records", {
  recordId: text("record_id").primaryKey(),
  data: text("data").notNull().default("{}"),
  revision: integer("revision").notNull().default(0),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  updatedBy: text("updated_by").notNull().default(""),
});

export const integrationCommands = sqliteTable("integration_commands", {
  commandId: text("command_id").primaryKey(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  origin: text("origin").notNull(),
  identity: text("identity").notNull(),
  operation: text("operation").notNull(),
  payload: text("payload").notNull().default("{}"),
  expectedRevision: integer("expected_revision"),
  status: text("status", { enum: INTEGRATION_STATUSES })
    .notNull()
    .default("QUEUED"),
  history: text("history").notNull().default("[]"),
  evidence: text("evidence").notNull().default(""),
  error: text("error").notNull().default(""),
  resultingRevision: integer("resulting_revision"),
  correlationId: text("correlation_id").notNull().default(""),
  createdAt: text("created_at").notNull(),
  expiresAt: text("expires_at").notNull(),
  receivedAt: text("received_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  ackPublishedPath: text("ack_published_path").notNull().default(""),
  // Mailbox-bound viewerless authority (2026-12-24): proof that this
  // envelope was verified byte-identical (canonical hash) against the
  // committed hook/inbox file before an unattended caller could trigger
  // it. mailbox_hash is the SHA-256 of the committed file's raw bytes,
  // envelope_hash of the canonical envelope. Empty = never verified
  // (owner/Gem-delivered); viewerless execution re-verifies live anyway.
  mailboxPath: text("mailbox_path").notNull().default(""),
  mailboxHash: text("mailbox_hash").notNull().default(""),
  envelopeHash: text("envelope_hash").notNull().default(""),
  mailboxVerifiedAt: text("mailbox_verified_at").notNull().default(""),
});

export const integrationEvents = sqliteTable("integration_events", {
  seq: integer("seq").primaryKey({ autoIncrement: true }),
  eventId: text("event_id").notNull().unique(),
  entity: text("entity").notNull(),
  operation: text("operation").notNull(),
  revision: integer("revision").notNull(),
  payload: text("payload").notNull().default("{}"),
  correlationId: text("correlation_id").notNull().default(""),
  createdAt: text("created_at").notNull(),
  publishedPath: text("published_path").notNull().default(""),
});

// Cloths & tapestries (2026-12-29): a cloth is a named, nestable
// group of threads (thread membership is meta.clothId on the chat
// node, one cloth per thread so counts agree); a tapestry is a
// meta-group that cloths (and tapestries) nest inside. One table,
// kind distinguishes them; parent rules are enforced in actions
// (cloth parent: cloth|tapestry|null; tapestry parent:
// tapestry|null; no cycles).
export const CLOTH_KINDS = ["cloth", "tapestry"] as const;
export type ClothKind = (typeof CLOTH_KINDS)[number];

export const cloths = sqliteTable("cloths", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  kind: text("kind", { enum: CLOTH_KINDS }).notNull().default("cloth"),
  parentId: integer("parent_id"),
  name: text("name").notNull(),
  sort: integer("sort").notNull().default(0),
  // Row width as a percent of the panel (35-100), set by the resize
  // handle — same less-than-full-width sizing as thread rows.
  width: integer("width").notNull().default(100),
  // Grid tile span in the chats list/grid, where cloths and
  // tapestries sit as entries alongside threads (2026-12-30).
  // Border model: a cloth is just a border around its threads, a
  // tapestry a further border around cloths; an empty cloth or
  // tapestry defaults to one tile (1x1, square like a thread),
  // grows to wrap its contents as they are filed/nested in, and
  // can shrink to a quarter cell (0.5x0.5) — the condensed form
  // with the loom centred and thread dots around it.
  tileW: real("tile_w").notNull().default(1),
  tileH: real("tile_h").notNull().default(1),
  // Nested miniature span inside a parent cloth/tapestry, in the
  // contents grid (1 = one standard square tile, 0.5 = quarter
  // cell). Null = never resized nested: one tile wide, height
  // fits the contents (an empty nested cloth renders 1x1).
  // Threads carry the same pair in node meta (nestedW/nestedH,
  // default 1x1) via setThreadNestedSize.
  nestedW: real("nested_w"),
  nestedH: real("nested_h"),
  // Quarter-cell condensed form: show a little dot/icon around
  // the centred loom for each thread inside (1 = show, default).
  threadDots: integer("thread_dots").notNull().default(1),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// Loom routing ledger (2026-12-31, ChatGPT review fix): one row
// per route, claimed by stable routing_id BEFORE delivery so
// scope is enforced server-side at delivery time (not just at
// receipt) and a retry with the same routing_id can never
// deliver twice. status: claimed -> delivered (target message
// stored, receipt written) or failed (nothing stored; the same
// routing_id may retry). target_message_id / receipt_message_id
// pin the exact rows the route produced.
export const LOOM_ROUTE_STATUSES = ["claimed", "delivered", "failed"] as const;
export type LoomRouteStatus = (typeof LOOM_ROUTE_STATUSES)[number];

export const loomRoutes = sqliteTable(
  "loom_routes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    routingId: text("routing_id").notNull(),
    loomNodeId: integer("loom_node_id").notNull(),
    targetNodeId: integer("target_node_id").notNull(),
    mode: text("mode", { enum: ["suggested", "auto", "manual"] })
      .notNull()
      .default("auto"),
    score: real("score").notNull().default(0),
    reason: text("reason").notNull().default(""),
    text: text("text").notNull().default(""),
    status: text("status", { enum: LOOM_ROUTE_STATUSES })
      .notNull()
      .default("claimed"),
    targetMessageId: integer("target_message_id"),
    receiptMessageId: integer("receipt_message_id"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [uniqueIndex("loom_routes_routing_id_idx").on(t.routingId)],
);

export const meta = sqliteTable("meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

// Spaces registry (incorporated from the standalone Spaces Space,
// 2026-12-27): the comprehensive catalog record per space — placement
// (sidebar/library), category, status, notes, pin, runtime, presence —
// reconciled by syncCatalog (contract preserved exactly from the Spaces
// Space so heartbeat repoints here) while user edits survive. Catalog
// facts (catalog_as_of / last sync) live in `meta` under registry_* keys.
// Court: name/icon/placement only, description forced blank everywhere.
export const REGISTRY_CATEGORIES = [
  "Simulations",
  "Building spaces",
  "Personal & comms",
  "Tools & research",
  "Gang organs",
  "Other",
] as const;
export const REGISTRY_STATUSES = ["active", "parked", "retired"] as const;
export const REGISTRY_PLACEMENTS = ["sidebar", "library"] as const;

export const spaceRegistry = sqliteTable("space_registry", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  descriptionSource: text("description_source", {
    enum: ["space.json", "registry", "user"],
  })
    .notNull()
    .default("registry"),
  category: text("category", { enum: REGISTRY_CATEGORIES })
    .notNull()
    .default("Other"),
  status: text("status", { enum: REGISTRY_STATUSES })
    .notNull()
    .default("active"),
  notes: text("notes").notNull().default(""),
  pinned: integer("pinned").notNull().default(0),
  runtime: text("runtime").notNull().default(""),
  placement: text("placement", { enum: REGISTRY_PLACEMENTS })
    .notNull()
    .default("library"),
  present: integer("present").notNull().default(1),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// GitHub repo sync (2026-12-27, Dayne correction): actual repo sync for
// Mwa itself — mwa-pub (gemquota/mwa-pub) + mwa-dev (gemquota/mwa-dev) — branch lanes/records, commit tracker, feature-branch
// management records and a sync log. The Space cannot call GitHub
// directly with Dayne's credentials; sync/branch ops are agent-mediated
// (spawnTask -> GitHub connector -> recordGithubSync /
// recordBranchOpResult callbacks with evidence). Records therefore show
// requested/parked/refused honestly until a result lands — never
// fake-synced. Version lines (base/live/repo) live in `meta`
// (github_* keys).
export const GITHUB_BRANCH_STATUSES = [
  "active",
  "requested",
  "merged",
  "parked",
  "refused",
  "deleted",
] as const;

export const GITHUB_REPOS = ["gemquota/mwa-pub", "gemquota/mwa-dev"] as const;

export const githubBranches = sqliteTable(
  "github_branches",
  {
  id: integer("id").primaryKey({ autoIncrement: true }),
  repo: text("repo", { enum: GITHUB_REPOS }).notNull().default("gemquota/mwa-pub"),
  name: text("name").notNull(),
  base: text("base").notNull().default("main"),
  headSha: text("head_sha").notNull().default(""),
  status: text("status", { enum: GITHUB_BRANCH_STATUSES })
    .notNull()
    .default("active"),
  note: text("note").notNull().default(""),
  evidence: text("evidence").notNull().default(""),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  },
  (t) => [uniqueIndex("github_branches_repo_name").on(t.repo, t.name)],
);

export const githubCommits = sqliteTable(
  "github_commits",
  {
  id: integer("id").primaryKey({ autoIncrement: true }),
  repo: text("repo", { enum: GITHUB_REPOS }).notNull().default("gemquota/mwa-pub"),
  sha: text("sha").notNull(),
  branch: text("branch").notNull().default(""),
  message: text("message").notNull().default(""),
  author: text("author").notNull().default(""),
  committedAt: text("committed_at").notNull().default(""),
  recordedAt: integer("recorded_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  },
  (t) => [uniqueIndex("github_commits_repo_sha").on(t.repo, t.sha)],
);

export const githubSyncLog = sqliteTable("github_sync_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  repo: text("repo", { enum: GITHUB_REPOS }).notNull().default("gemquota/mwa-pub"),
  kind: text("kind").notNull(),
  detail: text("detail").notNull().default(""),
  evidence: text("evidence").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

// --- Synced from gemquota/muse main ba7ff56 (2026-12-27) ---
// Cross-system references are mappings, not copies of the source records.
// Credentials and authorization claims must never be stored in these rows.
export const integrationLinks = sqliteTable(
  "integration_links",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    localSystem: text("local_system").notNull().default("muse"),
    localType: text("local_type").notNull(),
    localId: text("local_id").notNull(),
    externalSystem: text("external_system").notNull(),
    externalType: text("external_type").notNull(),
    externalId: text("external_id").notNull(),
    relationship: text("relationship").notNull().default("references"),
    syncPolicy: text("sync_policy", {
      enum: ["reference_only", "inbound_projection", "bidirectional_controlled"],
    }).notNull().default("reference_only"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("integration_links_unique_pair_idx").on(
      table.localSystem,
      table.localType,
      table.localId,
      table.externalSystem,
      table.externalType,
      table.externalId,
      table.relationship,
    ),
    index("integration_links_external_lookup_idx").on(
      table.externalSystem,
      table.externalType,
      table.externalId,
    ),
  ],
);

export const INTEGRATION_OUTBOX_STATES = [
  "pending",
  "processing",
  "delivered",
  "dead_letter",
] as const;
export type IntegrationOutboxState =
  (typeof INTEGRATION_OUTBOX_STATES)[number];

// Transactional outbox. Producers append an event in the same database
// transaction as the source-state mutation. Payloads must be minimized and
// must not contain credentials or full privileged task instructions.
export const integrationOutbox = sqliteTable(
  "integration_outbox",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    eventId: text("event_id").notNull(),
    eventType: text("event_type").notNull(),
    schemaVersion: text("schema_version").notNull().default("1"),
    aggregateType: text("aggregate_type").notNull(),
    aggregateId: text("aggregate_id").notNull(),
    aggregateSequence: integer("aggregate_sequence"),
    correlationId: text("correlation_id").notNull().default(""),
    idempotencyKey: text("idempotency_key").notNull(),
    payloadJson: text("payload_json").notNull().default("{}"),
    state: text("state", { enum: INTEGRATION_OUTBOX_STATES })
      .notNull()
      .default("pending"),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(8),
    leaseToken: text("lease_token"),
    leaseExpiresAt: integer("lease_expires_at", { mode: "timestamp_ms" }),
    nextAttemptAt: integer("next_attempt_at", { mode: "timestamp_ms" }),
    lastError: text("last_error").notNull().default(""),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    deliveredAt: integer("delivered_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    uniqueIndex("integration_outbox_event_id_idx").on(table.eventId),
    uniqueIndex("integration_outbox_idempotency_idx").on(table.idempotencyKey),
    index("integration_outbox_pending_idx").on(
      table.state,
      table.nextAttemptAt,
      table.id,
    ),
    index("integration_outbox_aggregate_idx").on(
      table.aggregateType,
      table.aggregateId,
      table.aggregateSequence,
    ),
  ],
);

// Normalized inbound event ledger. Provider signatures must be verified by
// the ingress adapter before this action is called; this table is not a
// public webhook authentication mechanism. Raw payloads are bounded and
// must not contain credentials, tokens, OTPs or payment data.
export const integrationInbox = sqliteTable(
  "integration_inbox",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    source: text("source").notNull(),
    providerEventId: text("provider_event_id").notNull(),
    eventType: text("event_type").notNull(),
    schemaVersion: text("schema_version").notNull().default("1"),
    payloadJson: text("payload_json").notNull().default("{}"),
    receivedAt: integer("received_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    processedAt: integer("processed_at", { mode: "timestamp_ms" }),
    nextAttemptAt: integer("next_attempt_at", { mode: "timestamp_ms" }),
    maxAttempts: integer("max_attempts").notNull().default(8),
    attempts: integer("attempts").notNull().default(0),
    leaseToken: text("lease_token"),
    leaseExpiresAt: integer("lease_expires_at", { mode: "timestamp_ms" }),
    state: text("state", { enum: ["received", "processing", "processed", "rejected"] })
      .notNull()
      .default("received"),
    error: text("error").notNull().default(""),
  },
  (table) => [
    uniqueIndex("integration_inbox_source_event_idx").on(
      table.source,
      table.providerEventId,
    ),
    index("integration_inbox_state_received_idx").on(
      table.state,
      table.receivedAt,
      table.id,
    ),
  ],
);


// Prepared outbound connector operations. Approval is bound to the exact
// canonical payload hash; executor success remains verification-pending.
export const CONNECTOR_OPERATION_STATES = [
  "prepared",
  "approved",
  "processing",
  "verification_pending",
  "verified",
  "failed",
  "outcome_unknown",
  "rejected",
  "cancelled",
] as const;
export type ConnectorOperationState = (typeof CONNECTOR_OPERATION_STATES)[number];

export const connectorOperations = sqliteTable(
  "connector_operations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    operationKey: text("operation_key").notNull(),
    connectorKey: text("connector_key").notNull(),
    operation: text("operation").notNull(),
    accountRef: text("account_ref").notNull().default(""),
    destination: text("destination").notNull().default(""),
    permissionScope: text("permission_scope").notNull(),
    risk: text("risk", { enum: ["low", "medium", "high", "critical"] }).notNull(),
    payloadJson: text("payload_json").notNull(),
    payloadSha256: text("payload_sha256").notNull(),
    approvalDigest: text("approval_digest").notNull(),
    status: text("status", { enum: CONNECTOR_OPERATION_STATES }).notNull().default("prepared"),
    approvedDigest: text("approved_digest"),
    approvedAt: integer("approved_at", { mode: "timestamp_ms" }),
    approvedBy: text("approved_by").notNull().default(""),
    nextAttemptAt: integer("next_attempt_at", { mode: "timestamp_ms" }),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    leaseToken: text("lease_token"),
    leaseExpiresAt: integer("lease_expires_at", { mode: "timestamp_ms" }),
    executorIdentity: text("executor_identity").notNull().default(""),
    dispatchedAt: integer("dispatched_at", { mode: "timestamp_ms" }),
    receiptJson: text("receipt_json").notNull().default("{}"),
    outcomeEvidence: text("outcome_evidence").notNull().default(""),
    verifierIdentity: text("verifier_identity").notNull().default(""),
    verifiedAt: integer("verified_at", { mode: "timestamp_ms" }),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  },
  (table) => [
    uniqueIndex("connector_operations_key_idx").on(table.operationKey),
    index("connector_operations_status_expiry_idx").on(table.status, table.expiresAt, table.id),
  ],
);
