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
// committed to git. Gang is wired in through a durable agent-task
// queue (mwa/agent-tasks.json in the same private Blob store):
// sending a message in a hosted thread (or loom folder) saves the
// message, drops a pending placeholder, and queues a task with a
// bounded thread-context snapshot. Gang's poller (a hook in his
// Muse workspace) claims tasks over token-gated __agent_* actions
// (MWA_AGENT_TOKEN env var, never in git or the client, not usable
// as a user login) and posts the reply / loom route back into the
// thread — exactly-once by claim id and routing id.
//
// Polling economics (2026-12-31, Dayne: "Is that 1m polling gunna
// get throttled tho"): yes, it would have. Vercel Hobby Blob caps
// are ~10k simple ops/month and ~2k advanced; the original check
// read hub+messages+tasks every minute = ~129,600 simple ops/month,
// blowing the cap in ~2.3 days. Function invocations were never the
// problem (~43k/month at 1/min vs 1M; even 5s polls 24/7 would be
// ~518k, over half the cap before app traffic). So
// __agent_check/__agent_health now answer from an in-memory queue
// flag updated whenever this instance loads or mutates the tasks
// doc — zero Blob ops — and re-verify against the tasks doc at
// most once per AGENT_CHECK_VERIFY_MS (15 min, one simple op,
// tasks doc only). The flag is only a wake optimisation; the
// durable task stays in Blob. A recycled/cold instance has no
// flag, so its first check pays that one verify read; a send
// landing on a different instance than the poller is discovered
// at the next verify at the latest. The hook side is adaptive
// (scripts/hosted-agent.mjs check --adaptive --watch-secs 55):
// ~60s checks idle, 5s checks inside a 30-min active window after
// recent activity, and 15-min idle if every check is paying a
// verify read (cold-instance churn) — idle Blob reads bounded to
// ~2,880/month either way, modelled invocations ~63k/month.
// Honest latency: first message after a quiet spell usually
// discovered within ~1 min, worst case ~15 min (recycle + verify
// window); once talking, ~5s discovery plus the agent run.
// Sync/connector actions still refuse honestly: those
// stay in the Space. Everything else (threads, cloths, spaces,
// work, layout) reads and writes the real imported hub and
// persists across function recycles and redeploys.
//
// Served at /api/actions (and /actions via vercel.json rewrite).
// The GitHub Pages client points here cross-origin with a bearer
// session token; CORS allows the Pages origin and Vercel origins.

import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const HOSTED_NOTE =
  "Hosted hub: your real imported data, private behind your password. Gang is wired in — messages queue durably and he replies in-thread via his poller (usually picked up within a minute, seconds once you're talking). Sync and connectors stay in the mwa-dev Space.";

const BLOB_API = "https://blob.vercel-storage.com";
const HUB_PATH = "mwa/hub.json";
const MESSAGES_PATH = "mwa/messages.json";
const AUTH_PATH = "mwa/auth.json";
const AGENT_TASKS_PATH = "mwa/agent-tasks.json";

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
  const res = await fetch(`${BLOB_API}/delete`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "x-api-version": "12",
      "content-type": "application/json",
    },
    body: JSON.stringify({ urls: [url] }),
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    throw new Error(`Hosted storage delete failed (${res.status}): ${detail}`);
  }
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

function sessionToken(sessionVersion) {
  const secret = process.env.MWA_SESSION_SECRET ?? "";
  if (secret.length < 32) {
    throw new HostedServiceError("MWA_SESSION_SECRET must contain at least 32 characters.", 503);
  }
  const payload = Buffer.from(
    JSON.stringify({
      sub: "dayne",
      exp: Date.now() + 30 * 24 * 3600 * 1000,
      jti: randomBytes(18).toString("base64url"),
      sessionVersion,
    }),
  ).toString("base64url");
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

async function validSession(token) {
  const secret = process.env.MWA_SESSION_SECRET ?? "";
  if (secret.length < 32 || !token) return false;
  const [payload, sig] = String(token).split(".");
  if (!payload || !sig) return false;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  if (!safeEqual(sig, expected)) return false;
  try {
    const body = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (
      body.sub !== "dayne" ||
      !Number.isFinite(body.exp) ||
      body.exp <= Date.now() ||
      typeof body.jti !== "string" ||
      typeof body.sessionVersion !== "string" ||
      !body.sessionVersion
    ) return false;
    const [activeVersion, revoked] = await Promise.all([
      lockCommand(["GET", SESSION_VERSION_KEY]),
      lockCommand(["GET", SESSION_REVOKED_PREFIX + body.jti]),
    ]);
    return activeVersion === body.sessionVersion && !revoked;
  } catch (error) {
    if (error instanceof HostedServiceError) throw error;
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

// ---- Gang agent bridge -------------------------------------------------
//
// Durable task queue in its own Blob document so a queued message
// survives function recycles and redeploys. A task is created when
// Dayne sends in a hosted thread (kind "reply") or loom folder
// (kind "loom-route"), claimed by Gang's poller with an idempotent
// claim id, and completed by posting the reply / route back through
// the __agent_* actions. Status: queued -> claimed -> done|failed;
// a claimed task whose claim is older than CLAIM_STALE_MS may be
// reclaimed (the previous worker died), attempts counting up.

const CLAIM_STALE_MS = 15 * 60 * 1000;
const AGENT_TASK_RETENTION_MS = 30 * 24 * 3600 * 1000;

// Idle-check economics: __agent_check answers from this in-memory
// flag (no Blob read) and re-verifies against the tasks doc at
// most once per verify interval. Env override exists for the
// local op-counting verification script; clamped so a stray env
// value cannot turn polling back into a Blob-read firehose.
const AGENT_CHECK_VERIFY_MS = Math.min(
  60 * 60 * 1000,
  Math.max(
    1000,
    Number(process.env.MWA_AGENT_CHECK_VERIFY_MS) || 15 * 60 * 1000,
  ),
);

// {counts, claimedAtMs: number[], at} — refreshed every time this
// instance loads or mutates the tasks doc, so a send/claim/reply
// handled here is visible to the next check here for free. Null
// after a recycle: the first check then pays one verify read.
let agentQueueCache = null;

function noteAgentTasks(doc) {
  const counts = { queued: 0, claimed: 0, done: 0, failed: 0 };
  const claimedAtMs = [];
  for (const t of doc.tasks ?? []) {
    if (counts[t.status] !== undefined) counts[t.status]++;
    if (t.status === "claimed") {
      const at = Date.parse(t.claimedAt ?? "");
      if (Number.isFinite(at)) claimedAtMs.push(at);
    }
  }
  agentQueueCache = { counts, claimedAtMs, at: Date.now() };
  return counts;
}

function agentCheckPayload(cache, verified) {
  const nowMs = Date.now();
  // A claim older than CLAIM_STALE_MS means the worker died; it
  // must wake the poller again (claim reclaims it), and staleness
  // is computable from the cached timestamps with no Blob read.
  const staleClaimed = cache.claimedAtMs.filter(
    (at) => nowMs - at > CLAIM_STALE_MS,
  ).length;
  return {
    ok: true,
    configured: true,
    counts: cache.counts,
    queued: cache.counts.queued,
    claimed: cache.counts.claimed,
    staleClaimed,
    wake: cache.counts.queued + staleClaimed,
    cached: !verified,
    verified,
    cacheAgeMs: nowMs - cache.at,
    verifyIntervalMs: AGENT_CHECK_VERIFY_MS,
    nextVerifyInMs: Math.max(0, AGENT_CHECK_VERIFY_MS - (nowMs - cache.at)),
    time: now(),
  };
}

/** The cheap idle check: zero Blob ops while the in-memory flag
 *  is younger than the verify interval; otherwise exactly one
 *  simple op (the tasks doc only — never hub/messages). */
async function agentCheck() {
  const cache = agentQueueCache;
  if (cache && Date.now() - cache.at < AGENT_CHECK_VERIFY_MS) {
    return agentCheckPayload(cache, false);
  }
  const doc = (await blobGet(AGENT_TASKS_PATH)) ?? { tasks: [] };
  doc.tasks = doc.tasks ?? [];
  noteAgentTasks(doc);
  return agentCheckPayload(agentQueueCache, true);
}

function agentConfigured() {
  return (process.env.MWA_AGENT_TOKEN ?? "").length >= 32;
}

function validAgentToken(req) {
  const expected = process.env.MWA_AGENT_TOKEN ?? "";
  if (expected.length < 32) return false;
  return safeEqual(req.headers["x-agent-token"] ?? "", expected);
}

function trunc(text, max) {
  const s = String(text ?? "");
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function appendMsg(hub, all, nodeId, role, body, state = "done", payload = {}) {
  const list = all[nodeId] ?? (all[nodeId] = []);
  const msg = {
    id: nextId(hub, "message"),
    role,
    body,
    kind: "text",
    payload: JSON.stringify(payload),
    imported: false,
    state,
    createdAt: now(),
  };
  list.push(msg);
  return msg;
}

function loomTier(node) {
  if (!node || node.kind !== "chat") return null;
  const m = metaOf(node);
  if (m.loom !== true) return null;
  return m.loomTier === "loom" || m.loomTier === "superloom"
    ? m.loomTier
    : "omniloom";
}

function isCommunicae(node) {
  const m = metaOf(node);
  return (
    m.agentCommunicae === true ||
    node.externalKey === "peer:nyx" ||
    node.externalKey === "peer:nyx-gem-quota" ||
    /nyx/i.test(String(m.peer ?? ""))
  );
}

function isCourt(node) {
  return /court/i.test(node.title ?? "") || /court/i.test(node.externalKey ?? "");
}

function descendantCloths(hub, rootId) {
  const ids = new Set([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of hub.cloths ?? []) {
      if (c.parentId != null && ids.has(c.parentId) && !ids.has(c.id)) {
        ids.add(c.id);
        grew = true;
      }
    }
  }
  return ids;
}

function clothPath(hub, clothId) {
  const names = [];
  let cur = (hub.cloths ?? []).find((c) => c.id === clothId);
  let guard = 0;
  while (cur && guard++ < 12) {
    names.unshift(cur.name);
    cur = (hub.cloths ?? []).find((c) => c.id === cur.parentId);
  }
  return names;
}

/** Bounded snapshot Gang replies from: thread identity + the last
 *  20 messages (each truncated), never the whole history. */
function buildContext(hub, all, node) {
  const m = metaOf(node);
  const recent = (all[node.id] ?? [])
    .filter((x) => x.state !== "pending")
    .slice(-20)
    .map((x) => ({
      id: x.id,
      role: x.role,
      body: trunc(x.body, 2000),
      imported: Boolean(x.imported),
      createdAt: x.createdAt,
    }));
  return {
    thread: {
      id: node.id,
      title: node.title,
      body: trunc(node.body, 1000),
      status: node.status ?? "",
      clothId: typeof m.clothId === "number" ? m.clothId : null,
      clothPath:
        typeof m.clothId === "number" ? clothPath(hub, m.clothId) : [],
      loomTier: loomTier(node),
      loomClothId:
        typeof m.loomClothId === "number" ? m.loomClothId : null,
      peer: typeof m.peer === "string" ? m.peer : "",
      linked: String(node.externalKey ?? "").startsWith("muse-chat:"),
    },
    recentMessages: recent,
  };
}

/** In-scope routing candidates for a loom folder, mirroring the
 *  client's loomScopeTargets: direct threads plus downward delegate
 *  folders; Court, Gang↔Nyx, archived and other looms excluded. */
function loomCandidates(hub, loom) {
  const tier = loomTier(loom) ?? "omniloom";
  const scopeClothId = metaOf(loom).loomClothId;
  if (tier !== "omniloom" && typeof scopeClothId !== "number") {
    return { threads: [], delegates: [], orphaned: true };
  }
  const scope =
    tier === "omniloom" ? null : descendantCloths(hub, scopeClothId);
  const clothName = new Map((hub.cloths ?? []).map((c) => [c.id, c.name]));
  const threads = [];
  const delegates = [];
  for (const n of hub.nodes ?? []) {
    if (n.kind !== "chat" || n.archived || n.id === loom.id) continue;
    const t = loomTier(n);
    if (t !== null) {
      if (t === "omniloom") continue;
      const cid = metaOf(n).loomClothId;
      if (scope === null || (cid !== scopeClothId && scope.has(cid))) {
        delegates.push({
          id: n.id,
          title: n.title,
          loomTier: t,
          cloth: clothName.get(cid) ?? "",
          via: "delegate",
        });
      }
      continue;
    }
    if (isCommunicae(n) || isCourt(n)) continue;
    const cid = metaOf(n).clothId;
    if (scope !== null && !scope.has(cid)) continue;
    threads.push({
      id: n.id,
      title: n.title,
      cloth: clothName.get(cid) ?? "",
      clothPath: typeof cid === "number" ? clothPath(hub, cid) : [],
      notes: trunc(n.body, 200),
      via: "direct",
    });
  }
  return {
    threads: threads.slice(0, 200),
    delegates: delegates.slice(0, 50),
    orphaned: false,
    truncated: threads.length > 200,
  };
}

function pruneTasks(doc) {
  const cutoff = Date.now() - AGENT_TASK_RETENTION_MS;
  doc.tasks = (doc.tasks ?? []).filter(
    (t) =>
      t.status === "queued" ||
      t.status === "claimed" ||
      Date.parse(t.completedAt ?? t.failedAt ?? t.createdAt) > cutoff,
  );
  if (doc.tasks.length > 500) {
    const open = doc.tasks.filter(
      (t) => t.status === "queued" || t.status === "claimed",
    );
    const closed = doc.tasks
      .filter((t) => t.status !== "queued" && t.status !== "claimed")
      .slice(-Math.max(0, 500 - open.length));
    doc.tasks = [...closed, ...open];
  }
}

/** Queue a Gang task for a just-saved user message and drop the
 *  pending placeholder the UI shows as queued/working. Mutates
 *  hub seq, messages and the tasks doc; caller persists all three
 *  (tasks first, so a crash can never strand a placeholder with
 *  no task behind it). */
function createAgentTask(hub, all, tasksDoc, node, userMsg) {
  const kind = loomTier(node) ? "loom-route" : "reply";
  const taskId = `agt_${randomBytes(9).toString("base64url")}`;
  const placeholder = appendMsg(hub, all, node.id, "assistant", "", "pending", {
    hostedAgent: true,
    agentTaskId: taskId,
    agentStatus: "queued",
  });
  const context = buildContext(hub, all, node);
  if (kind === "loom-route") context.loom = loomCandidates(hub, node);
  const task = {
    id: taskId,
    idempotencyKey: `hosted-msg-${userMsg.id}`,
    kind,
    nodeId: node.id,
    threadTitle: node.title,
    messageId: userMsg.id,
    pendingMessageId: placeholder.id,
    text: trunc(userMsg.body, 20000),
    context,
    status: "queued",
    attempts: 0,
    claimId: null,
    claimedBy: "",
    createdAt: now(),
    claimedAt: null,
    completedAt: null,
    failedAt: null,
    error: "",
    replyMessageId: null,
    routedToNodeId: null,
    routingId: null,
  };
  tasksDoc.tasks = tasksDoc.tasks ?? [];
  tasksDoc.tasks.push(task);
  pruneTasks(tasksDoc);
  // Stamp the user message so the UI can show its queue state.
  try {
    const p = JSON.parse(userMsg.payload || "{}");
    userMsg.payload = JSON.stringify({
      ...p,
      syncState: "queued",
      delivery: "hosted-agent",
      agentTaskId: taskId,
      agentStatus: "queued",
    });
  } catch {
    // Payload was ours; a parse failure leaves the message as-is.
  }
  return task;
}

function findMessage(all, nodeId, messageId) {
  return (all[nodeId] ?? []).find((m) => m.id === messageId) ?? null;
}

function fillPlaceholder(all, task, body, state = "done") {
  const msg = findMessage(all, task.nodeId, task.pendingMessageId);
  if (msg) {
    msg.body = body;
    msg.state = state;
    try {
      const p = JSON.parse(msg.payload || "{}");
      msg.payload = JSON.stringify({
        ...p,
        agentStatus: state === "done" ? "done" : "failed",
      });
    } catch {
      // keep payload
    }
    return msg;
  }
  return null;
}

/** The one loom delivery path on the hosted hub: scope validated
 *  before delivery, exactly-once by routingId (reuse for a
 *  different loom/target/text is refused), receipt in the source
 *  folder, and a Gang task queued in the target so he picks the
 *  routed message up there. Mutates hub/messages/tasks; caller
 *  persists. */
function routeLoomInternal(hub, all, tasksDoc, args) {
  const { routingId, text, loomNodeId, targetNodeId } = args;
  hub.routedIds = hub.routedIds ?? [];
  hub.routedRecords = hub.routedRecords ?? {};
  const prior = hub.routedRecords[routingId];
  if (hub.routedIds.includes(routingId)) {
    if (
      prior &&
      (prior.targetNodeId !== targetNodeId ||
        prior.loomNodeId !== loomNodeId ||
        prior.text !== text)
    ) {
      throw new Error(
        "That routing id was already used for a different route — mint a fresh one.",
      );
    }
    return { duplicate: true, target: null, delegated: false, taskId: prior?.taskId ?? null };
  }
  const loom = (hub.nodes ?? []).find((n) => n.id === loomNodeId);
  const target = (hub.nodes ?? []).find((n) => n.id === targetNodeId);
  if (!loom || !loomTier(loom)) {
    throw new Error("Route source is not a loom folder on the hosted hub.");
  }
  if (
    !target ||
    target.kind !== "chat" ||
    target.archived ||
    target.id === loom.id ||
    isCommunicae(target) ||
    isCourt(target)
  ) {
    throw new Error("That thread can't be woven into from this folder.");
  }
  const tier = loomTier(loom);
  const scopeClothId = metaOf(loom).loomClothId;
  const targetTier = loomTier(target);
  const delegated = targetTier !== null;
  if (tier !== "omniloom") {
    if (typeof scopeClothId !== "number") {
      throw new Error(
        "This folder was unpicked, so it has no scope to route within.",
      );
    }
    const scope = descendantCloths(hub, scopeClothId);
    if (delegated) {
      const cid = metaOf(target).loomClothId;
      if (targetTier === "omniloom" || cid === scopeClothId || !scope.has(cid)) {
        throw new Error(
          "Delegation goes downward: this folder can only hand off to a loom nested inside its own cloth/tapestry.",
        );
      }
    } else if (!scope.has(metaOf(target).clothId)) {
      throw new Error("Route target is outside this folder's scope.");
    }
  } else if (delegated && targetTier === "omniloom") {
    throw new Error("The Omniloom delegates to looms, not to itself.");
  }

  hub.routedIds.push(routingId);
  const delivered = appendMsg(hub, all, target.id, "user", text, "done", {
    routedFromLoom: loom.id,
    routingId,
    routeMode: args.mode ?? "auto",
    routeReason: trunc(args.reason ?? "", 300),
  });
  target.updatedAt = now();
  const task = createAgentTask(hub, all, tasksDoc, target, delivered);
  const receipt =
    `Routed → ${target.title}` +
    (delegated ? " (delegated — that folder picks the thread)" : "") +
    (args.reason ? ` — ${trunc(args.reason, 200)}` : "") +
    ` (exactly-once receipt ${routingId}). Gang picks it up in “${target.title}”.`;
  if (args.receiptIntoMessageId) {
    const holder = findMessage(all, loom.id, args.receiptIntoMessageId);
    if (holder) {
      holder.body = receipt;
      holder.state = "done";
    } else {
      appendMsg(hub, all, loom.id, "assistant", receipt);
    }
  } else {
    appendMsg(hub, all, loom.id, "assistant", receipt);
  }
  hub.routedRecords[routingId] = {
    loomNodeId,
    targetNodeId,
    text,
    taskId: task.id,
    routedAt: now(),
  };
  return { duplicate: false, target, delegated, taskId: task.id, receipt };
}

function taskSummary(t) {
  return {
    id: t.id,
    kind: t.kind,
    status: t.status,
    nodeId: t.nodeId,
    threadTitle: t.threadTitle,
    text: trunc(t.text, 280),
    attempts: t.attempts,
    createdAt: t.createdAt,
    claimedAt: t.claimedAt,
    completedAt: t.completedAt,
    failedAt: t.failedAt,
    error: t.error,
    routedToNodeId: t.routedToNodeId,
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
    `Hosted hub: "${action}" needs sync or connectors in the Space and isn't available on this host. Gang replies here via his queue; your data is real and edits persist.`,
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
  let tasksDoc = null;
  let dirtyTasks = false;
  const loadMessages = async () => {
    if (!messages) messages = (await blobGet(MESSAGES_PATH)) ?? {};
    return messages;
  };
  const loadTasks = async () => {
    if (!tasksDoc) {
      tasksDoc = (await blobGet(AGENT_TASKS_PATH)) ?? { tasks: [] };
      tasksDoc.tasks = tasksDoc.tasks ?? [];
      noteAgentTasks(tasksDoc);
    }
    return tasksDoc;
  };
  const appendMessage = async (nodeId, role, body, state = "done", payload = {}) => {
    const all = await loadMessages();
    const msg = appendMsg(hub, all, nodeId, role, body, state, payload);
    dirtyMessages = true;
    dirtyHub = true; // seq advanced
    return msg;
  };
  // Save a user message and queue Gang on it (reply, or loom-route
  // when the thread is a folder). The pending placeholder + task
  // are the honest queued state the UI renders.
  const queueForGang = async (node, text) => {
    const all = await loadMessages();
    const doc = await loadTasks();
    const userMsg = appendMsg(hub, all, node.id, "user", text);
    const task = createAgentTask(hub, all, doc, node, userMsg);
    node.updatedAt = now();
    dirtyMessages = true;
    dirtyTasks = true;
    dirtyHub = true;
    return { userMsg, task };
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
      // Only pay the tasks-doc read when this thread actually has
      // hosted-agent payloads to overlay (Blob simple ops are the
      // scarce budget; most thread opens have none).
      const hasAgentPayload = (all[args.nodeId] ?? []).some((m) =>
        String(m.payload ?? "").includes('"agentTaskId"'),
      );
      const doc = hasAgentPayload ? await loadTasks() : { tasks: [] };
      const byId = new Map(doc.tasks.map((t) => [t.id, t]));
      // Overlay live agent-task status onto stored payloads so the
      // UI's queued/working/handled labels can never go stale, and
      // a placeholder whose task vanished reads failed, not stuck.
      const threadMessages = (all[args.nodeId] ?? []).map((m) => {
        let p;
        try {
          p = JSON.parse(m.payload || "{}");
        } catch {
          return m;
        }
        if (!p.agentTaskId) return m;
        const task = byId.get(p.agentTaskId);
        const status = task?.status ?? "missing";
        const payload = { ...p, agentStatus: status };
        if (p.delivery === "hosted-agent") {
          payload.syncState =
            status === "done"
              ? "sent"
              : status === "failed" || status === "missing"
                ? "failed"
                : "queued";
          if (status === "failed" && task?.error) payload.syncNote = task.error;
        }
        const out = { ...m, payload: JSON.stringify(payload) };
        if (m.state === "pending" && (status === "failed" || status === "missing")) {
          out.state = "failed";
          out.body =
            status === "missing"
              ? "Gang's queue lost this one — send it again."
              : `Gang couldn't finish this one${task?.error ? `: ${task.error}` : ""}. Send it again or ask in the Space.`;
        }
        return out;
      });
      result = {
        workItems: (hub.workItems ?? []).filter((w) => w.nodeId === args.nodeId),
        messages: threadMessages,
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
      const text = String(args.text ?? "").trim();
      if (!text) throw new Error("Message is empty.");
      if (isCommunicae(node)) {
        throw new Error(
          "Gang ↔ Nyx is agent-only — it syncs in the Space, not from the hosted hub.",
        );
      }
      const { task } = await queueForGang(node, text.slice(0, 20000));
      result = {
        ok: true,
        pending: true,
        error: null,
        agentTaskId: task.id,
        agentStatus: "queued",
        agentKind: task.kind,
      };
      break;
    }
    case "routeLoomMessage": {
      const all = await loadMessages();
      const doc = await loadTasks();
      const loomNodeId =
        args.loomNodeId ??
        (hub.nodes ?? []).find((n) => loomTier(n) === "omniloom")?.id;
      if (loomNodeId == null) {
        throw new Error("That router chat doesn't exist yet — open it first.");
      }
      const routed = routeLoomInternal(hub, all, doc, {
        routingId: String(args.routingId ?? ""),
        text: String(args.text ?? "").slice(0, 20000),
        loomNodeId,
        targetNodeId: args.targetNodeId,
        mode: args.mode ?? "manual",
        score: args.score ?? 0,
        reason: args.reason ?? "",
      });
      dirtyMessages = true;
      dirtyTasks = true;
      dirtyHub = true;
      result = {
        ok: true,
        pending: !routed.duplicate,
        error: null,
        duplicate: routed.duplicate,
        delegated: routed.delegated,
        loomChatId: loomNodeId,
        targetNodeId: args.targetNodeId,
        routingId: String(args.routingId ?? ""),
        agentTaskId: routed.taskId,
      };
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
      let agentTaskId = null;
      if (args.prompt) {
        const { task } = await queueForGang(
          created,
          String(args.prompt).slice(0, 20000),
        );
        agentTaskId = task.id;
      }
      dirtyHub = true;
      result = ok({ id: created.id, chatId: created.id, agentTaskId });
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

  // Refresh the idle-check flag from whatever tasks doc this
  // request loaded/mutated, so the poller's next check on this
  // instance sees a just-queued task with no Blob read.
  if (tasksDoc) noteAgentTasks(tasksDoc);
  // Tasks first: a queued task with a missing placeholder still
  // gets its reply appended by the agent path, while a placeholder
  // with no task would strand the UI in "working" forever.
  const changes = {};
  if (dirtyTasks && tasksDoc) changes[AGENT_TASKS_PATH] = tasksDoc;
  if (dirtyMessages && messages) changes[MESSAGES_PATH] = messages;
  if (dirtyHub) {
    hub.updatedAt = now();
    changes[HUB_PATH] = hub;
  }
  await commitDocuments(changes);
  return result;
}

// ---- Agent endpoints (Gang's poller only) ------------------------------
//
// Reached only with the MWA_AGENT_TOKEN header — a user session
// does not open these, and the agent token is not a session, so it
// cannot read the hub through the normal actions either. Claim is
// idempotent by claimId; reply/route/complete on a done task are
// duplicate no-ops, so a retried poller can never double-post.

async function handleAgent(action, args) {
  // Health/check are the poll path: cached flag, zero Blob ops in
  // steady state (see agentCheck). List pays one tasks-doc read.
  // Neither touches hub/messages — the original versions read all
  // three docs per poll, which is what would have throttled.
  if (action === "__agent_health" || action === "__agent_check") {
    return agentCheck();
  }
  const doc = (await blobGet(AGENT_TASKS_PATH)) ?? { tasks: [] };
  doc.tasks = doc.tasks ?? [];
  const counts = noteAgentTasks(doc);

  if (action === "__agent_list") {
    const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 200);
    const rows = doc.tasks
      .filter((t) => !args.status || t.status === args.status)
      .slice(-limit)
      .map(taskSummary);
    return { ok: true, counts, tasks: rows, cached: false, verified: true };
  }

  // Work actions load only the docs they actually mutate: claim /
  // reply / complete / fail need tasks+messages (hub only if a
  // reply placeholder vanished and a message must be appended);
  // route needs all three. Every skipped doc is a saved Blob op
  // (reads are simple ops, writes advanced — both capped).
  let hub = null;
  let all = null;
  const loadHub = async () => {
    if (!hub) {
      hub = await blobGet(HUB_PATH);
      if (!hub) throw new Error("Hosted hub has no imported data yet.");
    }
    return hub;
  };
  const loadAll = async () => {
    if (!all) all = (await blobGet(MESSAGES_PATH)) ?? {};
    return all;
  };

  const claimId = String(args.claimId ?? "");
  const requireClaim = (task) => {
    if (!task) throw new Error("Agent task not found.");
    if (task.status === "done") return "done";
    if (task.status === "failed") {
      throw new Error(`Agent task already failed: ${task.error || "no reason recorded"}`);
    }
    if (task.status !== "claimed" || task.claimId !== claimId) {
      throw new Error("Agent task is not claimed by this claim id — claim it first.");
    }
    return "claimed";
  };
  const persist = async () => {
    pruneTasks(doc);
    noteAgentTasks(doc);
    const changes = { [AGENT_TASKS_PATH]: doc };
    if (all) changes[MESSAGES_PATH] = all;
    if (hub) {
      hub.updatedAt = now();
      changes[HUB_PATH] = hub;
    }
    await commitDocuments(changes);
  };

  if (action === "__agent_claim") {
    if (claimId.length < 8 || claimId.length > 128) {
      throw new Error("claimId must be 8-128 characters (stable per attempt).");
    }
    let task = null;
    if (args.taskId) {
      task = doc.tasks.find((t) => t.id === args.taskId) ?? null;
      if (!task) throw new Error("Agent task not found.");
    } else {
      task =
        doc.tasks.find((t) => t.status === "queued") ??
        doc.tasks.find(
          (t) =>
            t.status === "claimed" &&
            Date.now() - Date.parse(t.claimedAt ?? 0) > CLAIM_STALE_MS,
        ) ??
        null;
      if (!task) return { ok: true, task: null, counts };
    }
    if (task.status === "done" || task.status === "failed") {
      return { ok: true, task: null, alreadyFinished: taskSummary(task), counts };
    }
    if (task.status === "claimed" && task.claimId === claimId) {
      return { ok: true, task, duplicate: true, counts };
    }
    if (
      task.status === "claimed" &&
      Date.now() - Date.parse(task.claimedAt ?? 0) <= CLAIM_STALE_MS
    ) {
      throw new Error("Agent task is already claimed by another worker.");
    }
    task.status = "claimed";
    task.claimId = claimId;
    task.claimedBy = trunc(args.worker ?? "gang-poller", 80);
    task.claimedAt = now();
    task.attempts = (task.attempts ?? 0) + 1;
    await loadAll();
    const placeholder = findMessage(all, task.nodeId, task.pendingMessageId);
    if (placeholder) {
      try {
        const p = JSON.parse(placeholder.payload || "{}");
        placeholder.payload = JSON.stringify({ ...p, agentStatus: "claimed" });
      } catch {
        // keep payload
      }
    }
    await persist();
    return { ok: true, task, duplicate: false, counts: agentQueueCache.counts };
  }

  const task = doc.tasks.find((t) => t.id === args.taskId) ?? null;

  if (action === "__agent_reply") {
    const state = requireClaim(task);
    if (state === "done") {
      return { ok: true, duplicate: true, replyMessageId: task.replyMessageId };
    }
    const reply = String(args.reply ?? "").trim();
    if (!reply) throw new Error("Reply is empty.");
    await loadAll();
    const filled = fillPlaceholder(all, task, reply.slice(0, 60000));
    // Hub doc only when the placeholder vanished and a fresh
    // message id must be minted; the normal fill path skips the
    // hub read+write entirely (Dayne's send already bumped the
    // thread's updatedAt, so list ordering is unaffected).
    const msg =
      filled ??
      appendMsg(await loadHub(), all, task.nodeId, "assistant", reply.slice(0, 60000), "done", {
        hostedAgent: true,
        agentTaskId: task.id,
        agentStatus: "done",
      });
    task.status = "done";
    task.completedAt = now();
    task.replyMessageId = msg.id;
    task.error = "";
    await persist();
    return { ok: true, duplicate: false, replyMessageId: msg.id };
  }

  if (action === "__agent_route") {
    const state = requireClaim(task);
    if (state === "done") {
      return {
        ok: true,
        duplicate: true,
        routedToNodeId: task.routedToNodeId,
        routingId: task.routingId,
      };
    }
    if (task.kind !== "loom-route") {
      throw new Error("Only loom-route tasks can route; reply in-thread instead.");
    }
    const routingId = `hosted-loom-${task.id}`;
    await loadHub();
    await loadAll();
    const routed = routeLoomInternal(hub, all, doc, {
      routingId,
      text: task.text,
      loomNodeId: task.nodeId,
      targetNodeId: args.targetNodeId,
      mode: "auto",
      score: Number(args.score) || 0,
      reason: String(args.reason ?? ""),
      receiptIntoMessageId: task.pendingMessageId,
    });
    task.status = "done";
    task.completedAt = now();
    task.routedToNodeId = args.targetNodeId;
    task.routingId = routingId;
    task.error = "";
    await persist();
    return {
      ok: true,
      duplicate: routed.duplicate,
      routedToNodeId: args.targetNodeId,
      routingId,
      targetTaskId: routed.taskId,
      delegated: routed.delegated,
    };
  }

  if (action === "__agent_complete") {
    const state = requireClaim(task);
    if (state === "done") return { ok: true, duplicate: true };
    const note = String(args.note ?? "").trim();
    await loadAll();
    if (note) {
      fillPlaceholder(all, task, note.slice(0, 60000));
    } else {
      const list = all[task.nodeId] ?? [];
      all[task.nodeId] = list.filter((m) => m.id !== task.pendingMessageId);
    }
    task.status = "done";
    task.completedAt = now();
    await persist();
    return { ok: true, duplicate: false };
  }

  if (action === "__agent_fail") {
    if (!task) throw new Error("Agent task not found.");
    if (task.status === "done") return { ok: true, duplicate: true, status: "done" };
    if (task.status === "failed") return { ok: true, duplicate: true, status: "failed" };
    requireClaim(task);
    const error = trunc(String(args.error ?? "unknown error"), 500);
    task.error = error;
    await loadAll();
    if (args.retryable && (task.attempts ?? 0) < 3) {
      task.status = "queued";
      task.claimId = null;
      task.claimedAt = null;
      const placeholder = findMessage(all, task.nodeId, task.pendingMessageId);
      if (placeholder) {
        placeholder.state = "pending";
        try {
          const p = JSON.parse(placeholder.payload || "{}");
          placeholder.payload = JSON.stringify({ ...p, agentStatus: "queued" });
        } catch {
          // keep payload
        }
      }
      await persist();
      return { ok: true, duplicate: false, status: "queued", attempts: task.attempts };
    }
    task.status = "failed";
    task.failedAt = now();
    fillPlaceholder(
      all,
      task,
      `Gang couldn't finish this one: ${error}. Send it again or ask in the Space.`,
      "failed",
    );
    await persist();
    return { ok: true, duplicate: false, status: "failed", attempts: task.attempts };
  }

  throw new Error(`Unknown agent action "${action}".`);
}


// ---- Cross-instance mutation serialization ----------------------------
//
// Blob is a document store, not a transactional database. All hosted
// mutations therefore require a shared Upstash Redis lock. The lock is
// acquired before reading mutable documents and held through every write.
// If the lock service is absent/unavailable, mutations fail closed (503).
// Read-only actions do not need Redis. The 90s lease exceeds the Vercel
// function's configured 60s maximum; crashed invocations self-release by
// expiry. This is a serialization guard, not a substitute for a database
// transaction or recovery journal across partial multi-document writes.

const MUTATION_LOCK_KEY = "mwa-dev:hosted:mutation-lock";
const SESSION_VERSION_KEY = "mwa-dev:hosted:session-version";
const SESSION_REVOKED_PREFIX = "mwa-dev:hosted:session-revoked:";
const JOURNAL_PENDING_KEY = "mwa-dev:hosted:journal-pending";
const JOURNAL_PATH = "mwa/operation-journal.json";
const JOURNAL_ALLOWED_PATHS = new Set([HUB_PATH, MESSAGES_PATH, AGENT_TASKS_PATH, AUTH_PATH]);
const MUTATION_LOCK_TTL_MS = 90_000;
const MUTATION_LOCK_WAIT_MS = 8_000;
const MUTATION_LOCK_RETRY_MS = 125;
const MUTATION_LOCK_RELEASE = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

class HostedServiceError extends Error {
  constructor(message, statusCode = 503) {
    super(message);
    this.name = "HostedServiceError";
    this.statusCode = statusCode;
  }
}

async function enforceLoginRateLimit(req, scope = "login") {
  const forwarded = String(req.headers["x-forwarded-for"] ?? "");
  const ip = String(req.headers["x-real-ip"] ?? forwarded.split(",")[0] ?? "unknown").trim().slice(0, 128) || "unknown";
  const key = "mwa-dev:hosted:login-rate:" + scope + ":" + createHmac("sha256", process.env.MWA_SESSION_SECRET ?? "mwa-dev").update(ip).digest("hex");
  const script = "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]) end; return {n,redis.call('PTTL',KEYS[1])}";
  const result = await lockCommand(["EVAL", script, "1", key, "900000"]);
  const count = Number(Array.isArray(result) ? result[0] : 0);
  const ttl = Number(Array.isArray(result) ? result[1] : 0);
  if (!Number.isFinite(count) || count > 8) {
    const error = new HostedServiceError("Too many login attempts. Wait before trying again.", 429);
    error.retryAfter = Math.max(1, Math.ceil((Number.isFinite(ttl) ? ttl : 60_000) / 1000));
    throw error;
  }
}

async function revokeSession(token) {
  if (!token) return;
  const [payload, signature] = String(token).split(".");
  const secret = process.env.MWA_SESSION_SECRET ?? "";
  if (!payload || !signature || !secret) return;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  if (!safeEqual(signature, expected)) return;
  try {
    const body = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (typeof body.jti !== "string" || !Number.isFinite(body.exp)) return;
    const ttl = Math.max(1, Math.ceil((body.exp - Date.now()) / 1000));
    await lockCommand(["SET", SESSION_REVOKED_PREFIX + body.jti, "1", "EX", String(ttl)]);
  } catch (error) {
    if (error instanceof HostedServiceError) throw error;
  }
}

async function lockCommand(command) {
  const endpoint = process.env.MWA_LOCK_REST_URL ?? "";
  const token = process.env.MWA_LOCK_REST_TOKEN ?? "";
  if (!endpoint || !token) {
    throw new HostedServiceError(
      "Hosted mutations are paused: configure MWA_LOCK_REST_URL and MWA_LOCK_REST_TOKEN for the shared mutation lock.",
      503,
    );
  }
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw new HostedServiceError("Mutation-lock endpoint is invalid.", 503);
  }
  if (url.protocol !== "https:" && !(url.hostname === "localhost" || url.hostname === "127.0.0.1")) {
    throw new HostedServiceError("Mutation-lock endpoint must use HTTPS.", 503);
  }
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    throw new HostedServiceError("Mutation-lock service is unavailable; no write was attempted.", 503);
  }
  if (!response.ok) {
    throw new HostedServiceError(`Mutation-lock service returned HTTP ${response.status}; no write was attempted.`, 503);
  }
  const payload = await response.json();
  if (payload?.error) {
    throw new HostedServiceError("Mutation-lock service rejected the command; no write was attempted.", 503);
  }
  return payload?.result;
}


async function applyJournalChanges(changes) {
  for (const [pathname, value] of Object.entries(changes)) {
    if (!JOURNAL_ALLOWED_PATHS.has(pathname)) {
      throw new HostedServiceError("Pending operation journal contains an unsupported document path.", 503);
    }
    if (value === null) await blobDelete(pathname);
    else await blobPut(pathname, value);
  }
}

async function recoverPendingJournal() {
  const journal = await blobGet(JOURNAL_PATH);
  if (!journal) {
    await lockCommand(["DEL", JOURNAL_PENDING_KEY]);
    return false;
  }
  if (
    journal.version !== 1 ||
    !journal.changes ||
    typeof journal.changes !== "object" ||
    Array.isArray(journal.changes) ||
    Object.keys(journal.changes).length < 2
  ) {
    throw new HostedServiceError("Pending hosted operation journal is malformed; writes are paused for manual recovery.", 503);
  }
  const restoredAuth = journal.changes[AUTH_PATH];
  if (restoredAuth && typeof restoredAuth.sessionVersion === "string") {
    await lockCommand(["SET", SESSION_VERSION_KEY, restoredAuth.sessionVersion]);
  }
  await applyJournalChanges(journal.changes);
  await blobDelete(JOURNAL_PATH);
  await lockCommand(["DEL", JOURNAL_PENDING_KEY]);
  return true;
}

async function commitDocuments(changes) {
  const entries = Object.entries(changes).filter(([, value]) => value !== undefined);
  if (!entries.length) return;
  if (entries.length === 1) {
    const [pathname, value] = entries[0];
    if (value === null) await blobDelete(pathname);
    else await blobPut(pathname, value);
    return;
  }
  for (const [pathname] of entries) {
    if (!JOURNAL_ALLOWED_PATHS.has(pathname)) {
      throw new HostedServiceError("Hosted multi-document commit contains an unsupported path.", 503);
    }
  }
  const journal = {
    version: 1,
    id: randomBytes(12).toString("hex"),
    createdAt: now(),
    changes: Object.fromEntries(entries),
  };
  // Set the Redis marker first. If the function dies before writing the
  // journal, recovery sees no journal and clears the harmless marker.
  await lockCommand(["SET", JOURNAL_PENDING_KEY, journal.id]);
  await blobPut(JOURNAL_PATH, journal);
  await applyJournalChanges(journal.changes);
  await blobDelete(JOURNAL_PATH);
  await lockCommand(["DEL", JOURNAL_PENDING_KEY]);
}

async function recoverIfPending() {
  if (await lockCommand(["GET", JOURNAL_PENDING_KEY])) {
    await withMutationLock(async () => null);
  }
}

async function acquireMutationLock() {
  const owner = randomBytes(24).toString("hex");
  const deadline = Date.now() + MUTATION_LOCK_WAIT_MS;
  while (Date.now() < deadline) {
    const result = await lockCommand([
      "SET",
      MUTATION_LOCK_KEY,
      owner,
      "NX",
      "PX",
      String(MUTATION_LOCK_TTL_MS),
    ]);
    if (result === "OK") return owner;
    await sleep(MUTATION_LOCK_RETRY_MS);
  }
  throw new HostedServiceError("Another hosted mutation is still running. Retry shortly.", 503);
}

async function withMutationLock(work) {
  const owner = await acquireMutationLock();
  try {
    if (await lockCommand(["GET", JOURNAL_PENDING_KEY])) {
      await recoverPendingJournal();
    }
    return await work();
  } finally {
    try {
      await lockCommand(["EVAL", MUTATION_LOCK_RELEASE, "1", MUTATION_LOCK_KEY, owner]);
    } catch (error) {
      // Do not turn a committed mutation into an ambiguous client retry.
      // The bounded lease expires automatically if release cannot reach Redis.
      console.error("Hosted mutation lock release failed; lease will expire.", error instanceof Error ? error.message : "unknown");
    }
  }
}

const AGENT_READ_ACTIONS = new Set(["__agent_health", "__agent_check", "__agent_list"]);
const USER_READ_ACTIONS = new Set([
  "getState",
  "getThread",
  "listSpaces",
  "getFiles",
  "getFilePreview",
  "getWorkQueue",
  "getGithubSync",
  "listConnectorOperations",
  "integrationHealth",
]);

// ---- HTTP ---------------------------------------------------------------

const ALLOWED_ORIGINS = new Set([
  "https://gemquota.github.io",
  "https://mwa-dev.vercel.app",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);

function sessionCookie(token) {
  return `mwa_session=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${30 * 24 * 3600}`;
}

export default async function handler(req, res) {
  const origin = req.headers.origin ?? "";
  if (ALLOWED_ORIGINS.has(origin)) {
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
      agentConfigured: agentConfigured(),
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
        await withMutationLock(async () => {
          // Rotate the shared epoch before deleting auth. Every previously
          // issued session then fails validation, even if its HMAC is valid.
          await lockCommand(["SET", SESSION_VERSION_KEY, randomBytes(24).toString("hex")]);
          await blobDelete(AUTH_PATH);
        });
        res.status(200).json({ data: { ok: true, reset: true, sessionsRevoked: true } });
        return;
      }
      const { hub, messages } = args;
      if (!hub || typeof hub !== "object" || !Array.isArray(hub.nodes)) {
        res.status(400).json({ error: "Import expects {hub, messages}." });
        return;
      }
      hub.importedAt = now();
      await withMutationLock(() =>
        commitDocuments({ [HUB_PATH]: hub, [MESSAGES_PATH]: messages ?? {} }),
      );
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
          authenticated: await validSession(requestSession(req)),
          agentConfigured: agentConfigured(),
        },
      });
      return;
    }

    // Gang's poller: agent token header only. A user session does
    // not open these, and the agent token is not a session — it
    // falls through to the login check below and gets 401 there.
    if (action.startsWith("__agent_")) {
      if (!validAgentToken(req)) {
        res.status(401).json({ error: "Agent token required." });
        return;
      }
      if (await lockCommand(["GET", JOURNAL_PENDING_KEY])) {
        await recoverIfPending();
      }
      const data = AGENT_READ_ACTIONS.has(action)
        ? await handleAgent(action, args)
        : await withMutationLock(() => handleAgent(action, args));
      res.status(200).json({
        data,
        changedData:
          action !== "__agent_list" &&
          action !== "__agent_health" &&
          action !== "__agent_check",
      });
      return;
    }

    if (action === "__setup") {
      await enforceLoginRateLimit(req, "setup");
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
      const setup = await withMutationLock(async () => {
        const existing = await blobGet(AUTH_PATH);
        if (existing) return { conflict: true };
        const salt = randomBytes(16).toString("hex");
        const sessionVersion = randomBytes(24).toString("hex");
        const token = sessionToken(sessionVersion);
        await lockCommand(["SET", SESSION_VERSION_KEY, sessionVersion]);
        await blobPut(AUTH_PATH, {
          salt,
          hash: hashPassword(password, salt),
          sessionVersion,
          createdAt: now(),
        });
        return { token };
      });
      if (setup.conflict) {
        res.status(409).json({ error: "Hosted hub is already claimed. Log in instead." });
        return;
      }
      res.setHeader("Set-Cookie", sessionCookie(setup.token));
      res.status(200).json({ data: { ok: true, token: setup.token } });
      return;
    }

    if (action === "__login") {
      await enforceLoginRateLimit(req);
      // Serialize login with reset/setup so a login that read the old auth
      // document cannot restore its session epoch after a concurrent reset.
      const login = await withMutationLock(async () => {
        const auth = await blobGet(AUTH_PATH);
        if (!auth) return { notSetup: true };
        const password = String(args.password ?? "");
        if (!safeEqual(hashPassword(password, auth.salt), auth.hash)) {
          return { wrongPassword: true };
        }
        let sessionVersion = auth.sessionVersion;
        if (typeof sessionVersion !== "string" || !sessionVersion) {
          sessionVersion = randomBytes(24).toString("hex");
          auth.sessionVersion = sessionVersion;
          await blobPut(AUTH_PATH, auth);
        }
        const activeVersion = await lockCommand(["GET", SESSION_VERSION_KEY]);
        if (activeVersion !== sessionVersion) {
          await lockCommand(["SET", SESSION_VERSION_KEY, sessionVersion]);
        }
        return { token: sessionToken(sessionVersion) };
      });
      if (login.notSetup) {
        res.status(409).json({ error: "Hosted hub isn't claimed yet. Use the setup code first." });
        return;
      }
      if (login.wrongPassword) {
        await sleep(600);
        res.status(401).json({ error: "Wrong password." });
        return;
      }
      res.setHeader("Set-Cookie", sessionCookie(login.token));
      res.status(200).json({ data: { ok: true, token: login.token } });
      return;
    }

    if (action === "__logout") {
      const token = requestSession(req);
      await revokeSession(token);
      res.setHeader("Set-Cookie", "mwa_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0");
      res.status(200).json({ data: { ok: true, sessionRevoked: true } });
      return;
    }

    // Everything else is Dayne's real data: session required. Recheck
    // the session epoch inside the mutation lock so an auth reset cannot
    // race a request that validated just before revocation.
    const token = requestSession(req);
    if (!(await validSession(token))) {
      res.status(401).json({ error: "Login required. This is Dayne's private hosted hub." });
      return;
    }
    await recoverIfPending();
    let data;
    if (USER_READ_ACTIONS.has(action)) {
      data = await handle(action, args);
      // If an auth reset raced a read, do not return the private snapshot.
      if (!(await validSession(token))) {
        res.status(401).json({ error: "Session was revoked during the request." });
        return;
      }
    } else {
      data = await withMutationLock(async () => {
        if (!(await validSession(token))) {
          throw new HostedServiceError("Session was revoked before the mutation began.", 401);
        }
        return handle(action, args);
      });
    }
    res.status(200).json({ data, changedData: !USER_READ_ACTIONS.has(action) });
  } catch (e) {
    const statusCode = Number(e?.statusCode) || 500;
    if (statusCode === 503) res.setHeader("Retry-After", "2");
    if (statusCode === 429) res.setHeader("Retry-After", String(Math.max(1, Number(e?.retryAfter) || 60)));
    res.status(statusCode).json({ error: e instanceof Error ? e.message : String(e) });
  }
}
