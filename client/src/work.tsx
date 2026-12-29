// Tracked-work card: tap to expand in place.
//
// One component for Home, the Work section, main-chat handoffs and the
// in-thread tracker. Collapsed it is the familiar one-line row; tapping
// it expands it where it sits with the full detail/evidence, metadata
// (priority, progress, due, parent, tags, source, timestamps) and the
// actions that apply: open its thread, change priority/status/progress/
// due date, copy a summary, clear it once finished. Long-press-drag is
// handled by the enclosing ReorderableList — a drag never toggles the
// expansion (the reorder hook suppresses the click after a drag).

import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";

const FIELDS = actionFields<typeof Actions>();
import { Chip, ghostBtn, timeAgo, useHub, type State } from "./shared";
import { ReorderableList, ReorderableModules } from "./layout";

export type WorkItem = State["workItems"][number];

/**
 * Chat-sync bookkeeping rows: one per thread (externalKey sync:<nodeId>,
 * source "sync"), rewritten on every sync with the sent/handled +
 * received counts. They are sync state, not tracked work — Work lists
 * exclude them in every filter and fold them into the Chat sync
 * summary card; Home and the drawer Work badge exclude them too.
 * Link rows share source "sync" but carry link:<nodeId> and stay real
 * work. Keep in step with isChatSyncRow in server/src/actions.ts so
 * counts (filters, Clear finished) agree both sides.
 */
export function isChatSyncWork(
  w: Pick<WorkItem, "source" | "externalKey" | "title" | "detail">,
): boolean {
  if (w.source !== "sync") return false;
  if (w.externalKey) return w.externalKey.startsWith("sync:");
  // Legacy rows written before the key was always set.
  return /^Sync(\s|"|“)/.test(w.title) || w.detail.startsWith("sent/handled");
}

const WORK_META: Record<
  WorkItem["status"],
  { label: string; color: string; pulse?: boolean }
> = {
  queued: { label: "queued", color: "var(--dim)" },
  working: { label: "working", color: "var(--accent)", pulse: true },
  blocked: { label: "blocked", color: "var(--danger)" },
  done: { label: "done", color: "var(--teal)" },
  failed: { label: "failed", color: "var(--danger)" },
  proposed: { label: "proposed — your call", color: "var(--accent)" },
  accepted: { label: "accepted", color: "var(--teal)" },
  denied: { label: "denied", color: "var(--dim)" },
  cancelled: { label: "cancelled", color: "var(--dim)" },
};

export function WorkStatusChip({ status }: { status: WorkItem["status"] }) {
  const meta = WORK_META[status];
  return (
    <span
      className="font-mono2 inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-px text-[10px] font-semibold uppercase tracking-wide"
      style={{ color: meta.color, borderColor: meta.color }}
    >
      <span
        aria-hidden
        className={`inline-block h-1.5 w-1.5 rounded-full ${meta.pulse ? "pending-dot" : ""}`}
        style={{ background: "currentColor" }}
      />
      {meta.label}
    </span>
  );
}

const FINISHED = ["done", "failed", "denied", "cancelled"];
const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
const STATUS_ACTIONS = ["queued", "working", "blocked", "cancelled"] as const;

function formatStamp(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-AU", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function WorkItemCard({
  work: w,
  expanded,
  onToggle,
  onChanged,
  showThreadAction = true,
}: {
  work: WorkItem;
  expanded: boolean;
  onToggle: () => void;
  /** Extra invalidation (e.g. the thread query) after a change. */
  onChanged?: () => void;
  showThreadAction?: boolean;
}) {
  const hub = useHub();
  const thread = w.nodeId
    ? hub.state.nodes.find((n) => n.id === w.nodeId)
    : undefined;
  const [progress, setProgress] = useState(w.progress);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setProgress(w.progress);
  }, [w.progress]);

  const changed = () => {
    hub.refresh();
    onChanged?.();
  };
  const manage = useMutation({
    mutationFn: (args: {
      id: number;
      priority?: (typeof PRIORITIES)[number];
      progress?: number;
      dueAt?: string | null;
      status?: (typeof STATUS_ACTIONS)[number];
    }) => api.manageWorkItem(args),
    onSuccess: changed,
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Task update failed."),
  });
  const remove = useMutation({
    mutationFn: () => api.deleteWorkItem({ id: w.id }),
    onSuccess: () => {
      hub.notice(`Cleared “${w.title}”.`);
      changed();
    },
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Couldn't clear work item."),
  });

  const finished = FINISHED.includes(w.status);
  const openStatuses = ["queued", "working", "blocked", "proposed", "accepted"];
  const ageMs = Date.now() - Date.parse(w.updatedAt);
  const staleDays =
    openStatuses.includes(w.status) && ageMs > 48 * 60 * 60 * 1000
      ? Math.floor(ageMs / (24 * 60 * 60 * 1000))
      : 0;
  const duplicateCount = openStatuses.includes(w.status)
    ? hub.state.workItems.filter(
        (x) =>
          !isChatSyncWork(x) &&
          openStatuses.includes(x.status) &&
          x.title.trim().toLowerCase() === w.title.trim().toLowerCase(),
      ).length
    : 0;
  const detailId = `work-detail-${w.id}`;

  const copySummary = async () => {
    const lines = [
      `${w.title} [${w.status}]`,
      w.detail && `Detail: ${w.detail}`,
      w.evidence && w.evidence !== w.detail && `Evidence: ${w.evidence}`,
      `Priority: ${w.priority} · Progress: ${w.progress}%${w.dueAt ? ` · Due: ${w.dueAt}` : ""}`,
      thread && `Thread: ${thread.title}`,
      `Updated: ${formatStamp(w.updatedAt)}`,
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      hub.notice(lines.join("\n"));
    }
  };

  return (
    <article
      className={`rounded-[var(--radius)] border bg-[var(--surface)] ${
        expanded ? "border-[var(--accent)]" : "border-[var(--border)]"
      }`}
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={detailId}
        aria-label={`${expanded ? "Collapse" : "Expand"} work ${w.title}, ${w.status}${thread ? `, in chat ${thread.title}` : ""}`}
        className="flex w-full items-start gap-2 px-3 py-2.5 text-left"
        onClick={onToggle}
      >
        <WorkStatusChip status={w.status} />
        <span className="min-w-0 flex-1">
          <span
            className={`block text-sm font-medium text-[var(--text)] ${
              expanded ? "" : "truncate"
            }`}
          >
            {w.title}
          </span>
          {!expanded && (w.evidence || w.detail) && (
            <span className="block truncate text-xs text-[var(--dim)]">
              {w.evidence || w.detail}
            </span>
          )}
          <span className="font-mono2 block text-[10px] text-[var(--dim)]">
            {w.priority} priority
            {w.progress > 0 ? ` · ${w.progress}%` : ""}
            {w.dueAt ? ` · due ${w.dueAt.slice(0, 10)}` : ""}
            {thread ? ` · in ${thread.title}` : ""} · {timeAgo(w.updatedAt)}
            {staleDays > 0 && (
              <span style={{ color: "var(--danger)" }}>
                {" "}
                · ⚠ stale — no update in {staleDays}d
              </span>
            )}
            {duplicateCount > 1 && (
              <span style={{ color: "var(--danger)" }}>
                {" "}
                · ⚠ duplicate title ×{duplicateCount} open
              </span>
            )}
          </span>
          {w.progress > 0 && w.progress < 100 && (
            <span
              className="mt-1 block h-1.5 overflow-hidden rounded-full bg-[var(--border)]"
              role="progressbar"
              aria-label={`Progress on ${w.title}`}
              aria-valuenow={w.progress}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <span
                className="block h-full rounded-full"
                style={{ width: `${w.progress}%`, background: "var(--accent)" }}
              />
            </span>
          )}
        </span>
        {expanded ? (
          <ChevronUp size={16} className="mt-0.5 shrink-0 text-[var(--dim)]" aria-hidden />
        ) : (
          <ChevronDown size={16} className="mt-0.5 shrink-0 text-[var(--dim)]" aria-hidden />
        )}
      </button>

      {expanded && (
        <div id={detailId} className="border-t border-[var(--border)] px-3 py-3">
          <ReorderableModules
            group="modules:work-card"
            label={`Work item ${w.title} details`}
            toggle={false}
            className="flex flex-col gap-3"
            modules={[
              w.detail && {
                id: "detail",
                label: "Detail",
                node: (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                Detail
              </p>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text)]">
                {w.detail}
              </p>
            </div>
                ),
              },
              w.evidence && w.evidence !== w.detail && {
                id: "evidence",
                label: "Evidence",
                node: (
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                Evidence
              </p>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text)]">
                {w.evidence}
              </p>
            </div>
                ),
              },
              !w.detail && !w.evidence && {
                id: "no-detail",
                label: "No detail",
                node: (
            <p className="text-sm text-[var(--dim)]">
              No detail reported yet — status above is the last reported state.
            </p>
                ),
              },
              {
                id: "meta",
                label: "Work metadata",
                node: (
                  <ReorderableList
                    group="items:work-meta"
                    label="Work metadata"
                    items={[
                      `source: ${w.source}`,
                      ...(w.parentKey ? [`parent: ${w.parentKey}`] : []),
                      ...w.tags,
                      `created ${formatStamp(w.createdAt)}`,
                      ...(w.startedAt ? [`started ${formatStamp(w.startedAt)}`] : []),
                      ...(w.completedAt
                        ? [`completed ${formatStamp(w.completedAt)}`]
                        : []),
                      `updated ${formatStamp(w.updatedAt)}`,
                    ]}
                    getId={(chip) => chip}
                    getLabel={(chip) => chip}
                    className="flex flex-wrap gap-1.5"
                    moveButtons={false}
                    renderItem={(chip) => <Chip>{chip}</Chip>}
                  />
                ),
              },
              {
                id: "priority",
                label: "Priority",
                node: (
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                Priority
              </p>
              <div role="group" aria-label={`Priority for ${w.title}`}>
                <ReorderableList
                  group="items:work-priorities"
                  label="Work priorities"
                  items={[...PRIORITIES]}
                  getId={(p) => p}
                  getLabel={(p) => p}
                  className="flex flex-wrap gap-1.5"
                  moveButtons={false}
                  renderItem={(p) => (
                  <button
                    type="button"
                    aria-label={`Set priority ${p} for ${w.title}`}
                    aria-pressed={w.priority === p}
                    disabled={manage.isPending}
                    className={`rounded-full px-3 py-1 text-xs font-medium disabled:opacity-50 ${
                      w.priority === p
                        ? "bg-[var(--accent)] text-[var(--on-accent)]"
                        : "border border-[var(--border)] text-[var(--dim)]"
                    }`}
                    onClick={() => manage.mutate({ id: w.id, priority: p })}
                  >
                    {p}
                  </button>
                  )}
                />
              </div>
            </div>
                ),
              },
              {
                id: "status",
                label: "Status",
                node: (
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                Status
              </p>
              <div role="group" aria-label={`Status for ${w.title}`}>
                <ReorderableList
                  group="items:work-statuses"
                  label="Work status actions"
                  items={[...STATUS_ACTIONS]}
                  getId={(s) => s}
                  getLabel={(s) => s}
                  className="flex flex-wrap gap-1.5"
                  moveButtons={false}
                  renderItem={(s) => (
                  <button
                    type="button"
                    aria-label={`Mark ${w.title} ${s}`}
                    aria-pressed={w.status === s}
                    disabled={manage.isPending || w.status === s}
                    className={`rounded-full px-3 py-1 text-xs font-medium disabled:opacity-50 ${
                      w.status === s
                        ? "bg-[var(--text)] text-[var(--bg)]"
                        : "border border-[var(--border)] text-[var(--dim)]"
                    }`}
                    onClick={() => manage.mutate({ id: w.id, status: s })}
                  >
                    {s === "cancelled" ? "Stop tracking" : s}
                  </button>
                  )}
                />
              </div>
              {!finished && (
                <p className="mt-1 text-[11px] text-[var(--dim)]">
                  Stop tracking marks it cancelled here; it doesn't claim to
                  stop an already-running agent process.
                </p>
              )}
            </div>
                ),
              },
              {
                id: "progress-due",
                label: "Progress and due date",
                node: (
            <div className="flex flex-wrap items-end gap-3">
              <label className="min-w-[10rem] flex-1 text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                Progress {progress}%
                <input
                  {...FIELDS.manageWorkItem.progress}
                  type="range"
                  aria-label={`Progress percent for ${w.title}`}
                  value={progress}
                  onChange={(e) => setProgress(Number(e.target.value))}
                  onPointerUp={() => {
                    if (progress !== w.progress)
                      manage.mutate({ id: w.id, progress });
                  }}
                  onKeyUp={() => {
                    if (progress !== w.progress)
                      manage.mutate({ id: w.id, progress });
                  }}
                  onBlur={() => {
                    if (progress !== w.progress)
                      manage.mutate({ id: w.id, progress });
                  }}
                  className="mt-1 w-full accent-[var(--accent)]"
                />
              </label>
              <label className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                Due
                <span className="mt-1 flex items-center gap-1.5">
                  <input
                    type="date"
                    aria-label={`Due date for ${w.title}`}
                    value={w.dueAt ? w.dueAt.slice(0, 10) : ""}
                    onChange={(e) =>
                      manage.mutate({
                        id: w.id,
                        dueAt: e.target.value || null,
                      })
                    }
                    className="rounded-full border border-[var(--border)] bg-[var(--raised)] px-3 py-1.5 text-sm normal-case tracking-normal text-[var(--text)]"
                  />
                  {w.dueAt && (
                    <button
                      type="button"
                      aria-label={`Clear due date for ${w.title}`}
                      className={ghostBtn}
                      disabled={manage.isPending}
                      onClick={() => manage.mutate({ id: w.id, dueAt: null })}
                    >
                      Clear
                    </button>
                  )}
                </span>
              </label>
            </div>
                ),
              },
              {
                id: "actions",
                label: "Work actions",
                node: (
            <div className="border-t border-[var(--border)] pt-3">
              <ReorderableList
                group="items:work-actions"
                label="Work actions"
                items={[
                  ...(showThreadAction && w.nodeId !== null ? ["thread"] : []),
                  "all",
                  "copy",
                  ...(finished ? ["clear"] : []),
                ]}
                allItems={["thread", "all", "copy", "clear"]}
                getId={(id) => id}
                getLabel={(id) => id}
                className="flex flex-wrap gap-2"
                moveButtons={false}
                renderItem={(id) =>
                  id === "thread" ? (
                <button
                  type="button"
                  aria-label={`Open the thread for work ${w.title}`}
                  className="flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--on-accent)]"
                  onClick={() => hub.openChat(w.nodeId as number)}
                >
                  <ExternalLink size={14} /> Open thread
                  {thread ? `: ${thread.title}` : ""}
                </button>
                  ) : id === "all" ? (
              <button
                type="button"
                aria-label="Open all work"
                className={ghostBtn}
                onClick={() => hub.go("work")}
              >
                All work
              </button>
                  ) : id === "copy" ? (
              <button
                type="button"
                aria-label={`Copy summary of ${w.title}`}
                className={ghostBtn}
                onClick={() => void copySummary()}
              >
                <span className="flex items-center gap-1.5">
                  <Copy size={14} /> {copied ? "Copied" : "Copy summary"}
                </span>
              </button>
                  ) : confirmDelete ? (
                  <>
                    <button
                      type="button"
                      aria-label={`Confirm clearing work item ${w.title}`}
                      className="rounded-full px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                      style={{ background: "var(--danger)" }}
                      disabled={remove.isPending}
                      onClick={() => remove.mutate()}
                    >
                      {remove.isPending ? "Clearing…" : "Clear this item"}
                    </button>
                    <button
                      type="button"
                      aria-label={`Keep work item ${w.title}`}
                      className={ghostBtn}
                      onClick={() => setConfirmDelete(false)}
                    >
                      Keep
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    aria-label={`Clear finished work item ${w.title}`}
                    className={ghostBtn}
                    onClick={() => setConfirmDelete(true)}
                  >
                    <span className="flex items-center gap-1.5">
                      <Trash2 size={14} /> Clear item
                    </span>
                  </button>
                  )
                }
              />
            </div>
                ),
              },
            ]}
          />
        </div>
      )}
    </article>
  );
}

/**
 * The one card chat-sync bookkeeping collapses into on the Work page.
 * Collapsed: counts by outcome + last sync. Expanded: one compact row
 * per thread (status, thread, the sent/handled note, when), Retry on
 * blocked/failed rows that can actually be retried, and a separately
 * labelled clear for finished sync history — the Work page's Clear
 * finished count never includes these rows.
 */
export function ChatSyncSummary({ items }: { items: WorkItem[] }) {
  const hub = useHub();
  const [expanded, setExpanded] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const done = items.filter((w) => w.status === "done");
  const syncing = items.filter((w) =>
    ["queued", "working"].includes(w.status),
  );
  const blocked = items.filter((w) => w.status === "blocked");
  const failed = items.filter((w) => w.status === "failed");
  const finishedCount = items.filter((w) => FINISHED.includes(w.status)).length;
  const attention = blocked.length + failed.length;
  const lastSyncAt = items.reduce(
    (latest, w) => (w.updatedAt > latest ? w.updatedAt : latest),
    "",
  );

  const retry = useMutation({
    mutationFn: (w: WorkItem) =>
      api.requestChatSync({ nodeId: w.nodeId as number, retryFailed: true }),
    onSuccess: (r, w) => {
      const thread = hub.state.nodes.find((n) => n.id === w.nodeId);
      hub.notice(
        r.ok
          ? `Retrying sync${thread ? ` for “${thread.title}”` : ""} — failed messages requeued for delivery.`
          : `Sync couldn't start: ${r.error ?? "unknown error"}`,
      );
      hub.refresh();
    },
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Retry failed."),
  });
  const clearHistory = useMutation({
    mutationFn: () => api.clearFinishedWork({ scope: "sync" }),
    onSuccess: (r) => {
      setConfirmClear(false);
      hub.notice(
        `Cleared ${r.cleared} finished chat-sync record${r.cleared === 1 ? "" : "s"}.${blocked.length > 0 ? " Blocked sync stays until it succeeds." : ""}`,
      );
      hub.refresh();
    },
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Clear failed."),
  });

  const parts = [
    done.length > 0 && `${done.length} synced`,
    syncing.length > 0 && `${syncing.length} syncing`,
    blocked.length > 0 && `${blocked.length} blocked`,
    failed.length > 0 && `${failed.length} failed`,
    lastSyncAt && `last sync ${timeAgo(lastSyncAt)}`,
  ].filter(Boolean);

  // Actionable first, then in-flight, then history; newest first inside
  // each band so a fresh blockage is never buried under done rows.
  const rank = (w: WorkItem) =>
    w.status === "blocked" || w.status === "failed"
      ? 0
      : w.status === "working" || w.status === "queued"
        ? 1
        : 2;
  const rows = [...items].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      b.updatedAt.localeCompare(a.updatedAt) ||
      b.id - a.id,
  );

  return (
    <section
      aria-label="Thread sync summary"
      className="rounded-[var(--radius)] border bg-[var(--surface)]"
      style={{
        borderColor: attention > 0 ? "var(--danger)" : "var(--border)",
      }}
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls="chat-sync-summary-detail"
        aria-label={`${expanded ? "Collapse" : "Expand"} thread sync summary, ${items.length} thread${items.length === 1 ? "" : "s"}${attention > 0 ? `, ${attention} need${attention === 1 ? "s" : ""} attention` : ""}`}
        className="flex w-full items-start gap-2 px-3 py-2.5 text-left"
        onClick={() => setExpanded((v) => !v)}
      >
        <RefreshCw
          size={16}
          className={`mt-0.5 shrink-0 ${syncing.length > 0 ? "pending-dot" : ""}`}
          style={{ color: attention > 0 ? "var(--danger)" : "var(--teal)" }}
          aria-hidden
        />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-[var(--text)]">
            Thread sync
            <span className="font-normal text-[var(--dim)]">
              {" "}
              · {items.length} thread{items.length === 1 ? "" : "s"}
            </span>
          </span>
          <span className="font-mono2 block text-[10px] text-[var(--dim)]">
            {parts.join(" · ")}
          </span>
        </span>
        {attention > 0 && (
          <span
            className="font-mono2 inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-px text-[10px] font-semibold uppercase tracking-wide"
            style={{ color: "var(--danger)", borderColor: "var(--danger)" }}
          >
            {attention} need{attention === 1 ? "s" : ""} attention
          </span>
        )}
        {expanded ? (
          <ChevronUp size={16} className="mt-0.5 shrink-0 text-[var(--dim)]" aria-hidden />
        ) : (
          <ChevronDown size={16} className="mt-0.5 shrink-0 text-[var(--dim)]" aria-hidden />
        )}
      </button>

      {expanded && (
        <div
          id="chat-sync-summary-detail"
          className="border-t border-[var(--border)] px-3 py-2"
        >
          <ul className="flex flex-col divide-y divide-[var(--border)]">
            {rows.map((w) => {
              const thread = w.nodeId
                ? hub.state.nodes.find((n) => n.id === w.nodeId)
                : undefined;
              const label = thread?.title || w.title || "Thread sync";
              // Retry only where it can do something: a blocked/failed
              // sync on a thread that still exists and is still linked
              // (an unlinked thread's sync stopped on purpose).
              const actionable =
                (w.status === "blocked" || w.status === "failed") &&
                w.nodeId !== null &&
                thread !== undefined &&
                !/unlinked/i.test(w.detail);
              const retrying =
                retry.isPending && retry.variables?.id === w.id;
              return (
                <li key={w.id} className="flex items-start gap-2 py-2">
                  <WorkStatusChip status={w.status} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-[var(--text)]">
                      {label}
                    </span>
                    {(w.detail || w.evidence) && (
                      <span className="block text-xs leading-relaxed text-[var(--dim)]">
                        {w.detail || w.evidence}
                      </span>
                    )}
                    <span className="font-mono2 block text-[10px] text-[var(--dim)]">
                      {timeAgo(w.updatedAt)}
                    </span>
                  </span>
                  {actionable && (
                    <button
                      type="button"
                      aria-label={`Retry sync for ${label}`}
                      className="shrink-0 rounded-full border border-[var(--border)] px-2.5 py-1 text-xs font-semibold text-[var(--text)] disabled:opacity-50"
                      disabled={retry.isPending}
                      onClick={() => retry.mutate(w)}
                    >
                      {retrying ? "Retrying…" : "Retry"}
                    </button>
                  )}
                  {w.nodeId !== null && thread !== undefined && (
                    <button
                      type="button"
                      aria-label={`Open thread ${label}`}
                      className="shrink-0 rounded-full border border-[var(--border)] p-1.5 text-[var(--dim)]"
                      onClick={() => hub.openChat(w.nodeId as number)}
                    >
                      <ExternalLink size={13} aria-hidden />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {finishedCount > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-2.5 pb-1">
              {confirmClear ? (
                <>
                  <button
                    type="button"
                    aria-label={`Confirm clearing ${finishedCount} finished chat-sync records`}
                    className="rounded-full px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
                    style={{ background: "var(--danger)" }}
                    disabled={clearHistory.isPending}
                    onClick={() => clearHistory.mutate()}
                  >
                    {clearHistory.isPending
                      ? "Clearing…"
                      : `Clear ${finishedCount} sync record${finishedCount === 1 ? "" : "s"}`}
                  </button>
                  <button
                    type="button"
                    aria-label="Keep chat-sync history"
                    className={ghostBtn}
                    onClick={() => setConfirmClear(false)}
                  >
                    Keep
                  </button>
                  <span className="text-[11px] text-[var(--dim)]">
                    Finished sync records only — blocked/syncing stay, and
                    threads keep their last-sync stamp.
                  </span>
                </>
              ) : (
                <button
                  type="button"
                  aria-label={`Clear finished chat-sync history, ${finishedCount} records`}
                  className={ghostBtn}
                  disabled={clearHistory.isPending}
                  onClick={() => setConfirmClear(true)}
                >
                  <span className="flex items-center gap-1.5">
                    <Trash2 size={14} /> Clear sync history ({finishedCount})
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
