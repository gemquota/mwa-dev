import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  decryptBackup,
  encryptBackup,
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

process.stdout.write("Hosted backup crypto and validation checks passed.\n");
