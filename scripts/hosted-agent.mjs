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
//   node scripts/hosted-agent.mjs check          # {"queued":n,...}
//   node scripts/hosted-agent.mjs claim [--task <id>] [--claim <claimId>]
//   node scripts/hosted-agent.mjs reply --task <id> --claim <claimId> (--text <md> | --file <path>)
//   node scripts/hosted-agent.mjs route --task <id> --claim <claimId> --target <nodeId> [--reason <why>] [--score <n>]
//   node scripts/hosted-agent.mjs complete --task <id> --claim <claimId> [--note <md>]
//   node scripts/hosted-agent.mjs fail --task <id> --claim <claimId> --error <why> [--retryable]
//
// A hook (mwa-hosted-agent, 60s poll) runs `check` and wakes Gang
// only when queued > 0; the woken worker claims and answers each
// task, so replies land about a minute after Dayne sends.

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

const ENDPOINT =
  process.env.MWA_HOSTED_ACTIONS_URL ?? "https://mwa-dev.vercel.app/actions";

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
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-agent-token": token(),
    },
    body: JSON.stringify({ action, args }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || body?.error) {
    throw new Error(body?.error ?? `Hosted server answered ${res.status}.`);
  }
  return body.data;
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
    const data = await call("__agent_list", { status: "queued", limit: 1 });
    print({ queued: data.counts.queued, claimed: data.counts.claimed });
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
    print({ claimId, ...data });
  } else if (cmd === "reply") {
    const reply =
      typeof args.file === "string"
        ? readFileSync(args.file, "utf8")
        : String(args.text ?? "");
    print(
      await call("__agent_reply", {
        taskId: args.task,
        claimId: args.claim,
        reply,
      }),
    );
  } else if (cmd === "route") {
    print(
      await call("__agent_route", {
        taskId: args.task,
        claimId: args.claim,
        targetNodeId: Number(args.target),
        reason: typeof args.reason === "string" ? args.reason : "",
        score: Number(args.score) || 0,
      }),
    );
  } else if (cmd === "complete") {
    print(
      await call("__agent_complete", {
        taskId: args.task,
        claimId: args.claim,
        note: typeof args.note === "string" ? args.note : "",
      }),
    );
  } else if (cmd === "fail") {
    print(
      await call("__agent_fail", {
        taskId: args.task,
        claimId: args.claim,
        error: String(args.error ?? "unknown error"),
        retryable: args.retryable === true,
      }),
    );
  } else {
    throw new Error(`Unknown command "${cmd}". See the header of this script.`);
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}
