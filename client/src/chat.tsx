import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArrowLeft,
  ArrowUpDown,
  Bot,
  BotMessageSquare,
  Check,
  ChevronDown,
  ClipboardList,
  Copy,
  CornerUpRight,
  GitBranch,
  Github,
  GripVertical,
  Hammer,
  HelpCircle,
  Info,
  Link2,
  Menu,
  MessageCircle,
  Move,
  PanelRight,
  Pin,
  Plus,
  RefreshCw,
  MoreHorizontal,
  Search,
  Send,
  Settings,
  SlidersHorizontal,
  Unlink,
  Users,
  X,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, isHostedHost, type ApiResponse } from "./api";
import { Markdown } from "./markdown";
import {
  ReorderBar,
  ReorderMoveButtons,
  useLongPressReorder,
  type ReorderId,
} from "./reorder";

const FIELDS = actionFields<typeof Actions>();
import {
  Chip,
  EmptyState,
  Sheet,
  agentCommunicaeEnabled,
  chatSyncHeadline,
  gatedFetch,
  ghostBtn,
  invalidateGated,
  inputCls,
  isAgentCommunicaeChat,
  isLinkedChat,
  isMainChat,
  loomClothIdOf,
  loomTierLabel,
  loomTierOf,
  peerOf,
  metaNum,
  rowWidth,
  metaStr,
  nodeDisplayTitle,
  popAnchorFrom,
  popCenterX,
  primaryBtn,
  timeAgo,
  useHub,
  type Node,
  type PopAnchor,
} from "./shared";

export { isLinkedChat, isMainChat } from "./shared";
import {
  DragChipView,
  NodeTile,
  TileGrid,
  ViewToggle,
  inCentreZone,
  useNodeTileActions,
  useViewMode,
  type DragChip,
  type ViewMode,
} from "./tiles";
import { ReorderableList, ReorderableModules } from "./layout";
import { WorkItemCard, type WorkItem } from "./work";
import {
  ClothDetailPanel,
  ClothFullscreen,
  ClothSettingsSheet,
  ClothTile,
  ExtractDragContext,
  LoomIconButton,
  LoomPanel,
  RecipientsBar,
  clothBorderStyle,
  clothIsEmpty,
  omniloomNode,
  clothTree,
  descendantClothIds,
  isLoomNode,
  useOpenRouter,
  usePendingClothSettings,
  type Cloth,
  type ExtractDragHandlers,
  type ExtractDragInfo,
  type ExtractDragMode,
} from "./threading";

export { WorkStatusChip } from "./work";

type ThreadMessage = ApiResponse<typeof api, "getThread">["messages"][number];

export { isChannelChat, peerOf } from "./shared";
export function channelLabelOf(node: Node): string {
  return metaStr(node, "channel") || metaStr(node, "channelType") || node.title;
}
export function peerLabelOf(node: Node): string {
  return metaStr(node, "peerLabel") || metaStr(node, "peer");
}
/** Link lifecycle for a hub-started chat: "" (local-only) | pending | linked | failed. */
export function linkStateOf(node: Node): string {
  if (isLinkedChat(node)) return "linked";
  const state = metaStr(node, "linkState");
  if (state === "pending") {
    const at = Date.parse(metaStr(node, "linkPendingAt"));
    // A pending link with no report back for 10+ minutes reads as
    // failed/stale, same as a stale launch — retry is offered.
    if (!Number.isFinite(at) || Date.now() - at > 10 * 60 * 1000) return "stale";
  }
  return state;
}
export function linkedTitleOf(node: Node): string {
  if (isMainChat(node)) return "Main Chat";
  return metaStr(node, "linkedTitle") || node.title;
}

// ------------------------------------------------------------ chat sort
//
// One sort for the chat pages (Chats, Muse Network, Channels),
// chosen with the [ SORT v | A>Z ] split button: SORT opens a
// dropdown (Created / Last Opened / Alphabetical / Curated), A>Z is
// a direction switch flipping to Z>A, and selecting the
// already-selected option flips the direction too. The choice
// persists per device and every such list follows it live.
// Direction meaning: Alphabetical A>Z = A first; Created / Last
// Opened A>Z = oldest first, Z>A = newest first; Curated A>Z =
// arranged order top-first, Z>A = its reverse. Picking a different
// mode starts it in its natural direction (Alphabetical/Curated
// A>Z, Created/Last Opened Z>A).
//
// The pinned block sits above the sort, always: Main Chat first
// (it behaves like a pin that is always first and cannot be
// unpinned), then the other pinned chats in their manual/curated
// order. Changing mode or direction never moves or reverses that
// block — the sort orders only the unpinned chats below it.
//
// Sidebars have no chat sorting: the drawer Chats expansion and the
// threads sidebar list Main Chat first, then pinned chats in manual
// order, then the rest by last opened (sidebarChats below).

export type ChatSortMode = "created" | "opened" | "alpha" | "curated";
export type ChatSortDir = "az" | "za";
export interface ChatSort {
  mode: ChatSortMode;
  dir: ChatSortDir;
}

const CHAT_SORT_OPTIONS: Array<{
  mode: ChatSortMode;
  label: string;
  natural: ChatSortDir;
}> = [
  { mode: "created", label: "Created", natural: "za" },
  { mode: "opened", label: "Last Opened", natural: "za" },
  { mode: "alpha", label: "Alphabetical", natural: "az" },
  { mode: "curated", label: "Curated", natural: "az" },
];

const CHAT_SORT_KEY = "muse-hub-chat-sort-v1";
const CHAT_SORT_EVENT = "muse-hub-chat-sort-changed";

function loadChatSort(): ChatSort {
  try {
    const raw = localStorage.getItem(CHAT_SORT_KEY);
    if (raw) {
      const v = JSON.parse(raw) as Partial<ChatSort>;
      const opt = CHAT_SORT_OPTIONS.find((o) => o.mode === v.mode);
      if (opt && (v.dir === "az" || v.dir === "za")) {
        return { mode: opt.mode, dir: v.dir };
      }
    }
  } catch {
    // Storage unavailable: fall through to the default.
  }
  return { mode: "opened", dir: "za" };
}

export function useChatSort(): [ChatSort, (next: ChatSort) => void] {
  const [sort, setSortState] = useState<ChatSort>(loadChatSort);
  useEffect(() => {
    const reload = () => setSortState(loadChatSort());
    window.addEventListener(CHAT_SORT_EVENT, reload);
    window.addEventListener("storage", reload);
    return () => {
      window.removeEventListener(CHAT_SORT_EVENT, reload);
      window.removeEventListener("storage", reload);
    };
  }, []);
  const setSort = useCallback((next: ChatSort) => {
    try {
      localStorage.setItem(CHAT_SORT_KEY, JSON.stringify(next));
    } catch {
      // Still apply for this session.
    }
    setSortState(next);
    window.dispatchEvent(new Event(CHAT_SORT_EVENT));
  }, []);
  return [sort, setSort];
}

/** Real chat creation time when sync knew it, else hub first-seen. */
function chatCreatedKey(node: Node): string {
  return metaStr(node, "chatCreatedAt") || node.createdAt;
}

/** Last Opened sort key: hub last-opened time first; real activity
 *  and creation are only fallbacks for chats never opened here, so
 *  recent activity elsewhere never outranks a chat opened later. */
function chatOpenedKey(node: Node): string {
  return (
    metaStr(node, "lastOpenedAt") ||
    metaStr(node, "lastActivityAt") ||
    chatCreatedKey(node)
  );
}

/**
 * Curated order: once Dayne long-press-reorganises a sibling group,
 * its manual order rules (threads-drawer drawerSort, tile sort, or a
 * caller-supplied rank such as the drawer Chats order). Chats
 * with no manual position yet (new/synced since) sit above the
 * manual block, pinned then most-recently opened — so a chat that
 * just synced in is visible at the top, never buried.
 */
function curatedOrder(chats: Node[], rank?: Map<number, number>): Node[] {
  const rankOf = (n: Node): number | null => {
    const supplied = rank?.get(n.id);
    if (supplied !== undefined) return supplied;
    const drawer = metaNum(n, "drawerSort");
    if (drawer > 0) return drawer;
    return n.sort > 0 ? n.sort : null;
  };
  return [...chats].sort((a, b) => {
    const aRank = rankOf(a);
    const bRank = rankOf(b);
    if (aRank !== null && bRank !== null) return aRank - bRank || a.id - b.id;
    if ((aRank !== null) !== (bRank !== null)) return aRank !== null ? 1 : -1;
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    const opened = chatOpenedKey(b).localeCompare(chatOpenedKey(a));
    if (opened !== 0) return opened;
    return b.updatedAt.localeCompare(a.updatedAt) || a.id - b.id;
  });
}

/** Pin-block rank: 0 = Main Chat (always first), 1 = pinned, 2 = the rest. */
export function chatPinRank(node: Node): 0 | 1 | 2 {
  if (isMainChat(node)) return 0;
  return node.pinned ? 1 : 2;
}

/**
 * Re-partition an id order into pin-block order, keeping each block's
 * relative order as given: Main Chat first, pinned chats next (that
 * relative order becomes their manual order), unpinned last. Drag /
 * move commits run through this so nothing can be dropped above Main
 * Chat or into/out of the pinned block by reordering alone.
 */
export function pinBlockIds(ids: number[], nodes: Node[]): number[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const blocks: number[][] = [[], [], []];
  for (const id of ids) {
    const node = byId.get(id);
    blocks[node ? chatPinRank(node) : 2]?.push(id);
  }
  return [...(blocks[0] ?? []), ...(blocks[1] ?? []), ...(blocks[2] ?? [])];
}

/** Same partition for node lists already in their manual order. */
export function pinBlockOrder(chats: Node[]): Node[] {
  return [
    ...chats.filter((c) => chatPinRank(c) === 0),
    ...chats.filter((c) => chatPinRank(c) === 1),
    ...chats.filter((c) => chatPinRank(c) === 2),
  ];
}

export function sortChats(
  chats: Node[],
  sort: ChatSort,
  curatedRank?: Map<number, number>,
): Node[] {
  const byTitle = (a: Node, b: Node) =>
    nodeDisplayTitle(a).localeCompare(nodeDisplayTitle(b), undefined, {
      sensitivity: "base",
      numeric: true,
    }) || a.id - b.id;
  // Pinned block first, in manual/curated order, in every mode and
  // direction: Main Chat, then pinned chats. The chosen sort below
  // orders only the unpinned chats underneath.
  const main = curatedOrder(
    chats.filter((c) => chatPinRank(c) === 0),
    curatedRank,
  );
  const pinned = curatedOrder(
    chats.filter((c) => chatPinRank(c) === 1),
    curatedRank,
  );
  const rest = chats.filter((c) => chatPinRank(c) === 2);
  let ascending: Node[];
  if (sort.mode === "curated") {
    ascending = curatedOrder(rest, curatedRank);
  } else if (sort.mode === "alpha") {
    ascending = [...rest].sort(byTitle);
  } else {
    const key = sort.mode === "created" ? chatCreatedKey : chatOpenedKey;
    ascending = [...rest].sort(
      (a, b) => key(a).localeCompare(key(b)) || byTitle(a, b),
    );
  }
  // Z>A is the exact reverse of the unpinned block, ties included, so
  // the switch always visibly flips that part of the list — the
  // pinned block above it never moves.
  return [
    ...main,
    ...pinned,
    ...(sort.dir === "az" ? ascending : ascending.reverse()),
  ];
}

/**
 * Sidebar chat order — no sorting controls in sidebars: Main Chat
 * first, then pinned chats in their manual/curated order, then
 * every other chat by last opened, most recent first.
 */
export function sidebarChats(
  chats: Node[],
  curatedRank?: Map<number, number>,
): Node[] {
  const byTitle = (a: Node, b: Node) =>
    nodeDisplayTitle(a).localeCompare(nodeDisplayTitle(b), undefined, {
      sensitivity: "base",
      numeric: true,
    }) || a.id - b.id;
  const main = curatedOrder(
    chats.filter((c) => chatPinRank(c) === 0),
    curatedRank,
  );
  const pinned = curatedOrder(
    chats.filter((c) => chatPinRank(c) === 1),
    curatedRank,
  );
  const rest = chats
    .filter((c) => chatPinRank(c) === 2)
    .sort(
      (a, b) =>
        chatOpenedKey(b).localeCompare(chatOpenedKey(a)) || byTitle(a, b),
    );
  return [...main, ...pinned, ...rest];
}

/**
 * Drawer Chats expansion: the pinned block (Main Chat first, then
 * pinned chats in manual order) plus the 10 most recently opened
 * other chats. Pinned chats are excluded from the 10, so nothing
 * appears twice.
 */
export function drawerChatPreview(
  chats: Node[],
  curatedRank?: Map<number, number>,
  recentLimit = 10,
): Node[] {
  const ordered = sidebarChats(chats, curatedRank);
  const pinnedBlock = ordered.filter((c) => chatPinRank(c) < 2);
  const recents = ordered
    .filter((c) => chatPinRank(c) === 2)
    .slice(0, recentLimit);
  return [...pinnedBlock, ...recents];
}

export function chatSortLabel(sort: ChatSort): string {
  return CHAT_SORT_OPTIONS.find((o) => o.mode === sort.mode)?.label ?? "Last Opened";
}

/** The [ SORT v | A>Z ] split button. */
export function ChatSortControl({
  sort,
  onChange,
  align = "left",
  className = "",
}: {
  sort: ChatSort;
  onChange: (next: ChatSort) => void;
  align?: "left" | "right";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const dirLabel = sort.dir === "az" ? "A>Z" : "Z>A";
  const flipLabel = sort.dir === "az" ? "Z>A" : "A>Z";
  const modeLabel =
    CHAT_SORT_OPTIONS.find((o) => o.mode === sort.mode)?.label ?? "Last Opened";

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (
        rootRef.current &&
        !(e.target instanceof Element && rootRef.current.contains(e.target))
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const flip = () =>
    onChange({ mode: sort.mode, dir: sort.dir === "az" ? "za" : "az" });
  const pick = (mode: ChatSortMode) => {
    if (mode === sort.mode) {
      // Selecting the already-selected option switches direction.
      flip();
    } else {
      const opt = CHAT_SORT_OPTIONS.find((o) => o.mode === mode);
      onChange({ mode, dir: opt?.natural ?? "az" });
    }
    setOpen(false);
  };

  return (
    <div
      ref={rootRef}
      data-reorder-ignore
      className={`relative inline-flex shrink-0 ${className}`}
    >
      <div className="inline-flex items-stretch overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface)]">
        <button
          type="button"
          aria-label={`Sort threads: ${modeLabel}, ${dirLabel}. Open sort menu`}
          aria-haspopup="menu"
          aria-expanded={open}
          className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold tracking-wide text-[var(--text)]"
          onClick={() => setOpen((v) => !v)}
        >
          SORT
          <ChevronDown
            size={13}
            aria-hidden
            style={{ transform: open ? "rotate(180deg)" : undefined }}
          />
        </button>
        <span aria-hidden className="w-px bg-[var(--border)]" />
        <button
          type="button"
          aria-label={`Reverse sort direction, currently ${dirLabel}`}
          title={`Reverse direction (${dirLabel} → ${flipLabel})`}
          className="font-mono2 px-2.5 py-1.5 text-xs font-bold text-[var(--accent)]"
          onClick={flip}
        >
          {dirLabel}
        </button>
      </div>
      {open && (
        <div
          role="menu"
          aria-label="Sort threads by"
          className={`popdown-in absolute top-full z-40 mt-1.5 w-56 max-w-[80vw] rounded-[var(--radius)] border border-[var(--border)] bg-[var(--raised)] p-1 shadow-xl ${
            align === "right" ? "right-0" : "left-0"
          }`}
          style={
            {
              "--pop-x": align === "right" ? "calc(100% - 6rem)" : "3rem",
              "--pop-radius": "var(--radius)",
            } as CSSProperties
          }
        >
          {CHAT_SORT_OPTIONS.map((opt) => {
            const selected = opt.mode === sort.mode;
            return (
              <button
                key={opt.mode}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                aria-label={
                  selected
                    ? `${opt.label}, selected. Select again to reverse direction to ${flipLabel}`
                    : `Sort threads by ${opt.label}`
                }
                className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm ${
                  selected
                    ? "bg-[var(--surface)] font-semibold text-[var(--text)]"
                    : "text-[var(--text)]"
                }`}
                onClick={() => pick(opt.mode)}
              >
                <span className="flex w-4 shrink-0 justify-center" aria-hidden>
                  {selected && <Check size={14} />}
                </span>
                <span className="min-w-0 flex-1">{opt.label}</span>
                {selected && (
                  <span className="font-mono2 shrink-0 text-xs text-[var(--accent)]">
                    {dirLabel}
                  </span>
                )}
              </button>
            );
          })}
          <p className="px-2.5 pb-1.5 pt-1 text-[11px] text-[var(--dim)]">
            Select {modeLabel} again to flip {dirLabel} → {flipLabel}.
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * Main Chat entry when no synced main conversation node exists yet.
 * Once sync brings the real main conversation in, that node lists as
 * a normal chat (titled "Main Chat") and tapping it opens the thread
 * like any other chat — no inline expansion, no special page. This
 * placeholder only covers the not-synced-yet gap: tapping it goes to
 * the Chats page, where the handoff panel sits in this slot.
 */
export function MainChatEntry({
  variant = "row",
  onNavigate,
  onOpenPanel,
}: {
  variant?: "row" | "tile";
  onNavigate?: () => void;
  /** In-list use: toggle the handoff panel in place. */
  onOpenPanel?: () => void;
}) {
  const hub = useHub();
  const open = () => {
    const main = hub.state.nodes.find(
      (n) => n.kind === "chat" && !n.archived && isMainChat(n),
    );
    if (main) {
      hub.openChat(main.id);
    } else if (onOpenPanel) {
      onOpenPanel();
      return;
    } else {
      hub.go("chat");
    }
    onNavigate?.();
  };
  if (variant === "tile") {
    return (
      <article className="flex items-stretch gap-3 overflow-hidden rounded-[var(--radius)] border border-[var(--accent)] bg-[var(--surface)] p-2.5">
        <button
          type="button"
          aria-label="Open Main Chat"
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
          onClick={open}
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-[var(--raised)] shadow">
            <MessageCircle size={24} style={{ color: "var(--accent)" }} aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="font-display block truncate text-[15px] font-semibold text-[var(--text)]">
              Main Chat
            </span>
            <span className="mt-0.5 block text-sm text-[var(--dim)]">
              Not synced yet — tap for the handoff panel.
            </span>
          </span>
        </button>
      </article>
    );
  }
  return (
    <button
      type="button"
      aria-label="Open Main Chat"
      className="flex w-full items-center gap-2 rounded-lg py-2 pl-2 pr-1 text-left"
      onClick={open}
    >
      <MessageCircle size={15} className="shrink-0 text-[var(--accent)]" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-[var(--text)]">
          Main Chat
        </span>
        <span className="font-mono2 block text-[10px] text-[var(--dim)]">
          not synced yet
        </span>
      </span>
    </button>
  );
}

/** One honest toast for every Sync threads button. */
export function syncChatsNotice(r: {
  ok: boolean;
  threads: number;
  queued: number;
  error: string | null;
  note: string | null;
}): string {
  if (!r.ok) return `Sync couldn't start: ${r.error ?? "unknown error"}`;
  const parts: string[] = [];
  if (r.threads > 0) {
    parts.push(
      `Syncing ${r.threads} linked/peer thread${r.threads === 1 ? "" : "s"} both ways${r.queued ? ` — ${r.queued} queued message${r.queued === 1 ? "" : "s"} to deliver` : ""}. Replies land here as your agent reports back.`,
    );
  }
  if (r.note) {
    parts.push(r.note);
  } else {
    parts.push(
      "Checking for new threads — new threads land here as your agent reports back.",
    );
  }
  if (r.error) parts.push(r.error);
  return parts.join(" ");
}

/** One honest toast for every Sync from Muse button. */
export function syncFromMuseNotice(r: {
  ok: boolean;
  error: string | null;
  note: string | null;
}): string {
  if (!r.ok) return `Sync couldn't start: ${r.error ?? "unknown error"}`;
  return (
    r.note ??
    "Sync requested — your agent is inventorying Muse and will push spaces, chats, goals, connectors and library in."
  );
}

/**
 * Main Chat handoff composer + tracked handoffs. Lives inside the
 * Main Chat thread (a normal chat titled "Main Chat"); before the
 * main conversation syncs in, it sits in the Chats-list slot instead.
 */
export function MainChatPanel({ onCollapse }: { onCollapse?: () => void }) {
  const hub = useHub();
  const [expandedWorkId, setExpandedWorkId] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const syncChats = useMutation({
    mutationFn: () => api.requestTwoWaySync({}),
    onSuccess: (r) => {
      hub.notice(syncChatsNotice(r));
      hub.refresh();
    },
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Sync failed."),
  });
  const handoff = useMutation({
    mutationFn: (value: string) =>
      api.handoffToMainChat({
        text: value,
        title: value.split("\n")[0]?.slice(0, 90) || "Main chat handoff",
      }),
    onSuccess: (r) => {
      if (r.ok) {
        setText("");
        setError("");
        hub.notice(
          "Handoff tracked — Gang will post it in your main chat and report posted/blocked here with evidence.",
        );
      } else {
        setError(`Handoff couldn't start: ${r.error ?? "unknown error"}`);
      }
      hub.refresh();
    },
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Handoff failed."),
  });

  const handoffs = hub.state.workItems.filter(
    (w) => w.source === "handoff" || w.tags.includes("main-chat"),
  );

  return (
    <ReorderableModules
      group="modules:main-chat-inline"
      label="Main Chat"
      modules={[
        {
          id: "handoff",
          label: "Main chat handoff",
          node: (
      <section
        aria-label="Main chat handoff"
        className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
      >
        <div className="flex items-center gap-2">
          <MessageCircle size={18} style={{ color: "var(--accent)" }} />
          <h2 className="font-display text-base font-bold text-[var(--text)]">
            Talk to Gang in your main chat
          </h2>
        </div>
        <p className="mt-1 text-sm text-[var(--dim)]">
          A Space can't open or post into the Muse main chat directly — that's
          a platform act. Write the instruction here and Gang relays it into
          the main chat as a tracked handoff: it only counts as posted with
          delivery evidence, and blocked/failed states stay visible below
          with the exact text ready to copy.
        </p>
        <form
          className="mt-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) {
              setError("Write the instruction for the main chat first.");
              return;
            }
            handoff.mutate(text.trim());
          }}
        >
          <label className="sr-only" htmlFor="main-chat-handoff-text">
            Instruction for the main chat
          </label>
          <textarea
            id="main-chat-handoff-text"
            {...FIELDS.handoffToMainChat.text}
            aria-label="Instruction for the main chat"
            placeholder="Instruction for Gang in the main chat…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={4}
            className="w-full resize-y rounded-2xl border border-[var(--border)] bg-[var(--raised)] px-4 py-3 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          {error && (
            <p role="alert" className="mt-1 text-sm" style={{ color: "var(--danger)" }}>
              {error}
            </p>
          )}
          <div className="mt-2">
            <ReorderableList
              group="items:main-chat-actions"
              label="Main chat actions"
              items={onCollapse ? ["send", "sync", "collapse"] : ["send", "sync"]}
              getId={(id) => id}
              getLabel={(id) => id}
              className="flex flex-wrap gap-2"
              moveButtons={false}
              renderItem={(id) =>
                id === "send" ? (
            <button
              type="submit"
              aria-label="Hand off this instruction to Gang for the Muse main chat"
              className={primaryBtn}
              disabled={handoff.isPending}
            >
              <span className="flex items-center gap-1.5">
                <CornerUpRight size={15} />
                {handoff.isPending ? "Handing off…" : "Send to main chat"}
              </span>
            </button>
                ) : id === "sync" ? (
            <button
              type="button"
              aria-label="Sync threads: sync all linked and peer threads both ways"
              title={syncChats.isPending ? "Syncing threads…" : "Sync threads"}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text)] disabled:opacity-50"
              disabled={syncChats.isPending}
              onClick={() => syncChats.mutate()}
            >
              <RefreshCw
                size={16}
                aria-hidden
                className={syncChats.isPending ? "pending-dot" : undefined}
              />
            </button>
                ) : (
            <button
              type="button"
              aria-label="Collapse Main Chat"
              className={ghostBtn}
              onClick={() => onCollapse?.()}
            >
              Collapse
            </button>
                )
              }
            />
          </div>
        </form>
      </section>
          ),
        },
        {
          id: "handoffs",
          label: "Handoffs",
          node: (
      <section aria-label="Main chat handoffs">
        <h3 className="font-display mb-2 text-base font-bold text-[var(--text)]">Handoffs ({handoffs.length})</h3>
        {handoffs.length === 0 ? (
          <p className="text-sm text-[var(--dim)]">
            No handoffs yet. Each one you send is tracked here until Gang
            reports it posted, blocked or failed.
          </p>
        ) : (
          <ReorderableList
            group="items:main-chat-handoffs"
            label="Main chat handoffs"
            items={handoffs}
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
        )}
      </section>
          ),
        },
      ]}
    />
  );
}


export function ChatSection({ chatId }: { chatId: number | null }) {
  const hub = useHub();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const thread = chatId !== null ? hub.state.nodes.find((n) => n.id === chatId) : undefined;

  // Escape closes the phone threads drawer (desktop rail stays put).
  // While reorganising, the reorder hook's capture-phase Escape exits
  // that mode first and stops this from firing.
  useEffect(() => {
    if (!sidebarOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSidebarOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sidebarOpen]);

  return (
    <div
      className={
        thread ? "flex min-h-0 flex-1 items-stretch gap-4" : "flex items-start gap-4"
      }
    >
      {/* Threads drawer on the right (main menu owns the left):
          overlay drawer on phone, rail on desktop. */}
      <div
        className={`${
          sidebarOpen
            ? "fixed inset-y-0 right-0 z-40 flex w-[85vw] max-w-xs shadow-2xl"
            : "hidden"
        } lg:order-2 lg:z-auto lg:flex lg:w-72 lg:shrink-0 lg:shadow-none ${
          thread ? "lg:h-full lg:min-h-0 lg:py-3" : "lg:sticky lg:top-4"
        }`}
      >
        <ChatSidebar
          activeId={chatId}
          onNavigate={() => setSidebarOpen(false)}
          onClose={() => setSidebarOpen(false)}
        />
      </div>
      {sidebarOpen && (
        <button
          type="button"
          aria-label="Dismiss thread sidebar"
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <div
        className={
          thread
            ? "flex min-h-0 min-w-0 flex-1 flex-col lg:order-1"
            : "min-w-0 flex-1 lg:order-1"
        }
      >
        {thread ? (
          <Conversation
            key={thread.id}
            chatId={thread.id}
            title={nodeDisplayTitle(thread)}
            sidebarOpen={sidebarOpen}
            onOpenSidebar={() => setSidebarOpen(true)}
          />
        ) : (
          <ChatList
            sidebarOpen={sidebarOpen}
            onOpenSidebar={() => setSidebarOpen(true)}
          />
        )}
      </div>
    </div>
  );
}

// -------------------------------------------------------------- sidebar

function ChatSidebar({
  activeId,
  onNavigate,
  onClose,
}: {
  activeId: number | null;
  onNavigate: () => void;
  onClose: () => void;
}) {
  const hub = useHub();
  const [filter, setFilter] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  // Gang ↔ Nyx is agent-only and top-bar-only: never in this list.
  const chats = hub.state.nodes.filter(
    (n) => n.kind === "chat" && !isAgentCommunicaeChat(n) && (showArchived || !n.archived),
  );
  const archivedCount = hub.state.nodes.filter(
    (n) => n.kind === "chat" && !isAgentCommunicaeChat(n) && n.archived,
  ).length;

  const { roots, childrenOf } = useMemo(() => {
    const ids = new Set(chats.map((c) => c.id));
    const children = new Map<number, Node[]>();
    const rootList: Node[] = [];
    for (const chat of chats) {
      const parent = metaNum(chat, "branchOf");
      if (parent && ids.has(parent) && parent !== chat.id) {
        const list = children.get(parent) ?? [];
        list.push(chat);
        children.set(parent, list);
      } else {
        rootList.push(chat);
      }
    }
    return { roots: sidebarChats(rootList), childrenOf: children };
  }, [chats]);

  const q = filter.trim().toLowerCase();
  const matches = (n: Node) =>
    !q || nodeDisplayTitle(n).toLowerCase().includes(q);

  // Long-press reorganise: threads reorder among siblings (roots with
  // roots, branches with branches). A search filter disables it — a
  // partial list must never rewrite the full order. Hidden (archived)
  // siblings keep positions after the visible block on commit.
  const allChats = hub.state.nodes.filter(
    (n) => n.kind === "chat" && !isAgentCommunicaeChat(n),
  );
  const commitIdsRef = useRef<Record<string, number[]>>({});
  const persistOrder = useMutation({
    mutationFn: (ids: number[]) => api.reorderDrawerChats({ ids }),
    onSuccess: hub.refresh,
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Reorder failed."),
  });
  const reorder = useLongPressReorder({
    enabled: !q,
    onCommit: async (group, ids) => {
      const visible = ids.map(Number);
      const full = commitIdsRef.current[group] ?? visible;
      const hidden = full.filter((id) => !visible.includes(id));
      // Only pinned chats drag here (their manual order); Main Chat
      // stays first and the rest stay in last-opened order, whatever
      // was dragged. The Chats page sort is untouched.
      await persistOrder.mutateAsync(
        pinBlockIds([...visible, ...hidden], allChats),
      );
    },
  });
  const { arranging: threadsArranging, setArranging: setThreadsArranging } = reorder;
  useEffect(() => {
    if (q && threadsArranging) setThreadsArranging(false);
  }, [q, threadsArranging, setThreadsArranging]);

  const orderedSiblings = (group: string, siblings: Node[]): Node[] => {
    const byId = new Map(siblings.map((c) => [c.id, c]));
    return reorder
      .orderFor(group, siblings.map((c) => c.id))
      .map((id) => byId.get(Number(id)))
      .filter((c): c is Node => Boolean(c));
  };

  const renderChat = (
    chat: Node,
    depth: number,
    group: string,
    siblingIds: ReorderId[],
  ): React.ReactNode => {
    const kidGroup = `chat:${chat.id}`;
    commitIdsRef.current[kidGroup] = sidebarChats(
      allChats.filter((c) => metaNum(c, "branchOf") === chat.id && c.id !== chat.id),
    ).map((c) => c.id);
    const kids = orderedSiblings(
      kidGroup,
      sidebarChats(childrenOf.get(chat.id) ?? []),
    );
    const selfMatch = matches(chat);
    const kidMatch = kids.some((k) => matches(k));
    if (!selfMatch && !kidMatch) return null;
    const isBranch = metaNum(chat, "branchOf") > 0;
    const index = siblingIds.findIndex((id) => String(id) === String(chat.id));
    const isDragged =
      reorder.draggingGroup === group &&
      String(reorder.draggingId) === String(chat.id);
    return (
      <div key={chat.id}>
        <div
          {...reorder.rowProps({
            id: chat.id,
            group,
            ids: siblingIds,
            // Sidebar order is fixed (Main Chat, pinned manual, then
            // last opened) — only pinned chats drag, to set their
            // manual order.
            disabled: Boolean(q) || chatPinRank(chat) !== 1,
            preview: (
              <div className="flex items-center gap-2 px-3 py-2">
                <GripVertical size={15} className="shrink-0 text-[var(--dim)]" />
                <span className="truncate text-sm font-medium text-[var(--text)]">
                  {nodeDisplayTitle(chat)}
                </span>
              </div>
            ),
          })}
          className={`tile-press group flex items-center gap-1 rounded-lg pr-1 ${
            activeId === chat.id ? "bg-[var(--raised)]" : ""
          } ${isDragged ? "opacity-35 saturate-50" : ""}`}
          style={{ paddingLeft: depth * 16 }}
        >
          {reorder.arranging && chatPinRank(chat) === 1 && (
            <GripVertical size={15} className="shrink-0 text-[var(--dim)]" aria-hidden />
          )}
          <button
            type="button"
            aria-label={`Open thread ${nodeDisplayTitle(chat)}`}
            aria-current={activeId === chat.id ? "page" : undefined}
            className="flex min-w-0 flex-1 items-center gap-1.5 py-2 pl-2 text-left"
            onClick={() => {
              hub.openChat(chat.id);
              onNavigate();
            }}
          >
            {isMainChat(chat) ? (
              <MessageCircle size={15} className="shrink-0 text-[var(--accent)]" aria-hidden />
            ) : chat.pinned ? (
              <Pin size={13} className="shrink-0 text-[var(--accent)]" fill="currentColor" aria-hidden />
            ) : isBranch ? (
              <GitBranch size={13} className="shrink-0 text-[var(--accent)]" aria-hidden />
            ) : null}
            <span className="min-w-0 flex-1">
              <span
                className={`block truncate text-sm ${
                  activeId === chat.id
                    ? "font-semibold text-[var(--text)]"
                    : "font-medium text-[var(--text)]"
                } ${chat.archived ? "opacity-60" : ""}`}
              >
                {nodeDisplayTitle(chat)}
              </span>
              <span className="font-mono2 block text-[10px] text-[var(--dim)]">
                {!isMainChat(chat) && chat.pinned ? (
                  <span style={{ color: "var(--accent)" }}>pinned · </span>
                ) : null}
                {chat.archived ? "archived · " : ""}
                {peerOf(chat) ? (
                  <span style={{ color: "var(--teal)" }}>peer · </span>
                ) : isLinkedChat(chat) ? (
                  <span style={{ color: "var(--teal)" }}>linked · </span>
                ) : linkStateOf(chat) === "pending" ? (
                  <span style={{ color: "var(--accent)" }}>linking… · </span>
                ) : linkStateOf(chat) === "failed" || linkStateOf(chat) === "stale" ? (
                  <span style={{ color: "var(--danger)" }}>link failed · </span>
                ) : (
                  <span>local-only · </span>
                )}
                {metaNum(chat, "queuedCount") > 0 && (
                  <span style={{ color: "var(--accent)" }}>
                    {metaNum(chat, "queuedCount")} awaiting ·{" "}
                  </span>
                )}
                {metaNum(chat, "failedCount") > 0 && (
                  <span style={{ color: "var(--danger)" }}>
                    {metaNum(chat, "failedCount")} failed ·{" "}
                  </span>
                )}
                {metaStr(chat, "historyImportedAt")
                  ? `history ${metaNum(chat, "historyCount")} msgs · `
                  : ""}
                {timeAgo(metaStr(chat, "lastOpenedAt") || chat.updatedAt)}
              </span>
            </span>
          </button>
          {reorder.arranging ? (
            <ReorderMoveButtons
              label={`thread ${nodeDisplayTitle(chat)}`}
              canMoveUp={
                index > 0 &&
                chatPinRank(chat) === 1 &&
                chatPinRank(
                  allChats.find(
                    (c) => String(c.id) === String(siblingIds[index - 1]),
                  ) ?? chat,
                ) === 1
              }
              canMoveDown={
                index < siblingIds.length - 1 &&
                chatPinRank(chat) === 1 &&
                chatPinRank(
                  allChats.find(
                    (c) => String(c.id) === String(siblingIds[index + 1]),
                  ) ?? chat,
                ) === 1
              }
              onMoveUp={() => reorder.move(group, siblingIds, chat.id, -1)}
              onMoveDown={() => reorder.move(group, siblingIds, chat.id, 1)}
            />
          ) : (
            <>
              <button
                type="button"
                data-reorder-ignore
                aria-label={`Details for thread ${nodeDisplayTitle(chat)}`}
                className="rounded-full p-1.5 text-[var(--dim)]"
                onClick={() => hub.openNode(chat)}
              >
                <Info size={14} />
              </button>
              <button
                type="button"
                data-reorder-ignore
                aria-label={`Rename or edit thread ${nodeDisplayTitle(chat)}`}
                title={`Rename or edit ${nodeDisplayTitle(chat)}`}
                className="rounded-full p-1.5 text-[var(--dim)]"
                onClick={() => hub.editNode(chat)}
              >
                <MoreHorizontal size={16} />
              </button>
            </>
          )}
        </div>
        {kids.map((kid) =>
          renderChat(kid, depth + 1, kidGroup, kids.map((k) => k.id)),
        )}
      </div>
    );
  };

  const rootGroup = "chat:root";
  commitIdsRef.current[rootGroup] = sidebarChats(
    allChats.filter((c) => {
      const parent = metaNum(c, "branchOf");
      return !parent || parent === c.id || !allChats.some((p) => p.id === parent);
    }),
  ).map((c) => c.id);
  const orderedRoots = orderedSiblings(rootGroup, roots);

  return (
    <aside
      id="muse-threads-drawer"
      aria-label="Threads"
      className="drawer-in-right flex h-full max-h-dvh min-h-0 w-full flex-col overflow-hidden rounded-none border-l border-[var(--border)] bg-[var(--surface)] lg:max-h-[calc(100dvh-2rem)] lg:rounded-[var(--radius)] lg:border"
    >
      <ReorderableModules
        group="modules:threads-drawer"
        label="Threads drawer"
        toggle={false}
        rootClassName="flex min-h-0 flex-1 flex-col"
        className="flex min-h-0 flex-1 flex-col"
        moduleClassName={(id) =>
          id === "list" ? "flex min-h-0 flex-1 flex-col" : "shrink-0"
        }
        modules={[
          {
            id: "header",
            label: "Threads header",
            node: (
      <div className="px-3 pb-2 pt-safe lg:pt-3">
        <ReorderableList
          group="items:threads-header"
          label="Threads header controls"
          items={["title", "reorganise", "new", "close"]}
          getId={(id) => id}
          getLabel={(id) => id}
          className="flex items-center gap-2"
          moveButtons={false}
          renderItem={(id) =>
            id === "title" ? (
              <h2 className="font-display text-base font-bold text-[var(--text)]">Threads</h2>
            ) : id === "reorganise" ? (
        <button
          type="button"
          aria-label="Reorganise threads"
          aria-pressed={reorder.arranging}
          title={
            q
              ? "Clear the search to reorganise"
              : "Reorganise (or long-press a thread)"
          }
          disabled={Boolean(q)}
          className={`rounded-full p-2 disabled:opacity-40 ${
            reorder.arranging
              ? "bg-[var(--accent)] text-[var(--on-accent)]"
              : "text-[var(--dim)]"
          }`}
          onClick={() => reorder.setArranging(!reorder.arranging)}
        >
          <ArrowUpDown size={15} />
        </button>
            ) : id === "new" ? (
        <button
          type="button"
          aria-label="New thread"
          className="flex items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1.5 text-sm font-semibold text-[var(--on-accent)]"
          onClick={() => {
            hub.createIn("chat");
            onNavigate();
          }}
        >
          <Plus size={15} /> New
        </button>
            ) : (
        <button
          type="button"
          aria-label="Close thread sidebar"
          className="rounded-full p-1.5 text-[var(--dim)] lg:hidden"
          onClick={onClose}
        >
          <X size={16} />
        </button>
            )
          }
        />
      </div>
            ),
          },
          {
            id: "search",
            label: "Search threads",
            node: (
      <div className="px-3 pb-2">
        <input
          aria-label="Search threads"
          placeholder="Search threads…"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="w-full rounded-full border border-[var(--border)] bg-[var(--raised)] px-3 py-1.5 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
        />
      </div>
            ),
          },
          {
            id: "list",
            label: "Thread list",
            node: (
              <>
      {reorder.arranging && (
        <ReorderBar
          label="threads"
          hint="drag pinned threads to set their order — the rest list by last opened"
          onDone={() => reorder.setArranging(false)}
        />
      )}
      <nav
        aria-label="Thread list"
        data-reorder-scroll
        className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2"
      >
        {!q && !allChats.some((c) => isMainChat(c)) && (
          <MainChatEntry onNavigate={onNavigate} />
        )}
        {roots.length === 0 ? (
          <p className="px-2 py-4 text-sm text-[var(--dim)]">
            No threads yet. Start one — it stays under Main Chat here.
          </p>
        ) : (
          orderedRoots.map((chat) =>
            renderChat(chat, 0, rootGroup, orderedRoots.map((c) => c.id)),
          )
        )}
        {!reorder.arranging && roots.length > 0 && (
          <p className="px-2 pt-3 text-[11px] text-[var(--dim)]">
            Pinned threads keep their order, then last opened.
            Long-press a pinned thread to reorder pinned threads.
          </p>
        )}
      </nav>
              </>
            ),
          },
          archivedCount > 0 && {
            id: "archived",
            label: "Archived toggle",
            node: (
        <button
          type="button"
          aria-label={showArchived ? "Hide archived threads in sidebar" : "Show archived threads in sidebar"}
          className="flex w-full items-center gap-1.5 border-t border-[var(--border)] px-3 py-2 text-left text-xs text-[var(--dim)]"
          onClick={() => setShowArchived((v) => !v)}
        >
          <Archive size={13} />
          {showArchived ? "Hide" : "Show"} archived ({archivedCount})
        </button>
            ),
          },
        ]}
      />
      {reorder.dragClone}
    </aside>
  );
}

// ------------------------------------------------------------ chat list

// One chats list/grid: threads, cloths and tapestries are all
// entries in it. A cloth/tapestry is a folder you can talk
// to: its loom conversation routes messages automatically to
// the right thread inside, and looms never list as separate
// chats (an orphaned loom whose folder was unpicked stays
// listed so its receipts stay reachable). Dragging the 🧶
// onto a folder talks to that folder; tapping it opens the
// Omniloom, the folder over everything.
//
// One header row total (2026-12-30): [☰] Threads [🔍][⊟][🧶][↻][🤖][🐙][⋯]
// in a 48px sticky row with 36px targets, replacing the global
// bar + toolbar (search / view toggle / + New thread / sidebar) +
// filter row + sync row + help wall + Arrange/Reorganise rows
// that burned ~40% of the phone screen before the first card.
// 🔍 expands thread search across the row; ⊟ opens the view &
// filter sheet (show / sort / grid-list / split sidebar /
// arrange); 🧶 is the Omniloom, drag-to-file as before; ↻ carries
// a failed/blocked badge and opens the sync breakdown sheet
// (Sync now lives there); 🤖 agent communicae (Gang ↔ Nyx) and
// 🐙 GitHub sync sit back on this main top bar, mirroring the
// global bar's order; ⋯ holds exactly three: Reorganise, About
// (the old help wall) and Settings — no search-everything entry.
// Every pop-out off this row (⊟ / ↻ / ⋯ / About, and the 🐙 sync
// drawer) expands from the right side at the top, downward from
// the button itself — anchored under it, never a bottom sheet.
// Creating stays on the floating
// bottom-right pill — no duplicate + New thread here.
type ChatGridItem =
  | {
      id: number;
      w: number;
      h: number;
      kind: "cloth";
      cloth: Cloth;
      depth: number;
      parentName: string;
      /** Extract-out preview slot: the live place a cloth being
       *  dragged out of its parent will land. */
      preview?: boolean;
    }
  | {
      id: number;
      w: number;
      h: number;
      kind: "chat";
      node: Node;
      preview?: boolean;
    };

function chatGridKey(item: ChatGridItem): string {
  return item.kind === "cloth"
    ? `cloth:${item.cloth.id}`
    : `chat:${item.node.id}`;
}

function ChatList({
  sidebarOpen,
  onOpenSidebar,
}: {
  sidebarOpen: boolean;
  onOpenSidebar: () => void;
}) {
  const hub = useHub();
  const [filter, setFilter] = useState("");
  const [archiveFilter, setArchiveFilter] = useState<"active" | "archived" | "all">("active");
  const [view, setView] = useViewMode("chat", "list");
  const [sort, setSort] = useChatSort();
  // One-row header state: expanding search + the ⊟ / ↻ / ⋯ / ?
  // sheets. Arrange is entered from a sheet via this signal.
  const [searchOpen, setSearchOpen] = useState(false);
  const [viewSheetOpen, setViewSheetOpen] = useState(false);
  const [syncSheetOpen, setSyncSheetOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  // Each pop-out hangs from the button that opened it: captured
  // at tap time, the panel anchors top-right under that button
  // and expands downward from it (2026-12-30) — no bottom sheets
  // off this row. About reuses the ⋯ anchor it was reached from.
  const [viewAnchor, setViewAnchor] = useState<PopAnchor | null>(null);
  const [syncAnchor, setSyncAnchor] = useState<PopAnchor | null>(null);
  const [moreAnchor, setMoreAnchor] = useState<PopAnchor | null>(null);
  const [arrangeSignal, setArrangeSignal] = useState(0);
  // Handoff panel toggle for the not-synced-yet Main Chat slot only.
  // A synced Main Chat is a normal chat in the grid below.
  const [mainPanelOpen, setMainPanelOpen] = useState(false);
  // The cloth/tapestry whose detail is open under the grid, and
  // whether its settings are open inside that detail.
  const [selectedClothId, setSelectedClothId] = useState<number | null>(null);
  // The cloth/tapestry whose rename/edit sheet is open (every ⋯).
  const [settingsClothId, setSettingsClothId] = useState<number | null>(null);
  // The cloth/tapestry open full screen (expand icon), if any.
  const [fullscreenClothId, setFullscreenClothId] = useState<number | null>(null);
  const openFullscreen = (id: number) => {
    setSelectedClothId(id);
    setFullscreenClothId(id);
  };
  const openClothSettings = (id: number) => {
    setSelectedClothId(id);
    setSettingsClothId(id);
  };
  const selectCloth = (id: number) => {
    setSelectedClothId(id);
    window.setTimeout(() => {
      document
        .querySelector(`[data-cloth-detail-id="${id}"]`)
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 60);
  };
  const [chip, setChip] = useState<DragChip | null>(null);
  const tileActions = useNodeTileActions();
  const openRouter = useOpenRouter();
  // Dragging a thread onto a cloth files it there.
  const assignCloth = useMutation({
    mutationFn: (args: { nodeId: number; clothId: number | null }) =>
      api.assignThreadCloth(args),
    onSuccess: () => hub.refresh(),
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Filing failed."),
  });
  const syncAll = useMutation({
    mutationFn: () => api.requestTwoWaySync({}),
    onSuccess: (r) => {
      hub.notice(syncChatsNotice(r));
      hub.refresh();
    },
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Sync failed."),
  });
  const resizeCloth = useMutation({
    mutationFn: (args: { id: number; tileW?: number; tileH?: number; width?: number }) =>
      api.updateCloth(args),
    onSuccess: () => hub.refresh(),
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Resize failed."),
  });

  // A just-created cloth/tapestry (floating pill) selects itself in
  // the grid with its settings open in the detail below.
  usePendingClothSettings(hub.state.cloths, (id) => {
    openClothSettings(id);
  });
  const selectedCloth =
    hub.state.cloths.find((c) => c.id === selectedClothId) ?? null;
  const settingsCloth =
    hub.state.cloths.find((c) => c.id === settingsClothId) ?? null;
  // The Omniloom behind the 🧶 icon next to Sync threads.
  const omni = omniloomNode(hub.state);
  const fullscreenCloth =
    hub.state.cloths.find((c) => c.id === fullscreenClothId) ?? null;

  // Gang ↔ Nyx lives behind the top-bar communicae icon only.
  const all = hub.state.nodes.filter(
    (n) => n.kind === "chat" && !isAgentCommunicaeChat(n),
  );
  const q = filter.trim().toLowerCase();
  const clothIds = new Set(hub.state.cloths.map((c) => c.id));
  const filtered = all.filter(
    (c) =>
      (archiveFilter === "all" || (archiveFilter === "archived" ? c.archived : !c.archived)) &&
      // Looms are folders, not chats in the list: a scoped loom
      // is reached by talking to its cloth/tapestry, the
      // Omniloom by the 🧶 above the grid. Only an orphaned
      // loom (folder unpicked) lists, so receipts stay reachable
      // and it can be dragged onto a folder.
      (!isLoomNode(c) ||
        (loomTierOf(c) !== "omniloom" && !clothIds.has(loomClothIdOf(c)))) &&
      nodeDisplayTitle(c).toLowerCase().includes(q),
  );
  // True nesting: a thread filed in a cloth and a cloth nested
  // inside another appear as miniatures inside their parent
  // tile — not again as flat tiles. Pinned/Main threads stay
  // in the pinned block regardless, and a search shows
  // everything flat so anything is findable by name.
  const nestedAway = (c: Node): boolean => {
    if (q || archiveFilter === "archived") return false;
    if (chatPinRank(c) < 2) return false;
    if (isLoomNode(c)) return clothIds.has(loomClothIdOf(c));
    return clothIds.has(metaNum(c, "clothId"));
  };
  const visible = sortChats(filtered.filter((c) => !nestedAway(c)), sort);
  // Main Chat lists first as a normal chat tile; tapping it opens
  // the thread titled "Main Chat" like any other chat. Search /
  // archive filters stay honest and can hide it.
  const showMainEntry =
    !all.some((c) => isMainChat(c)) &&
    !filter.trim() &&
    archiveFilter !== "archived";

  const clothEntries = clothTree(hub.state.cloths).filter(
    ({ cloth }) =>
      archiveFilter !== "archived" &&
      (cloth.name.toLowerCase().includes(q) || cloth.kind.includes(q)) &&
      // Nested cloths live inside their parent tile as miniatures;
      // only roots list flat (search lists every match flat).
      (Boolean(q) || cloth.parentId === null || !clothIds.has(cloth.parentId)),
  );
  const chatItem = (node: Node): ChatGridItem => {
    const half = (v: number, max: number) =>
      Math.min(max, Math.max(0.5, Math.round((v || 1) * 2) / 2));
    const size = {
      w: half(metaNum(node, "tileW"), 4),
      h: half(metaNum(node, "tileH"), 3),
    };
    return { id: node.id, ...size, kind: "chat", node };
  };
  const clothItem = (entry: (typeof clothEntries)[number]): ChatGridItem => {
    // Border model: 1 is one square tile, 0.5 a quarter cell.
    // An empty cloth/tapestry defaults to one tile — including
    // one still carrying the old 2x1.5 default span (migration
    // 0022 resets those rows; this covers any that slip past).
    const empty = clothIsEmpty(hub.state, entry.cloth);
    const oldDefault = entry.cloth.tileW === 2 && entry.cloth.tileH === 1.5;
    return {
      id: -entry.cloth.id,
      w:
        empty && oldDefault
          ? 1
          : Math.min(4, Math.max(0.5, Math.round((entry.cloth.tileW || 1) * 2) / 2)),
      h:
        empty && oldDefault
          ? 1
          : Math.min(3, Math.max(0.5, Math.round((entry.cloth.tileH || 1) * 2) / 2)),
      kind: "cloth",
      cloth: entry.cloth,
      depth: entry.depth,
      parentName: entry.parentName,
    };
  };

  // Pinned block: Main Chat + pinned chats. Below it,
  // cloths/tapestries and the rest of the chats merge under the
  // chosen sort.
  const pinnedItems: ChatGridItem[] = visible
    .filter((c) => chatPinRank(c) < 2)
    .map(chatItem);
  const restBase: ChatGridItem[] = [
    ...clothEntries.map(clothItem),
    ...visible.filter((c) => chatPinRank(c) === 2).map(chatItem),
  ];
  const storedGridOrder = hub.state.layoutOrders["items:chat-grid"] ?? [];
  const restItems = ((): ChatGridItem[] => {
    if (sort.mode === "curated") {
      if (storedGridOrder.length === 0) {
        return sort.dir === "az" ? restBase : [...restBase].reverse();
      }
      const rank = new Map(storedGridOrder.map((key, i) => [key, i]));
      const ascending = [...restBase].sort((a, b) => {
        const ra = rank.get(chatGridKey(a));
        const rb = rank.get(chatGridKey(b));
        if (ra !== undefined && rb !== undefined) return ra - rb;
        // Unplaced entries (new since the arrangement) sit above the
        // manual block, like unplaced chats in curatedOrder.
        if ((ra !== undefined) !== (rb !== undefined)) {
          return ra !== undefined ? 1 : -1;
        }
        return restBase.indexOf(a) - restBase.indexOf(b);
      });
      return sort.dir === "az" ? ascending : ascending.reverse();
    }
    const nameOf = (item: ChatGridItem) =>
      item.kind === "cloth"
        ? item.cloth.name
        : nodeDisplayTitle(item.node);
    const dateOf = (item: ChatGridItem) =>
      item.kind === "cloth"
        ? sort.mode === "created"
          ? item.cloth.createdAt
          : item.cloth.updatedAt
        : sort.mode === "created"
          ? chatCreatedKey(item.node)
          : chatOpenedKey(item.node);
    const ascending = [...restBase].sort((a, b) =>
      sort.mode === "alpha"
        ? nameOf(a).localeCompare(nameOf(b), undefined, {
            sensitivity: "base",
            numeric: true,
          }) || restBase.indexOf(a) - restBase.indexOf(b)
        : dateOf(a).localeCompare(dateOf(b)) ||
          restBase.indexOf(a) - restBase.indexOf(b),
    );
    return sort.dir === "az" ? ascending : ascending.reverse();
  })();
  const gridItems = [...pinnedItems, ...restItems];

  // Drag commits keep the pinned block on top, whatever the drag
  // tried; the rest keeps its dragged relative order.
  const normalizeGridOrder = (ids: number[]): number[] => {
    const byId = new Map(gridItems.map((i) => [i.id, i]));
    const pinned: number[] = [];
    const rest: number[] = [];
    for (const id of ids) {
      const item = byId.get(id);
      if (item?.kind === "chat" && chatPinRank(item.node) < 2) pinned.push(id);
      else rest.push(id);
    }
    return [...pinned, ...rest];
  };


  // ------------------------------------------------ extract-out drag
  //
  // Dragging a cloth out of a tapestry (or a thread out of a
  // cloth) moves straight out to the place it is dragged to:
  // a clone follows the finger, a preview slot opens in this
  // grid at the dragged place with the other tiles gliding to
  // make room (TileGrid FLIP), and dropping commits the
  // unparent + that exact curated slot in one server write.
  // No interruption mid-drag, no dump at the bottom. Over a
  // valid new home's centre it nests/files instead; over its
  // current home's centre it is a no-op; from fullscreen/detail
  // background it lands beside its old parent.
  interface ExtractSnapshot {
    baseItems: ChatGridItem[];
    previewItem: ChatGridItem;
    rects: Map<number, { left: number; top: number; right: number; bottom: number }>;
    pinnedCount: number;
    gridWidth: number;
    halfColPx: number;
    halfRowPx: number;
    view: ViewMode;
  }
  interface ExtractState {
    info: ExtractDragInfo;
    x: number;
    y: number;
    mode: ExtractDragMode;
    insertIndex: number | null;
    dropped: boolean;
  }
  const [extract, setExtractState] = useState<ExtractState | null>(null);
  const extractRef = useRef<ExtractState | null>(null);
  const extractSnapRef = useRef<ExtractSnapshot | null>(null);
  const extractCloneRef = useRef<HTMLDivElement | null>(null);
  const chatGridWrapRef = useRef<HTMLDivElement | null>(null);
  const tileDragRef = useRef<{
    item: ChatGridItem;
    mode: "nest" | "insert" | "home";
    at: number;
  } | null>(null);
  const setExtract = (next: ExtractState | null) => {
    extractRef.current = next;
    setExtractState(next);
  };
  const latestRef = useRef({
    gridItems,
    all,
    cloths: hub.state.cloths,
    view,
    hub,
    setSort,
    chatItem,
    clothItem,
  });
  latestRef.current = {
    gridItems,
    all,
    cloths: hub.state.cloths,
    view,
    hub,
    setSort,
    chatItem,
    clothItem,
  };

  // Persist a displayed grid order as the curated order,
  // splicing the visible subset into the full mixed order so
  // filtered-out entries keep their places. With moveOut, the
  // unparent and the grid order commit in one server write, so
  // the item lands at its dragged slot and never flashes at
  // the bottom first.
  const persistDisplayOrder = (
    display: ChatGridItem[],
    moveOut?: ExtractDragInfo,
  ) => {
    const latest = latestRef.current;
    latest.setSort({ mode: "curated", dir: "az" });
    const displayKeys = display.map(chatGridKey);
    const fullKeys = [
      ...sortChats(
        latest.all.filter((c) => loomTierOf(c) !== "omniloom"),
        { mode: "curated", dir: "az" },
      ).map((c) => `chat:${c.id}`),
      ...clothTree(latest.cloths).map(({ cloth }) => `cloth:${cloth.id}`),
    ];
    const subset = new Set(displayKeys);
    let i = 0;
    const gridOrder = fullKeys.map((key) =>
      subset.has(key) ? (displayKeys[i++] ?? key) : key,
    );
    // Keep the chats' manual + drawer orders in step with the
    // chat subset of the arrangement.
    const displayChats = pinBlockIds(
      display.filter((d) => d.kind === "chat").map((d) => d.node.id),
      latest.all,
    );
    const fullChats = sortChats(latest.all, {
      mode: "curated",
      dir: "az",
    }).map((c) => c.id);
    const chatSubset = new Set(displayChats);
    let j = 0;
    const nextChats = pinBlockIds(
      fullChats.map((id) =>
        chatSubset.has(id) ? (displayChats[j++] ?? id) : id,
      ),
      latest.all,
    );
    const move = moveOut
      ? moveOut.kind === "cloth" && moveOut.cloth
        ? api.updateCloth({
            id: moveOut.cloth.id,
            parentId: null,
            gridOrder,
          })
        : moveOut.thread
          ? api.assignThreadCloth({
              nodeId: moveOut.thread.id,
              clothId: null,
              gridOrder,
            })
          : api.setLayoutOrder({ group: "items:chat-grid", ids: gridOrder })
      : api.setLayoutOrder({ group: "items:chat-grid", ids: gridOrder });
    void move
      .then(() => api.reorderNodes({ ids: nextChats }))
      .then(() => api.reorderDrawerChats({ ids: nextChats }))
      .then(() => {
        if (moveOut) {
          latest.hub.notice(
            moveOut.kind === "cloth"
              ? `“${moveOut.label}” moved out to the top level.`
              : `“${moveOut.label}” moved out to Threads.`,
          );
        }
        latest.hub.refresh();
      })
      .catch((e: unknown) => {
        setExtract(null);
        extractSnapRef.current = null;
        latest.hub.notice(
          e instanceof Error ? e.message : "Moving out failed.",
        );
      });
  };

  const extractInsertIndex = (
    snap: ExtractSnapshot,
    x: number,
    y: number,
  ): number => {
    const docX = x + window.scrollX;
    const docY = y + window.scrollY;
    let index = snap.baseItems.length;
    for (let i = 0; i < snap.baseItems.length; i++) {
      const item = snap.baseItems[i];
      const rect = item ? snap.rects.get(item.id) : undefined;
      if (!rect) continue;
      if (snap.view === "list") {
        if (docY < (rect.top + rect.bottom) / 2) {
          index = i;
          break;
        }
      } else if (
        docY < rect.top ||
        (docY <= rect.bottom && docX < (rect.left + rect.right) / 2)
      ) {
        index = i;
        break;
      }
    }
    return Math.min(
      snap.baseItems.length,
      Math.max(snap.pinnedCount, index),
    );
  };

  const extractHandlers: ExtractDragHandlers = {
    onStart: (info, x, y) => {
      const latest = latestRef.current;
      const key =
        info.kind === "cloth" && info.cloth
          ? `cloth:${info.cloth.id}`
          : info.thread
            ? `chat:${info.thread.id}`
            : "";
      const baseItems = latest.gridItems.filter(
        (item) => chatGridKey(item) !== key,
      );
      const previewItem: ChatGridItem =
        info.kind === "cloth" && info.cloth
          ? {
              ...latest.clothItem({
                cloth: info.cloth,
                depth: 0,
                parentName: "",
              }),
              id: -1000000 - info.cloth.id,
              preview: true,
            }
          : info.thread
            ? {
                ...latest.chatItem(info.thread),
                id: -2000000 - info.thread.id,
                preview: true,
              }
            : (baseItems[0] as ChatGridItem);
      const wrap = chatGridWrapRef.current;
      const root = wrap?.querySelector<HTMLElement>("[data-grid-root]");
      const rects = new Map<
        number,
        { left: number; top: number; right: number; bottom: number }
      >();
      for (const item of baseItems) {
        const el = wrap?.querySelector<HTMLElement>(
          `[data-tile-id="${item.id}"]`,
        );
        if (!el) continue;
        const r = el.getBoundingClientRect();
        rects.set(item.id, {
          left: r.left + window.scrollX,
          top: r.top + window.scrollY,
          right: r.right + window.scrollX,
          bottom: r.bottom + window.scrollY,
        });
      }
      const gridWidth = root?.clientWidth ?? window.innerWidth;
      const cols =
        root && latest.view === "grid"
          ? getComputedStyle(root).gridTemplateColumns.split(" ").length
          : 6;
      const firstRect = baseItems
        .map((item) => rects.get(item.id))
        .find((r) => r !== undefined);
      const firstItem = baseItems.find((item) => rects.has(item.id));
      extractSnapRef.current = {
        baseItems,
        previewItem,
        rects,
        pinnedCount: baseItems.filter(
          (item) => item.kind === "chat" && chatPinRank(item.node) < 2,
        ).length,
        gridWidth,
        halfColPx: gridWidth / Math.max(1, cols),
        halfRowPx:
          firstRect && firstItem
            ? (firstRect.bottom - firstRect.top) / Math.max(1, firstItem.h * 2)
            : 66,
        view: latest.view,
      };
      setExtract({ info, x, y, mode: "home", insertIndex: null, dropped: false });
    },
    onMove: (info, x, y) => {
      const snap = extractSnapRef.current;
      const stack = document.elementsFromPoint(x, y);
      const inFullscreen = stack.some((el) =>
        el.closest('[data-ungroup-drop][role="dialog"]'),
      );
      let clothEl: HTMLElement | null = null;
      for (const el of stack) {
        const candidate = el.closest<HTMLElement>("[data-cloth-drop-id]");
        if (!candidate) continue;
        // The dragged miniature and everything inside it are
        // not drop targets; the parent behind it is.
        if (
          info.sourceEl &&
          (candidate === info.sourceEl || info.sourceEl.contains(candidate))
        ) {
          continue;
        }
        clothEl = candidate;
        break;
      }
      const clothId = clothEl ? Number(clothEl.dataset.clothDropId) : NaN;
      let mode: ExtractDragMode;
      let highlight: HTMLElement | null = null;
      // Still over the dragged miniature itself: home, whatever
      // zone of the parent that is — the preview slot only opens
      // once the finger actually moves out of it, so the parent
      // never shifts under the finger mid-gesture.
      const sourceRect = info.sourceEl?.getBoundingClientRect();
      const overSource =
        sourceRect !== undefined &&
        x >= sourceRect.left &&
        x <= sourceRect.right &&
        y >= sourceRect.top &&
        y <= sourceRect.bottom;
      if (overSource && !inFullscreen) {
        mode = "home";
        highlight =
          clothEl && clothId === info.homeClothId ? clothEl : null;
      } else if (inFullscreen) {
        if (clothEl && info.validClothIds.has(clothId)) {
          mode = "nest";
          highlight = clothEl;
        } else {
          mode = info.homeClothId !== null ? "fallback" : "home";
        }
      } else if (
        clothEl &&
        clothId === info.homeClothId &&
        inCentreZone(clothEl, x, y)
      ) {
        mode = "home";
        highlight = clothEl;
      } else if (
        clothEl &&
        info.validClothIds.has(clothId) &&
        inCentreZone(clothEl, x, y)
      ) {
        mode = "nest";
        highlight = clothEl;
      } else {
        // Cloth edges, thread tiles, grid background and beyond
        // the grid all slot in at the dragged place — except a
        // drop on the detail panel the item was dragged from,
        // which keeps the old move-out-beside-parent meaning.
        const detailEl = stack
          .map((el) => el.closest<HTMLElement>("[data-ungroup-drop]"))
          .find((el) => el !== null && !el.hasAttribute("role"));
        const sourceDetail = info.sourceEl?.closest("[data-ungroup-drop]");
        const overTile = stack.some((el) => el.closest("[data-tile-id]"));
        mode =
          detailEl && sourceDetail && detailEl === sourceDetail && !overTile
            ? "fallback"
            : "insert";
      }
      // A pinned/Main thread stays in the pinned block wherever
      // it is dropped; no slot preview promises otherwise.
      if (
        mode === "insert" &&
        info.thread &&
        chatPinRank(info.thread) < 2
      ) {
        mode = "fallback";
      }
      const insertIndex =
        mode === "insert" && snap ? extractInsertIndex(snap, x, y) : null;
      const prev = extractRef.current;
      if (
        !prev ||
        prev.info !== info ||
        prev.mode !== mode ||
        prev.insertIndex !== insertIndex
      ) {
        setExtract({ info, x, y, mode, insertIndex, dropped: false });
      } else if (extractCloneRef.current) {
        // Clone follows the finger without re-rendering the grid.
        extractCloneRef.current.style.left = `${x}px`;
        extractCloneRef.current.style.top = `${y}px`;
      }
      return { mode, highlight };
    },
    onDrop: (info, x, y, mode) => {
      if (mode === "home" || mode === "nest") return true;
      const snap = extractSnapRef.current;
      if (!snap) return false;
      const realItem: ChatGridItem =
        snap.previewItem.kind === "cloth"
          ? { ...snap.previewItem, id: -snap.previewItem.cloth.id, preview: false }
          : { ...snap.previewItem, id: snap.previewItem.node.id, preview: false };
      let display: ChatGridItem[];
      if (mode === "insert") {
        const index =
          extractRef.current?.insertIndex ??
          extractInsertIndex(snap, x, y);
        display = [
          ...snap.baseItems.slice(0, index),
          realItem,
          ...snap.baseItems.slice(index),
        ];
      } else {
        // Fallback: beside its old parent (or the nearest
        // ancestor shown at the top level), never the bottom.
        const latest = latestRef.current;
        let ancestorId = info.homeClothId;
        let at = -1;
        while (ancestorId !== null && at < 0) {
          at = snap.baseItems.findIndex(
            (item) => item.kind === "cloth" && item.cloth.id === ancestorId,
          );
          if (at < 0) {
            ancestorId =
              latest.cloths.find((c) => c.id === ancestorId)?.parentId ??
              null;
          }
        }
        const index = at >= 0 ? at + 1 : snap.pinnedCount;
        display = [
          ...snap.baseItems.slice(0, index),
          realItem,
          ...snap.baseItems.slice(index),
        ];
      }
      // Keep the preview slot landed until the refreshed state
      // shows the real tile there — no gap, no flash elsewhere.
      const prev = extractRef.current;
      if (prev) setExtract({ ...prev, dropped: true });
      window.setTimeout(() => {
        if (extractRef.current?.info === info) {
          setExtract(null);
          extractSnapRef.current = null;
        }
      }, 5000);
      persistDisplayOrder(display, info);
      return true;
    },
    onEnd: () => {
      if (extractRef.current?.dropped) return;
      setExtract(null);
      extractSnapRef.current = null;
    },
  };

  // The dropped preview clears once refreshed state shows the
  // item at the top level (its real tile takes the slot).
  useEffect(() => {
    if (!extract?.dropped) return;
    const { info } = extract;
    const landed =
      info.kind === "cloth" && info.cloth
        ? hub.state.cloths.find((c) => c.id === info.cloth?.id)
            ?.parentId === null
        : info.thread
          ? !metaNum(
              hub.state.nodes.find((n) => n.id === info.thread?.id) ??
                info.thread,
              "clothId",
            )
          : true;
    if (landed) {
      setExtract(null);
      extractSnapRef.current = null;
    }
    // setExtract is a stable local wrapper over refs/state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extract, hub.state]);

  const displayItems: ChatGridItem[] =
    extract &&
    extract.mode === "insert" &&
    extract.insertIndex !== null &&
    extractSnapRef.current
      ? [
          ...extractSnapRef.current.baseItems.slice(0, extract.insertIndex),
          extractSnapRef.current.previewItem,
          ...extractSnapRef.current.baseItems.slice(extract.insertIndex),
        ]
      : gridItems;

  const archiveOptions = [
    ["active", "Active"],
    ["archived", `Archived (${all.filter((c) => c.archived).length})`],
    ["all", "All incl. archived"],
  ] as const;

  // Sync badge: red failed count wins, else amber blocked, else a
  // syncing dot. The full breakdown lives in the ↻ sheet.
  const sync = hub.state.sync;
  const syncFailed = sync.chatSyncFailed + sync.failedOutbound;
  const syncBadge =
    syncFailed > 0
      ? { count: syncFailed, background: "#b3261e" }
      : sync.chatSyncBlocked > 0
        ? { count: sync.chatSyncBlocked, background: "#b45309" }
        : null;
  const syncing =
    syncAll.isPending || sync.chatSyncActive > 0 || Boolean(sync.chatSyncPendingAt);

  const flipSort = () =>
    setSort({ mode: sort.mode, dir: sort.dir === "az" ? "za" : "az" });
  const pickSort = (mode: ChatSortMode) => {
    if (mode === sort.mode) {
      flipSort();
    } else {
      const opt = CHAT_SORT_OPTIONS.find((o) => o.mode === mode);
      setSort({ mode, dir: opt?.natural ?? "az" });
    }
  };
  const startArrange = () => {
    setViewSheetOpen(false);
    setMoreSheetOpen(false);
    setArrangeSignal((s) => s + 1);
  };

  // 34px targets: eight icons plus the Threads title only fit a
  // 390px row at this size (36px truncated the title to "Thr…").
  const headerBtn =
    "relative grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]";
  const sheetLabel =
    "mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--dim)]";
  const sheetRow =
    "flex w-full items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--raised)] px-3 py-2.5 text-left text-sm font-medium text-[var(--text)] disabled:opacity-50";

  return (
    <ExtractDragContext.Provider value={extractHandlers}>
    {/* Fullscreen first in DOM order: its back/◀/▶ controls lead
        the tab order while it covers the list. */}
    {fullscreenCloth && (
      <ClothFullscreen
        key={fullscreenCloth.id}
        cloth={fullscreenCloth}
        view={view}
        onViewChange={setView}
        onBack={() => setFullscreenClothId(null)}
        onCycle={openFullscreen}
        onOpenSettings={openClothSettings}
        onChip={setChip}
      />
    )}
    {/* The one row. Yields while search-everything is open: the
        global bar shows then, so there is still exactly one row. */}
    {!hub.globalSearchOpen && (
      <header className="sticky top-0 z-30 -mx-4 bg-[var(--bg)]/95 px-2 pt-safe backdrop-blur">
        <div className="flex h-12 items-center gap-0.5">
          {searchOpen ? (
            <form
              role="search"
              className="flex min-w-0 flex-1 items-center gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                setSearchOpen(false);
              }}
            >
              <div className="relative min-w-0 flex-1">
                <Search
                  size={16}
                  aria-hidden
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--dim)]"
                />
                <input
                  autoFocus
                  aria-label="Search threads, cloths and tapestries"
                  placeholder="Search threads, cloths, tapestries…"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setSearchOpen(false);
                  }}
                  enterKeyHint="search"
                  className="h-9 w-full rounded-full border border-[var(--accent)] bg-[var(--surface)] pl-9 pr-3 text-base text-[var(--text)] outline-none"
                />
              </div>
              <button
                type="button"
                aria-label="Close search and clear filter"
                title="Close search"
                className={headerBtn}
                onClick={() => {
                  setFilter("");
                  setSearchOpen(false);
                }}
              >
                <X size={16} aria-hidden />
              </button>
            </form>
          ) : (
            <>
              <button
                type="button"
                aria-label="Open main menu"
                aria-controls="muse-main-drawer"
                title="Main menu"
                className={headerBtn}
                onClick={hub.openDrawer}
              >
                <Menu size={18} aria-hidden />
              </button>
              <h1 className="font-display min-w-0 shrink truncate pl-1 text-base font-extrabold text-[var(--text)] sm:text-lg">
                Threads
              </h1>
              <div className="min-w-0 flex-1" aria-hidden />
              <button
                type="button"
                aria-label={
                  filter.trim()
                    ? `Search threads, cloths and tapestries — currently filtering “${filter.trim()}”. Expand search`
                    : "Search threads, cloths and tapestries"
                }
                aria-expanded={false}
                title="Search"
                className={headerBtn}
                onClick={() => setSearchOpen(true)}
              >
                <Search size={17} aria-hidden />
                {filter.trim() && (
                  <span
                    aria-hidden
                    className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--bg)]"
                    style={{ background: "var(--accent)" }}
                  />
                )}
              </button>
              <button
                type="button"
                aria-label="View and filter threads"
                aria-haspopup="dialog"
                aria-expanded={viewSheetOpen}
                title="View & filter"
                className={headerBtn}
                onClick={(e) => {
                  setViewAnchor(popAnchorFrom(e.currentTarget));
                  setViewSheetOpen(true);
                }}
              >
                <SlidersHorizontal size={17} aria-hidden />
                {archiveFilter !== "active" && (
                  <span
                    aria-hidden
                    className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--bg)]"
                    style={{ background: "var(--accent)" }}
                  />
                )}
              </button>
              <LoomIconButton
                clothId={null}
                active={Boolean(omni)}
                size={34}
                onChip={setChip}
                label={
                  omni
                    ? "Talk to the Omniloom — routes automatically across every folder"
                    : "Talk to the Omniloom — routes automatically across every folder (creates it)"
                }
              />
              <button
                type="button"
                aria-label={`Sync threads — ${chatSyncHeadline(hub.state)}. Open sync breakdown`}
                aria-haspopup="dialog"
                aria-expanded={syncSheetOpen}
                title="Sync threads"
                className={headerBtn}
                onClick={(e) => {
                  setSyncAnchor(popAnchorFrom(e.currentTarget));
                  setSyncSheetOpen(true);
                }}
              >
                <RefreshCw
                  size={17}
                  aria-hidden
                  className={syncAll.isPending ? "pending-dot" : undefined}
                />
                {syncBadge ? (
                  <span
                    aria-hidden
                    className="font-mono2 absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full px-0.5 text-[10px] font-bold text-white"
                    style={{ background: syncBadge.background }}
                  >
                    {syncBadge.count}
                  </span>
                ) : syncing ? (
                  <span
                    aria-hidden
                    className="pending-dot absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--bg)]"
                    style={{ background: "var(--teal)" }}
                  />
                ) : null}
              </button>
              <button
                type="button"
                aria-label={`Automatic agent communicae ${hub.agentCommunicaeOn ? "on" : "off"} — open Gang ↔ Nyx agent-only chat`}
                title={`Automatic agent communicae ${hub.agentCommunicaeOn ? "on" : "off"} — Gang ↔ Nyx`}
                disabled={hub.agentChatPending}
                className={`${headerBtn} disabled:opacity-50`}
                style={{
                  borderColor: hub.agentCommunicaeOn ? "var(--teal)" : "var(--border)",
                  color: hub.agentCommunicaeOn ? "var(--teal)" : "var(--dim)",
                }}
                onClick={hub.openAgentChat}
              >
                <BotMessageSquare
                  size={17}
                  aria-hidden
                  className={hub.agentChatPending ? "pending-dot" : undefined}
                />
                <span
                  aria-hidden
                  className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--bg)]"
                  style={{
                    background: hub.agentCommunicaeOn ? "var(--teal)" : "var(--dim)",
                  }}
                />
              </button>
              <button
                type="button"
                aria-label={`GitHub sync and work queue — open sync drawer${
                  sync.gangQueueOpen > 0 ? `, ${sync.gangQueueOpen} open` : ", queue empty"
                }`}
                title="GitHub sync · Work Queue"
                className={headerBtn}
                onClick={(e) => hub.openWorkQueueSync(popCenterX(e.currentTarget))}
              >
                <Github size={18} aria-hidden />
                {sync.gangQueueOpen > 0 && (
                  <span
                    aria-hidden
                    className="font-mono2 absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full px-0.5 text-[10px] font-bold text-white"
                    style={{ background: "#8A6D1F" }}
                  >
                    {sync.gangQueueOpen}
                  </span>
                )}
              </button>
              <button
                type="button"
                aria-label="More thread actions"
                aria-haspopup="dialog"
                aria-expanded={moreSheetOpen}
                title="More"
                className={headerBtn}
                onClick={(e) => {
                  setMoreAnchor(popAnchorFrom(e.currentTarget, 320));
                  setMoreSheetOpen(true);
                }}
              >
                <MoreHorizontal size={18} aria-hidden />
              </button>
            </>
          )}
        </div>
      </header>
    )}

    {viewSheetOpen && (
      <Sheet title="View & filter" anchor={viewAnchor} onClose={() => setViewSheetOpen(false)}>
        <div className="flex flex-col gap-4">
          <div>
            <h3 className={sheetLabel}>Show</h3>
            <div
              role="group"
              aria-label="Filter chats by archived"
              className="flex flex-wrap gap-1.5"
            >
              {archiveOptions.map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-label={`Show ${label.toLowerCase()} threads`}
                  aria-pressed={archiveFilter === value}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                    archiveFilter === value
                      ? "bg-[var(--text)] text-[var(--bg)]"
                      : "border border-[var(--border)] text-[var(--dim)]"
                  }`}
                  onClick={() => setArchiveFilter(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <h3 className={sheetLabel}>
              Sort — {chatSortLabel(sort)} {sort.dir === "az" ? "A>Z" : "Z>A"}
            </h3>
            <div className="flex flex-col gap-1.5" role="group" aria-label="Sort threads by">
              {CHAT_SORT_OPTIONS.map((opt) => {
                const selected = opt.mode === sort.mode;
                return (
                  <button
                    key={opt.mode}
                    type="button"
                    aria-pressed={selected}
                    aria-label={
                      selected
                        ? `${opt.label}, selected. Select again to reverse direction to ${sort.dir === "az" ? "Z>A" : "A>Z"}`
                        : `Sort threads by ${opt.label}`
                    }
                    className={sheetRow}
                    onClick={() => pickSort(opt.mode)}
                  >
                    <span className="flex w-4 shrink-0 justify-center" aria-hidden>
                      {selected && <Check size={14} />}
                    </span>
                    <span className="min-w-0 flex-1">{opt.label}</span>
                    {selected && (
                      <span className="font-mono2 shrink-0 text-xs text-[var(--accent)]">
                        {sort.dir === "az" ? "A>Z" : "Z>A"}
                      </span>
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                aria-label={`Reverse sort direction, currently ${sort.dir === "az" ? "A>Z" : "Z>A"}`}
                className={sheetRow}
                onClick={flipSort}
              >
                <ArrowUpDown size={15} aria-hidden className="shrink-0 text-[var(--dim)]" />
                <span className="min-w-0 flex-1">Reverse direction</span>
                <span className="font-mono2 shrink-0 text-xs font-bold text-[var(--accent)]">
                  {sort.dir === "az" ? "A>Z → Z>A" : "Z>A → A>Z"}
                </span>
              </button>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3">
            <h3 className={`${sheetLabel} mb-0`}>View</h3>
            <ViewToggle view={view} onChange={setView} label="Threads" />
          </div>
          <button
            type="button"
            aria-label="Open thread sidebar"
            aria-expanded={sidebarOpen}
            aria-controls="muse-threads-drawer"
            className={`${sheetRow} lg:hidden`}
            onClick={() => {
              setViewSheetOpen(false);
              onOpenSidebar();
            }}
          >
            <PanelRight size={16} aria-hidden className="shrink-0 text-[var(--dim)]" />
            <span className="min-w-0 flex-1">Split — threads sidebar</span>
          </button>
          <button
            type="button"
            aria-label="Reorganise threads, cloths and tapestries: hold the first tile so its move and resize buttons appear"
            className={sheetRow}
            onClick={startArrange}
          >
            <Move size={16} aria-hidden className="shrink-0 text-[var(--dim)]" />
            <span className="min-w-0 flex-1">
              Arrange
              <span className="block text-xs font-normal text-[var(--dim)]">
                Long-press any tile to drag it — or tap here to hold the
                first tile for its move/resize buttons.
              </span>
            </span>
          </button>
        </div>
      </Sheet>
    )}

    {syncSheetOpen && (
      <Sheet title="Thread sync" anchor={syncAnchor} onClose={() => setSyncSheetOpen(false)}>
        <div className="flex flex-col gap-3">
          <p className="text-sm font-semibold text-[var(--text)]">
            {chatSyncHeadline(hub.state)}
          </p>
          <p className="flex items-start gap-2 text-sm text-[var(--text)]">
            <Link2 size={16} className="mt-0.5 shrink-0" style={{ color: "var(--teal)" }} />
            <span>
              <strong>Two-way sync</strong> — {sync.linkedChats} linked thread
              {sync.linkedChats === 1 ? "" : "s"}, {sync.peerChats} peer
              thread{sync.peerChats === 1 ? "" : "s"},{" "}
              {all.filter((c) => !c.archived && !isLinkedChat(c) && !peerOf(c)).length}{" "}
              local-only
              {sync.communicaeChats > 0
                ? `, Gang ↔ Nyx communicae ${sync.communicaeChats} (agent-only, top bar)`
                : ""}
              .
              {sync.failedOutbound > 0
                ? " Open the thread and tap Retry for failed messages."
                : ""}
              {sync.chatDiscoveryPendingAt
                ? " Checking for new threads…"
                : sync.chatsSyncedAt
                  ? ` Thread list checked ${timeAgo(sync.chatsSyncedAt)}${sync.chatsAddedLast ? ` (+${sync.chatsAddedLast} new)` : ""}.`
                  : ""}
              {sync.chatSyncPendingAt
                ? Date.now() - Date.parse(sync.chatSyncPendingAt) >
                  15 * 60 * 1000
                  ? ` Thread sync requested ${timeAgo(sync.chatSyncPendingAt)} with no finish yet — sync now to retry.`
                  : " Thread sync in progress…"
                : ""}
            </span>
          </p>
          <button
            type="button"
            aria-label="Sync threads: sync all linked and peer threads both ways"
            className={`${primaryBtn} flex w-full items-center justify-center gap-2`}
            disabled={syncAll.isPending}
            onClick={() => syncAll.mutate()}
          >
            <RefreshCw
              size={16}
              aria-hidden
              className={syncAll.isPending ? "pending-dot" : undefined}
            />
            {syncAll.isPending ? "Syncing…" : "Sync threads now"}
          </button>
          <p className="text-xs text-[var(--dim)]">
            A Space can't reach Muse chats or other Muses directly, so your Muse
            agent bridges: messages you send in a linked/peer thread queue here,
            the agent delivers them and confirms per message, and replies import
            back. Sync runs on send, on open, on Sync threads now, and on a schedule.
            Recipients are picked when a thread starts and can change any time
            inside it — adding someone queues the thread log for them on joining.
            A thread started here is local-only until you open it and tap{" "}
            <strong>Link</strong> — your agent creates a real side chat for it (or
            attaches an existing one), then messages deliver there two-way.
          </p>
        </div>
      </Sheet>
    )}

    {moreSheetOpen && (
      <Sheet title="Threads — more" anchor={moreAnchor} width={320} onClose={() => setMoreSheetOpen(false)}>
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            aria-label="Reorganise threads, cloths and tapestries: hold the first tile so its move and resize buttons appear"
            className={sheetRow}
            onClick={startArrange}
          >
            <ArrowUpDown size={16} aria-hidden className="shrink-0 text-[var(--dim)]" />
            <span className="min-w-0 flex-1">
              Reorganise
              <span className="block text-xs font-normal text-[var(--dim)]">
                Long-press any tile to drag it — or tap here to hold the
                first tile for its move/resize buttons
              </span>
            </span>
          </button>
          <button
            type="button"
            aria-label="About: cloths, tapestries, looms and gestures"
            className={sheetRow}
            onClick={() => {
              setMoreSheetOpen(false);
              setHelpOpen(true);
            }}
          >
            <HelpCircle size={16} aria-hidden className="shrink-0 text-[var(--dim)]" />
            <span className="min-w-0 flex-1">
              About
              <span className="block text-xs font-normal text-[var(--dim)]">
                Cloths, looms &amp; gestures
              </span>
            </span>
          </button>
          <button
            type="button"
            aria-label="Settings"
            className={sheetRow}
            onClick={() => {
              setMoreSheetOpen(false);
              hub.go("settings");
            }}
          >
            <Settings size={16} aria-hidden className="shrink-0 text-[var(--dim)]" />
            <span className="min-w-0 flex-1">Settings</span>
          </button>
        </div>
      </Sheet>
    )}
    {helpOpen && (
      <Sheet title="About Threads" anchor={moreAnchor} onClose={() => setHelpOpen(false)}>
        <div className="flex flex-col gap-3 text-sm text-[var(--text)]">
          <p>
            A cloth is a folder you can talk to: just a rounded border
            around its threads, a tapestry a further (double) border
            around cloths — no header, no fill. Threads default to
            square tiles, the current width with the equivalent
            height, inside a cloth exactly as outside it. An empty
            cloth or tapestry is one tile; filing a thread in or
            nesting a cloth in grows the border to wrap its contents
            (search still finds everything flat). Contents follow
            the view — a list in list view, a grid in grid view.
          </p>
          <p>
            Cloths and tapestries have a little ∨ tab at the top
            centre of their border: tap it and the folder's title
            and icons expand downward (talk, detail, full screen,
            thread dots, ⋯ edit); its name labels the bottom, its
            🧶 sits on the top-left corner. Threads are the base
            and stay the old way — no tab, their title, buttons
            (details and ⋯) and an icon persistently on the face,
            inside a cloth exactly as outside it. Slight rounded
            corners, minimal padding, and cells bounce a little
            when resized or repositioned.
          </p>
          <p>
            Looms are folders, not separate chats: talk to a cloth
            or tapestry (its 🧶, its name, or the tab panel's talk
            icon) and each message routes automatically to the
            relevant thread inside, receipted in the folder. The
            🧶 in the header is the Omniloom, the folder over
            everything; drag it onto any folder to talk to that one
            instead. The ultimate condensed form: shrink a cloth to
            a quarter grid cell (0.5×0.5) and it becomes just its
            border with the loom centred, optionally ringed by a
            little dot for each thread inside — tap a dot to open
            that thread, the loom or name to talk to the group.
          </p>
          <p>
            Long-press anywhere on a thread to move it (its
            bottom-right corner long-presses into resize); for a
            cloth or tapestry, long-press its title — the folder
            name, or the title in its tab panel. No reorganise
            mode, no Done button: the held cell gets the accent
            outline and its resize button appears at its
            bottom-right. Drag a thread onto a cloth's
            centre to file it, a cloth onto a cloth/tapestry's
            centre to nest it. Drag either straight out of its
            parent to the place you want it — the other tiles
            rearrange to make room and it lands exactly there, not
            at the bottom; cloth edges slot in beside instead of
            nesting. Release after a still long-press and it stays
            held so you can grab its resize button; tap anywhere
            else to let go. The grid is 3 wide: 1 is one square
            tile and everything — nested threads and cloths
            included — resizes down to 0.5, a quarter cell.
          </p>
          <p className="text-xs text-[var(--dim)]">
            Header: 🔍 searches threads, cloths and tapestries; ⊟ holds
            show / sort / grid-list / split / arrange; ↻ shows the sync
            breakdown and Sync threads now; the bot icon opens the
            Gang ↔ Nyx agent communicae and the GitHub icon opens
            GitHub sync · Work Queue; ⋯ holds Reorganise, About and
            Settings. New threads, cloths and tapestries start from
            the floating + pill, bottom-right.
          </p>
        </div>
      </Sheet>
    )}

    <div
      ref={chatGridWrapRef}
      className="mt-2 flex flex-col gap-2"
      onPointerDownCapture={() => {
        // A fresh press clears any stale tile-drag mode, so a
        // move-button tap can never inherit a drag-out commit.
        tileDragRef.current = null;
      }}
    >
              {showMainEntry && (
                <div className="overflow-hidden rounded-[var(--radius)] border border-[var(--accent)] bg-[var(--surface)]">
                  <MainChatEntry
                    variant="tile"
                    onOpenPanel={() => setMainPanelOpen((v) => !v)}
                  />
                  {mainPanelOpen && (
                    <div className="border-t border-[var(--border)] p-3">
                      <MainChatPanel onCollapse={() => setMainPanelOpen(false)} />
                    </div>
                  )}
                </div>
              )}
              {gridItems.length === 0 && !showMainEntry ? (
                <EmptyState
                  title={archiveFilter === "archived" ? "No archived threads" : "No threads here yet"}
                  body="Start one — pick its recipients (Gang, or another Muse/person) and every message routes accordingly. Sync also pulls your real Muse chats in as threads. Cloths and tapestries you make list here too, with the loom to drag onto them."
                  actionLabel={archiveFilter === "archived" ? undefined : "Start a thread"}
                  onAction={archiveFilter === "archived" ? undefined : () => hub.createIn("chat")}
                />
              ) : gridItems.length === 0 ? (
                <p className="text-sm text-[var(--dim)]">
                  No other threads yet — pinned and recent threads will list here.
                </p>
              ) : (
                <TileGrid
                  items={displayItems}
                  view={view}
                  units={3}
                  // Arrow tabs + title pickup are for cloths/
                  // tapestries; threads long-press anywhere.
                  titleHandleOnly={(t) => t.kind === "cloth"}
                  arrange={!extract}
                  animateLayout={Boolean(extract)}
                  arrangeSignal={arrangeSignal}
                  label="Threads, cloths and tapestries"
                  normalizeOrder={normalizeGridOrder}
                  onReorder={(ids) => {
                    const byId = new Map(gridItems.map((i) => [i.id, i]));
                    const display = normalizeGridOrder(ids)
                      .map((id) => byId.get(id))
                      .filter((i): i is ChatGridItem => Boolean(i));
                    // A nested cloth/thread (shown flat in search)
                    // dragged to a slot — cloth edges, thread
                    // tiles, grid background — moves out to that
                    // exact slot in the same commit, not the
                    // bottom. Centre drops nest/file instead and
                    // never reach onReorder.
                    const drag = tileDragRef.current;
                    tileDragRef.current = null;
                    const dragged =
                      drag &&
                      drag.mode === "insert" &&
                      Date.now() - drag.at < 1500
                        ? drag.item
                        : null;
                    const moveOut: ExtractDragInfo | undefined =
                      dragged?.kind === "cloth" &&
                      dragged.cloth.parentId !== null
                        ? {
                            kind: "cloth",
                            cloth: dragged.cloth,
                            label: dragged.cloth.name,
                            sublabel: dragged.cloth.kind,
                            homeClothId: dragged.cloth.parentId,
                            validClothIds: new Set(),
                            sourceEl: null,
                            sourceRect: { left: 0, top: 0, width: 0, height: 0 },
                            grabFracX: 0.5,
                            grabFracY: 0.5,
                          }
                        : dragged?.kind === "chat" &&
                            !isLoomNode(dragged.node) &&
                            metaNum(dragged.node, "clothId")
                          ? {
                              kind: "thread",
                              thread: dragged.node,
                              label: nodeDisplayTitle(dragged.node),
                              sublabel: "thread",
                              homeClothId: metaNum(dragged.node, "clothId"),
                              validClothIds: new Set(),
                              sourceEl: null,
                              sourceRect: { left: 0, top: 0, width: 0, height: 0 },
                              grabFracX: 0.5,
                              grabFracY: 0.5,
                            }
                          : undefined;
                    persistDisplayOrder(display, moveOut);
                  }}
                  onResize={(t, w, h) => {
                    if (t.kind === "chat") tileActions.onResizeNode(t.node, w, h);
                    else
                      resizeCloth.mutate({ id: t.cloth.id, tileW: w, tileH: h });
                  }}
                  rowWidthOf={(t) =>
                    t.kind === "chat" ? rowWidth(t.node) : t.cloth.width
                  }
                  onRowWidth={(t, pct) => {
                    if (t.kind === "chat") tileActions.onRowWidthNode(t.node, pct);
                    else resizeCloth.mutate({ id: t.cloth.id, width: pct });
                  }}
                  itemLabel={(t) =>
                    t.kind === "chat"
                      ? `thread ${nodeDisplayTitle(t.node)}`
                      : `${t.cloth.kind} ${t.cloth.name}`
                  }
                  externalDrop={{
                    selector: "[data-cloth-drop-id]",
                    resolveTarget: (t, x, y) => {
                      const mark = (mode: "nest" | "insert" | "home") => {
                        tileDragRef.current = { item: t, mode, at: Date.now() };
                      };
                      const stack = document.elementsFromPoint(x, y);
                      let clothEl: HTMLElement | null = null;
                      for (const el of stack) {
                        const candidate =
                          el.closest<HTMLElement>("[data-cloth-drop-id]");
                        if (!candidate) continue;
                        // Skip the dragged tile itself and the
                        // miniatures inside it.
                        const tileEl =
                          candidate.closest<HTMLElement>("[data-tile-id]");
                        if (tileEl && Number(tileEl.dataset.tileId) === t.id) {
                          continue;
                        }
                        clothEl = candidate;
                        break;
                      }
                      if (!clothEl) {
                        mark("insert");
                        return null;
                      }
                      const clothId = Number(clothEl.dataset.clothDropId);
                      if (!Number.isFinite(clothId)) {
                        mark("insert");
                        return null;
                      }
                      // Router tiles drop anywhere on a cloth to
                      // make/open its router.
                      if (t.kind === "chat" && isLoomNode(t.node)) {
                        mark("nest");
                        return clothEl;
                      }
                      const homeId =
                        t.kind === "cloth"
                          ? t.cloth.parentId
                          : metaNum(t.node, "clothId") || null;
                      if (clothId === homeId) {
                        if (inCentreZone(clothEl, x, y)) {
                          mark("home");
                          return { el: clothEl, block: true };
                        }
                        mark("insert");
                        return null;
                      }
                      const validHome =
                        t.kind === "cloth"
                          ? clothId !== t.cloth.id &&
                            !(t.cloth.kind === "tapestry" &&
                              clothEl.dataset.clothKind !== "tapestry") &&
                            !descendantClothIds(hub.state.cloths, t.cloth.id).has(clothId)
                          : clothEl.dataset.clothKind === "cloth" &&
                            clothId !== metaNum(t.node, "clothId");
                      // Centre nests/files; edges slot in beside,
                      // rearranging the other tiles to make room.
                      if (validHome && inCentreZone(clothEl, x, y)) {
                        mark("nest");
                        return clothEl;
                      }
                      mark("insert");
                      return null;
                    },
                    isValid: (t, el) => {
                      const clothId = Number(el.dataset.clothDropId);
                      if (!Number.isFinite(clothId)) return false;
                      if (t.kind === "chat" && isLoomNode(t.node)) return true;
                      if (t.kind === "cloth") {
                        if (clothId === t.cloth.id || clothId === t.cloth.parentId) return false;
                        if (t.cloth.kind === "tapestry" && el.dataset.clothKind !== "tapestry") return false;
                        return !descendantClothIds(hub.state.cloths, t.cloth.id).has(clothId);
                      }
                      return (
                        t.kind === "chat" &&
                        el.dataset.clothKind === "cloth" &&
                        clothId !== metaNum(t.node, "clothId")
                      );
                    },
                    onDrop: (t, el) => {
                      tileDragRef.current = null;
                      const clothId = Number(el.dataset.clothDropId);
                      if (t.kind === "chat" && isLoomNode(t.node)) {
                        openRouter.mutate(clothId);
                        return;
                      }
                      if (t.kind === "cloth") {
                        const parent = hub.state.cloths.find((c) => c.id === clothId);
                        void api
                          .updateCloth({ id: t.cloth.id, parentId: clothId })
                          .then(() => {
                            hub.notice(`“${t.cloth.name}” nested inside “${parent?.name ?? "its new parent"}”.`);
                            hub.refresh();
                          })
                          .catch((e: unknown) =>
                            hub.notice(e instanceof Error ? e.message : "Nesting failed."),
                          );
                        return;
                      }
                      if (t.kind !== "chat") return;
                      const cloth = hub.state.cloths.find((c) => c.id === clothId);
                      assignCloth.mutate(
                        { nodeId: t.node.id, clothId },
                        {
                          onSuccess: () =>
                            hub.notice(
                              `“${nodeDisplayTitle(t.node)}” filed into “${cloth?.name ?? "the cloth"}”.`,
                            ),
                        },
                      );
                    },
                  }}
                  renderTile={(t) =>
                    t.preview ? (
                      <div
                        aria-hidden
                        data-extract-preview
                        className="flex h-full w-full flex-col items-center justify-center overflow-hidden rounded-[12px] text-center outline-2 outline-dashed outline-[var(--accent)] [outline-offset:-2px]"
                        style={{
                          background:
                            t.kind === "cloth" ? "transparent" : "var(--raised)",
                          ...(t.kind === "cloth"
                            ? clothBorderStyle(t.cloth.kind)
                            : {}),
                        }}
                      >
                        <span className="font-display max-w-full truncate px-1 text-sm font-bold leading-tight text-[var(--text)]">
                          {t.kind === "cloth"
                            ? t.cloth.name
                            : nodeDisplayTitle(t.node)}
                        </span>
                        <span className="text-[11px] leading-tight text-[var(--dim)]">
                          {t.kind === "cloth" ? t.cloth.kind : "thread"}
                        </span>
                      </div>
                    ) : t.kind === "cloth" ? (
                      <ClothTile
                        cloth={t.cloth}
                        depth={t.depth}
                        parentName={t.parentName}
                        view={view}
                        tileW={t.w}
                        tileH={t.h}
                        selected={selectedClothId === t.cloth.id}
                        onSelect={() =>
                          setSelectedClothId(
                            selectedClothId === t.cloth.id ? null : t.cloth.id,
                          )
                        }
                        onSelectCloth={selectCloth}
                        onOpenSettings={openClothSettings}
                        onOpenFullscreen={openFullscreen}
                        onChip={setChip}
                      />
                    ) : (
                      <NodeTile node={t.node} w={t.w} h={t.h} view={view} />
                    )
                  }
                />
              )}
              {selectedCloth && (
                <ClothDetailPanel
                  key={selectedCloth.id}
                  cloth={selectedCloth}
                  view={view}
                  onClose={() => setSelectedClothId(null)}
                  onSelectCloth={selectCloth}
                  onOpenSettings={openClothSettings}
                  onOpenFullscreen={openFullscreen}
                  onChip={setChip}
                />
              )}
              {settingsCloth && (
                <ClothSettingsSheet
                  key={settingsCloth.id}
                  cloth={settingsCloth}
                  onClose={() => setSettingsClothId(null)}
                  onDeleted={() => {
                    setSettingsClothId(null);
                    setSelectedClothId((cur) =>
                      cur === settingsCloth.id ? null : cur,
                    );
                    setFullscreenClothId((cur) =>
                      cur === settingsCloth.id ? null : cur,
                    );
                  }}
                />
              )}
              <DragChipView chip={chip} />
              {extract && !extract.dropped && extractSnapRef.current && (
                <div
                  ref={extractCloneRef}
                  aria-hidden
                  className="pointer-events-none fixed z-50 flex flex-col items-center justify-center overflow-hidden rounded-[12px] text-center shadow-2xl outline-2 outline-[var(--accent)] [will-change:left,top,width,height]"
                  style={(() => {
                    const snap = extractSnapRef.current;
                    const preview = snap.previewItem;
                    const inserting = extract.mode === "insert";
                    const width = inserting
                      ? snap.view === "grid"
                        ? snap.halfColPx * preview.w * 2
                        : snap.gridWidth *
                          ((preview.kind === "cloth"
                            ? preview.cloth.width
                            : rowWidth(preview.node)) /
                            100)
                      : extract.info.sourceRect.width;
                    const height = inserting
                      ? snap.view === "grid"
                        ? snap.halfRowPx * preview.h * 2
                        : 34 + preview.h * 42
                      : extract.info.sourceRect.height;
                    return {
                      left: extract.x,
                      top: extract.y,
                      width,
                      height,
                      transform: `translate(${-extract.info.grabFracX * 100}%, ${-extract.info.grabFracY * 100}%)`,
                      transition:
                        "width 180ms cubic-bezier(0.22,1,0.36,1), height 180ms cubic-bezier(0.22,1,0.36,1)",
                      background:
                        extract.info.kind === "cloth"
                          ? "color-mix(in srgb, var(--surface) 88%, transparent)"
                          : "var(--raised)",
                      ...(extract.info.kind === "cloth" && extract.info.cloth
                        ? clothBorderStyle(extract.info.cloth.kind)
                        : {}),
                    };
                  })()}
                >
                  <span className="font-display max-w-full truncate px-1 text-sm font-bold leading-tight text-[var(--text)]">
                    {extract.info.label}
                  </span>
                  <span className="text-[11px] leading-tight text-[var(--dim)]">
                    {extract.mode === "insert"
                      ? "drop here"
                      : extract.mode === "nest"
                        ? "nest inside"
                        : extract.info.sublabel}
                  </span>
                </div>
              )}
    </div>
    </ExtractDragContext.Provider>
  );
}

// ---------------------------------------------------------- conversation

function parsePayload(raw: string): Record<string, unknown> {
  try {
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function Conversation({
  chatId,
  title,
  sidebarOpen,
  onOpenSidebar,
}: {
  chatId: number;
  title: string;
  sidebarOpen: boolean;
  onOpenSidebar: () => void;
}) {
  const hub = useHub();
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const nodeForRouting = hub.state.nodes.find((n) => n.id === chatId);
  const linked = nodeForRouting ? isLinkedChat(nodeForRouting) : false;
  const peer = nodeForRouting ? peerOf(nodeForRouting) : "";
  const peerLabel = nodeForRouting ? peerLabelOf(nodeForRouting) : "";
  // Gang ↔ Nyx agent-only communicae: no Dayne composer, both sides
  // attributed Gang/Nyx, automatic-sync toggle in the status panel.
  const agentChat = nodeForRouting ? isAgentCommunicaeChat(nodeForRouting) : false;
  const autoCommunicae = nodeForRouting
    ? agentCommunicaeEnabled(nodeForRouting)
    : true;
  // No send-mode toggle: every message goes to the full agent. The
  // server routes by thread — local threads get an agent reply here,
  // linked/peer threads are delivered two-way by the same agent.
  const [error, setError] = useState("");
  const [workOpen, setWorkOpen] = useState(true);
  // Link panel (local-only chats): create a real side chat, or attach an
  // existing real chat by name. The detail sheet can request it open via
  // a session flag when it routes here.
  const [linkOpen, setLinkOpen] = useState(() => {
    try {
      const flag = sessionStorage.getItem(`muse-link-open-${chatId}`);
      if (flag) sessionStorage.removeItem(`muse-link-open-${chatId}`);
      return Boolean(flag);
    } catch {
      return false;
    }
  });
  const [existingTitle, setExistingTitle] = useState("");
  const [directChatId, setDirectChatId] = useState("");
  const [linkError, setLinkError] = useState("");
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const autoSyncRef = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);
  // Follow new messages only while the reader is at (or near) the end;
  // scrolled up mid-thread, their place is kept.
  const nearBottomRef = useRef(true);

  const thread = useQuery({
    queryKey: ["thread", chatId],
    queryFn: () => gatedFetch(`thread:${chatId}`, 4000, () => api.getThread({ nodeId: chatId })),
    notifyOnChangeProps: ["data", "error", "isPending"],
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return false;
      // Busy means something is actively in flight. A queued message
      // sitting in the Gang queue (or dispatched long ago) can wait
      // hours — polling the whole thread every few seconds for it
      // made the page churn indefinitely; its landing still arrives
      // via server invalidation and the hub state poll.
      const queuedInFlight = data.messages.some((m) => {
        if (!m.payload.includes('"syncState":"queued"')) return false;
        const p = parsePayload(m.payload);
        if (p.delivery === "gang-queue") return false;
        const dispatched =
          typeof p.dispatchedAt === "string" ? Date.parse(p.dispatchedAt) : NaN;
        return !Number.isFinite(dispatched) || Date.now() - dispatched < 30 * 60 * 1000;
      });
      const busy =
        data.messages.some((m) => m.state === "pending") ||
        queuedInFlight ||
        data.workItems.some((w) => w.status === "working");
      // Hosted hub: every thread refetch is Blob reads against a
      // capped budget, and Gang's reply latency there is minutes,
      // not seconds — poll at 45s instead of 8s. Live Space
      // cadence unchanged.
      return busy ? (isHostedHost() ? 45000 : 8000) : false;
    },
  });

  const messages = thread.data?.messages ?? [];
  const hasPending = messages.some((m) => m.state === "pending");
  const node = hub.state.nodes.find((n) => n.id === chatId);
  const parentChat =
    node && metaNum(node, "branchOf")
      ? hub.state.nodes.find((n) => n.id === metaNum(node, "branchOf"))
      : undefined;
  const importedCount = messages.filter((m) => m.imported).length;
  const workItems = thread.data?.workItems ?? [];
  // Split outbound counts so the status line can never contradict
  // itself: queued (not yet dispatched), with Gang (dispatched via
  // agent task, awaiting completion), failed (needs explicit Retry).
  const outbound = messages
    .filter((m) => m.role === "user")
    .map((m) => parsePayload(m.payload));
  const failedCount = outbound.filter((p) => p.syncState === "failed").length;
  const dispatchedCount = outbound.filter(
    (p) =>
      p.syncState === "queued" &&
      typeof p.dispatchedAt === "string" &&
      Date.now() - Date.parse(p.dispatchedAt) < 30 * 60 * 1000,
  ).length;
  const staleDispatchCount = outbound.filter(
    (p) =>
      p.syncState === "queued" &&
      typeof p.dispatchedAt === "string" &&
      Date.now() - Date.parse(p.dispatchedAt) >= 30 * 60 * 1000,
  ).length;
  const gangQueued = outbound.filter(
    (p) => p.syncState === "queued" && p.delivery === "gang-queue" && p.gangWorkId,
  );
  const gangQueuedCount = gangQueued.length;
  const queuedCount =
    outbound.filter((p) => p.syncState === "queued").length -
    dispatchedCount -
    staleDispatchCount -
    gangQueuedCount;
  const mainChat = node ? isMainChat(node) : false;
  const linkState = node ? linkStateOf(node) : "";
  const linkPending = linkState === "pending";
  const linkFailed = linkState === "failed" || linkState === "stale";
  const linkedTitle = node ? linkedTitleOf(node) : title;

  useEffect(() => {
    const list = listRef.current;
    if (list && nearBottomRef.current) {
      list.scrollTop = list.scrollHeight;
    }
  }, [messages.length, hasPending]);

  const invalidateThread = () => {
    invalidateGated(queryClient, `thread:${chatId}`, ["thread", chatId]);
    hub.refresh();
  };

  const handoff = useMutation({
    mutationFn: () => api.handoffToMainChat({
      nodeId: chatId,
      title: text.trim().slice(0, 90) || "Main chat handoff",
      text: text.trim(),
    }),
    onSuccess: (r) => {
      if (r.ok) {
        setText("");
        setError("");
        hub.notice("Gang has the main-chat handoff. It will show as posted, blocked or failed in the work tracker; dispatch is not delivery.");
      } else {
        setError(r.error ?? "Handoff could not start. Your text is kept.");
      }
      invalidateThread();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Handoff failed. Your text is kept."),
  });

  const send = useMutation({
    mutationFn: () => api.sendMessage({ nodeId: chatId, text: text.trim() }),
    onSuccess: (result) => {
      if (result.ok) {
        // Own message: jump to the end of the thread.
        nearBottomRef.current = true;
        setText("");
        setError(result.error ?? "");
        if ((linked || peer) && !result.error) {
          hub.notice(
            peer
              ? `With your agent — delivering to ${peerLabel}; delivery confirms in the thread.`
              : "With your agent — delivering into the real chat; reply imports here.",
          );
        }
      } else {
        setError(result.error ?? "Message failed — your text is still in the composer.");
      }
      invalidateThread();
    },
    onError: (e) => {
      setError(e instanceof Error ? e.message : "Message failed — your text is kept.");
      invalidateThread();
    },
  });

  const branch = useMutation({
    mutationFn: (fromMessageId?: number) => api.branchChat({ nodeId: chatId, fromMessageId }),
    onSuccess: (r) => {
      hub.notice("Branched — original thread untouched.");
      hub.refresh();
      hub.openChat(r.chatId);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Branch failed."),
  });

  const syncNow = useMutation({
    // Explicit presses (Sync now / Retry) requeue failed messages;
    // the thread-open auto-sync below never does.
    mutationFn: (retryFailed: boolean) =>
      api.requestChatSync({ nodeId: chatId, retryFailed }),
    onSuccess: (r, retryFailed) => {
      hub.notice(
        r.ok
          ? retryFailed && (failedCount > 0 || staleDispatchCount > 0)
            ? mainChat
              ? "Retrying — failed messages requeued for Gang in the work queue."
              : "Retrying — failed messages requeued for delivery."
            : agentChat
              ? "Syncing Gang ↔ Nyx — importing both Gang and Nyx sides in order."
              : peer
                ? `Syncing with ${peerLabel} — delivering queued messages and checking for replies.`
              : mainChat
                ? "Syncing — Main Chat messages queue for Gang in the work queue; history imports here."
                : "Syncing both ways — delivering queued messages and importing new ones from the real chat."
          : `Sync couldn't start: ${r.error ?? "unknown error"}`,
      );
      invalidateThread();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Sync failed."),
  });

  const setCommunicae = useMutation({
    mutationFn: (enabled: boolean) =>
      api.setAgentCommunicae({ nodeId: chatId, enabled }),
    onSuccess: (r) => {
      hub.notice(
        r.enabled
          ? "Automatic agent communicae on — Gang ↔ Nyx syncs both sides on open, on schedule and on Sync threads."
          : "Automatic agent communicae off — Gang ↔ Nyx syncs only on manual Sync in this chat.",
      );
      invalidateThread();
    },
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Couldn't change automatic communicae."),
  });

  const requestLink = useMutation({
    mutationFn: (args: { mode: "new" | "existing"; existingTitle?: string }) =>
      api.requestChatLink({
        nodeId: chatId,
        mode: args.mode,
        existingTitle: args.existingTitle ?? "",
      }),
    onSuccess: (r, args) => {
      if (r.ok) {
        setLinkError("");
        hub.notice(
          args.mode === "new"
            ? "Linking — your agent is creating a real side chat for this thread. It shows linked only once the real chat is confirmed."
            : `Linking — your agent is finding the real chat “${args.existingTitle}”. Nothing links until its identity is confirmed.`,
        );
      } else {
        setLinkError(r.error ?? "Link couldn't start.");
      }
      invalidateThread();
    },
    onError: (e) => setLinkError(e instanceof Error ? e.message : "Link failed."),
  });

  // Direct link by chat id: no spawned agent task, no waiting. The
  // main-chat agent can also call linkChatDirect itself once it knows
  // the real chat's id — this field is the same path by hand.
  const directLink = useMutation({
    mutationFn: () =>
      api.linkChatDirect({
        nodeId: chatId,
        chatId: directChatId.trim(),
        linkedTitle: existingTitle.trim(),
        note: "",
      }),
    onSuccess: (r) => {
      if (r.ok) {
        setLinkError("");
        setDirectChatId("");
        hub.notice("Linked — your agent now delivers messages into the real chat and imports replies.");
      } else {
        setLinkError(r.error ?? "Direct link failed.");
      }
      invalidateThread();
    },
    onError: (e) => setLinkError(e instanceof Error ? e.message : "Direct link failed."),
  });

  const unlink = useMutation({
    mutationFn: () => api.unlinkChat({ nodeId: chatId }),
    onSuccess: (r) => {
      setConfirmUnlink(false);
      if (r.ok) {
        hub.notice(
          r.wasLinked
            ? "Unlinked — this thread is local-only again. The real chat still exists in Muse."
            : "Link cancelled — this thread stays local-only.",
        );
      } else {
        setError(r.error ?? "Unlink failed.");
      }
      invalidateThread();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Unlink failed."),
  });

  // While a link is pending, poll hub state so the linked/failed
  // result lands without a manual refresh.
  useEffect(() => {
    if (!linkPending) return;
    const timer = setInterval(() => {
      // Background poll: gated queryFns coalesce these, so the page
      // stays still between real landings (hub.refresh would force a
      // whole-hub fetch every 5s).
      void queryClient.invalidateQueries({ queryKey: ["state"] });
      void queryClient.invalidateQueries({ queryKey: ["thread", chatId] });
    }, 5000);
    return () => clearInterval(timer);
    // hub/queryClient identities are stable enough for a poll timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkPending, chatId]);

  // The moment linking completes, say so — unless this thread was
  // already linked on open. Routing switches automatically.
  const wasLinkedRef = useRef(linked);
  useEffect(() => {
    if (linked && !wasLinkedRef.current) {
      setLinkOpen(false);
      setLinkError("");
      hub.notice(
        `Linked to the real Muse chat “${linkedTitle}” — your agent now delivers messages there and imports replies.`,
      );
    }
    wasLinkedRef.current = linked;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linked, linkedTitle]);

  // Opening a linked/peer thread checks for new messages (throttled:
  // only when queued, never synced, or last sync is over 10 minutes old).
  useEffect(() => {
    if (autoSyncRef.current || (!linked && !peer) || !node) return;
    autoSyncRef.current = true;
    // Automatic communicae off: opening Gang ↔ Nyx never auto-syncs.
    if (agentChat && !autoCommunicae) return;
    const last = metaStr(node, "lastSyncAt");
    const stale = !last || Date.now() - new Date(last).getTime() > 10 * 60 * 1000;
    // Only undispatched queued messages trigger auto-sync; failed
    // ones wait for Dayne's explicit Retry, and fresh dispatches are
    // already with Gang.
    const undispatched =
      metaNum(node, "queuedCount") - metaNum(node, "awaitingCount");
    if (stale || undispatched > 0) {
      void api
        .requestChatSync({ nodeId: chatId, retryFailed: false, automatic: true })
        .then(() => hub.refresh())
        .catch(() => {});
    }
    // Once per thread mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId]);

  let sawImported = false;
  let sawLiveAfterImported = false;

  // Top bar stays on one line at phone width: fixed-size icon buttons,
  // title truncates. Branch/Sync/Unlink are icon-only (aria-label +
  // title carry the words).
  const topBarIconBtn =
    "grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[var(--border)] text-[var(--text)] disabled:opacity-50";

  return (
    // Fixed-height column (parent bounds it to the viewport): pinned top
    // bar, message list is the only scroller, pinned reply UI below.
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-[var(--border)] bg-[var(--bg)] pb-2 pt-3">
      <ReorderableList
        group="items:thread-topbar"
        label="Thread top bar"
        items={[
          // The fixed global top bar owns hamburger / back / title
          // for a full-screen thread; this row keeps thread actions.
          ...(agentChat ? ["agent-label"] : []),
          ...(!agentChat ? ["branch"] : []),
          ...((linked || peer) || node ? ["sync-or-link"] : []),
          ...(node && linked ? ["unlink"] : []),
          ...(node ? (agentChat ? ["details"] : ["details", "edit"]) : []),
          "threads",
        ]}
        allItems={[
          "back",
          "title",
          "agent-label",
          "branch",
          "sync-or-link",
          "unlink",
          "details",
          "edit",
          "threads",
        ]}
        getId={(id) => id}
        getLabel={(id) => id}
        className={`flex flex-nowrap items-center gap-1.5 ${
          agentChat ? "" : "justify-end"
        }`}
        itemClassName={(id) =>
          id === "title" || id === "agent-label" ? "min-w-0 flex-1" : "shrink-0"
        }
        moveButtons={false}
        renderItem={(id) =>
          id === "agent-label" ? (
        <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
          <BotMessageSquare size={16} style={{ color: "var(--teal)" }} aria-hidden />
          <span className="truncate">Agent-only communicae</span>
          <span
            className="font-mono2 shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
            style={{
              color: autoCommunicae ? "var(--teal)" : "var(--dim)",
              borderColor: autoCommunicae ? "var(--teal)" : "var(--border)",
            }}
          >
            auto {autoCommunicae ? "on" : "off"}
          </span>
        </span>
          ) : id === "back" ? (
        <button
          type="button"
          aria-label="Back"
          title="Back"
          className={topBarIconBtn}
          onClick={() => hub.goBackFromChat()}
        >
          <ArrowLeft size={16} />
        </button>
          ) : id === "title" ? (
        <h2 className="font-display truncate text-lg font-bold text-[var(--text)]">
          {title}
        </h2>
          ) : id === "branch" ? (
        <button
          type="button"
          aria-label={`Branch chat ${title}`}
          title={branch.isPending ? "Branching…" : "Branch"}
          className={topBarIconBtn}
          disabled={branch.isPending}
          onClick={() => branch.mutate(undefined)}
        >
          <GitBranch size={15} className={branch.isPending ? "pending-dot" : undefined} />
        </button>
          ) : id === "sync-or-link" ? (
            linked || peer ? (
          <button
            type="button"
            aria-label={
              agentChat
                ? "Sync Gang ↔ Nyx now: import both Gang and Nyx sides"
                : peer
                  ? `Sync with ${peerLabel}: deliver queued and check for replies`
                  : `Sync ${title} both ways with the real Muse chat`
            }
            title={syncNow.isPending ? "Syncing…" : "Sync now"}
            className={topBarIconBtn}
            disabled={syncNow.isPending}
            onClick={() => syncNow.mutate(true)}
          >
            <RefreshCw size={15} className={syncNow.isPending ? "pending-dot" : undefined} />
          </button>
            ) : node ? (
          <button
            type="button"
            aria-label={
              linkPending
                ? `Linking ${title} to a real Muse chat`
                : `Link ${title} to a real Muse chat for two-way sync`
            }
            aria-expanded={linkOpen}
            title={linkPending ? "Linking…" : linkFailed ? "Retry link" : "Link"}
            className="flex h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 text-sm font-semibold text-white"
            style={{ background: "var(--teal)" }}
            onClick={() => setLinkOpen((v) => !v)}
          >
            <Link2 size={14} />
            <span className="hidden min-[480px]:inline">
              {linkPending ? "Linking…" : linkFailed ? "Retry link" : "Link"}
            </span>
            <span className="min-[480px]:hidden">
              {linkPending ? "Linking…" : "Link"}
            </span>
          </button>
            ) : null
          ) : id === "unlink" ? (
          <button
            type="button"
            aria-label={`Unlink ${title} from the real Muse chat ${linkedTitle}`}
            aria-expanded={confirmUnlink}
            title="Unlink"
            className={topBarIconBtn}
            disabled={unlink.isPending}
            onClick={() => setConfirmUnlink((v) => !v)}
          >
            <Unlink size={15} className={unlink.isPending ? "pending-dot" : undefined} />
          </button>
          ) : id === "details" && node ? (
            <button
              type="button"
              aria-label={`Details for chat ${title}`}
              title="Details"
              className={topBarIconBtn}
              onClick={() => hub.openNode(node)}
            >
              <Info size={15} />
            </button>
          ) : id === "edit" && node ? (
            <button
              type="button"
              aria-label={`Rename or edit thread ${title}`}
              title="Rename or edit"
              className={topBarIconBtn}
              onClick={() => hub.editNode(node)}
            >
              <MoreHorizontal size={17} />
            </button>
          ) : (
        <button
          type="button"
          aria-label="Open thread sidebar"
          aria-expanded={sidebarOpen}
          aria-controls="muse-threads-drawer"
          title="Threads"
          className={`${topBarIconBtn} lg:hidden`}
          onClick={onOpenSidebar}
        >
          <PanelRight size={18} aria-hidden />
        </button>
          )
        }
      />

      <ReorderableModules
        group="modules:thread-top"
        label="Thread panels"
        toggle={false}
        className="mt-2 flex flex-col gap-2"
        modules={[
          parentChat && {
            id: "parent",
            label: "Branched from",
            node: (
        <p className="flex items-center gap-1.5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--dim)]">
          <GitBranch size={14} className="text-[var(--accent)]" />
          Branched from
          <button
            type="button"
            aria-label={`Open parent chat ${nodeDisplayTitle(parentChat)}`}
            className="font-medium text-[var(--accent)]"
            onClick={() => hub.openChat(parentChat.id)}
          >
            {nodeDisplayTitle(parentChat)}
          </button>
        </p>
            ),
          },
          agentChat && node && {
            id: "communicae-toggle",
            label: "Automatic agent communicae",
            node: (
        <div className="flex items-center gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
          <BotMessageSquare
            size={18}
            className="shrink-0"
            style={{ color: autoCommunicae ? "var(--teal)" : "var(--dim)" }}
            aria-hidden
          />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-[var(--text)]">
              Automatic agent communicae {autoCommunicae ? "on" : "off"}
            </span>
            <span className="block text-xs text-[var(--dim)]">
              {autoCommunicae
                ? "Gang ↔ Nyx syncs both sides automatically — on open, on schedule and on Sync threads."
                : "Automatic sync is paused. Manual Sync in this thread still imports both sides."}
            </span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={autoCommunicae}
            aria-label={`Automatic agent communicae ${autoCommunicae ? "on" : "off"} — turn ${autoCommunicae ? "off" : "on"}`}
            title={`Automatic agent communicae ${autoCommunicae ? "on" : "off"}`}
            disabled={setCommunicae.isPending}
            className="relative h-8 w-14 shrink-0 rounded-full border border-[var(--border)] transition-colors disabled:opacity-50"
            style={{
              background: autoCommunicae ? "var(--teal)" : "var(--raised)",
            }}
            onClick={() => setCommunicae.mutate(!autoCommunicae)}
          >
            <span
              aria-hidden
              className="absolute top-1/2 h-6 w-6 -translate-y-1/2 rounded-full bg-white shadow transition-all"
              style={{ left: autoCommunicae ? "calc(100% - 1.625rem)" : "0.125rem" }}
            />
          </button>
        </div>
            ),
          },
          node && (linked || peer) && {
            id: "link-status",
            label: "Link status",
            node: (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--dim)]">
          {agentChat ? (
            <BotMessageSquare size={13} />
          ) : peer ? (
            <Users size={13} />
          ) : (
            <Link2 size={13} />
          )}
          <span>
            {agentChat
              ? "Gang ↔ Nyx (Gem Quota's Muse) — agent-only. Sync imports both sides in order: Gang's messages and Nyx's replies."
              : peer
                ? `Peer thread with ${peerLabel} — delivered by your agent over your Muse network connection.`
              : mainChat
                ? `Linked to Main Chat — messages you send here queue for Gang in the work queue to act on (not posted as you); Main Chat history imports here.`
                : `Linked to the real Muse chat “${linkedTitle}” — two-way sync via your agent.`}{" "}
            {metaStr(node, "syncPendingAt") && !metaStr(node, "lastSyncAt")
              ? "Sync in progress…"
              : metaStr(node, "lastSyncAt")
                ? metaStr(node, "lastSyncStatus") && metaStr(node, "lastSyncStatus") !== "ok"
                  ? `Last sync attempt ${timeAgo(metaStr(node, "lastSyncAt"))} was ${metaStr(node, "lastSyncStatus")} — not fully synced${metaStr(node, "lastSyncNote") ? `: ${metaStr(node, "lastSyncNote")}` : ""}.`
                  : `Last synced ${timeAgo(metaStr(node, "lastSyncAt"))}.`
                : "Not synced yet."}
            {queuedCount > 0 ? ` ${queuedCount} queued.` : ""}
            {gangQueuedCount > 0
              ? ` ${gangQueuedCount} queued for Gang in the work queue (work item${gangQueuedCount === 1 ? "" : "s"} ${gangQueued.map((p) => `#${String(p.gangWorkId)}`).join(", ")}).`
              : ""}
            {dispatchedCount > 0
              ? ` ${dispatchedCount} sent to Gang via agent task, awaiting completion.`
              : ""}
            {staleDispatchCount > 0
              ? ` ${staleDispatchCount} dispatched over 30m ago with no completion — Retry re-sends.`
              : ""}
            {failedCount > 0
              ? ` ${failedCount} failed — Retry requeues ${failedCount === 1 ? "it" : "them"}.`
              : ""}
            {importedCount ? ` ${importedCount} imported messages.` : ""}
          </span>
          {(failedCount > 0 || staleDispatchCount > 0) && (
            <button
              type="button"
              aria-label={`Retry failed messages in ${title}`}
              className="rounded-full border border-[var(--border)] px-2.5 py-1 text-xs font-semibold text-[var(--text)] disabled:opacity-50"
              disabled={syncNow.isPending}
              onClick={() => syncNow.mutate(true)}
            >
              {syncNow.isPending ? "Retrying…" : "Retry"}
            </button>
          )}
        </div>
            ),
          },
          node && !linked && !peer && {
            id: "local-status",
            label: "Local-only status",
            node: (
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--dim)]">
          <Unlink size={13} />
          <span>
            {linkPending
              ? `Linking${metaStr(node, "linkMode") === "existing" ? " to the existing real chat" : " — your agent is creating a real side chat"}… this thread is local-only until the real chat is confirmed.`
              : linkFailed
                ? `Link ${linkState === "stale" ? "never reported back" : "failed"}${metaStr(node, "linkNote") ? `: ${metaStr(node, "linkNote")}` : ""} — still local-only. Tap Retry link to try again.`
                : "Local-only — your agent replies in this hub. Tap Link to attach a real Muse chat so messages deliver there two-way."}
            {metaStr(node, "historyImportedAt")
              ? ` Real history imported ${timeAgo(metaStr(node, "historyImportedAt"))}${importedCount ? ` · ${importedCount} imported messages (read-only, branchable)` : ""}.`
              : ""}
          </span>
        </p>
            ),
          },
          node && linked && confirmUnlink && {
            id: "unlink",
            label: "Unlink confirm",
            node: (
        <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
          <p className="min-w-0 flex-1 text-sm text-[var(--text)]">
            Unlink from “{linkedTitle}”? The real chat stays in Muse; this
            thread goes local-only and queued messages won't send.
          </p>
          <button
            type="button"
            aria-label={`Confirm unlink from ${linkedTitle}`}
            className="rounded-full px-3 py-1.5 text-sm font-semibold text-white"
            style={{ background: "var(--danger)" }}
            disabled={unlink.isPending}
            onClick={() => unlink.mutate()}
          >
            {unlink.isPending ? "Unlinking…" : "Unlink"}
          </button>
          <button
            type="button"
            aria-label="Keep linked"
            className={ghostBtn}
            onClick={() => setConfirmUnlink(false)}
          >
            Keep linked
          </button>
        </div>
            ),
          },
          node && !linked && !peer && linkOpen && {
            id: "link-panel",
            label: "Link panel",
            node: (
        <div className="max-h-[45dvh] overflow-y-auto overscroll-contain rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3">
          <p className="text-sm font-semibold text-[var(--text)]">
            Link “{title}” to a real Muse chat
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
            A Space can't reach Muse chats directly, so your agent does the
            linking and reports the real chat back — this thread shows linked
            only once that's confirmed, never before. After linking, messages
            you send here go to your agent, who delivers them into the real
            chat and confirms each one; replies import on sync. Messages
            already in this thread stay here; they aren't sent anywhere by
            linking.
          </p>
          {linkError && (
            <p role="alert" className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
              {linkError}
            </p>
          )}
          {linkPending ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 text-sm text-[var(--text)]">
                <span className="pending-dot mr-1 inline-block h-2 w-2 rounded-full" style={{ background: "var(--accent)" }} aria-hidden />
                Waiting on your agent
                {metaStr(node, "linkPendingAt")
                  ? ` (started ${timeAgo(metaStr(node, "linkPendingAt"))})`
                  : ""}
                …
              </p>
              <button
                type="button"
                aria-label="Cancel pending link"
                className={ghostBtn}
                disabled={unlink.isPending}
                onClick={() => unlink.mutate()}
              >
                {unlink.isPending ? "Cancelling…" : "Cancel link"}
              </button>
              <p className="w-full text-xs text-[var(--dim)]">
                Stuck? Cancel, then use “Link by id” — or tell Gang in
                the main chat “link hub thread {chatId} to the Muse chat”
                and he links it directly, no agent task needed.
              </p>
            </div>
          ) : (
            <>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-label={`Create a new real side chat for ${title} and link it`}
                  className="flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  style={{ background: "var(--teal)" }}
                  disabled={requestLink.isPending}
                  onClick={() => requestLink.mutate({ mode: "new" })}
                >
                  <Plus size={15} />
                  {requestLink.isPending ? "Starting…" : "New real side chat"}
                </button>
                <span className="self-center text-xs text-[var(--dim)]">
                  Your agent creates it titled “{title}” and links it here.
                </span>
              </div>
              <form
                className="mt-3 flex flex-wrap items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!existingTitle.trim()) {
                    setLinkError("Name the existing real chat first — its exact title in Muse.");
                    return;
                  }
                  requestLink.mutate({
                    mode: "existing",
                    existingTitle: existingTitle.trim(),
                  });
                }}
              >
                <input
                  {...FIELDS.requestChatLink.existingTitle}
                  aria-label="Title of the existing real Muse chat to link to"
                  placeholder="Existing real chat title…"
                  value={existingTitle}
                  onChange={(e) => setExistingTitle(e.target.value)}
                  className="min-w-[12rem] flex-1 rounded-full border border-[var(--border)] bg-[var(--raised)] px-4 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="submit"
                  aria-label="Link to the named existing real chat"
                  className={ghostBtn}
                  disabled={requestLink.isPending}
                >
                  <span className="flex items-center gap-1.5">
                    <Link2 size={14} /> Link to existing
                  </span>
                </button>
                <p className="w-full text-xs text-[var(--dim)]">
                  Your agent finds that exact chat — if it's ambiguous or
                  missing, the link fails with the reason rather than guessing.
                  If it already has a thread in this hub, this thread merges
                  into it (messages move, nothing lost).
                </p>
              </form>
              <form
                className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!directChatId.trim()) {
                    setLinkError("Paste the real chat's id first — or ask Gang in the main chat to link this thread directly.");
                    return;
                  }
                  directLink.mutate();
                }}
              >
                <input
                  {...FIELDS.linkChatDirect.chatId}
                  aria-label="Real Muse chat id to link directly"
                  placeholder="Real chat id (direct link)…"
                  value={directChatId}
                  onChange={(e) => setDirectChatId(e.target.value)}
                  className="min-w-[12rem] flex-1 rounded-full border border-[var(--border)] bg-[var(--raised)] px-4 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="submit"
                  aria-label="Link directly using this chat id"
                  className={ghostBtn}
                  disabled={directLink.isPending}
                >
                  <span className="flex items-center gap-1.5">
                    <Link2 size={14} /> {directLink.isPending ? "Linking…" : "Link by id"}
                  </span>
                </button>
                <p className="w-full text-xs text-[var(--dim)]">
                  No agent task needed. Easiest path if the buttons above
                  fail: in the main chat, tell Gang “link hub thread {chatId}{" "}
                  to the Muse chat” — he looks up the real chat's id and
                  links it directly. This thread is hub node {chatId}.
                </p>
              </form>
            </>
          )}
        </div>
            ),
          },
        ]}
      />
      </div>

      {/* Only this region scrolls, between the pinned bars. */}
      <div
        ref={listRef}
        aria-label="Messages"
        tabIndex={0}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-3 outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        onScroll={(e) => {
          const el = e.currentTarget;
          nearBottomRef.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 160;
        }}
      >
        <ReorderableModules
          group="modules:thread-scroll"
          label="Thread"
          toggle={false}
          className="flex flex-col gap-3"
          modules={[
            node && !agentChat && !mainChat && !isLoomNode(node) && {
              id: "recipients",
              label: "Recipients",
              node: <RecipientsBar node={node} onChanged={invalidateThread} />,
            },
            mainChat && {
              id: "main-handoff",
              label: "Main Chat handoff",
              node: <MainChatPanel />,
            },
            workItems.length > 0 && {
              id: "work",
              label: "Work tracker",
              node: (
                <WorkTracker
                  items={workItems}
                  open={workOpen}
                  onToggle={() => setWorkOpen((v) => !v)}
                  chatId={chatId}
                  onChanged={invalidateThread}
                />
              ),
            },
            {
              id: "messages",
              label: "Messages",
              node: (
        <div className="flex flex-col gap-3">
        {thread.isPending && <p className="text-sm text-[var(--dim)]">Loading thread…</p>}
        {messages.length === 0 && !thread.isPending && (
          <p className="rounded-[var(--radius)] border border-dashed border-[var(--border)] px-4 py-6 text-center text-sm text-[var(--dim)]">
            {agentChat
              ? "No Gang ↔ Nyx messages imported yet. Sync now pulls both sides — Gang's messages and Nyx's replies — in order."
              : peer
                ? `Say something to ${peerLabel}. Your agent delivers it over your Muse network connection; replies land in this thread on sync.`
              : linked
                ? "Linked to your real Muse chat. Sync now imports its messages; sending here hands the message to your agent, who delivers it into that chat and imports the reply."
                : "Say something — it goes to your full Muse agent: memory, connectors, tools, and it can edit spaces including this one. This thread is local-only: tap Link to attach a real Muse chat for two-way delivery. When Muse needs your input it will ask with a questionnaire or propose work for Accept/Deny right here."}
          </p>
        )}
        {messages.map((m) => {
          const showImportedDivider = m.imported && !sawImported;
          if (m.imported) sawImported = true;
          const showLiveDivider = !m.imported && sawImported && !sawLiveAfterImported;
          if (!m.imported && sawImported) sawLiveAfterImported = true;
          return (
            <div key={m.id} className="contents">
              {showImportedDivider && (
                <p className="flex items-center gap-2 text-center text-[11px] font-semibold uppercase tracking-wide text-[var(--dim)]">
                  <span className="h-px flex-1 bg-[var(--border)]" aria-hidden />
                  {agentChat ? "Gang ↔ Nyx history" : "Imported history — read-only"}
                  <span className="h-px flex-1 bg-[var(--border)]" aria-hidden />
                </p>
              )}
              {showLiveDivider && (
                <p className="flex items-center gap-2 text-center text-[11px] font-semibold uppercase tracking-wide text-[var(--dim)]">
                  <span className="h-px flex-1 bg-[var(--border)]" aria-hidden />
                  In this space
                  <span className="h-px flex-1 bg-[var(--border)]" aria-hidden />
                </p>
              )}
              <MessageBubble
                message={m}
                chatId={chatId}
                agentChat={agentChat}
                fallbackSender={agentChat ? "Nyx" : peer ? peerLabel : "Muse"}
                onBranch={() => branch.mutate(m.id)}
                branching={branch.isPending}
                onCardDone={invalidateThread}
              />
            </div>
          );
        })}
        </div>
              ),
            },
            // Folder panel sits under the messages, just above
            // the composer: opening a folder lands scrolled to
            // the latest receipt, with "talk here, routes
            // automatically" in view instead of scrolled away
            // above the history.
            node && isLoomNode(node) && {
              id: "loom",
              label: `📁 Folder · ${loomTierLabel(loomTierOf(node) ?? "omniloom")}`,
              node: <LoomPanel node={node} onWoven={invalidateThread} />,
            },
          ]}
        />
      </div>

      {/* Pinned reply UI: agent row, input and send always reachable. */}
      <div className="shrink-0 border-t border-[var(--border)] bg-[var(--bg)] pt-2">
        <ReorderableModules
          group="modules:composer"
          label="Composer"
          toggle={false}
          className="flex flex-col gap-2"
          modules={[
            agentChat && {
              id: "agent-only",
              label: "Agent-only",
              node: (
        <div className="flex flex-wrap items-center gap-2 pb-1">
          <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm text-[var(--dim)]">
            <BotMessageSquare size={15} className="shrink-0" style={{ color: "var(--teal)" }} aria-hidden />
            Agent-only — Gang and Nyx talk here. Steer Gang from Main Chat;
            both sides import here on sync.
          </span>
          <button
            type="button"
            aria-label="Sync Gang ↔ Nyx now: import both Gang and Nyx sides"
            className={ghostBtn}
            disabled={syncNow.isPending}
            onClick={() => syncNow.mutate(true)}
          >
            <span className="flex items-center gap-1.5">
              <RefreshCw size={14} className={syncNow.isPending ? "pending-dot" : undefined} />
              {syncNow.isPending ? "Syncing…" : "Sync now"}
            </span>
          </button>
        </div>
              ),
            },
            !agentChat && {
              id: "mode",
              label: "Agent",
              node: (
        <div role="group" aria-label="Agent">
          <ReorderableList
            group="items:composer-modes"
            label="Composer agent row"
            items={node && !linked && !peer ? ["sync-or-link", "hint"] : ["hint"]}
            getId={(id) => id}
            getLabel={(id) => id}
            className="flex flex-wrap items-center gap-2"
            moveButtons={false}
            renderItem={(id) =>
              id === "sync-or-link" ? (
            <button
              type="button"
              aria-label={
                linkPending
                  ? "Linking to a real Muse chat — two-way delivery starts once linked"
                  : "Link this thread to a real Muse chat for two-way delivery"
              }
              aria-expanded={linkOpen}
              className="flex items-center gap-1 rounded-full border px-3 py-1.5 text-sm font-medium"
              style={{ borderColor: "var(--teal)", color: "var(--teal)" }}
              onClick={() => setLinkOpen((v) => !v)}
            >
              <Link2 size={14} />
              {linkPending ? "Linking…" : "Link to a real chat"}
            </button>
              ) : (
          <span className="flex items-center gap-1.5 text-xs text-[var(--dim)]">
            <Bot size={14} className="shrink-0 text-[var(--accent)]" />
            {peer
              ? `Your agent delivers to ${peerLabel} and confirms; replies import on sync.`
              : mainChat
                ? "Queues for Gang in the work queue — Gang picks it up and replies here; Main Chat history imports on sync."
                : linked
                  ? "Your agent delivers into the linked real chat and imports the reply."
                  : "Your agent — full Muse: memory, connectors, tools, and it can edit spaces including this one. Approval cards still apply; work is tracked above."}
          </span>
              )
            }
          />
        </div>
              ),
            },
            error && {
              id: "error",
              label: "Composer error",
              node: (
                <p role="alert" className="text-sm" style={{ color: "var(--danger)" }}>
                  {error}
                </p>
              ),
            },
            !agentChat && {
              id: "input",
              label: "Message input",
              node: (
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) {
              setError("Write a message first.");
              return;
            }
            send.mutate();
          }}
        >
          <ReorderableList
            group="items:composer-input"
            label="Composer input controls"
            items={["message", "handoff", "send"]}
            getId={(id) => id}
            getLabel={(id) => id}
            className="flex items-end gap-2"
            itemClassName="shrink-0"
            moveButtons={false}
            renderItem={(id) =>
              id === "message" ? (
          <textarea
            {...FIELDS.sendMessage.text}
            aria-label="Message Muse"
            placeholder={node && isLoomNode(node) ? "Talk to this folder — auto-routes…" : peer ? `Message ${peerLabel}…` : mainChat ? "Message Gang — queues in the work queue…" : linked ? "Message into the real chat…" : "Ask your agent — edits, builds, anything…"}
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={2}
            className="w-[min(34rem,62vw)] resize-none rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
              ) : id === "handoff" ? (
          <button
            type="button"
            aria-label="Hand off this instruction to Gang for the Muse main chat"
            title="Ask Gang to post this exact instruction in the main chat"
            disabled={!text.trim() || handoff.isPending}
            onClick={() => handoff.mutate()}
            className="rounded-full border border-[var(--teal)] p-3 text-[var(--teal)] disabled:opacity-40"
          >
            <CornerUpRight size={18} />
          </button>
              ) : (
          <button
            type="submit"
            aria-label="Send message"
            disabled={send.isPending}
            className="rounded-full bg-[var(--accent)] p-3 text-[var(--on-accent)] disabled:opacity-50"
          >
            <Send size={18} />
          </button>
              )
            }
          />
        </form>
              ),
            },
            !agentChat && (handoff.isPending || send.isPending) && {
              id: "status",
              label: "Composer status",
              node: (
                <>
        {handoff.isPending && (
          <p className="mt-1 text-xs text-[var(--dim)]">Creating tracked main-chat handoff…</p>
        )}
        {send.isPending && (
          <p className="mt-1 text-xs text-[var(--dim)]">
            {linked || peer
              ? "Handing to your agent to deliver…"
              : "Handing to your agent…"}
          </p>
        )}
                </>
              ),
            },
          ]}
        />
      </div>
    </div>
  );
}

// ------------------------------------------------------------ work tracker
//
// Tracked work tied to the thread: agent tasks, space edits, builds,
// accepted proposals, sync deliveries. Rows are created when work is
// dispatched and updated by the agent via reportWork, so status here is
// reported state, not a guess.

function WorkTracker({
  items,
  open,
  onToggle,
  chatId,
  onChanged,
}: {
  items: WorkItem[];
  open: boolean;
  onToggle: () => void;
  chatId: number;
  onChanged: () => void;
}) {
  const hub = useHub();
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const active = items.filter(
    (w) => ["working", "queued", "blocked", "proposed", "accepted"].includes(w.status),
  );
  const finished = items.filter((w) => !active.includes(w));
  const clear = useMutation({
    // In-thread, the sync row is listed here, so clearing finished
    // clears it too — the count above and what clears agree. The Work
    // page keeps sync history separate (scope "work" / "sync").
    mutationFn: () => api.clearFinishedWork({ nodeId: chatId, scope: "all" }),
    onSuccess: (r) => {
      hub.notice(`Cleared ${r.cleared} finished work item${r.cleared === 1 ? "" : "s"}.`);
      onChanged();
    },
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Couldn't clear work."),
  });
  const shown = [...active, ...finished].slice(0, 12);
  return (
    <section
      aria-label="Tracked work in this thread"
      className="mb-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2"
    >
      <div className="flex items-center gap-2">
        <Hammer size={15} style={{ color: "var(--accent)" }} />
        <button
          type="button"
          aria-label={open ? "Collapse work tracker" : "Expand work tracker"}
          aria-expanded={open}
          className="flex-1 text-left text-sm font-semibold text-[var(--text)]"
          onClick={onToggle}
        >
          Work{" "}
          <span className="font-normal text-[var(--dim)]">
            {active.length > 0
              ? `· ${active.length} active`
              : finished.length > 0
                ? `· ${finished.length} finished`
                : ""}
          </span>
        </button>
        {finished.length > 0 && open && (
          <button
            type="button"
            aria-label="Clear finished work items"
            className="rounded-full px-2 py-1 text-[11px] font-medium text-[var(--dim)]"
            disabled={clear.isPending}
            onClick={() => clear.mutate()}
          >
            Clear finished
          </button>
        )}
        <button
          type="button"
          aria-label={open ? "Collapse work tracker" : "Expand work tracker"}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[var(--dim)]"
          onClick={onToggle}
        >
          <span aria-hidden className="block text-xs">{open ? "▾" : "▸"}</span>
        </button>
      </div>
      {open && (
        <div className="mt-2">
          <ReorderableList
            group={`items:work-thread-${chatId}`}
            label="Tracked work in this thread"
            items={shown}
            allItems={[...active, ...finished]}
            getId={(w) => String(w.id)}
            getLabel={(w) => w.title}
            newFirst
            renderItem={(w) => (
              <WorkItemCard
                work={w}
                expanded={expandedId === w.id}
                onToggle={() =>
                  setExpandedId((cur) => (cur === w.id ? null : w.id))
                }
                onChanged={onChanged}
                showThreadAction={false}
              />
            )}
          />
          <p className="mt-2 text-[11px] text-[var(--dim)]">
            Tap a work item to expand it here. Long-press to reorganise.
          </p>
        </div>
      )}
    </section>
  );
}

// -------------------------------------------------------------- copy button

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <button
      type="button"
      aria-label={copied ? "Copied" : label}
      className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--dim)]"
      onClick={async () => {
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
          } else {
            const ta = document.createElement("textarea");
            ta.value = text;
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            ta.remove();
          }
          setCopied(true);
          setFailed(false);
          window.setTimeout(() => setCopied(false), 1600);
        } catch {
          setFailed(true);
          window.setTimeout(() => setFailed(false), 2000);
        }
      }}
    >
      {copied ? <Check size={11} style={{ color: "var(--teal)" }} /> : <Copy size={11} />}
      {copied ? "Copied" : failed ? "Copy failed" : "Copy"}
    </button>
  );
}

// -------------------------------------------------------------- messages

function MessageBubble({
  message: m,
  chatId,
  agentChat = false,
  fallbackSender = "Muse",
  onBranch,
  branching,
  onCardDone,
}: {
  message: ThreadMessage;
  chatId: number;
  /** Gang ↔ Nyx agent-only chat: attribution is Gang vs Nyx (legacy
   *  Dayne-sent rows read Dayne), and branching is not offered. */
  agentChat?: boolean;
  fallbackSender?: string;
  onBranch: () => void;
  branching: boolean;
  onCardDone: () => void;
}) {
  if (m.kind === "questionnaire" || m.kind === "work") {
    const payload = parsePayload(m.payload);
    const title = typeof payload.title === "string" ? payload.title : m.body;
    const detail =
      m.kind === "work" && typeof payload.summary === "string"
        ? payload.summary
        : m.kind === "questionnaire" && typeof payload.intro === "string"
          ? payload.intro
          : "";
    return (
      <div className="w-full max-w-[94%] self-start sm:max-w-[80%]">
        {m.kind === "questionnaire" ? (
          <QuestionnaireCard message={m} onDone={onCardDone} />
        ) : (
          <WorkCard message={m} onDone={onCardDone} />
        )}
        <ReorderableList
          group="items:message-actions"
          label="Message actions"
          items={agentChat ? ["copy"] : ["branch", "copy"]}
          allItems={["branch", "copy"]}
          getId={(id) => id}
          getLabel={(id) => id}
          className="flex items-center"
          moveButtons={false}
          renderItem={(id) =>
            id === "branch" ? (
              <BranchButton onBranch={onBranch} branching={branching} />
            ) : (
              <CopyButton
                text={detail ? `${title}\n\n${detail}` : title}
                label={`Copy ${m.kind === "work" ? "work proposal" : "questionnaire"} ${title}`}
              />
            )
          }
        />
      </div>
    );
  }
  if (m.role === "system") {
    return (
      <div className="mx-auto max-w-[92%]">
        <p className="whitespace-pre-wrap rounded-xl border border-dashed border-[var(--border)] px-3 py-2 text-center text-xs text-[var(--dim)]">
          {m.body}
        </p>
        <span className="flex justify-center">
          <CopyButton text={m.body} label="Copy system message" />
        </span>
      </div>
    );
  }
  const payload = parsePayload(m.payload);
  const sender = typeof payload.sender === "string" ? payload.sender : "";
  // Gang ↔ Nyx side: explicit sender wins; legacy imported rows have
  // no sender and unreliable roles (connection-chat "user" side is
  // Gem/Nyx, assistant side is Gang, Nyx often "Nyx:"-prefixed).
  const agentSide: "gang" | "nyx" | null = !agentChat
    ? null
    : /^gang\b/i.test(sender)
      ? "gang"
      : /^nyx\b/i.test(sender)
        ? "nyx"
        : sender
          ? m.role === "user"
            ? "gang"
            : "nyx"
          : m.imported
            ? m.role === "user" || /^nyx:/i.test(m.body.trim())
              ? "nyx"
              : "gang"
            : m.role === "user"
              ? "gang"
              : "nyx";
  const mine = agentSide ? agentSide === "gang" : m.role === "user";
  const displayBody =
    agentChat && /^(nyx|gang):\s*/i.test(m.body.trim())
      ? m.body.trim().replace(/^(nyx|gang):\s*/i, "")
      : m.body;
  const syncState = typeof payload.syncState === "string" ? payload.syncState : "";
  const syncNote = typeof payload.syncNote === "string" ? payload.syncNote : "";
  const agentTask = payload.delivery === "gang-queue";
  // Hosted hub: Gang wired in via durable queue + poller. The
  // server overlays live agentStatus onto the payload on read.
  const hostedAgent =
    payload.delivery === "hosted-agent" || payload.hostedAgent === true;
  const agentStatus =
    typeof payload.agentStatus === "string" ? payload.agentStatus : "";
  const gangWorkId =
    typeof payload.gangWorkId === "number" ? payload.gangWorkId : null;
  const dispatchedAt =
    typeof payload.dispatchedAt === "string" ? payload.dispatchedAt : "";
  const dispatchStale =
    dispatchedAt !== "" &&
    Date.now() - Date.parse(dispatchedAt) >= 30 * 60 * 1000;
  const senderLabel = agentChat
    ? sender && !/^(nyx|gang)\b/i.test(sender)
      ? sender
      : agentSide === "gang"
        ? "Gang"
        : "Nyx"
    : sender || (mine ? "You" : fallbackSender);
  const syncLabel =
    payload.origin === "peer-outbound" && syncState === "sent"
      ? agentChat
        ? "sent to Nyx ✓"
        : "delivered ✓"
      : syncState === "queued"
      ? hostedAgent
        ? agentStatus === "claimed"
          ? "Gang is working on it"
          : "queued for Gang"
        : agentTask && gangWorkId
        ? `queued for Gang · work item #${gangWorkId}${syncNote ? ` · ${syncNote}` : ""}`
        : dispatchedAt
        ? dispatchStale
          ? "sent to Gang via agent task over 30m ago, no completion yet — Retry re-sends"
          : "sent to Gang via agent task — awaiting completion"
        : "queued — not sent yet"
      : syncState === "sent"
        ? agentTask || hostedAgent
          ? "handled by Gang ✓"
          : "delivered ✓"
        : syncState === "failed"
          ? `failed${syncNote ? ` — ${syncNote}` : ""} · tap Retry above to requeue`
          : syncState === "received"
            ? "received"
            : "";
  return (
    <div className={`max-w-[88%] ${mine ? "self-end" : "self-start"}`}>
      <div
        className={`rounded-2xl px-4 py-3 ${
          m.imported
            ? "border border-dashed border-[var(--border)] bg-[var(--surface)] text-[var(--text)] opacity-80"
            : mine
              ? "bg-[var(--accent)] text-[var(--on-accent)]"
              : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
        }`}
      >
        {m.state === "pending" ? (
          <p className="text-sm text-[var(--dim)]">
            <span className="pending-dot">●</span>{" "}
            {hostedAgent
              ? agentStatus === "claimed"
                ? "Gang is working — reply lands here when he finishes."
                : "Queued for Gang — he usually picks it up within a minute (seconds once you're talking), then replies here."
              : "Agent is working — reply lands here when it finishes. Progress shows in the work tracker above."}
          </p>
        ) : (
          <Markdown text={displayBody} />
        )}
        <p
          className={`font-mono2 mt-1 text-[10px] ${
            mine && !m.imported ? "opacity-70" : "text-[var(--dim)]"
          }`}
        >
          {senderLabel} · {timeAgo(m.createdAt)}
          {m.imported ? " · imported" : ""}
          {syncLabel ? ` · ${syncLabel}` : ""}
          {m.state === "failed" ? " · failed" : ""}
        </p>
      </div>
      <div className={mine ? "flex justify-end" : ""}>
        <ReorderableList
          group="items:message-actions"
          label="Message actions"
          items={[
            ...(agentChat ? [] : ["branch"]),
            ...(m.state !== "pending" && m.body ? ["copy"] : []),
          ]}
          allItems={["branch", "copy"]}
          getId={(id) => id}
          getLabel={(id) => id}
          className="flex items-center"
          moveButtons={false}
          renderItem={(id) =>
            id === "branch" ? (
              <BranchButton onBranch={onBranch} branching={branching} />
            ) : (
              <CopyButton
                text={displayBody}
                label={`Copy message from ${senderLabel}`}
              />
            )
          }
        />
      </div>
      <span className="sr-only">Thread {chatId}</span>
    </div>
  );
}

function BranchButton({
  onBranch,
  branching,
}: {
  onBranch: () => void;
  branching: boolean;
}) {
  return (
    <button
      type="button"
      aria-label="Branch chat from this message"
      className="mt-0.5 flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--dim)]"
      disabled={branching}
      onClick={onBranch}
    >
      <GitBranch size={11} /> Branch from here
    </button>
  );
}

// ------------------------------------------------------------------ cards

interface Question {
  id: string;
  label: string;
  type: "text" | "choice" | "multi" | "scale";
  options: string[];
  required: boolean;
}

function QuestionnaireCard({
  message,
  onDone,
}: {
  message: ThreadMessage;
  onDone: () => void;
}) {
  const hub = useHub();
  const payload = parsePayload(message.payload);
  const title = typeof payload.title === "string" ? payload.title : message.body;
  const intro = typeof payload.intro === "string" ? payload.intro : "";
  const questions = (Array.isArray(payload.questions) ? payload.questions : []) as Question[];
  const answered = payload.status === "answered";
  const savedAnswers = (payload.answers ?? {}) as Record<string, string | string[]>;
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [error, setError] = useState("");

  const respond = useMutation({
    mutationFn: () =>
      api.respondCard({
        messageId: message.id,
        response: "answer",
        answersJson: JSON.stringify(answers),
        note: "",
      }),
    onSuccess: (r) => {
      hub.notice(
        r.dispatched
          ? "Answers sent back to Muse — it's acting on them."
          : "Answers recorded in the thread.",
      );
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't submit answers."),
  });

  const setAnswer = (id: string, value: string | string[]) =>
    setAnswers((prev) => ({ ...prev, [id]: value }));

  return (
    <article
      aria-label={`Questionnaire ${title}`}
      className="rounded-2xl border-2 border-[var(--accent)]/60 bg-[var(--surface)] px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <ClipboardList size={17} style={{ color: "var(--accent)" }} />
        <h3 className="font-display min-w-0 flex-1 text-[15px] font-bold text-[var(--text)]">
          {title}
        </h3>
        <Chip>{answered ? "answered" : "Muse asks"}</Chip>
      </div>
      {intro && <p className="mt-1 text-sm text-[var(--dim)]">{intro}</p>}
      <form
        className="mt-3 flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const missing = questions.find(
            (q) =>
              q.required &&
              !(Array.isArray(answers[q.id])
                ? (answers[q.id] as string[]).length
                : String(answers[q.id] ?? "").trim()),
          );
          if (missing) {
            setError(`Answer required: ${missing.label}`);
            return;
          }
          respond.mutate();
        }}
      >
        <ReorderableList
          group={`items:questionnaire-${message.id}`}
          label={`Questions in ${title}`}
          items={questions}
          getId={(q) => q.id}
          getLabel={(q) => q.label}
          className="flex flex-col gap-3"
          moveButtons={false}
          renderItem={(q) => {
            const value = answered ? savedAnswers[q.id] : answers[q.id];
            return (
            <fieldset disabled={answered || respond.isPending}>
              <legend className="mb-1 text-sm font-medium text-[var(--text)]">
                {q.label}
                {q.required ? " *" : ""}
              </legend>
              {q.type === "text" && (
                <input
                  aria-label={q.label}
                  className={inputCls}
                  value={typeof value === "string" ? value : ""}
                  onChange={(e) => setAnswer(q.id, e.target.value)}
                  placeholder="Your answer…"
                />
              )}
              {q.type === "choice" && (
                <div role="radiogroup" aria-label={q.label}>
                  <ReorderableList
                    group={`items:q-options-${message.id}-${q.id}`}
                    label={`Options for ${q.label}`}
                    items={(q.options ?? []).map((opt, i) => ({ opt, i }))}
                    getId={({ opt, i }) => `${i}:${opt}`}
                    getLabel={({ opt }) => opt}
                    className="flex flex-wrap gap-1.5"
                    moveButtons={false}
                    renderItem={({ opt }) => (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={value === opt}
                      aria-label={`${q.label}: ${opt}`}
                      className={`rounded-full px-3 py-1.5 text-sm font-medium ${
                        value === opt
                          ? "bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border border-[var(--border)] text-[var(--text)]"
                      }`}
                      onClick={() => setAnswer(q.id, opt)}
                    >
                      {opt}
                    </button>
                    )}
                  />
                </div>
              )}
              {q.type === "multi" && (
                <div role="group" aria-label={q.label}>
                  <ReorderableList
                    group={`items:q-options-${message.id}-${q.id}`}
                    label={`Options for ${q.label}`}
                    items={(q.options ?? []).map((opt, i) => ({ opt, i }))}
                    getId={({ opt, i }) => `${i}:${opt}`}
                    getLabel={({ opt }) => opt}
                    className="flex flex-wrap gap-1.5"
                    moveButtons={false}
                    renderItem={({ opt }) => {
                      const chosen = Array.isArray(value) && value.includes(opt);
                      return (
                      <button
                        type="button"
                        aria-pressed={chosen}
                        aria-label={`${q.label}: ${opt}`}
                        className={`rounded-full px-3 py-1.5 text-sm font-medium ${
                          chosen
                            ? "bg-[var(--accent)] text-[var(--on-accent)]"
                            : "border border-[var(--border)] text-[var(--text)]"
                        }`}
                        onClick={() => {
                          const cur = Array.isArray(answers[q.id])
                            ? (answers[q.id] as string[])
                            : [];
                          setAnswer(
                            q.id,
                            chosen ? cur.filter((c) => c !== opt) : [...cur, opt],
                          );
                        }}
                      >
                        {opt}
                      </button>
                      );
                    }}
                  />
                </div>
              )}
              {q.type === "scale" && (
                <div className="flex items-center gap-1.5" role="radiogroup" aria-label={q.label}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={value === String(n)}
                      aria-label={`${q.label}: ${n} of 5`}
                      className={`h-9 w-9 rounded-full text-sm font-semibold ${
                        value === String(n)
                          ? "bg-[var(--accent)] text-[var(--on-accent)]"
                          : "border border-[var(--border)] text-[var(--text)]"
                      }`}
                      onClick={() => setAnswer(q.id, String(n))}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              )}
            </fieldset>
            );
          }}
        />
        {error && (
          <p role="alert" className="text-sm" style={{ color: "var(--danger)" }}>
            {error}
          </p>
        )}
        {!answered && (
          <button
            type="submit"
            aria-label={`Submit answers for ${title}`}
            className={primaryBtn}
            disabled={respond.isPending}
          >
            {respond.isPending
              ? "Submitting…"
              : payload.sendTo === "none"
                ? "Record answers"
                : "Send answers to Muse"}
          </button>
        )}
      </form>
    </article>
  );
}

function WorkCard({ message, onDone }: { message: ThreadMessage; onDone: () => void }) {
  const hub = useHub();
  const payload = parsePayload(message.payload);
  const title = typeof payload.title === "string" ? payload.title : message.body;
  const summary = typeof payload.summary === "string" ? payload.summary : "";
  const steps = Array.isArray(payload.steps) ? payload.steps.map(String) : [];
  const status = typeof payload.status === "string" ? payload.status : "proposed";
  const note = typeof payload.note === "string" ? payload.note : "";
  const [reason, setReason] = useState("");
  const [denying, setDenying] = useState(false);
  const [error, setError] = useState("");

  const respond = useMutation({
    mutationFn: (response: "accept" | "deny") =>
      api.respondCard({
        messageId: message.id,
        response,
        answersJson: "{}",
        note: response === "deny" ? reason.trim() : "",
      }),
    onSuccess: (r, response) => {
      hub.notice(
        response === "accept"
          ? r.dispatched
            ? `Accepted — Muse is doing "${title}"; progress tracks above.`
            : `Accepted, but dispatch failed: ${r.error ?? "unknown error"}`
          : `Denied "${title}". Nothing will be done.`,
      );
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Couldn't record decision."),
  });

  return (
    <article
      aria-label={`Work proposal ${title}`}
      className={`rounded-2xl border-2 bg-[var(--surface)] px-4 py-3 ${
        status === "accepted"
          ? "border-[var(--teal)]/70"
          : status === "denied"
            ? "border-[var(--border)] opacity-70"
            : "border-[var(--accent)]/60"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Hammer size={17} style={{ color: "var(--accent)" }} />
        <h3 className="font-display min-w-0 flex-1 text-[15px] font-bold text-[var(--text)]">
          {title}
        </h3>
        <Chip>{status === "proposed" ? "Muse proposes" : status}</Chip>
      </div>
      {summary && <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--dim)]">{summary}</p>}
      {steps.length > 0 && (
        <ol className="mt-2 list-decimal flex-col gap-0.5 pl-5 text-sm text-[var(--text)]">
          {steps.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
      )}
      {status !== "proposed" && (
        <p className="mt-2 flex items-center gap-1.5 text-sm font-medium" style={{ color: status === "accepted" ? "var(--teal)" : "var(--dim)" }}>
          {status === "accepted" ? <Check size={15} /> : <X size={15} />}
          {status === "accepted" ? "Accepted — agent dispatched." : "Denied."}
          {note ? ` ${note}` : ""}
        </p>
      )}
      {status === "proposed" && (
        <div className="mt-3 flex flex-col gap-2">
          {denying && (
            <input
              {...FIELDS.respondCard.note}
              aria-label="Reason for denying (optional)"
              placeholder="Reason (optional)…"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className={inputCls}
            />
          )}
          {error && (
            <p role="alert" className="text-sm" style={{ color: "var(--danger)" }}>
              {error}
            </p>
          )}
          <ReorderableList
            group="items:work-card-actions"
            label="Work proposal actions"
            items={["accept", "deny"]}
            getId={(id) => id}
            getLabel={(id) => id}
            className="flex gap-2"
            itemClassName="flex-1"
            moveButtons={false}
            renderItem={(id) =>
              id === "accept" ? (
            <button
              type="button"
              aria-label={`Accept work: ${title}`}
              className="flex w-full items-center justify-center gap-1.5 rounded-full bg-[var(--teal)] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
              disabled={respond.isPending}
              onClick={() => respond.mutate("accept")}
            >
              <Check size={16} /> Accept
            </button>
              ) : (
            <button
              type="button"
              aria-label={`Deny work: ${title}`}
              className="flex w-full items-center justify-center gap-1.5 rounded-full border border-[var(--danger)] px-4 py-2.5 text-sm font-semibold disabled:opacity-50"
              style={{ color: "var(--danger)" }}
              disabled={respond.isPending}
              onClick={() => {
                if (!denying) {
                  setDenying(true);
                  return;
                }
                respond.mutate("deny");
              }}
            >
              <X size={16} /> {denying ? "Confirm deny" : "Deny"}
            </button>
              )
            }
          />
        </div>
      )}
    </article>
  );
}
