import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  decryptBackup,
  encryptBackup,
  main,
  validateBackup,
} from "./hosted-backup.mjs";

const key = randomBytes(32).toString("hex");
const backup = {
  format: "mwa-hosted-backup",
  version: 1,
  createdAt: new Date().toISOString(),
  hub: {
    nodes: [{ id: 1, kind: "chat", title: "Backup fixture" }],
    cloths: [],
    folders: [],
    seq: { node: 1, message: 1 },
  },
  messages: {
    "1": [{ id: 1, role: "user", body: "private fixture" }],
  },
  auth: {
    salt: randomBytes(16).toString("hex"),
    hash: randomBytes(64).toString("hex"),
    sessionVersion: randomBytes(24).toString("hex"),
  },
  tasks: { tasks: [{ id: "task-1", status: "done" }] },
};

const counts = validateBackup(backup);
assert.deepEqual(counts, { nodes: 1, threads: 1, tasks: 1 });
const envelope = encryptBackup(backup, key);
assert.match(envelope, /aes-256-gcm/);
assert.doesNotMatch(envelope, /private fixture/);
assert.deepEqual(decryptBackup(envelope, key), backup);
assert.throws(() => decryptBackup(envelope, randomBytes(32).toString("hex")));
assert.throws(() => encryptBackup(backup, "not-a-key"));
assert.throws(() => validateBackup({ format: "mwa-hosted-backup", version: 1 }));
assert.throws(() => decryptBackup(envelope.replace(/"ciphertext": "([^"])/, '"ciphertext": "A$1'), key));

// Exercise the real CLI backup and restore paths against mocked private Blob
// and Redis REST endpoints. No external credentials or network calls occur.
process.env.BLOB_READ_WRITE_TOKEN = "vercel_blob_rw_teststore_testsecret";
process.env.BLOB_STORE_ID = "teststore";
process.env.MWA_LOCK_REST_URL = "https://redis.test";
process.env.MWA_LOCK_REST_TOKEN = randomBytes(32).toString("hex");
process.env.MWA_BACKUP_KEY = key;

const docs = new Map([
  ["mwa/hub.json", backup.hub],
  ["mwa/messages.json", backup.messages],
  ["mwa/auth.json", backup.auth],
  ["mwa/agent-tasks.json", backup.tasks],
]);
const redisValues = new Map();
const redisLocks = new Map();

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  if (url.hostname === "redis.test") {
    const command = JSON.parse(init.body);
    let result = null;
    if (command[0] === "GET") {
      result = redisValues.get(command[1]) ?? null;
    } else if (command[0] === "DEL") {
      result = redisValues.delete(command[1]) ? 1 : 0;
    } else if (command[0] === "SET") {
      const [, lockKey, value, nx, px, ttl] = command;
      if (nx === "NX" && px === "PX") {
        const current = redisLocks.get(lockKey);
        if (current && current.expiresAt <= Date.now()) redisLocks.delete(lockKey);
        if (!redisLocks.has(lockKey)) {
          redisLocks.set(lockKey, { owner: value, expiresAt: Date.now() + Number(ttl) });
          result = "OK";
        }
      } else {
        redisValues.set(lockKey, value);
        result = "OK";
      }
    } else if (command[0] === "EVAL" && String(command[1]).includes("pexpire")) {
      const [, , , lockKey, owner, ttl] = command;
      if (redisLocks.get(lockKey)?.owner === owner) {
        redisLocks.get(lockKey).expiresAt = Date.now() + Number(ttl);
        result = 1;
      } else result = 0;
    } else if (command[0] === "EVAL") {
      const [, , , lockKey, owner] = command;
      if (redisLocks.get(lockKey)?.owner === owner) {
        redisLocks.delete(lockKey);
        result = 1;
      } else result = 0;
    }
    return { ok: true, status: 200, json: async () => ({ result }), text: async () => "" };
  }

  if (url.hostname === "blob.vercel-storage.com" && url.pathname === "/delete") {
    const body = JSON.parse(init.body);
    for (const target of body.urls ?? []) {
      docs.delete(new URL(target).pathname.replace(/^\//, ""));
    }
    return { ok: true, status: 200, json: async () => ({}), text: async () => "" };
  }

  if (url.hostname === "blob.vercel-storage.com" && init.method === "PUT") {
    docs.set(url.searchParams.get("pathname"), JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => ({ url: "mock://blob" }), text: async () => "" };
  }

  if (url.hostname === "teststore.private.blob.vercel-storage.com") {
    const path = url.pathname.replace(/^\//, "");
    if (!docs.has(path)) {
      return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
    }
    return {
      ok: true,
      status: 200,
      json: async () => JSON.parse(JSON.stringify(docs.get(path))),
      text: async () => "",
    };
  }
  throw new Error(`Unexpected mocked fetch URL: ${url}`);
};

const temp = mkdtempSync(join(tmpdir(), "mwa-hosted-backup-"));
const archivePath = join(temp, "snapshot.json.enc");
try {
  await main(["backup", archivePath]);
  const archive = readFileSync(archivePath, "utf8");
  assert.equal(statSync(archivePath).mode & 0o777, 0o600);
  const restoredSnapshot = decryptBackup(archive, key);
  assert.deepEqual(restoredSnapshot.hub, backup.hub);
  assert.deepEqual(restoredSnapshot.messages, backup.messages);
  assert.deepEqual(restoredSnapshot.tasks, backup.tasks);

  const previousEpoch = docs.get("mwa/auth.json").sessionVersion;
  docs.set("mwa/hub.json", { nodes: [{ id: 99, title: "corrupt" }] });
  docs.set("mwa/messages.json", {});
  docs.set("mwa/agent-tasks.json", { tasks: [] });

  await main(["restore", archivePath, "--confirm"]);
  assert.deepEqual(docs.get("mwa/hub.json"), backup.hub);
  assert.deepEqual(docs.get("mwa/messages.json"), backup.messages);
  assert.deepEqual(docs.get("mwa/agent-tasks.json"), backup.tasks);
  assert.notEqual(docs.get("mwa/auth.json").sessionVersion, previousEpoch);
  assert.equal(redisValues.get("mwa-dev:hosted:session-version"), docs.get("mwa/auth.json").sessionVersion);
  assert.equal(docs.has("mwa/operation-journal.json"), false);
  assert.equal(redisValues.has("mwa-dev:hosted:journal-pending"), false);
  assert.equal(redisLocks.size, 0);
} finally {
  rmSync(temp, { recursive: true, force: true });
}

process.stdout.write("Hosted backup crypto, CLI, restore and session-rotation checks passed.\n");
