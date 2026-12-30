import {
  createContext,
  useContext,
  useEffect,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  Atom,
  BookMarked,
  Bot,
  Brain,
  Bug,
  Calendar,
  Camera,
  Car,
  ClipboardList,
  Coffee,
  Database,
  Dumbbell,
  Fish,
  Flame,
  FlaskConical,
  Folder,
  FolderTree,
  Gamepad2,
  Globe,
  Hash,
  Heart,
  Home,
  Leaf,
  Lightbulb,
  ListTodo,
  Mail,
  MessageCircle,
  MessagesSquare,
  Microscope,
  Moon,
  Mountain,
  Music,
  Plane,
  Plug,
  Rocket,
  Rss,
  Settings,
  Shapes,
  Shield,
  ShoppingBag,
  Star,
  Sun,
  Target,
  Telescope,
  Users,
  Wallet,
  Waves,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { ApiResponse } from "./api";
import { api } from "./api";
import { SPACE_ART } from "./assets/spaceArt";

export type State = ApiResponse<typeof api, "getState">;
export type Node = State["nodes"][number];
export type FolderT = State["folders"][number];
export type FeedItem = State["feedItems"][number];
export type Milestone = State["milestones"][number];
export type Kind = Node["kind"];
export type Section =
  | "home"
  | "chat"
  | "network"
  | "channels"
  | "spaces"
  | "feed"
  | "ideas"
  | "goals"
  | "connectors"
  | "library"
  | "files"
  | "organise"
  | "work"
  | "work-queue"
  | "settings";

export const KIND_META: Record<Kind, { label: string; plural: string; icon: LucideIcon; color: string }> = {
  space: { label: "Space", plural: "Spaces", icon: Shapes, color: "#e8a33d" },
  chat: { label: "Thread", plural: "Threads", icon: MessagesSquare, color: "#7dd3fc" },
  idea: { label: "Idea", plural: "Ideas", icon: Lightbulb, color: "#facc15" },
  goal: { label: "Goal", plural: "Goals", icon: Target, color: "#4ade80" },
  connector: { label: "Connector", plural: "Connectors", icon: Plug, color: "#c084fc" },
  library: { label: "Library", plural: "Library", icon: BookMarked, color: "#f472b6" },
  feed_topic: { label: "Feed topic", plural: "Feed topics", icon: Rss, color: "#2dd4bf" },
};

export const SECTION_META: Array<{ id: Section; label: string; icon: LucideIcon }> = [
  { id: "home", label: "Home", icon: Home },
  { id: "chat", label: "Threads", icon: MessagesSquare },
  { id: "network", label: "Muse Network", icon: Users },
  { id: "channels", label: "Channels", icon: Hash },
  { id: "spaces", label: "Spaces", icon: Shapes },
  { id: "feed", label: "Feed", icon: Rss },
  { id: "ideas", label: "Ideas", icon: Lightbulb },
  { id: "goals", label: "Goals", icon: Target },
  { id: "connectors", label: "Connectors", icon: Plug },
  { id: "library", label: "Library", icon: BookMarked },
  { id: "files", label: "Files", icon: FolderTree },
  { id: "organise", label: "Folders", icon: Folder },
  { id: "work", label: "Work", icon: ClipboardList },
  { id: "work-queue", label: "Work Queue", icon: ListTodo },
  { id: "settings", label: "Settings", icon: Settings },
];

export function parseMeta(node: Node): Record<string, unknown> {
  try {
    const v = JSON.parse(node.meta) as unknown;
    return v && typeof v === "object" && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function metaStr(node: Node, key: string): string {
  const v = parseMeta(node)[key];
  return typeof v === "string" ? v : "";
}

export function metaNum(node: Node, key: string): number {
  const v = parseMeta(node)[key];
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/** Router chats: a cloth's Loom, a tapestry's Superloom, and the
 *  unscoped Omniloom megarouter. Legacy Loom nodes (loom:true, no
 *  tier) read as the Omniloom. */
export type LoomTier = "loom" | "superloom" | "omniloom";

export function loomTierOf(node: Node): LoomTier | null {
  const meta = parseMeta(node);
  if (node.kind !== "chat" || meta.loom !== true) return null;
  if (meta.loomTier === "loom" || meta.loomTier === "superloom") {
    return meta.loomTier;
  }
  return "omniloom";
}

export function loomClothIdOf(node: Node): number {
  return metaNum(node, "loomClothId");
}

export function loomTierLabel(tier: LoomTier): string {
  return tier === "omniloom"
    ? "Omniloom"
    : tier === "superloom"
      ? "Superloom"
      : "Loom";
}

/** Synced from a real Muse chat — two-way sync applies. */
export function isLinkedChat(node: Node): boolean {
  return Boolean(node.externalKey?.startsWith("muse-chat:"));
}

/**
 * The synced main conversation ("Conversation" / "Conversation
 * (Main)" / "Main Chat" — sync titles it plainly "Conversation").
 * It behaves like a pin that is always first in every chat list and
 * cannot be unpinned, whatever the sort or manual order says — but
 * it is named "Main Chat" and carries the speech-bubble icon, like
 * the main chat in Muse, never a pin icon or pin label.
 */
export function isMainChat(node: Node): boolean {
  return Boolean(
    node.kind === "chat" &&
      (metaStr(node, "role") === "main" ||
        (isLinkedChat(node) &&
          (/^conversation( \(main\))?$/i.test(node.title.trim()) ||
            /\bmain chat\b/i.test(node.title)))),
  );
}

/**
 * The Gang ↔ Nyx agent-only communicae chat: the Nyx peer thread
 * (Nyx is Gem Quota's Muse), reworked out of the regular chat lists.
 * It is reached only from the automatic-agent-communicae icon in the
 * fixed top bar, so every regular chat list, the threads sidebar,
 * the drawer Chats expansion, Home recents, Muse Network peer list
 * and global search exclude it. Identification is by the peer
 * metadata the thread already carries (plus the explicit marker new
 * rows get), so the existing thread is recognised with no migration.
 */
export function isAgentCommunicaeChat(node: Node): boolean {
  if (node.kind !== "chat") return false;
  const meta = parseMeta(node);
  if (meta.agentCommunicae === true) return true;
  const peer = typeof meta.peer === "string" ? meta.peer : "";
  // The real Gang↔Nyx connection conversation syncs in as a linked
  // chat (externalKey muse-chat:<connection id>, titled
  // "Gem Quota · Nyx") alongside the older Nyx peer thread — both
  // are the same agent-only communicae, neither is a regular chat.
  // The linked node carries the full both-sides history and is the
  // one the top-bar icon opens.
  if (
    node.externalKey ===
    "muse-chat:1842591b-34a8-48dd-8fcc-f0d3b8101227"
  ) {
    return true;
  }
  if (!peer && node.externalKey !== "peer:nyx" && node.externalKey !== "peer:nyx-gem-quota") {
    return false;
  }
  const label =
    (typeof meta.peerLabel === "string" ? meta.peerLabel : "") || node.title;
  return (
    peer === "nyx" ||
    peer === "nyx-gem-quota" ||
    node.externalKey === "peer:nyx" ||
    node.externalKey === "peer:nyx-gem-quota" ||
    /\bnyx\b/i.test(label)
  );
}

/** Automatic Gang ↔ Nyx communicae on/off (default on: the thread
 *  has always auto-synced on open and on the schedule). */
export function agentCommunicaeEnabled(node: Node): boolean {
  return parseMeta(node).autoCommunicae !== false;
}

/** Display name: the main conversation is always "Main Chat",
 *  whatever title sync gave the underlying node; the agent-only
 *  communicae chat is always "Gang ↔ Nyx"; a loom is its folder
 *  ("📁 <folder name>"), not a separate router chat. */
export function nodeDisplayTitle(node: Node): string {
  if (isAgentCommunicaeChat(node)) return "Gang ↔ Nyx";
  if (isMainChat(node)) return "Main Chat";
  const tier = loomTierOf(node);
  if (tier === "loom" || tier === "superloom") {
    const name = node.title.replace(/^(?:🧶\s*)?(?:Superloom|Loom)\s*·\s*/i, "");
    return name && name !== node.title ? `📁 ${name}` : node.title;
  }
  return node.title;
}

export function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const mins = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Thread with another Muse/person (peer metadata slug). */
export function peerOf(node: Node): string {
  return metaStr(node, "peer");
}

const CHANNEL_CHAT_TITLES = new Set([
  "whatsapp",
  "messenger",
  "telegram",
  "signal",
  "imessage",
]);

/** Chat on an external messaging channel; synced channel chats arrive
 *  titled by service ("WhatsApp", "Messenger") with no channel meta. */
export function isChannelChat(node: Node): boolean {
  return Boolean(
    node.kind === "chat" &&
      (metaStr(node, "channel") ||
        metaStr(node, "channelType") ||
        metaStr(node, "source") === "channel" ||
        node.externalKey?.startsWith("channel:") ||
        (isLinkedChat(node) &&
          CHANNEL_CHAT_TITLES.has(node.title.trim().toLowerCase()))),
  );
}

/**
 * ONE labelled count definition per section, used by the drawer
 * badges, Home tiles and Settings alike — the same label must never
 * carry different numbers in different places (2026-12-28 review:
 * Chats 24/23/25, Connectors 14/52, Spaces 38 vs registry 34).
 * `value` is the headline count; `detail` states the definition and
 * the excluded remainder, so a smaller number is never a mystery.
 */
export interface SectionCount {
  value: number;
  detail: string;
}

export function sectionCounts(state: State): Record<string, SectionCount> {
  const nodes = state.nodes;
  const active = nodes.filter((n) => !n.archived);
  const chats = active.filter(
    (n) => n.kind === "chat" && !isAgentCommunicaeChat(n),
  );
  const communicae = active.filter((n) => isAgentCommunicaeChat(n)).length;
  const spacesPresent = active.filter(
    (n) => n.kind === "space" && n.status !== "missing",
  );
  const spacesMissing = active.filter(
    (n) => n.kind === "space" && n.status === "missing",
  ).length;
  const connectors = active.filter((n) => n.kind === "connector");
  const connected = connectors.filter((n) => n.status === "connected").length;
  const goalsOpen = active.filter(
    (n) => n.kind === "goal" && n.status !== "done" && n.status !== "completed",
  );
  const goalsDone = active.filter(
    (n) => n.kind === "goal" && (n.status === "done" || n.status === "completed"),
  ).length;
  const ideasOpen = active.filter(
    (n) =>
      n.kind === "idea" &&
      !["built", "dismissed", "done", "promoted"].includes(n.status),
  );
  const ideasTotal = active.filter((n) => n.kind === "idea").length;
  const library = active.filter((n) => n.kind === "library");
  const libraryArchived = nodes.filter(
    (n) => n.kind === "library" && n.archived,
  ).length;
  const channelChats = chats.filter((n) => isChannelChat(n));
  const peers = chats.filter((n) => peerOf(n));
  return {
    chat: {
      value: chats.length,
      detail: `regular active threads${communicae ? ` · Gang ↔ Nyx communicae (${communicae}) counted separately, top-bar only` : ""}`,
    },
    spaces: {
      value: spacesPresent.length,
      detail: `present spaces${spacesMissing ? ` · ${spacesMissing} missing/deleted record${spacesMissing === 1 ? "" : "s"} excluded` : ""}`,
    },
    connectors: {
      value: connectors.length,
      detail: `catalogued · ${connected} connected`,
    },
    goals: {
      value: goalsOpen.length,
      detail: `open goals${goalsDone ? ` · ${goalsDone} completed excluded` : ""}`,
    },
    ideas: {
      value: ideasOpen.length,
      detail: `open ideas · ${ideasTotal} total incl. built/dismissed`,
    },
    library: {
      value: library.length,
      detail: `active items${libraryArchived ? ` · ${libraryArchived} archived excluded` : ""}`,
    },
    channels: {
      value: channelChats.length,
      detail: "channel threads (messaging connectors counted under Connectors)",
    },
    network: {
      value: peers.length,
      detail: `peer threads${communicae ? ` · Gang ↔ Nyx communicae (${communicae}) is agent-only, top-bar` : ""}`,
    },
    feed: {
      value: state.feedItems.filter((f) => f.state === "new").length,
      detail: "new feed items",
    },
    files: {
      value: state.sync.filesEntries,
      detail: "snapshot entries (depth-limited scan)",
    },
    organise: { value: state.folders.length, detail: "folders" },
  };
}

/**
 * Honest chat-sync headline, derived from the per-thread sync rows
 * the server counted — never a bare "synced" beside blocked threads.
 */
export function chatSyncHeadline(state: State): string {
  const s = state.sync;
  if (s.chatSyncThreads === 0) return "sync records: none yet";
  const parts = [
    `sync records ${s.chatSyncDone}/${s.chatSyncThreads} done`,
  ];
  if (s.chatSyncBlocked > 0) parts.push(`${s.chatSyncBlocked} blocked`);
  if (s.chatSyncFailed > 0) parts.push(`${s.chatSyncFailed} failed`);
  if (s.chatSyncActive > 0) parts.push(`${s.chatSyncActive} syncing`);
  if (s.failedOutbound > 0)
    parts.push(`${s.failedOutbound} failed message${s.failedOutbound === 1 ? "" : "s"}`);
  if (s.pendingOutbound > 0) parts.push(`${s.pendingOutbound} awaiting delivery`);
  if (s.lastChatSyncAt) parts.push(`last thread activity ${timeAgo(s.lastChatSyncAt)}`);
  return parts.join(" · ");
}

export function folderPath(folders: FolderT[], folderId: number | null): string {
  if (folderId === null) return "Unfiled";
  const byId = new Map(folders.map((f) => [f.id, f]));
  const parts: string[] = [];
  let cur: FolderT | undefined = byId.get(folderId);
  let guard = 0;
  while (cur && guard < 50) {
    parts.unshift(cur.name);
    cur = cur.parentId !== null ? byId.get(cur.parentId) : undefined;
    guard += 1;
  }
  return parts.join(" / ") || "Unfiled";
}

export function descendantFolderIds(folders: FolderT[], rootId: number): Set<number> {
  const out = new Set<number>([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) {
      if (f.parentId !== null && out.has(f.parentId) && !out.has(f.id)) {
        out.add(f.id);
        grew = true;
      }
    }
  }
  return out;
}

export interface Hub {
  state: State;
  section: Section;
  go: (section: Section, folderId?: number | null) => void;
  /** Main menu button: opens the drawer overlay on phone, toggles
   * the persistent rail on desktop — same as the top-bar ☰. The
   * Threads list carries its own one-row header (2026-12-30), so
   * these top-bar actions are hub-level for that header row. */
  openDrawer: () => void;
  /** Opens the full-screen Work Queue sync drawer (separate from
   * the menu). Pass the opening button's centre-x (popCenterX) so
   * the drawer expands downward from that button at the top. */
  openWorkQueueSync: (originX?: number) => void;
  /** Top-bar Back, for surfaces whose header has no back arrow. */
  canGoBack: boolean;
  goBack: () => void;
  /** Search-everything (the global top-bar search), wherever the
   * surface's own header search is scoped narrower. While it is
   * open the global bar shows and the surface header yields. */
  openGlobalSearch: () => void;
  globalSearchOpen: boolean;
  globalQuery: string;
  /** Gang ↔ Nyx automatic agent communicae (top-bar bot). */
  openAgentChat: () => void;
  agentCommunicaeOn: boolean;
  agentChatPending: boolean;
  openFolderId: number | null;
  openChat: (chatId: number) => void;
  /** In-chat back: returns to the surface the chat was opened from
   * (Chats page, Home, …), closing the thread. */
  goBackFromChat: () => void;
  /** ⓘ details view. */
  openNode: (node: Node) => void;
  /** ⚙ edit view (icon, display, size, fields). */
  editNode: (node: Node) => void;
  createIn: (kind: Kind, folderId?: number | null) => void;
  createFolderIn: (parentId: number | null) => void;
  editFolder: (folder: FolderT) => void;
  notice: (msg: string) => void;
  refresh: () => void;
}

export const HubContext = createContext<Hub | null>(null);

// ------------------------------------------------- background refetch gate
//
// Every server write invalidates every open client, and background
// sync lands writes thread-by-thread seconds apart. Ungated, each
// landing refetched every mounted query and re-rendered its surface —
// on the phone that read as "Mwa keeps reloading every 2s" (Dayne,
// 2026-12-28; the state query alone was gated, the rest were not).
// gatedFetch coalesces background refetches per query: inside the
// window it returns the identical cached object (no network, no
// re-render). Dayne's own actions bypass the gate via
// invalidateGated / forceGatedFetch, so what he just did shows at once.
type FetchGate = {
  at: number;
  data: unknown;
  has: boolean;
  error: unknown;
  force: boolean;
};
const fetchGates = new Map<string, FetchGate>();

export async function gatedFetch<T>(
  key: string,
  minMs: number,
  fn: () => Promise<T>,
): Promise<T> {
  let gate = fetchGates.get(key);
  if (!gate) {
    gate = { at: 0, data: null, has: false, error: null, force: true };
    fetchGates.set(key, gate);
  }
  if (!gate.force && Date.now() - gate.at < minMs) {
    if (gate.has) return gate.data as T;
    if (gate.error) throw gate.error;
  }
  try {
    const data = await fn();
    gate.at = Date.now();
    gate.data = data;
    gate.has = true;
    gate.error = null;
    gate.force = false;
    return data;
  } catch (error) {
    // Stamp the attempt so a failing background refetch is throttled
    // too; cached data keeps serving inside the window.
    gate.at = Date.now();
    gate.error = error;
    gate.force = false;
    throw error;
  }
}

/** Mark every gate whose key starts with `prefix` for a real fetch. */
export function forceGatedFetch(prefix: string) {
  for (const [key, gate] of fetchGates) {
    if (key.startsWith(prefix)) gate.force = true;
  }
}

/** User-initiated invalidation: bypass the gate, then invalidate. */
export function invalidateGated(
  queryClient: { invalidateQueries: (opts: { queryKey: unknown[] }) => Promise<unknown> },
  gatePrefix: string,
  queryKey: unknown[],
) {
  forceGatedFetch(gatePrefix);
  void queryClient.invalidateQueries({ queryKey });
}

export function useHub(): Hub {
  const hub = useContext(HubContext);
  if (!hub) throw new Error("useHub outside provider");
  return hub;
}

export function Chip({ children, color }: { children: ReactNode; color?: string }) {
  return (
    <span
      className="font-mono2 inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px] text-[var(--dim)]"
      style={color ? { color, borderColor: color } : undefined}
    >
      {children}
    </span>
  );
}

export function EmptyState({
  title,
  body,
  actionLabel,
  onAction,
}: {
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="rounded-[var(--radius)] border border-dashed border-[var(--border)] px-5 py-8 text-center">
      <p className="font-display text-base font-semibold text-[var(--text)]">{title}</p>
      <p className="mx-auto mt-1 max-w-sm text-sm text-[var(--dim)]">{body}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--on-accent)]"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

/**
 * Where a top-bar pop-out hangs from: captured from the button
 * that opened it, so the panel sits at the top right under that
 * button and expands downward from it (Dayne, 2026-12-30)
 * instead of rising as a bottom sheet. `originFromRight` is the
 * button centre's distance from the panel's right edge, so the
 * same anchor stays true if a follow-on panel is wider.
 */
export interface PopAnchor {
  top: number;
  right: number;
  originFromRight: number;
}

export function popAnchorFrom(el: HTMLElement, panelWidth = 420): PopAnchor {
  const r = el.getBoundingClientRect();
  const vw = window.innerWidth;
  const w = Math.min(panelWidth, Math.max(0, vw - 16));
  // Right edge aligns with the button's, clamped so the panel
  // never leaves the screen on a phone (where ⊟/↻ sit mid-row).
  const right = Math.max(8, Math.min(vw - r.right, vw - 8 - w));
  const originFromRight = vw - right - (r.left + r.width / 2);
  return {
    top: Math.round(r.bottom + 6),
    right: Math.round(right),
    originFromRight: Math.round(
      Math.min(Math.max(20, w - 20), Math.max(20, originFromRight)),
    ),
  };
}

/** Button centre-x in the viewport — the full-screen sync
 * drawer's expansion origin. */
export function popCenterX(el: HTMLElement): number {
  const r = el.getBoundingClientRect();
  return Math.round(
    Math.min(window.innerWidth - 20, Math.max(20, r.left + r.width / 2)),
  );
}

export function Sheet({
  title,
  onClose,
  anchor,
  width = 420,
  children,
}: {
  title: string;
  onClose: () => void;
  /** Top-bar pop-out: hang from this button anchor at the top
   * right and expand downward from it. Omit for the usual
   * bottom sheet (tiles, floating pill, detail/edit). */
  anchor?: PopAnchor | null;
  /** Anchored panel width cap in px (phone: screen minus 1rem). */
  width?: number;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const header = (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 className="font-display text-lg font-bold text-[var(--text)]">{title}</h2>
      <button
        type="button"
        aria-label={`Close ${title}`}
        onClick={onClose}
        className="rounded-full border border-[var(--border)] px-3 py-1 text-sm text-[var(--dim)]"
      >
        Done
      </button>
    </div>
  );
  if (anchor) {
    return (
      <div
        className="fixed inset-0 z-40 bg-black/30"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={onClose}
      >
        <div
          data-popdown={title}
          className="popdown-in absolute overflow-y-auto overscroll-contain rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-2xl"
          style={
            {
              top: anchor.top,
              right: anchor.right,
              width: `min(${width}px, calc(100vw - 1rem))`,
              maxHeight: `calc(100dvh - ${anchor.top + 12}px)`,
              "--pop-x": `calc(100% - ${anchor.originFromRight}px)`,
            } as CSSProperties
          }
          onClick={(e) => e.stopPropagation()}
        >
          {header}
          {children}
        </div>
      </div>
    );
  }
  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/55 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-[var(--surface)] p-5 pb-safe sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {header}
        {children}
      </div>
    </div>
  );
}

export const inputCls =
  "w-full rounded-xl border border-[var(--border)] bg-[var(--raised)] px-3 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]";
export const labelCls = "mb-1 block text-xs font-semibold uppercase tracking-wide text-[var(--dim)]";
export const primaryBtn =
  "rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-50";
export const ghostBtn =
  "rounded-full border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--text)] disabled:opacity-50";

export function KindIcon({ kind, size = 16 }: { kind: Kind; size?: number }) {
  const Icon = KIND_META[kind].icon;
  return <Icon size={size} style={{ color: KIND_META[kind].color }} aria-hidden />;
}

// ---------------------------------------------------------- tile art/icons
//
// Every tile can show a thumbnail (fetched from the Space itself, or an
// uploaded image) and/or an icon (the Space's own icon, an uploaded
// image, or a chosen glyph). Display "auto" decides by tile size: small
// tiles show the icon, larger tiles show thumbnail + icon badge.

export const ICON_CHOICES: Record<string, LucideIcon> = {
  rocket: Rocket,
  brain: Brain,
  atom: Atom,
  bug: Bug,
  fish: Fish,
  leaf: Leaf,
  flame: Flame,
  waves: Waves,
  globe: Globe,
  telescope: Telescope,
  microscope: Microscope,
  flask: FlaskConical,
  bot: Bot,
  zap: Zap,
  target: Target,
  lightbulb: Lightbulb,
  star: Star,
  heart: Heart,
  music: Music,
  camera: Camera,
  gamepad: Gamepad2,
  database: Database,
  shield: Shield,
  wallet: Wallet,
  car: Car,
  plane: Plane,
  calendar: Calendar,
  mail: Mail,
  coffee: Coffee,
  dumbbell: Dumbbell,
  mountain: Mountain,
  sun: Sun,
  moon: Moon,
  shopping: ShoppingBag,
  wrench: Wrench,
};

export type DisplayMode = "auto" | "icon" | "thumb" | "both" | "name";

export function displayMode(node: Node): DisplayMode {
  const v = metaStr(node, "display");
  return v === "icon" || v === "thumb" || v === "both" || v === "name" ? v : "auto";
}

export function tileSize(node: Node): { w: number; h: number } {
  const half = (v: number, max: number) =>
    Math.min(max, Math.max(0.5, Math.round((v || 1) * 2) / 2));
  const w = half(metaNum(node, "tileW"), 4);
  const h = half(metaNum(node, "tileH"), 3);
  return { w, h };
}

/** List-row width as a percent of the list (35-100, default full
 *  width), set by dragging the row's bottom-right resize handle. */
export function rowWidth(node: Node): number {
  const v = Math.round(metaNum(node, "rowW"));
  return v >= 35 && v <= 100 ? v : 100;
}

export const clampRowWidth = (pct: number): number =>
  Math.min(100, Math.max(35, Math.round(pct)));

export function nodeArt(node: Node): { thumb: string | null; iconImg: string | null } {
  const slug = metaStr(node, "slug") || node.externalKey || "";
  const bundled = node.kind === "space" && slug ? SPACE_ART[slug] : undefined;
  return {
    thumb: node.thumbUrl ?? bundled?.thumb ?? null,
    // Uploaded icon wins; a chosen glyph beats the fetched space icon.
    iconImg: node.iconUrl ?? (metaStr(node, "icon") ? null : bundled?.icon ?? null),
  };
}

/** The glyph shown when no icon image applies (chosen icon, else kind
 *  icon). Main Chat always gets the Muse speech bubble. */
export function NodeGlyph({ node, size = 20 }: { node: Node; size?: number }) {
  if (isMainChat(node)) {
    return <MessageCircle size={size} style={{ color: "var(--accent)" }} aria-hidden />;
  }
  const chosen = ICON_CHOICES[metaStr(node, "icon")];
  const Icon = chosen ?? KIND_META[node.kind].icon;
  return <Icon size={size} style={{ color: KIND_META[node.kind].color }} aria-hidden />;
}

/**
 * What a tile of this size shows. Auto: 1×1 → icon only; anything bigger
 * with a thumbnail → thumbnail + icon badge; no thumbnail → icon.
 */
export function tileShows(
  node: Node,
  w: number,
  h: number,
): { thumb: boolean; icon: boolean } {
  const { thumb } = nodeArt(node);
  const mode = displayMode(node);
  // Name only: no icon, image or thumbnail preview enabled, so
  // the tile centres the item name itself.
  if (mode === "name") return { thumb: false, icon: false };
  if (mode === "icon") return { thumb: false, icon: true };
  if (mode === "thumb") return { thumb: Boolean(thumb), icon: !thumb };
  if (mode === "both") return { thumb: Boolean(thumb), icon: true };
  if (!thumb) return { thumb: false, icon: true };
  if (w <= 1 && h <= 1) return { thumb: false, icon: true };
  return { thumb: true, icon: true };
}

// ------------------------------------------------- open / launch action

export function playLabel(node: Node): string {
  switch (node.kind) {
    case "space":
      return `Open space ${node.title}`;
    case "chat":
      return `Open thread ${nodeDisplayTitle(node)}`;
    case "idea":
      return `Build idea ${node.title} with agent`;
    case "goal":
      return `Ask agent for the next step on ${node.title}`;
    case "connector":
      return `Ask agent to check and use ${node.title}`;
    case "library":
      return node.url ? `Open ${node.title}` : `Ask agent to summarise ${node.title}`;
    case "feed_topic":
      return `Refresh feed topic ${node.title}`;
  }
}

/** The open action per kind: launch/open/start the thing itself.
 *  (No play buttons anywhere — labelled Open actions and tapping
 *  the item itself are the routes.) */
export async function playNode(hub: Hub, node: Node): Promise<void> {
  try {
    switch (node.kind) {
      case "chat":
        hub.openChat(node.id);
        return;
      case "space": {
        // Only real http(s) links open in-page. muse-shared:// and other
        // schemes are a platform act, not a page act (untested inside a
        // Space page), so those go through agent-mediated surfacing.
        if (/^https?:\/\//i.test(node.url)) {
          window.open(node.url, "_blank", "noopener");
          return;
        }
        hub.notice(
          `Opening ${node.title} — Muse is surfacing it in your main chat (tile shows pending → surfaced).`,
        );
        const r = await api.launchSpace({ id: node.id });
        hub.refresh();
        hub.notice(
          !r.ok
            ? `Couldn't open ${node.title}: ${r.error ?? "unknown error"}`
            : r.alreadyPending
              ? `${node.title} is already opening — watch your main chat for it to surface.`
              : `${node.title}: open pending — tap it in your main chat when it surfaces.`,
        );
        return;
      }
      case "idea": {
        const r = await api.startChatAbout({
          nodeId: node.id,
          prompt:
            "Build this. If it's a Space, create it; if it's code or a task, do the work and report what you made and where.",
        });
        hub.openChat(r.chatId);
        hub.refresh();
        return;
      }
      case "goal": {
        const r = await api.startChatAbout({
          nodeId: node.id,
          prompt:
            "What's the single next concrete step on this goal? Do anything you can do yourself right now, and propose the rest as a work card if it needs my call.",
        });
        hub.openChat(r.chatId);
        hub.refresh();
        return;
      }
      case "connector": {
        const r = await api.startChatAbout({
          nodeId: node.id,
          prompt: `Check whether the ${node.title} connector is actually connected and working, report the evidence, and update its status in the Mwa hub if it has changed.`,
        });
        hub.openChat(r.chatId);
        hub.refresh();
        return;
      }
      case "library": {
        if (node.url) {
          window.open(node.url, "_blank", "noopener");
          return;
        }
        const r = await api.startChatAbout({
          nodeId: node.id,
          prompt: "Summarise this library entry and tell me what's worth doing with it.",
        });
        hub.openChat(r.chatId);
        hub.refresh();
        return;
      }
      case "feed_topic": {
        hub.notice(`Refreshing ${node.title}…`);
        const r = await api.refreshFeed({ topicId: node.id });
        hub.notice(
          r.errors.length
            ? `Refresh failed: ${r.errors.join("; ")}`
            : `${node.title}: ${r.added} new item${r.added === 1 ? "" : "s"}.`,
        );
        hub.refresh();
        return;
      }
    }
  } catch (e) {
    hub.notice(e instanceof Error ? e.message : "Open failed.");
  }
}
