// Bidirectional external integration bridge panel (Settings).
//
// Space-side only: configuration, health, the authorised record
// collection, recent events, an in-Space read/write round-trip demo, and
// the protocol documentation. Transport to the GitHub mailbox
// (gemquota/central under hook/, world-readable — authorised records
// only) is agent-mediated: an event hook watches central's public
// commits feed and wakes an agent worker, with 30-minute polling as
// fallback — there is no public webhook or external Space-action
// ingress, and Muse hooks have no connector credentials. Nothing here
// claims live external integration until a poll reports success and an
// external client receives a verified ack from the mailbox.

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plug, RefreshCw } from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import { getSpaceViewer, useSpaceViewer } from "@hatch/space-sdk/client";
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import { gatedFetch, ghostBtn, inputCls, invalidateGated, labelCls, primaryBtn, timeAgo, useHub } from "./shared";

const FIELDS = actionFields<typeof Actions>();

const OPERATIONS = [
  "record.upsert",
  "record.delete",
  "snapshot.request",
  "health.ping",
] as const;

const COMMAND_EXAMPLE = `{
  "commandId": "cmd-2026-12-24-001",
  "idempotencyKey": "ext-app:order-42:v1",
  "origin": "external-app",
  "identity": "external-app-prod",
  "operation": "record.upsert",
  "payload": { "recordId": "order-42", "data": { "state": "open" } },
  "expectedRevision": 7,
  "correlationId": "req-abc",
  "createdAt": "2026-12-24T04:00:00.000Z",
  "expiresAt": "2026-12-24T05:00:00.000Z"
}`;

const EVENT_EXAMPLE = `{
  "seq": 12,
  "eventId": "9b1d…-uuid",
  "spaceId": "muse",
  "entity": "record:order-42",
  "operation": "record.upserted",
  "revision": 8,
  "payloadJson": "{\\"recordId\\":\\"order-42\\",\\"data\\":{…}}",
  "correlationId": "req-abc",
  "createdAt": "2026-12-24T04:01:00.000Z"
}`;

const ACK_EXAMPLE = `{
  "commandId": "cmd-2026-12-24-001",
  "status": "COMPLETED",
  "history": [
    { "status": "QUEUED", "at": "…", "note": "received from mailbox inbox" },
    { "status": "ACCEPTED", "at": "…", "note": "validated…" },
    { "status": "RUNNING", "at": "…", "note": "executing record.upsert" },
    { "status": "COMPLETED", "at": "…", "note": "record upserted" }
  ],
  "evidence": "{\\"recordId\\":\\"order-42\\",\\"revision\\":8,…}",
  "error": "",
  "resultingRevision": 8
}`;

function originsToText(
  origins: Array<{ origin: string; identity: string; operations: string[] }>,
): string {
  return origins
    .map((o) => `${o.origin} | ${o.identity} | ${o.operations.join(",")}`)
    .join("\n");
}

// Dayne granted Gem Quota owner tasks in his shared spaces (2026-12-22),
// matching the server gate in actions.ts.
const GEM_QUOTA_MUSE_ID =
  "muse18ukkqhvtvy9xz4nw7a7u93u6j5rp0g5exyqmzzljgyrnxkx8zq3ssf6uns";

export function IntegrationPanel() {
  const hub = useHub();
  const queryClient = useQueryClient();
  // Settings stays owner-gated in the UI even though the processing
  // actions now admit unattended agent/hook workers server-side: a
  // page with no viewer context (audit harness, signed-out guest)
  // presents the same viewerless shape as a hook worker to the
  // server, so the panel additionally requires a verified owner (or
  // Gem Quota) viewer context before it queries or renders anything.
  const viewer = useSpaceViewer();
  const [viewerLoaded, setViewerLoaded] = useState(false);
  useEffect(() => {
    let live = true;
    void getSpaceViewer().then(() => {
      if (live) setViewerLoaded(true);
    });
    return () => {
      live = false;
    };
  }, []);
  const canView =
    !!viewer && (viewer.you.owner || viewer.you.id === GEM_QUOTA_MUSE_ID);
  const health = useQuery({
    queryKey: ["integration-health"],
    queryFn: () => gatedFetch("integration-health", 10000, () => api.integrationHealth({})),
    retry: false,
    enabled: canView,
  });
  const exported = useQuery({
    queryKey: ["integration-export"],
    queryFn: () => gatedFetch("integration-export", 10000, () => api.integrationExport({})),
    retry: false,
    enabled: canView && health.isSuccess,
  });
  const watch = useQuery({
    queryKey: ["integration-watch"],
    queryFn: () => gatedFetch("integration-watch", 10000, () => api.integrationWatch({ sinceSeq: 0, limit: 20 })),
    retry: false,
    enabled: canView && health.isSuccess,
  });

  const refreshAll = () => {
    invalidateGated(queryClient, "integration-health", ["integration-health"]);
    invalidateGated(queryClient, "integration-export", ["integration-export"]);
    invalidateGated(queryClient, "integration-watch", ["integration-watch"]);
    hub.refresh();
  };

  // Config form, seeded from server config until Dayne edits it.
  const [enabled, setEnabled] = useState(false);
  const [repo, setRepo] = useState("gemquota/central");
  const [branch, setBranch] = useState("main");
  const [prefix, setPrefix] = useState("hook");
  const [originsText, setOriginsText] = useState("");
  const [includeCounts, setIncludeCounts] = useState(false);
  const dirty = useRef(false);
  const seededFor = useRef<string | null>(null);
  useEffect(() => {
    const cfg = health.data?.config;
    if (!cfg || dirty.current) return;
    const stamp = cfg.updatedAt ?? "default";
    if (seededFor.current === stamp) return;
    seededFor.current = stamp;
    setEnabled(cfg.enabled);
    setRepo(cfg.mailboxRepo);
    setBranch(cfg.mailboxBranch);
    setPrefix(cfg.mailboxPathPrefix);
    setOriginsText(originsToText(cfg.allowedOrigins));
    setIncludeCounts(cfg.includeHubCounts);
  }, [health.data]);

  const [formError, setFormError] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      const allowedOrigins = originsText
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line) => {
          const [origin = "", identity = "", ops = ""] = line
            .split("|")
            .map((s) => s.trim());
          const operations = ops
            .split(",")
            .map((s) => s.trim())
            .filter((s): s is (typeof OPERATIONS)[number] =>
              (OPERATIONS as readonly string[]).includes(s),
            );
          if (!origin || !identity || operations.length === 0) {
            throw new Error(
              `Allowlist line needs "origin | identity | ${OPERATIONS.join(",")}" — got: ${line}`,
            );
          }
          return { origin, identity, operations };
        });
      return api.integrationConfigure({
        enabled,
        mailboxRepo: repo.trim(),
        mailboxBranch: branch.trim() || "main",
        mailboxPathPrefix: prefix.trim(),
        allowedOrigins,
        includeHubCounts: includeCounts,
      });
    },
    onSuccess: () => {
      dirty.current = false;
      seededFor.current = null;
      setFormError("");
      hub.notice("Integration configuration saved.");
      refreshAll();
    },
    onError: (e) =>
      setFormError(e instanceof Error ? e.message : "Configuration failed."),
  });

  const poll = useMutation({
    mutationFn: () => api.integrationPoll({ force: true }),
    onSuccess: (r) => {
      hub.notice(
        r.started
          ? "Mailbox poll started — your agent is checking hook/inbox and will publish only unpublished/changed acks, events, snapshot or health (an unchanged run writes nothing)."
          : `Poll not started: ${r.reason}${r.error ? ` (${r.error})` : ""}. Enable the bridge and add an allowlisted origin first.`,
      );
      refreshAll();
    },
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Poll failed."),
  });

  const executeQueued = useMutation({
    mutationFn: () => api.integrationExecute({ commandIds: [], limit: 20 }),
    onSuccess: (r) => {
      hub.notice(
        r.acks.length === 0
          ? "No queued commands to execute."
          : `Executed ${r.acks.length}: ${r.acks.map((a) => `${a.commandId}=${a.status}`).join(", ")}`,
      );
      refreshAll();
    },
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Execute failed."),
  });

  // In-Space round-trip demo: receive + execute one envelope as an
  // allowlisted origin, then read the record back via export. This
  // proves the Space side only — not a live external round trip.
  const [demoOrigin, setDemoOrigin] = useState("");
  const [demoOp, setDemoOp] = useState<(typeof OPERATIONS)[number]>("record.upsert");
  const [demoRecordId, setDemoRecordId] = useState("demo-record");
  const [demoData, setDemoData] = useState('{"note":"hello from the round-trip demo"}');
  const [demoResult, setDemoResult] = useState("");
  const demo = useMutation({
    mutationFn: async () => {
      const cfg = health.data?.config;
      const entry =
        cfg?.allowedOrigins.find((o) => o.origin === demoOrigin) ??
        cfg?.allowedOrigins[0];
      if (!cfg?.enabled || !entry) {
        throw new Error(
          "Enable the bridge and save at least one allowlisted origin first (e.g. hub-self-test | dayne | record.upsert,record.delete,snapshot.request,health.ping).",
        );
      }
      let payload: Record<string, unknown> = {};
      if (demoOp === "record.upsert") {
        const data = JSON.parse(demoData) as unknown;
        if (!data || typeof data !== "object" || Array.isArray(data)) {
          throw new Error("Demo data must be a JSON object.");
        }
        payload = { recordId: demoRecordId.trim(), data };
      } else if (demoOp === "record.delete") {
        payload = { recordId: demoRecordId.trim() };
      } else if (demoOp === "health.ping") {
        payload = { note: "round-trip demo" };
      }
      const now = new Date();
      const stamp = now.getTime();
      const received = await api.integrationReceive({
        commands: [
          {
            commandId: `demo-${stamp}`,
            idempotencyKey: `hub-self-test:${stamp}`,
            origin: entry.origin,
            identity: entry.identity,
            operation: demoOp,
            payload,
            expectedRevision: null,
            correlationId: `demo-${stamp}`,
            createdAt: now.toISOString(),
            expiresAt: new Date(stamp + 60 * 60 * 1000).toISOString(),
          },
        ],
        executeImmediately: true,
      });
      const ack = received.acks[0];
      const after = await api.integrationExport({});
      return { ack, revision: after.snapshot.revision, records: after.snapshot.records.length };
    },
    onSuccess: (r) => {
      setDemoResult(
        r.ack
          ? `Ack: ${r.ack.commandId} → ${r.ack.status} (revision ${r.ack.resultingRevision ?? "—"})${r.ack.error ? ` error: ${r.ack.error}` : ""} evidence: ${r.ack.evidence || "—"} · export now at revision ${r.revision} with ${r.records} record(s).`
          : "No ack returned.",
      );
      refreshAll();
    },
    onError: (e) =>
      setDemoResult(e instanceof Error ? e.message : "Demo failed."),
  });

  if (!canView && viewerLoaded) {
    return (
      <section
        aria-label="External integration bridge"
        className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
      >
        <h2 className="font-display flex items-center gap-2 text-base font-bold text-[var(--text)]">
          <Plug size={16} /> External integration bridge
        </h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Owner-gated: only Dayne (or Gem Quota, who Dayne granted owner
          tasks) can view or change the integration bridge.
        </p>
      </section>
    );
  }
  if (!canView || health.isPending) {
    return (
      <section
        aria-label="External integration bridge"
        className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
      >
        <h2 className="font-display flex items-center gap-2 text-base font-bold text-[var(--text)]">
          <Plug size={16} /> External integration bridge
        </h2>
        <p className="mt-1 text-sm text-[var(--dim)]">Loading bridge health…</p>
      </section>
    );
  }
  if (health.isError) {
    return (
      <section
        aria-label="External integration bridge"
        className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
      >
        <h2 className="font-display flex items-center gap-2 text-base font-bold text-[var(--text)]">
          <Plug size={16} /> External integration bridge
        </h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Owner-gated: only Dayne (or Gem Quota, who Dayne granted owner
          tasks) can view or change the integration bridge.{" "}
          {health.error instanceof Error ? health.error.message : ""}
        </p>
      </section>
    );
  }

  const h = health.data;
  const records = exported.data?.snapshot.records ?? [];
  const events = [...(watch.data?.events ?? [])].reverse();

  return (
    <section
      aria-label="External integration bridge"
      className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
    >
      <h2 className="font-display flex items-center gap-2 text-base font-bold text-[var(--text)]">
        <Plug size={16} /> External integration bridge
      </h2>
      <p className="mt-1 text-sm text-[var(--dim)]">
        An independently deployed app exchanges command envelopes and
        events/acks through the GitHub mailbox{" "}
        <span className="font-mono2 text-[var(--text)]">
          {h.config.mailboxRepo} · {h.config.mailboxPathPrefix || "(root)"}/
        </span>{" "}
        — never a public hub repo (gemquota/muse, gemquota/mwa-pub, gemquota/mwa-dev), and world-readable, so only
        authorised integration records go there. Muse stays the source
        of truth; the external app never impersonates a Muse user. A
        hook watches the mailbox repo's commits feed and wakes your
        agent worker to process commands unattended (no public webhook
        exists). The 30-minute poll schedule is disabled — manual
        "Poll mailbox now" below is the fallback. Configuration
        stays owner-only; this is not live until a poll succeeds and
        the external client holds a verified ack. Unattended authority
        is mailbox-bound: a viewerless/hook caller can only trigger a
        command already committed in the inbox, verified byte-identical
        by hash server-side — invented or altered envelopes are refused
        and logged below, and unreachable GitHub fails closed (queued,
        never trusted).
      </p>
      <p className="mt-2 text-sm text-[var(--text)]">
        Status: <strong>{h.config.enabled ? "enabled" : "disabled"}</strong> ·
        connectivity <strong>{h.connectivity}</strong> · revision {h.revision}{" "}
        · {h.records} record(s) · {h.events} event(s) · queue{" "}
        {h.queue.queued} queued / {h.queue.blocked} blocked /{" "}
        {h.queue.completed} completed / {h.queue.failed} failed /{" "}
        {h.queue.expired} expired · unpublished {h.unpublishedAcks} ack(s),{" "}
        {h.unpublishedEvents} event(s)
        {h.lastSyncAt ? ` · last sync ${timeAgo(h.lastSyncAt)}` : " · never synced"}
        {h.lastPollAt ? ` · last poll ${timeAgo(h.lastPollAt)}` : ""}
        {h.lastPollOutcome ? ` (${h.lastPollOutcome})` : ""}.
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="flex items-center gap-2 text-sm text-[var(--text)]">
          <input
            type="checkbox"
            aria-label="Enable integration bridge"
            checked={enabled}
            onChange={(e) => {
              dirty.current = true;
              setEnabled(e.target.checked);
            }}
          />
          Enabled
        </label>
        <label className="flex items-center gap-2 text-sm text-[var(--text)]">
          <input
            type="checkbox"
            aria-label="Include hub node counts in export"
            checked={includeCounts}
            onChange={(e) => {
              dirty.current = true;
              setIncludeCounts(e.target.checked);
            }}
          />
          Export hub counts too (opt-in; content never exported)
        </label>
        <div>
          <label className={labelCls} htmlFor="integration-repo">Mailbox repo</label>
          <input
            id="integration-repo"
            aria-label="Mailbox repo"
            className={inputCls}
            {...FIELDS.integrationConfigure.mailboxRepo}
            value={repo}
            onChange={(e) => { dirty.current = true; setRepo(e.target.value); }}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="integration-branch">Branch</label>
          <input
            id="integration-branch"
            aria-label="Mailbox branch"
            className={inputCls}
            {...FIELDS.integrationConfigure.mailboxBranch}
            value={branch}
            onChange={(e) => { dirty.current = true; setBranch(e.target.value); }}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="integration-prefix">Mailbox path prefix</label>
          <input
            id="integration-prefix"
            aria-label="Mailbox path prefix"
            className={inputCls}
            {...FIELDS.integrationConfigure.mailboxPathPrefix}
            value={prefix}
            onChange={(e) => { dirty.current = true; setPrefix(e.target.value); }}
          />
        </div>
      </div>
      <div className="mt-3">
        <label className={labelCls} htmlFor="integration-origins">
          Origin allowlist — one per line: origin | identity | operations
        </label>
        <textarea
          id="integration-origins"
          aria-label="Origin allowlist"
          className={`${inputCls} font-mono2 text-sm`}
          rows={3}
          placeholder={"external-app | external-app-prod | record.upsert,record.delete,snapshot.request,health.ping\nhub-self-test | dayne | record.upsert,record.delete,snapshot.request,health.ping"}
          value={originsText}
          onChange={(e) => { dirty.current = true; setOriginsText(e.target.value); }}
        />
        <p className="mt-1 text-xs text-[var(--dim)]">
          Only these origin+identity pairs may run the listed operations.
          Unknown origins, unknown operations, expired commands and
          revision conflicts are rejected and recorded in the ack.
        </p>
      </div>
      {formError ? (
        <p className="mt-2 text-sm text-[var(--danger)]">{formError}</p>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          aria-label="Save integration configuration"
          className={primaryBtn}
          disabled={save.isPending}
          onClick={() => save.mutate()}
        >
          {save.isPending ? "Saving…" : "Save configuration"}
        </button>
        <button
          type="button"
          aria-label="Poll the integration mailbox now"
          className={ghostBtn}
          disabled={poll.isPending}
          onClick={() => poll.mutate()}
        >
          <span className="flex items-center gap-1.5">
            <RefreshCw size={14} /> {poll.isPending ? "Starting…" : "Poll mailbox now"}
          </span>
        </button>
        <button
          type="button"
          aria-label="Execute queued integration commands"
          className={ghostBtn}
          disabled={executeQueued.isPending}
          onClick={() => executeQueued.mutate()}
        >
          Execute queued
        </button>
        <button
          type="button"
          aria-label="Refresh integration health"
          className={ghostBtn}
          onClick={refreshAll}
        >
          Refresh
        </button>
      </div>

      <div className="mt-5 border-t border-[var(--border)] pt-4">
        <h3 className="font-display text-sm font-bold text-[var(--text)]">
          Authorised records (the only exported state)
        </h3>
        {records.length === 0 ? (
          <p className="mt-1 text-sm text-[var(--dim)]">
            No integration records yet. Chat content, files and hub nodes
            are never exported by default.
          </p>
        ) : (
          <ul className="mt-2 grid gap-2">
            {records.map((r) => (
              <li
                key={r.recordId}
                className="rounded-xl border border-[var(--border)] bg-[var(--raised)] px-3 py-2 text-sm text-[var(--text)]"
              >
                <span className="font-mono2 font-semibold">{r.recordId}</span>{" "}
                <span className="text-[var(--dim)]">
                  rev {r.revision} · {timeAgo(r.updatedAt)} · {r.updatedBy}
                </span>
                <span className="font-mono2 block break-all text-xs text-[var(--dim)]">
                  {r.dataJson}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-5 border-t border-[var(--border)] pt-4">
        <h3 className="font-display text-sm font-bold text-[var(--text)]">
          Round-trip demo (Space side)
        </h3>
        <p className="mt-1 text-sm text-[var(--dim)]">
          Sends one envelope through receive → execute → ack → export as an
          allowlisted origin. This writes a real integration record (and
          event) — it is a live test, not a sandbox. Proves the Space
          side; the external round trip additionally needs a mailbox
          poll (manual, schedule disabled) and the external client
          reading its ack from hook/acks/.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label className={labelCls} htmlFor="demo-origin">Origin</label>
            <select
              id="demo-origin"
              aria-label="Demo origin"
              className={inputCls}
              value={demoOrigin || h.config.allowedOrigins[0]?.origin || ""}
              onChange={(e) => setDemoOrigin(e.target.value)}
            >
              {h.config.allowedOrigins.length === 0 ? (
                <option value="">(no allowlisted origins saved)</option>
              ) : (
                h.config.allowedOrigins.map((o) => (
                  <option key={o.origin} value={o.origin}>
                    {o.origin} ({o.identity})
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <label className={labelCls} htmlFor="demo-op">Operation</label>
            <select
              id="demo-op"
              aria-label="Demo operation"
              className={inputCls}
              value={demoOp}
              onChange={(e) => setDemoOp(e.target.value as (typeof OPERATIONS)[number])}
            >
              {OPERATIONS.map((op) => (
                <option key={op} value={op}>{op}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls} htmlFor="demo-record">Record id</label>
            <input
              id="demo-record"
              aria-label="Demo record id"
              className={inputCls}
              value={demoRecordId}
              onChange={(e) => setDemoRecordId(e.target.value)}
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="demo-data">Data (JSON object, upsert only)</label>
            <input
              id="demo-data"
              aria-label="Demo data JSON"
              className={`${inputCls} font-mono2 text-sm`}
              value={demoData}
              onChange={(e) => setDemoData(e.target.value)}
            />
          </div>
        </div>
        <button
          type="button"
          aria-label="Run integration round-trip demo"
          className={`${primaryBtn} mt-3`}
          disabled={demo.isPending}
          onClick={() => demo.mutate()}
        >
          {demo.isPending ? "Running…" : "Run round trip"}
        </button>
        {demoResult ? (
          <p className="font-mono2 mt-2 break-all text-xs text-[var(--text)]">
            {demoResult}
          </p>
        ) : null}
      </div>

      <div className="mt-5 border-t border-[var(--border)] pt-4">
        <h3 className="font-display text-sm font-bold text-[var(--text)]">
          Recent events
        </h3>
        {events.length === 0 ? (
          <p className="mt-1 text-sm text-[var(--dim)]">No events yet.</p>
        ) : (
          <ul className="mt-2 grid gap-1 text-sm text-[var(--text)]">
            {events.map((e) => (
              <li key={e.eventId} className="break-all">
                <span className="font-mono2 text-xs text-[var(--dim)]">
                  #{e.seq} rev {e.revision} {timeAgo(e.createdAt)}
                </span>{" "}
                {e.entity} · {e.operation}
                {e.publishedPath ? (
                  <span className="text-[var(--dim)]"> · {e.publishedPath}</span>
                ) : (
                  <span className="text-[var(--dim)]"> · unpublished</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-5 border-t border-[var(--border)] pt-4">
        <h3 className="font-display text-sm font-bold text-[var(--text)]">
          Viewerless refusals ({h.viewerlessRefusals.count})
        </h3>
        {h.viewerlessRefusals.recent.length === 0 ? (
          <p className="mt-1 text-sm text-[var(--dim)]">
            None logged. Invented/altered envelopes from unattended
            callers, and mailbox-unreachable failures, land here with
            their reason; nothing executes on a refusal.
          </p>
        ) : (
          <ul className="mt-2 grid gap-1 text-sm text-[var(--text)]">
            {[...h.viewerlessRefusals.recent].reverse().slice(0, 10).map((r, i) => (
              <li key={`${r.at}-${i}`} className="break-all">
                <span className="font-mono2 text-xs text-[var(--dim)]">
                  {timeAgo(r.at)} {r.action} {r.commandId}
                </span>{" "}
                {r.reason}
              </li>
            ))}
          </ul>
        )}
      </div>

      <details className="mt-5 border-t border-[var(--border)] pt-4">
        <summary className="cursor-pointer text-sm font-semibold text-[var(--text)]">
          Architecture, mailbox protocol &amp; configuration
        </summary>
        <div className="mt-3 grid gap-4 text-sm text-[var(--dim)]">
          <div>
            <h4 className="font-semibold text-[var(--text)]">Runtime findings</h4>
            <p>
              Audited 2026-12-23 (gang-wake-receiver): no supported generic
              public webhook, no authenticated Space-action ingress from
              outside Muse, GitHub Actions cannot call the private Space
              endpoint, and Muse hooks have no connector credentials to
              read a private repo. What is real: server actions with
              verified viewer identity, ctx.agent.spawnTask with callback
              actions, the connected GitHub connector in the agent's
              context, scheduled action runs, and hooks that can watch a
              public repo's commits feed. So the bridge is agent-mediated:
              the hook wakes a worker on "integration command
              &lt;commandId&gt;" commits to the public mailbox (the 30m
              scheduled poll is disabled; manual poll is the fallback),
              and processing actions admit
              unattended agent/hook workers while configure stays
              owner-only. The repo wake receiver is not deployed (no
              approved public hostname or secrets).
            </p>
            <p className="mt-1">
              Mailbox-bound viewerless authority (2026-12-24): the
              runtime gives hook workers no verified identity, and a
              signed-out page presents the same viewerless shape — so
              unattended callers no longer carry "execute this envelope"
              authority. Receive/execute re-fetch the committed
              hook/inbox/&lt;commandId&gt;.json server-side and require a
              canonical-hash match with the handed/stored envelope;
              absent, altered, or GitHub-unreachable fails closed
              (refusal logged above, command stays queued, envelope
              never trusted as fallback). Unattended reads are
              reduced-detail: health carries no counts, queue, poll
              outcome or allowlist identities; export carries no hub
              counts; integration.configured event payloads are
              redacted; publication marks are pinned to the expected
              ack/outbox paths; poll force is owner-only. Residual,
              stated plainly: a viewerless caller can still trigger
              processing of genuinely committed commands (that is the
              unattended loop), read authorised records/acks/events
              destined for the public mailbox, and stamp a poll report —
              it cannot invent a command, alter one, configure the
              bridge, or read allowlist identities.
            </p>
            <p className="mt-1">
              Publish-only-when-changed (2026-12-27): a forced in-page
              poll republished an unchanged snapshot+health to central
              (9c9ff4f) because the poll instructions wrote them
              unconditionally — the 30m schedule was disabled and stays
              disabled. Snapshot and health now carry a deterministic
              contentHash over publishable content only (volatile
              timestamps like exportedAt/lastPollAt excluded); the poll
              agent compares it against the files already in the
              mailbox before any GitHub write and, when the inbox is
              all already-acked with nothing unpublished and both
              signatures unchanged, writes nothing, asks for no
              approval, and only reports “unchanged — nothing
              published”. Force reads the inbox but never overrides
              that guard.
            </p>
          </div>
          <div>
            <h4 className="font-semibold text-[var(--text)]">Mailbox layout</h4>
            <pre className="font-mono2 mt-1 overflow-x-auto rounded-xl bg-[var(--raised)] p-3 text-xs text-[var(--text)]">{`hook/inbox/<commandId>.json       external app → Muse (envelopes)
hook/outbox/<eventId>.json        Muse → external app (events)
hook/acks/<commandId>.json        execution acknowledgements
hook/snapshots/snapshot-<rev>.json  versioned authorised state
hook/health/health.json           reduced-detail health (no counts/allowlist)`}</pre>
            <p className="mt-1">
              Mailbox: public gemquota/central, branch main, prefix hook/
              (Dayne's decision) — world-readable, so only authorised
              integration records, acks, events, snapshots and health are
              published there. The agent reads/writes only that subtree.
              The external app authenticates to GitHub with its own scoped
              credential — a fine-grained token limited to Contents
              read/write on that one repo — held by the external app,
              never stored in this Space. Command origin is authenticated
              twice: GitHub repo access (who could write the inbox file)
              plus the origin+identity allowlist checked server-side here.
              No credentials live in the Space.
            </p>
          </div>
          <div>
            <h4 className="font-semibold text-[var(--text)]">Actions</h4>
            <pre className="font-mono2 mt-1 overflow-x-auto rounded-xl bg-[var(--raised)] p-3 text-xs text-[var(--text)]">{`integration.export    -> integrationexport
integration.watch     -> integrationwatch     (replay since seq)
integration.receive   -> integrationreceive   (dedupe by id/key)
integration.execute   -> integrationexecute   (allowlist only)
integration.ack       -> integrationack       (evidence + revision)
integration.reconcile -> integrationreconcile (missed/unpublished)
integration.health    -> integrationhealth
integration.configure -> integrationconfigure (owner-only)
integration.poll      -> integrationpoll      (hook wake + 30m poll)`}</pre>
            <p className="mt-1">
              Operations allowlist: record.upsert, record.delete,
              snapshot.request, health.ping — on the dedicated record
              collection only. No arbitrary code, no arbitrary Space
              actions, no repository instructions executed. Command
              lifecycle: QUEUED → ACCEPTED → RUNNING → COMPLETED, plus
              BLOCKED (retryable, e.g. bridge disabled), FAILED and
              EXPIRED. Duplicate delivery returns the stored ack without
              re-executing; expectedRevision mismatches are rejected as
              revision_conflict.
            </p>
          </div>
          <div>
            <h4 className="font-semibold text-[var(--text)]">Command envelope (hook/inbox/…)</h4>
            <pre className="font-mono2 mt-1 overflow-x-auto rounded-xl bg-[var(--raised)] p-3 text-xs text-[var(--text)]">{COMMAND_EXAMPLE}</pre>
          </div>
          <div>
            <h4 className="font-semibold text-[var(--text)]">Event (hook/outbox/…)</h4>
            <pre className="font-mono2 mt-1 overflow-x-auto rounded-xl bg-[var(--raised)] p-3 text-xs text-[var(--text)]">{EVENT_EXAMPLE}</pre>
          </div>
          <div>
            <h4 className="font-semibold text-[var(--text)]">Ack (hook/acks/…)</h4>
            <pre className="font-mono2 mt-1 overflow-x-auto rounded-xl bg-[var(--raised)] p-3 text-xs text-[var(--text)]">{ACK_EXAMPLE}</pre>
            <p className="mt-1">
              A command is only COMPLETED with evidence and a resulting
              revision — receipt alone never counts. Replay/dedupe:
              events carry a monotonic seq + unique eventId; reconcile
              returns everything after a client seq, lists unpublished
              acks/events, and flags snapshotNeeded when revisions differ.
            </p>
          </div>
          <div>
            <h4 className="font-semibold text-[var(--text)]">Configuration checklist</h4>
            <ol className="list-decimal pl-5">
              <li>Mailbox repo gemquota/central (public), hook/ layout seeded.</li>
              <li>External app holds a scoped GitHub token for that repo only.</li>
              <li>Add the app's origin+identity+operations above, enable, save.</li>
              <li>App writes an envelope to hook/inbox/ and commits as "integration command &lt;commandId&gt;"; the hook-woken worker (or ≤30m poll) executes it.</li>
              <li>App reads hook/acks/&lt;commandId&gt;.json and verifies status, evidence, resultingRevision.</li>
              <li>App tracks event seq from hook/outbox/ and reconciles after gaps.</li>
            </ol>
            <p className="mt-1">
              Unavailable host-side: public webhook ingress, push
              subscriptions, credentialled hooks, direct external action
              calls, deployed wake receiver. Wake latency is the hook's
              feed poll; if a commit title does not match the
              convention, nothing wakes until a manual poll (the 30m
              schedule is disabled).
            </p>
          </div>
        </div>
      </details>
    </section>
  );
}
