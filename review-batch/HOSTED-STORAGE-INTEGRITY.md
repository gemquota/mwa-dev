# Hosted storage integrity hardening

## Scope

This change adds a shared, cross-instance mutation lock around every hosted
write path in `api/actions.mjs`:

- authenticated user mutations;
- Gang agent claim/reply/route/complete/fail operations;
- private import and auth reset;
- first-run account setup.

Read-only user and agent actions do not acquire the mutation lock, but authenticated sessions are checked against the shared Redis session epoch and revocation list.

## Why this exists

The hosted application stores mutable JSON documents in Vercel Blob. Blob
provides durable object storage, but the current read-modify-write flow is
not a transaction. Two serverless instances can otherwise read the same
snapshot and overwrite each other's updates.

The shared Upstash Redis service also provides login/setup rate limits and session revocation. Session tokens carry a unique ID and epoch; logout revokes an individual token, while private auth reset rotates the epoch and invalidates all existing sessions. Login and setup attempts are rate-limited per source IP. CORS is restricted to the GitHub Pages origin, the production Vercel origin and explicit local development origins.\n\nThe new lock uses Upstash Redis REST commands:

1. Acquire a single shared key with `SET NX PX`.
2. Read and mutate the Blob documents while holding the key.
3. Release only if the stored owner token still matches, using a Lua
   compare-and-delete operation.
4. If Redis is missing, unreachable, misconfigured or contended beyond the
   bounded wait, return HTTP 503 before the write path begins.

The lease is 90 seconds. The Vercel function is configured with a 60-second
maximum duration, leaving a bounded expiry window after a crashed invocation.
The lock token is generated per request and is never returned to the client.

## Required deployment configuration

Create an Upstash Redis database and configure these Vercel environment
variables for the hosted project, in every environment that accepts writes:

- `MWA_LOCK_REST_URL`: the database REST URL, HTTPS.
- `MWA_LOCK_REST_TOKEN`: the database REST token.

Do not commit either value. After configuring them, redeploy the hosted
function. Until then, hosted mutations intentionally fail closed with HTTP
503. Read-only requests remain available.

## Verification

`scripts/verify-hosted-polling.mjs` now includes a mocked Redis REST service
and checks:

- two concurrent hosted sends both persist their messages and agent tasks;
- missing lock configuration returns 503 before a write;
- the existing auth separation and polling operation-count checks continue
  to run.

Run:

```sh
node scripts/verify-hosted-polling.mjs
```

CI evidence: [Hosted integrity run #49](https://github.com/gemquota/mwa-dev/actions/runs/53062564764) passed on the current implementation commit. The test uses mocked Blob and Redis services. It is a deterministic regression
test, not evidence of a live Upstash/Vercel deployment or a real network
concurrency/soak test.

## Explicit limitations

This lock serializes application writers only when every writer uses this
same hosted API and configured Redis database. Direct Blob writes or another
service bypassing the lock remain unsafe.

Multi-document commits now write a durable operation journal before applying
the document snapshots. If a function fails between writes, the next hosted
request that observes the pending marker takes the shared lock and replays
the complete journal before returning. The journal is retained until all
writes complete, so replay is repeatable after another interruption. This
closes the ordinary partial-write recovery window for cooperating API clients,
but does not provide a single atomic read snapshot while a commit is actively
in progress. A direct Blob writer can still bypass the protocol.

The lease is bounded and is not a formal fencing-token transaction. The
configured function maximum is shorter than the lease, but this should still
be independently load-tested against the deployed Vercel runtime and Redis
service before production acceptance. Journal writes add Blob operations:
the model is now 7 simple + 13 advanced operations per Gang exchange. The
heavy-use scenario exceeds the approximate 2k/month advanced-operation Hobby
cap (about 2,550/month), so heavy usage requires a higher tier or transactional
storage migration.

## Acceptance still required

- Configure the two secrets in Vercel and redeploy.\n- Confirm the deployed production and Pages origins match the exact CORS allowlist.\n- Verify rate limits from multiple real client IPs and confirm logout invalidates copied bearer tokens.
- Run the verification script in a clean checkout with the host SDK
  dependency provisioned.
- Exercise concurrent writes from multiple deployed function instances.
- Inject failures between each Blob document write and prove recovery.
- Verify the lock's expiry and contention behaviour under realistic load.
- Complete the separate authentication, backup/restore and release gates.


## Encrypted backup and restore

`scripts/hosted-backup.mjs` creates and restores a full snapshot of the hub,
messages, agent task queue and authentication record. It uses AES-256-GCM
with a 32-byte key supplied as `MWA_BACKUP_KEY` (64 hex characters), and
writes backup files with owner-only permissions. The key is never stored in
the archive or printed.

The CLI uses the same Redis mutation lock and journal path as the hosted API.
Restore writes a durable multi-document journal and rotates the session epoch,
so previously issued user sessions are revoked. Restore requires explicit
`--confirm`.

Required local environment: `BLOB_READ_WRITE_TOKEN`, `MWA_LOCK_REST_URL`,
`MWA_LOCK_REST_TOKEN`, and `MWA_BACKUP_KEY`. Set `BLOB_STORE_ID` when the
store ID cannot be inferred from the Blob token.

```sh
node scripts/hosted-backup.mjs backup ./mwa-hosted-backup.json.enc
node scripts/hosted-backup.mjs restore ./mwa-hosted-backup.json.enc --confirm
```

CI checks the CLI syntax, AES-GCM round-trip, tamper rejection, wrong-key
rejection and backup schema validation. These are local cryptographic tests;
a live backup and restore rehearsal against the private Vercel Blob store is
still required.
