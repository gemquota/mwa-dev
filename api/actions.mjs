// mwa-dev demo server (Vercel serverless function).
//
// The live hub runs as a Muse Space: server actions in
// server/src/actions.ts over the Space database, with agent tasks,
// sync and connectors. None of that can run on a public host, and
// the real hub data must never be published. This function is the
// public stand-in Dayne asked for ("set up a server"): it speaks
// the same action protocol as the Space runtime
// (POST {action, args} -> {data} | {error}) and serves a seeded,
// clearly-labelled DEMO hub from memory — sample threads, cloths,
// tapestries, spaces and work, no private data, no secrets, no
// persistence. State lives in the warm function instance and resets
// whenever it recycles; the client banner says so. Actions that
// need the real agent/sync/connectors answer with an honest demo
// refusal instead of faking success.
//
// Served at /api/actions (and /actions via vercel.json rewrite).
// The GitHub Pages client points here cross-origin; CORS allows the
// Pages origin and Vercel preview/production origins only.

const DEMO_NOTE =
  "Demo server: sample data only, held in memory and reset when the function recycles. The real hub is the mwa-dev Space in Muse.";

function now() {
  return new Date().toISOString();
}

let seq = 1000;
const nextId = () => ++seq;

function node(id, kind, title, body, meta, extra = {}) {
  const t = now();
  return {
    id,
    kind,
    folderId: extra.folderId ?? null,
    title,
    body,
    status: extra.status ?? "",
    externalKey: extra.externalKey ?? null,
    url: extra.url ?? "",
    pinned: Boolean(extra.pinned),
    archived: false,
    meta: JSON.stringify(meta),
    sort: extra.sort ?? id,
    thumbUrl: null,
    iconUrl: null,
    createdAt: t,
    updatedAt: t,
  };
}

function seed() {
  seq = 1000;
  const t = now();
  const cloths = [
    { id: 1, kind: "tapestry", parentId: null, name: "Simulations & hub", sort: 1, width: 100, tileW: 3, tileH: 2, nestedW: null, nestedH: null, threadDots: 1, createdAt: t, updatedAt: t },
    { id: 2, kind: "cloth", parentId: 1, name: "Simulations", sort: 1, width: 100, tileW: 2, tileH: 1.5, nestedW: null, nestedH: null, threadDots: 1, createdAt: t, updatedAt: t },
    { id: 3, kind: "cloth", parentId: 1, name: "Building the hub", sort: 2, width: 100, tileW: 2, tileH: 1.5, nestedW: null, nestedH: null, threadDots: 1, createdAt: t, updatedAt: t },
  ];
  const nodes = [
    node(10, "chat", "Omniloom", "Talk here and the message routes to the right thread.", { loom: true, loomTier: "omniloom", icon: "bot" }, { pinned: true }),
    node(11, "chat", "Simulations Loom", "Router for the Simulations cloth.", { loom: true, loomTier: "loom", loomClothId: 2, clothId: 2, icon: "bot" }),
    node(12, "chat", "Neural Boids", "Flocking agents with small neural controllers; parity and FPS proof live here.", { clothId: 2, icon: "brain" }),
    node(13, "chat", "VEPA particles", "Particle sandbox experiments — energy audits, emergence claims kept honest.", { clothId: 2, icon: "atom" }),
    node(14, "chat", "Alien Ecology", "Flora and fauna simulation; every organism visible, counts match the alive count.", { clothId: 2, icon: "leaf" }),
    node(15, "chat", "Hub building", "Threads grid, cloths and tapestries, loom routing — the mwa-dev build itself.", { clothId: 3, icon: "flask" }),
    node(16, "chat", "Deploy & review", "GitHub pushes, Pages publishing, outside review rounds and their fixes.", { clothId: 3, icon: "rocket" }),
    node(20, "space", "Neural Boids", "Artificial-life flocking simulation.", { icon: "brain" }, { status: "active" }),
    node(21, "space", "VEPA", "Particle sandbox.", { icon: "atom" }, { status: "active" }),
    node(22, "space", "Alien Ecology", "Ecosystem simulation.", { icon: "leaf" }, { status: "active" }),
    node(23, "space", "Gang KB", "Structured knowledge base.", { icon: "database" }, { status: "active" }),
    node(24, "space", "mwa-dev", "This hub, development clone. You are looking at its public demo server.", { icon: "flask" }, { status: "active" }),
    node(30, "idea", "Chunk-based infinite worlds", "Preload simulation chunks around the camera; world grows as you move.", { icon: "globe" }, { status: "developing" }),
    node(31, "goal", "ALIFE 2027 entry", "Neural Boids workshop paper first, VEPA second.", { icon: "target" }, { status: "active" }),
    node(32, "connector", "GitHub", "Repository pushes and review issues.", { icon: "database" }, { status: "connected" }),
    node(33, "connector", "Vercel", "Hosts this demo server.", { icon: "rocket" }, { status: "connected" }),
    node(34, "library", "Demo server notes", DEMO_NOTE, { icon: "star" }, { status: "saved" }),
    node(35, "feed_topic", "Artificial life", "ALIFE, simulations and deterministic systems.", { icon: "zap" }),
  ];
  const messages = {
    10: [
      { id: 1, role: "assistant", body: "I'm the demo Omniloom. In the live hub I'd route your message to the right thread, validated server-side before delivery. Here I just hold the conversation — try sending something.", kind: "text", payload: "{}", imported: false, state: "done", createdAt: t },
    ],
    12: [
      { id: 2, role: "user", body: "How's the boids parity check going?", kind: "text", payload: "{}", imported: false, state: "done", createdAt: t },
      { id: 3, role: "assistant", body: "Demo thread — in the live hub this is where the real parity evidence lands. Sample content only on this server.", kind: "text", payload: "{}", imported: false, state: "done", createdAt: t },
    ],
    15: [
      { id: 4, role: "assistant", body: "Cloths are borders around threads, tapestries are borders around cloths, and each cloth's Loom routes messages inside its scope. This demo server proves the deployed hub loads and talks to a real backend.", kind: "text", payload: "{}", imported: false, state: "done", createdAt: t },
    ],
  };
  const work = (id, title, status, detail, progress) => ({
    id, nodeId: null, title, status, detail, source: "agent",
    externalKey: `demo:${id}`, priority: "normal", progress,
    dueAt: null, parentKey: null, tags: ["demo"], evidence: "",
    startedAt: null, completedAt: status === "done" ? t : null,
    createdAt: t, updatedAt: t,
  });
  return {
    folders: [
      { id: 1, parentId: null, name: "Simulations", color: "", sort: 1 },
      { id: 2, parentId: null, name: "Hub", color: "", sort: 2 },
    ],
    cloths,
    nodes,
    messages,
    feedItems: [],
    milestones: [
      { id: 1, nodeId: 31, title: "Workshop draft", done: false },
      { id: 2, nodeId: 31, title: "Outside review", done: false },
    ],
    workItems: [
      work(1, "Loom routing scope check", "done", "Validated server-side before delivery", 100),
      work(2, "Exactly-once routing ledger", "done", "Stable routing IDs, retries dedupe", 100),
      work(3, "Public demo server", "working", "This Vercel function serving the deployed hub", 80),
      work(4, "Phone feel check", "queued", "Grid gestures on the moto g57", 0),
    ],
    layoutOrders: {},
    routedIds: new Set(),
  };
}

function store() {
  if (!globalThis.__mwaDemoStore) globalThis.__mwaDemoStore = seed();
  return globalThis.__mwaDemoStore;
}

function statePayload(s) {
  const t = now();
  return {
    folders: s.folders,
    cloths: s.cloths,
    threading: { lastRecipients: [], loomChatId: 10 },
    nodes: s.nodes,
    feedItems: s.feedItems,
    milestones: s.milestones,
    workItems: s.workItems,
    drawerOrder: { muse: [], space: [] },
    layoutOrders: s.layoutOrders,
    drawerHidden: [],
    drawerLabels: {},
    drawerSpecial: {
      collapsed: { chat: false, space: false },
      hiddenChatIds: [],
      hiddenSpaceIds: [],
      chatOrder: [],
      spaceOrder: [],
    },
    drawerItems: [],
    sync: {
      catalogAsOf: t.slice(0, 10),
      lastSyncAt: t,
      lastSyncSource: "demo-server",
      syncPendingAt: null,
      syncError: null,
      syncErrorAt: null,
      chatsSyncedAt: t,
      chatDiscoveryPendingAt: null,
      chatsAddedLast: 0,
      lastChatSyncAt: t,
      chatSyncPendingAt: null,
      chatSyncError: null,
      chatSyncErrorAt: null,
      pendingOutbound: 0,
      failedOutbound: 0,
      gangQueueOpen: 0,
      gangQueueTotal: 0,
      linkedChats: 0,
      peerChats: 0,
      communicaeChats: 0,
      chatSyncThreads: 0,
      chatSyncDone: 0,
      chatSyncBlocked: 0,
      chatSyncFailed: 0,
      chatSyncActive: 0,
      filesEntries: 0,
      filesAsOf: null,
    },
  };
}

const ok = (extra = {}) => ({ ok: true, ...extra });

function appendMessage(s, nodeId, role, body) {
  const list = s.messages[nodeId] ?? (s.messages[nodeId] = []);
  const msg = {
    id: nextId(), role, body, kind: "text", payload: "{}",
    imported: false, state: "done", createdAt: now(),
  };
  list.push(msg);
  return msg;
}

function metaOf(n) {
  try {
    const v = JSON.parse(n.meta);
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

const DEMO_REFUSAL = (action) =>
  new Error(
    `Demo server: "${action}" needs the live Space (agent, sync or connectors) and isn't available here. ${DEMO_NOTE}`,
  );

function handle(action, args) {
  const s = store();
  switch (action) {
    case "getState":
      return statePayload(s);
    case "autoSyncIfStale":
      return { started: false, reason: "demo-server", error: null };
    case "getThread":
      return {
        workItems: s.workItems.filter((w) => w.nodeId === args.nodeId),
        messages: s.messages[args.nodeId] ?? [],
      };
    case "listSpaces": {
      const spaces = s.nodes
        .filter((n) => n.kind === "space")
        .map((n, i) => ({
          id: n.id,
          slug: n.title.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
          name: n.title,
          description: n.body,
          description_source: "registry",
          runtime: "typescript",
          placement: i < 2 ? "sidebar" : "library",
          category: "Simulations",
          status: "active",
          notes: "Demo entry",
          pinned: false,
          updated_at: n.updatedAt,
        }));
      return {
        spaces,
        inventory: {
          source: "registry",
          scanned_at: null,
          catalog_as_of: now().slice(0, 10),
          last_sync_at: now(),
          total: spaces.length,
          sidebar: spaces.filter((x) => x.placement === "sidebar").length,
          library: spaces.filter((x) => x.placement === "library").length,
          removed: [],
          note: DEMO_NOTE,
        },
      };
    }
    case "getFiles":
      return {
        asOf: null, source: "demo-server", version: 0,
        totals: { files: 0, dirs: 0 }, roots: [],
        refreshPendingAt: null,
        lastError: "No file snapshot on the demo server — files stay in the live Space.",
        entries: [],
      };
    case "getWorkQueue":
      return {
        generatedAt: now(), canAct: false, truncated: false,
        channels: {
          catalogAsOf: now().slice(0, 10), lastSyncAt: null,
          lastChatSyncAt: null, mainChatNodeId: null,
          mainChatExternalKey: "", mainChatLastSyncAt: null,
        },
        counts: { total: 0, open: 0, queued: 0, claimed: 0, working: 0, blocked: 0, done: 0, failed: 0, unknown: 0 },
        tasks: [],
      };
    case "getGithubSync": {
      const repo = (name, role) => ({
        repo: name, role, label: name, baseVersion: "", liveVersion: "",
        repoHead: "", lastSyncAt: "", syncPendingAt: "",
        syncNote: DEMO_NOTE, liveHead: "", liveHeadMessage: "",
        liveHeadAt: "", defaultBranch: "main", liveBranchCount: 0,
        liveBranches: [], liveFetchedAt: "", liveError: "",
        empty: false, behindBy: null,
      });
      return {
        repos: [repo("gemquota/mwa-pub", "public"), repo("gemquota/mwa-dev", "dev")],
        branches: [], commits: [], log: [], canAct: false,
      };
    }
    case "listConnectorOperations":
      return { operations: [] };
    case "sendMessage": {
      appendMessage(s, args.nodeId, "user", args.text);
      appendMessage(
        s, args.nodeId, "assistant",
        "Demo server reply — no agent runs here, so this is a canned acknowledgement. In the live Space your full Muse agent answers in-thread.",
      );
      return ok();
    }
    case "routeLoomMessage": {
      if (s.routedIds.has(args.routingId)) return ok({ duplicate: true });
      const target = s.nodes.find((n) => n.id === args.targetNodeId && n.kind === "chat");
      if (!target) throw new Error("Demo server: route target is not a demo thread.");
      s.routedIds.add(args.routingId);
      appendMessage(s, target.id, "user", args.text);
      if (args.loomNodeId) {
        appendMessage(s, args.loomNodeId, "assistant", `Demo route → ${target.title} (exactly-once receipt ${args.routingId}).`);
      }
      return ok({ duplicate: false });
    }
    case "ensureLoomThread": {
      const existing = s.nodes.find((n) => {
        const m = metaOf(n);
        return m.loom === true && (args.clothId == null ? m.loomTier === "omniloom" : m.loomClothId === args.clothId);
      });
      if (existing) return { chatId: existing.id };
      const cloth = s.cloths.find((c) => c.id === args.clothId);
      const created = node(nextId(), "chat", cloth ? `${cloth.name} Loom` : "Omniloom",
        "Demo router thread.", { loom: true, loomTier: cloth ? "loom" : "omniloom", loomClothId: args.clothId ?? undefined, clothId: args.clothId ?? undefined, icon: "bot" });
      s.nodes.push(created);
      return { chatId: created.id };
    }
    case "createThread":
    case "createNode": {
      const kind = action === "createThread" ? "chat" : args.kind;
      const created = node(nextId(), kind, args.title || "New thread", args.body ?? "",
        { icon: "star" }, { folderId: args.folderId ?? null, status: args.status ?? "", url: args.url ?? "" });
      s.nodes.push(created);
      return ok({ id: created.id, chatId: created.id });
    }
    case "startChatAbout":
    case "startPeerChat": {
      const title = args.label || args.peer || "Demo thread";
      const created = node(nextId(), "chat", title, "Demo thread.", { icon: "bot" });
      s.nodes.push(created);
      if (args.prompt) appendMessage(s, created.id, "user", args.prompt);
      return ok({ id: created.id, chatId: created.id });
    }
    case "updateNode": {
      const n = s.nodes.find((x) => x.id === args.id);
      if (n) {
        for (const k of ["title", "body", "status", "url", "pinned", "archived", "folderId"]) {
          if (args[k] !== undefined) n[k] = args[k];
        }
        n.updatedAt = now();
      }
      return ok();
    }
    case "deleteNode":
      s.nodes = s.nodes.filter((x) => x.id !== args.id);
      return ok();
    case "touchChat":
      return ok();
    case "createFolder": {
      const folder = { id: nextId(), parentId: args.parentId ?? null, name: args.name, color: args.color ?? "", sort: s.folders.length + 1 };
      s.folders.push(folder);
      return ok({ id: folder.id });
    }
    case "updateFolder": {
      const f = s.folders.find((x) => x.id === args.id);
      if (f) for (const k of ["name", "color", "parentId"]) if (args[k] !== undefined) f[k] = args[k];
      return ok();
    }
    case "deleteFolder":
      s.folders = s.folders.filter((x) => x.id !== args.id);
      return ok();
    case "createCloth": {
      const t = now();
      const cloth = { id: nextId(), kind: args.kind ?? "cloth", parentId: args.parentId ?? null, name: args.name, sort: s.cloths.length + 1, width: 100, tileW: 1, tileH: 1, nestedW: null, nestedH: null, threadDots: 1, createdAt: t, updatedAt: t };
      s.cloths.push(cloth);
      return ok({ id: cloth.id, clothId: cloth.id });
    }
    case "updateCloth": {
      const c = s.cloths.find((x) => x.id === args.id);
      if (c) {
        for (const k of ["name", "parentId", "width", "tileW", "tileH", "nestedW", "nestedH", "threadDots"]) {
          if (args[k] !== undefined) c[k] = args[k];
        }
        c.updatedAt = now();
      }
      if (args.gridOrder?.group) s.layoutOrders[args.gridOrder.group] = args.gridOrder.ids;
      return ok();
    }
    case "deleteCloth":
      s.cloths = s.cloths.filter((x) => x.id !== args.id);
      return ok();
    case "assignThreadCloth": {
      const n = s.nodes.find((x) => x.id === args.nodeId);
      if (n) {
        const m = metaOf(n);
        if (args.clothId == null) delete m.clothId;
        else m.clothId = args.clothId;
        n.meta = JSON.stringify(m);
        n.updatedAt = now();
      }
      if (args.gridOrder?.group) s.layoutOrders[args.gridOrder.group] = args.gridOrder.ids;
      return ok();
    }
    case "setLayoutOrder":
      s.layoutOrders[args.group] = args.ids;
      return ok();
    case "clearLayoutOrders":
      s.layoutOrders = {};
      return ok();
    case "setNodeTile":
    case "setNodeRowWidth":
    case "setThreadNestedSize": {
      const n = s.nodes.find((x) => x.id === args.id);
      if (n) {
        const m = metaOf(n);
        for (const k of ["tileW", "tileH", "rowW", "nestedW", "nestedH"]) {
          if (args[k] !== undefined) m[k] = args[k];
        }
        n.meta = JSON.stringify(m);
      }
      return ok();
    }
    case "reorderNodes":
    case "reorderFolders":
    case "reorderFeed":
    case "reorderDrawerChats":
    case "setDrawerSpecialOrder":
    case "setDrawerSpecialCollapsed":
    case "setDrawerSpecialItemHidden":
    case "setDrawerEntryLabel":
    case "setDrawerEntryHidden":
    case "restoreDrawerDefaults":
    case "setThreadRecipients":
    case "setAgentCommunicae":
    case "setFeedItemTile":
      return ok();
    case "setFeedItemState": {
      const f = s.feedItems.find((x) => x.id === args.id);
      if (f) f.state = args.state;
      return ok();
    }
    case "addMilestone": {
      const m = { id: nextId(), nodeId: args.nodeId, title: args.title, done: false };
      s.milestones.push(m);
      return ok({ id: m.id });
    }
    case "setMilestone": {
      if (args.remove) s.milestones = s.milestones.filter((x) => x.id !== args.id);
      else {
        const m = s.milestones.find((x) => x.id === args.id);
        if (m && args.done !== undefined) m.done = args.done;
      }
      return ok();
    }
    case "manageWorkItem": {
      const w = s.workItems.find((x) => x.id === args.id);
      if (w) for (const k of ["priority", "progress", "dueAt", "status"]) if (args[k] !== undefined) w[k] = args[k];
      return ok();
    }
    case "deleteWorkItem":
      s.workItems = s.workItems.filter((x) => x.id !== args.id);
      return ok();
    case "clearFinishedWork":
      s.workItems = s.workItems.filter((x) => !["done", "failed", "cancelled"].includes(x.status));
      return ok();
    default:
      throw DEMO_REFUSAL(action);
  }
}

const ALLOWED_ORIGINS = [
  /^https:\/\/gemquota\.github\.io$/,
  /^https:\/\/[a-z0-9-]+\.vercel\.app$/,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
];

export default async function handler(req, res) {
  const origin = req.headers.origin ?? "";
  if (ALLOWED_ORIGINS.some((re) => re.test(origin))) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type, x-request-id");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  if (req.method === "GET") {
    res.status(200).json({
      ok: true,
      service: "mwa-dev demo server",
      mode: "demo",
      note: DEMO_NOTE,
      actions: "POST {action, args} to this endpoint",
      time: now(),
    });
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }
  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      body = null;
    }
  }
  const action = body?.action;
  if (typeof action !== "string" || !action) {
    res.status(400).json({ error: "Expected {action, args}" });
    return;
  }
  try {
    const data = handle(action, body.args ?? {});
    res.status(200).json({ data, changedData: action !== "getState" });
  } catch (e) {
    res.status(200).json({ error: e instanceof Error ? e.message : String(e) });
  }
}
