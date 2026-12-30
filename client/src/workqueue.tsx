// Work Queue — GitHub sync for Mwa itself (mwa-pub / mwa-dev, the
// GithubSyncPanel, like Console / 💕🦑🐙) plus the gang-queue
// (Main Chat messages queued for Gang) kept and refined below it,
// with the sync-drawer pattern ported from
// 💕🦑🐙 (revolving-hearts-squid-octopus, 2026-12-27):
//
// - a full-screen sync drawer, separate from the menu, animated
//   expand/retract, opened by the header sync button or from here;
// - header lines in monospace rows, one per channel, same format
//   (base Mwa Space · queue channel · main-chat link channel),
//   then an age + overall-status line;
// - a six-stage pipeline visualisation
//   Queued → Claimed → Working → Reported → Verified → Done;
// - each task a summary minicard (status icon/label, fill bar =
//   stages done / 6, stage dots, stage symbols) expanding on tap
//   to the full entry: verbatim message, ids, stage-by-stage
//   evidence, and claim / complete / retry where authority allows.
//
// Honesty rules carried over from the squid drawer: status label,
// bar, count and icons must agree — no "done/synced" label beside
// incomplete counts; legacy/unknown stage evidence is excluded or
// downgraded ("— not recorded", "Done · unverified (legacy)"),
// never upgraded; waiting reads amber; silence past two hours on
// a claimed/working/blocked task reads "Unresolved — waiting",
// never fake-done. An empty queue says "Queue empty".

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  GitBranch,
  Info,
  LoaderCircle,
  RefreshCw,
  X,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { GithubSyncPanel } from "./githubSync";
import {
  forceGatedFetch,
  gatedFetch,
  ghostBtn,
  invalidateGated,
  popCenterX,
  primaryBtn,
  useHub,
} from "./shared";
import type { CSSProperties } from "react";

const FIELDS = actionFields<typeof Actions>();

type QueueData = ApiResponse<typeof api, "getWorkQueue">;
type QueueTask = QueueData["tasks"][number];
type QueueFilter = "all" | "open" | "done" | "failed";

const STALE_MS = 2 * 60 * 60 * 1000;
const AMBER = "#8A6D1F";
const GREEN = "#2fbf71";
const GREY = "#8a8a8a";

const STAGES = [
  { key: "queued", label: "Queued", icon: "📥" },
  { key: "claimed", label: "Claimed", icon: "🤝" },
  { key: "working", label: "Working", icon: "🔧" },
  { key: "reported", label: "Reported", icon: "📝" },
  { key: "verified", label: "Verified", icon: "🔍" },
  { key: "done", label: "Done", icon: "✅" },
] as const;
type StageKey = (typeof STAGES)[number]["key"];
type StageStatus =
  | "done"
  | "active"
  | "waiting"
  | "pending"
  | "failed"
  | "unknown";

const STAGE_ICON: Record<StageStatus, string> = {
  done: "✅",
  active: "⏳",
  waiting: "🕐",
  pending: "○",
  failed: "❌",
  unknown: "—",
};

function stageColor(status: StageStatus): string {
  return status === "done"
    ? GREEN
    : status === "failed"
      ? "var(--danger)"
      : status === "active" || status === "waiting"
        ? AMBER
        : GREY;
}

/* dd/MM-hh:mm:ss in Brisbane, like the squid sync log. */
function queueStamp(iso: string | null): string {
  if (!iso) return "pending";
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Brisbane",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "??";
  return `${get("day")}/${get("month")}-${get("hour")}:${get("minute")}:${get("second")}`;
}

/* Compact age: 44m, 1h05m, 2d03h (squid syncAge). */
function queueAge(iso: string | null, now: number): string {
  if (!iso) return "—";
  const mins = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h${String(mins % 60).padStart(2, "0")}m`;
  return `${Math.floor(hours / 24)}d${String(hours % 24).padStart(2, "0")}h`;
}

function tagStamp(task: QueueTask, prefix: string): string | null {
  const tag = task.tags.find((t) => t.startsWith(prefix));
  return tag ? tag.slice(prefix.length) : null;
}

function isStale(task: QueueTask, now: number): boolean {
  return (
    ["claimed", "working", "blocked"].includes(task.state) &&
    now - new Date(task.updatedAt).getTime() > STALE_MS
  );
}

interface StageState {
  key: StageKey;
  label: string;
  icon: string;
  status: StageStatus;
  detail: string;
}

/** Stage evidence for one task — only what was actually recorded. */
function stageStates(task: QueueTask, now: number): StageState[] {
  const claimed = task.tags.includes("stage:claimed");
  const reported = task.tags.includes("stage:reported") || Boolean(task.evidence);
  const verified = task.tags.includes("stage:verified");
  const stale = isStale(task, now);
  const byKey: Record<StageKey, { status: StageStatus; detail: string }> = {
    queued:
      task.state === "unknown"
        ? { status: "unknown", detail: "status not recognised — not recorded" }
        : { status: "done", detail: `queued ${queueStamp(task.createdAt)}` },
    claimed: claimed
      ? {
          status: "done",
          detail: `claimed ${queueStamp(tagStamp(task, "claimedAt:"))}`,
        }
      : task.state === "queued"
        ? { status: "pending", detail: "not claimed yet" }
        : {
            status: "unknown",
            detail: "claim not recorded (legacy run)",
          },
    working:
      task.state === "working"
        ? stale
          ? {
              status: "waiting",
              detail: `no report for ${queueAge(task.updatedAt, now)} — unresolved, not done`,
            }
          : { status: "active", detail: `working · ${task.progress}% reported` }
        : task.state === "done"
          ? { status: "done", detail: `finished ${queueStamp(task.completedAt)}` }
          : task.state === "failed"
            ? { status: "failed", detail: "ended failed" }
            : task.state === "blocked"
              ? {
                  status: "waiting",
                  detail: stale
                    ? `blocked, no report for ${queueAge(task.updatedAt, now)} — unresolved`
                    : "blocked — waiting",
                }
              : { status: "pending", detail: "not started" },
    reported: reported
      ? {
          status: "done",
          detail: `reported ${queueStamp(tagStamp(task, "reportedAt:"))}`,
        }
      : task.state === "done" || task.state === "failed"
        ? { status: "unknown", detail: "report not recorded (legacy run)" }
        : { status: "pending", detail: "no report yet" },
    verified: verified
      ? { status: "done", detail: "evidence recorded with the done report" }
      : task.state === "done"
        ? { status: "unknown", detail: "done without verification evidence (legacy)" }
        : { status: "pending", detail: "not verified" },
    done:
      task.state === "done"
        ? { status: "done", detail: `done ${queueStamp(task.completedAt)}` }
        : task.state === "failed"
          ? { status: "failed", detail: "not done — failed" }
          : { status: "pending", detail: "not done" },
  };
  return STAGES.map((stage) => ({ ...stage, ...byKey[stage.key] }));
}

function taskStatusMeta(
  task: QueueTask,
  now: number,
): { label: string; icon: string; color: string } {
  const stale = isStale(task, now);
  const oldQueued =
    task.state === "queued" &&
    now - new Date(task.createdAt).getTime() > STALE_MS;
  switch (task.state) {
    case "queued":
      return oldQueued
        ? { label: "Unresolved — waiting", icon: "🕐", color: AMBER }
        : { label: "Queued — waiting", icon: "○", color: AMBER };
    case "claimed":
      return stale
        ? { label: "Unresolved — waiting", icon: "🕐", color: AMBER }
        : { label: "Claimed — waiting", icon: "🤝", color: AMBER };
    case "working":
      return stale
        ? { label: "Unresolved — waiting", icon: "🕐", color: AMBER }
        : { label: "Working", icon: "⏳", color: AMBER };
    case "blocked":
      return { label: "Blocked — unresolved", icon: "🕐", color: AMBER };
    case "done":
      return task.tags.includes("stage:verified")
        ? { label: "Done · verified", icon: "✅", color: GREEN }
        : { label: "Done · unverified (legacy)", icon: "⚠️", color: AMBER };
    case "failed":
      return { label: "Failed", icon: "❌", color: "var(--danger)" };
    default:
      return { label: "Unknown — not recorded", icon: "?", color: GREY };
  }
}

/** Overall status line — derived from the same counts it sits beside. */
function overallStatus(data: QueueData, now: number): string {
  const { counts } = data;
  if (counts.total === 0) return "✅ Queue empty";
  const unverifiedDone = data.tasks.filter(
    (t) => t.state === "done" && !t.tags.includes("stage:verified"),
  ).length;
  const unresolvedLog = counts.failed + counts.unknown + unverifiedDone;
  if (counts.open === 0) {
    return unresolvedLog > 0
      ? `⚠️ Queue empty · ${unresolvedLog} unresolved in log`
      : `✅ Queue empty · ${counts.done} done`;
  }
  const unresolved = data.tasks.filter(
    (t) => t.state === "blocked" || isStale(t, now),
  ).length;
  const waiting = counts.queued + counts.blocked;
  const inProgress = counts.claimed + counts.working;
  if (unresolved > 0) {
    return `🕐 ${unresolved} unresolved — waiting · ${counts.open} open`;
  }
  if (inProgress > 0) {
    return `⏳ ${inProgress} in progress · ${waiting} waiting`;
  }
  return `🕐 ${waiting} waiting`;
}

/* Header lines, squid format adapted: one monospace row per
   channel, same shape each — identity · channel · detail · stamp —
   then age + overall status. No invented version/hash: the base
   line carries the Space slug and the catalog stamp it actually
   has; an unlinked Main Chat reads "not linked", never guessed. */
function QueueHeaderLines({ data, now }: { data: QueueData; now: number }) {
  const lineClass =
    "mx-auto my-0 flex w-full flex-wrap items-baseline justify-center gap-x-[0.6em] text-center font-mono text-[12px] leading-[1.5] tracking-[-0.02em] min-[700px]:text-[13px]";
  const { channels, counts } = data;
  const oldestOpen = data.tasks
    .filter((t) => ["queued", "claimed", "working", "blocked"].includes(t.state))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  return (
    <div aria-label="base, queue and main-chat channel lines">
      <p data-queue-line className={lineClass}>
        <span className="font-semibold">base Mwa Space</span>
        <span>slug:muse</span>
        <span>catalog {channels.catalogAsOf}</span>
        <span>
          {channels.lastSyncAt
            ? queueStamp(channels.lastSyncAt)
            : "not agent-synced yet"}
        </span>
      </p>
      <p data-queue-line className={lineClass}>
        <span className="font-semibold">queue gang-queue</span>
        <span>listGangQueue</span>
        <span>
          {counts.open} open / {counts.total} total
        </span>
        <span>{queueStamp(data.generatedAt)}</span>
      </p>
      <p data-queue-line className={lineClass}>
        <span className="font-semibold">main-chat link</span>
        <span>
          node {channels.mainChatNodeId ?? "—"}
        </span>
        <span className="break-all">
          {channels.mainChatExternalKey || "not linked"}
        </span>
        <span>
          {channels.mainChatLastSyncAt
            ? queueStamp(channels.mainChatLastSyncAt)
            : "never synced"}
        </span>
      </p>
      <p data-queue-line className={lineClass}>
        <span>{oldestOpen ? queueAge(oldestOpen.createdAt, now) : "—"}</span>
        <span className="font-semibold">{overallStatus(data, now)}</span>
        <span>🆚 + work queue</span>
      </p>
    </div>
  );
}

/* Six-stage pipeline across the whole queue: per stage, how many
   tasks have that stage done, out of the total — the same numbers
   the task cards show, summed. Unknown/legacy stages never count. */
function QueuePipeline({ data, now }: { data: QueueData; now: number }) {
  const perTask = data.tasks.map((t) => stageStates(t, now));
  return (
    <div
      aria-label="Work queue pipeline: Queued, Claimed, Working, Reported, Verified, Done"
      className="grid grid-cols-3 gap-2 sm:grid-cols-6"
    >
      {STAGES.map((stage, index) => {
        const done = perTask.filter(
          (stages) => stages[index]?.status === "done",
        ).length;
        const active = perTask.some(
          (stages) =>
            stages[index]?.status === "active" ||
            stages[index]?.status === "waiting",
        );
        const total = data.counts.total;
        const pct = total > 0 ? Math.round((done / total) * 100) : 0;
        const color = active ? AMBER : done > 0 ? GREEN : GREY;
        return (
          <div
            key={stage.key}
            className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-2 py-2 text-center"
          >
            <p className="text-sm" aria-hidden="true">
              {stage.icon}
            </p>
            <p className="text-[11px] font-bold text-[var(--text)]">
              {index + 1}. {stage.label}
            </p>
            <p className="font-mono text-[11px] text-[var(--dim)]">
              {done}/{total} done
            </p>
            <span
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`${stage.label} stage: ${done} of ${total} tasks done`}
              className="mt-1.5 block h-1.5 overflow-hidden rounded-full border border-[var(--border)] bg-[var(--bg)]"
            >
              <span
                className="block h-full rounded-full transition-[width] duration-500"
                style={{ width: `${pct}%`, background: color }}
              />
            </span>
          </div>
        );
      })}
    </div>
  );
}

function QueueTaskCard({
  task,
  now,
  canAct,
  expanded,
  onToggle,
  onOpenThread,
}: {
  task: QueueTask;
  now: number;
  canAct: boolean;
  expanded: boolean;
  onToggle: () => void;
  onOpenThread: (nodeId: number) => void;
}) {
  const hub = useHub();
  const queryClient = useQueryClient();
  const [evidence, setEvidence] = useState("");
  const [reply, setReply] = useState("");
  const [formError, setFormError] = useState("");
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState(false);

  const stages = stageStates(task, now);
  const doneCount = stages.filter((s) => s.status === "done").length;
  const hasUnknown = stages.some((s) => s.status === "unknown");
  const fillPercent = Math.round((doneCount / STAGES.length) * 100);
  const meta = taskStatusMeta(task, now);
  const open = ["queued", "claimed", "working", "blocked"].includes(task.state);

  const changed = (msg: string) => {
    setNote(msg);
    invalidateGated(queryClient, "workQueue", ["workQueue"]);
    hub.refresh();
  };
  const fail = (e: unknown) =>
    setNote(e instanceof Error ? e.message : "That didn't land — try again.");
  const claim = useMutation({
    mutationFn: () => api.claimGangTask({ workKey: task.workKey }),
    onSuccess: (r) =>
      changed(
        r.ok
          ? `Claimed #${task.workId} — stage recorded, not done.`
          : `#${task.workId} is ${r.status} — claim not applied.`,
      ),
    onError: fail,
  });
  const retry = useMutation({
    mutationFn: () => api.retryGangTask({ workKey: task.workKey }),
    onSuccess: (r) =>
      changed(
        r.ok
          ? `Requeued #${task.workId} for Gang — pipeline restarted.`
          : `#${task.workId} is ${r.status} — retry not applied.`,
      ),
    onError: fail,
  });
  const complete = useMutation({
    mutationFn: (status: "done" | "blocked") =>
      api.completeGangTask({
        workKey: task.workKey,
        status,
        evidence: evidence.trim(),
        reply: reply.trim(),
      }),
    onSuccess: (r, status) => {
      if (r.ok) {
        setEvidence("");
        setReply("");
        changed(
          status === "done"
            ? `#${task.workId} done with evidence recorded.`
            : `#${task.workId} blocked — reason recorded, still unresolved.`,
        );
      } else {
        changed(`#${task.workId} was already done — report not applied twice.`);
      }
    },
    onError: fail,
  });
  const submitComplete = (status: "done" | "blocked") => {
    if (!evidence.trim()) {
      setFormError(
        status === "done"
          ? "Write the verified outcome first — done needs evidence."
          : "Write what is blocking it first.",
      );
      return;
    }
    setFormError("");
    complete.mutate(status);
  };

  return (
    <li className="overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)]">
      <button
        type="button"
        aria-expanded={expanded}
        aria-label={`Work queue task ${task.workId}, ${meta.label}, ${queueStamp(task.createdAt)} — ${expanded ? "collapse" : "expand"} for full entry`}
        onClick={onToggle}
        className="block w-full p-3 text-left"
      >
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm font-bold text-[var(--text)]">
          <span aria-hidden="true">{meta.icon}</span>
          <span>#{task.workId}</span>
          <span className="font-mono text-xs font-semibold text-[var(--dim)]">
            {queueStamp(task.createdAt)}
          </span>
          <span
            className="ml-auto inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-bold"
            style={{ borderColor: meta.color, color: meta.color }}
          >
            {meta.label}
          </span>
          {expanded ? (
            <ChevronUp size={15} aria-hidden="true" className="shrink-0 text-[var(--dim)]" />
          ) : (
            <ChevronDown size={15} aria-hidden="true" className="shrink-0 text-[var(--dim)]" />
          )}
        </span>
        <span className="mt-1 block truncate text-sm text-[var(--text)]">
          {task.verbatim || task.title}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-xs text-[var(--dim)]">
          <span>msg {task.messageId || "—"}</span>
          <span>thread {task.nodeId ?? "—"}</span>
          <span>age {queueAge(task.createdAt, now)}</span>
          <span>
            {doneCount}/{STAGES.length} stages
          </span>
          {hasUnknown && <span>· some stages not recorded</span>}
        </span>
        <span
          role="progressbar"
          aria-valuenow={fillPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Task ${task.workId} progress ${fillPercent}% — ${doneCount} of ${STAGES.length} stages done`}
          className="mt-2 block h-2 overflow-hidden rounded-full border border-[var(--border)] bg-[var(--bg)]"
          style={
            hasUnknown
              ? {
                  background:
                    "repeating-linear-gradient(45deg, rgba(138,138,138,0.18) 0 6px, transparent 6px 12px)",
                }
              : undefined
          }
        >
          <span
            className="block h-full rounded-full transition-[width] duration-500"
            style={{ width: `${fillPercent}%`, background: meta.color }}
          />
        </span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs">
          <span className="flex items-center gap-1" aria-hidden="true">
            {stages.map((stage) => (
              <span
                key={stage.key}
                title={`${stage.label}: ${stage.status}`}
                className="h-2 w-2 rounded-full"
                style={{ background: stageColor(stage.status) }}
              />
            ))}
          </span>
          {stages.map((stage) => (
            <span
              key={stage.key}
              title={`${stage.label}: ${stage.status}`}
              aria-label={`${stage.label}: ${stage.status}`}
              className="whitespace-nowrap"
            >
              {stage.icon}
              {STAGE_ICON[stage.status]}
            </span>
          ))}
        </span>
      </button>
      {expanded && (
        <div className="queue-panel-in border-t border-[var(--border)] px-3 pb-3 pt-2.5 text-sm leading-relaxed text-[var(--text)]">
          <p className="text-xs font-bold uppercase tracking-wide text-[var(--dim)]">
            Dayne's message, verbatim
          </p>
          <p className="mt-1 whitespace-pre-wrap break-words">{task.verbatim}</p>
          <p className="mt-2 font-mono text-xs text-[var(--dim)]">
            work #{task.workId} · {task.workKey || "no work key"} · message{" "}
            {task.messageId || "—"} · thread node {task.nodeId ?? "—"}
            {task.threadTitle ? ` (${task.threadTitle})` : ""} · state{" "}
            {task.state} (stored: {task.status}) · priority {task.priority} ·
            queued {queueStamp(task.createdAt)} · updated{" "}
            {queueStamp(task.updatedAt)}
            {task.messageState ? ` · message ${task.messageState}` : ""}
          </p>
          {task.syncNote && (
            <p className="mt-1 text-xs" style={{ color: AMBER }}>
              {task.syncNote}
            </p>
          )}
          {task.evidence && (
            <div className="mt-2.5 rounded-xl border border-[var(--border)] bg-[var(--raised)] p-2.5">
              <p className="text-xs font-bold">📝 Report / evidence</p>
              <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-[var(--dim)]">
                {task.evidence}
              </p>
            </div>
          )}
          <ol className="mt-2.5 space-y-2">
            {stages.map((stage, index) => (
              <li key={stage.key} className="flex gap-2 text-xs leading-relaxed">
                <span aria-hidden="true" className="shrink-0">
                  {STAGE_ICON[stage.status]}
                </span>
                <span className="min-w-0">
                  <span className="font-bold">
                    {index + 1}. {stage.label}
                  </span>{" "}
                  <span
                    style={{ color: stageColor(stage.status) }}
                    className="font-semibold"
                  >
                    {stage.status === "unknown"
                      ? "not recorded (legacy)"
                      : stage.status}
                  </span>
                  <span className="block text-[var(--dim)]">{stage.detail}</span>
                </span>
              </li>
            ))}
          </ol>
          {hasUnknown && (
            <p className="mt-2 text-xs text-[var(--dim)]">
              Stages marked — were never recorded for this task; they are
              shown as not recorded rather than invented, and they do not
              count toward the bar or the pipeline totals.
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {task.nodeId !== null && (
              <button
                type="button"
                aria-label={`Open thread for work queue task ${task.workId}`}
                className={ghostBtn}
                onClick={() => onOpenThread(task.nodeId as number)}
              >
                <span className="flex items-center gap-1.5">
                  <ExternalLink size={14} /> Open thread
                </span>
              </button>
            )}
            <button
              type="button"
              aria-label={`Copy work key for task ${task.workId}`}
              className={ghostBtn}
              onClick={() => {
                void navigator.clipboard
                  ?.writeText(task.workKey)
                  .then(() => {
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1600);
                  })
                  .catch(() => setNote(task.workKey));
              }}
            >
              <span className="flex items-center gap-1.5">
                <Copy size={14} /> {copied ? "Copied" : "Copy work key"}
              </span>
            </button>
            {canAct && task.state === "queued" && (
              <button
                type="button"
                aria-label={`Claim work queue task ${task.workId}`}
                className={primaryBtn}
                disabled={claim.isPending}
                onClick={() => claim.mutate()}
              >
                {claim.isPending ? "Claiming…" : "Claim"}
              </button>
            )}
            {canAct && (task.state === "blocked" || task.state === "failed") && (
              <button
                type="button"
                aria-label={`Retry work queue task ${task.workId}`}
                className={primaryBtn}
                disabled={retry.isPending}
                onClick={() => retry.mutate()}
              >
                {retry.isPending ? "Requeueing…" : "Retry — requeue for Gang"}
              </button>
            )}
          </div>
          {canAct && open && (
            <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--raised)] p-2.5">
              <label
                className="block text-xs font-bold text-[var(--text)]"
                htmlFor={`queue-evidence-${task.workId}`}
              >
                Report evidence (required to complete or block)
              </label>
              <textarea
                {...FIELDS.completeGangTask.evidence}
                id={`queue-evidence-${task.workId}`}
                aria-label={`Evidence for work queue task ${task.workId}`}
                placeholder="Verified outcome, or what is blocking it…"
                value={evidence}
                onChange={(e) => setEvidence(e.target.value)}
                rows={3}
                className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
              <label
                className="mt-2 block text-xs font-bold text-[var(--text)]"
                htmlFor={`queue-reply-${task.workId}`}
              >
                Reply into the hub thread (optional)
              </label>
              <textarea
                {...FIELDS.completeGangTask.reply}
                id={`queue-reply-${task.workId}`}
                aria-label={`Reply for work queue task ${task.workId}`}
                placeholder="Shown to Dayne in the Main Chat thread…"
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                rows={2}
                className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
              {formError && (
                <p className="mt-1.5 text-xs" style={{ color: "var(--danger)" }}>
                  {formError}
                </p>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-label={`Complete work queue task ${task.workId} with evidence`}
                  className={primaryBtn}
                  disabled={complete.isPending}
                  onClick={() => submitComplete("done")}
                >
                  {complete.isPending ? "Reporting…" : "Complete with evidence"}
                </button>
                <button
                  type="button"
                  aria-label={`Mark work queue task ${task.workId} blocked`}
                  className={ghostBtn}
                  disabled={complete.isPending}
                  onClick={() => submitComplete("blocked")}
                >
                  Mark blocked
                </button>
              </div>
            </div>
          )}
          {!canAct && open && (
            <p className="mt-2 text-xs text-[var(--dim)]">
              Claim, complete and retry need Dayne's (or Gem Quota's)
              authority — this viewer can read the queue only.
            </p>
          )}
          {note && <p className="mt-2 text-xs text-[var(--dim)]">{note}</p>}
        </div>
      )}
    </li>
  );
}

function QueuePanel({
  onOpenThread,
  extraAction,
}: {
  onOpenThread: (nodeId: number) => void;
  extraAction?: React.ReactNode;
}) {
  const hub = useHub();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<QueueFilter>("all");
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [note, setNote] = useState("");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const queue = useQuery({
    queryKey: ["workQueue"],
    queryFn: () => gatedFetch("workQueue", 10000, () => api.getWorkQueue({})),
    // Poll only while work is actually in flight; a blocked item can
    // sit for days and must not keep the page refetching forever.
    refetchInterval: (query) =>
      query.state.data &&
      (query.state.data.counts.queued > 0 || query.state.data.counts.working > 0)
        ? 15_000
        : false,
  });
  const data = queue.data;

  const syncMain = useMutation({
    mutationFn: (nodeId: number) =>
      api.requestChatSync({ nodeId, retryFailed: false }),
    onSuccess: (r) => {
      setNote(
        r.ok
          ? "Main Chat sync requested — queued messages stay in this queue for Gang; history imports into the thread."
          : `Sync didn't start: ${r.error ?? "unknown error"}`,
      );
      invalidateGated(queryClient, "workQueue", ["workQueue"]);
      hub.refresh();
    },
    onError: (e) =>
      setNote(e instanceof Error ? e.message : "Sync didn't start."),
  });

  if (queue.isPending) {
    return (
      <p className="flex items-center gap-2 py-8 text-sm text-[var(--dim)]">
        <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
        Loading the work queue…
      </p>
    );
  }
  if (queue.isError || !data) {
    return (
      <div className="rounded-[var(--radius)] border border-dashed border-[var(--border)] px-5 py-8 text-center">
        <p className="font-display text-base font-semibold text-[var(--text)]">
          Couldn't load the work queue
        </p>
        <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--dim)]">
          {queue.error instanceof Error ? queue.error.message : "Unknown error"}
        </p>
        <button
          type="button"
          aria-label="Retry loading the work queue"
          className={`${primaryBtn} mt-4`}
          onClick={() => { forceGatedFetch("workQueue"); void queue.refetch(); }}
        >
          Retry
        </button>
      </div>
    );
  }

  const filterCounts: Record<QueueFilter, number> = {
    all: data.counts.total,
    open: data.counts.open,
    done: data.counts.done,
    failed: data.counts.failed + data.counts.unknown,
  };
  const visible = data.tasks.filter((t) =>
    filter === "all"
      ? true
      : filter === "open"
        ? ["queued", "claimed", "working", "blocked"].includes(t.state)
        : filter === "done"
          ? t.state === "done"
          : t.state === "failed" || t.state === "unknown",
  );
  const filterOptions: Array<[QueueFilter, string]> = [
    ["all", "All"],
    ["open", "Open"],
    ["done", "Done"],
    ["failed", "Failed"],
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-label="Sync Main Chat now (chat sync, not GitHub sync)"
          title="Sync Main Chat now"
          className="flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm font-bold text-[var(--text)] disabled:cursor-not-allowed disabled:opacity-60"
          disabled={
            !data.canAct ||
            data.channels.mainChatNodeId === null ||
            syncMain.isPending
          }
          onClick={() => {
            if (data.channels.mainChatNodeId !== null) {
              syncMain.mutate(data.channels.mainChatNodeId);
            }
          }}
        >
          {syncMain.isPending ? (
            <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
          ) : (
            <GitBranch size={15} aria-hidden="true" />
          )}
          Sync Main Chat
        </button>
        <button
          type="button"
          aria-label="Refresh work queue"
          title="Refresh work queue"
          className={ghostBtn}
          disabled={queue.isFetching}
          onClick={() => { forceGatedFetch("workQueue"); void queue.refetch(); }}
        >
          <span className="flex items-center gap-1.5">
            <RefreshCw
              size={14}
              className={queue.isFetching ? "animate-spin" : ""}
              aria-hidden="true"
            />
            Refresh
          </span>
        </button>
        {extraAction}
        <button
          type="button"
          aria-label="About the work queue"
          aria-expanded={infoOpen}
          title="About the work queue"
          className="ml-auto grid h-10 w-10 shrink-0 place-items-center rounded-full text-[var(--dim)] opacity-50 transition-opacity hover:opacity-90 focus-visible:opacity-90"
          style={infoOpen ? { opacity: 0.9, color: AMBER } : undefined}
          onClick={() => setInfoOpen((v) => !v)}
        >
          <Info size={16} aria-hidden="true" />
        </button>
      </div>

      <QueueHeaderLines data={data} now={now} />
      <QueuePipeline data={data} now={now} />

      {infoOpen && (
        <div className="queue-panel-in rounded-xl border border-[var(--border)] bg-[var(--raised)] p-3 text-xs leading-relaxed text-[var(--dim)]">
          <p>
            Messages Dayne sends in the hub's Main Chat thread queue here for
            Gang's main agent — there is no route to post as Dayne into Main
            Chat, so this queue is the delivery channel. Gang picks tasks up
            with <code>listGangQueue</code>, claims with{" "}
            <code>claimGangTask</code> and finishes with{" "}
            <code>completeGangTask</code> plus evidence.
          </p>
          <p className="mt-1.5">
            Six stages: 📥 Queued → 🤝 Claimed → 🔧 Working → 📝 Reported →
            🔍 Verified → ✅ Done. A stage reads done only with recorded
            evidence; stages never recorded read — and do not count.
            Waiting is amber; a claimed/working/blocked task with no report
            for two hours reads unresolved — waiting, never done.
          </p>
        </div>
      )}

      {note && <p className="text-sm text-[var(--dim)]">{note}</p>}
      {data.truncated && (
        <p className="text-xs" style={{ color: AMBER }}>
          Showing the oldest 500 queue records — counts cover those records.
        </p>
      )}

      <div
        role="group"
        aria-label="Filter work queue by state"
        className="flex flex-wrap gap-1.5"
      >
        {filterOptions.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-label={`Show ${label.toLowerCase()} work queue tasks`}
            aria-pressed={filter === value}
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              filter === value
                ? "bg-[var(--accent)] text-[var(--on-accent)]"
                : "border border-[var(--border)] text-[var(--dim)]"
            }`}
            onClick={() => setFilter(value)}
          >
            {label} ({filterCounts[value]})
          </button>
        ))}
      </div>

      {data.counts.total === 0 ? (
        <div className="rounded-[var(--radius)] border border-dashed border-[var(--border)] px-5 py-8 text-center">
          <p className="font-display text-base font-semibold text-[var(--text)]">
            Queue empty
          </p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--dim)]">
            Nothing is queued for Gang. Messages sent in the Main Chat thread
            land here as work items for Gang to pick up.
          </p>
        </div>
      ) : visible.length === 0 ? (
        <p className="py-4 text-center text-sm text-[var(--dim)]">
          No {filter} tasks — {data.counts.open} open / {data.counts.total}{" "}
          total in the queue.
        </p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Work queue tasks">
          {visible.map((task) => (
            <QueueTaskCard
              key={task.workId}
              task={task}
              now={now}
              canAct={data.canAct}
              expanded={expandedId === task.workId}
              onToggle={() =>
                setExpandedId((cur) => (cur === task.workId ? null : task.workId))
              }
              onOpenThread={onOpenThread}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

export function WorkQueueSection() {
  const hub = useHub();
  return (
    <>
    <GithubSyncPanel />
    <h3 className="font-display mt-6 text-base font-bold text-[var(--text)]">
      Gang queue
    </h3>
    <p className="mb-3 text-sm text-[var(--dim)]">
      Main Chat messages queued for Gang, with stage evidence — kept
      alongside GitHub sync above.
    </p>
    <QueuePanel
      onOpenThread={(nodeId) => hub.openChat(nodeId)}
      extraAction={
        <button
          type="button"
          aria-label="Open work queue sync drawer"
          className={ghostBtn}
          onClick={(e) => hub.openWorkQueueSync(popCenterX(e.currentTarget))}
        >
          <span className="flex items-center gap-1.5">
            <GitBranch size={14} aria-hidden="true" /> Sync drawer
          </span>
        </button>
      }
    />
    </>
  );
}

/** Full-screen sync drawer, separate from the menu (squid pattern):
    expands from the right side at the top, downward from the 🐙
    button that opened it (originX = that button's centre), and
    retracts back into it on close / Escape. */
export function WorkQueueSyncDrawer({
  open,
  originX,
  onOpenChange,
}: {
  open: boolean;
  originX?: number | null;
  onOpenChange: (open: boolean) => void;
}) {
  const hub = useHub();
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setClosing(false);
      return;
    }
    if (!mounted) return;
    setClosing(true);
    const timer = window.setTimeout(() => {
      setMounted(false);
      setClosing(false);
    }, 210);
    return () => window.clearTimeout(timer);
  }, [open, mounted]);

  useEffect(() => {
    if (!mounted) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onOpenChange(false);
    };
    document.addEventListener("keydown", onKeyDown);
    const prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.documentElement.style.overflow = prevOverflow;
    };
  }, [mounted, onOpenChange]);

  if (!mounted) return null;
  return (
    <div
      className="fixed inset-0 z-[70] h-dvh w-screen"
      role="dialog"
      aria-modal="true"
      aria-label="Sync drawer — Work Queue tasks and GitHub repo sync"
    >
      <div
        data-work-queue-drawer
        className={`${
          closing ? "queue-drawer-out" : "queue-drawer-in"
        } flex h-full w-full flex-col bg-[var(--bg)] text-[var(--text)]`}
        style={
          {
            // No captured button (programmatic open): fall back to
            // where the 🐙 sits in both top bars, second from right.
            "--pop-x":
              originX != null ? `${originX}px` : "calc(100% - 4.25rem)",
            "--pop-half": "1.25rem",
            "--pop-radius": "0px",
          } as CSSProperties
        }
      >
        <div className="grid shrink-0 grid-cols-[1fr_2.25rem] items-center px-4 pb-1 pt-safe">
          <h2 className="font-display flex items-center gap-2 pt-2 text-lg font-extrabold">
            <GitBranch size={18} aria-hidden="true" /> Work Queue · GitHub sync
          </h2>
          <button
            ref={closeRef}
            type="button"
            aria-label="Close work queue sync drawer"
            title="Close"
            className="mt-2 grid h-9 w-9 place-items-center rounded-full border border-[var(--border)] text-[var(--text)]"
            onClick={() => onOpenChange(false)}
          >
            <X size={17} aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-safe-offset-6 pt-2">
          <div className="mx-auto w-full max-w-3xl">
            <GithubSyncPanel />
            <h3 className="font-display mt-6 text-base font-bold text-[var(--text)]">
              Gang queue
            </h3>
            <p className="mb-3 text-sm text-[var(--dim)]">
              Main Chat messages queued for Gang, with stage evidence.
            </p>
            <QueuePanel
              onOpenThread={(nodeId) => {
                onOpenChange(false);
                hub.openChat(nodeId);
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
