import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  Bookmark,
  Check, ExternalLink,
  Folder,
  FolderPlus,
  HardDriveDownload,
  Hash,
  HelpCircle,
  Info, Pencil,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Trash2,
  Users,
  X
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import {
  Chip,
  EmptyState,
  KIND_META,
  SECTION_META,
  Sheet,
  folderPath,
  forceGatedFetch,
  gatedFetch,
  ghostBtn, primaryBtn,
  invalidateGated,
  chatSyncHeadline,
  isAgentCommunicaeChat,
  loomTierOf,
  metaStr,
  sectionCounts,
  nodeDisplayTitle,
  timeAgo,
  useHub,
  type FeedItem,
  type Kind,
  type Node
} from "./shared";
import { FolderPicker, FolderTree, NodeRow } from "./tree";
import {
  ChatSortControl,
  channelLabelOf,
  chatPinRank,
  chatSortLabel,
  isChannelChat, peerOf,
  pinBlockIds,
  pinBlockOrder,
  sortChats,
  syncChatsNotice,
  syncFromMuseNotice,
  useChatSort,
  type ChatSort
} from "./chat";
import {
  NodeTile,
  TileGrid,
  ViewToggle,
  nodeTileItems,
  sortNodes,
  useNodeTileActions,
  useViewMode,
  type SortMode,
} from "./tiles";
import { ReorderableList, ReorderableModules, orderByLayout } from "./layout";
import { ChatSyncSummary, WorkItemCard, isChatSyncWork } from "./work";
import { IntegrationPanel } from "./integration";

const FIELDS = actionFields<typeof Actions>();

// Home status card ("Your Mwa, organised your way") can be cleared;
// per-device, like place-keeping. Settings → This device brings it back.
const HOME_CARD_KEY = "muse-hub-home-card-v1";
function homeCardCleared(): boolean {
  try {
    return localStorage.getItem(HOME_CARD_KEY) === "cleared";
  } catch {
    return false;
  }
}
function setHomeCardCleared(cleared: boolean) {
  try {
    if (cleared) localStorage.setItem(HOME_CARD_KEY, "cleared");
    else localStorage.removeItem(HOME_CARD_KEY);
  } catch {
    // Storage unavailable: the card just follows the default.
  }
}

/** Splice a reordered visible subset back into the full manual order. */
function spliceOrder(fullIds: number[], subsetNew: number[]): number[] {
  const subset = new Set(subsetNew);
  let i = 0;
  return fullIds.map((id) => (subset.has(id) ? (subsetNew[i++] ?? id) : id));
}

// ---------------------------------------------------------------- Home

export function HomeSection() {
  const hub = useHub();
  const { state } = hub;
  const active = state.nodes.filter((n) => !n.archived);
  const pinned = sortNodes(
    active.filter((n) => n.pinned && !isAgentCommunicaeChat(n)),
    "manual",
  );
  // Looms are folders, not threads: they never list here —
  // talk to the folder in Threads instead.
  const recentChats = sortChats(
    active.filter(
      (n) =>
        n.kind === "chat" && !isAgentCommunicaeChat(n) && !loomTierOf(n),
    ),
    { mode: "opened", dir: "za" },
  ).slice(0, 4);
  // Stable order (manual sort, then id): server order is updatedAt
  // desc, so background sync reshuffled this list every few seconds.
  const goals = sortNodes(
    active.filter((n) => n.kind === "goal" && n.status !== "done" && n.status !== "completed"),
    "manual",
  ).slice(0, 4);
  // Home Work: open items first in creation order, so a background
  // sync landing thread by thread neither reshuffles the list nor
  // floods it with sync bookkeeping. Chat-sync rows never list here —
  // blocked/failed sync surfaces with its Retry inside the Work
  // page's Chat sync summary card.
  const homeWork = [...state.workItems]
    .filter((w) => !isChatSyncWork(w))
    .sort((a, b) => {
      const open = (s: string) =>
        ["queued", "working", "blocked", "proposed", "accepted"].includes(s) ? 0 : 1;
      return (
        open(a.status) - open(b.status) ||
        b.createdAt.localeCompare(a.createdAt) ||
        b.id - a.id
      );
    })
    .slice(0, 6);
  const feed = state.feedItems.filter((f) => f.state === "new").slice(0, 5);
  const tileActions = useNodeTileActions();
  const [expandedWorkId, setExpandedWorkId] = useState<number | null>(null);
  const [cardCleared, setCardCleared] = useState(homeCardCleared);

  const countSections = SECTION_META.filter((s) =>
    ["chat", "spaces", "feed", "ideas", "goals", "connectors", "library", "files", "organise"].includes(s.id),
  );
  const counts = sectionCounts(state);
  const countFor = (id: string) => counts[id]?.value ?? 0;

  return (
    <ReorderableModules
      group="modules:home"
      label="Home"
      className="flex flex-col gap-6"
      modules={[
        !cardCleared && {
          id: "status",
          label: "Sync status",
          node: (
            <section aria-label="Sync status" className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Sparkles size={18} style={{ color: "var(--accent)" }} />
                <h2 className="font-display flex-1 text-base font-bold text-[var(--text)]">
                  Your Mwa, organised your way
                </h2>
                <button
                  type="button"
                  aria-label="Clear this card"
                  title="Clear this card (bring it back in Settings)"
                  className="shrink-0 rounded-full border border-[var(--border)] p-1.5 text-[var(--dim)]"
                  onClick={() => {
                    setHomeCardCleared(true);
                    setCardCleared(true);
                    hub.notice("Cleared — bring it back any time in Settings.");
                  }}
                >
                  <X size={15} />
                </button>
              </div>
              <p className="mt-1 text-sm text-[var(--dim)]">
                Catalog as of {state.sync.catalogAsOf}
                {state.sync.lastSyncAt
                  ? ` · last synced ${timeAgo(state.sync.lastSyncAt)} (${state.sync.lastSyncSource})`
                  : " · seeded from your spaces on disk, not yet agent-synced"}
                {state.sync.syncPendingAt
                  ? Date.now() - Date.parse(state.sync.syncPendingAt) >
                    15 * 60 * 1000
                    ? ` · sync requested ${timeAgo(state.sync.syncPendingAt)} with no response yet — press Sync from Muse in Settings to retry`
                    : ` · sync requested ${timeAgo(state.sync.syncPendingAt)}, waiting on your agent`
                  : ""}
                . Folders, pins and archives survive every sync. Long-press
                any module or item on this page and drag to reorganise it.
                <br />
                Threads: {state.sync.linkedChats} linked, {state.sync.peerChats} peer
                {state.sync.communicaeChats > 0
                  ? `, Gang ↔ Nyx communicae ${state.sync.communicaeChats} (agent-only, top-bar)`
                  : ""}
                . {chatSyncHeadline(state)}
                {state.sync.chatDiscoveryPendingAt
                  ? " · checking for new threads…"
                  : state.sync.chatsSyncedAt
                    ? ` · thread list checked ${timeAgo(state.sync.chatsSyncedAt)}${state.sync.chatsAddedLast ? ` (+${state.sync.chatsAddedLast} new)` : ""}`
                    : ""}
                {state.sync.lastChatSyncAt
                  ? ""
                  : " · two-way sync not run yet"}
                {state.sync.chatSyncPendingAt
                  ? Date.now() - Date.parse(state.sync.chatSyncPendingAt) >
                    15 * 60 * 1000
                    ? ` · thread sync requested ${timeAgo(state.sync.chatSyncPendingAt)} with no finish yet`
                    : " · thread sync in progress…"
                  : ""}.
              </p>
            </section>
          ),
        },
        homeWork.length > 0 && {
          id: "work",
          label: "Work",
          node: (
            <section aria-label="Tracked work">
              <SectionTitle title="Work" actionLabel="All work" onAction={() => hub.go("work")} />
              <ReorderableList
                group="items:work"
                label="Work items"
                items={homeWork}
                allItems={state.workItems.filter((w) => !isChatSyncWork(w))}
                getId={(w) => String(w.id)}
                getLabel={(w) => w.title}
                newFirst
                renderItem={(w) => (
                  <WorkItemCard
                    work={w}
                    expanded={expandedWorkId === w.id}
                    onToggle={() =>
                      setExpandedWorkId((cur) => (cur === w.id ? null : w.id))
                    }
                  />
                )}
              />
              <p className="mt-2 text-[11px] text-[var(--dim)]">
                Tap a work item to expand it here — details and actions
                without leaving Home. Long-press to reorganise.
              </p>
            </section>
          ),
        },
        {
          id: "counts",
          label: "Counts",
          node: (
            <section aria-label="Counts">
              <ReorderableList
                group="items:home-counts"
                label="Count tiles"
                items={countSections}
                getId={(s) => s.id}
                getLabel={(s) => s.label}
                className="grid grid-cols-4 gap-2"
                renderItem={(s) => {
                  const count = countFor(s.id);
                  const Icon = s.icon;
                  return (
                    <button
                      type="button"
                      aria-label={`Open ${s.label}, ${count} — ${counts[s.id]?.detail ?? ""}`}
                      title={`${s.label}: ${count} (${counts[s.id]?.detail ?? ""})`}
                      className="h-full w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-2 py-3 text-left"
                      onClick={() => hub.go(s.id)}
                    >
                      <Icon size={18} style={{ color: "var(--accent)" }} />
                      <span className="font-display mt-1 block text-xl font-bold text-[var(--text)]">
                        {count}
                      </span>
                      <span className="block text-xs text-[var(--dim)]">{s.label}</span>
                      <span className="block text-[10px] leading-tight text-[var(--dim)]">{counts[s.id]?.detail}</span>
                    </button>
                  );
                }}
              />
            </section>
          ),
        },
        {
          id: "folders",
          label: "Folders",
          node: (
            <section aria-label="Folders" className="lg:hidden">
              <button
                type="button"
                aria-label="Open folders and organise"
                className="flex w-full items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-left"
                onClick={() => hub.go("organise")}
              >
                <Folder size={20} style={{ color: "var(--accent)" }} />
                <span className="flex-1">
                  <span className="font-display block text-[15px] font-semibold text-[var(--text)]">
                    Folders
                  </span>
                  <span className="text-sm text-[var(--dim)]">
                    {state.folders.length === 0
                      ? "None yet — nest spaces, chats, goals, anything."
                      : `${state.folders.length} folder${state.folders.length === 1 ? "" : "s"}, nested your way.`}
                  </span>
                </span>
                <span className="text-sm font-medium text-[var(--accent)]">Organise</span>
              </button>
            </section>
          ),
        },
        pinned.length > 0 && {
          id: "pinned",
          label: "Pinned",
          node: (
            <section aria-label="Pinned">
              <SectionTitle title="Pinned" />
              <TileGrid
                items={nodeTileItems(pinned)}
                view="grid"
                label="Pinned"
                itemLabel={(t) => t.node.title}
                onReorder={(ids) =>
                  tileActions.onReorder(
                    spliceOrder(
                      sortNodes(state.nodes, "manual").map((n) => n.id),
                      ids,
                    ),
                  )
                }
                onResize={(t, w, h) => tileActions.onResizeNode(t.node, w, h)}
                renderTile={(t) => <NodeTile node={t.node} w={t.w} h={t.h} view="grid" />}
              />
            </section>
          ),
        },
        recentChats.length > 0 && {
          id: "recent-chats",
          label: "Recent threads",
          node: (
            <section aria-label="Recent threads">
              <SectionTitle title="Recent threads" actionLabel="Threads" onAction={() => hub.go("chat")} />
              <NodeRows nodes={recentChats} group="items:home-recent-chats" label="Recent threads" newFirst pinBlock />
            </section>
          ),
        },
        goals.length > 0 && {
          id: "goals",
          label: "Goals",
          node: (
            <section aria-label="Active goals">
              <SectionTitle title="Goals" actionLabel="All goals" onAction={() => hub.go("goals")} />
              <NodeRows nodes={goals} group="items:home-goals" label="Goals" newFirst />
            </section>
          ),
        },
        feed.length > 0 && {
          id: "feed",
          label: "Latest feed",
          node: (
            <section aria-label="Latest feed">
              <SectionTitle title="Latest feed" actionLabel="Open feed" onAction={() => hub.go("feed")} />
              <ReorderableList
                group="items:home-feed"
                label="Latest feed items"
                items={feed}
                allItems={state.feedItems.filter((f) => f.state === "new")}
                getId={(f) => String(f.id)}
                getLabel={(f) => f.title}
                newFirst
                renderItem={(f) => <FeedRow itemId={f.id} />}
              />
            </section>
          ),
        },
      ]}
    />
  );
}

function SectionTitle({
  title,
  actionLabel,
  onAction,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="mb-2 flex items-center justify-between">
      <h2 className="font-display text-base font-bold text-[var(--text)]">{title}</h2>
      {actionLabel && onAction && (
        <button
          type="button"
          aria-label={actionLabel}
          className="text-sm font-medium text-[var(--accent)]"
          onClick={onAction}
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

// ------------------------------------------------------- generic kind list

// Canonical status vocabulary per kind. The filter row only renders
// statuses actually present (plus any unlisted real status), so a
// filter can never be dead — ideas really are built/dismissed/liked,
// goals completed, library synced/snapshot (2026-12-28 review).
const STATUS_FILTERS: Partial<Record<Kind, string[]>> = {
  idea: ["liked", "spark", "developing", "built-awaiting-moto-check", "build_failed", "built", "promoted", "parked", "dismissed", "done"],
  goal: ["active", "paused", "completed", "done"],
  connector: ["connected", "not-connected", "unknown"],
  space: ["active", "parked", "retired", "missing"],
  library: ["synced", "snapshot", "saved", "reading", "done"],
};
const STATUS_LABEL: Record<string, string> = {
  unknown: "not checked",
  build_failed: "build failed",
  "built-awaiting-moto-check": "built · moto check owed",
  "not-connected": "not connected",
};

function ConnectorOperationsPanel() {
  const hub = useHub();
  const queryClient = useQueryClient();
  const [evidence, setEvidence] = useState<Record<number, string>>({});
  const operations = useQuery({
    queryKey: ["connector-operations"],
    queryFn: () => gatedFetch("connector-operations", 10000, () => api.listConnectorOperations({ limit: 30 })),
    staleTime: 5000,
    refetchInterval: 15000,
  });
  const refresh = () => invalidateGated(queryClient, "connector-operations", ["connector-operations"]);
  const approve = useMutation({
    mutationFn: (args: { id: number; approvalDigest: string }) => api.approveConnectorOperation(args),
    onSuccess: () => { hub.notice("Operation approved for the exact reviewed payload."); void refresh(); },
    onError: (error) => hub.notice(error instanceof Error ? error.message : "Approval failed."),
  });
  const reject = useMutation({
    mutationFn: (id: number) => api.rejectConnectorOperation({ id, reason: "Rejected by owner in the connector review panel." }),
    onSuccess: () => { hub.notice("Connector operation rejected."); void refresh(); },
    onError: (error) => hub.notice(error instanceof Error ? error.message : "Rejection failed."),
  });
  const verify = useMutation({
    mutationFn: (args: { id: number; evidence: string }) => api.verifyConnectorOperation({
      id: args.id,
      observedAt: new Date().toISOString(),
      evidence: args.evidence,
    }),
    onSuccess: () => { hub.notice("Outcome marked verified with timestamped owner evidence."); void refresh(); },
    onError: (error) => hub.notice(error instanceof Error ? error.message : "Verification failed."),
  });

  return (
    <section aria-label="Connector operation approvals" className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-bold text-[var(--text)]">Outbound operation review</h3>
          <p className="text-xs text-[var(--dim)]">Exact-payload approval. Provider success stays unverified until you record evidence.</p>
        </div>
        <button type="button" className={ghostBtn} onClick={() => { forceGatedFetch("connector-operations"); void operations.refetch(); }} disabled={operations.isFetching}>
          {operations.isFetching ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      {operations.isPending ? (
        <p className="text-xs text-[var(--dim)]">Loading operation proposals…</p>
      ) : operations.isError ? (
        <p role="alert" className="text-xs text-red-400">Could not load operation proposals: {operations.error instanceof Error ? operations.error.message : "unknown error"}</p>
      ) : !operations.data ? (
        <p className="text-xs text-[var(--dim)]">No operation data returned.</p>
      ) : operations.data.operations.length === 0 ? (
        <p className="text-xs text-[var(--dim)]">No connector operations have been proposed yet. This queue only fills when your agent prepares an exact-payload operation for approval (prepareConnectorOperation) — empty here means nothing is awaiting approval, not that connectors are broken. Connector status itself is in the list above.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {operations.data.operations.map((operation) => (
            <article key={operation.id} className="rounded-lg border border-[var(--border)] p-3">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-sm text-[var(--text)]">{operation.connectorKey} · {operation.operation}</strong>
                <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] uppercase text-[var(--dim)]">{operation.status.replaceAll("_", " ")}</span>
                <span className="ml-auto text-[10px] uppercase text-[var(--dim)]">Risk: {operation.risk}</span>
              </div>
              <p className="mt-1 break-all text-xs text-[var(--dim)]">
                Account: {operation.accountRef} · Destination: {operation.destination} · Scope: {operation.permissionScope} · Expires: {timeAgo(operation.expiresAt)}
              </p>
              <p className="mt-1 text-[10px] text-[var(--dim)]">Attempts: {operation.attempts}/{operation.maxAttempts}{operation.nextAttemptAt ? ` · next retry ${timeAgo(operation.nextAttemptAt)}` : ""}</p>
              <details open className="mt-2">
                <summary className="cursor-pointer text-xs font-semibold text-[var(--text)]">Review exact payload</summary>
                <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-md bg-[var(--bg)] p-2 text-[11px] text-[var(--text)]">{JSON.stringify(operation.payload, null, 2)}</pre>
              </details>
              <p className="mt-2 break-all font-mono text-[10px] text-[var(--dim)]">Payload SHA-256: {operation.payloadSha256}<br />Approval digest: {operation.approvalDigest}</p>
              {(operation.status === "prepared" || operation.status === "approved") && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {operation.status === "prepared" && (
                    <button type="button" className={primaryBtn} disabled={approve.isPending || reject.isPending} onClick={() => approve.mutate({ id: operation.id, approvalDigest: operation.approvalDigest })}>
                      Approve exact payload
                    </button>
                  )}
                  <button type="button" className={ghostBtn} disabled={approve.isPending || reject.isPending} onClick={() => reject.mutate(operation.id)}>
                    {operation.status === "approved" ? "Revoke before execution" : "Reject"}
                  </button>
                </div>
              )}
              {operation.status === "approved" && <p className="mt-2 text-xs text-[var(--dim)]">Approved. Waiting for an authorized provider adapter to claim it.</p>}
              {operation.status === "processing" && <p className="mt-2 text-xs text-[var(--dim)]">Adapter execution is in progress. A timeout is not proof of failure.</p>}
              {operation.status === "verification_pending" && (
                <div className="mt-3 flex flex-col gap-2">
                  <p className="text-xs text-amber-400">Provider reported success. This is not yet verified. Executor: {operation.executorIdentity || "unknown"} · dispatched {operation.dispatchedAt ? timeAgo(operation.dispatchedAt) : "timestamp unavailable"}.</p>
                  <textarea
                    {...FIELDS.verifyConnectorOperation.evidence}
                    aria-label={`Verification evidence for operation ${operation.id}`}
                    value={evidence[operation.id] ?? ""}
                    onChange={(event) => setEvidence((current) => ({ ...current, [operation.id]: event.target.value }))}
                    placeholder="Record the independent observation, provider receipt or destination state (at least 20 characters)."
                    rows={3}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2 text-sm text-[var(--text)]"
                  />
                  <button
                    type="button"
                    className={primaryBtn}
                    disabled={verify.isPending || (evidence[operation.id] ?? "").trim().length < 20}
                    onClick={() => verify.mutate({ id: operation.id, evidence: (evidence[operation.id] ?? "").trim() })}
                  >
                    Verify observed outcome
                  </button>
                </div>
              )}
              {(operation.status === "failed" || operation.status === "outcome_unknown" || operation.status === "rejected" || operation.status === "cancelled") && operation.outcomeEvidence && (
                <p className="mt-2 text-xs text-[var(--dim)]">{operation.outcomeEvidence}</p>
              )}
              {operation.receipt && Object.keys(operation.receipt).length > 0 && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-xs text-[var(--dim)]">Provider receipt</summary>
                  <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words text-[10px] text-[var(--dim)]">{JSON.stringify(operation.receipt, null, 2)}</pre>
                </details>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export function KindSection({ kind }: { kind: Kind }) {
  const hub = useHub();
  const [filter, setFilter] = useState("");
  const [status, setStatus] = useState("");
  const [archiveFilter, setArchiveFilter] = useState<"active" | "archived" | "all">("active");
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [moveTarget, setMoveTarget] = useState<number | null>(null);
  const [view, setView] = useViewMode(kind, kind === "goal" ? "list" : "grid");
  const [sort, setSort] = useState<SortMode>("manual");
  const tileActions = useNodeTileActions();

  const all = hub.state.nodes.filter((n) => n.kind === kind);
  // Completed goals and missing/deleted spaces are records, not
  // active items: the Active view excludes them, their status chip
  // (with count) is the way to see them.
  const isRecordOnly = (n: Node) =>
    (kind === "goal" && (n.status === "completed" || n.status === "done")) ||
    (kind === "space" && n.status === "missing");
  const presentStatuses = [
    ...(STATUS_FILTERS[kind] ?? []).filter((st) =>
      all.some((n) => n.status === st),
    ),
    ...[...new Set(all.map((n) => n.status))].filter(
      (st) => st && !(STATUS_FILTERS[kind] ?? []).includes(st),
    ),
  ];
  const visible = sortNodes(
    all.filter(
      (n) =>
        (status !== ""
          ? n.status === status &&
            (isRecordOnly(n) || archiveFilter === "all" || !n.archived)
          : archiveFilter === "all" ||
            (archiveFilter === "archived"
              ? n.archived
              : !n.archived && !isRecordOnly(n))) &&
        (nodeDisplayTitle(n) + " " + n.title + " " + n.body + " " + (n.externalKey ?? ""))
          .toLowerCase()
          .includes(filter.trim().toLowerCase()),
    ),
    sort,
  );
  const archivedCount = all.filter((n) => n.archived).length;

  const bulk = useMutation({
    mutationFn: () => api.bulkFile({ ids: [...selected], folderId: moveTarget }),
    onSuccess: (r) => {
      hub.notice(`Filed ${r.moved} item${r.moved === 1 ? "" : "s"} into ${folderPath(hub.state.folders, moveTarget)}.`);
      setSelected(new Set());
      setSelecting(false);
      hub.refresh();
    },
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Move failed."),
  });

  const emptyCopy: Partial<Record<Kind, { title: string; body: string; cta: string }>> = {
    idea: {
      title: "No ideas captured",
      body: "Capture sparks here, develop them, promote them to goals, or hand one to your agent to build.",
      cta: "Capture an idea",
    },
    goal: {
      title: "No goals yet",
      body: "Add a goal with milestones and progress, or sync from Muse to pull your tracked goals in.",
      cta: "Add a goal",
    },
    library: {
      title: "Library is empty",
      body: "Save links and notes here, file feed items into it, or sync your Muse library in.",
      cta: "Add to library",
    },
    space: {
      title: "No spaces",
      body: "Sync from Muse to inventory your spaces.",
      cta: "Add a space entry",
    },
    connector: {
      title: "No connectors",
      body: "Sync from Muse to check connector status.",
      cta: "Add a connector",
    },
  };
  const empty = emptyCopy[kind];

  const archiveOptions = [
    ["active", "Active"],
    ["archived", `Archived (${archivedCount})`],
    ["all", "All incl. archived"],
  ] as const;

  return (
    <ReorderableModules
      group={`modules:kind-${kind}`}
      label={KIND_META[kind].plural}
      className="flex flex-col gap-3"
      modules={[
        {
          id: "toolbar",
          label: "Toolbar",
          node: (
            <ReorderableList
              group={`items:kind-${kind}-toolbar`}
              label={`${KIND_META[kind].plural} toolbar`}
              items={["search", "view", "select", "add"]}
              getId={(id) => id}
              getLabel={(id) => id}
              className="flex flex-wrap items-center gap-2"
              itemClassName="shrink-0"
              moveButtons={false}
              renderItem={(id) =>
                id === "search" ? (
                  <input
                    aria-label={`Search ${KIND_META[kind].plural}`}
                    placeholder={`Search ${KIND_META[kind].plural.toLowerCase()}…`}
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    className="h-10 w-[min(16rem,70vw)] rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                ) : id === "view" ? (
                  <ViewToggle view={view} onChange={setView} label={KIND_META[kind].plural} />
                ) : id === "select" ? (
                  <button
                    type="button"
                    aria-label={selecting ? "Cancel selecting" : `Select ${KIND_META[kind].plural} to file`}
                    className={ghostBtn}
                    onClick={() => {
                      setSelecting((v) => !v);
                      setSelected(new Set());
                    }}
                  >
                    {selecting ? "Cancel" : "Select"}
                  </button>
                ) : (
                  <button
                    type="button"
                    aria-label={`Add ${KIND_META[kind].label}`}
                    className="flex h-10 items-center gap-1 rounded-full bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--on-accent)]"
                    onClick={() => hub.createIn(kind)}
                  >
                    <Plus size={16} /> Add
                  </button>
                )
              }
            />
          ),
        },
        {
          id: "filters",
          label: "Filters",
          node: (
            <div className="flex flex-wrap items-center gap-1.5">
              {presentStatuses.length > 0 && (
                <span role="group" aria-label="Filter by status">
                  <ReorderableList
                    group={`items:kind-${kind}-status-filters`}
                    label="Status filters"
                    items={["", ...presentStatuses]}
                    getId={(s) => s || "all"}
                    getLabel={(s) => s || "All"}
                    className="flex flex-wrap gap-1.5"
                    moveButtons={false}
                    renderItem={(s) => (
                      <button
                        type="button"
                        aria-label={s ? `Show ${STATUS_LABEL[s] ?? s} only` : "Show all statuses"}
                        aria-pressed={status === s}
                        className={`rounded-full px-3 py-1 text-xs font-medium ${
                          status === s
                            ? "bg-[var(--accent)] text-[var(--on-accent)]"
                            : "border border-[var(--border)] text-[var(--dim)]"
                        }`}
                        onClick={() => setStatus(s)}
                      >
                        {s === "" ? "All" : (STATUS_LABEL[s] ?? s)}
                        {s !== "" && ` (${all.filter((n) => n.status === s && (isRecordOnly(n) || !n.archived)).length})`}
                      </button>
                    )}
                  />
                </span>
              )}
              <span role="group" aria-label="Filter by archived">
                <ReorderableList
                  group={`items:kind-${kind}-archive-filters`}
                  label="Archive filters"
                  items={[...archiveOptions]}
                  getId={([value]) => value}
                  getLabel={([, label]) => label}
                  className="flex flex-wrap gap-1.5"
                  moveButtons={false}
                  renderItem={([value, label]) => (
                    <button
                      type="button"
                      aria-label={`Show ${label.toLowerCase()} ${KIND_META[kind].plural.toLowerCase()}`}
                      aria-pressed={archiveFilter === value}
                      className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ${
                        archiveFilter === value
                          ? "bg-[var(--text)] text-[var(--bg)]"
                          : "border border-[var(--border)] text-[var(--dim)]"
                      }`}
                      onClick={() => setArchiveFilter(value)}
                    >
                      {value === "archived" && <Archive size={11} />}
                      {label}
                    </button>
                  )}
                />
              </span>
              <label className="ml-auto flex items-center gap-1.5 text-xs text-[var(--dim)]">
                Sort
                <select
                  aria-label={`Sort ${KIND_META[kind].plural}`}
                  value={sort}
                  onChange={(e) => setSort(e.target.value as SortMode)}
                  className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--text)]"
                >
                  <option value="manual">Manual (long-press)</option>
                  <option value="recent">Recent</option>
                  <option value="az">A–Z</option>
                  <option value="status">Status</option>
                </select>
              </label>
            </div>
          ),
        },
        kind === "space" && {
          id: "space-note",
          label: "Spaces note",
          node: (
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--dim)]">
          <span>
            Tap a tile to expand its details, then Open (Muse surfaces the space in your main chat; tile shows pending → surfaced). Long-press a tile to drag it, then grab the resize handle at its bottom-right corner and drag to resize. ⓘ details, ⚙ edits.
            {all.some((n) => n.status === "missing")
              ? ` ${all.filter((n) => n.status === "missing").length} missing/deleted space record(s) are excluded from the active count — tap the missing status chip to see them.`
              : ""}{" "}
            Thumbnails/icons are bundled from the spaces (fetched 23 Dec); there is no live fetch from inside this Space.
          </span>
        </div>
          ),
        },
        selecting && {
          id: "selecting",
          label: "File selected",
          node: (
        <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
          <p className="mb-2 text-sm text-[var(--dim)]">
            {selected.size} selected — file them into:
          </p>
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <FolderPicker label="Folder for selected items" value={moveTarget} onChange={setMoveTarget} />
            </div>
            <button
              type="button"
              aria-label="File selected items into chosen folder"
              className={primaryBtn}
              disabled={selected.size === 0 || bulk.isPending}
              onClick={() => bulk.mutate()}
            >
              File {selected.size || ""}
            </button>
          </div>
        </div>
          ),
        },
        {
          id: "content",
          label: KIND_META[kind].plural,
          node: visible.length === 0 && empty ? (
        <EmptyState
          title={
            archiveFilter === "archived"
              ? `No archived ${KIND_META[kind].plural.toLowerCase()}`
              : filter || status
                ? "Nothing matches"
                : empty.title
          }
          body={
            archiveFilter === "archived"
              ? "Archived items land here — dimmed, badged, never deleted. Unarchive from the ⚙ edit sheet."
              : filter || status
                ? "Try a different search or status."
                : empty.body
          }
          actionLabel={filter || status || archiveFilter === "archived" ? undefined : empty.cta}
          onAction={filter || status || archiveFilter === "archived" ? undefined : () => hub.createIn(kind)}
        />
      ) : selecting ? (
        <ReorderableList
          group={`items:kind-${kind}-selecting`}
          label={`Select ${KIND_META[kind].plural}`}
          items={visible}
          allItems={all}
          getId={(node) => String(node.id)}
          getLabel={(node) => nodeDisplayTitle(node)}
          renderItem={(node) => (
            <label
              className="flex cursor-pointer items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-3"
            >
              <input
                type="checkbox"
                aria-label={`Select ${nodeDisplayTitle(node)}`}
                checked={selected.has(node.id)}
                onChange={(e) =>
                  setSelected((prev) => {
                    const next = new Set(prev);
                    if (e.target.checked) next.add(node.id);
                    else next.delete(node.id);
                    return next;
                  })
                }
                className="h-5 w-5 shrink-0"
              />
              <span className="min-w-0">
                <span className="font-display block truncate text-[15px] font-semibold text-[var(--text)]">
                  {nodeDisplayTitle(node)}
                </span>
                <span className="font-mono2 text-[11px] text-[var(--dim)]">
                  {folderPath(hub.state.folders, node.folderId)}
                </span>
              </span>
            </label>
          )}
        />
      ) : (
        <TileGrid
          items={nodeTileItems(visible)}
          view={view}
          label={KIND_META[kind].plural}
          itemLabel={(t) => t.node.title}
          onReorder={(ids) => {
            setSort("manual");
            tileActions.onReorder(
              spliceOrder(sortNodes(all, "manual").map((n) => n.id), ids),
            );
          }}
          onResize={(t, w, h) => tileActions.onResizeNode(t.node, w, h)}
          renderTile={(t) => <NodeTile node={t.node} w={t.w} h={t.h} view={view} />}
        />
      ),
        },
        kind === "connector" && {
          id: "connector-operations",
          label: "Outbound operation review",
          node: <ConnectorOperationsPanel />,
        },
        kind === "connector" && {
          id: "connector-note",
          label: "Connector status note",
          node: (
        <p className="text-xs text-[var(--dim)]">
          Status as of {hub.state.sync.catalogAsOf} unless synced since — Open asks your
          agent to verify a connector live, ⚙ corrects it by hand.
        </p>
          ),
        },
      ]}
    />
  );
}

// ---------------------------------------------------------------- Feed

const TOPIC_SUGGESTIONS = [
  "Artificial life simulation research",
  "Particle life simulations",
  "Brisbane news",
  "ALife conference 2027",
];

export function FeedSection() {
  const hub = useHub();
  const topics = hub.state.nodes.filter((n) => n.kind === "feed_topic" && !n.archived);
  const [topicFilter, setTopicFilter] = useState<number | null>(null);
  const [showDismissed, setShowDismissed] = useState(false);
  const [topicView, setTopicView] = useViewMode("feed-topics", "grid");
  const [itemView, setItemView] = useViewMode("feed-items", "list");
  const [itemSort, setItemSort] = useState<"manual" | "recent" | "source" | "az">("recent");
  const [sheet, setSheet] = useState<{ id: number; mode: "info" | "edit" } | null>(null);
  const tileActions = useNodeTileActions();

  const refreshAll = useMutation({
    mutationFn: () => api.refreshFeed({}),
    onSuccess: (r) => {
      hub.notice(
        r.topics === 0
          ? "Add a topic first, then refresh."
          : `Feed refreshed: ${r.added} new item${r.added === 1 ? "" : "s"} across ${r.topics} topic${r.topics === 1 ? "" : "s"}.${r.errors.length ? ` Errors: ${r.errors.join("; ")}` : ""}`,
      );
      hub.refresh();
    },
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Feed refresh failed."),
  });
  const addSuggestion = useMutation({
    mutationFn: (title: string) =>
      api.createNode({ kind: "feed_topic", title, body: title, status: "", url: "", folderId: null, metaJson: "{}" }),
    onSuccess: (_r, title) => {
      hub.notice(`Topic added: ${title}. Open it and hit Refresh to pull items.`);
      hub.refresh();
    },
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Couldn't add topic."),
  });
  const reorderFeed = useMutation({
    mutationFn: (ids: number[]) => api.reorderFeed({ ids }),
    onSuccess: hub.refresh,
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Reorder failed."),
  });
  const resizeFeed = useMutation({
    mutationFn: (args: { id: number; tileW: number; tileH: number }) =>
      api.setFeedItemTile(args),
    onSuccess: hub.refresh,
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Resize failed."),
  });

  const items = hub.state.feedItems
    .filter(
      (f) =>
        (topicFilter === null || f.topicId === topicFilter) &&
        (showDismissed ? f.state === "dismissed" : f.state !== "dismissed"),
    )
    .sort((a, b) => {
      if (itemSort === "az") return a.title.localeCompare(b.title);
      if (itemSort === "source")
        return a.source.localeCompare(b.source) || b.fetchedAt.localeCompare(a.fetchedAt);
      if (itemSort === "manual" && (a.sort > 0 || b.sort > 0))
        return (a.sort || 1e9) - (b.sort || 1e9);
      return b.fetchedAt.localeCompare(a.fetchedAt);
    });

  return (
    <>
    <ReorderableModules
      group="modules:feed"
      label="Feed"
      modules={[
        {
          id: "topics",
          label: "Topics",
          node: (
      <section aria-label="Feed topics">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-[var(--text)]">Topics</h2>
          <ReorderableList
            group="items:feed-topic-controls"
            label="Feed topic controls"
            items={["view", "refresh", "add"]}
            getId={(id) => id}
            getLabel={(id) => id}
            className="flex items-center gap-2"
            moveButtons={false}
            renderItem={(id) =>
              id === "view" ? (
                <ViewToggle view={topicView} onChange={setTopicView} label="Feed topics" />
              ) : id === "refresh" ? (
            <button
              type="button"
              aria-label="Refresh all feed topics"
              className={ghostBtn}
              disabled={refreshAll.isPending || topics.length === 0}
              onClick={() => refreshAll.mutate()}
            >
              <span className="flex items-center gap-1.5">
                <RefreshCw size={14} /> {refreshAll.isPending ? "Refreshing…" : "Refresh all"}
              </span>
            </button>
              ) : (
            <button
              type="button"
              aria-label="Add feed topic"
              className="flex h-10 items-center gap-1 rounded-full bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--on-accent)]"
              onClick={() => hub.createIn("feed_topic")}
            >
              <Plus size={16} /> Topic
            </button>
              )
            }
          />
        </div>
        {hub.state.feedItems.length > 0 && (() => {
          const newest = hub.state.feedItems.reduce(
            (a, f) => (f.fetchedAt > a ? f.fetchedAt : a),
            "",
          );
          const stale = Date.now() - Date.parse(newest) > 30 * 60 * 60 * 1000;
          return (
            <p className="mb-2 text-xs" style={{ color: stale ? "var(--danger)" : "var(--dim)" }}>
              {stale ? "⚠ " : ""}Feed last fetched {timeAgo(newest)}
              {stale ? " — over 30h old; Refresh all pulls live results (daily auto-refresh may have missed)." : " · daily auto-refresh + Refresh all."}{" "}
              Item dates show published date when the source gives one, else fetch time.
            </p>
          );
        })()}
        {topics.length === 0 ? (
          <div>
            <EmptyState
              title="No feed topics"
              body="Topics pull live web results into your feed. Add your own, or start from a suggestion:"
            />
            <div className="mt-3">
              <ReorderableList
                group="items:feed-topic-suggestions"
                label="Suggested topics"
                items={TOPIC_SUGGESTIONS}
                getId={(s) => s}
                getLabel={(s) => s}
                className="flex flex-wrap gap-2"
                moveButtons={false}
                renderItem={(s) => (
                  <button
                    type="button"
                    aria-label={`Add suggested topic ${s}`}
                    className={ghostBtn}
                    disabled={addSuggestion.isPending}
                    onClick={() => addSuggestion.mutate(s)}
                  >
                    + {s}
                  </button>
                )}
              />
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <div role="group" aria-label="Filter feed by topic">
              <ReorderableList
                group="items:feed-topic-filters"
                label="Topic filters"
                items={[
                  { id: null as number | null, title: "All topics" },
                  ...topics.map((t) => ({ id: t.id as number | null, title: t.title })),
                ]}
                getId={(t) => String(t.id ?? "all")}
                getLabel={(t) => t.title}
                className="flex flex-wrap gap-1.5"
                moveButtons={false}
                renderItem={(t) => (
                  <button
                    type="button"
                    aria-label={t.id === null ? "Show all topics" : `Show only ${t.title}`}
                    aria-pressed={topicFilter === t.id}
                    className={`rounded-full px-3 py-1 text-xs font-medium ${topicFilter === t.id ? "bg-[var(--accent)] text-[var(--on-accent)]" : "border border-[var(--border)] text-[var(--dim)]"}`}
                    onClick={() => setTopicFilter(t.id)}
                  >
                    {t.title}
                    {t.id !== null &&
                      ` (${hub.state.feedItems.filter((f) => f.topicId === t.id && f.state === "new").length} new)`}
                  </button>
                )}
              />
            </div>
            <TileGrid
              items={nodeTileItems(sortNodes(topics, "manual"))}
              view={topicView}
              label="Feed topics"
              itemLabel={(t) => t.node.title}
              onReorder={(ids) =>
                tileActions.onReorder(
                  spliceOrder(
                    sortNodes(hub.state.nodes.filter((n) => n.kind === "feed_topic"), "manual").map((n) => n.id),
                    ids,
                  ),
                )
              }
              onResize={(t, w, h) => tileActions.onResizeNode(t.node, w, h)}
              renderTile={(t) => <NodeTile node={t.node} w={t.w} h={t.h} view={topicView} />}
            />
            <p className="text-xs text-[var(--dim)]">
              ⓘ shows a topic's query and last refresh (Refresh lives there), ⚙ edits it.
              Long-press a tile to drag it; drag its bottom-right handle to resize.
            </p>
          </div>
        )}
      </section>
          ),
        },
        {
          id: "items",
          label: "Feed items",
          node: (
      <section aria-label="Feed items">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 className="font-display text-base font-bold text-[var(--text)]">
            {showDismissed ? "Dismissed" : "Latest"} ({items.length})
          </h2>
          <span className="ml-auto">
            <ReorderableList
              group="items:feed-item-controls"
              label="Feed item controls"
              items={["sort", "view"]}
              getId={(id) => id}
              getLabel={(id) => id}
              className="flex items-center gap-2"
              moveButtons={false}
              renderItem={(id) =>
                id === "sort" ? (
            <label className="flex items-center gap-1.5 text-xs text-[var(--dim)]">
              Sort
              <select
                aria-label="Sort feed items"
                value={itemSort}
                onChange={(e) => setItemSort(e.target.value as typeof itemSort)}
                className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--text)]"
              >
                <option value="recent">Recent</option>
                <option value="manual">Manual (long-press)</option>
                <option value="source">Source</option>
                <option value="az">A–Z</option>
              </select>
            </label>
                ) : (
                  <ViewToggle view={itemView} onChange={setItemView} label="Feed items" />
                )
              }
            />
          </span>
        </div>
        {items.length === 0 ? (
          <EmptyState
            title={showDismissed ? "Nothing dismissed" : "No feed items yet"}
            body={
              topics.length === 0
                ? "Add a topic above, then refresh."
                : "Hit Refresh all to pull live results for your topics."
            }
          />
        ) : (
          <TileGrid
            items={items.map((item) => ({ id: item.id, w: item.tileW, h: item.tileH, item }))}
            view={itemView}
            label="Feed items"
            itemLabel={(t) => t.item.title}
            onReorder={(ids) => {
              setItemSort("manual");
              reorderFeed.mutate(ids);
            }}
            onResize={(t, w, h) => resizeFeed.mutate({ id: t.id, tileW: w, tileH: h })}
            renderTile={(t) => (
              <FeedTile
                item={t.item}
                w={t.w}
                h={t.h}
                view={itemView}
                onInfo={() => setSheet({ id: t.id, mode: "info" })}
                onEdit={() => setSheet({ id: t.id, mode: "edit" })}
              />
            )}
          />
        )}
        <button
          type="button"
          className={`${ghostBtn} mt-3`}
          aria-label={showDismissed ? "Show latest feed" : "Show dismissed feed items"}
          onClick={() => setShowDismissed((v) => !v)}
        >
          {showDismissed ? "Back to latest" : "Show dismissed"}
        </button>
      </section>
          ),
        },
      ]}
    />

      {sheet && (
        <FeedItemSheet
          itemId={sheet.id}
          mode={sheet.mode}
          onClose={() => setSheet(null)}
        />
      )}
    </>
  );
}

function FeedTile({
  item,
  w,
  h,
  view,
  onInfo,
  onEdit,
}: {
  item: FeedItem;
  w: number;
  h: number;
  view: "grid" | "list";
  onInfo: () => void;
  onEdit: () => void;
}) {
  const hub = useHub();
  const topic = hub.state.nodes.find((n) => n.id === item.topicId);
  const btn =
    "flex h-8 w-8 items-center justify-center rounded-full bg-[var(--raised)]/90 text-[var(--text)] shadow-sm";
  const buttons = (
    <span className="flex shrink-0 items-center gap-1">
      <button type="button" aria-label={`Details for ${item.title}`} className={btn} onClick={onInfo}>
        <Info size={14} />
      </button>
      <button type="button" aria-label={`Manage ${item.title}`} className={btn} onClick={onEdit}>
        <Settings size={14} />
      </button>
    </span>
  );
  const meta = (
    <span className="font-mono2 flex flex-wrap gap-x-2.5 text-[11px] text-[var(--dim)]">
      {item.source && <span>{item.source}</span>}
      {topic && <span>{topic.title}</span>}
      <span>{item.publishedAt ?? timeAgo(item.fetchedAt)}</span>
      {item.state === "saved" && <span style={{ color: "var(--teal)" }}>in library</span>}
      {item.state === "dismissed" && <span>dismissed</span>}
    </span>
  );
  if (view === "list") {
    return (
      <article className="flex h-full items-start gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-3">
        <div className="min-w-0 flex-1">
          <button
            type="button"
            aria-label={`Details for ${item.title}`}
            className="text-left"
            onClick={onInfo}
          >
            <span className="font-display text-[15px] font-semibold leading-snug text-[var(--text)]">
              {item.title}
            </span>
          </button>
          {item.snippet && (
            <p className={`mt-1 text-sm text-[var(--dim)] ${h >= 2 ? "line-clamp-5" : "line-clamp-2"}`}>
              {cleanSnippet(item.snippet)}
            </p>
          )}
          <p className="mt-1.5">{meta}</p>
        </div>
        {buttons}
      </article>
    );
  }
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-2.5">
      <button
        type="button"
        aria-label={`Details for ${item.title}`}
        className="min-h-0 flex-1 overflow-hidden text-left"
        onClick={onInfo}
      >
        <span className={`font-display line-clamp-3 font-semibold leading-tight text-[var(--text)] ${w >= 2 ? "text-[15px]" : "text-[13px]"}`}>
          {item.title}
        </span>
        {item.snippet && (w >= 2 || h >= 2) && (
          <span className={`mt-1 block text-xs text-[var(--dim)] ${h >= 2 ? "line-clamp-6" : "line-clamp-3"}`}>
            {cleanSnippet(item.snippet)}
          </span>
        )}
      </button>
      <div className="mt-1.5 flex shrink-0 items-end justify-between gap-1.5">
        <span className="min-w-0 truncate">{meta}</span>
        {buttons}
      </div>
    </article>
  );
}

function FeedItemSheet({
  itemId,
  mode,
  onClose,
}: {
  itemId: number;
  mode: "info" | "edit";
  onClose: () => void;
}) {
  const hub = useHub();
  const item = hub.state.feedItems.find((f) => f.id === itemId);
  const setState = useMutation({
    mutationFn: (state: "new" | "saved" | "dismissed") =>
      api.setFeedItemState({ id: itemId, state }),
    onSuccess: hub.refresh,
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Couldn't update item."),
  });
  const save = useMutation({
    mutationFn: () => api.saveFeedToLibrary({ id: itemId, folderId: null }),
    onSuccess: () => {
      hub.notice("Saved to Library.");
      hub.refresh();
    },
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Couldn't save item."),
  });
  if (!item) return null;
  const topic = hub.state.nodes.find((n) => n.id === item.topicId);
  return (
    <Sheet title={mode === "info" ? "Feed item" : "Manage feed item"} onClose={onClose}>
      <ReorderableModules
        group="modules:feed-sheet"
        label="Feed item"
        className="flex flex-col gap-3"
        modules={[
          {
            id: "title",
            label: "Title",
            node: (
        <h3 className="font-display text-lg font-bold leading-snug text-[var(--text)]">
          {item.title}
        </h3>
            ),
          },
          {
            id: "chips",
            label: "Feed item facts",
            node: (
              <ReorderableList
                group="items:feed-sheet-chips"
                label="Feed item facts"
                items={[
                  ...(item.source ? [item.source] : []),
                  ...(topic ? [topic.title] : []),
                  item.publishedAt ?? `fetched ${timeAgo(item.fetchedAt)}`,
                  item.state,
                ]}
                getId={(chip) => chip}
                getLabel={(chip) => chip}
                className="flex flex-wrap gap-1.5"
                moveButtons={false}
                renderItem={(chip) => <Chip>{chip}</Chip>}
              />
            ),
          },
          item.snippet && {
            id: "snippet",
            label: "Snippet",
            node: <p className="text-sm leading-relaxed text-[var(--dim)]">{cleanSnippet(item.snippet)}</p>,
          },
          item.url && {
            id: "url",
            label: "Link",
            node: (
          <a
            href={item.url}
            target="_blank"
            rel="noreferrer"
            aria-label={`Open article ${item.title}`}
            className="break-all text-sm font-medium text-[var(--accent)]"
          >
            {item.url}
          </a>
            ),
          },
          {
            id: "actions",
            label: "Feed item actions",
            node: (
              <ReorderableList
                group="items:feed-sheet-actions"
                label="Feed item actions"
                items={[
                  ...(item.url ? ["open"] : []),
                  "save",
                  "state",
                ]}
                allItems={["open", "save", "state"]}
                getId={(id) => id}
                getLabel={(id) => id}
                className="flex flex-wrap gap-2"
                moveButtons={false}
                renderItem={(id) =>
                  id === "open" ? (
            <button
              type="button"
              aria-label={`Open article ${item.title}`}
              className={primaryBtn}
              onClick={() => window.open(item.url, "_blank", "noopener")}
            >
              <span className="flex items-center gap-1.5">
                Open article
                <ExternalLink size={13} />
              </span>
            </button>
                  ) : id === "save" ? (
          <button
            type="button"
            aria-label={`Save "${item.title}" to Library`}
            className={ghostBtn}
            disabled={save.isPending || item.state === "saved"}
            onClick={() => save.mutate()}
          >
            <span className="flex items-center gap-1.5">
              <Bookmark size={14} /> {item.state === "saved" ? "In library" : "Save to Library"}
            </span>
          </button>
                  ) : item.state === "dismissed" ? (
            <button
              type="button"
              aria-label={`Restore "${item.title}"`}
              className={ghostBtn}
              onClick={() => setState.mutate("new")}
            >
              <span className="flex items-center gap-1.5">
                <Check size={14} /> Restore
              </span>
            </button>
          ) : (
            <button
              type="button"
              aria-label={`Dismiss "${item.title}"`}
              className={ghostBtn}
              onClick={() => {
                setState.mutate("dismissed");
                onClose();
              }}
            >
              <span className="flex items-center gap-1.5">
                <X size={14} /> Dismiss
              </span>
            </button>
                  )
                }
              />
            ),
          },
          {
            id: "size",
            label: "Tile size",
            node: (
        <p className="text-xs text-[var(--dim)]">
          Tile size {item.tileW}×{item.tileH} — long-press the tile in the feed,
          then grab the resize handle at its bottom-right corner and drag.
        </p>
            ),
          },
        ]}
      />
    </Sheet>
  );
}

/** Feed snippets arrive as raw crawl text ("Last Updated: … # Heading
 *  …"). Display-clean only: drop crawl metadata lines and markdown
 *  markers, collapse whitespace — the stored snippet is untouched. */
function cleanSnippet(snippet: string): string {
  return snippet
    .split("\n")
    .filter(
      (line) =>
        !/^\s*(last updated|last crawl|published|updated)\s*:/i.test(line),
    )
    .join(" ")
    .replace(/#{1,6}\s+/g, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(^|\s)[-*+]\s+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function FeedRow({ itemId }: { itemId: number }) {
  const hub = useHub();
  const item = hub.state.feedItems.find((f) => f.id === itemId);
  const [sheet, setSheet] = useState<"info" | "edit" | null>(null);
  if (!item) return null;
  return (
    <>
      <FeedTile
        item={item}
        w={1}
        h={1}
        view="list"
        onInfo={() => setSheet("info")}
        onEdit={() => setSheet("edit")}
      />
      {sheet && (
        <FeedItemSheet itemId={itemId} mode={sheet} onClose={() => setSheet(null)} />
      )}
    </>
  );
}

// ------------------------------------------------------------- Organise

export function OrganiseSection() {
  const hub = useHub();
  const [view, setView] = useViewMode("organise", "grid");
  const tileActions = useNodeTileActions();
  const folderId = hub.openFolderId;
  const folder = hub.state.folders.find((f) => f.id === folderId) ?? null;
  const subfolders = hub.state.folders
    .filter((f) => f.parentId === folderId)
    .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  const items = hub.state.nodes.filter(
    (n) => !n.archived && n.folderId === folderId && !isAgentCommunicaeChat(n),
  );
  const archivedHere = hub.state.nodes.filter(
    (n) => n.archived && n.folderId === folderId && !isAgentCommunicaeChat(n),
  );

  const crumbs = useMemo(() => {
    const byId = new Map(hub.state.folders.map((f) => [f.id, f]));
    const chain: Array<{ id: number | null; name: string }> = [{ id: null, name: "Unfiled" }];
    const parts: Array<{ id: number; name: string }> = [];
    let cur = folder;
    let guard = 0;
    while (cur && guard < 50) {
      parts.unshift({ id: cur.id, name: cur.name });
      cur = cur.parentId !== null ? (byId.get(cur.parentId) ?? null) : null;
      guard += 1;
    }
    return [...chain, ...parts];
  }, [hub.state.folders, folder]);

  const reorderSubfolders = useMutation({
    mutationFn: (ids: number[]) =>
      api.reorderFolders({ parentId: folderId, ids }),
    onSuccess: hub.refresh,
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Reorder failed."),
  });

  const byKind = useMemo(() => {
    const groups = new Map<Kind, Node[]>();
    for (const n of items) {
      const list = groups.get(n.kind) ?? [];
      list.push(n);
      groups.set(n.kind, list);
    }
    return [...groups.entries()];
  }, [items]);

  return (
    <ReorderableModules
      group="modules:organise"
      label="Folders"
      modules={[
        {
          id: "header",
          label: "Folder header",
          node: (
      <div>
        <nav aria-label="Folder breadcrumb" className="flex flex-wrap items-center gap-1 text-sm">
          {crumbs.map((c, i) => (
            <span key={String(c.id)} className="flex items-center gap-1">
              {i > 0 && <span className="text-[var(--dim)]">/</span>}
              <button
                type="button"
                aria-label={`Go to folder ${c.name}`}
                className={`rounded px-1 py-0.5 font-medium ${
                  i === crumbs.length - 1 ? "text-[var(--text)]" : "text-[var(--accent)]"
                }`}
                onClick={() => hub.go("organise", c.id)}
              >
                {c.name}
              </button>
            </span>
          ))}
        </nav>
        <div className="mt-2">
          <ReorderableList
            group="items:organise-actions"
            label="Folder actions"
            items={["new-folder", ...(folder ? ["edit-folder"] : []), "idea", "chat", "view"]}
            getId={(id) => id}
            getLabel={(id) => id}
            className="flex flex-wrap items-center gap-2"
            moveButtons={false}
            renderItem={(id) =>
              id === "new-folder" ? (
                <button
                  type="button"
                  aria-label={folder ? `New subfolder in ${folder.name}` : "New top-level folder"}
                  className={primaryBtn}
                  onClick={() => hub.createFolderIn(folderId)}
                >
                  <span className="flex items-center gap-1.5">
                    <FolderPlus size={15} /> New folder
                  </span>
                </button>
              ) : id === "edit-folder" && folder ? (
                <button
                  type="button"
                  aria-label={`Edit folder ${folder.name}`}
                  className={ghostBtn}
                  onClick={() => hub.editFolder(folder)}
                >
                  <span className="flex items-center gap-1.5">
                    <Pencil size={14} /> Rename / move / delete
                  </span>
                </button>
              ) : id === "idea" ? (
                <button
                  type="button"
                  aria-label="Add item here"
                  className={ghostBtn}
                  onClick={() => hub.createIn("idea", folderId)}
                >
                  + Idea here
                </button>
              ) : id === "chat" ? (
                <button
                  type="button"
                  aria-label="New thread here"
                  className={ghostBtn}
                  onClick={() => hub.createIn("chat", folderId)}
                >
                  + Chat here
                </button>
              ) : (
                <ViewToggle view={view} onChange={setView} label="Folder contents" />
              )
            }
          />
        </div>
      </div>
          ),
        },
        {
          id: "folder-tree",
          label: "Folder tree",
          node: (
      <section aria-label="Folder tree" className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-2 lg:hidden">
        <FolderTree compact />
      </section>
          ),
        },
        subfolders.length > 0 && {
          id: "subfolders",
          label: "Subfolders",
          node: (
        <section aria-label="Subfolders">
          <SectionTitle title="Subfolders" />
          <ReorderableList
            group={`items:subfolders-${folderId ?? "root"}`}
            label="Subfolders"
            items={subfolders}
            getId={(f) => String(f.id)}
            getLabel={(f) => f.name}
            className="grid grid-cols-2 gap-2 sm:grid-cols-3"
            onCommitOrder={async (ids) => {
              await reorderSubfolders.mutateAsync(ids.map(Number));
            }}
            renderItem={(f) => (
              <button
                type="button"
                aria-label={`Open subfolder ${f.name}`}
                className="h-full w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-3 text-left"
                onClick={() => hub.go("organise", f.id)}
              >
                <Folder size={20} style={{ color: f.color || "var(--accent)" }} />
                <span className="font-display mt-1 block truncate text-sm font-semibold text-[var(--text)]">
                  {f.name}
                </span>
                <span className="font-mono2 text-[11px] text-[var(--dim)]">
                  {hub.state.folders.filter((x) => x.parentId === f.id).length} subfolders ·{" "}
                  {hub.state.nodes.filter((n) => !n.archived && n.folderId === f.id).length} items
                </span>
              </button>
            )}
          />
        </section>
          ),
        },
        items.length === 0 && {
          id: "empty",
          label: "Folder contents",
          node: (
        <EmptyState
          title={folder ? `Nothing filed in ${folder.name} yet` : "Nothing unfiled"}
          body="File anything here — spaces, chats, ideas, goals, connectors, library entries, feed topics. Open an item and pick this folder, or use Select in any list to file in bulk."
        />
          ),
        },
        ...byKind.map(([kind, nodes]) => ({
          id: `kind-${kind}`,
          label: KIND_META[kind].plural,
          node: (
          <section aria-label={KIND_META[kind].plural}>
            <SectionTitle title={`${KIND_META[kind].plural} (${nodes.length})`} />
            <TileGrid
              items={nodeTileItems(sortNodes(nodes, "manual"))}
              view={view}
              label={KIND_META[kind].plural}
              itemLabel={(t) => t.node.title}
              onReorder={(ids) =>
                tileActions.onReorder(
                  spliceOrder(
                    sortNodes(hub.state.nodes.filter((n) => n.kind === kind), "manual").map((n) => n.id),
                    ids,
                  ),
                )
              }
              onResize={(t, w, h) => tileActions.onResizeNode(t.node, w, h)}
              renderTile={(t) => (
                <NodeTile node={t.node} w={t.w} h={t.h} view={view} showFolder={false} />
              )}
            />
          </section>
          ),
        })),
        archivedHere.length > 0 && {
          id: "archived-note",
          label: "Archived note",
          node: (
        <p className="text-xs text-[var(--dim)]">
          {archivedHere.length} archived item{archivedHere.length === 1 ? "" : "s"} also filed
          here — show archived in their section to reach them.{" "}
          <Chip>{folderPath(hub.state.folders, folderId)}</Chip>
        </p>
          ),
        },
      ]}
    />
  );
}

// ------------------------------------------- Muse drawer destinations
//
// The side drawer replicates the Muse app's drawer. Main Chat, Muse
// Network and Channels are views over the same chat nodes
// the hub already syncs — classified by link/peer/channel metadata —
// plus the real actions behind them (main-chat handoff, peer threads,
// two-way sync). Nothing here invents a destination the Space cannot
// actually reach: where Muse keeps the real thing in the app (the
// main chat itself, account settings), the view says so and offers
// the agent-mediated route that does exist.

function useSyncChats() {
  const hub = useHub();
  return useMutation({
    mutationFn: () => api.requestTwoWaySync({}),
    onSuccess: (r) => {
      hub.notice(syncChatsNotice(r));
      hub.refresh();
    },
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Sync failed."),
  });
}

function useRequestSync() {
  const hub = useHub();
  return useMutation({
    mutationFn: () => api.requestSync({}),
    onSuccess: (r) => {
      hub.notice(syncFromMuseNotice(r));
      hub.refresh();
    },
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Sync failed."),
  });
}

/** Node rows as a long-press-reorganisable list (stored layout order;
 *  tile grids keep their own manual sort). Chat lists (chatSort or
 *  pinBlock) always lead with the pinned block — Main Chat first,
 *  then pinned chats in manual order — and the sort/layout order
 *  applies only below it, so resorting never moves pinned chats. */
export function NodeRows({
  nodes,
  group,
  label,
  newFirst = false,
  allNodes,
  chatSort,
  onCurate,
  pinBlock = false,
}: {
  nodes: Node[];
  group: string;
  label: string;
  newFirst?: boolean;
  allNodes?: Node[];
  /** Chat lists only: the shared [ SORT v | A>Z ] choice. Curated
   *  ranks by this list's stored long-press order (new chats first);
   *  the pinned block keeps that manual order in every mode. */
  chatSort?: ChatSort;
  onCurate?: () => void;
  /** Chat list without a sort control (Home recent): pinned block
   *  first, stored layout order below it. */
  pinBlock?: boolean;
}) {
  const hub = useHub();
  const isChatList = chatSort !== undefined || pinBlock;
  const layoutOrdered = orderByLayout(hub, group, nodes, (n) => String(n.id), {
    newFirst,
  });
  const display = chatSort
    ? sortChats(
        nodes,
        chatSort,
        new Map(layoutOrdered.map((n, i) => [n.id, i])),
      )
    : pinBlock
      ? pinBlockOrder(layoutOrdered)
      : nodes;
  const byId = new Map(nodes.map((n) => [String(n.id), n]));
  return (
    <ReorderableList
      group={group}
      label={label}
      items={display}
      allItems={allNodes ?? display}
      getId={(n) => String(n.id)}
      getLabel={(n) => nodeDisplayTitle(n)}
      newFirst={newFirst}
      moveGuard={
        isChatList
          ? (id, dir, ids) => {
              const at = ids.indexOf(id);
              const neighbour = byId.get(ids[at + dir] ?? "");
              const self = byId.get(id);
              return Boolean(
                self && neighbour && chatPinRank(self) === chatPinRank(neighbour),
              );
            }
          : undefined
      }
      onCommitOrder={
        isChatList
          ? async (ids) => {
              // Dragging curates: persist the dropped order (pin block
              // normalised — Main Chat first, pinned relative order
              // kept) as this list's stored order and switch to
              // Curated so it sticks.
              const dragged = pinBlockIds(ids.map(Number), nodes).map(String);
              const full = (allNodes ?? nodes).map((n) => String(n.id));
              const subset = new Set(dragged);
              let i = 0;
              const next = full.map((id) =>
                subset.has(id) ? (dragged[i++] ?? id) : id,
              );
              for (const id of dragged) if (!next.includes(id)) next.push(id);
              await api.setLayoutOrder({ group, ids: next });
              onCurate?.();
              hub.refresh();
            }
          : undefined
      }
      renderItem={(n) => <NodeRow node={n} />}
    />
  );
}

export function NetworkSection() {
  const hub = useHub();
  const [sort, setSort] = useChatSort();
  const [syncInfoOpen, setSyncInfoOpen] = useState(false);
  const syncChats = useSyncChats();

  // Gang ↔ Nyx is agent-only/top-bar-only, not a Network peer entry.
  const peers = hub.state.nodes.filter(
    (n) => n.kind === "chat" && !n.archived && peerOf(n) && !isAgentCommunicaeChat(n),
  );
  const sharedSpaces = hub.state.nodes.filter(
    (n) =>
      n.kind === "space" &&
      !n.archived &&
      metaStr(n, "host") &&
      metaStr(n, "host") !== "Dayne",
  );

  return (
    <ReorderableModules
      group="modules:network"
      label="Muse Network"
      modules={[
        {
          id: "message",
          label: "Muse network",
          node: (
      <section
        aria-label="Muse network"
        className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
      >
        <div className="flex items-center gap-2">
          <Users size={18} style={{ color: "var(--teal)" }} />
          <h2 className="font-display text-base font-bold text-[var(--text)]">
            Your Muse network
          </h2>
        </div>
        <p className="mt-1 text-sm text-[var(--dim)]">
          {peers.length} peer thread{peers.length === 1 ? "" : "s"}
          {sharedSpaces.length > 0
            ? ` · ${sharedSpaces.length} shared space${sharedSpaces.length === 1 ? "" : "s"}`
            : ""}
          {hub.state.sync.pendingOutbound > 0
            ? ` · ${hub.state.sync.pendingOutbound} awaiting delivery`
            : ""}
          .
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-label="New thread — pick its recipients"
            className={primaryBtn}
            onClick={() => hub.createIn("chat")}
          >
            <span className="flex items-center gap-1.5">
              <Plus size={15} /> New thread
            </span>
          </button>
          <button
            type="button"
            aria-label="Sync all linked and peer threads both ways"
            className={ghostBtn}
            disabled={syncChats.isPending}
            onClick={() => syncChats.mutate()}
          >
            <span className="flex items-center gap-1.5">
              <RefreshCw size={14} /> {syncChats.isPending ? "Syncing…" : "Sync threads"}
            </span>
          </button>
          <button
            type="button"
            aria-label={syncInfoOpen ? "Hide sync info" : "Show sync info"}
            aria-expanded={syncInfoOpen}
            title="Sync info"
            className="rounded-full p-1 text-[var(--dim)]"
            onClick={() => setSyncInfoOpen((v) => !v)}
          >
            <HelpCircle size={20} aria-hidden />
          </button>
        </div>
        {syncInfoOpen && (
          <p className="mt-2 border-t border-[var(--border)] pt-2 text-xs text-[var(--dim)]">
            Messaging another Muse is recipient selection now: start a
            thread and pick who it's with (defaults to your last
            selection), or change recipients inside any thread — adding
            someone queues the thread log for them on joining. Messages
            queue here and your agent delivers them over your Muse
            network connection, confirming per message; replies land in
            the thread on sync.
          </p>
        )}
      </section>
          ),
        },
        {
          id: "peers",
          label: "Peer threads",
          node: (
      <section aria-label="Peer threads">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <SectionTitle title={`Peer threads (${peers.length})`} />
          </div>
          <span className="flex items-center gap-2">
            <span className="text-xs text-[var(--dim)]">{chatSortLabel(sort)}</span>
            <ChatSortControl sort={sort} onChange={setSort} align="right" />
          </span>
        </div>
        {peers.length === 0 ? (
          <EmptyState
            title="No peer threads yet"
            body="Start a thread above and pick another Muse/person as recipient — your agent bridges delivery both ways."
          />
        ) : (
          <NodeRows
            nodes={peers}
            group="items:network-peers"
            label="Peer threads"
            newFirst
            chatSort={sort}
            onCurate={() => setSort({ mode: "curated", dir: "az" })}
          />
        )}
      </section>
          ),
        },
        sharedSpaces.length > 0 && {
          id: "shared-spaces",
          label: "Shared spaces",
          node: (
        <section aria-label="Shared spaces">
          <SectionTitle
            title={`Shared spaces (${sharedSpaces.length})`}
            actionLabel="All spaces"
            onAction={() => hub.go("spaces")}
          />
          <p className="mb-2 text-xs text-[var(--dim)]">
            Spaces living on someone else's side — identity is host + space
            id, since slugs repeat across hosts.
          </p>
          <NodeRows nodes={sharedSpaces} group="items:network-shared-spaces" label="Shared spaces" />
        </section>
          ),
        },
      ]}
    />
  );
}

const CHANNEL_CONNECTOR_KEYS = new Set([
  "whatsapp",
  "messenger",
  "facebook",
  "instagram",
  "threads",
]);

export function ChannelsSection() {
  const hub = useHub();
  const requestSync = useRequestSync();
  const [sort, setSort] = useChatSort();
  const channelChats = hub.state.nodes.filter(
    (n) => n.kind === "chat" && !n.archived && isChannelChat(n),
  );
  const connectors = hub.state.nodes.filter(
    (n) =>
      n.kind === "connector" &&
      !n.archived &&
      CHANNEL_CONNECTOR_KEYS.has((n.externalKey ?? "").toLowerCase()),
  );

  return (
    <ReorderableModules
      group="modules:channels"
      label="Channels"
      modules={[
        {
          id: "channel-chats",
          label: "Channel chats",
          node: (
      <section aria-label="Channel chats">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <SectionTitle title={`Channel chats (${channelChats.length})`} />
          </div>
          <span className="flex items-center gap-2">
            <span className="text-xs text-[var(--dim)]">{chatSortLabel(sort)}</span>
            <ChatSortControl sort={sort} onChange={setSort} align="right" />
          </span>
        </div>
        {channelChats.length === 0 ? (
          <EmptyState
            title="No channel chats synced yet"
            body="Chats Muse holds on external messaging channels land here once a sync inventories them as channel chats. Until then, the messaging connectors below are the reachable route — Open asks your agent to verify one live."
            actionLabel={requestSync.isPending ? "Syncing…" : "Sync from Muse"}
            onAction={() => requestSync.mutate()}
          />
        ) : (
          <ReorderableList
            group="items:channel-chats"
            label="Channel chats"
            items={sortChats(
              channelChats,
              sort,
              new Map(
                orderByLayout(
                  hub,
                  "items:channel-chats",
                  channelChats,
                  (n) => String(n.id),
                  { newFirst: true },
                ).map((n, i) => [n.id, i]),
              ),
            )}
            getId={(n) => String(n.id)}
            getLabel={(n) => nodeDisplayTitle(n)}
            newFirst
            moveGuard={(id, dir, ids) => {
              const at = ids.indexOf(id);
              const self = channelChats.find((n) => String(n.id) === id);
              const neighbour = channelChats.find(
                (n) => String(n.id) === ids[at + dir],
              );
              return Boolean(
                self && neighbour && chatPinRank(self) === chatPinRank(neighbour),
              );
            }}
            onCommitOrder={async (ids) => {
              await api.setLayoutOrder({
                group: "items:channel-chats",
                ids: pinBlockIds(ids.map(Number), channelChats).map(String),
              });
              setSort({ mode: "curated", dir: "az" });
              hub.refresh();
            }}
            renderItem={(n) => (
              <div>
                <p className="mb-1 flex items-center gap-1 text-xs text-[var(--dim)]">
                  <Hash size={12} /> {channelLabelOf(n)}
                </p>
                <NodeRow node={n} />
              </div>
            )}
          />
        )}
      </section>
          ),
        },
        {
          id: "connectors",
          label: "Messaging connectors",
          node: (
      <section aria-label="Messaging connectors">
        <SectionTitle
          title={`Messaging connectors (${connectors.length})`}
          actionLabel="All connectors"
          onAction={() => hub.go("connectors")}
        />
        <p className="mb-2 text-xs text-[var(--dim)]">
          Status as of {hub.state.sync.catalogAsOf} unless synced since — Open
          asks your agent to verify a connector live, ⚙ corrects it by hand.
        </p>
        {connectors.length === 0 ? (
          <p className="text-sm text-[var(--dim)]">
            No messaging connectors in the catalog yet — Sync from Muse
            inventories them.
          </p>
        ) : (
          <NodeRows nodes={connectors} group="items:channel-connectors" label="Messaging connectors" />
        )}
      </section>
          ),
        },
      ]}
    />
  );
}

export function WorkSection() {
  const hub = useHub();
  const [expandedWorkId, setExpandedWorkId] = useState<number | null>(null);
  const [filter, setFilter] = useState<"all" | "active" | "blocked" | "finished">(
    "all",
  );
  // Chat-sync bookkeeping (one sent/handled row per thread, rewritten
  // every sync) is not work: it never lists under any filter and never
  // counts toward Clear finished. It collapses into the Chat sync
  // summary card below, where blocked/failed rows keep their Retry.
  const syncItems = hub.state.workItems.filter(isChatSyncWork);
  const realItems = hub.state.workItems.filter((w) => !isChatSyncWork(w));
  const clear = useMutation({
    mutationFn: () => api.clearFinishedWork({ scope: "work" }),
    onSuccess: (r) => {
      hub.notice(
        `Cleared ${r.cleared} finished work item${r.cleared === 1 ? "" : "s"}. Active work is never cleared.${syncItems.length > 0 ? " Thread-sync history clears separately from the Thread sync card." : ""}`,
      );
      hub.refresh();
    },
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Clear failed."),
  });

  const finished = ["done", "failed", "denied", "cancelled"];
  const inFilter = (w: (typeof realItems)[number], f: typeof filter) =>
    f === "all"
      ? true
      : f === "active"
        ? ["queued", "working", "proposed", "accepted"].includes(w.status)
        : f === "blocked"
          ? w.status === "blocked"
          : finished.includes(w.status);
  const items = realItems.filter((w) => inFilter(w, filter));
  const finishedCount = realItems.filter((w) =>
    finished.includes(w.status),
  ).length;

  const filterOptions = [
    ["all", "All"],
    ["active", "Active"],
    ["blocked", "Blocked"],
    ["finished", "Finished"],
  ] as const;

  return (
    <ReorderableModules
      group="modules:work"
      label="Work"
      className="flex flex-col gap-4"
      modules={[
        {
          id: "filters",
          label: "Work filters",
          node: (
            <div>
              {(() => {
                const open = realItems.filter((w) =>
                  ["queued", "working", "blocked", "proposed", "accepted"].includes(w.status),
                );
                if (open.length === 0) return null;
                const oldest = open.reduce(
                  (a, w) => (w.updatedAt < a ? w.updatedAt : a),
                  open[0]?.updatedAt ?? "",
                );
                const titles = new Map<string, number>();
                for (const w of open)
                  titles.set(w.title.trim().toLowerCase(), (titles.get(w.title.trim().toLowerCase()) ?? 0) + 1);
                const dupes = [...titles.values()].filter((n) => n > 1).length;
                const stale = open.filter(
                  (w) => Date.now() - Date.parse(w.updatedAt) > 48 * 60 * 60 * 1000,
                ).length;
                return (
                  <p className="mb-2 text-xs text-[var(--dim)]" aria-live="polite">
                    {open.length} open · oldest update {timeAgo(oldest)}
                    {stale > 0 ? ` · ⚠ ${stale} stale (>48h, no update)` : ""}
                    {dupes > 0 ? ` · ⚠ ${dupes} duplicate title${dupes === 1 ? "" : "s"}` : ""}
                    {" "}— flagged on their cards, never auto-deleted.
                  </p>
                );
              })()}
            <div className="flex flex-wrap items-center gap-1.5">
              <span role="group" aria-label="Filter work by state">
                <ReorderableList
                  group="items:work-filters"
                  label="Work filters"
                  items={[...filterOptions]}
                  getId={([value]) => value}
                  getLabel={([, label]) => label}
                  className="flex flex-wrap gap-1.5"
                  moveButtons={false}
                  renderItem={([value, label]) => {
                    const count = realItems.filter((w) =>
                      inFilter(w, value),
                    ).length;
                    return (
                    <button
                      type="button"
                      aria-label={`Show ${label.toLowerCase()} work, ${count} item${count === 1 ? "" : "s"}`}
                      aria-pressed={filter === value}
                      className={`rounded-full px-3 py-1 text-xs font-medium ${
                        filter === value
                          ? "bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border border-[var(--border)] text-[var(--dim)]"
                      }`}
                      onClick={() => setFilter(value)}
                    >
                      {label} ({count})
                    </button>
                    );
                  }}
                />
              </span>
              <button
                type="button"
                aria-label="Clear finished work everywhere"
                className={`${ghostBtn} ml-auto`}
                disabled={clear.isPending || finishedCount === 0}
                onClick={() => clear.mutate()}
              >
                <span className="flex items-center gap-1.5">
                  <Trash2 size={14} /> Clear finished ({finishedCount})
                </span>
              </button>
            </div>
            </div>
          ),
        },
        syncItems.length > 0 && {
          id: "chat-sync",
          label: "Thread sync",
          node: <ChatSyncSummary items={syncItems} />,
        },
        {
          id: "items",
          label: "Work items",
          node:
            items.length === 0 ? (
              <EmptyState
                title="No work here"
                body={
                  realItems.length > 0
                    ? `Nothing ${filter} right now — the counts on the filters above are real work only.`
                    : `Agent tasks, space edits, handoffs and accepted proposals are tracked here with reported status and evidence — acceptance alone never counts as done.${syncItems.length > 0 ? " Thread-sync bookkeeping lives in the Thread sync card above, not in this list." : ""}`
                }
              />
            ) : (
              <>
                <ReorderableList
                  group="items:work"
                  label="Work items"
                  items={items}
                  allItems={realItems}
                  getId={(w) => String(w.id)}
                  getLabel={(w) => w.title}
                  newFirst
                  renderItem={(w) => (
                    <WorkItemCard
                      work={w}
                      expanded={expandedWorkId === w.id}
                      onToggle={() =>
                        setExpandedWorkId((cur) => (cur === w.id ? null : w.id))
                      }
                    />
                  )}
                />
                <p className="mt-2 text-[11px] text-[var(--dim)]">
                  Tap a work item to expand it here. Long-press to
                  reorganise — the order is shared with Home.
                </p>
              </>
            ),
        },
      ]}
    />
  );
}

export function SettingsSection() {
  const hub = useHub();
  const requestSync = useRequestSync();
  const syncChats = useSyncChats();
  const [syncInfoOpen, setSyncInfoOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [cardCleared, setCardCleared] = useState(homeCardCleared);
  const scan = useMutation({
    mutationFn: () => api.refreshInventory({}),
    onSuccess: (r) => {
      hub.notice(r.note);
      hub.refresh();
    },
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Scan failed."),
  });
  const filesRefresh = useMutation({
    mutationFn: () => api.requestFilesRefresh({}),
    onSuccess: (r) => {
      hub.notice(
        r.ok
          ? "Files refresh requested — your agent is re-scanning and will push a fresh snapshot. The current one stays until it lands whole."
          : `Files refresh couldn't start: ${r.error ?? "unknown error"}`,
      );
      hub.refresh();
    },
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Files refresh failed."),
  });
  const clear = useMutation({
    mutationFn: () => api.clearFinishedWork({}),
    onSuccess: (r) => {
      hub.notice(
        `Cleared ${r.cleared} finished work item${r.cleared === 1 ? "" : "s"}.`,
      );
      hub.refresh();
    },
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Clear failed."),
  });
  const [confirmRestoreSidebar, setConfirmRestoreSidebar] = useState(false);
  const restoreSidebar = useMutation({
    mutationFn: () => api.restoreDrawerDefaults({}),
    onSuccess: (r) => {
      setConfirmRestoreSidebar(false);
      hub.notice(
        r.restored > 0
          ? `Default sidebar restored — ${r.restored} removed ${r.restored === 1 ? "entry" : "entries"} back. Custom items and shortcuts kept.`
          : "Default sidebar restored. Custom items and shortcuts kept.",
      );
      hub.refresh();
    },
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Sidebar restore failed."),
  });
  const resetLayout = useMutation({
    mutationFn: () => api.clearLayoutOrders({}),
    onSuccess: (r) => {
      hub.notice(
        r.cleared > 0
          ? "Layout reset — every module and list is back in its built-in order."
          : "Layout is already in its built-in order.",
      );
      hub.refresh();
    },
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Layout reset failed."),
  });

  const { state } = hub;
  const unified = sectionCounts(state);
  const counts: Array<{ label: string; value: number; detail: string; go: () => void }> = [
    { label: "Spaces", value: unified.spaces?.value ?? 0, detail: unified.spaces?.detail ?? "", go: () => hub.go("spaces") },
    { label: "Threads", value: unified.chat?.value ?? 0, detail: unified.chat?.detail ?? "", go: () => hub.go("chat") },
    { label: "Connectors", value: unified.connectors?.value ?? 0, detail: unified.connectors?.detail ?? "", go: () => hub.go("connectors") },
    { label: "Goals", value: unified.goals?.value ?? 0, detail: unified.goals?.detail ?? "", go: () => hub.go("goals") },
    { label: "Ideas", value: unified.ideas?.value ?? 0, detail: unified.ideas?.detail ?? "", go: () => hub.go("ideas") },
    { label: "Library", value: unified.library?.value ?? 0, detail: unified.library?.detail ?? "", go: () => hub.go("library") },
    { label: "Channels", value: unified.channels?.value ?? 0, detail: unified.channels?.detail ?? "", go: () => hub.go("channels") },
    { label: "Files entries", value: unified.files?.value ?? 0, detail: unified.files?.detail ?? "", go: () => hub.go("files") },
    { label: "Folders", value: unified.organise?.value ?? 0, detail: unified.organise?.detail ?? "", go: () => hub.go("organise") },
  ];

  return (
    <ReorderableModules
      group="modules:settings"
      label="Settings"
      modules={[
        {
          id: "sync-data",
          label: "Sync & data",
          node: (
      <section
        aria-label="Sync and data"
        className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
      >
        <h2 className="font-display text-base font-bold text-[var(--text)]">
          Sync &amp; data
        </h2>
        {syncInfoOpen && (
        <p className="mt-1 text-sm text-[var(--dim)]">
          Catalog as of {state.sync.catalogAsOf}
          {state.sync.lastSyncAt
            ? ` · last synced ${timeAgo(state.sync.lastSyncAt)} (${state.sync.lastSyncSource})`
            : " · not yet agent-synced"}
          {state.sync.syncPendingAt
            ? Date.now() - Date.parse(state.sync.syncPendingAt) > 15 * 60 * 1000
              ? ` · sync requested ${timeAgo(state.sync.syncPendingAt)} with no response yet — press Sync from Muse to retry`
              : ` · sync requested ${timeAgo(state.sync.syncPendingAt)}, waiting on your agent`
            : ""}
          .
          {state.sync.syncError ? (
            <>
              <br />
              <span className="text-[var(--danger)]">
                Last sync couldn't start
                {state.sync.syncErrorAt ? ` ${timeAgo(state.sync.syncErrorAt)}` : ""}:{" "}
                {state.sync.syncError} Press Sync from Muse to retry.
              </span>
            </>
          ) : null}
          <br />
          Threads: {state.sync.linkedChats} linked, {state.sync.peerChats} peer
          {state.sync.communicaeChats > 0
            ? `, Gang ↔ Nyx communicae ${state.sync.communicaeChats} (agent-only, top-bar)`
            : ""}
          . {chatSyncHeadline(state)}
          {state.sync.failedOutbound > 0
            ? " (open the thread and tap Retry for failed messages)"
            : ""}
          {state.sync.chatDiscoveryPendingAt
            ? Date.now() - Date.parse(state.sync.chatDiscoveryPendingAt) >
              10 * 60 * 1000
              ? ` · new-thread check requested ${timeAgo(state.sync.chatDiscoveryPendingAt)} with no response yet — press Sync threads to retry`
              : " · checking for new threads…"
            : state.sync.chatsSyncedAt
              ? ` · thread list checked ${timeAgo(state.sync.chatsSyncedAt)}${state.sync.chatsAddedLast ? ` (+${state.sync.chatsAddedLast} new)` : ""}`
              : ""}
          {state.sync.lastChatSyncAt ? "" : " · two-way sync not run yet"}
          {state.sync.chatSyncPendingAt
            ? Date.now() - Date.parse(state.sync.chatSyncPendingAt) >
              15 * 60 * 1000
              ? ` · thread sync requested ${timeAgo(state.sync.chatSyncPendingAt)} with no finish yet — press Sync threads to retry`
              : " · thread sync in progress…"
            : ""}.
          {state.sync.chatSyncError ? (
            <>
              <br />
              <span className="text-[var(--danger)]">
                Last thread sync couldn't start
                {state.sync.chatSyncErrorAt
                  ? ` ${timeAgo(state.sync.chatSyncErrorAt)}`
                  : ""}
                : {state.sync.chatSyncError} Press Sync threads to retry.
              </span>
            </>
          ) : null}
          <br />
          Files snapshot: {state.sync.filesEntries} entries
          {state.sync.filesAsOf ? ` as of ${state.sync.filesAsOf.slice(0, 10)}` : ""}.
          Folders, pins and archives survive every sync.
          <br />
          Sync from Muse also runs automatically when the catalog is
          over a day old (checked on open, plus a daily schedule). The
          disk scan is best-effort only: the Space runtime usually cannot
          see sibling spaces, so catalog sync is the real inventory path.
        </p>
        )}
        <div className="mt-3">
          <ReorderableList
            group="items:settings-sync-actions"
            label="Sync actions"
            items={["sync", "sync-chats", "sync-info", "disk-scan", "refresh-files", "clear-work"]}
            getId={(id) => id}
            getLabel={(id) => id}
            className="flex flex-wrap gap-2"
            moveButtons={false}
            renderItem={(id) =>
              id === "sync" ? (
          <button
            type="button"
            aria-label="Sync from Muse: agent inventories spaces, threads, goals, connectors and library"
            className={primaryBtn}
            disabled={requestSync.isPending}
            onClick={() => requestSync.mutate()}
          >
            <span className="flex items-center gap-1.5">
              <RefreshCw size={15} /> {requestSync.isPending ? "Requesting…" : "Sync from Muse"}
            </span>
          </button>
              ) : id === "sync-chats" ? (
          <button
            type="button"
            aria-label="Sync all linked and peer threads both ways"
            className={ghostBtn}
            disabled={syncChats.isPending}
            onClick={() => syncChats.mutate()}
          >
            {syncChats.isPending ? "Syncing…" : "Sync threads"}
          </button>
              ) : id === "sync-info" ? (
          <button
            type="button"
            aria-label={syncInfoOpen ? "Hide sync info" : "Show sync info"}
            aria-expanded={syncInfoOpen}
            title="Sync info"
            className="rounded-full p-1 text-[var(--dim)]"
            onClick={() => setSyncInfoOpen((v) => !v)}
          >
            <HelpCircle size={20} aria-hidden />
          </button>
              ) : id === "disk-scan" ? (
          <button
            type="button"
            aria-label="Disk scan (best-effort — the Space runtime usually cannot see sibling spaces; catalog sync is the real path)"
            className={ghostBtn}
            disabled={scan.isPending}
            onClick={() => scan.mutate()}
          >
            <span className="flex items-center gap-1.5">
              <HardDriveDownload size={15} /> {scan.isPending ? "Scanning…" : "Disk scan (best-effort)"}
            </span>
          </button>
              ) : id === "refresh-files" ? (
          <button
            type="button"
            aria-label="Refresh the Files snapshot"
            className={ghostBtn}
            disabled={filesRefresh.isPending}
            onClick={() => filesRefresh.mutate()}
          >
            {filesRefresh.isPending ? "Requesting…" : "Refresh files"}
          </button>
              ) : (
          <button
            type="button"
            aria-label="Clear finished work everywhere"
            className={ghostBtn}
            disabled={clear.isPending}
            onClick={() => clear.mutate()}
          >
            Clear finished work
          </button>
              )
            }
          />
        </div>
      </section>
          ),
        },
        {
          id: "contents",
          label: "In this hub",
          node: (
      <section aria-label="Hub contents">
        <SectionTitle title="In this hub" />
        <ReorderableList
          group="items:settings-counts"
          label="Hub contents"
          items={counts}
          getId={(c) => c.label}
          getLabel={(c) => c.label}
          className="grid grid-cols-3 gap-2"
          renderItem={(c) => (
            <button
              type="button"
              aria-label={`Open ${c.label}, ${c.value} — ${c.detail}`}
              title={`${c.label}: ${c.value} (${c.detail})`}
              className="h-full w-full rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-3 text-left"
              onClick={c.go}
            >
              <span className="font-display block text-xl font-bold text-[var(--text)]">
                {c.value}
              </span>
              <span className="block text-xs text-[var(--dim)]">{c.label}</span>
              <span className="block text-[10px] leading-tight text-[var(--dim)]">{c.detail}</span>
            </button>
          )}
        />
      </section>
          ),
        },
        {
          id: "device",
          label: "This device",
          node: (

      <section
        aria-label="This device"
        className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
      >
        <h2 className="font-display text-base font-bold text-[var(--text)]">
          This device
        </h2>
        <p className="mt-1 text-sm text-[var(--dim)]">
          The hub remembers where you left off — section, folder, open chat,
          search and scroll — on this device only, and restores it after
          updates. Appearance follows your system light/dark setting.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <p className="text-sm text-[var(--text)]">
            Home status card (“Your Mwa, organised your way”):{" "}
            {cardCleared ? "cleared" : "showing"}.
          </p>
          <button
            type="button"
            aria-label={cardCleared ? "Show the home status card again" : "Clear the home status card"}
            className={ghostBtn}
            onClick={() => {
              setHomeCardCleared(!cardCleared);
              setCardCleared(!cardCleared);
              hub.notice(
                cardCleared
                  ? "Home status card is back."
                  : "Home status card cleared.",
              );
            }}
          >
            {cardCleared ? "Show it again" : "Clear it"}
          </button>
        </div>
        {confirmReset ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <p className="w-full text-sm text-[var(--text)]">
              Forget the saved place on this device? Your spaces, chats and
              folders are untouched — the hub just reopens at Home.
            </p>
            <button
              type="button"
              aria-label="Confirm forgetting the saved place on this device"
              className={primaryBtn}
              onClick={() => {
                try {
                  localStorage.removeItem("muse-hub-nav-v1");
                  localStorage.removeItem("muse-hub-seen-v1");
                } catch {
                  // Storage unavailable: nothing saved to forget.
                }
                setConfirmReset(false);
                hub.go("home");
                hub.notice("Saved place forgotten — back at Home.");
              }}
            >
              Forget saved place
            </button>
            <button
              type="button"
              aria-label="Cancel forgetting the saved place"
              className={ghostBtn}
              onClick={() => setConfirmReset(false)}
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            aria-label="Forget the saved place on this device"
            className={`${ghostBtn} mt-3`}
            onClick={() => setConfirmReset(true)}
          >
            Forget saved place
          </button>
        )}
        <div className="mt-4 border-t border-[var(--border)] pt-3">
          <p className="text-sm text-[var(--text)]">
            Layout: long-press any module, tile, row or chip anywhere in
            the hub and drag to reorganise it. Order persists across
            reloads and syncs. The sidebar's pencil edits it: remove or
            re-add any entry (including Chats / Spaces), + adds
            any button, shortcut, label or divider
            {state.drawerHidden.length > 0
              ? ` — ${state.drawerHidden.length} built-in ${state.drawerHidden.length === 1 ? "entry is" : "entries are"} currently removed`
              : ""}
            .
          </p>
          {confirmRestoreSidebar ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <p className="w-full text-sm text-[var(--text)]">
                Restore the default sidebar? Removed entries come back and
                sidebar order resets — custom items, shortcuts and folders
                are kept.
              </p>
              <button
                type="button"
                aria-label="Confirm restore default sidebar"
                className={primaryBtn}
                disabled={restoreSidebar.isPending}
                onClick={() => restoreSidebar.mutate()}
              >
                {restoreSidebar.isPending ? "Restoring…" : "Restore default sidebar"}
              </button>
              <button
                type="button"
                aria-label="Cancel restoring default sidebar"
                className={ghostBtn}
                onClick={() => setConfirmRestoreSidebar(false)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              aria-label="Restore default sidebar entries"
              className={`${ghostBtn} mt-2`}
              onClick={() => setConfirmRestoreSidebar(true)}
            >
              Restore default sidebar
            </button>
          )}
          <button
            type="button"
            aria-label="Reset all module and list layout order to built-in"
            className={`${ghostBtn} mt-2`}
            disabled={resetLayout.isPending}
            onClick={() => resetLayout.mutate()}
          >
            {resetLayout.isPending ? "Resetting layout…" : "Reset layout order"}
          </button>
        </div>
      </section>
          ),
        },
        {
          id: "integration",
          label: "External integration bridge",
          node: <IntegrationPanel />,
        },
        {
          id: "account-note",
          label: "Muse account note",
          node: (
      <p className="text-xs text-[var(--dim)]">
        Muse account settings — profile, subscription, notifications — live
        in the Muse app's own Settings; a Space can't reach them. Everything
        above is this hub's real controls. Connector status is as of{" "}
        {state.sync.catalogAsOf} unless synced since; verify one live from{" "}
        <button
          type="button"
          aria-label="Open Connectors"
          className="font-medium text-[var(--accent)]"
          onClick={() => hub.go("connectors")}
        >
          Connectors
        </button>
        .
      </p>
          ),
        },
      ]}
    />
  );
}
