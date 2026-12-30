// Export the live Space hub database to the hosted-server import
// document ({hub, messages}). Run locally only; the output contains
// Dayne's real private data and must go straight to the hosted
// import endpoint over HTTPS — never commit it, never paste it.
//
//   bun scripts/export-hosted-state.mjs app.db /tmp/mwa-import.json
//
// Excluded by design: integration bridge tables, connector
// operations, file preview contents, integration config meta, and
// credential-shaped node meta (linkNonce, blob keys). Included:
// nodes, messages, cloths, folders, feed, milestones, work, drawer
// state, layout orders, spaces registry, GitHub sync records and
// the files snapshot listing.

import { Database } from "bun:sqlite";
import { writeFileSync } from "node:fs";

const [dbPath, outPath] = process.argv.slice(2);
if (!dbPath || !outPath) {
  console.error("usage: bun scripts/export-hosted-state.mjs <app.db> <out.json>");
  process.exit(1);
}

const db = new Database(dbPath, { readonly: true });
const all = (sql, ...params) => db.query(sql).all(...params);
const iso = (ms) => (ms == null ? null : new Date(ms).toISOString());
const parse = (raw, fallback) => {
  try {
    const v = JSON.parse(raw ?? "");
    return v ?? fallback;
  } catch {
    return fallback;
  }
};

const meta = new Map(all("select key, value from meta").map((r) => [r.key, r.value]));

const folders = all("select * from folders order by sort, name").map((f) => ({
  id: f.id, parentId: f.parent_id, name: f.name, color: f.color, sort: f.sort,
}));

const cloths = all("select * from cloths order by sort, name").map((c) => ({
  id: c.id, kind: c.kind, parentId: c.parent_id, name: c.name, sort: c.sort,
  width: c.width, tileW: c.tile_w, tileH: c.tile_h,
  nestedW: c.nested_w, nestedH: c.nested_h, threadDots: c.thread_dots,
  createdAt: iso(c.created_at), updatedAt: iso(c.updated_at),
}));

const nodes = all("select * from nodes order by pinned desc, updated_at desc").map((n) => {
  const m = parse(n.meta, {});
  delete m.linkNonce;
  delete m.thumbBlobKey;
  delete m.iconBlobKey;
  return {
    id: n.id, kind: n.kind, folderId: n.folder_id, title: n.title,
    body: n.body, status: n.status, externalKey: n.external_key,
    url: n.url, pinned: n.pinned === 1, archived: n.archived === 1,
    meta: JSON.stringify(m), sort: n.sort,
    thumbUrl: null, iconUrl: null,
    createdAt: iso(n.created_at), updatedAt: iso(n.updated_at),
  };
});

const feedItems = all(
  "select * from feed_items order by fetched_at desc, id desc limit 300",
).map((f) => ({
  id: f.id, topicId: f.topic_id, title: f.title, url: f.url,
  source: f.source, snippet: f.snippet, publishedAt: f.published_at,
  state: f.state, sort: f.sort, tileW: f.tile_w, tileH: f.tile_h,
  fetchedAt: iso(f.fetched_at),
}));

const milestones = all("select * from milestones order by sort, id").map((m) => ({
  id: m.id, nodeId: m.node_id, title: m.title, done: m.done === 1,
}));

const workItems = all("select * from work_items order by updated_at desc, id desc").map((w) => ({
  id: w.id, nodeId: w.node_id, title: w.title, status: w.status,
  detail: w.detail, source: w.source, externalKey: w.external_key,
  priority: ["low", "normal", "high", "urgent"].includes(w.priority) ? w.priority : "normal",
  progress: Math.max(0, Math.min(100, w.progress ?? 0)),
  dueAt: w.due_at, parentKey: w.parent_key,
  tags: Array.isArray(parse(w.tags, {}).items) ? parse(w.tags, {}).items : [],
  evidence: w.evidence ?? "", startedAt: w.started_at,
  completedAt: w.completed_at,
  createdAt: iso(w.created_at), updatedAt: iso(w.updated_at),
}));

const drawerItems = all("select * from drawer_items order by sort, id").map((r) => ({
  id: r.id, kind: r.kind, text: r.text, targetType: r.target_type,
  targetRef: r.target_ref, icon: r.icon, sort: r.sort,
}));

const layoutOrders = {};
for (const [key, value] of meta) {
  if (!key.startsWith("layout_order:")) continue;
  const ids = parse(value, []);
  if (Array.isArray(ids)) {
    layoutOrders[key.slice("layout_order:".length)] = [
      ...new Set(ids.filter((s) => typeof s === "string" && s.length > 0)),
    ];
  }
}

const idList = (key) => {
  const v = parse(meta.get(key), []);
  return Array.isArray(v) ? [...new Set(v.filter((x) => Number.isInteger(x)))] : [];
};
const collapsedRaw = parse(meta.get("drawer_special_collapsed"), {});
const drawerSpecial = {
  collapsed: {
    chat: collapsedRaw.chat !== false,
    space: collapsedRaw.space !== false,
  },
  hiddenChatIds: idList("drawer_special_hidden_chats"),
  hiddenSpaceIds: idList("drawer_special_hidden_spaces"),
  chatOrder: idList("drawer_special_order_chats"),
  spaceOrder: idList("drawer_special_order_spaces"),
};

const drawerOrderParse = (key, defaults) => {
  const stored = parse(meta.get(key), []);
  const kept = Array.isArray(stored)
    ? [...new Set(stored.filter((s) => defaults.includes(s)))]
    : [];
  return [...kept, ...defaults.filter((s) => !kept.includes(s))];
};
const drawerOrder = {
  muse: drawerOrderParse("drawer_muse_order", [
    "feed", "ideas", "goals", "network", "spaces", "channels", "settings",
  ]),
  space: drawerOrderParse("drawer_space_order", [
    "home", "work", "work-queue", "chat", "connectors", "library",
    "files", "organise",
  ]),
};

const loomNode = nodes.find((n) => parse(n.meta, {}).loomTier === "omniloom");
const threading = {
  lastRecipients: (() => {
    const v = parse(meta.get("last_recipients"), []);
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  })(),
  loomChatId: loomNode?.id ?? null,
};

const syncRows = workItems.filter(
  (w) => w.source === "sync" && (w.externalKey ?? "").startsWith("sync:"),
);
const filesVersion = Number(meta.get("files_version") ?? "0") || 0;
const fileEntries = filesVersion > 0
  ? all("select * from file_entries where version = ? order by path", filesVersion)
  : [];

const sync = {
  catalogAsOf: meta.get("catalog_as_of") ?? new Date().toISOString().slice(0, 10),
  lastSyncAt: meta.get("last_sync_at") ?? null,
  lastSyncSource: "hosted-import",
  syncPendingAt: null,
  syncError: meta.get("sync_error") || null,
  syncErrorAt: meta.get("sync_error_at") || null,
  chatsSyncedAt: meta.get("chats_synced_at") || null,
  chatDiscoveryPendingAt: null,
  chatsAddedLast: Number.isFinite(Number(meta.get("chats_added_last")))
    ? Number(meta.get("chats_added_last"))
    : null,
  lastChatSyncAt: meta.get("last_chat_sync_at") ?? null,
  chatSyncPendingAt: null,
  chatSyncError: meta.get("chat_sync_error") || null,
  chatSyncErrorAt: meta.get("chat_sync_error_at") || null,
  pendingOutbound: 0,
  failedOutbound: 0,
  gangQueueOpen: 0,
  gangQueueTotal: 0,
  linkedChats: 0,
  peerChats: 0,
  communicaeChats: 0,
  chatSyncThreads: syncRows.length,
  chatSyncDone: syncRows.filter((w) => w.status === "done").length,
  chatSyncBlocked: syncRows.filter((w) => w.status === "blocked").length,
  chatSyncFailed: syncRows.filter((w) => w.status === "failed").length,
  chatSyncActive: 0,
  filesEntries: fileEntries.length,
  filesAsOf: meta.get("files_as_of") ?? null,
};

const spaces = all("select * from space_registry where present = 1 order by name").map((s) => ({
  id: s.id,
  slug: s.slug,
  name: s.name,
  description: s.slug === "court" ? "" : s.description,
  description_source: s.description_source,
  runtime: s.runtime,
  placement: s.placement,
  category: s.category,
  status: s.status,
  notes: s.slug === "court" ? "" : s.notes,
  pinned: s.pinned === 1,
  updated_at: iso(s.updated_at),
}));

const githubRepo = (repo, role, key) => ({
  repo, role, label: repo,
  baseVersion: meta.get(`github_${key}_base_version`) ?? "",
  liveVersion: meta.get(`github_${key}_live_version`) ?? "",
  repoHead: meta.get(`github_${key}_repo_head`) ?? "",
  lastSyncAt: meta.get(`github_${key}_last_sync_at`) ?? "",
  syncPendingAt: "",
  syncNote: meta.get(`github_${key}_sync_note`) ?? "",
  liveHead: "", liveHeadMessage: "", liveHeadAt: "",
  defaultBranch: "main", liveBranchCount: 0, liveBranches: [],
  liveFetchedAt: "", liveError: "", empty: false, behindBy: null,
});
const github = {
  repos: [
    githubRepo("gemquota/mwa-pub", "public", "mwa_pub"),
    githubRepo("gemquota/mwa-dev", "dev", "mwa_dev"),
  ],
  branches: all("select * from github_branches order by repo, name").map((b) => ({
    id: b.id, repo: b.repo, name: b.name, base: b.base,
    headSha: b.head_sha, status: b.status, note: b.note,
    evidence: b.evidence, updatedAt: iso(b.updated_at),
    onGithub: false, githubSha: "",
  })),
  commits: all("select * from github_commits order by committed_at desc").map((c) => ({
    id: c.id, repo: c.repo, sha: c.sha, branch: c.branch,
    message: c.message, author: c.author, committedAt: c.committed_at,
  })),
  log: all("select * from github_sync_log order by created_at desc limit 50").map((l) => ({
    id: l.id, repo: l.repo, kind: l.kind, detail: l.detail,
    evidence: l.evidence, createdAt: iso(l.created_at),
  })),
  canAct: false,
};

const files = {
  asOf: meta.get("files_as_of") ?? null,
  source: meta.get("files_source") ?? "hosted-import",
  version: filesVersion,
  totals: parse(meta.get("files_totals"), { files: 0, dirs: 0 }),
  roots: parse(meta.get("files_roots"), []),
  refreshPendingAt: null,
  lastError: meta.get("files_last_error") ?? "",
  entries: fileEntries.map((r) => ({
    path: r.path, parent: r.parent, name: r.name, type: r.type,
    size: r.size, mtime: r.mtime,
  })),
};

const messages = {};
let messageCount = 0;
for (const m of all("select * from messages order by node_id, id")) {
  (messages[m.node_id] ??= []).push({
    id: m.id, role: m.role, body: m.body, kind: m.kind,
    payload: m.payload, imported: m.imported === 1,
    state: m.state, createdAt: iso(m.created_at),
  });
  messageCount += 1;
}

const maxId = (rows) => rows.reduce((a, r) => Math.max(a, r.id), 1000);
const hub = {
  version: 1,
  folders, cloths, nodes, feedItems, milestones, workItems, drawerItems,
  layoutOrders,
  drawerHidden: (() => {
    const v = parse(meta.get("drawer_hidden"), []);
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  })(),
  drawerLabels: parse(meta.get("drawer_labels"), {}),
  drawerSpecial, drawerOrder, threading, sync, spaces, github, files,
  routedIds: [],
  seq: {
    node: maxId(nodes), folder: maxId(folders), cloth: maxId(cloths),
    milestone: maxId(milestones), work: maxId(workItems),
    drawerItem: maxId(drawerItems),
    message: all("select coalesce(max(id),1000) as m from messages")[0].m,
    branch: maxId(github.branches),
  },
};

writeFileSync(outPath, JSON.stringify({ hub, messages }));
console.log(
  `exported nodes=${nodes.length} cloths=${cloths.length} messages=${messageCount} ` +
  `spaces=${spaces.length} files=${fileEntries.length} -> ${outPath}`,
);
