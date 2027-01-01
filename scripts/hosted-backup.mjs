#!/usr/bin/env node
// Encrypted, lock-coordinated backup/restore for the private MWA hosted Blob.
// Required env: BLOB_READ_WRITE_TOKEN, MWA_LOCK_REST_URL,
// MWA_LOCK_REST_TOKEN, MWA_BACKUP_KEY (exactly 64 hex characters).
// The backup key is never written to disk or printed.

import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";
import {
  chmodSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const BLOB_API = "https://blob.vercel-storage.com";
const HUB_PATH = "mwa/hub.json";
const MESSAGES_PATH = "mwa/messages.json";
const AUTH_PATH = "mwa/auth.json";
const AGENT_TASKS_PATH = "mwa/agent-tasks.json";
const JOURNAL_PATH = "mwa/operation-journal.json";
const LOCK_KEY = "mwa-dev:hosted:mutation-lock";
const JOURNAL_PENDING_KEY = "mwa-dev:hosted:journal-pending";
const SESSION_VERSION_KEY = "mwa-dev:hosted:session-version";
const ALLOWED_PATHS = new Set([
  HUB_PATH,
  MESSAGES_PATH,
  AUTH_PATH,
  AGENT_TASKS_PATH,
]);
const LOCK_TTL_MS = 90_000;
const LOCK_WAIT_MS = 8_000;
const LOCK_RENEW_MS = 20_000;
let activeLeaseLost = false;
const assertLease = () => {
  if (activeLeaseLost) throw new Error("Hosted backup/restore lost its shared mutation lock; journal recovery is required before retrying.");
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const now = () => new Date().toISOString();

function backupKey() {
  const value = process.env.MWA_BACKUP_KEY ?? "";
  if (!/^[a-f0-9]{64}$/i.test(value)) {
    throw new Error("MWA_BACKUP_KEY must be exactly 64 hexadecimal characters (32 random bytes).");
  }
  return Buffer.from(value, "hex");
}

function storageConfig() {
  const token = process.env.BLOB_READ_WRITE_TOKEN ?? "";
  const storeId = (process.env.BLOB_STORE_ID ?? "").replace(/^store_/, "") ||
    (/^vercel_blob_rw_([^_]+)_/.exec(token)?.[1] ?? "");
  if (!token || !storeId) {
    throw new Error("BLOB_READ_WRITE_TOKEN and a resolvable BLOB_STORE_ID are required.");
  }
  return { token, storeId: storeId.toLowerCase() };
}

async function redisCommand(command) {
  const endpoint = process.env.MWA_LOCK_REST_URL ?? "";
  const token = process.env.MWA_LOCK_REST_TOKEN ?? "";
  if (!endpoint || !token) throw new Error("MWA_LOCK_REST_URL and MWA_LOCK_REST_TOKEN are required.");
  const url = new URL(endpoint);
  if (url.protocol !== "https:") throw new Error("The Redis REST endpoint must use HTTPS.");
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`Redis REST command failed (HTTP ${response.status}).`);
  const payload = await response.json();
  if (payload?.error) throw new Error("Redis REST rejected a backup command.");
  return payload?.result;
}

async function acquireLock() {
  const owner = randomBytes(24).toString("hex");
  const deadline = Date.now() + LOCK_WAIT_MS;
  while (Date.now() < deadline) {
    const result = await redisCommand([
      "SET", LOCK_KEY, owner, "NX", "PX", String(LOCK_TTL_MS),
    ]);
    if (result === "OK") return owner;
    await sleep(125);
  }
  throw new Error("Hosted mutation lock is busy. Retry the backup/restore shortly.");
}

async function blobGet(pathname) {
  assertLease();
  const { token, storeId } = storageConfig();
  const response = await fetch(
    `https://${storeId}.private.blob.vercel-storage.com/${pathname}?cache=0`,
    { headers: { authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(10_000) },
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Blob read failed for ${pathname} (HTTP ${response.status}).`);
  const value = await response.json();
  assertLease();
  return value;
}

async function blobPut(pathname, value) {
  assertLease();
  const { token } = storageConfig();
  const response = await fetch(`${BLOB_API}/?pathname=${encodeURIComponent(pathname)}`, {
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
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Blob write failed for ${pathname} (HTTP ${response.status}).`);
  const result = await response.json();
  assertLease();
  return result;
}

async function blobDelete(pathname) {
  assertLease();
  const { token, storeId } = storageConfig();
  const url = `https://${storeId}.private.blob.vercel-storage.com/${pathname}`;
  const response = await fetch(`${BLOB_API}/delete`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "x-api-version": "12",
      "content-type": "application/json",
    },
    body: JSON.stringify({ urls: [url] }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Blob delete failed for ${pathname} (HTTP ${response.status}).`);
  assertLease();
}

async function applyChanges(changes) {
  for (const [pathname, value] of Object.entries(changes)) {
    if (!ALLOWED_PATHS.has(pathname)) throw new Error("Backup journal contains an unsupported document path.");
    if (value === null) await blobDelete(pathname);
    else await blobPut(pathname, value);
  }
}

async function recoverPendingJournal() {
  const journal = await blobGet(JOURNAL_PATH);
  if (!journal) {
    await redisCommand(["DEL", JOURNAL_PENDING_KEY]);
    return;
  }
  if (journal.version !== 1 || !journal.changes || typeof journal.changes !== "object" || Array.isArray(journal.changes)) {
    throw new Error("Pending operation journal is malformed. Refusing backup/restore.");
  }
  const restoredAuth = journal.changes[AUTH_PATH];
  if (restoredAuth && typeof restoredAuth.sessionVersion === "string") {
    await redisCommand(["SET", SESSION_VERSION_KEY, restoredAuth.sessionVersion]);
  }
  await applyChanges(journal.changes);
  await blobDelete(JOURNAL_PATH);
  await redisCommand(["DEL", JOURNAL_PENDING_KEY]);
}

async function withLock(work) {
  const owner = await acquireLock();
  activeLeaseLost = false;
  let renewing = false;
  const renew = async () => {
    if (renewing || activeLeaseLost) return;
    renewing = true;
    try {
      const result = await redisCommand([
        "EVAL",
        "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('pexpire', KEYS[1], ARGV[2]) else return 0 end",
        "1",
        LOCK_KEY,
        owner,
        String(LOCK_TTL_MS),
      ]);
      if (Number(result) !== 1) activeLeaseLost = true;
    } catch {
      activeLeaseLost = true;
    } finally {
      renewing = false;
    }
  };
  const timer = setInterval(renew, LOCK_RENEW_MS);
  timer.unref?.();
  try {
    if (await redisCommand(["GET", JOURNAL_PENDING_KEY])) {
      await recoverPendingJournal();
    }
    assertLease();
    const result = await work();
    assertLease();
    return result;
  } finally {
    clearInterval(timer);
    try {
      await redisCommand([
        "EVAL",
        "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
        "1",
        LOCK_KEY,
        owner,
      ]);
    } catch {
      // Lease expiry is the bounded fallback if Redis is briefly unavailable.
    }
  }
}

async function commitRestore(changes) {
  const journal = {
    version: 1,
    id: randomBytes(12).toString("hex"),
    createdAt: now(),
    changes,
  };
  await redisCommand(["SET", JOURNAL_PENDING_KEY, journal.id]);
  await blobPut(JOURNAL_PATH, journal);
  const restoredAuth = changes[AUTH_PATH];
  if (restoredAuth && typeof restoredAuth.sessionVersion === "string") {
    await redisCommand(["SET", SESSION_VERSION_KEY, restoredAuth.sessionVersion]);
  }
  await applyChanges(changes);
  await blobDelete(JOURNAL_PATH);
  await redisCommand(["DEL", JOURNAL_PENDING_KEY]);
}

export function validateBackup(value) {
  if (!value || value.format !== "mwa-hosted-backup" || value.version !== 1) {
    throw new Error("Unsupported MWA hosted backup format.");
  }
  if (!value.hub || typeof value.hub !== "object" || !Array.isArray(value.hub.nodes)) {
    throw new Error("Backup is missing a valid hub document.");
  }
  if (!value.messages || typeof value.messages !== "object" || Array.isArray(value.messages)) {
    throw new Error("Backup is missing a valid messages document.");
  }
  if (!value.auth || typeof value.auth.salt !== "string" || typeof value.auth.hash !== "string") {
    throw new Error("Backup is missing the hosted authentication record.");
  }
  if (value.tasks && (!Array.isArray(value.tasks.tasks))) {
    throw new Error("Backup agent-task document is malformed.");
  }
  return {
    nodes: value.hub.nodes.length,
    threads: Object.keys(value.messages).length,
    tasks: value.tasks?.tasks?.length ?? 0,
  };
}

export function encryptBackup(value, keyHex) {
  if (!/^[a-f0-9]{64}$/i.test(String(keyHex ?? ""))) {
    throw new Error("Backup key must be exactly 64 hexadecimal characters.");
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(keyHex, "hex"), iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ]);
  return JSON.stringify({
    format: "mwa-hosted-backup-encrypted",
    version: 1,
    cipher: "aes-256-gcm",
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
    createdAt: now(),
  }, null, 2) + "\n";
}

export function decryptBackup(envelopeText, keyHex) {
  if (!/^[a-f0-9]{64}$/i.test(String(keyHex ?? ""))) {
    throw new Error("Backup key must be exactly 64 hexadecimal characters.");
  }
  const envelope = JSON.parse(String(envelopeText));
  if (
    envelope.format !== "mwa-hosted-backup-encrypted" ||
    envelope.version !== 1 ||
    envelope.cipher !== "aes-256-gcm"
  ) {
    throw new Error("Unsupported encrypted backup envelope.");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(keyHex, "hex"),
    Buffer.from(envelope.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
  const value = JSON.parse(plaintext);
  validateBackup(value);
  return value;
}

async function createBackup() {
  return withLock(async () => {
    const [hub, messages, auth, tasks] = await Promise.all([
      blobGet(HUB_PATH),
      blobGet(MESSAGES_PATH),
      blobGet(AUTH_PATH),
      blobGet(AGENT_TASKS_PATH),
    ]);
    if (!hub || !messages || !auth) {
      throw new Error("Hosted hub is incomplete; refusing to create a partial backup.");
    }
    const backup = {
      format: "mwa-hosted-backup",
      version: 1,
      createdAt: now(),
      hub,
      messages,
      auth,
      tasks: tasks ?? { tasks: [] },
    };
    return { backup, counts: validateBackup(backup) };
  });
}

async function restoreBackup(backup) {
  const counts = validateBackup(backup);
  return withLock(async () => {
    const auth = { ...backup.auth, sessionVersion: randomBytes(24).toString("hex") };
    await commitRestore({
      [HUB_PATH]: backup.hub,
      [MESSAGES_PATH]: backup.messages,
      [AGENT_TASKS_PATH]: backup.tasks ?? { tasks: [] },
      [AUTH_PATH]: auth,
    });
    return { ...counts, sessionsRevoked: true };
  });
}

function usage() {
  return [
    "Usage:",
    "  node scripts/hosted-backup.mjs backup [output-file]",
    "  node scripts/hosted-backup.mjs restore <backup-file> --confirm",
    "",
    "Required environment:",
    "  BLOB_READ_WRITE_TOKEN, MWA_LOCK_REST_URL, MWA_LOCK_REST_TOKEN, MWA_BACKUP_KEY",
    "  MWA_BACKUP_KEY must be 64 hex characters (32 random bytes).",
  ].join("\n");
}

export async function main(argv = process.argv.slice(2)) {
  const [command, fileArg, ...flags] = argv;
  if (!["backup", "restore"].includes(command)) {
    throw new Error(usage());
  }
  const keyHex = process.env.MWA_BACKUP_KEY ?? "";
  backupKey();
  if (command === "backup") {
    const stamp = now().replace(/[:.]/g, "-");
    const output = resolve(fileArg ?? `mwa-hosted-backup-${stamp}.json.enc`);
    const { backup, counts } = await createBackup();
    const archive = encryptBackup(backup, keyHex);
    const temporary = `${output}.tmp-${randomBytes(6).toString("hex")}`;
    writeFileSync(temporary, archive, { mode: 0o600, flag: "wx" });
    renameSync(temporary, output);
    chmodSync(output, 0o600);
    process.stdout.write(`Encrypted backup created: ${basename(output)}\nNodes: ${counts.nodes}; threads: ${counts.threads}; agent tasks: ${counts.tasks}\n`);
    return;
  }
  if (!fileArg || !flags.includes("--confirm")) {
    throw new Error("Restore requires a backup file and explicit --confirm.\n" + usage());
  }
  const input = resolve(fileArg);
  const backup = decryptBackup(readFileSync(input, "utf8"), keyHex);
  const counts = await restoreBackup(backup);
  process.stdout.write(`Hosted backup restored from ${basename(input)}.\nNodes: ${counts.nodes}; threads: ${counts.threads}; agent tasks: ${counts.tasks}.\nAll previous user sessions were revoked.\n`);
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (invokedPath && import.meta.url === pathToFileURL(invokedPath).href) {
  main().catch((error) => {
    process.stderr.write(`Backup/restore failed: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
