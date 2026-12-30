// Main side drawer — replaces the old bottom tab bar.
//
// A ☰ button opens a left overlay panel with a backdrop on phone; on
// desktop the same panel is the persistent left rail. (The threads
// drawer lives on the right.)
//
// The whole drawer is ONE long-press-reorganisable list, grouped by
// header dividers: main nav (Feed, Ideas, Goals, Muse Network,
// Channels), Chats & Spaces (each button opens its page; the arrow on
// its right expands pinned + 10 most recent inline — Main Chat has no
// sidebar link, it expands on the Chats page), In this Space (Home,
// Work, Work Queue, Connectors, Library, Files, Folders), System
// (Settings), the folder tree,
// the folder tree, the sync footer, and any custom items Dayne adds —
// text labels, line dividers, empty spacer dividers, and shortcuts to
// sections, spaces, chats, ideas, goals, library entries, connectors,
// feed topics and folders. Anything drags anywhere, across the old
// group boundary; order persists server-side (layout group
// `items:drawer`). Folders can be created right here (header button,
// or in the tree) and still reorganise among siblings inside the tree.
// Tap a custom item to edit or delete it. Long-press any item and
// release without moving to rename it inline (title becomes a text
// box, prefilled; Enter/blur saves, Escape cancels); long-press and
// drag to reorganise, or drop on the red "Drag here to delete"
// region at the bottom to delete/remove it — built-ins and
// Chats/Spaces items only leave the sidebar (re-add in Edit mode),
// custom items and folders ask first (folder contents move up).
//
// Edit mode (header pencil — the non-long-press path): every built-in
// entry gets a remove button, custom items/shortcuts a delete button,
// and folders edit/delete (with confirm; contents move up, nothing
// inside is deleted). Removed built-ins persist server-side
// (`drawer_hidden`) so reload/sync never resurrects them; the edit
// panel re-adds them individually or restores the default sidebar,
// and Settings carries the same restore. Adding more: the + panel
// creates labels/dividers/shortcuts, folders from the header/tree.

import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  BookMarked,
  Bot,
  Check,
  ChevronDown, Folder as FolderIcon,
  FolderPlus,
  FolderTree as FolderTreeIcon,
  Globe,
  GripVertical,
  Hammer,
  Hash,
  Heart,
  Home,
  Lightbulb,
  Link2,
  MessageCircle,
  Minus,
  Pencil,
  Pin,
  Plug,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  RotateCcw,
  Rss,
  Settings,
  Shapes,
  Space,
  Star,
  Target,
  Trash2,
  Type,
  Users,
  X,
  Zap,
  type LucideIcon
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";
import {
  MainChatEntry,
  chatPinRank,
  drawerChatPreview,
  isMainChat,
  pinBlockIds,
  syncChatsNotice,
  syncFromMuseNotice,
} from "./chat";
import { ReorderableList } from "./layout";
import { isChatSyncWork } from "./work";
import { InlineRenameInput } from "./reorder";
import { FolderTree } from "./tree";
import {
  KIND_META,
  SECTION_META,
  chatSyncHeadline,
  folderPath,
  sectionCounts,
  ghostBtn,
  isAgentCommunicaeChat,
  loomTierOf,
  metaStr,
  nodeDisplayTitle,
  playNode,
  primaryBtn,
  timeAgo,
  useHub,
  type Kind,
  type Node,
  type Section,
  type State,
} from "./shared";

const FIELDS = actionFields<typeof Actions>();

const MUSE_GROUP: Section[] = ["feed", "ideas", "goals", "network", "channels"];

const CHATS_SPACES_GROUP: Section[] = ["chat", "spaces"];

const SPACE_GROUP: Section[] = [
  "home",
  "work",
  "work-queue",
  "connectors",
  "library",
  "files",
  "organise",
];

const SYSTEM_GROUP: Section[] = ["settings"];

/**
 * Sidebar heading typography — the stylish mono caps. Built-in
 * headings and Dayne's own text labels (e.g. "Muse Menu") share
 * this one class, in display and in the rename box alike, so a
 * custom label never sits in a different font from its neighbours.
 */
const SIDEBAR_HEADING_CLASS =
  "font-mono2 text-[11px] font-normal uppercase tracking-widest text-[var(--dim)]";


type DrawerItem = State["drawerItems"][number];
type DrawerItemKind = DrawerItem["kind"];

type DrawerEntry =
  | { type: "section"; id: string; section: Section }
  | { type: "heading"; id: string; label: string }
  | { type: "folders"; id: string }
  | { type: "custom"; id: string; item: DrawerItem }
  | { type: "footer"; id: string };

/** Glyphs a sidebar shortcut/button may carry (server validates names). */
const DRAWER_ICONS: Record<string, LucideIcon> = {
  star: Star,
  zap: Zap,
  bot: Bot,
  home: Home,
  message: MessageCircle,
  shapes: Shapes,
  rss: Rss,
  lightbulb: Lightbulb,
  target: Target,
  plug: Plug,
  book: BookMarked,
  files: FolderTreeIcon,
  settings: Settings,
  refresh: RefreshCw,
  plus: Plus,
  folder: FolderIcon,
  heart: Heart,
  rocket: Rocket,
  globe: Globe,
  check: Check,
  hammer: Hammer,
  users: Users,
  hash: Hash,
  link: Link2,
};

/** Every real button/action in the hub that can sit in the sidebar. */
const ACTION_BUTTONS: Array<{ id: string; label: string; icon: string }> = [
  { id: "new-chat", label: "New thread", icon: "message" },
  { id: "new-idea", label: "New idea", icon: "lightbulb" },
  { id: "new-goal", label: "New goal", icon: "target" },
  { id: "new-library", label: "New library entry", icon: "book" },
  { id: "new-feed-topic", label: "New feed topic", icon: "rss" },
  { id: "sync-from-muse", label: "Sync from Muse", icon: "refresh" },
  { id: "sync-chats", label: "Sync threads both ways", icon: "refresh" },
  { id: "disk-scan", label: "Disk scan for spaces (best-effort)", icon: "shapes" },
  { id: "refresh-files", label: "Refresh files snapshot", icon: "files" },
  { id: "refresh-feed", label: "Refresh feed", icon: "rss" },
  { id: "clear-finished-work", label: "Clear finished work", icon: "check" },
];

function entryLabel(
  entry: DrawerEntry,
  labels: Record<string, string> = {},
): string {
  const override = labels[entry.id];
  if (override && (entry.type === "section" || entry.type === "heading")) {
    return override;
  }
  switch (entry.type) {
    case "section":
      return SECTION_META.find((s) => s.id === entry.section)?.label ?? entry.section;
    case "heading":
      return entry.label;
    case "folders":
      return "Folder tree";
    case "custom": {
      const item = entry.item;
      if (item.kind === "shortcut" && item.targetType === "section") {
        // Saved shortcuts to merged-away surfaces land on the one
        // remaining entry, labelled plainly.
        if (
          (item.targetRef === "chat" ||
            item.targetRef === "side-chats" ||
            item.targetRef === "main-chat") &&
          (item.text === "All Chats" ||
            item.text === "Side Chats" ||
            item.text === "Main Chat")
        )
          return "Threads";
        if (
          (item.targetRef === "spaces" || item.targetRef === "all-spaces") &&
          item.text === "Spaces"
        )
          return "Spaces";
      }
      return item.kind === "text" || item.kind === "shortcut"
        ? item.text
        : item.kind === "line"
          ? "Line divider"
          : "Empty divider";
    }
    case "footer":
      return "Sync status";
  }
}

export function MainDrawer({
  activeSection,
  onClose,
}: {
  /** Section to highlight — the open thread's category when in a thread. */
  activeSection: Section;
  onClose: () => void;
}) {
  const hub = useHub();
  const { state } = hub;
  const active = state.nodes.filter((n) => !n.archived);

  // Add / edit custom drawer items (text label, line, empty spacer,
  // shortcut). Edit mode removes built-ins and deletes customs/folders.
  const [addOpen, setAddOpen] = useState(false);
  // The picker opens on page buttons (Spaces / Chats / Library /
  // every top-level page); individual spaces/chats/items are the
  // "One …" target types beside it.
  const [addKind, setAddKind] = useState<DrawerItemKind>("shortcut");
  const [addText, setAddText] = useState("");
  const [addError, setAddError] = useState("");
  const [shortcutTarget, setShortcutTarget] = useState<
    "section" | "action" | "folder" | Kind
  >("section");
  const [shortcutSearch, setShortcutSearch] = useState("");
  const [addIcon, setAddIcon] = useState("");
  const [editIcon, setEditIcon] = useState("");
  const [specialSearch, setSpecialSearch] = useState({ chat: "", space: "" });
  const [spacesSearchOpen, setSpacesSearchOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editKind, setEditKind] = useState<DrawerItemKind>("text");
  const [editText, setEditText] = useState("");
  const [editError, setEditError] = useState("");
  const [editMode, setEditMode] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);
  // Inline rename (still long-press): key is `entry:<id>` for drawer
  // entries, `chat:<nodeId>` / `space:<nodeId>` for list items.
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  // Drag-to-delete on a custom item asks first (it really deletes).
  const [pendingDeleteCustom, setPendingDeleteCustom] =
    useState<DrawerItem | null>(null);
  const labels = state.drawerLabels;
  const labelOf = (entry: DrawerEntry) => entryLabel(entry, labels);

  const createItem = useMutation({
    mutationFn: (args: {
      kind: DrawerItemKind;
      text: string;
      targetType?: "section" | "node" | "folder" | "action";
      targetRef?: string;
      icon?: string;
    }) =>
      api.createDrawerItem({
        kind: args.kind,
        text: args.text,
        targetType: args.targetType,
        targetRef: args.targetRef ?? "",
        icon: args.icon ?? "",
      }),
    onSuccess: (_r, args) => {
      setAddOpen(false);
      setAddText("");
      setAddIcon("");
      setShortcutSearch("");
      setAddError("");
      hub.notice(
        args.kind === "text"
          ? "Text label added to the sidebar — long-press it to move it."
          : args.kind === "line"
            ? "Line divider added — long-press it to move it."
            : args.kind === "space"
              ? "Empty divider added — long-press it to move it."
              : `Shortcut “${args.text}” added to the sidebar — long-press it to move it.`,
      );
      hub.refresh();
    },
    onError: (e) =>
      setAddError(e instanceof Error ? e.message : "Couldn't add sidebar item."),
  });
  const setEntryHidden = useMutation({
    mutationFn: (args: { entryId: string; hidden: boolean; label: string }) =>
      api.setDrawerEntryHidden({ entryId: args.entryId, hidden: args.hidden }),
    onSuccess: (_r, args) => {
      hub.notice(
        args.hidden
          ? `${args.label} removed from the sidebar — re-add it any time in Edit mode.`
          : `${args.label} is back in the sidebar.`,
      );
      hub.refresh();
    },
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Couldn't update the sidebar."),
  });
  const restoreDefaults = useMutation({
    mutationFn: () => api.restoreDrawerDefaults({}),
    onSuccess: (r) => {
      setConfirmRestore(false);
      hub.notice(
        r.restored > 0
          ? `Default sidebar restored — ${r.restored} removed ${r.restored === 1 ? "entry" : "entries"} back. Custom items and shortcuts kept.`
          : "Default sidebar restored. Custom items and shortcuts kept.",
      );
      hub.refresh();
    },
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Couldn't restore the sidebar."),
  });
  const updateItem = useMutation({
    mutationFn: () =>
      api.updateDrawerItem({
        id: editingId as number,
        kind: editKind,
        text:
          editKind === "text" || editKind === "shortcut"
            ? editText.trim()
            : "",
        icon: editIcon,
      }),
    onSuccess: () => {
      setEditingId(null);
      setEditError("");
      hub.notice("Sidebar item updated.");
      hub.refresh();
    },
    onError: (e) =>
      setEditError(e instanceof Error ? e.message : "Couldn't update drawer item."),
  });
  const deleteItem = useMutation({
    mutationFn: (id: number) => api.deleteDrawerItem({ id }),
    onSuccess: () => {
      setEditingId(null);
      hub.notice("Sidebar item removed.");
      hub.refresh();
    },
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Couldn't remove drawer item."),
  });

  /** Persist an inline rename by target key; throws so the rename
   *  box can show the error and stay open. */
  const commitRename = async (key: string, initial: string, value: string) => {
    if (key.startsWith("entry:")) {
      const entryId = key.slice("entry:".length);
      if (entryId.startsWith("custom:")) {
        await api.updateDrawerItem({
          id: Number(entryId.slice("custom:".length)),
          text: value,
        });
      } else {
        await api.setDrawerEntryLabel({ entryId, label: value });
      }
    } else {
      const nodeId = Number(key.split(":")[1]);
      await api.updateNode({ id: nodeId, title: value });
    }
    setRenamingKey(null);
    hub.notice(
      key.startsWith("entry:") && !key.startsWith("entry:custom:")
        ? `Sidebar item renamed to “${value}” (page titles unchanged).`
        : `Renamed “${initial}” to “${value}”.`,
    );
    hub.refresh();
  };

  /**
   * The rename box for one title, or null when not renaming it.
   * `typeClassName` is the displayed title's typography, passed
   * through so the box keeps the exact same font (headings keep
   * their mono caps) instead of switching to a generic input font.
   */
  const renameBox = (
    key: string,
    initial: string,
    ariaLabel: string,
    inputProps: Record<string, unknown>,
    typeClassName: string,
  ) =>
    renamingKey === key ? (
      <InlineRenameInput
        key={key}
        initial={initial}
        ariaLabel={ariaLabel}
        inputProps={inputProps}
        className={typeClassName}
        onCancel={() => setRenamingKey(null)}
        onCommit={(value) => commitRename(key, initial, value)}
      />
    ) : null;

  const setSpecialCollapsed = useMutation({
    mutationFn: (args: { kind: "chat" | "space"; collapsed: boolean }) =>
      api.setDrawerSpecialCollapsed(args),
    onSuccess: hub.refresh,
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Couldn't update the folder."),
  });
  const setSpecialItemHidden = useMutation({
    mutationFn: (args: {
      kind: "chat" | "space";
      nodeId: number;
      hidden: boolean;
      title: string;
    }) =>
      api.setDrawerSpecialItemHidden({
        kind: args.kind,
        nodeId: args.nodeId,
        hidden: args.hidden,
      }),
    onSuccess: (_r, args) => {
      hub.notice(
        args.hidden
          ? `“${args.title}” removed from ${args.kind === "chat" ? "Threads" : "Spaces"} — the ${args.kind} itself is untouched. Re-add it in Edit mode.`
          : `“${args.title}” is back in ${args.kind === "chat" ? "Threads" : "Spaces"}.`,
      );
      hub.refresh();
    },
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Couldn't update the folder."),
  });

  /** Run an any-button sidebar shortcut: the same real actions the
   *  hub's own buttons run, with the same honest notices. */
  const runButtonAction = async (actionId: string) => {
    try {
      switch (actionId) {
        case "new-chat":
          hub.createIn("chat");
          return;
        case "new-idea":
          hub.createIn("idea");
          return;
        case "new-goal":
          hub.createIn("goal");
          return;
        case "new-library":
          hub.createIn("library");
          return;
        case "new-feed-topic":
          hub.createIn("feed_topic");
          return;
        case "sync-from-muse": {
          const r = await api.requestSync({});
          hub.notice(syncFromMuseNotice(r));
          break;
        }
        case "sync-chats": {
          const r = await api.requestTwoWaySync({});
          hub.notice(syncChatsNotice(r));
          break;
        }
        case "disk-scan": {
          const r = await api.refreshInventory({});
          hub.notice(r.note);
          break;
        }
        case "refresh-files": {
          const r = await api.requestFilesRefresh({});
          hub.notice(
            r.ok
              ? "Files refresh requested — your agent is re-scanning and will push a fresh snapshot."
              : `Files refresh couldn't start: ${r.error ?? "unknown error"}`,
          );
          break;
        }
        case "refresh-feed": {
          hub.notice("Refreshing feed topics…");
          const r = await api.refreshFeed({});
          hub.notice(
            r.errors.length
              ? `Feed refresh: ${r.added} new, errors: ${r.errors.join("; ")}`
              : `Feed refreshed — ${r.added} new item${r.added === 1 ? "" : "s"}.`,
          );
          break;
        }
        case "clear-finished-work": {
          const r = await api.clearFinishedWork({});
          hub.notice(
            `Cleared ${r.cleared} finished work item${r.cleared === 1 ? "" : "s"}.`,
          );
          break;
        }
        default:
          hub.notice("That sidebar button's action no longer exists — delete it in Edit mode.");
          return;
      }
      hub.refresh();
    } catch (e) {
      hub.notice(e instanceof Error ? e.message : "That button failed.");
    }
  };

  const orderedGroup = (group: "muse" | "space", defaults: Section[]): Section[] => {
    const stored = state.drawerOrder[group].filter((s): s is Section =>
      defaults.includes(s as Section),
    );
    return [...stored, ...defaults.filter((s) => !stored.includes(s))];
  };

  const sectionEntries = (sections: Section[]): DrawerEntry[] =>
    sections.map(
      (section): DrawerEntry => ({ type: "section", id: `section:${section}`, section }),
    );
  const allEntries: DrawerEntry[] = [
    ...sectionEntries(orderedGroup("muse", MUSE_GROUP)),
    { type: "heading", id: "heading:chats-spaces", label: "Threads & Spaces" },
    ...sectionEntries(CHATS_SPACES_GROUP),
    { type: "heading", id: "heading:in-this-space", label: "In this Space" },
    ...sectionEntries(orderedGroup("space", SPACE_GROUP)),
    ...state.drawerItems.map(
      (item): DrawerEntry => ({ type: "custom", id: `custom:${item.id}`, item }),
    ),
    { type: "heading", id: "heading:folders", label: "Folders" },
    { type: "folders", id: "folders" },
    { type: "heading", id: "heading:system", label: "System" },
    ...sectionEntries(SYSTEM_GROUP),
    { type: "footer", id: "footer" },
  ];
  const hiddenIds = new Set(state.drawerHidden);
  const removedEntries = allEntries.filter((entry) => hiddenIds.has(entry.id));
  const orderedEntries = (() => {
    const stored = state.layoutOrders["items:drawer"] ?? [];
    if (stored.length === 0) return allEntries;
    const rank = new Map(stored.map((id, i) => [id, i]));
    const known = allEntries
      .filter((entry) => rank.has(entry.id))
      .sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
    const fresh = allEntries.filter((entry) => !rank.has(entry.id));
    const out = [...known];
    for (const entry of fresh) {
      // Splice at base position: before the next base-order neighbour
      // already placed, else append.
      const baseIndex = allEntries.indexOf(entry);
      const next = allEntries
        .slice(baseIndex + 1)
        .find((candidate) => out.some((placed) => placed.id === candidate.id));
      if (next) out.splice(out.findIndex((placed) => placed.id === next.id), 0, entry);
      else out.push(entry);
    }
    return out;
  })();
  const entries = orderedEntries
    .filter((entry) => !hiddenIds.has(entry.id))
    // No duplicate/consecutive headings: a heading directly after
    // another heading (or a custom text label with the same words)
    // is dropped outside Edit mode, where it stays removable.
    .filter((entry, i, arr) => {
      if (editMode || entry.type !== "heading") return true;
      const prev = arr[i - 1];
      if (!prev) return true;
      if (prev.type === "heading") return false;
      if (
        prev.type === "custom" &&
        prev.item.kind === "text" &&
        prev.item.text.trim().toLowerCase() ===
          labelOf(entry).trim().toLowerCase()
      )
        return false;
      return true;
    });

  const unified = sectionCounts(state);
  const countFor = (id: Section): number | null => {
    switch (id) {
      case "feed":
      case "ideas":
      case "goals":
      case "network":
      case "spaces":
      case "channels":
      case "chat":
      case "connectors":
      case "library":
      case "files":
      case "organise":
        return unified[id]?.value ?? null;
      case "settings":
      case "home":
        return null;
      case "work":
        // Real work only — chat-sync bookkeeping folds into the Work
        // page's Chat sync card and must not inflate this badge while
        // a sync burst runs thread by thread.
        return state.workItems.filter(
          (w) =>
            !isChatSyncWork(w) &&
            ["queued", "working", "blocked", "proposed", "accepted"].includes(w.status),
        ).length;
      case "work-queue":
        // Server-counted over every gang-queue row, so the drawer
        // count agrees with the Work Queue page/drawer counts.
        return state.sync.gangQueueOpen;
    }
  };

  const sharedSpaces = active.filter(
    (n) => n.kind === "space" && metaStr(n, "host") && metaStr(n, "host") !== "Dayne",
  ).length;

  /**
   * Picker targets for the any-button/shortcut add panel. "Page"
   * targets are every top-level page itself (Spaces, Chats,
   * Library, …); the "One …" types target individual items.
   * Adding a page that already has a sidebar button is allowed —
   * each button is its own entry (rename/drag/delete-zone work
   * per button, duplicates don't break anything) — the row just
   * says it's already in the sidebar.
   */
  const shortcutTargets: Array<{
    label: string;
    detail: string;
    targetType: "section" | "node" | "folder" | "action";
    targetRef: string;
    icon: string;
    Icon: LucideIcon;
  }> = (() => {
    const q = shortcutSearch.trim().toLowerCase();
    const match = (label: string) => !q || label.toLowerCase().includes(q);
    if (shortcutTarget === "section") {
      const normaliseRef = (ref: string) =>
        ref === "side-chats" || ref === "main-chat"
          ? "chat"
          : ref === "all-spaces"
            ? "spaces"
            : ref;
      const inSidebar = new Set<string>([
        ...entries
          .filter((entry) => entry.type === "section")
          .map((entry) => (entry.type === "section" ? entry.section : "")),
        ...state.drawerItems
          .filter(
            (item) => item.kind === "shortcut" && item.targetType === "section",
          )
          .map((item) => normaliseRef(item.targetRef)),
      ]);
      return SECTION_META.filter((sec) => match(sec.label)).map((sec) => ({
        label: sec.label,
        detail: inSidebar.has(sec.id) ? "Page · in sidebar" : "Page",
        targetType: "section" as const,
        targetRef: sec.id,
        icon: "",
        Icon: sec.icon,
      }));
    }
    if (shortcutTarget === "action") {
      return ACTION_BUTTONS.filter((a) => match(a.label)).map((a) => ({
        label: a.label,
        detail: "",
        targetType: "action" as const,
        targetRef: a.id,
        icon: a.icon,
        Icon: DRAWER_ICONS[a.icon] ?? Zap,
      }));
    }
    if (shortcutTarget === "folder") {
      return [...state.folders]
        .sort((a, b) => a.name.localeCompare(b.name))
        .filter((f) => match(f.name))
        .slice(0, 80)
        .map((f) => ({
          label: folderPath(state.folders, f.id),
          detail: "",
          targetType: "folder" as const,
          targetRef: String(f.id),
          icon: "folder",
          Icon: FolderIcon,
        }));
    }
    return active
      .filter(
        (n) =>
          n.kind === shortcutTarget &&
          !isAgentCommunicaeChat(n) &&
          match(nodeDisplayTitle(n)),
      )
      .sort((a, b) => nodeDisplayTitle(a).localeCompare(nodeDisplayTitle(b)))
      .slice(0, 80)
      .map((n) => ({
        label: nodeDisplayTitle(n),
        detail: "",
        targetType: "node" as const,
        targetRef: String(n.id),
        icon: "",
        Icon: KIND_META[n.kind].icon,
      }));
  })();

  const kindButtons = (
    kind: DrawerItemKind,
    setKind: (k: DrawerItemKind) => void,
    prefix: string,
    includeShortcut = false,
  ) => (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${prefix} sidebar item kind`}>
      {(
        [
          ["text", "Text", Type],
          ["line", "Line divider", Minus],
          ["space", "Empty divider", Space],
          ...(includeShortcut
            ? [["shortcut", "Button / shortcut", Link2] as const]
            : []),
        ] as const
      ).map(([value, label, Icon]) => (
        <button
          key={value}
          type="button"
          aria-label={`${prefix} ${label.toLowerCase()}`}
          aria-pressed={kind === value}
          className={`flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium ${
            kind === value
              ? "bg-[var(--accent)] text-[var(--on-accent)]"
              : "border border-[var(--border)] text-[var(--dim)]"
          }`}
          onClick={() => setKind(value)}
        >
          <Icon size={13} /> {label}
        </button>
      ))}
    </div>
  );

  const iconPicker = (
    value: string,
    setValue: (icon: string) => void,
    prefix: string,
  ) => (
    <div
      className="flex flex-wrap gap-1"
      role="group"
      aria-label={`${prefix} icon`}
    >
      <button
        type="button"
        aria-label={`${prefix} default icon`}
        aria-pressed={value === ""}
        className={`rounded-full px-2.5 py-1.5 text-[11px] font-medium ${
          value === ""
            ? "bg-[var(--accent)] text-[var(--on-accent)]"
            : "border border-[var(--border)] text-[var(--dim)]"
        }`}
        onClick={() => setValue("")}
      >
        Default
      </button>
      {Object.entries(DRAWER_ICONS).map(([name, Icon]) => (
        <button
          key={name}
          type="button"
          aria-label={`${prefix} ${name} icon`}
          aria-pressed={value === name}
          className={`rounded-full p-1.5 ${
            value === name
              ? "bg-[var(--accent)] text-[var(--on-accent)]"
              : "border border-[var(--border)] text-[var(--dim)]"
          }`}
          onClick={() => setValue(name)}
        >
          <Icon size={14} />
        </button>
      ))}
    </div>
  );

  /** Edit-mode remove button for a built-in entry. */
  const removeEntryBtn = (entry: DrawerEntry) => (
    <button
      type="button"
      data-reorder-ignore
      aria-label={`Remove ${labelOf(entry)} from sidebar`}
      title={`Remove ${labelOf(entry)} from sidebar`}
      className="shrink-0 rounded-full p-1.5"
      style={{ color: "var(--danger)" }}
      disabled={setEntryHidden.isPending}
      onClick={() =>
        setEntryHidden.mutate({
          entryId: entry.id,
          hidden: true,
          label: labelOf(entry),
        })
      }
    >
      <Trash2 size={15} />
    </button>
  );

  /** Special-folder membership: every node of the kind, manual order
   *  first, then the rest in hub order; removed-from-sidebar items
   *  split out so Edit mode can re-add them. */
  const specialMembers = (kind: "chat" | "space") => {
    const special = state.drawerSpecial;
    const order = kind === "chat" ? special.chatOrder : special.spaceOrder;
    const hidden = new Set(
      kind === "chat" ? special.hiddenChatIds : special.hiddenSpaceIds,
    );
    const all = state.nodes.filter(
      (n) =>
        n.kind === kind &&
        !isAgentCommunicaeChat(n) &&
        // Looms are folders in Threads, not drawer chats.
        !(kind === "chat" && loomTierOf(n)),
    );
    const rank = new Map(order.map((id, i) => [id, i]));
    const sorted = [...all].sort(
      (a, b) =>
        (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
        (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER),
    );
    return {
      // Main Chat is always in Chats, even if a pre-merge removal
      // had hidden it from the old folder.
      visible: sorted.filter((n) => !hidden.has(n.id) || isMainChat(n)),
      removed: sorted.filter((n) => hidden.has(n.id) && !isMainChat(n)),
      total: all.length,
    };
  };

  /**
   * Expanded Chats list under the arrow: Main Chat first, then
   * pinned chats in manual order, then the 10 most recently opened
   * other chats — pinned chats are excluded from the 10, so nothing
   * appears twice. No sorting controls in the sidebar; the Chats
   * page keeps those. Only pinned chats drag (their manual order);
   * recents always follow last-opened order.
   */
  const renderChatsBody = () => {
    const { visible, removed } = specialMembers("chat");
    const rank = new Map(
      state.drawerSpecial.chatOrder.map((id, i) => [id, i]),
    );
    const pool = visible.filter((n) => !n.archived || isMainChat(n));
    const preview = drawerChatPreview(pool, rank);
    const hasMain = state.nodes.some((n) => isMainChat(n));
    const ChatIcon = KIND_META.chat.icon;
    return (
      <div className="ml-5 border-l border-[var(--border)] pl-1">
        {!hasMain && <MainChatEntry />}
        {preview.length === 0 ? (
          <p className="px-2 py-1.5 text-sm text-[var(--dim)]">
            {removed.length > 0
              ? "All threads removed from here — re-add them in Edit mode."
              : "No other threads yet."}
          </p>
        ) : (
          <ReorderableList
            group="items:special-chats"
            label="Pinned and recent threads"
            items={preview}
            allItems={visible}
            getId={(n) => String(n.id)}
            getLabel={(n) => nodeDisplayTitle(n)}
            className="flex flex-col gap-0.5"
            moveButtons={false}
            isDraggable={(n) => chatPinRank(n) === 1}
            canRename={(n) => !isMainChat(n)}
            canDelete={(n) => !isMainChat(n)}
            deleteHint={() =>
              "Removes it from Threads only — the thread stays, re-add in Edit mode"
            }
            onRenameRequest={(n) => setRenamingKey(`chat:${n.id}`)}
            onDeleteRequest={(n) =>
              setSpecialItemHidden.mutate({
                kind: "chat",
                nodeId: n.id,
                hidden: true,
                title: nodeDisplayTitle(n),
              })
            }
            moveGuard={(id, dir, guardIds) => {
              const at = guardIds.indexOf(id);
              const self = visible.find((n) => String(n.id) === id);
              const neighbour = visible.find(
                (n) => String(n.id) === guardIds[at + dir],
              );
              return Boolean(
                self &&
                  neighbour &&
                  chatPinRank(self) === 1 &&
                  chatPinRank(neighbour) === 1,
              );
            }}
            onCommitOrder={async (ids) => {
              // Only the pinned subsequence moved: splice it back into
              // the full chat order, Main Chat first, and persist the
              // pinned manual order. Recents keep last-opened order
              // and the Chats page sort is untouched.
              const draggedPinned = ids
                .map(Number)
                .filter((id) => {
                  const node = visible.find((n) => n.id === id);
                  return node !== undefined && chatPinRank(node) === 1;
                });
              let i = 0;
              const spliced = visible.map((n) =>
                chatPinRank(n) === 1 ? (draggedPinned[i++] ?? n.id) : n.id,
              );
              const full = pinBlockIds(spliced, visible);
              try {
                await api.setDrawerSpecialOrder({ kind: "chat", ids: full });
                if (draggedPinned.length > 0) {
                  await api.reorderDrawerChats({ ids: draggedPinned });
                }
                hub.refresh();
              } catch (e) {
                hub.notice(
                  e instanceof Error ? e.message : "Couldn't reorder pinned threads.",
                );
                throw e;
              }
            }}
            renderItem={(node: Node, itemArranging: boolean) => (
              <div className="flex w-full items-center gap-1 rounded-lg pr-1">
                {itemArranging && chatPinRank(node) === 1 && (
                  <GripVertical size={13} className="shrink-0 text-[var(--dim)]" aria-hidden />
                )}
                {renamingKey === `chat:${node.id}` ? (
                  <span className="flex min-w-0 flex-1 items-center gap-2 px-2 py-0.5">
                    <ChatIcon
                      size={14}
                      className="shrink-0"
                      style={{ color: KIND_META.chat.color }}
                      aria-hidden
                    />
                    {renameBox(
                      `chat:${node.id}`,
                      nodeDisplayTitle(node),
                      `Rename chat ${nodeDisplayTitle(node)}`,
                      FIELDS.updateNode.title,
                      "text-sm font-normal text-[var(--dim)]",
                    )}
                  </span>
                ) : (
                <button
                  type="button"
                  aria-label={`Open thread ${nodeDisplayTitle(node)}`}
                  className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm text-[var(--dim)]"
                  onClick={() => hub.openChat(node.id)}
                >
                  {isMainChat(node) ? (
                    <MessageCircle
                      size={15}
                      className="shrink-0 text-[var(--accent)]"
                      aria-hidden
                    />
                  ) : node.pinned ? (
                    <Pin
                      size={13}
                      className="shrink-0 text-[var(--accent)]"
                      fill="currentColor"
                      aria-hidden
                    />
                  ) : (
                    <ChatIcon
                      size={14}
                      className="shrink-0"
                      style={{ color: KIND_META.chat.color }}
                      aria-hidden
                    />
                  )}
                  <span className="min-w-0 flex-1 truncate">
                    {nodeDisplayTitle(node)}
                  </span>
                  {!isMainChat(node) && node.pinned && (
                    <span className="font-mono2 shrink-0 text-[9px] uppercase text-[var(--accent)]">
                      pinned
                    </span>
                  )}
                </button>
                )}
                {editMode && !isMainChat(node) && (
                  <button
                    type="button"
                    data-reorder-ignore
                    aria-label={`Remove ${nodeDisplayTitle(node)} from Chats`}
                    title="Remove from Threads (the thread itself stays)"
                    className="shrink-0 rounded-full p-1.5"
                    style={{ color: "var(--danger)" }}
                    disabled={setSpecialItemHidden.isPending}
                    onClick={() =>
                      setSpecialItemHidden.mutate({
                        kind: "chat",
                        nodeId: node.id,
                        hidden: true,
                        title: nodeDisplayTitle(node),
                      })
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            )}
          />
        )}
        {editMode && removed.length > 0 && (
          <div className="px-2 py-1.5">
            <p className="text-[11px] font-medium text-[var(--dim)]">
              Removed from Threads — tap to re-add:
            </p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {removed.map((node) => (
                <button
                  key={node.id}
                  type="button"
                  data-reorder-ignore
                  aria-label={`Re-add ${nodeDisplayTitle(node)} to Chats`}
                  className="flex items-center gap-1 rounded-full border border-[var(--border)] px-2.5 py-1 text-xs text-[var(--dim)]"
                  disabled={setSpecialItemHidden.isPending}
                  onClick={() =>
                    setSpecialItemHidden.mutate({
                      kind: "chat",
                      nodeId: node.id,
                      hidden: false,
                      title: nodeDisplayTitle(node),
                    })
                  }
                >
                  <Plus size={12} /> {nodeDisplayTitle(node)}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  /** Expanded Spaces list under the arrow: pinned spaces first (manual
   *  order), then the 10 most recently updated other spaces — pinned
   *  excluded from the 10, so nothing appears twice. The Spaces page
   *  holds the full registry. */
  const renderSpacesBody = () => {
    const kind = "space" as const;
    const label = "Spaces";
    const { visible, removed, total } = specialMembers(kind);
    const query = specialSearch[kind].trim().toLowerCase();
    const pool = visible.filter((n) => !n.archived && n.status !== "missing");
    const pinnedSpaces = pool.filter((n) => n.pinned);
    const recentSpaces = pool
      .filter((n) => !n.pinned)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 10);
    const preview = [...pinnedSpaces, ...recentSpaces];
    const shown = query
      ? pool.filter((n) => n.title.toLowerCase().includes(query))
      : preview;
    const KindIcon = KIND_META[kind].icon;
    return (
      <div className="ml-5 border-l border-[var(--border)] pl-1">
        {shown.length === 0 ? (
          <p className="px-2 py-1.5 text-sm text-[var(--dim)]">
            {query
              ? `No spaces match “${specialSearch[kind]}”.`
              : total === 0
                ? "No spaces yet."
                : "All spaces removed from here — re-add them in Edit mode."}
          </p>
        ) : (
          <ReorderableList
            group="items:special-spaces"
            label={`${label} items`}
            items={shown}
            allItems={visible}
            getId={(n) => String(n.id)}
            getLabel={(n) => n.title}
            className="flex flex-col gap-0.5"
            moveButtons={false}
            deleteHint={() =>
              "Removes it from Spaces only — the space stays, re-add in Edit mode"
            }
            onRenameRequest={(n) => setRenamingKey(`space:${n.id}`)}
            onDeleteRequest={(n) =>
              setSpecialItemHidden.mutate({
                kind,
                nodeId: n.id,
                hidden: true,
                title: n.title,
              })
            }
            onCommitOrder={async (ids) => {
              // Splice the visible (possibly filtered) order back into
              // the full visible order; the server type-checks every
              // id against the folder kind.
              const visibleIds = visible.map((n) => String(n.id));
              const subset = new Set(ids);
              let i = 0;
              const full = visibleIds.map((id) =>
                subset.has(id) ? (ids[i++] ?? id) : id,
              );
              try {
                await api.setDrawerSpecialOrder({
                  kind,
                  ids: full.map(Number),
                });
                hub.refresh();
              } catch (e) {
                hub.notice(
                  e instanceof Error ? e.message : "Couldn't reorder the folder.",
                );
                throw e;
              }
            }}
            renderItem={(node: Node, itemArranging: boolean) => (
              <div className="flex w-full items-center gap-1 rounded-lg pr-1">
                {itemArranging && (
                  <GripVertical size={13} className="shrink-0 text-[var(--dim)]" aria-hidden />
                )}
                {renamingKey === `space:${node.id}` ? (
                  <span className="flex min-w-0 flex-1 items-center gap-2 px-2 py-0.5">
                    <KindIcon
                      size={14}
                      className="shrink-0"
                      style={{ color: KIND_META[kind].color }}
                      aria-hidden
                    />
                    {renameBox(
                      `space:${node.id}`,
                      node.title,
                      `Rename space ${node.title}`,
                      FIELDS.updateNode.title,
                      "text-sm font-normal text-[var(--dim)]",
                    )}
                  </span>
                ) : (
                <button
                  type="button"
                  aria-label={`Expand details for space ${node.title}`}
                  className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left text-sm text-[var(--dim)]"
                  onClick={() => hub.openNode(node)}
                >
                  <KindIcon
                    size={14}
                    className="shrink-0"
                    style={{ color: KIND_META[kind].color }}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1 truncate">{node.title}</span>
                  {node.pinned && (
                    <span className="font-mono2 shrink-0 text-[9px] uppercase text-[var(--accent)]">
                      pinned
                    </span>
                  )}
                  {node.archived && (
                    <span className="shrink-0 text-[10px] uppercase tracking-wide">
                      archived
                    </span>
                  )}
                </button>
                )}
                {editMode && (
                  <button
                    type="button"
                    data-reorder-ignore
                    aria-label={`Remove ${node.title} from ${label}`}
                    title={`Remove from ${label} (the space itself stays)`}
                    className="shrink-0 rounded-full p-1.5"
                    style={{ color: "var(--danger)" }}
                    disabled={setSpecialItemHidden.isPending}
                    onClick={() =>
                      setSpecialItemHidden.mutate({
                        kind,
                        nodeId: node.id,
                        hidden: true,
                        title: node.title,
                      })
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            )}
          />
        )}
        {!query && pool.length > shown.length && (
          <button
            type="button"
            aria-label={`Open Spaces page — all ${pool.length} spaces`}
            className="px-2 py-1.5 text-left text-xs font-medium text-[var(--accent)]"
            onClick={() => hub.go("spaces")}
          >
            All {pool.length} spaces on the Spaces page →
          </button>
        )}
        {editMode && removed.length > 0 && (
          <div className="px-2 py-1.5">
            <p className="text-[11px] font-medium text-[var(--dim)]">
              Removed from {label} — tap to re-add:
            </p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {removed.map((node) => (
                <button
                  key={node.id}
                  type="button"
                  data-reorder-ignore
                  aria-label={`Re-add ${node.title} to ${label}`}
                  className="flex items-center gap-1 rounded-full border border-[var(--border)] px-2.5 py-1 text-xs text-[var(--dim)]"
                  disabled={setSpecialItemHidden.isPending}
                  onClick={() =>
                    setSpecialItemHidden.mutate({
                      kind,
                      nodeId: node.id,
                      hidden: false,
                      title: node.title,
                    })
                  }
                >
                  <Plus size={12} /> {node.title}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  /**
   * The one Spaces entry: body opens the Spaces page; the arrow on
   * the right expands pinned + 10 most recent spaces inline.
   */
  const renderSpacesEntry = (entry: DrawerEntry, arranging: boolean) => {
    const collapsed = state.drawerSpecial.collapsed.space;
    const { total } = specialMembers("space");
    const isActive = activeSection === "spaces";
    const meta = SECTION_META.find((sec) => sec.id === "spaces");
    const Icon = meta?.icon ?? Shapes;
    return (
      <div className={`rounded-lg ${isActive ? "bg-[var(--raised)]" : ""}`}>
        <div className="flex w-full items-center gap-1 pr-1">
          {arranging && (
            <GripVertical size={15} className="ml-1 shrink-0 text-[var(--dim)]" aria-hidden />
          )}
          {renamingKey === `entry:${entry.id}` ? (
            <span className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1">
              <Icon size={17} className="shrink-0 text-[var(--dim)]" aria-hidden />
              {renameBox(
                `entry:${entry.id}`,
                labelOf(entry),
                `Rename sidebar item ${labelOf(entry)}`,
                FIELDS.setDrawerEntryLabel.label,
                `text-sm font-medium ${isActive ? "text-[var(--text)]" : "text-[var(--dim)]"}`,
              )}
            </span>
          ) : (
          <button
            type="button"
            aria-label={`Open ${labelOf(entry)}`}
            aria-current={isActive ? "page" : undefined}
            className={`flex min-w-0 flex-1 items-center gap-2.5 px-2 py-2 text-left text-sm font-medium ${
              isActive ? "text-[var(--text)]" : "text-[var(--dim)]"
            }`}
            onClick={() => hub.go("spaces")}
          >
            <Icon
              size={17}
              className="shrink-0"
              style={{ color: isActive ? "var(--accent)" : undefined }}
              aria-hidden
            />
            <span className="min-w-0 flex-1 truncate">{labelOf(entry)}</span>
            <span className="font-mono2 shrink-0 text-[11px] text-[var(--dim)]">
              {countFor("spaces") ?? total}
            </span>
          </button>
          )}
          <button
            type="button"
            data-reorder-ignore
            aria-label={spacesSearchOpen ? "Close Spaces search" : "Search spaces"}
            aria-expanded={spacesSearchOpen}
            title="Search spaces"
            className="grid h-9 w-8 shrink-0 place-items-center rounded-lg text-[var(--dim)]"
            onClick={() => {
              const next = !spacesSearchOpen;
              setSpacesSearchOpen(next);
              if (next && collapsed)
                setSpecialCollapsed.mutate({ kind: "space", collapsed: false });
              if (!next)
                setSpecialSearch((prev) => ({ ...prev, space: "" }));
            }}
          >
            <Search size={15} aria-hidden />
          </button>
          <button
            type="button"
            data-reorder-ignore
            aria-label={`${collapsed ? "Expand" : "Collapse"} Spaces list`}
            aria-expanded={!collapsed}
            title={collapsed ? "Show pinned and recent spaces" : "Hide pinned and recent spaces"}
            className="grid h-9 w-8 shrink-0 place-items-center rounded-lg text-[var(--dim)]"
            onClick={() =>
              setSpecialCollapsed.mutate({ kind: "space", collapsed: !collapsed })
            }
          >
            <ChevronDown
              size={16}
              style={{ transform: collapsed ? undefined : "rotate(180deg)" }}
              aria-hidden
            />
          </button>
          {editMode && removeEntryBtn(entry)}
        </div>
        {spacesSearchOpen && (
          <div className="px-2 pb-1">
            <input
              data-reorder-ignore
              autoFocus
              aria-label="search spaces"
              placeholder="search spaces"
              value={specialSearch.space}
              onChange={(e) =>
                setSpecialSearch((prev) => ({ ...prev, space: e.target.value }))
              }
              className="w-full rounded-full border border-[var(--border)] bg-[var(--raised)] px-3 py-1.5 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </div>
        )}
        {!collapsed && renderSpacesBody()}
      </div>
    );
  };

  /**
   * The one Chats entry: the button body opens the Chats page; the
   * arrow on the right of the same row expands/collapses the inline
   * list (Main Chat first, pinned chats in manual order, then the
   * 10 most recent other chats).
   */
  const renderChatsEntry = (entry: DrawerEntry, arranging: boolean) => {
    const collapsed = state.drawerSpecial.collapsed.chat;
    const { visible, removed, total } = specialMembers("chat");
    const isActive = activeSection === "chat";
    const meta = SECTION_META.find((sec) => sec.id === "chat");
    const Icon = meta?.icon ?? MessageCircle;
    return (
      <div className={`rounded-lg ${isActive ? "bg-[var(--raised)]" : ""}`}>
        <div className="flex w-full items-center gap-1 pr-1">
          {arranging && (
            <GripVertical size={15} className="ml-1 shrink-0 text-[var(--dim)]" aria-hidden />
          )}
          {renamingKey === `entry:${entry.id}` ? (
            <span className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1">
              <Icon size={17} className="shrink-0 text-[var(--dim)]" aria-hidden />
              {renameBox(
                `entry:${entry.id}`,
                labelOf(entry),
                `Rename sidebar item ${labelOf(entry)}`,
                FIELDS.setDrawerEntryLabel.label,
                `text-sm font-medium ${isActive ? "text-[var(--text)]" : "text-[var(--dim)]"}`,
              )}
            </span>
          ) : (
          <button
            type="button"
            aria-label={`Open ${labelOf(entry)}`}
            aria-current={isActive ? "page" : undefined}
            className={`flex min-w-0 flex-1 items-center gap-2.5 px-2 py-2 text-left text-sm font-medium ${
              isActive ? "text-[var(--text)]" : "text-[var(--dim)]"
            }`}
            onClick={() => hub.go("chat")}
          >
            <Icon
              size={17}
              className="shrink-0"
              style={{ color: isActive ? "var(--accent)" : undefined }}
              aria-hidden
            />
            <span className="min-w-0 flex-1 truncate">{labelOf(entry)}</span>
            {state.sync.pendingOutbound > 0 && (
              <span
                className="pending-dot h-2 w-2 shrink-0 rounded-full"
                style={{ background: "var(--accent)" }}
                title={`${state.sync.pendingOutbound} awaiting delivery`}
                aria-hidden
              />
            )}
            <span
              className="font-mono2 shrink-0 text-[11px] text-[var(--dim)]"
              title={`Threads: ${unified.chat?.value ?? 0} (${unified.chat?.detail ?? ""})`}
            >
              {removed.length > 0
                ? `${visible.filter((n) => !n.archived).length} of ${unified.chat?.value ?? total}`
                : (unified.chat?.value ?? total)}
            </span>
          </button>
          )}
          <button
            type="button"
            data-reorder-ignore
            aria-label={`${collapsed ? "Expand" : "Collapse"} Threads list`}
            aria-expanded={!collapsed}
            title={collapsed ? "Show pinned and recent threads" : "Hide pinned and recent threads"}
            className="grid h-9 w-8 shrink-0 place-items-center rounded-lg text-[var(--dim)]"
            onClick={() =>
              setSpecialCollapsed.mutate({ kind: "chat", collapsed: !collapsed })
            }
          >
            <ChevronDown
              size={16}
              style={{ transform: collapsed ? undefined : "rotate(180deg)" }}
              aria-hidden
            />
          </button>
          {editMode && removeEntryBtn(entry)}
        </div>
        {!collapsed && renderChatsBody()}
      </div>
    );
  };

  const renderEntry = (entry: DrawerEntry, arranging: boolean) => {
    switch (entry.type) {
      case "section": {
        if (entry.section === "chat") return renderChatsEntry(entry, arranging);
        if (entry.section === "spaces") return renderSpacesEntry(entry, arranging);
        const meta = SECTION_META.find((s) => s.id === entry.section);
        if (!meta) return null;
        const Icon = meta.icon;
        const isActive = activeSection === entry.section;
        const count = countFor(entry.section);
        const queued =
          (state.sync.pendingOutbound > 0 && entry.section === "network") ||
          (state.sync.gangQueueOpen > 0 && entry.section === "work-queue");
        return (
          <div
            className={`flex w-full items-center gap-1 rounded-lg pr-1 ${
              isActive ? "bg-[var(--raised)]" : ""
            }`}
          >
            {arranging && (
              <GripVertical size={15} className="ml-1 shrink-0 text-[var(--dim)]" aria-hidden />
            )}
            {renamingKey === `entry:${entry.id}` ? (
              <span className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1">
                <Icon size={17} className="shrink-0 text-[var(--dim)]" aria-hidden />
                {renameBox(
                  `entry:${entry.id}`,
                  labelOf(entry),
                  `Rename sidebar item ${labelOf(entry)}`,
                  FIELDS.setDrawerEntryLabel.label,
                  `text-sm font-medium ${isActive ? "text-[var(--text)]" : "text-[var(--dim)]"}`,
                )}
              </span>
            ) : (
            <button
              type="button"
              aria-label={`Open ${labelOf(entry)}`}
              aria-current={isActive ? "page" : undefined}
              className={`flex min-w-0 flex-1 items-center gap-2.5 px-2 py-2 text-left text-sm font-medium ${
                isActive ? "text-[var(--text)]" : "text-[var(--dim)]"
              }`}
              onClick={() => hub.go(entry.section)}
            >
              <Icon
                size={17}
                className="shrink-0"
                style={{ color: isActive ? "var(--accent)" : undefined }}
                aria-hidden
              />
              <span className="min-w-0 flex-1 truncate">{labelOf(entry)}</span>
              {queued && (
                <span
                  className="pending-dot h-2 w-2 shrink-0 rounded-full"
                  style={{ background: "var(--accent)" }}
                  title={
                    entry.section === "work-queue"
                      ? `${state.sync.gangQueueOpen} queued for Gang`
                      : `${state.sync.pendingOutbound} awaiting delivery`
                  }
                  aria-hidden
                />
              )}
              {count !== null && count > 0 && (
                <span className="font-mono2 shrink-0 text-[11px] text-[var(--dim)]">
                  {count}
                </span>
              )}
            </button>
            )}
            {editMode && removeEntryBtn(entry)}
          </div>
        );
      }
      case "heading":
        return (
          <div className="mb-1 mt-4 flex items-center gap-2 px-3">
            {renamingKey === `entry:${entry.id}` ? (
              renameBox(
                `entry:${entry.id}`,
                labelOf(entry),
                `Rename sidebar heading ${labelOf(entry)}`,
                FIELDS.setDrawerEntryLabel.label,
                SIDEBAR_HEADING_CLASS,
              )
            ) : (
              <>
                <h3 className={`${SIDEBAR_HEADING_CLASS} flex shrink-0 items-center gap-1`}>
                  {arranging && <GripVertical size={13} aria-hidden />}
                  {labelOf(entry)}
                </h3>
                <span className="h-px min-w-0 flex-1 bg-[var(--border)]" aria-hidden />
              </>
            )}
            {editMode && removeEntryBtn(entry)}
          </div>
        );
      case "folders":
        return (
          <div className="px-1">
            {editMode && (
              <div className="flex items-center gap-1 px-2">
                <span className="min-w-0 flex-1 text-[11px] text-[var(--dim)]">
                  Folder tree — pencil edits, trash deletes (contents move up).
                </span>
                {removeEntryBtn(entry)}
              </div>
            )}
            <FolderTree editable={editMode} sidebarGestures />
          </div>
        );
      case "custom": {
        const item = entry.item;
        const openEditor = () => {
          setEditingId(item.id);
          setEditKind(item.kind);
          setEditText(item.text);
          setEditIcon(item.icon);
          setEditError("");
          setAddOpen(false);
        };
        const deleteBtn = editMode ? (
          <button
            type="button"
            data-reorder-ignore
            aria-label={`Delete sidebar item ${labelOf(entry)}`}
            title="Delete this sidebar item"
            className="shrink-0 rounded-full p-1.5"
            style={{ color: "var(--danger)" }}
            disabled={deleteItem.isPending}
            onClick={() => deleteItem.mutate(item.id)}
          >
            <Trash2 size={15} />
          </button>
        ) : null;
        if (item.kind === "line") {
          return (
            <div className="flex w-full items-center gap-1 pr-1">
              <button
                type="button"
                aria-label="Edit line divider"
                title="Tap to edit · drag to move or delete"
                className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2"
                onClick={openEditor}
              >
                {arranging && (
                  <GripVertical size={13} className="shrink-0 text-[var(--dim)]" aria-hidden />
                )}
                <span className="h-px flex-1 bg-[var(--border)]" aria-hidden />
              </button>
              {deleteBtn}
            </div>
          );
        }
        if (item.kind === "space") {
          return (
            <div className="flex w-full items-center gap-1 pr-1">
              <button
                type="button"
                aria-label="Edit empty divider"
                title="Tap to edit · drag to move or delete"
                className={`flex h-7 min-w-0 flex-1 items-center gap-2 px-3 ${
                  arranging
                    ? "rounded-lg border border-dashed border-[var(--border)] text-[10px] text-[var(--dim)]"
                    : ""
                }`}
                onClick={openEditor}
              >
                {arranging && (
                  <>
                    <GripVertical size={13} aria-hidden /> empty divider
                  </>
                )}
              </button>
              {deleteBtn}
            </div>
          );
        }
        if (item.kind === "shortcut") {
          const targetNode =
            item.targetType === "node"
              ? state.nodes.find((n) => n.id === Number(item.targetRef))
              : undefined;
          const targetFolder =
            item.targetType === "folder"
              ? state.folders.find((f) => f.id === Number(item.targetRef))
              : undefined;
          const targetSection =
            item.targetType === "section"
              ? SECTION_META.find(
                  (sec) =>
                    sec.id ===
                    // Saved shortcuts to the merged-away chats page
                    // land on the one remaining Chats surface.
                    (item.targetRef === "side-chats" ||
                    item.targetRef === "main-chat"
                      ? "chat"
                      : item.targetRef === "all-spaces"
                        ? "spaces"
                        : item.targetRef),
                )
              : undefined;
          const displayLabel = labelOf(entry);
          const targetAction =
            item.targetType === "action"
              ? ACTION_BUTTONS.find((a) => a.id === item.targetRef)
              : undefined;
          const missing =
            (item.targetType === "node" &&
              (!targetNode || isAgentCommunicaeChat(targetNode))) ||
            (item.targetType === "folder" && !targetFolder) ||
            (item.targetType === "section" && !targetSection) ||
            (item.targetType === "action" && !targetAction);
          // A page button lights up and counts like the built-in
          // page entries do.
          const isActivePage =
            targetSection !== undefined && targetSection.id === activeSection;
          const pageCount = targetSection ? countFor(targetSection.id) : null;
          const Icon =
            (item.icon && DRAWER_ICONS[item.icon]) ||
            targetSection?.icon ||
            (targetNode ? KIND_META[targetNode.kind].icon : undefined) ||
            (targetFolder ? FolderIcon : undefined) ||
            (targetAction ? DRAWER_ICONS[targetAction.icon] : undefined) ||
            Link2;
          const activate = () => {
            if (editMode) {
              openEditor();
              return;
            }
            if (missing) {
              hub.notice(
                `“${item.text}” points at something that's gone — delete it in Edit mode.`,
              );
              return;
            }
            if (targetSection) hub.go(targetSection.id);
            else if (targetFolder) hub.go("organise", targetFolder.id);
            else if (targetNode) void playNode(hub, targetNode);
            else if (targetAction) void runButtonAction(targetAction.id);
          };
          return (
            <div
              className={`flex w-full items-center gap-1 rounded-lg pr-1 ${
                isActivePage ? "bg-[var(--raised)]" : ""
              }`}
            >
              {arranging && (
                <GripVertical size={15} className="ml-1 shrink-0 text-[var(--dim)]" aria-hidden />
              )}
              {renamingKey === `entry:${entry.id}` ? (
                <span className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1">
                  <Icon size={17} className="shrink-0 text-[var(--dim)]" aria-hidden />
                  {renameBox(
                    `entry:${entry.id}`,
                    displayLabel,
                    `Rename sidebar shortcut ${displayLabel}`,
                    FIELDS.updateDrawerItem.text,
                    `text-sm font-medium ${isActivePage ? "text-[var(--text)]" : "text-[var(--dim)]"}${missing ? " line-through" : ""}`,
                  )}
                </span>
              ) : (
              <button
                type="button"
                aria-label={
                  editMode
                    ? `Edit sidebar shortcut ${displayLabel}`
                    : displayLabel
                }
                aria-current={isActivePage ? "page" : undefined}
                title={
                  editMode
                    ? "Tap to rename / change icon · hold still to rename · drag to move or delete"
                    : displayLabel
                }
                className={`flex min-w-0 flex-1 items-center gap-2.5 px-2 py-2 text-left text-sm font-medium ${
                  missing
                    ? "text-[var(--dim)] line-through"
                    : isActivePage
                      ? "text-[var(--text)]"
                      : "text-[var(--dim)]"
                }`}
                onClick={activate}
              >
                <Icon
                  size={17}
                  className="shrink-0"
                  style={isActivePage ? { color: "var(--accent)" } : undefined}
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate">{displayLabel}</span>
                {pageCount !== null && pageCount > 0 && (
                  <span className="font-mono2 shrink-0 text-[11px] text-[var(--dim)]">
                    {pageCount}
                  </span>
                )}
                {missing && (
                  <span className="shrink-0 text-[10px] uppercase tracking-wide">
                    missing
                  </span>
                )}
              </button>
              )}
              {deleteBtn}
            </div>
          );
        }
        // A text label is Dayne's own sidebar heading (e.g. "Muse
        // Menu"): same mono-caps typography, spacing and divider
        // rule as the built-in headings, rename box included.
        return (
          <div className="mb-1 mt-4 flex w-full items-center gap-2 px-3">
            {renamingKey === `entry:${entry.id}` ? (
              renameBox(
                `entry:${entry.id}`,
                item.text,
                `Rename sidebar text ${item.text}`,
                FIELDS.updateDrawerItem.text,
                SIDEBAR_HEADING_CLASS,
              )
            ) : (
            <button
              type="button"
              aria-label={`Edit sidebar text ${item.text}`}
              title="Tap to edit · hold still to rename · drag to move or delete"
              className="flex min-h-0 min-w-0 flex-1 items-center gap-2 text-left"
              onClick={openEditor}
            >
              <span
                className={`${SIDEBAR_HEADING_CLASS} flex min-w-0 shrink items-center gap-1`}
              >
                {arranging && (
                  <GripVertical size={13} className="shrink-0" aria-hidden />
                )}
                <span className="min-w-0 truncate">{item.text}</span>
              </span>
              <span className="h-px min-w-0 flex-1 bg-[var(--border)]" aria-hidden />
            </button>
            )}
            {deleteBtn}
          </div>
        );
      }
      case "footer":
        return (
          <div className="flex w-full items-start gap-1 border-t border-[var(--border)] pr-1">
            <button
              type="button"
              aria-label="Open Settings: sync status and hub controls"
              className="flex min-w-0 flex-1 items-start gap-2 px-3 py-2.5 text-left"
              onClick={() => hub.go("settings")}
            >
              <RefreshCw
                size={14}
                className={`mt-0.5 shrink-0 text-[var(--dim)] ${
                  state.sync.syncPendingAt ||
                  state.sync.chatSyncPendingAt ||
                  state.sync.chatDiscoveryPendingAt
                    ? "pending-dot"
                    : ""
                }`}
                aria-hidden
              />
              <span className="min-w-0 flex-1 text-xs text-[var(--dim)]">
                {/* Each sync job reports itself: inventory, new-chat
                    check and thread sync have separate pending stamps,
                    so one finishing (or stalling) never masks another.
                    A stale stamp says so instead of "waiting" forever. */}
                {state.sync.syncPendingAt
                  ? Date.now() - Date.parse(state.sync.syncPendingAt) > 15 * 60 * 1000
                    ? `Sync requested ${timeAgo(state.sync.syncPendingAt)} — no response yet, tap to retry`
                    : "Sync requested — waiting on your agent"
                  : state.sync.chatDiscoveryPendingAt
                    ? Date.now() -
                        Date.parse(state.sync.chatDiscoveryPendingAt) >
                      10 * 60 * 1000
                      ? `New-thread check requested ${timeAgo(state.sync.chatDiscoveryPendingAt)} — no response yet, tap to retry`
                      : "Checking for new threads…"
                    : state.sync.chatSyncPendingAt
                      ? Date.now() -
                          Date.parse(state.sync.chatSyncPendingAt) >
                        15 * 60 * 1000
                        ? `Thread sync requested ${timeAgo(state.sync.chatSyncPendingAt)} — no finish yet, tap to retry`
                        : "Syncing threads…"
                      : state.sync.syncError
                        ? `Sync failed${state.sync.syncErrorAt ? ` ${timeAgo(state.sync.syncErrorAt)}` : ""} — tap for details and retry`
                        : state.sync.lastSyncAt
                          ? `Catalog synced ${timeAgo(state.sync.lastSyncAt)} · catalog ${state.sync.catalogAsOf} · ${chatSyncHeadline(state)}`
                          : `Catalog as of ${state.sync.catalogAsOf} · not agent-synced yet · ${chatSyncHeadline(state)}`}
                <span className="block">
                  {state.sync.linkedChats} linked · {state.sync.peerChats} peer · {Math.max(0, (unified.chat?.value ?? 0) - state.sync.linkedChats - state.sync.peerChats)} local-only
                  {state.sync.communicaeChats > 0
                    ? ` · Gang ↔ Nyx communicae ${state.sync.communicaeChats} (top-bar)`
                    : ""}
                  {sharedSpaces > 0 ? ` · ${sharedSpaces} shared space${sharedSpaces === 1 ? "" : "s"}` : ""}
                  {state.sync.pendingOutbound > 0
                    ? ` · ${state.sync.pendingOutbound} queued`
                    : ""}
                  {state.sync.chatsSyncedAt
                    ? ` · threads checked ${timeAgo(state.sync.chatsSyncedAt)}${state.sync.chatsAddedLast ? ` (+${state.sync.chatsAddedLast} new)` : ""}`
                    : ""}
                </span>
              </span>
            </button>
            {editMode && removeEntryBtn(entry)}
          </div>
        );
    }
  };

  return (
    <aside
      id="muse-main-drawer"
      data-drag-delete-anchor
      aria-label="Main menu"
      className="drawer-in flex h-full max-h-dvh min-h-0 w-full flex-col overflow-hidden border-r border-[var(--border)] bg-[var(--surface)]"
    >
      <div className="px-3 pb-2 pt-safe lg:pt-3">
        <ReorderableList
          group="items:drawer-header"
          label="Drawer header controls"
          items={["title", "folder", "add", "edit", "new", "close"]}
          getId={(id) => id}
          getLabel={(id) => id}
          className="flex items-center gap-1"
          itemClassName={(id) => (id === "title" ? "min-w-0 flex-1" : "shrink-0")}
          moveButtons={false}
          renderItem={(id) =>
            id === "title" ? (
        <h2 className="font-display whitespace-nowrap text-base font-bold text-[var(--text)]">
          Menu
        </h2>
            ) : id === "folder" ? (
        <button
          type="button"
          aria-label="Create a folder in the drawer"
          title="New folder"
          className="grid h-9 w-8 place-items-center rounded-full text-[var(--dim)]"
          onClick={() => hub.createFolderIn(null)}
        >
          <FolderPlus size={17} aria-hidden />
        </button>
            ) : id === "add" ? (
        <button
          type="button"
          aria-label="Add a sidebar item: button, shortcut, text, line divider or empty divider"
          aria-expanded={addOpen}
          title="Add button / shortcut / text / divider"
          className={`grid h-9 w-8 place-items-center rounded-full ${
            addOpen ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--dim)]"
          }`}
          onClick={() => {
            setAddOpen((v) => !v);
            setEditingId(null);
            setAddError("");
          }}
        >
          <Plus size={16} />
        </button>
            ) : id === "edit" ? (
        <button
          type="button"
          aria-label={editMode ? "Done editing sidebar" : "Edit sidebar: remove or re-add entries"}
          aria-pressed={editMode}
          title="Edit sidebar"
          className={`grid h-9 w-8 place-items-center rounded-full ${
            editMode ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--dim)]"
          }`}
          onClick={() => {
            setEditMode((v) => !v);
            setConfirmRestore(false);
          }}
        >
          <Pencil size={16} />
        </button>
            ) : id === "new" ? (
        <button
          type="button"
          aria-label="New thread"
          className="flex h-9 items-center gap-1 rounded-full bg-[var(--accent)] px-2.5 text-sm font-semibold text-[var(--on-accent)]"
          onClick={() => hub.createIn("chat")}
        >
          <Plus size={15} /> New
        </button>
            ) : (
        <button
          type="button"
          aria-label="Close main menu"
          className="grid h-9 w-8 place-items-center rounded-full text-[var(--dim)] lg:hidden"
          onClick={onClose}
        >
          <X size={16} />
        </button>
            )
          }
        />
      </div>

      {editMode && (
        <div className="mx-2 mb-2 rounded-[var(--radius)] border border-[var(--accent)] bg-[var(--raised)] p-3">
          <p className="text-sm font-semibold text-[var(--text)]">
            Edit sidebar
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[var(--dim)]">
            Trash removes any entry — Muse and Space entries, headings,
            Chats / Spaces, the folder tree, the sync footer,
            custom items and shortcuts. Removed built-ins stay removed
            across reloads and syncs until you re-add them here. Items
            inside Chats / Spaces remove from that list only;
            the chat/space itself is untouched. Folders delete with
            contents moving up a level.
          </p>
          {removedEntries.length > 0 ? (
            <div className="mt-2">
              <p className="text-xs font-medium text-[var(--dim)]">
                Removed — tap to re-add:
              </p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {removedEntries.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    aria-label={`Re-add ${labelOf(entry)} to sidebar`}
                    className="flex items-center gap-1 rounded-full border border-[var(--border)] px-2.5 py-1 text-xs text-[var(--dim)]"
                    disabled={setEntryHidden.isPending}
                    onClick={() =>
                      setEntryHidden.mutate({
                        entryId: entry.id,
                        hidden: false,
                        label: labelOf(entry),
                      })
                    }
                  >
                    <Plus size={12} /> {labelOf(entry)}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="mt-2 text-xs text-[var(--dim)]">
              Nothing removed — every built-in entry is showing.
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              aria-label="Add a sidebar item"
              className={ghostBtn}
              onClick={() => {
                setAddOpen(true);
                setEditingId(null);
              }}
            >
              <span className="flex items-center gap-1.5">
                <Plus size={14} /> Add item
              </span>
            </button>
            {confirmRestore ? (
              <>
                <button
                  type="button"
                  aria-label="Confirm restore default sidebar"
                  className="rounded-full px-4 py-2 text-sm font-semibold text-white"
                  style={{ background: "var(--danger)" }}
                  disabled={restoreDefaults.isPending}
                  onClick={() => restoreDefaults.mutate()}
                >
                  {restoreDefaults.isPending
                    ? "Restoring…"
                    : "Restore defaults — order resets, customs kept"}
                </button>
                <button
                  type="button"
                  aria-label="Cancel restoring default sidebar"
                  className={ghostBtn}
                  onClick={() => setConfirmRestore(false)}
                >
                  Cancel
                </button>
              </>
            ) : (
              <button
                type="button"
                aria-label="Restore default sidebar entries"
                className={ghostBtn}
                onClick={() => setConfirmRestore(true)}
              >
                <span className="flex items-center gap-1.5">
                  <RotateCcw size={14} /> Restore default sidebar
                </span>
              </button>
            )}
            <button
              type="button"
              aria-label="Finish editing sidebar"
              className={primaryBtn}
              onClick={() => setEditMode(false)}
            >
              Done
            </button>
          </div>
        </div>
      )}

      {addOpen && (
        <form
          className="mx-2 mb-2 max-h-[55dvh] overflow-y-auto overscroll-contain rounded-[var(--radius)] border border-[var(--border)] bg-[var(--raised)] p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (addKind === "shortcut") {
              setAddError("Pick a button or shortcut target below to add it.");
              return;
            }
            if (addKind === "text" && !addText.trim()) {
              setAddError("Write the label text first.");
              return;
            }
            createItem.mutate({
              kind: addKind,
              text: addKind === "text" ? addText.trim() : "",
              icon: addIcon,
            });
          }}
        >
          <p className="mb-2 text-sm font-semibold text-[var(--text)]">
            Add to sidebar
          </p>
          {kindButtons(addKind, setAddKind, "Add", true)}
          {addKind === "text" && (
            <input
              {...FIELDS.createDrawerItem.text}
              aria-label="Sidebar label text"
              placeholder="Label text…"
              value={addText}
              onChange={(e) => setAddText(e.target.value)}
              className="mt-2 w-full rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          )}
          {addKind === "shortcut" && (
            <div className="mt-2">
              <div
                className="flex flex-wrap gap-1.5"
                role="group"
                aria-label="Shortcut target type"
              >
                {(
                  [
                    ["section", "Page", "Add a button for a page"],
                    ["action", "Button / action", "Add a button / action shortcut"],
                    ["space", "One space", "Add a shortcut to one space"],
                    ["chat", "One chat", "Add a shortcut to one chat"],
                    ["idea", "One idea", "Add a shortcut to one idea"],
                    ["goal", "One goal", "Add a shortcut to one goal"],
                    [
                      "library",
                      "One library item",
                      "Add a shortcut to one library item",
                    ],
                    ["connector", "One connector", "Add a shortcut to one connector"],
                    [
                      "feed_topic",
                      "One feed topic",
                      "Add a shortcut to one feed topic",
                    ],
                    ["folder", "Folder", "Add a shortcut to a folder"],
                  ] as const
                ).map(([value, label, ariaLabel]) => (
                  <button
                    key={value}
                    type="button"
                    aria-label={ariaLabel}
                    aria-pressed={shortcutTarget === value}
                    className={`rounded-full px-2.5 py-1.5 text-xs font-medium ${
                      shortcutTarget === value
                        ? "bg-[var(--accent)] text-[var(--on-accent)]"
                        : "border border-[var(--border)] text-[var(--dim)]"
                    }`}
                    onClick={() => setShortcutTarget(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <input
                aria-label="Filter shortcut targets"
                placeholder="Filter…"
                value={shortcutSearch}
                onChange={(e) => setShortcutSearch(e.target.value)}
                className="mt-2 w-full rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
              <input
                {...FIELDS.createDrawerItem.text}
                aria-label="Shortcut label (optional)"
                placeholder="Label (optional — defaults to its name)…"
                value={addText}
                onChange={(e) => setAddText(e.target.value)}
                className="mt-2 w-full rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
              <div className="mt-2 flex max-h-52 flex-col gap-0.5 overflow-y-auto overscroll-contain">
                {shortcutTargets.map((target) => (
                  <button
                    key={`${target.targetType}:${target.targetRef}`}
                    type="button"
                    aria-label={
                      target.targetType === "section"
                        ? `Add sidebar button for the ${target.label} page`
                        : `Add sidebar shortcut ${target.label}`
                    }
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-[var(--text)]"
                    disabled={createItem.isPending}
                    onClick={() =>
                      createItem.mutate({
                        kind: "shortcut",
                        text: addText.trim() || target.label,
                        targetType: target.targetType,
                        targetRef: target.targetRef,
                        icon: addIcon || target.icon,
                      })
                    }
                  >
                    <target.Icon
                      size={15}
                      className="shrink-0 text-[var(--dim)]"
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {target.label}
                    </span>
                    {target.detail && (
                      <span className="shrink-0 text-[11px] text-[var(--dim)]">
                        {target.detail}
                      </span>
                    )}
                    <Plus size={14} className="shrink-0 text-[var(--accent)]" />
                  </button>
                ))}
                {shortcutTargets.length === 0 && (
                  <p className="px-2 py-1.5 text-sm text-[var(--dim)]">
                    Nothing matches — clear the filter or pick another type.
                  </p>
                )}
              </div>
              <p className="mb-1 mt-2 text-xs font-medium text-[var(--dim)]">
                Icon
              </p>
              {iconPicker(addIcon, setAddIcon, "Shortcut")}
              <p className="mt-1 text-[11px] text-[var(--dim)]">
                Tap a target to add it. Page buttons open that page —
                Spaces, Chats, Library and every other top-level page.
                One-space shortcuts launch that space, one-chat shortcuts
                open that thread, button shortcuts run that action.
              </p>
            </div>
          )}
          {addError && (
            <p role="alert" className="mt-1 text-sm" style={{ color: "var(--danger)" }}>
              {addError}
            </p>
          )}
          <div className="mt-2 flex gap-2">
            {addKind !== "shortcut" && (
              <button
                type="submit"
                aria-label="Add this item to the sidebar"
                className={primaryBtn}
                disabled={createItem.isPending}
              >
                {createItem.isPending ? "Adding…" : "Add"}
              </button>
            )}
            <button
              type="button"
              aria-label="Cancel adding a sidebar item"
              className={ghostBtn}
              onClick={() => setAddOpen(false)}
            >
              Cancel
            </button>
          </div>
          <p className="mt-2 text-[11px] text-[var(--dim)]">
            It lands above Folders — long-press it and drag it anywhere,
            including up among the Muse entries.
          </p>
        </form>
      )}

      {editingId !== null && (
        <form
          className="mx-2 mb-2 max-h-[55dvh] overflow-y-auto overscroll-contain rounded-[var(--radius)] border border-[var(--accent)] bg-[var(--raised)] p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (
              (editKind === "text" || editKind === "shortcut") &&
              !editText.trim()
            ) {
              setEditError("Write the label text first.");
              return;
            }
            updateItem.mutate();
          }}
        >
          <p className="mb-2 text-sm font-semibold text-[var(--text)]">
            Edit sidebar item
          </p>
          {editKind !== "shortcut" &&
            kindButtons(editKind, setEditKind, "Make it")}
          {(editKind === "text" || editKind === "shortcut") && (
            <input
              {...FIELDS.updateDrawerItem.text}
              aria-label="Sidebar label text"
              placeholder="Label text…"
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              className="mt-2 w-full rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          )}
          {editKind === "shortcut" && (
            <>
              <p className="mb-1 mt-2 text-xs font-medium text-[var(--dim)]">
                Icon
              </p>
              {iconPicker(editIcon, setEditIcon, "Shortcut")}
            </>
          )}
          {editError && (
            <p role="alert" className="mt-1 text-sm" style={{ color: "var(--danger)" }}>
              {editError}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="submit"
              aria-label="Save sidebar item"
              className={primaryBtn}
              disabled={updateItem.isPending}
            >
              {updateItem.isPending ? "Saving…" : "Save"}
            </button>
            <button
              type="button"
              aria-label="Delete this sidebar item"
              className={ghostBtn}
              disabled={deleteItem.isPending}
              onClick={() => deleteItem.mutate(editingId)}
            >
              Delete
            </button>
            <button
              type="button"
              aria-label="Cancel editing sidebar item"
              className={ghostBtn}
              onClick={() => setEditingId(null)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {pendingDeleteCustom && (
        <div
          role="alertdialog"
          aria-label={`Delete sidebar item ${pendingDeleteCustom.text || labelOf({ type: "custom", id: `custom:${pendingDeleteCustom.id}`, item: pendingDeleteCustom })}`}
          className="mx-2 mb-2 rounded-[var(--radius)] border border-red-700 bg-[var(--raised)] p-3"
        >
          <p className="text-sm text-[var(--text)]">
            Delete{" "}
            <strong>
              {pendingDeleteCustom.kind === "line"
                ? "this line divider"
                : pendingDeleteCustom.kind === "space"
                  ? "this empty divider"
                  : `“${pendingDeleteCustom.text}”`}
            </strong>{" "}
            from the sidebar?
            {pendingDeleteCustom.kind === "shortcut"
              ? " The shortcut goes; what it points at stays."
              : ""}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              aria-label="Confirm delete sidebar item"
              className="rounded-full bg-red-700 px-4 py-2 text-sm font-semibold text-white"
              disabled={deleteItem.isPending}
              onClick={() => {
                deleteItem.mutate(pendingDeleteCustom.id);
                setPendingDeleteCustom(null);
              }}
            >
              {deleteItem.isPending ? "Deleting…" : "Delete"}
            </button>
            <button
              type="button"
              aria-label="Keep sidebar item"
              className={ghostBtn}
              onClick={() => setPendingDeleteCustom(null)}
            >
              Keep it
            </button>
          </div>
        </div>
      )}

      <nav
        aria-label="Sections"
        data-reorder-scroll
        className="flex min-h-0 flex-1 flex-col"
      >
        <ReorderableList
          group="items:drawer"
          label="Left drawer items"
          items={entries}
          allItems={orderedEntries}
          getId={(entry) => entry.id}
          getLabel={labelOf}
          canRename={(entry) =>
            entry.type === "section" ||
            entry.type === "heading" ||
            (entry.type === "custom" &&
              (entry.item.kind === "text" || entry.item.kind === "shortcut"))
          }
          deleteHint={(entry) =>
            entry.type === "custom"
              ? entry.item.kind === "shortcut"
                ? "Deletes this shortcut — what it points at stays"
                : "Deletes this sidebar item"
              : "Removes it from the sidebar only — re-add in Edit mode"
          }
          onRenameRequest={(entry) => setRenamingKey(`entry:${entry.id}`)}
          onDeleteRequest={(entry) => {
            if (entry.type === "custom") {
              setPendingDeleteCustom(entry.item);
            } else {
              setEntryHidden.mutate({
                entryId: entry.id,
                hidden: true,
                label: labelOf(entry),
              });
            }
          }}
          onCommitOrder={async (ids) => {
            // Splice visible order into the full order so hidden
            // entries keep their places for re-adding.
            const fullIds = orderedEntries.map((entry) => entry.id);
            const subset = new Set(ids);
            let i = 0;
            const full = fullIds.map((id) =>
              subset.has(id) ? (ids[i++] ?? id) : id,
            );
            try {
              await api.setLayoutOrder({ group: "items:drawer", ids: full });
              hub.refresh();
            } catch (e) {
              hub.notice(
                e instanceof Error ? e.message : "Reorder failed.",
              );
              throw e;
            }
          }}
          toggle
          rootClassName="flex min-h-0 flex-1 flex-col gap-1 px-2"
          className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto pb-3"
          itemClassName={(entry) => (entry.type === "footer" ? "mt-auto" : "")}
          renderItem={renderEntry}
        />
        <p className="px-3 pb-2 pt-1 text-[11px] text-[var(--dim)]">
          Long-press an item and release without moving to rename it;
          long-press and drag to reorganise, or drop it on the red
          region to delete/remove it. Pencil edits the sidebar, +
          adds buttons, shortcuts, labels and dividers.
        </p>
      </nav>
    </aside>
  );
}

/** Which drawer entry lights up for the current view. */
export function drawerActiveSection(
  section: Section,
  openChat: { peer: boolean; channel: boolean; main: boolean } | null,
): Section {
  if (section === "chat" && openChat) {
    if (openChat.main) return "chat";
    if (openChat.peer) return "network";
    if (openChat.channel) return "channels";
    return "chat";
  }
  return section;
}
