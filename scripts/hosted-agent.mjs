#!/usr/bin/env node
// Gang's hosted-hub poller client (2026-12-31).
//
// The hosted mwa-dev server (api/actions.mjs on Vercel) queues a
// durable agent task whenever Dayne sends a message in a hosted
// thread or loom folder. This CLI is how Gang works that queue:
// claim a task (with its bounded thread-context snapshot), then
// reply in-thread, route a loom message, complete, or fail it.
// Claim/reply/route are idempotent server-side, so retrying a
// command with the same claim id can never double-post.
//
// Polling economics (Dayne, 2026-12-31: "Is that 1m polling gunna
// get throttled tho" / "Can we use functions to check for new
// messages to relay"): yes, and yes. The Vercel Function itself
// is the relay check — __agent_check answers from an in-memory
// queue flag set on send in the same instance, with zero Blob
// operations per idle poll, plus one bounded reconciliation read
// of the tasks doc at most every 15 minutes to survive function
// recycle / multi-instance sends. The flag is only a wake
// optimisation; the durable task stays in Blob. The original
// check read hub+messages+tasks every minute (~129,600 Blob
// simple ops/month vs the ~10k Hobby cap — throttled in ~2.3
// days); function invocations were never the constraint
// (~43k/month at 1/min vs the 1M Hobby cap).
//
// Cadence (Dayne, 2026-12-31: "Then can't we do 5s polls"):
// 5s polling 24/7 would be ~518,400 function invocations/month —
// under the 1M Hobby cap but over half of it before any app
// traffic, plus 518k hook/node spawns on Gang's machine and the
// Active CPU to match. So 5s only inside a bounded active
// window, adaptive otherwise. The hook fires every 60s and runs
// `check --adaptive --watch-secs 55`; this CLI decides from a
// small state file (~/.config/mwa-dev/agent-poll-state.json):
//   - active (task seen/handled in the last 30 min): watch loop
//     checks the function every 5s for the rest of that minute,
//     exiting early the moment work appears
//   - idle: one check per hook fire, ~60s (function invocations
//     ~43,200/month if idle all month; Blob verify reads bounded
//     server-side to ~2,880/month regardless of check cadence)
//   - cold-churn guard: if every check is paying a Blob verify
//     read (server reports verified:true repeatedly, i.e.
//     instances are not being reused), idle backs off to 15 min
//     and the watch loop stops, keeping verify reads at the same
//     ~2,880/month ceiling.
// Modelled invocations: 2 sessions/day with 30-min active windows
// = ~21,600 active (5s) + ~41,400 idle (60s) ≈ 63k/month, ~6% of
// cap, vs 518k for 24/7 5s. Blob ops are identical either way
// (cached flag; verify ≤1/15 min) — cadence costs function
// invocations and CPU, not Blob ops.
// Honest latency: first message after a quiet spell usually
// discovered within ~1 min, worst case ~15 min (recycle +
// reconciliation window); once talking, ~5s discovery, plus the
// agent run itself.
//
// Auth: MWA_AGENT_TOKEN env var, or ~/.config/mwa-dev/agent.token
// (chmod 600; the same value lives in the Vercel project's
// MWA_AGENT_TOKEN env var). The token is never printed. It opens
// only the __agent_* actions — it is not a user login.
//
// Endpoint: MWA_HOSTED_ACTIONS_URL, default the production hub.
//
// Usage:
//   node scripts/hosted-agent.mjs health
//   node scripts/hosted-agent.mjs list [--status queued]
//   node scripts/hosted-agent.mjs check [--adaptive] [--watch-secs <n>]
//   node scripts/hosted-agent.mjs claim [--task <id>] [--claim <claimId>]
//   node scripts/hosted-agent.mjs reply --task <id> --claim <claimId> (--text <md> | --file <path>)
//   node scripts/hosted-agent.mjs route --task <id> --claim <claimId> --target <nodeId> [--reason <why>] [--score <n>]
//   node scripts/hosted-agent.mjs complete --task <id> --claim <claimId> [--note <md>]
//   node scripts/hosted-agent.mjs fail --task <id> --claim <claimId> --error <why> [--retryable]
//
// A hook (mwa-hosted-agent, 60s fire) runs
// `check --adaptive --watch-secs 55` and wakes Gang only when
// wake > 0; the woken worker claims and answers each task. Work
// commands stamp activity in the state file so follow-up
// messages in the same conversation are picked up at 5s cadence.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";

const ENDPOINT =
  process.env.MWA_HOSTED_ACTIONS_URL ?? "https://mwa-dev.vercel.app/actions";

// Adaptive cadence (see header). Tolerances shave a few seconds
// so a 60s hook fire is never skipped by jitter at the boundary.
const ACTIVE_WINDOW_MS = 30 * 60 * 1000;
const ACTIVE_INTERVAL_MS = 45 * 1000;
const ACTIVE_CHURN_INTERVAL_MS = 110 * 1000;
const IDLE_INTERVAL_MS = 50 * 1000;
const IDLE_CHURN_INTERVAL_MS = 890 * 1000;
const CHURN_THRESHOLD = 6;
// 5s watch cadence inside the active window. Env override exists
// for the local verification script; clamped to sane bounds.
const WATCH_INTERVAL_MS = Math.min(
  60 * 1000,
  Math.max(100, Number(process.env.MWA_AGENT_WATCH_INTERVAL_MS) || 5000),
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function token() {
  if (process.env.MWA_AGENT_TOKEN) return process.env.MWA_AGENT_TOKEN.trim();
  const path =
    process.env.MWA_AGENT_TOKEN_FILE ??
    join(homedir(), ".config", "mwa-dev", "agent.token");
  try {
    return readFileSync(path, "utf8").trim();
  } catch {
    throw new Error(
      `No agent token: set MWA_AGENT_TOKEN or write ${path} (chmod 600) with the value from the Vercel project's MWA_AGENT_TOKEN env var.`,
    );
  }
}

async function call(action, args) {
  // Hard timeout: a hanging fetch (network stall, egress approval
  // pending) must fail the check fast and silent, never stack up
  // poller processes minute after minute.
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-agent-token": token(),
    },
    body: JSON.stringify({ action, args }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.error) {
    throw new Error(body?.error ?? `Hosted server answered ${res.status}.`);
  }
  return body.data;
}

// ---- Adaptive poll state ----------------------------------------------
// Best-effort: a missing/corrupt state file just means "check
// now"; state failures never block checking or working the queue.

function statePath() {
  return (
    process.env.MWA_AGENT_POLL_STATE ??
    join(homedir(), ".config", "mwa-dev", "agent-poll-state.json")
  );
}

function readState() {
  try {
    const v = JSON.parse(readFileSync(statePath(), "utf8"));
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

function writeState(state) {
  try {
    const path = statePath();
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(path, JSON.stringify(state), { mode: 0o600 });
  } catch {
    // Cadence state is an optimisation, never a blocker.
  }
}

function stampActivity() {
  const state = readState();
  state.lastActivityAt = Date.now();
  writeState(state);
}

function pollMode(state, nowMs) {
  const lastActivity = Math.max(
    Number(state.lastActivityAt) || 0,
    Number(state.lastWakeAt) || 0,
  );
  const active = nowMs - lastActivity < ACTIVE_WINDOW_MS;
  const churn = (Number(state.consecutiveVerified) || 0) >= CHURN_THRESHOLD;
  const intervalMs = active
    ? churn
      ? ACTIVE_CHURN_INTERVAL_MS
      : ACTIVE_INTERVAL_MS
    : churn
      ? IDLE_CHURN_INTERVAL_MS
      : IDLE_INTERVAL_MS;
  return { active, churn, intervalMs };
}

async function serverCheck(state, mode) {
  const nowMs = Date.now();
  const data = await call("__agent_check", {});
  const wake = Number(data.wake ?? data.queued ?? 0);
  state.lastServerCheckAt = nowMs;
  // A verified response means the server paid a Blob read. One
  // after a recycle is normal; every time means cold churn.
  if (data.verified) {
    state.consecutiveVerified = (Number(state.consecutiveVerified) || 0) + 1;
  } else {
    state.consecutiveVerified = 0;
  }
  if (wake > 0) {
    state.lastWakeAt = nowMs;
    state.lastActivityAt = nowMs;
  }
  writeState(state);
  return {
    queued: data.queued ?? 0,
    claimed: data.claimed ?? 0,
    staleClaimed: data.staleClaimed ?? 0,
    wake,
    skipped: false,
    serverCalled: true,
    cached: data.cached === true,
    verified: data.verified === true,
    mode: mode.active || wake > 0 ? "active" : "idle",
    churnGuard: mode.churn,
    nextCheckInSec: wake > 0 ? 0 : Math.ceil(mode.intervalMs / 1000),
  };
}

async function adaptiveCheck(watchSecs) {
  const state = readState();
  let mode = pollMode(state, Date.now());
  const lastCheck = Number(state.lastServerCheckAt) || 0;
  const nowMs = Date.now();
  if (lastCheck && nowMs - lastCheck < mode.intervalMs && !mode.active) {
    return {
      queued: 0,
      claimed: 0,
      staleClaimed: 0,
      wake: 0,
      skipped: true,
      serverCalled: false,
      mode: "idle",
      churnGuard: mode.churn,
      nextCheckInSec: Math.ceil((mode.intervalMs - (nowMs - lastCheck)) / 1000),
    };
  }
  let result = await serverCheck(state, mode);
  let polls = 1;
  // Active window: keep checking the function every 5s until the
  // watch budget runs out or work appears. Each check is Blob-free
  // in steady state (in-memory flag); under cold churn the guard
  // stops the watch instead of paying a verify read per poll.
  const deadline = Date.now() + Math.max(0, watchSecs || 0) * 1000;
  while (
    result.wake === 0 &&
    mode.active &&
    !mode.churn &&
    Date.now() + WATCH_INTERVAL_MS <= deadline
  ) {
    await sleep(WATCH_INTERVAL_MS);
    mode = pollMode(state, Date.now());
    if (!mode.active || mode.churn) break;
    result = await serverCheck(state, mode);
    polls++;
  }
  result.polls = polls;
  return result;
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) out[key] = true;
      else {
        out[key] = next;
        i++;
      }
    } else out._.push(a);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0] ?? "health";
const print = (v) => console.log(JSON.stringify(v, null, 2));

try {
  if (cmd === "health") {
    print(await call("__agent_health", {}));
  } else if (cmd === "check") {
    if (args.adaptive) {
      print(await adaptiveCheck(Number(args["watch-secs"]) || 0));
    } else {
      // Manual check: always ask the server (still Blob-free in
      // steady state thanks to the in-memory flag).
      const data = await call("__agent_check", {});
      print({
        queued: data.queued ?? 0,
        claimed: data.claimed ?? 0,
        staleClaimed: data.staleClaimed ?? 0,
        wake: data.wake ?? data.queued ?? 0,
        cached: data.cached === true,
        verified: data.verified === true,
        serverCalled: true,
      });
    }
  } else if (cmd === "list") {
    print(
      await call("__agent_list", {
        status: typeof args.status === "string" ? args.status : undefined,
        limit: Number(args.limit) || 50,
      }),
    );
  } else if (cmd === "claim") {
    const claimId =
      typeof args.claim === "string"
        ? args.claim
        : `gang-${Date.now().toString(36)}-${randomBytes(6).toString("base64url")}`;
    const data = await call("__agent_claim", {
      taskId: typeof args.task === "string" ? args.task : undefined,
      claimId,
      worker: "gang-poller",
    });
    if (data.task) stampActivity();
    print({ claimId, ...data });
  } else if (cmd === "reply") {
    const reply =
      typeof args.file === "string"
        ? readFileSync(args.file, "utf8")
        : String(args.text ?? "");
    const data = await call("__agent_reply", {
      taskId: args.task,
      claimId: args.claim,
      reply,
    });
    stampActivity();
    print(data);
  } else if (cmd === "route") {
    const data = await call("__agent_route", {
      taskId: args.task,
      claimId: args.claim,
      targetNodeId: Number(args.target),
      reason: typeof args.reason === "string" ? args.reason : "",
      score: Number(args.score) || 0,
    });
    stampActivity();
    print(data);
  } else if (cmd === "complete") {
    const data = await call("__agent_complete", {
      taskId: args.task,
      claimId: args.claim,
      note: typeof args.note === "string" ? args.note : "",
    });
    stampActivity();
    print(data);
  } else if (cmd === "fail") {
    const data = await call("__agent_fail", {
      taskId: args.task,
      claimId: args.claim,
      error: String(args.error ?? "unknown error"),
      retryable: args.retryable === true,
    });
    stampActivity();
    print(data);
  } else {
    throw new Error(`Unknown command "${cmd}". See the header of this script.`);
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}
