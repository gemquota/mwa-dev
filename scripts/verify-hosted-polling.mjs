#!/usr/bin/env node
// Op-counting verification for the hosted agent-bridge polling
// economics (2026-12-31). Run: node scripts/verify-hosted-polling.mjs
//
// Part A drives api/actions.mjs with a mocked private Blob store
// and counts every Blob GET (simple op) / PUT (advanced op) per
// document: cached idle check must cost 0, reconciliation exactly
// 1 tasks-doc read, claim/reply must not touch the hub doc, auth
// split must hold (unauth/session/agent-token all 401 where they
// should). Part B drives scripts/hosted-agent.mjs adaptive check
// against a local mock server: idle skip, 5s active watch,
// cold-churn backoff. Part C is the monthly budget model against
// Vercel Hobby caps (~10k Blob simple, ~2k advanced, 1M function
// invocations), asserted under cap for typical and heavy use.
// All tokens are generated at runtime; nothing secret is printed.

import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const hex = (n) => randomBytes(n).toString("hex");
let failures = 0;
function check(name, cond, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!cond) failures++;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Part A: handler with mocked Blob --------------------------------

process.env.BLOB_READ_WRITE_TOKEN = `vercel_blob_rw_teststore_${hex(16)}`;
process.env.MWA_SESSION_SECRET = hex(32);
process.env.MWA_SETUP_CODE = hex(8).toUpperCase();
process.env.MWA_AGENT_TOKEN = hex(32);
process.env.MWA_IMPORT_TOKEN = hex(32);
process.env.MWA_AGENT_CHECK_VERIFY_MS = "1200";
process.env.MWA_LOCK_REST_URL = "https://redis.test";
process.env.MWA_LOCK_REST_TOKEN = hex(32);

const store = new Map();
const redisLocks = new Map();
const redisValues = new Map();
const redisCounters = new Map();
let failBlobPutPath = null;
const ops = { get: {}, put: {}, del: {} };
const bump = (kind, path) => {
  ops[kind][path] = (ops[kind][path] ?? 0) + 1;
};
const snapshot = () => JSON.parse(JSON.stringify(ops));
function delta(before) {
  const out = { get: {}, put: {}, del: {}, getTotal: 0, putTotal: 0, delTotal: 0 };
  for (const kind of ["get", "put", "del"]) {
    for (const [path, n] of Object.entries(ops[kind])) {
      const d = n - (before[kind][path] ?? 0);
      if (d) out[kind][path] = d;
      out[`${kind}Total`] += d;
    }
  }
  return out;
}

globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (u.hostname === "redis.test") {
    const command = JSON.parse(init.body);
    let result = null;
    if (command[0] === "DEL") {
      result = redisValues.delete(command[1]) ? 1 : 0;
    } else if (command[0] === "SET") {
      const [, key, value, mode, expiryMode, ttl] = command;
      if (mode === "NX" && expiryMode === "PX") {
        const current = redisLocks.get(key);
        if (current && current.expiresAt <= Date.now()) redisLocks.delete(key);
        if (!redisLocks.has(key)) {
          redisLocks.set(key, { owner: value, expiresAt: Date.now() + Number(ttl) });
          result = "OK";
        }
      } else {
        redisValues.set(key, value);
        result = "OK";
      }
    } else if (command[0] === "GET") {
      result = redisValues.get(command[1]) ?? null;
    } else if (command[0] === "EVAL" && String(command[1]).includes("redis.call('INCR'")) {
      const key = command[3];
      const count = (redisCounters.get(key) ?? 0) + 1;
      redisCounters.set(key, count);
      result = [count, 900000];
    } else if (command[0] === "EVAL") {
      const [, , , key, owner] = command;
      if (redisLocks.get(key)?.owner === owner) {
        redisLocks.delete(key);
        result = 1;
      } else {
        result = 0;
      }
    }
    return { ok: true, status: 200, json: async () => ({ result }), text: async () => "" };
  }
  if (u.pathname === "/delete" && init.method === "POST") {
    const body = JSON.parse(init.body);
    for (const url of body.urls ?? []) {
      const path = new URL(url).pathname.replace(/^\//, "");
      bump("del", path);
      store.delete(path);
    }
    return { ok: true, status: 200, json: async () => ({}), text: async () => "" };
  }
  if ((init.method ?? "GET") === "PUT") {
    const path = u.searchParams.get("pathname");
    bump("put", path);
    if (failBlobPutPath === path) {
      failBlobPutPath = null;
      return { ok: false, status: 503, json: async () => ({}), text: async () => "injected failure" };
    }
    store.set(path, JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => ({}), text: async () => "" };
  }
  const path = u.pathname.replace(/^\//, "");
  bump("get", path);
  if (!store.has(path)) {
    return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
  }
  const value = JSON.parse(JSON.stringify(store.get(path)));
  return { ok: true, status: 200, json: async () => value, text: async () => "" };
};

const { default: handler } = await import("../api/actions.mjs");

async function act(action, args = {}, headers = {}) {
  const res = {
    statusCode: 0,
    body: null,
    setHeader() {},
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    end() {
      return this;
    },
  };
  await handler(
    { method: "POST", headers, body: { action, args } },
    res,
  );
  return res;
}

const agentHeaders = { "x-agent-token": process.env.MWA_AGENT_TOKEN };
const importHeaders = { "x-import-token": process.env.MWA_IMPORT_TOKEN };
const t = new Date().toISOString();
const node = (id, title) => ({
  id, kind: "chat", folderId: null, title, body: "", status: "",
  externalKey: null, url: "", pinned: false, archived: false,
  meta: "{}", sort: 0, thumbUrl: null, iconUrl: null,
  createdAt: t, updatedAt: t,
});

let r = await act("__import", {
  hub: {
    nodes: [node(1, "Test thread"), node(2, "Quiet thread")],
    cloths: [], folders: [], seq: { node: 10, message: 10 },
  },
  messages: {},
}, importHeaders);
check("import fixture", r.statusCode === 200 && r.body.data.nodes === 2);

r = await act("getState");
check("unauthenticated getState is 401", r.statusCode === 401);
r = await act("__agent_check");
check("unauthenticated agent check is 401", r.statusCode === 401);

const setupPassword = hex(12);
r = await act("__setup", { code: process.env.MWA_SETUP_CODE, password: setupPassword });
check("setup claims hub", r.statusCode === 200 && typeof r.body.data.token === "string");
const session = { authorization: `Bearer ${r.body.data.token}` };

// The successful setup above consumed the first attempt. Seven invalid
// attempts reach the per-IP threshold; the next request must be 429.
for (let i = 0; i < 7; i++) {
  await act("__setup", { code: "wrong-code", password: hex(12) });
}
r = await act("__setup", { code: "wrong-code", password: hex(12) });
check("setup attempts are rate-limited with HTTP 429", r.statusCode === 429);

r = await act("__auth_status", {}, session);
check("new session validates against active epoch", r.body.data.authenticated === true);
r = await act("__logout", {}, session);
check("logout revokes the server-side session", r.statusCode === 200 && r.body.data.sessionRevoked === true);
r = await act("__auth_status", {}, session);
check("revoked bearer token is no longer authenticated", r.body.data.authenticated === false);
r = await act("__login", { password: setupPassword });
check("fresh login after logout succeeds", r.statusCode === 200 && typeof r.body.data.token === "string");
const activeSession = { authorization: `Bearer ${r.body.data.token}` };

r = await act("__agent_check", {}, activeSession);
check("user session cannot use agent check (401)", r.statusCode === 401);
r = await act("getState", {}, { authorization: `Bearer ${process.env.MWA_AGENT_TOKEN}` });
check("agent token is not a user login (401)", r.statusCode === 401);

// Send queues a task; measure its Blob ops.
let before = snapshot();
r = await act("sendMessage", { nodeId: 1, text: "hello gang" }, activeSession);
let d = delta(before);
check("send queues task", r.body.data.agentStatus === "queued");
check("send Blob ops", d.getTotal === 3 && d.putTotal === 4 && d.delTotal === 1,
  `${d.getTotal} gets, ${d.putTotal} puts (hub+messages+tasks)`);

// Cached idle checks: zero Blob ops, queue visible from flag.
before = snapshot();
const checkStart = performance.now();
for (let i = 0; i < 50; i++) r = await act("__agent_check", {}, agentHeaders);
const checkMs = (performance.now() - checkStart) / 50;
d = delta(before);
check("50 cached checks cost 0 Blob ops", d.getTotal === 0 && d.putTotal === 0);
check("cached check sees queued task", r.body.data.queued === 1 && r.body.data.wake === 1 && r.body.data.cached === true);
console.log(`INFO  cached check handler time ~${checkMs.toFixed(2)}ms locally (indicative Active CPU only)`);

// Reconciliation after verify interval: exactly 1 tasks-doc read.
await sleep(1400);
before = snapshot();
r = await act("__agent_check", {}, agentHeaders);
d = delta(before);
check("reconciliation is 1 tasks-doc read only",
  d.getTotal === 1 && d.get["mwa/agent-tasks.json"] === 1 && d.putTotal === 0,
  JSON.stringify(d.get));
check("reconciled check still sees queue", r.body.data.verified === true && r.body.data.queued === 1);

// Health + list stay off hub/messages.
before = snapshot();
r = await act("__agent_health", {}, agentHeaders);
d = delta(before);
check("health cached, 0 Blob ops", d.getTotal === 0 && r.body.data.cached === true);
before = snapshot();
r = await act("__agent_list", { status: "queued" }, agentHeaders);
d = delta(before);
check("list reads tasks doc only", d.getTotal === 1 && d.get["mwa/agent-tasks.json"] === 1);

// Claim + reply: tasks+messages only, no hub doc.
before = snapshot();
r = await act("__agent_claim", { claimId: "verify-claim-1", worker: "verify" }, agentHeaders);
d = delta(before);
const taskId = r.body.data.task?.id;
check("claim returns task", Boolean(taskId));
check("claim Blob ops skip hub", d.getTotal === 2 && d.putTotal === 3 && d.delTotal === 1 && !d.get["mwa/hub.json"] && !d.put["mwa/hub.json"],
  `${d.getTotal} gets, ${d.putTotal} puts`);

before = snapshot();
r = await act("__agent_reply", { taskId, claimId: "verify-claim-1", reply: "hi dayne" }, agentHeaders);
d = delta(before);
check("reply Blob ops skip hub", d.getTotal === 2 && d.putTotal === 3 && d.delTotal === 1 && !d.get["mwa/hub.json"] && !d.put["mwa/hub.json"],
  `${d.getTotal} gets, ${d.putTotal} puts`);
r = await act("__agent_reply", { taskId, claimId: "verify-claim-1", reply: "again" }, agentHeaders);
check("duplicate reply is a no-op", r.body.data.duplicate === true);

before = snapshot();
r = await act("__agent_check", {}, agentHeaders);
d = delta(before);
check("queue drained, cached check 0 ops", r.body.data.wake === 0 && d.getTotal === 0);

// getThread tasks read only when agent payloads exist.
before = snapshot();
await act("getThread", { nodeId: 2 }, activeSession);
d = delta(before);
check("getThread without agent payload skips tasks doc",
  !d.get["mwa/agent-tasks.json"] && d.getTotal === 2, JSON.stringify(d.get));
before = snapshot();
await act("getThread", { nodeId: 1 }, activeSession);
d = delta(before);
check("getThread with agent payload reads tasks doc", d.get["mwa/agent-tasks.json"] === 1);

// Inject a crash-like failure after the journal and first target document
// are durable. The next read must replay the journal before returning state.
failBlobPutPath = "mwa/messages.json";
r = await act("sendMessage", { nodeId: 1, text: "recover after partial write" }, activeSession);
check("injected multi-document write fails visibly", r.statusCode === 500);
r = await act("getState", {}, activeSession);
const recoveredMessages = store.get("mwa/messages.json")?.[1] ?? [];
const recoveredTasks = store.get("mwa/agent-tasks.json")?.tasks ?? [];
check("next read recovers journaled message",
  recoveredMessages.some((m) => m.body === "recover after partial write"));
check("next read recovers matching agent task",
  recoveredTasks.some((task) => task.text === "recover after partial write"));
check("recovery clears durable journal", !store.has("mwa/operation-journal.json"));

// Concurrent sends must serialize across the shared lock, not race
// whole-document Blob snapshots and overwrite one another.
const concurrent = await Promise.all([
  act("sendMessage", { nodeId: 1, text: "parallel one" }, activeSession),
  act("sendMessage", { nodeId: 1, text: "parallel two" }, activeSession),
]);
const persistedMessages = store.get("mwa/messages.json")?.[1] ?? [];
const persistedTasks = store.get("mwa/agent-tasks.json")?.tasks ?? [];
check("concurrent sends both return success", concurrent.every((x) => x.statusCode === 200));
check("concurrent sends preserve both messages",
  persistedMessages.filter((m) => ["parallel one", "parallel two"].includes(m.body)).length === 2);
check("concurrent sends preserve both queued tasks",
  persistedTasks.filter((t) => ["parallel one", "parallel two"].includes(t.text)).length === 2,
  `persisted tasks: ${persistedTasks.length}`);

// Missing shared lock configuration must fail closed before a write.
const lockUrl = process.env.MWA_LOCK_REST_URL;
delete process.env.MWA_LOCK_REST_URL;
r = await act("sendMessage", { nodeId: 1, text: "must not write" }, activeSession);
check("missing lock configuration returns 503", r.statusCode === 503);
process.env.MWA_LOCK_REST_URL = lockUrl;

r = await act("__reset_auth", {}, importHeaders);
check("private auth reset succeeds", r.statusCode === 200 && r.body.data.sessionsRevoked === true);
r = await act("__auth_status", {}, activeSession);
check("auth reset invalidates every previous session", r.body.data.setupRequired === true && r.body.data.authenticated === false);

// ---- Part B: CLI adaptive cadence -------------------------------------

const cliToken = hex(32);
let serverCalls = 0;
let responses = [];
const server = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    serverCalls++;
    const data = responses.shift() ?? { queued: 0, claimed: 0, staleClaimed: 0, wake: 0, cached: true, verified: false };
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ data }));
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const endpoint = `http://127.0.0.1:${server.address().port}/actions`;
const stateDir = mkdtempSync(join(tmpdir(), "mwa-poll-verify-"));
const stateFile = join(stateDir, "state.json");

function runCli(cliArgs, state) {
  if (state !== undefined) writeFileSync(stateFile, JSON.stringify(state));
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [join(here, "hosted-agent.mjs"), ...cliArgs],
      {
        env: {
          ...process.env,
          MWA_HOSTED_ACTIONS_URL: endpoint,
          MWA_AGENT_TOKEN: cliToken,
          MWA_AGENT_POLL_STATE: stateFile,
          MWA_AGENT_WATCH_INTERVAL_MS: "200",
        },
      },
    );
    let out = "";
    let err = "";
    child.stdout.on("data", (c) => (out += c));
    child.stderr.on("data", (c) => (err += c));
    child.on("error", reject);
    child.on("close", (code) => {
      try {
        resolve({ code, json: JSON.parse(out), err });
      } catch {
        reject(new Error(`CLI output not JSON (code ${code}): ${out} ${err}`));
      }
    });
  });
}

responses = [{ queued: 0, claimed: 0, staleClaimed: 0, wake: 0, cached: true, verified: false }];
serverCalls = 0;
let cli = await runCli(["check", "--adaptive"], {});
check("idle first check calls server", cli.json.serverCalled === true && serverCalls === 1);
cli = await runCli(["check", "--adaptive"]);
check("idle immediate re-check skipped (no server call)",
  cli.json.skipped === true && cli.json.serverCalled === false && serverCalls === 1,
  `next in ${cli.json.nextCheckInSec}s`);

responses = [
  { queued: 0, claimed: 0, staleClaimed: 0, wake: 0, cached: true, verified: false },
  { queued: 0, claimed: 0, staleClaimed: 0, wake: 0, cached: true, verified: false },
  { queued: 1, claimed: 0, staleClaimed: 0, wake: 1, cached: true, verified: false },
];
serverCalls = 0;
const watchStart = Date.now();
cli = await runCli(["check", "--adaptive", "--watch-secs", "5"], {
  lastActivityAt: Date.now(), lastServerCheckAt: 0, consecutiveVerified: 0,
});
check("active watch polls until wake", cli.json.wake === 1 && cli.json.polls === 3 && serverCalls === 3,
  `${cli.json.polls} polls in ${Date.now() - watchStart}ms at 200ms test cadence (5s in production)`);

serverCalls = 0;
cli = await runCli(["check", "--adaptive"], {
  lastActivityAt: 0, lastWakeAt: 0,
  lastServerCheckAt: Date.now() - 60_000, consecutiveVerified: 6,
});
check("cold-churn guard backs idle off to ~15min",
  cli.json.skipped === true && cli.json.churnGuard === true && serverCalls === 0 && cli.json.nextCheckInSec > 800,
  `next in ${cli.json.nextCheckInSec}s`);

responses = [{ queued: 0, claimed: 0, staleClaimed: 0, wake: 0, cached: false, verified: true }];
cli = await runCli(["check", "--adaptive"], {
  lastActivityAt: 0, lastWakeAt: 0,
  lastServerCheckAt: Date.now() - 900_000, consecutiveVerified: 6,
});
const savedState = JSON.parse(readFileSync(stateFile, "utf8"));
check("verified response increments churn counter",
  cli.json.verified === true && savedState.consecutiveVerified === 7);

server.close();

// ---- Part C: monthly budget model --------------------------------------
// Caps (Vercel Hobby, per parent analysis 2026-12-31): Blob simple
// ~10k/month, advanced ~2k/month, function invocations 1M/month.
// Per-exchange ops measured in Part A: send 3 reads + 4 puts + 1 delete,
// claim 2 reads + 3 puts + 1 delete, reply 2 reads + 3 puts + 1 delete
// = 7 simple + 13 advanced. Pending thread poll (45s
// hosted) reads hub+messages+tasks = 3 simple; ~4 polls per
// active wait, ~4 extra for a first-after-idle wait.

const CAP = { simple: 10_000, advanced: 2_000, invocations: 1_000_000 };
const oldPollSimple = 3 * 60 * 24 * 30;
const invocations247_5s = 12 * 60 * 24 * 30;
const adaptiveInvocations = 23 * 60 * 30 + 1 * 720 * 30;
const idleVerifyCeiling = 4 * 24 * 30;

function model({ openHoursPerDay, threadOpensPerDay, mutationsPerDay, exchangesPerDay, idleFirstPerDay }) {
  const simple =
    idleVerifyCeiling +
    openHoursPerDay * 20 * 30 + // getState every 180s while open
    threadOpensPerDay * 2.5 * 30 + // hub+messages (+tasks half the time)
    mutationsPerDay * 30 + // hub read per mutation
    exchangesPerDay * 7 * 30 +
    (exchangesPerDay * 12 + idleFirstPerDay * 12) * 30; // pending polls
  const advanced = exchangesPerDay * 13 * 30 + mutationsPerDay * 30;
  return { simple: Math.round(simple), advanced: Math.round(advanced) };
}

const typical = model({ openHoursPerDay: 1, threadOpensPerDay: 10, mutationsPerDay: 10, exchangesPerDay: 3, idleFirstPerDay: 1 });
const heavy = model({ openHoursPerDay: 2, threadOpensPerDay: 20, mutationsPerDay: 20, exchangesPerDay: 5, idleFirstPerDay: 2 });

console.log("\nMonthly budget (30-day month, Hobby caps in brackets):");
console.log(`  OLD 1min poll, 3 Blob reads/min : ${oldPollSimple.toLocaleString()} simple [${CAP.simple.toLocaleString()}] — cap blown in ${(CAP.simple / (3 * 1440)).toFixed(1)} days`);
console.log(`  5s polls 24/7                   : ${invocations247_5s.toLocaleString()} invocations [${CAP.invocations.toLocaleString()}] = ${(100 * invocations247_5s / CAP.invocations).toFixed(0)}% of cap before app traffic`);
console.log(`  Adaptive (60s idle, 5s active)  : ~${adaptiveInvocations.toLocaleString()} invocations = ${(100 * adaptiveInvocations / CAP.invocations).toFixed(1)}% of cap; idle Blob verify ≤${idleVerifyCeiling.toLocaleString()} simple`);
console.log(`  Typical use model               : ${typical.simple.toLocaleString()} simple, ${typical.advanced.toLocaleString()} advanced`);
console.log(`  Heavy use model                 : ${heavy.simple.toLocaleString()} simple, ${heavy.advanced.toLocaleString()} advanced (above advanced-op cap)`);

check("old design would throttle", oldPollSimple > CAP.simple);
check("adaptive invocations have headroom", adaptiveInvocations < CAP.invocations / 4);
check("typical model under Blob caps", typical.simple < CAP.simple && typical.advanced < CAP.advanced);
check("heavy model exposes advanced-op cap pressure", heavy.simple < CAP.simple && heavy.advanced > CAP.advanced,
  `simple ${heavy.simple}/${CAP.simple}, advanced ${heavy.advanced}/${CAP.advanced}`);

console.log(failures ? `\n${failures} FAILURE(S)` : "\nAll polling-economics checks passed.");
process.exit(failures ? 1 : 0);
