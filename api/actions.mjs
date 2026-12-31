// mwa-dev hosted server (Vercel serverless function).
//
// Dayne's real hub, hosted outside the Muse Space so he can use the
// webapp anywhere: the same action protocol as the Space runtime
// (POST {action, args} -> {data} | {error}), backed by a PRIVATE
// Vercel Blob store (hub document + messages document + auth
// document), gated by single-user password login. Unauthenticated
// requests can read nothing but health/auth status. First run is
// claimed with the one-time setup code in the project's
// MWA_SETUP_CODE env var (Dayne reads it in his own Vercel
// dashboard, then chooses his password; the code is useless after
// setup). Data arrives only through the import action, which
// requires the MWA_IMPORT_TOKEN header — private data is never
// committed to git. Agent/sync/connector actions refuse honestly:
// no Muse agent runs on this host, so messages are saved, not
// answered. Everything else (threads, cloths, spaces, work,
// layout) reads and writes the real imported hub and persists
// across function recycles and redeploys.
//
// Served at /api/actions (and /actions via vercel.json rewrite).
// The GitHub Pages client points here cross-origin with a bearer
// session token; CORS allows the Pages origin and Vercel origins.

import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const HOSTED_NOTE =
  "Hosted hub: your real imported data, private behind your password. No Muse agent runs on this host — agent replies, sync and connectors stay in the mwa-dev Space.";

const BLOB_API = "https://blob.vercel-storage.com";
const HUB_PATH = "mwa/hub.json";
const MESSAGES_PATH = "mwa/messages.json";
const AUTH_PATH = "mwa/auth.json";

function now() {
  return new Date().toISOString();
}

// ---- Private Blob storage (REST, dependency-free) -------------------

function blobToken() {
  return process.env.BLOB_READ_WRITE_TOKEN ?? "";
}

function blobStoreId() {
  const fromEnv = (process.env.BLOB_STORE_ID ?? "").replace(/^store_/, "");
  if (fromEnv) return fromEnv.toLowerCase();
  const m = /^vercel_blob_rw_([^_]+)_/.exec(blobToken());
  return m ? m[1].toLowerCase() : "";
}

async function blobGet(pathname) {
  const token = blobToken();
  if (!token) throw new Error("Hosted storage is not configured (no blob token).");
  const storeId = blobStoreId();
  const res = await fetch(
    `https://${storeId}.private.blob.vercel-storage.com/${pathname}?cache=0`,
    { headers: { authorization: `Bearer ${token}` }, cache: "no-store" },
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Hosted storage read failed (${res.status}).`);
  return res.json();
}

async function blobPut(pathname, value) {
  const token = blobToken();
  if (!token) throw new Error("Hosted storage is not configured (no blob token).");
  const res = await fetch(
    `${BLOB_API}/?pathname=${encodeURIComponent(pathname)}`,
    {
      method: "PUT",
      headers: {
        authorization: `Bearer ${token}`,
        "x-api-version": "12",
        "x-content-type": "application/json",
        "x-vercel-blob-access": "private",
        "x-add-random-suffix": "0",
        "x-allow-overwrite": "1",
        "x-cache-control-max-age": "60",
      },
      body: JSON.stringify(value),
    },
  );
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    throw new Error(`Hosted storage write failed (${res.status}): ${detail}`);
  }
  return res.json();
}

async function blobDelete(pathname) {
  const token = blobToken();
  const storeId = blobStoreId();
  const url = `https://${storeId}.private.blob.vercel-storage.com/${pathname}`;
  await fetch(`${BLOB_API}/delete`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "x-api-version": "12",
      "content-type": "application/json",
    },
    body: JSON.stringify({ urls: [url] }),
  });
}

// ---- Auth ------------------------------------------------------------

function safeEqual(a, b) {
  const ba = Buffer.from(String(a ?? ""));
  const bb = Buffer.from(String(b ?? ""));
  if (ba.length !== bb.length || ba.length === 0) return false;
  return timingSafeEqual(ba, bb);
}

function hashPassword(password, saltHex) {
  return scryptSync(password, Buffer.from(saltHex, "hex"), 64).toString("hex");
}

function sessionToken() {
  const secret = process.env.MWA_SESSION_SECRET ?? "";
  const payload = Buffer.from(
    JSON.stringify({ sub: "dayne", exp: Date.now() + 30 * 24 * 3600 * 1000 }),
  ).toString("base64url");
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function validSession(token) {
  const secret = process.env.MWA_SESSION_SECRET ?? "";
  if (!secret || !token) return false;
  const [payload, sig] = String(token).split(".");
  if (!payload || !sig) return false;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  if (!safeEqual(sig, expected)) return false;
  try {
    const body = JSON.parse(Buffer.from(payload, "base64url").toString());
    return body.sub === "dayne" && body.exp > Date.now();
  } catch {
    return false;
  }
}

function requestSession(req) {
  const auth = req.headers.authorization ?? "";
  if (auth.startsWith("Bearer ")) return auth.slice(7);
  const cookie = req.headers.cookie ?? "";
  const m = /(?:^|;\s*)mwa_session=([^;]+)/.exec(cookie);
  return m ? decodeURIComponent(m[1]) : "";
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Hub document ------------------------------------------------------

const ok = (extra = {}) => ({ ok: true, ...extra });

function metaOf(n) {
  try {
    const v = JSON.parse(n.meta);
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

function nextId(hub, kind) {
  hub.seq = hub.seq ?? {};
  hub.seq[kind] = (hub.seq[kind] ?? 1000) + 1;
  return hub.seq[kind];
}

function makeNode(hub, kind, title, body, meta, extra = {}) {
  const t = now();
  return {
    id: nextId(hub, "node"),
    kind,
    folderId: extra.folderId ?? null,
    title,
    body: body ?? "",
    status: extra.status ?? "",
    externalKey: extra.externalKey ?? null,
    url: extra.url ?? "",
    pinned: Boolean(extra.pinned),
    archived: false,
    meta: JSON.stringify(meta ?? {}),
    sort: extra.sort ?? 0,
    thumbUrl: null,
    iconUrl: null,
    createdAt: t,
    updatedAt: t,
  };
}

function statePayload(hub) {
  return {
    folders: hub.folders ?? [],
    cloths: hub.cloths ?? [],
    threading: hub.threading ?? { lastRecipients: [], loomChatId: null },
    nodes: hub.nodes ?? [],
    feedItems: hub.feedItems ?? [],
    milestones: hub.milestones ?? [],
    workItems: hub.workItems ?? [],
    drawerOrder: hub.drawerOrder ?? { muse: [], space: [] },
    layoutOrders: hub.layoutOrders ?? {},
    drawerHidden: hub.drawerHidden ?? [],
    drawerLabels: hub.drawerLabels ?? {},
    drawerSpecial: hub.drawerSpecial ?? {
      collapsed: { chat: true, space: true },
      hiddenChatIds: [],
      hiddenSpaceIds: [],
      chatOrder: [],
      spaceOrder: [],
    },
    drawerItems: hub.drawerItems ?? [],
    sync: {
      ...(hub.sync ?? {}),
      lastSyncSource: "hosted-import",
      syncPendingAt: null,
      chatSyncPendingAt: null,
      chatDiscoveryPendingAt: null,
    },
  };
}

const HOSTED_REFUSAL = (action) =>
  new Error(
    `Hosted hub: "${action}" needs the Muse agent, sync or connectors in the Space and isn't available on this host. Your data here is real and edits persist.`,
  );

// Actions that only make sense with the live agent/sync/connectors.
const AGENT_ACTIONS = new Set([
  "requestSync", "requestTwoWaySync", "requestChatSync", "requestHistoryImport",
  "requestFilesRefresh", "requestFilePreview", "refreshFeed", "refreshInventory",
  "requestGithubSync", "requestBranchOp", "launchSpace", "linkChatDirect",
  "requestChatLink", "unlinkChat", "handoffToMainChat", "respondCard",
  "claimGangTask", "completeGangTask", "retryGangTask",
  "integrationConfigure", "integrationExecute", "integrationExport",
  "integrationPoll", "integrationReceive", "integrationWatch",
  "approveConnectorOperation", "rejectConnectorOperation",
  "verifyConnectorOperation", "uploadNodeImage", "clearNodeImage",
  "branchChat", "promoteIdea",
]);

async function handle(action, args) {
  if (AGENT_ACTIONS.has(action)) throw HOSTED_REFUSAL(action);

  const hub = await blobGet(HUB_PATH);
  if (!hub) {
    throw new Error("Hosted hub has no imported data yet. Run the private import first.");
  }
  let dirtyHub = false;
  let messages = null;
  let dirtyMessages = false;
  const loadMessages = async () => {
    if (!messages) messages = (await blobGet(MESSAGES_PATH)) ?? {};
    return messages;
  };
  const appendMessage = async (nodeId, role, body, state = "done") => {
    const all = await loadMessages();
    const list = all[nodeId] ?? (all[nodeId] = []);
    const msg = {
      id: nextId(hub, "message"),
      role,
      body,
      kind: "text",
      payload: "{}",
      imported: false,
      state,
      createdAt: now(),
    };
    list.push(msg);
    dirtyMessages = true;
    dirtyHub = true; // seq advanced
    return msg;
  };

  let result;
  switch (action) {
    case "getState":
      result = statePayload(hub);
      break;
    case "autoSyncIfStale":
      result = { started: false, reason: "hosted", error: null };
      break;
    case "getThread": {
      const all = await loadMessages();
      result = {
        workItems: (hub.workItems ?? []).filter((w) => w.nodeId === args.nodeId),
        messages: all[args.nodeId] ?? [],
      };
      break;
    }
    case "listSpaces": {
      const spaces = hub.spaces ?? [];
      result = {
        spaces,
        inventory: {
          source: "registry",
          scanned_at: null,
          catalog_as_of: hub.sync?.catalogAsOf ?? now().slice(0, 10),
          last_sync_at: hub.importedAt ?? null,
          total: spaces.length,
          sidebar: spaces.filter((x) => x.placement === "sidebar").length,
          library: spaces.filter((x) => x.placement === "library").length,
          removed: [],
          note: HOSTED_NOTE,
        },
      };
      break;
    }
    case "updateSpace": {
      const s = (hub.spaces ?? []).find((x) => x.slug === args.slug);
      if (s) {
        for (const k of ["name", "description", "category", "status", "notes", "pinned", "placement"]) {
          if (args[k] !== undefined) s[k] = args[k];
        }
        s.updated_at = now();
        dirtyHub = true;
      }
      result = ok();
      break;
    }
    case "getFiles":
      result = hub.files ?? {
        asOf: null, source: "hosted", version: 0,
        totals: { files: 0, dirs: 0 }, roots: [],
        refreshPendingAt: null,
        lastError: "No file snapshot imported to the hosted hub.",
        entries: [],
      };
      break;
    case "getFilePreview":
      result = {
        path: args.path, state: "failed", content: "", truncated: false,
        note: "File previews stay in the Space; the hosted hub carries the snapshot listing only.",
        fetchedAt: now(),
      };
      break;
    case "getWorkQueue":
      result = {
        generatedAt: now(), canAct: false, truncated: false,
        channels: {
          catalogAsOf: hub.sync?.catalogAsOf ?? now().slice(0, 10),
          lastSyncAt: hub.importedAt ?? null,
          lastChatSyncAt: null, mainChatNodeId: null,
          mainChatExternalKey: "", mainChatLastSyncAt: null,
        },
        counts: { total: 0, open: 0, queued: 0, claimed: 0, working: 0, blocked: 0, done: 0, failed: 0, unknown: 0 },
        tasks: [],
      };
      break;
    case "getGithubSync":
      result = hub.github ?? { repos: [], branches: [], commits: [], log: [], canAct: false };
      break;
    case "upsertBranchRecord": {
      hub.github = hub.github ?? { repos: [], branches: [], commits: [], log: [], canAct: false };
      const branches = hub.github.branches ?? (hub.github.branches = []);
      const existing = branches.find((b) => b.repo === args.repo && b.name === args.name);
      if (existing) Object.assign(existing, args, { updatedAt: now() });
      else branches.push({ id: nextId(hub, "branch"), base: "main", headSha: "", status: "active", note: "", evidence: "", ...args, updatedAt: now() });
      dirtyHub = true;
      result = ok();
      break;
    }
    case "deleteBranchRecord": {
      if (hub.github?.branches) {
        hub.github.branches = hub.github.branches.filter(
          (b) => !(b.repo === args.repo && b.name === args.name),
        );
        dirtyHub = true;
      }
      result = ok();
      break;
    }
    case "listConnectorOperations":
      result = { operations: [] };
      break;
    case "integrationHealth":
      result = {
        ok: false, enabled: false, revision: 0,
        note: "Integration bridge runs in the Space, not on the hosted hub.",
      };
      break;
    case "sendMessage": {
      const node = (hub.nodes ?? []).find((n) => n.id === args.nodeId);
      if (!node) throw new Error("Thread not found on the hosted hub.");
      await appendMessage(args.nodeId, "user", args.text);
      node.updatedAt = now();
      dirtyHub = true;
      result = {
        ok: true,
        error:
          "Saved on your hosted hub — no agent runs here, so Gang replies in the Muse Space.",
      };
      break;
    }
    case "routeLoomMessage": {
      hub.routedIds = hub.routedIds ?? [];
      if (hub.routedIds.includes(args.routingId)) {
        result = ok({ duplicate: true });
        break;
      }
      const loom = (hub.nodes ?? []).find((n) => n.id === args.loomNodeId);
      const target = (hub.nodes ?? []).find(
        (n) => n.id === args.targetNodeId && n.kind === "chat" && !n.archived,
      );
      if (!target) throw new Error("Route target is not a hosted thread.");
      // Scope check before delivery, same rule as the Space: a cloth
      // loom may only route inside its cloth subtree.
      const loomMeta = loom ? metaOf(loom) : {};
      if (loomMeta.loomClothId != null) {
        const clothIds = new Set([loomMeta.loomClothId]);
        let grew = true;
        while (grew) {
          grew = false;
          for (const c of hub.cloths ?? []) {
            if (c.parentId != null && clothIds.has(c.parentId) && !clothIds.has(c.id)) {
              clothIds.add(c.id);
              grew = true;
            }
          }
        }
        const targetCloth = metaOf(target).clothId;
        const targetLoomCloth = metaOf(target).loomClothId;
        if (!clothIds.has(targetCloth) && !clothIds.has(targetLoomCloth)) {
          throw new Error("Route target is outside this loom's cloth scope.");
        }
      }
      hub.routedIds.push(args.routingId);
      await appendMessage(target.id, "user", args.text);
      if (args.loomNodeId) {
        await appendMessage(
          args.loomNodeId,
          "assistant",
          `Routed → ${target.title} (exactly-once receipt ${args.routingId}). Saved on the hosted hub; agent replies happen in the Space.`,
        );
      }
      dirtyHub = true;
      result = ok({ duplicate: false });
      break;
    }
    case "ensureLoomThread": {
      const existing = (hub.nodes ?? []).find((n) => {
        const m = metaOf(n);
        return m.loom === true &&
          (args.clothId == null ? m.loomTier === "omniloom" : m.loomClothId === args.clothId);
      });
      if (existing) {
        result = { chatId: existing.id };
        break;
      }
      const cloth = (hub.cloths ?? []).find((c) => c.id === args.clothId);
      const created = makeNode(
        hub, "chat",
        cloth ? `${cloth.name} Loom` : "Omniloom",
        "Router thread. Talk here and messages route inside its scope.",
        { loom: true, loomTier: cloth ? "loom" : "omniloom", loomClothId: args.clothId ?? undefined, clothId: args.clothId ?? undefined, icon: "bot" },
      );
      hub.nodes.push(created);
      if (args.clothId == null) {
        hub.threading = { ...(hub.threading ?? {}), loomChatId: created.id };
      }
      dirtyHub = true;
      result = { chatId: created.id };
      break;
    }
    case "createThread":
    case "createNode": {
      const kind = action === "createThread" ? "chat" : args.kind;
      const created = makeNode(hub, kind, args.title || "New thread", args.body ?? "",
        { icon: args.icon ?? "star" },
        { folderId: args.folderId ?? null, status: args.status ?? "", url: args.url ?? "" });
      hub.nodes.push(created);
      dirtyHub = true;
      result = ok({ id: created.id, chatId: created.id });
      break;
    }
    case "startChatAbout":
    case "startPeerChat": {
      const title = args.label || args.peer || "New thread";
      const created = makeNode(hub, "chat", title, "", { icon: "bot" });
      hub.nodes.push(created);
      if (args.prompt) await appendMessage(created.id, "user", args.prompt);
      dirtyHub = true;
      result = ok({ id: created.id, chatId: created.id });
      break;
    }
    case "updateNode": {
      const n = (hub.nodes ?? []).find((x) => x.id === args.id);
      if (n) {
        for (const k of ["title", "body", "status", "url", "pinned", "archived", "folderId", "sort"]) {
          if (args[k] !== undefined) n[k] = args[k];
        }
        if (args.meta && typeof args.meta === "object") {
          const m = { ...metaOf(n), ...args.meta };
          delete m.linkNonce;
          n.meta = JSON.stringify(m);
        }
        n.updatedAt = now();
        dirtyHub = true;
      }
      result = ok();
      break;
    }
    case "deleteNode":
      hub.nodes = (hub.nodes ?? []).filter((x) => x.id !== args.id);
      dirtyHub = true;
      result = ok();
      break;
    case "touchChat": {
      const n = (hub.nodes ?? []).find((x) => x.id === args.id);
      if (n) {
        n.updatedAt = now();
        dirtyHub = true;
      }
      result = ok();
      break;
    }
    case "bulkFile": {
      for (const id of args.nodeIds ?? []) {
        const n = (hub.nodes ?? []).find((x) => x.id === id);
        if (n) {
          if (args.folderId !== undefined) n.folderId = args.folderId;
          if (args.clothId !== undefined) {
            const m = metaOf(n);
            if (args.clothId == null) delete m.clothId;
            else m.clothId = args.clothId;
            n.meta = JSON.stringify(m);
          }
          n.updatedAt = now();
        }
      }
      dirtyHub = true;
      result = ok();
      break;
    }
    case "createFolder": {
      const folder = {
        id: nextId(hub, "folder"), parentId: args.parentId ?? null,
        name: args.name, color: args.color ?? "",
        sort: (hub.folders ?? []).length + 1,
      };
      hub.folders.push(folder);
      dirtyHub = true;
      result = ok({ id: folder.id });
      break;
    }
    case "updateFolder": {
      const f = (hub.folders ?? []).find((x) => x.id === args.id);
      if (f) for (const k of ["name", "color", "parentId", "sort"]) if (args[k] !== undefined) f[k] = args[k];
      dirtyHub = true;
      result = ok();
      break;
    }
    case "deleteFolder":
      hub.folders = (hub.folders ?? []).filter((x) => x.id !== args.id);
      dirtyHub = true;
      result = ok();
      break;
    case "reorderFolders":
      for (const [i, id] of (args.ids ?? []).entries()) {
        const f = (hub.folders ?? []).find((x) => x.id === id);
        if (f) f.sort = i + 1;
      }
      dirtyHub = true;
      result = ok();
      break;
    case "createCloth": {
      const t = now();
      const cloth = {
        id: nextId(hub, "cloth"), kind: args.kind ?? "cloth",
        parentId: args.parentId ?? null, name: args.name,
        sort: (hub.cloths ?? []).length + 1, width: 100,
        tileW: 1, tileH: 1, nestedW: null, nestedH: null,
        threadDots: 1, createdAt: t, updatedAt: t,
      };
      hub.cloths.push(cloth);
      dirtyHub = true;
      result = ok({ id: cloth.id, clothId: cloth.id });
      break;
    }
    case "updateCloth": {
      const c = (hub.cloths ?? []).find((x) => x.id === args.id);
      if (c) {
        for (const k of ["name", "parentId", "width", "tileW", "tileH", "nestedW", "nestedH", "threadDots", "sort"]) {
          if (args[k] !== undefined) c[k] = args[k];
        }
        c.updatedAt = now();
      }
      if (args.gridOrder?.group) {
        hub.layoutOrders = hub.layoutOrders ?? {};
        hub.layoutOrders[args.gridOrder.group] = args.gridOrder.ids;
      }
      dirtyHub = true;
      result = ok();
      break;
    }
    case "deleteCloth": {
      hub.cloths = (hub.cloths ?? []).filter((x) => x.id !== args.id);
      for (const n of hub.nodes ?? []) {
        const m = metaOf(n);
        if (m.clothId === args.id) {
          delete m.clothId;
          n.meta = JSON.stringify(m);
        }
      }
      dirtyHub = true;
      result = ok();
      break;
    }
    case "assignThreadCloth": {
      const n = (hub.nodes ?? []).find((x) => x.id === args.nodeId);
      if (n) {
        const m = metaOf(n);
        if (args.clothId == null) delete m.clothId;
        else m.clothId = args.clothId;
        n.meta = JSON.stringify(m);
        n.updatedAt = now();
      }
      if (args.gridOrder?.group) {
        hub.layoutOrders = hub.layoutOrders ?? {};
        hub.layoutOrders[args.gridOrder.group] = args.gridOrder.ids;
      }
      dirtyHub = true;
      result = ok();
      break;
    }
    case "setLayoutOrder":
      hub.layoutOrders = hub.layoutOrders ?? {};
      hub.layoutOrders[args.group] = args.ids;
      dirtyHub = true;
      result = ok();
      break;
    case "clearLayoutOrders":
      hub.layoutOrders = {};
      dirtyHub = true;
      result = ok();
      break;
    case "setNodeTile":
    case "setNodeRowWidth":
    case "setThreadNestedSize": {
      const n = (hub.nodes ?? []).find((x) => x.id === args.id);
      if (n) {
        const m = metaOf(n);
        for (const k of ["tileW", "tileH", "rowW", "nestedW", "nestedH"]) {
          if (args[k] !== undefined) m[k] = args[k];
        }
        n.meta = JSON.stringify(m);
        dirtyHub = true;
      }
      result = ok();
      break;
    }
    case "reorderNodes":
      for (const [i, id] of (args.ids ?? []).entries()) {
        const n = (hub.nodes ?? []).find((x) => x.id === id);
        if (n) n.sort = i + 1;
      }
      dirtyHub = true;
      result = ok();
      break;
    case "reorderFeed":
      for (const [i, id] of (args.ids ?? []).entries()) {
        const f = (hub.feedItems ?? []).find((x) => x.id === id);
        if (f) f.sort = i + 1;
      }
      dirtyHub = true;
      result = ok();
      break;
    case "setFeedItemState": {
      const f = (hub.feedItems ?? []).find((x) => x.id === args.id);
      if (f) f.state = args.state;
      dirtyHub = true;
      result = ok();
      break;
    }
    case "setFeedItemTile": {
      const f = (hub.feedItems ?? []).find((x) => x.id === args.id);
      if (f) {
        if (args.tileW !== undefined) f.tileW = args.tileW;
        if (args.tileH !== undefined) f.tileH = args.tileH;
      }
      dirtyHub = true;
      result = ok();
      break;
    }
    case "saveFeedToLibrary": {
      const f = (hub.feedItems ?? []).find((x) => x.id === args.id);
      if (f) {
        hub.nodes.push(makeNode(hub, "library", f.title, f.snippet ?? "",
          { icon: "star" }, { status: "saved", url: f.url ?? "" }));
        f.state = "saved";
        dirtyHub = true;
      }
      result = ok();
      break;
    }
    case "addMilestone": {
      const m = { id: nextId(hub, "milestone"), nodeId: args.nodeId, title: args.title, done: false };
      hub.milestones.push(m);
      dirtyHub = true;
      result = ok({ id: m.id });
      break;
    }
    case "setMilestone": {
      if (args.remove) hub.milestones = (hub.milestones ?? []).filter((x) => x.id !== args.id);
      else {
        const m = (hub.milestones ?? []).find((x) => x.id === args.id);
        if (m && args.done !== undefined) m.done = args.done;
        if (m && args.title !== undefined) m.title = args.title;
      }
      dirtyHub = true;
      result = ok();
      break;
    }
    case "manageWorkItem": {
      let w = (hub.workItems ?? []).find((x) => x.id === args.id);
      if (!w && args.title) {
        const t = now();
        w = {
          id: nextId(hub, "work"), nodeId: args.nodeId ?? null,
          title: args.title, status: args.status ?? "queued",
          detail: args.detail ?? "", source: "agent",
          externalKey: args.externalKey ?? null,
          priority: args.priority ?? "normal", progress: args.progress ?? 0,
          dueAt: args.dueAt ?? null, parentKey: args.parentKey ?? null,
          tags: args.tags ?? [], evidence: args.evidence ?? "",
          startedAt: null, completedAt: null, createdAt: t, updatedAt: t,
        };
        hub.workItems.push(w);
      } else if (w) {
        for (const k of ["title", "detail", "priority", "progress", "dueAt", "status", "evidence", "parentKey"]) {
          if (args[k] !== undefined) w[k] = args[k];
        }
        w.updatedAt = now();
        if (w.status === "done" && !w.completedAt) w.completedAt = now();
      }
      dirtyHub = true;
      result = ok({ id: w?.id });
      break;
    }
    case "deleteWorkItem":
      hub.workItems = (hub.workItems ?? []).filter((x) => x.id !== args.id);
      dirtyHub = true;
      result = ok();
      break;
    case "clearFinishedWork":
      hub.workItems = (hub.workItems ?? []).filter(
        (x) => !["done", "failed", "cancelled"].includes(x.status),
      );
      dirtyHub = true;
      result = ok();
      break;
    case "createDrawerItem": {
      const item = {
        id: nextId(hub, "drawerItem"), kind: args.kind ?? "text",
        text: args.text ?? "", targetType: args.targetType ?? "",
        targetRef: args.targetRef ?? "", icon: args.icon ?? "",
        sort: (hub.drawerItems ?? []).length + 1,
      };
      hub.drawerItems.push(item);
      dirtyHub = true;
      result = ok({ id: item.id });
      break;
    }
    case "updateDrawerItem": {
      const item = (hub.drawerItems ?? []).find((x) => x.id === args.id);
      if (item) for (const k of ["kind", "text", "targetType", "targetRef", "icon", "sort"]) if (args[k] !== undefined) item[k] = args[k];
      dirtyHub = true;
      result = ok();
      break;
    }
    case "deleteDrawerItem":
      hub.drawerItems = (hub.drawerItems ?? []).filter((x) => x.id !== args.id);
      dirtyHub = true;
      result = ok();
      break;
    case "setDrawerEntryHidden": {
      hub.drawerHidden = hub.drawerHidden ?? [];
      if (args.hidden && !hub.drawerHidden.includes(args.entryId)) hub.drawerHidden.push(args.entryId);
      if (!args.hidden) hub.drawerHidden = hub.drawerHidden.filter((x) => x !== args.entryId);
      dirtyHub = true;
      result = ok();
      break;
    }
    case "setDrawerEntryLabel": {
      hub.drawerLabels = hub.drawerLabels ?? {};
      if (args.label) hub.drawerLabels[args.entryId] = args.label;
      else delete hub.drawerLabels[args.entryId];
      dirtyHub = true;
      result = ok();
      break;
    }
    case "restoreDrawerDefaults":
      hub.drawerHidden = [];
      hub.drawerLabels = {};
      dirtyHub = true;
      result = ok();
      break;
    case "setDrawerSpecialCollapsed": {
      hub.drawerSpecial = hub.drawerSpecial ?? { collapsed: { chat: true, space: true }, hiddenChatIds: [], hiddenSpaceIds: [], chatOrder: [], spaceOrder: [] };
      hub.drawerSpecial.collapsed[args.kind] = Boolean(args.collapsed);
      dirtyHub = true;
      result = ok();
      break;
    }
    case "setDrawerSpecialItemHidden": {
      hub.drawerSpecial = hub.drawerSpecial ?? { collapsed: { chat: true, space: true }, hiddenChatIds: [], hiddenSpaceIds: [], chatOrder: [], spaceOrder: [] };
      const key = args.kind === "space" ? "hiddenSpaceIds" : "hiddenChatIds";
      if (args.hidden && !hub.drawerSpecial[key].includes(args.id)) hub.drawerSpecial[key].push(args.id);
      if (!args.hidden) hub.drawerSpecial[key] = hub.drawerSpecial[key].filter((x) => x !== args.id);
      dirtyHub = true;
      result = ok();
      break;
    }
    case "setDrawerSpecialOrder": {
      hub.drawerSpecial = hub.drawerSpecial ?? { collapsed: { chat: true, space: true }, hiddenChatIds: [], hiddenSpaceIds: [], chatOrder: [], spaceOrder: [] };
      hub.drawerSpecial[args.kind === "space" ? "spaceOrder" : "chatOrder"] = args.ids ?? [];
      dirtyHub = true;
      result = ok();
      break;
    }
    case "reorderDrawerChats":
      hub.drawerSpecial = hub.drawerSpecial ?? { collapsed: { chat: true, space: true }, hiddenChatIds: [], hiddenSpaceIds: [], chatOrder: [], spaceOrder: [] };
      hub.drawerSpecial.chatOrder = args.ids ?? [];
      dirtyHub = true;
      result = ok();
      break;
    case "setThreadRecipients":
      hub.threading = { ...(hub.threading ?? {}), lastRecipients: args.recipients ?? [] };
      dirtyHub = true;
      result = ok();
      break;
    case "setAgentCommunicae":
      result = ok();
      break;
    default:
      throw HOSTED_REFUSAL(action);
  }

  if (dirtyMessages && messages) await blobPut(MESSAGES_PATH, messages);
  if (dirtyHub) {
    hub.updatedAt = now();
    await blobPut(HUB_PATH, hub);
  }
  return result;
}

// ---- HTTP ---------------------------------------------------------------

const ALLOWED_ORIGINS = [
  /^https:\/\/gemquota\.github\.io$/,
  /^https:\/\/[a-z0-9-]+\.vercel\.app$/,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
];

function sessionCookie(token) {
  return `mwa_session=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${30 * 24 * 3600}`;
}

export default async function handler(req, res) {
  const origin = req.headers.origin ?? "";
  if (ALLOWED_ORIGINS.some((re) => re.test(origin))) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type, authorization, x-import-token, x-request-id");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  if (req.method === "GET") {
    let setupRequired = null;
    let dataImported = null;
    try {
      setupRequired = (await blobGet(AUTH_PATH)) == null;
      dataImported = (await blobGet(HUB_PATH)) != null;
    } catch {
      // Health still answers; storage state unknown.
    }
    res.status(200).json({
      ok: true,
      service: "mwa-dev hosted server",
      mode: "hosted-private",
      note: HOSTED_NOTE,
      setupRequired,
      dataImported,
      actions: "POST {action, args} to this endpoint; login required",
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
  const args = body?.args ?? {};
  if (typeof action !== "string" || !action) {
    res.status(400).json({ error: "Expected {action, args}" });
    return;
  }

  try {
    // Private import: token header only, never a session.
    if (action === "__import" || action === "__reset_auth") {
      const expected = process.env.MWA_IMPORT_TOKEN ?? "";
      if (!expected || !safeEqual(req.headers["x-import-token"] ?? "", expected)) {
        res.status(401).json({ error: "Import token required." });
        return;
      }
      if (action === "__reset_auth") {
        await blobDelete(AUTH_PATH);
        res.status(200).json({ data: { ok: true, reset: true } });
        return;
      }
      const { hub, messages } = args;
      if (!hub || typeof hub !== "object" || !Array.isArray(hub.nodes)) {
        res.status(400).json({ error: "Import expects {hub, messages}." });
        return;
      }
      hub.importedAt = now();
      await blobPut(HUB_PATH, hub);
      await blobPut(MESSAGES_PATH, messages ?? {});
      res.status(200).json({
        data: {
          ok: true,
          importedAt: hub.importedAt,
          nodes: hub.nodes.length,
          cloths: (hub.cloths ?? []).length,
          threadsWithMessages: Object.keys(messages ?? {}).length,
        },
      });
      return;
    }

    if (action === "__auth_status") {
      const auth = await blobGet(AUTH_PATH);
      res.status(200).json({
        data: {
          setupRequired: auth == null,
          authenticated: validSession(requestSession(req)),
        },
      });
      return;
    }

    if (action === "__setup") {
      const existing = await blobGet(AUTH_PATH);
      if (existing) {
        res.status(409).json({ error: "Hosted hub is already claimed. Log in instead." });
        return;
      }
      const code = process.env.MWA_SETUP_CODE ?? "";
      if (!code || !safeEqual(String(args.code ?? "").trim().toUpperCase(), code.toUpperCase())) {
        await sleep(600);
        res.status(401).json({ error: "Setup code doesn't match. Read MWA_SETUP_CODE in your Vercel project env vars." });
        return;
      }
      const password = String(args.password ?? "");
      if (password.length < 10) {
        res.status(400).json({ error: "Choose a password of at least 10 characters." });
        return;
      }
      const salt = randomBytes(16).toString("hex");
      await blobPut(AUTH_PATH, {
        salt,
        hash: hashPassword(password, salt),
        createdAt: now(),
      });
      const token = sessionToken();
      res.setHeader("Set-Cookie", sessionCookie(token));
      res.status(200).json({ data: { ok: true, token } });
      return;
    }

    if (action === "__login") {
      const auth = await blobGet(AUTH_PATH);
      if (!auth) {
        res.status(409).json({ error: "Hosted hub isn't claimed yet. Use the setup code first." });
        return;
      }
      const password = String(args.password ?? "");
      if (!safeEqual(hashPassword(password, auth.salt), auth.hash)) {
        await sleep(600);
        res.status(401).json({ error: "Wrong password." });
        return;
      }
      const token = sessionToken();
      res.setHeader("Set-Cookie", sessionCookie(token));
      res.status(200).json({ data: { ok: true, token } });
      return;
    }

    if (action === "__logout") {
      res.setHeader("Set-Cookie", "mwa_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0");
      res.status(200).json({ data: { ok: true } });
      return;
    }

    // Everything else is Dayne's real data: session required.
    if (!validSession(requestSession(req))) {
      res.status(401).json({ error: "Login required. This is Dayne's private hosted hub." });
      return;
    }
    const data = await handle(action, args);
    res.status(200).json({ data, changedData: action !== "getState" });
  } catch (e) {
    res.status(200).json({ error: e instanceof Error ? e.message : String(e) });
  }
}
