// Threading (2026-12-29, folder/loom model 2026-12-30):
// recipients on every thread, cloths & tapestries as entries in
// the chats list/grid alongside threads — folders you can talk
// to. Talking to a folder routes each message automatically to
// the relevant thread inside (or through a folder nested
// inside); the Omniloom is the folder over everything.
//
// Border model: a cloth is just a border around its threads
// (square 1x1 tiles by default), a tapestry a further border
// around cloths — a folder you can talk to. No header row, no
// tint: the loom icon sits on the border's top-left corner, a
// little ∨ tab at the top centre expands the folder's title
// and icons downward, and its name labels the bottom. Talking
// to the folder (loom, name, or the panel's talk icon) opens
// its one conversation; messages sent there route
// automatically to the relevant thread inside, receipted in
// the folder — looms never list as separate chats. Long-press
// a folder's title to move or resize it; threads are the base
// (no tab, persistent title/buttons/icon, long-press anywhere).
// An empty cloth/tapestry
// is one tile; filing/nesting grows the border to wrap its
// contents. The ultimate condensed form shrinks a cloth to a
// quarter grid cell (0.5x0.5): the loom centred, optionally
// flanked by little dot/icons per thread inside, its name a
// tiny label along the bottom and a prominent ∨ tab — never
// just a loom button. So related
// side chats stay manageable: one quarter cell per group, one
// conversation with its folder.
//
// Honesty rules, same as the rest of the hub: adding a recipient
// queues their joining thread-log for the agent to deliver — the UI
// says queued until delivery confirms in-thread. Automatic
// routing receipts every route in the folder, and says plainly
// there when nothing in scope fits instead of forcing a thread.

import { createContext, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Info,
  Layers,
  Maximize2,
  MessageCircle,
  MoreHorizontal,
  Plus,
  Scissors,
  Shuffle,
  Users,
  X,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api } from "./api";

const FIELDS = actionFields<typeof Actions>();
import {
  HELD_ITEM_EVENT,
  TileTab,
  ViewToggle,
  announceHeldItem,
  announceTilePickedUp,
  startTargetDrag,
  useFlipBounce,
  type DragChip,
  type ViewMode,
} from "./tiles";
import {
  NodeGlyph,
  Sheet,
  ghostBtn,
  inputCls,
  labelCls,
  isAgentCommunicaeChat,
  loomClothIdOf,
  loomTierLabel,
  loomTierOf,
  metaNum,
  metaStr,
  nodeArt,
  nodeDisplayTitle,
  parseMeta,
  primaryBtn,
  tileShows,
  useHub,
  type Node,
  type State,
} from "./shared";

export type Cloth = State["cloths"][number];

export const GANG = "Gang";

export function recipientsOfNode(node: Node): string[] {
  const meta = parseMeta(node);
  if (Array.isArray(meta.recipients)) {
    const names = meta.recipients.filter(
      (x): x is string => typeof x === "string" && x.trim().length > 0,
    );
    if (names.length > 0) return names;
  }
  const peer = metaStr(node, "peerLabel") || metaStr(node, "peer");
  return peer ? [peer] : [GANG];
}

export function isLoomNode(node: Node): boolean {
  return loomTierOf(node) !== null;
}

/** The router chat scoped to a cloth/tapestry, if one has been made. */
export function routerForCloth(state: State, clothId: number): Node | undefined {
  return state.nodes.find(
    (n) => isLoomNode(n) && loomClothIdOf(n) === clothId,
  );
}

/** The Omniloom megarouter, if it has been opened/created yet. */
export function omniloomNode(state: State): Node | undefined {
  return state.nodes.find((n) => loomTierOf(n) === "omniloom");
}

/** Everyone Dayne has threaded with before, Gang first. Nyx never
 *  appears: Gang ↔ Nyx is agent-only, top-bar only. */
export function knownRecipients(state: State): string[] {
  const seen = new Set<string>([GANG.toLowerCase()]);
  const out = [GANG];
  const push = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed || /\bnyx\b/i.test(trimmed)) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(trimmed);
  };
  for (const name of state.threading.lastRecipients) push(name);
  for (const node of state.nodes) {
    if (node.kind !== "chat" || isAgentCommunicaeChat(node)) continue;
    for (const name of recipientsOfNode(node)) push(name);
  }
  return out;
}

// ------------------------------------------------------- recipient picker

export function RecipientPicker({
  value,
  onChange,
}: {
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const hub = useHub();
  const [custom, setCustom] = useState("");
  const [error, setError] = useState("");
  const known = knownRecipients(hub.state);
  const selected = (name: string) =>
    value.some((v) => v.toLowerCase() === name.toLowerCase());
  const toggle = (name: string) => {
    setError("");
    if (selected(name)) {
      const next = value.filter(
        (v) => v.toLowerCase() !== name.toLowerCase(),
      );
      onChange(next.length > 0 ? next : [GANG]);
    } else {
      onChange([...value, name]);
    }
  };
  const addCustom = () => {
    const name = custom.trim();
    if (!name) {
      setError("Name the Muse or person first.");
      return;
    }
    if (/\bnyx\b/i.test(name)) {
      setError(
        "Gang ↔ Nyx is agent-only — open it from the communicae icon in the top bar.",
      );
      return;
    }
    if (!selected(name)) onChange([...value, name]);
    setCustom("");
    setError("");
  };
  return (
    <div>
      <div
        role="group"
        aria-label="Recipients"
        className="flex flex-wrap gap-1.5"
      >
        {known.map((name) => (
          <button
            key={name}
            type="button"
            aria-label={`${selected(name) ? "Remove" : "Add"} recipient ${name}`}
            aria-pressed={selected(name)}
            className={`rounded-full px-3 py-1.5 text-sm font-medium ${
              selected(name)
                ? "bg-[var(--accent)] text-[var(--on-accent)]"
                : "border border-[var(--border)] text-[var(--text)]"
            }`}
            onClick={() => toggle(name)}
          >
            {name}
            {name === GANG ? " (your Muse)" : ""}
          </button>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          aria-label="Add another recipient by name"
          placeholder="Another Muse or person…"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addCustom();
            }
          }}
          className="w-[min(16rem,70vw)] rounded-full border border-[var(--border)] bg-[var(--raised)] px-4 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
        />
        <button
          type="button"
          aria-label="Add this recipient"
          className={ghostBtn}
          onClick={addCustom}
        >
          <span className="flex items-center gap-1">
            <Plus size={14} /> Add
          </span>
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-1 text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}
    </div>
  );
}

/** Recipients row inside a thread: configurable any time. Adding
 *  someone queues the thread log for them on joining. */
export function RecipientsBar({
  node,
  onChanged,
}: {
  node: Node;
  onChanged: () => void;
}) {
  const hub = useHub();
  const current = recipientsOfNode(node);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>(current);
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () =>
      api.setThreadRecipients({ nodeId: node.id, recipients: draft }),
    onSuccess: (r) => {
      if (r.ok) {
        setOpen(false);
        setError("");
        hub.notice(
          r.logQueued > 0
            ? `Recipients saved — thread log queued for ${r.added.join(", ")}; delivery confirms in this thread.`
            : "Recipients saved.",
        );
      } else {
        setError(r.error ?? "Couldn't save recipients.");
      }
      onChanged();
    },
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Couldn't save recipients."),
  });
  const primary = current.find((r) => r !== GANG);
  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Users size={14} className="shrink-0 text-[var(--dim)]" aria-hidden />
        <span className="text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
          Recipients
        </span>
        {current.map((name) => (
          <span
            key={name}
            className="rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs font-medium text-[var(--text)]"
          >
            {name}
          </span>
        ))}
        <button
          type="button"
          aria-label="Change recipients for this thread"
          aria-expanded={open}
          className="ml-auto rounded-full border border-[var(--border)] px-3 py-1 text-xs font-semibold text-[var(--text)]"
          onClick={() => {
            setDraft(current);
            setOpen((v) => !v);
          }}
        >
          {open ? "Close" : "Change"}
        </button>
      </div>
      {open && (
        <div className="mt-2 border-t border-[var(--border)] pt-2">
          <RecipientPicker value={draft} onChange={setDraft} />
          <p className="mt-2 text-xs text-[var(--dim)]">
            Adding someone queues the thread log for them on joining —
            your agent delivers it and confirms here; it isn't delivered
            until that confirmation lands.
            {primary
              ? ` Sends in this thread deliver to ${primary} (first non-Gang recipient).`
              : " With only Gang, replies stay in this hub."}
          </p>
          {error && (
            <p role="alert" className="mt-1 text-sm" style={{ color: "var(--danger)" }}>
              {error}
            </p>
          )}
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              aria-label="Save recipients"
              className={primaryBtn}
              disabled={save.isPending}
              onClick={() => save.mutate()}
            >
              {save.isPending ? "Saving…" : "Save recipients"}
            </button>
            <button
              type="button"
              aria-label="Cancel recipient change"
              className={ghostBtn}
              onClick={() => setOpen(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------- cloth names

const CLOTH_ADJECTIVES = [
  "Wobbly", "Damp", "Suspicious", "Velvet", "Feral", "Sleepy", "Gilded",
  "Wonky", "Secret", "Pocket", "Haunted", "Buttered", "Static", "Lopsided",
];
const CLOTH_NOUNS = [
  "Weft", "Sock Drawer", "Parliament", "Blanket Fort", "Tea Towel",
  "Curtain Call", "Quilt Tribunal", "Laundry Basket", "Tapestry Gremlin",
  "Button Jar", "Frayed Edge", "Patchwork Council", "Linen Closet",
  "Thimble Society",
];
const TAPESTRY_NOUNS = [
  "Grand Drape", "Wall of Regrets", "Hall of Hanging Threads",
  "Cathedral of Cloth", "Archive of Almosts", "Gallery of Warps",
];

export function funnyClothName(kind: "cloth" | "tapestry"): string {
  const pick = <T,>(arr: T[]): T =>
    arr[Math.floor(Math.random() * arr.length)] as T;
  return kind === "tapestry"
    ? `The ${pick(CLOTH_ADJECTIVES)} ${pick(TAPESTRY_NOUNS)}`
    : `The ${pick(CLOTH_ADJECTIVES)} ${pick(CLOTH_NOUNS)}`;
}

// ----------------------------------------------------------------- cloths
//
// Cloths and tapestries are entries in the chats list/grid itself
// (ChatList mixes them with thread tiles), not a separate panel.
// Tapping one opens its detail under the grid; dragging the loom
// token (or any router tile) onto one makes/opens its router chat;
// dragging a thread onto a cloth files it; the grip drags a
// cloth/tapestry onto a new parent to nest it.

function clothThreads(state: State, clothId: number): Node[] {
  return state.nodes.filter(
    (n) =>
      n.kind === "chat" &&
      !n.archived &&
      !isAgentCommunicaeChat(n) &&
      !isLoomNode(n) &&
      metaNum(n, "clothId") === clothId,
  );
}

export function descendantClothIds(cloths: Cloth[], rootId: number): Set<number> {
  const out = new Set<number>([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of cloths) {
      if (c.parentId !== null && out.has(c.parentId) && !out.has(c.id)) {
        out.add(c.id);
        grew = true;
      }
    }
  }
  return out;
}

/** All cloths/tapestries in tree order (parent before its nested
 *  groups), with depth and parent name for the flat chats grid. */
export function clothTree(
  cloths: Cloth[],
): Array<{ cloth: Cloth; depth: number; parentName: string }> {
  const out: Array<{ cloth: Cloth; depth: number; parentName: string }> = [];
  const walk = (parentId: number | null, depth: number, parentName: string) => {
    for (const cloth of cloths.filter((c) => c.parentId === parentId)) {
      out.push({ cloth, depth, parentName });
      walk(cloth.id, depth + 1, cloth.name);
    }
  };
  walk(null, 0, "");
  // A cloth whose parent vanished mid-sync still lists (top level).
  const seen = new Set(out.map((e) => e.cloth.id));
  for (const cloth of cloths) {
    if (!seen.has(cloth.id)) out.push({ cloth, depth: 0, parentName: "" });
  }
  return out;
}

function clothCounts(state: State, cloth: Cloth) {
  const nestedIds = descendantClothIds(state.cloths, cloth.id);
  const direct = cloth.kind === "cloth" ? clothThreads(state, cloth.id) : [];
  const nestedThreads = state.nodes.filter(
    (n) =>
      n.kind === "chat" &&
      !n.archived &&
      !isAgentCommunicaeChat(n) &&
      !isLoomNode(n) &&
      nestedIds.has(metaNum(n, "clothId")),
  ).length;
  const children = state.cloths.filter((c) => c.parentId === cloth.id);
  return { direct, nestedThreads, children, nestedIds };
}

/** Empty = no direct threads and nothing nested. An empty cloth
 *  or tapestry defaults to one square tile (its router, if any,
 *  doesn't count as contents — the loom lives on the corner). */
export function clothIsEmpty(state: State, cloth: Cloth): boolean {
  const { direct, children } = clothCounts(state, cloth);
  return direct.length === 0 && children.length === 0;
}

/** The border itself: a cloth is a single accent border around
 *  its threads; a tapestry is a further, double border around
 *  cloths, so nesting reads as borders within borders. No fill —
 *  whatever is behind shows through between the threads. */
export function clothBorderStyle(
  kind: Cloth["kind"],
  selected = false,
): { border: string } {
  return {
    border:
      kind === "tapestry"
        ? `3px double ${selected ? "var(--accent)" : "color-mix(in srgb, var(--accent) 75%, transparent)"}`
        : `2px solid ${selected ? "var(--accent)" : "color-mix(in srgb, var(--accent) 55%, transparent)"}`,
  };
}

/** Opens (creating if needed) the router for a cloth/tapestry, or
 *  the Omniloom when clothId is null. */
export function useOpenRouter() {
  const hub = useHub();
  return useMutation({
    mutationFn: (clothId: number | null) => api.ensureLoomThread({ clothId }),
    onSuccess: (r) => {
      hub.refresh();
      hub.openChat(r.chatId);
      hub.notice(
        r.created
          ? `${r.title} made — talk to the folder and messages route automatically to the right thread.`
          : `Opened ${r.title} — talk here, messages route automatically.`,
      );
    },
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Couldn't open that folder."),
  });
}

// Creation settings live inside the actual cloth/tapestry: the pill
// creates it, ChatList selects it in the grid and its settings open
// in the detail under the grid; they hide once a selection is made
// (name saved, parent picked, or Done). The ⋯ on the tile reopens
// them any time.
const OPEN_CLOTH_SETTINGS_KEY = "muse-open-cloth-settings";
const OPEN_CLOTH_SETTINGS_EVENT = "muse-open-cloth-settings";

export function requestClothSettings(id: number): void {
  try {
    sessionStorage.setItem(OPEN_CLOTH_SETTINGS_KEY, String(id));
  } catch {
    // Session flag is a nicety; the event below covers a live list.
  }
  window.dispatchEvent(
    new CustomEvent<number>(OPEN_CLOTH_SETTINGS_EVENT, { detail: id }),
  );
}

/** Watches for a just-created cloth/tapestry and opens its settings
 *  once it lands in state (the create refresh may arrive later). */
export function usePendingClothSettings(
  cloths: Cloth[],
  onOpen: (id: number) => void,
): void {
  const [pending, setPending] = useState<number | null>(() => {
    try {
      const raw = sessionStorage.getItem(OPEN_CLOTH_SETTINGS_KEY);
      const id = raw ? Number(raw) : NaN;
      return Number.isFinite(id) ? id : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    const onEvent = (e: Event) => {
      const id = (e as CustomEvent<number>).detail;
      if (typeof id === "number") setPending(id);
    };
    window.addEventListener(OPEN_CLOTH_SETTINGS_EVENT, onEvent);
    return () => window.removeEventListener(OPEN_CLOTH_SETTINGS_EVENT, onEvent);
  }, []);

  useEffect(() => {
    if (pending === null) return;
    if (!cloths.some((c) => c.id === pending)) return;
    onOpen(pending);
    setPending(null);
    try {
      sessionStorage.removeItem(OPEN_CLOTH_SETTINGS_KEY);
    } catch {
      // ignore
    }
    const id = pending;
    window.setTimeout(() => {
      document
        .querySelector(`[data-cloth-drop-id="${id}"]`)
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 60);
    // onOpen is a fresh closure each render; the pending id + cloths
    // landing are the real triggers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, cloths]);
}

// ------------------------------------------------- nested miniatures
//
// A cloth/tapestry tile actually contains its contents: direct
// threads render as miniature thread tiles inside it, nested
// cloths/tapestries as miniature cloth tiles containing their own
// miniatures, each level a step smaller (type, padding, caps).
// Every miniature is live: tap a thread to open it, tap a cloth to
// select it, drag grips to re-file/nest, 🧶 for its router, and ⋯
// to rename/edit — the same ⋯ the full-size tiles carry.

/** Title size for a miniature at this nesting level (1 = direct
 *  contents of a full-size tile). Threads sit half a step below
 *  the cloth that holds them. */
function miniTitleSize(level: number): number {
  return Math.max(10, 14 - level);
}

export interface NestedHandlers {
  onSelectCloth: (id: number) => void;
  onOpenSettings: (id: number) => void;
  onChip: (chip: DragChip | null) => void;
  /** Expand icon on cloth miniatures: open that cloth full screen. */
  onOpenFullscreen?: (id: number) => void;
  /** Detail panel only: an explicit ungroup ✕ on thread miniatures. */
  onUngroupThread?: (thread: Node) => void;
}

/**
 * Extract-out drag (2026-12-30): dragging a cloth out of a
 * tapestry (or a thread out of a cloth) moves straight out to
 * the place it is dragged to — a clone follows the finger, the
 * top-level grid opens a live slot there with the other tiles
 * rearranging to make room, and dropping commits the unparent
 * and that exact slot together. It never interrupts the drag
 * and never dumps the item at the bottom. ChatList owns the
 * grid geometry and provides these handlers via context;
 * miniatures report the drag and obey the mode it resolves:
 * home (still over its current parent's centre — no-op), nest
 * (over a valid new home's centre), insert (a live slot in the
 * top-level grid), fallback (fullscreen/detail background —
 * out, placed beside its old parent).
 */
export interface ExtractDragInfo {
  kind: "cloth" | "thread";
  cloth?: Cloth;
  thread?: Node;
  label: string;
  sublabel: string;
  /** Current parent cloth id (cloth.parentId / thread's cloth). */
  homeClothId: number | null;
  /** Cloths that would be a valid new home for this item. */
  validClothIds: Set<number>;
  sourceEl: HTMLElement | null;
  sourceRect: { left: number; top: number; width: number; height: number };
  grabFracX: number;
  grabFracY: number;
}

export type ExtractDragMode = "home" | "nest" | "insert" | "fallback";

export interface ExtractDragHandlers {
  onStart: (info: ExtractDragInfo, x: number, y: number) => void;
  onMove: (
    info: ExtractDragInfo,
    x: number,
    y: number,
  ) => { mode: ExtractDragMode; highlight: HTMLElement | null };
  /** Commit a non-nest drop; returns true when handled. */
  onDrop: (
    info: ExtractDragInfo,
    x: number,
    y: number,
    mode: ExtractDragMode,
  ) => boolean;
  onEnd: () => void;
}

export const ExtractDragContext =
  createContext<ExtractDragHandlers | null>(null);

function extractInfo(
  base: Omit<ExtractDragInfo, "sourceRect" | "grabFracX" | "grabFracY">,
  e: ReactPointerEvent,
): ExtractDragInfo {
  const rect = base.sourceEl?.getBoundingClientRect();
  const sourceRect = rect
    ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
    : { left: e.clientX - 40, top: e.clientY - 24, width: 80, height: 48 };
  return {
    ...base,
    sourceRect,
    grabFracX:
      sourceRect.width > 0
        ? Math.min(1, Math.max(0, (e.clientX - sourceRect.left) / sourceRect.width))
        : 0.5,
    grabFracY:
      sourceRect.height > 0
        ? Math.min(1, Math.max(0, (e.clientY - sourceRect.top) / sourceRect.height))
        : 0.5,
  };
}

/**
 * Drop-target resolution for moving things into and out of
 * cloths/tapestries: the innermost cloth/tapestry under the
 * finger wins when it is a valid new home; an invalid cloth
 * (its current home, a descendant, a tapestry for a thread)
 * means no drop there. With no cloth under the finger, the
 * grid/detail/fullscreen background is the move-out target —
 * drop there to ungroup/unnest to the top level.
 * (Fallback only, when no extract-drag handlers are mounted.)
 */
function resolveClothOrOut(
  x: number,
  y: number,
  isValidCloth: (clothId: number, kind: string) => boolean,
  canMoveOut: boolean,
): HTMLElement | null {
  const stack = document.elementsFromPoint(x, y);
  for (const el of stack) {
    const clothEl = el.closest<HTMLElement>("[data-cloth-drop-id]");
    if (!clothEl) continue;
    const clothId = Number(clothEl.dataset.clothDropId);
    if (Number.isFinite(clothId) && isValidCloth(clothId, clothEl.dataset.clothKind ?? "")) {
      return clothEl;
    }
    // The fullscreen cloth is its own background: dropping on it
    // outside any nested cloth moves the item out of it.
    if (canMoveOut && clothEl.hasAttribute("data-ungroup-drop")) return clothEl;
    return null;
  }
  if (!canMoveOut) return null;
  for (const el of stack) {
    const out = el.closest<HTMLElement>("[data-grid-root],[data-ungroup-drop]");
    if (out) return out;
  }
  return null;
}

interface DragHooks {
  onActive?: () => void;
  /** wasActive: the drag actually moved (vs. a still long-press). */
  onEnd?: (wasActive: boolean) => void;
}

/** Long-press-drag a cloth/tapestry: onto a valid new parent's
 *  centre to nest it, or straight out to a live slot in the
 *  top-level grid (extract drag) to move it out there. */
function useNestDrag(
  cloth: Cloth,
  onChip: (chip: DragChip | null) => void,
  hooks?: DragHooks,
) {
  const hub = useHub();
  const extract = useContext(ExtractDragContext);
  const nestedIds = descendantClothIds(hub.state.cloths, cloth.id);
  const update = useMutation({
    mutationFn: (parentId: number | null) =>
      api.updateCloth({ id: cloth.id, parentId }),
    onSuccess: () => hub.refresh(),
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Nesting failed."),
  });
  const nestInto = (targetId: number) => {
    const parent = hub.state.cloths.find((c) => c.id === targetId);
    update.mutate(targetId, {
      onSuccess: () =>
        hub.notice(
          `“${cloth.name}” nested inside “${parent?.name ?? "its new parent"}”.`,
        ),
    });
  };
  return (e: ReactPointerEvent, sourceEl?: HTMLElement | null) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.stopPropagation();
    let wasActive = false;
    const info = extractInfo(
      {
        kind: "cloth",
        cloth,
        label: cloth.name,
        sublabel: cloth.kind,
        homeClothId: cloth.parentId,
        validClothIds: new Set(
          hub.state.cloths
            .filter(
              (c) =>
                !nestedIds.has(c.id) &&
                c.id !== cloth.parentId &&
                !(cloth.kind === "tapestry" && c.kind !== "tapestry"),
            )
            .map((c) => c.id),
        ),
        sourceEl: sourceEl ?? null,
      },
      e,
    );
    startTargetDrag({
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      label:
        cloth.parentId === null
          ? `Move “${cloth.name}” — drop on a ${cloth.kind === "tapestry" ? "tapestry" : "cloth or tapestry"} to nest it`
          : `Move “${cloth.name}” — drop on a ${cloth.kind === "tapestry" ? "tapestry" : "cloth or tapestry"}, or drag out to the place you want it`,
      selector: "[data-cloth-drop-id]",
      isValid: () => true,
      resolveTarget: extract
        ? undefined
        : (x, y) =>
            resolveClothOrOut(
              x,
              y,
              (targetId, kind) =>
                !nestedIds.has(targetId) &&
                targetId !== cloth.parentId &&
                !(cloth.kind === "tapestry" && kind !== "tapestry"),
              cloth.parentId !== null,
            ),
      onDragMove: extract
        ? (x, y) => extract.onMove(info, x, y).highlight
        : undefined,
      onDragDrop: extract
        ? (x, y) => {
            const { mode, highlight } = extract.onMove(info, x, y);
            if (mode === "nest" && highlight) {
              const targetId = Number(highlight.dataset.clothDropId);
              if (Number.isFinite(targetId) && info.validClothIds.has(targetId)) {
                nestInto(targetId);
                return true;
              }
              return false;
            }
            return extract.onDrop(info, x, y, mode);
          }
        : undefined,
      onDrop: (el) => {
        const targetId = Number(el.dataset.clothDropId);
        const intoCloth =
          Number.isFinite(targetId) &&
          !nestedIds.has(targetId) &&
          targetId !== cloth.parentId;
        if (intoCloth) {
          nestInto(targetId);
        } else if (cloth.parentId !== null) {
          update.mutate(null, {
            onSuccess: () =>
              hub.notice(`“${cloth.name}” moved out to the top level.`),
          });
        }
      },
      // The extract clone following the finger replaces the chip.
      onChip: extract ? () => {} : onChip,
      onActive: () => {
        wasActive = true;
        extract?.onStart(info, e.clientX, e.clientY);
        hooks?.onActive?.();
      },
      onEnd: () => {
        extract?.onEnd();
        hooks?.onEnd?.(wasActive);
      },
    });
  };
}

/** Long-press-drag a thread miniature: onto another cloth's
 *  centre to re-file it, or straight out to a live slot in the
 *  top-level grid (extract drag) to move it out there. */
function useThreadFileDrag(
  thread: Node,
  onChip: (chip: DragChip | null) => void,
  hooks?: DragHooks,
) {
  const hub = useHub();
  const extract = useContext(ExtractDragContext);
  const currentClothId = metaNum(thread, "clothId");
  const assign = useMutation({
    mutationFn: (clothId: number | null) =>
      api.assignThreadCloth({ nodeId: thread.id, clothId }),
    onSuccess: () => hub.refresh(),
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Filing failed."),
  });
  const fileInto = (clothId: number) => {
    const target = hub.state.cloths.find((c) => c.id === clothId);
    assign.mutate(clothId, {
      onSuccess: () =>
        hub.notice(
          `“${nodeDisplayTitle(thread)}” filed into “${target?.name ?? "the cloth"}”.`,
        ),
    });
  };
  return (e: ReactPointerEvent, sourceEl?: HTMLElement | null) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.stopPropagation();
    let wasActive = false;
    const info = extractInfo(
      {
        kind: "thread",
        thread,
        label: nodeDisplayTitle(thread),
        sublabel: "thread",
        homeClothId: currentClothId || null,
        validClothIds: new Set(
          hub.state.cloths
            .filter((c) => c.kind === "cloth" && c.id !== currentClothId)
            .map((c) => c.id),
        ),
        sourceEl: sourceEl ?? null,
      },
      e,
    );
    startTargetDrag({
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      label: currentClothId
        ? `Move “${nodeDisplayTitle(thread)}” — drop on a cloth, or drag out to the place you want it`
        : `File “${nodeDisplayTitle(thread)}” — drop on a cloth`,
      selector: "[data-cloth-drop-id]",
      isValid: () => true,
      resolveTarget: extract
        ? undefined
        : (x, y) =>
            resolveClothOrOut(
              x,
              y,
              (clothId, kind) => kind === "cloth" && clothId !== currentClothId,
              Boolean(currentClothId),
            ),
      onDragMove: extract
        ? (x, y) => extract.onMove(info, x, y).highlight
        : undefined,
      onDragDrop: extract
        ? (x, y) => {
            const { mode, highlight } = extract.onMove(info, x, y);
            if (mode === "nest" && highlight) {
              const clothId = Number(highlight.dataset.clothDropId);
              if (Number.isFinite(clothId) && info.validClothIds.has(clothId)) {
                fileInto(clothId);
                return true;
              }
              return false;
            }
            return extract.onDrop(info, x, y, mode);
          }
        : undefined,
      onDrop: (el) => {
        const clothId = Number(el.dataset.clothDropId);
        if (
          el.dataset.clothKind === "cloth" &&
          Number.isFinite(clothId) &&
          clothId !== currentClothId
        ) {
          fileInto(clothId);
        } else if (currentClothId) {
          assign.mutate(null, {
            onSuccess: () =>
              hub.notice(
                `“${nodeDisplayTitle(thread)}” moved out to Threads.`,
              ),
          });
        }
      },
      onChip: extract ? () => {} : onChip,
      onActive: () => {
        wasActive = true;
        extract?.onStart(info, e.clientX, e.clientY);
        hooks?.onActive?.();
      },
      onEnd: () => {
        extract?.onEnd();
        hooks?.onEnd?.(wasActive);
      },
    });
  };
}

/**
 * Long-press drag, matching the threads repositioning system:
 * press and hold a miniature (not its ⋯/🧶 buttons), then drag it
 * onto a cloth/tapestry. A quick tap still clicks through.
 */
function useLongPressDrag(
  start: (e: ReactPointerEvent, sourceEl: HTMLElement | null) => void,
  onLongPress?: () => void,
) {
  return (e: ReactPointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if ((e.target as HTMLElement).closest("[data-no-longpress]")) return;
    // The miniature owns this press; the enclosing tile must not
    // also arm its own long-press reorder from it.
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const pointerId = e.pointerId;
    // currentTarget is gone by the time the timer fires; capture
    // the miniature element now for the extract clone/geometry.
    const sourceEl = e.currentTarget as HTMLElement;
    const cleanup = () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
    };
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 12) cleanup();
    };
    const timer = window.setTimeout(() => {
      cleanup();
      if (navigator.vibrate) navigator.vibrate(15);
      // Long-press holds the miniature: border + its resize
      // button appear on it alone, so releasing without dragging
      // leaves it held to grab the button (same as the tile grid;
      // tapping elsewhere lets go, no Done module).
      onLongPress?.();
      announceTilePickedUp();
      start(e, sourceEl);
    }, 360);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", cleanup);
    window.addEventListener("pointercancel", cleanup);
  };
}

/**
 * The loom button is just the 🧶 icon. Tap opens (or makes) that
 * cloth/tapestry's loom/superloom — or the Omniloom when clothId
 * is null. Dragging the icon onto a cloth/tapestry adds that
 * group's loom/superloom instead.
 */
export function LoomIconButton({
  clothId,
  label,
  active,
  size = 34,
  onChip,
  onBeforeOpen,
}: {
  clothId: number | null;
  label: string;
  active: boolean;
  size?: number;
  onChip: (chip: DragChip | null) => void;
  onBeforeOpen?: () => void;
}) {
  const openRouter = useOpenRouter();
  const startDrag = (e: ReactPointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.stopPropagation();
    startTargetDrag({
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      label: "🧶 — drop on a cloth or tapestry to add its loom/superloom",
      selector: "[data-cloth-drop-id]",
      isValid: (el) => Number.isFinite(Number(el.dataset.clothDropId)),
      onDrop: (el) => openRouter.mutate(Number(el.dataset.clothDropId)),
      onChip,
    });
  };
  return (
    <button
      type="button"
      data-no-longpress
      aria-label={label}
      title={`${label} · drag onto a cloth/tapestry to add its loom/superloom`}
      className={`flex shrink-0 cursor-grab touch-none items-center justify-center rounded-full border active:cursor-grabbing ${
        active
          ? "border-[var(--accent)] bg-[var(--accent)]"
          : "border-[var(--accent)] bg-[var(--surface)]"
      }`}
      style={{ minHeight: 0, minWidth: 0, width: size, height: size, fontSize: size * 0.52 }}
      disabled={openRouter.isPending}
      onPointerDown={startDrag}
      onClick={() => {
        onBeforeOpen?.();
        openRouter.mutate(clothId);
      }}
    >
      <span aria-hidden>🧶</span>
    </button>
  );
}

/**
 * A cloth/tapestry folder's chrome: the loom icon on the
 * border's top-left corner (tap to talk to the folder, drag
 * onto another folder to add its loom), the little ∨ tab at
 * the top centre expanding the folder's title and icons
 * downward (talk, detail, full screen, thread dots, ⋯ edit),
 * and the folder's name labelling it. Tapping the name or the
 * panel title talks to the folder — messages route
 * automatically to the right thread inside. Long-pressing
 * the name/title picks the folder up to move or resize it.
 * Threads are the base and keep the old way: no tab,
 * title/buttons/icon persistently on the face, long-press
 * anywhere on the thread to drag or resize it.
 * No header row: the border and its contents are the face.
 */
export function FolderLabel({
  cloth,
  compact = false,
  tiny = false,
  suffix,
  at = "bottom",
}: {
  cloth: Cloth;
  compact?: boolean;
  /** Quarter cell with thread dots off: contents count after
   *  the name, so the cell still says something is inside. */
  suffix?: string;
  /** Quarter-cell condensed folder: name only, squeezed to one
   *  short line along the bottom edge. It stays visible (and
   *  stays the long-press move/resize handle) instead of the
   *  cell reading as just a loom button. */
  tiny?: boolean;
  at?: "bottom" | "top";
}) {
  const openRouter = useOpenRouter();
  return (
    <button
      type="button"
      data-tile-title
      aria-label={`Talk to the ${cloth.name} folder — messages route automatically to the right thread inside`}
      title={`Talk to ${cloth.name} · long-press the title to move or resize`}
      className={`font-display absolute z-30 flex items-center gap-1 truncate rounded-full bg-[var(--surface)]/92 font-bold leading-tight text-[var(--text)] shadow-sm ${
        tiny
          ? "max-w-[calc(100%-0.25rem)] px-1 py-0 text-[9px] leading-[11px]"
          : compact
            ? "max-w-[calc(100%-0.5rem)] px-1.5 py-0.5 text-[10px]"
            : "max-w-[calc(100%-0.5rem)] px-2 py-0.5 text-[11px]"
      } ${
        at === "bottom"
          ? `${tiny ? "bottom-0.5" : "bottom-1"} left-1/2 -translate-x-1/2`
          : "left-9 top-1"
      }`}
      style={{ minHeight: 0 }}
      onClick={(e) => {
        e.stopPropagation();
        openRouter.mutate(cloth.id);
      }}
    >
      {!tiny && <span aria-hidden>📁</span>}
      <span className="truncate">{cloth.name}</span>
      {suffix && (
        <span aria-hidden className="font-mono2 shrink-0 text-[var(--dim)]">
          {suffix}
        </span>
      )}
    </button>
  );
}

export function ClothFolderChrome({
  cloth,
  router,
  loomSize = 28,
  compact = false,
  detailOpen = false,
  labelAt = "bottom",
  hideCornerLoom = false,
  condensed = false,
  onChip,
  onOpenDetail,
  onOpenFullscreen,
  onOpenSettings,
}: {
  cloth: Cloth;
  router: Node | undefined;
  loomSize?: number;
  compact?: boolean;
  detailOpen?: boolean;
  labelAt?: "bottom" | "top";
  /** Condensed quarter cell: the loom is centred instead. */
  hideCornerLoom?: boolean;
  /** Condensed quarter cell: the ∨ tab renders prominent and
   *  the name shrinks to a tiny label along the bottom edge
   *  (still the long-press handle) rather than disappearing —
   *  without them the cell reads as just a loom button. */
  condensed?: boolean;
  onChip: (chip: DragChip | null) => void;
  onOpenDetail?: () => void;
  onOpenFullscreen?: () => void;
  onOpenSettings?: () => void;
}) {
  const hub = useHub();
  const openRouter = useOpenRouter();
  const { direct, nestedThreads, children } = clothCounts(hub.state, cloth);
  const toggleDots = useMutation({
    mutationFn: (threadDots: boolean) =>
      api.updateCloth({ id: cloth.id, threadDots }),
    onSuccess: () => hub.refresh(),
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "That didn't work."),
  });
  const counts =
    cloth.kind === "cloth"
      ? `${direct.length} thread${direct.length === 1 ? "" : "s"} here${nestedThreads !== direct.length ? ` · ${nestedThreads} incl. nested` : ""}`
      : `${nestedThreads} thread${nestedThreads === 1 ? "" : "s"} in its cloths${children.length > 0 ? ` · ${children.length} nested` : ""}`;
  const iconBtn = compact ? 26 : 30;
  const iconSize = compact ? 14 : 16;
  const menuButton = (
    label: string,
    title: string,
    icon: ReactNode,
    action: () => void,
    pressed?: boolean,
    primary = false,
  ) => (
    <button
      type="button"
      data-no-longpress
      aria-label={label}
      aria-pressed={pressed}
      title={title}
      className={`grid shrink-0 place-items-center rounded-full shadow-sm ${
        primary
          ? "bg-[var(--accent)] text-[var(--on-accent)]"
          : "bg-[var(--surface)] text-[var(--text)]"
      }`}
      style={{ minHeight: 0, minWidth: 0, width: iconBtn, height: iconBtn }}
      onClick={(e) => {
        e.stopPropagation();
        action();
      }}
    >
      {icon}
    </button>
  );

  return (
    <>
      {!hideCornerLoom && (
      <span
        className="absolute left-0 top-0 z-30"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <LoomIconButton
          clothId={cloth.id}
          active={Boolean(router)}
          size={loomSize}
          onChip={onChip}
          label={
            router
              ? `Talk to the ${cloth.name} folder — messages route automatically to its threads`
              : `Talk to the ${cloth.name} folder — makes its loom, messages route automatically`
          }
        />
      </span>
      )}
      <TileTab
        label={`${cloth.kind} folder ${cloth.name}`}
        title={
          <>
            <span aria-hidden>📁 </span>
            {cloth.name}
          </>
        }
        onTitleClick={() => openRouter.mutate(cloth.id)}
        titleHint={`Talk to the ${cloth.name} folder — messages route automatically · long-press the title to move or resize`}
        tiny={compact}
        prominent={condensed}
        meta={
          <span className="mt-0.5 block text-center text-[11px] leading-tight text-[var(--dim)]">
            {cloth.kind} folder · {counts}
            <span className="block">Talk here — routes automatically 🧶</span>
          </span>
        }
      >
        {menuButton(
          `Talk to the ${cloth.name} folder`,
          "Talk to this folder — routes automatically",
          <MessageCircle size={iconSize} aria-hidden />,
          () => openRouter.mutate(cloth.id),
          undefined,
          true,
        )}
        {onOpenDetail &&
          menuButton(
            `${detailOpen ? "Close" : "Open"} ${cloth.kind} ${cloth.name} detail`,
            `${cloth.name} detail`,
            <Layers size={iconSize} aria-hidden />,
            onOpenDetail,
          )}
        {onOpenFullscreen &&
          menuButton(
            `Open ${cloth.kind} ${cloth.name} full screen`,
            `Open ${cloth.name} full screen`,
            <Maximize2 size={iconSize} aria-hidden />,
            onOpenFullscreen,
          )}
        {menuButton(
          `${cloth.threadDots ? "Hide" : "Show"} thread dots around the loom when ${cloth.name} is shrunk to a quarter cell`,
          cloth.threadDots
            ? "Thread dots on (quarter cell)"
            : "Thread dots off (quarter cell)",
          <CircleDot
            size={iconSize}
            aria-hidden
            className={cloth.threadDots ? "" : "opacity-40"}
          />,
          () => toggleDots.mutate(!cloth.threadDots),
          Boolean(cloth.threadDots),
        )}
        {onOpenSettings &&
          menuButton(
          `Rename or edit ${cloth.kind} ${cloth.name}`,
          `Rename or edit ${cloth.name}`,
          <MoreHorizontal size={iconSize} aria-hidden />,
          onOpenSettings,
          )}
      </TileTab>
      <FolderLabel
        cloth={cloth}
        compact={compact}
        tiny={condensed}
        suffix={
          condensed && !cloth.threadDots
            ? (() => {
                const n =
                  cloth.kind === "cloth" ? direct.length : children.length;
                return n > 0 ? `·${n}` : undefined;
              })()
            : undefined
        }
        at={labelAt}
      />
    </>
  );
}

/**
 * The ultimate condensed form: a cloth (or tapestry) shrunk to a
 * quarter grid cell (0.5x0.5). Its rounded border, the loom
 * centred a little above middle — tap it (or the folder name)
 * and talk to the folder, messages route automatically —
 * optionally flanked by a little dot/icon for each thread
 * inside (each cloth, for a tapestry; up to four shown, the
 * tab panel states the full count), tappable to open that
 * thread/cloth directly. The name stays as a tiny label along
 * the bottom edge (with a ·N count when dots are off)
 * and the ∨ tab renders prominent: without them an empty or
 * dots-off cell read as just a loom button with no identity and
 * no visible way to expand it (Dayne, moto g57, 2026-12-31).
 * Long-press the name label (or the tab panel's title) to move
 * it or grow the border back out with its resize button.
 */
export function CondensedCloth({
  cloth,
  onChip,
  onSelectCloth,
  onOpenSettings,
  onOpenFullscreen,
}: {
  cloth: Cloth;
  onChip: (chip: DragChip | null) => void;
  onSelectCloth?: (id: number) => void;
  onOpenSettings?: (id: number) => void;
  onOpenFullscreen?: (id: number) => void;
}) {
  const hub = useHub();
  const router = routerForCloth(hub.state, cloth.id);
  const { direct, children } = clothCounts(hub.state, cloth);
  const dots: Array<
    | { key: string; label: string; thread: Node }
    | { key: string; label: string; child: Cloth }
  > =
    cloth.kind === "cloth"
      ? direct.map((thread) => ({
          key: `thread:${thread.id}`,
          label: `Open thread ${nodeDisplayTitle(thread)} (inside ${cloth.name})`,
          thread,
        }))
      : children.map((child) => ({
          key: `cloth:${child.id}`,
          label: `Open ${child.kind} ${child.name} (inside ${cloth.name})`,
          child,
        }));
  // A quarter cell is ~57px on a phone (47px inside the
  // border): tab, loom and name label stack with no overlap,
  // and dots flank the loom (two a side at most) instead of
  // ringing it under the tab and label.
  const shown = cloth.threadDots ? dots.slice(0, 4) : [];
  const dotPos =
    shown.length <= 2
      ? [
          { left: 11, top: 52 },
          { left: 89, top: 52 },
        ]
      : [
          { left: 11, top: 43 },
          { left: 89, top: 43 },
          { left: 11, top: 63 },
          { left: 89, top: 63 },
        ];
  return (
    <div
      role="group"
      aria-label={`${cloth.kind} ${cloth.name}, condensed to a quarter cell with ${dots.length} ${cloth.kind === "cloth" ? "thread" : "cloth"}${dots.length === 1 ? "" : "s"} inside`}
      title={`${cloth.name} — quarter cell folder. Tap the loom or its name to talk to it; the ∨ tab expands its title and icons, long-press the name to move or resize.`}
      className="relative h-full w-full"
    >
      {shown.map((dot, i) => {
        const pos = dotPos[i] ?? { left: 11, top: 52 };
        const { left, top } = pos;
        const art = "thread" in dot ? nodeArt(dot.thread) : null;
        return (
          <button
            key={dot.key}
            type="button"
            data-no-longpress
            aria-label={dot.label}
            title={dot.label}
            className="absolute z-10 grid -translate-x-1/2 -translate-y-1/2 place-items-center overflow-hidden rounded-full bg-[var(--raised)] shadow"
            style={{
              minHeight: 0,
              minWidth: 0,
              width: 10,
              height: 10,
              left: `${left}%`,
              top: `${top}%`,
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              if ("thread" in dot) hub.openChat(dot.thread.id);
              else onSelectCloth?.(dot.child.id);
            }}
          >
            {art?.iconImg ? (
              <img src={art.iconImg} alt="" loading="lazy" className="h-full w-full object-cover" />
            ) : "thread" in dot ? (
              <NodeGlyph node={dot.thread} size={7} />
            ) : (
              <span
                aria-hidden
                className="block h-[6px] w-[6px] rounded-full"
                style={{
                  background:
                    dot.child.kind === "tapestry"
                      ? "var(--teal)"
                      : "var(--accent)",
                }}
              />
            )}
          </button>
        );
      })}
      <span className="absolute left-1/2 top-[52%] z-20 -translate-x-1/2 -translate-y-1/2">
        <LoomIconButton
          clothId={cloth.id}
          active={Boolean(router)}
          size={20}
          onChip={onChip}
          label={`Talk to the ${cloth.name} folder — messages route automatically to its threads`}
        />
      </span>
      <ClothFolderChrome
        cloth={cloth}
        router={router}
        compact
        hideCornerLoom
        condensed
        onChip={onChip}
        onOpenDetail={
          onSelectCloth ? () => onSelectCloth(cloth.id) : undefined
        }
        onOpenFullscreen={
          onOpenFullscreen ? () => onOpenFullscreen(cloth.id) : undefined
        }
        onOpenSettings={
          onOpenSettings ? () => onOpenSettings(cloth.id) : undefined
        }
      />
    </div>
  );
}

// ------------------------------------------------- nested resize
//
// Nested miniatures resize in the same unit system as the chats
// grid (2026-12-30): 1 is one standard square tile, 0.5 a quarter
// cell. A cloth's contents grid is as many units wide as the
// cloth itself (halfCols half-columns), so a thread inside a
// border is the same square size as a thread outside it, and the
// border wraps its contents at that scale. Sizes persist per item
// (thread meta nestedW/nestedH, cloth nested_w/nested_h) and are
// separate from top-level tile sizes. Long-press a miniature's
// bottom-right corner and drag to resize in one gesture, or
// long-press the miniature (which also arms drag-to-file/nest)
// and then grab the handle that appears. The preview span is
// applied live, so siblings and the miniature's own contents
// reposition while dragging, not on release.

export interface NestedSize {
  w: number;
  /** Null only for cloths: height fits the contents. */
  h: number | null;
}

function clampNested(
  v: number | null | undefined,
  fallback: number,
): number {
  const n = typeof v === "number" && Number.isFinite(v) && v > 0 ? v : fallback;
  return Math.min(3, Math.max(0.5, Math.round(n * 2) / 2));
}

function threadNestedSize(thread: Node): NestedSize {
  return {
    w: clampNested(metaNum(thread, "nestedW") || null, 1),
    h: clampNested(metaNum(thread, "nestedH") || null, 1),
  };
}

function clothNestedSize(cloth: Cloth): NestedSize {
  return {
    // A cloth never resized nested is one tile wide (the empty
    // default), height fitting its contents; filing/nesting into
    // it grows the width server-side to wrap what it holds.
    w: clampNested(cloth.nestedW, 1),
    h: cloth.nestedH === null ? null : clampNested(cloth.nestedH, 1),
  };
}

/** Rendered height of a miniature h units tall. In grid view the
 *  span covers h*2 half-rows plus the gaps between them, so the
 *  miniature fills its span exactly instead of leaving the gaps
 *  as slack inside it. */
function miniHeight(h: number, resize: MiniResize, view: ViewMode): number {
  return view === "grid"
    ? h * resize.rowUnit * 2 + (h * 2 - 1) * resize.gap
    : h * resize.rowUnit * 2;
}

interface MiniResize {
  /** Stable key for this miniature within its contents list. */
  key: string;
  size: NestedSize;
  /** Half-columns in the parent contents grid (2 per tile unit):
   *  spans clamp to it and resize steps measure against it. */
  halfCols: number;
  /** This miniature is the actively held item. */
  arranging: boolean;
  /** Half-row height in px at this nesting level. */
  rowUnit: number;
  /** Grid gap in px (0: contents sit flush, no padding). */
  gap: number;
  /** Hold this miniature (border + its resize button). */
  onArrange: () => void;
  /** Let go of this miniature. */
  onRelease: () => void;
  onPreview: (size: NestedSize | null) => void;
  onCommit: (size: NestedSize) => void;
}

const MINI_CORNER = 38;

function startMiniResize(
  e: ReactPointerEvent,
  resize: MiniResize,
  opts: { immediate: boolean },
): void {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  const article =
    (e.currentTarget as HTMLElement).closest<HTMLElement>("[data-mini]") ??
    (e.currentTarget as HTMLElement);
  const rect = article.getBoundingClientRect();
  const container = article.closest<HTMLElement>("[data-nested-container]");
  const containerW =
    container?.clientWidth ?? rect.width * (resize.halfCols / 2 / resize.size.w);
  const halfColPx = Math.max(12, containerW / resize.halfCols);
  const startW = resize.size.w;
  const hWasAuto = resize.size.h === null;
  const startH = resize.size.h ?? clampNested(rect.height / (resize.rowUnit * 2), 1);
  const startX = e.clientX;
  const startY = e.clientY;
  const pointerId = e.pointerId;
  let activated = false;
  let last: NestedSize = { w: startW, h: resize.size.h };
  const blockScroll = (ev: TouchEvent) => ev.preventDefault();

  const activate = () => {
    if (activated) return;
    activated = true;
    if (timer !== null) window.clearTimeout(timer);
    resize.onArrange();
    announceTilePickedUp();
    document.addEventListener("touchmove", blockScroll, { passive: false });
    if (navigator.vibrate) navigator.vibrate(15);
  };
  const cleanup = () => {
    if (timer !== null) window.clearTimeout(timer);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    document.removeEventListener("touchmove", blockScroll);
  };
  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    const dx = ev.clientX - startX;
    const dy = ev.clientY - startY;
    if (!activated) {
      if (Math.hypot(dx, dy) > 12) cleanup();
      return;
    }
    ev.preventDefault();
    // First span change after ~35% of a half-column, then one
    // half-step per half-column — same feel as tile resize.
    const steps = (delta: number, cell: number) =>
      delta >= 0
        ? Math.floor((delta + cell * 0.65) / cell)
        : -Math.floor((-delta + cell * 0.65) / cell);
    const w = clampNested(startW + steps(dx, halfColPx) / 2, startW);
    const hSteps = steps(dy, resize.rowUnit);
    const h =
      hWasAuto && hSteps === 0
        ? null
        : clampNested(startH + hSteps / 2, startH);
    if (w !== last.w || h !== last.h) {
      last = { w, h };
      resize.onPreview(last);
    }
  };
  const onUp = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    const wasActivated = activated;
    cleanup();
    resize.onPreview(null);
    if (!wasActivated) return;
    // Swallow the click this release would otherwise fire.
    const swallow = (clickEv: Event) => {
      clickEv.preventDefault();
      clickEv.stopPropagation();
    };
    window.addEventListener("click", swallow, { capture: true, once: true });
    window.setTimeout(
      () => window.removeEventListener("click", swallow, { capture: true }),
      350,
    );
    if (last.w !== startW || last.h !== resize.size.h) resize.onCommit(last);
  };
  // pointercancel aborts the resize: preview clears, the
  // miniature keeps its starting size. Only pointerup commits.
  const onCancel = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    cleanup();
    resize.onPreview(null);
  };
  const timer = opts.immediate
    ? null
    : window.setTimeout(activate, 300);
  if (opts.immediate) activate();
  window.addEventListener("pointermove", onMove, { passive: false });
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
}

/** Size badge + drag-to-resize button for the held miniature
 *  only: the long-pressed item determines the button (its size
 *  scales with the item so a 0.5 miniature isn't covered).
 *  It renders only on the held item. There is no Done button
 *  — tapping elsewhere lets go. */
function MiniResizeChrome({
  label,
  resize,
  onResetHeight,
}: {
  label: string;
  resize: MiniResize;
  onResetHeight?: () => void;
}) {
  const { w, h } = resize.size;
  const handlePx = w < 1 || (h !== null && h < 1) ? 28 : w < 1.5 ? 34 : 40;
  return (
    <>
      {resize.arranging && (
        <span className="absolute bottom-1 left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-full bg-[var(--text)] py-0.5 pl-2 pr-1 text-[var(--bg)] shadow">
          <span aria-hidden className="font-mono2 text-[11px] font-bold">
            {w}×{h ?? "auto"}
          </span>
          {onResetHeight && h !== null && (
            <button
              type="button"
              data-no-longpress
              data-keep-held
              aria-label={`Reset ${label} height to fit its contents`}
              title="Height fits contents"
              className="rounded-full px-1 text-[10px] font-semibold underline"
              style={{ minHeight: 0 }}
              onClick={onResetHeight}
            >
              fit
            </button>
          )}
        </span>
      )}
      {resize.arranging && (
      <button
        type="button"
        data-no-longpress
        data-resize-handle
        aria-label={`Resize ${label}, currently ${w} wide by ${h === null ? "auto height" : h}. Drag to resize, or focus and use arrow keys.`}
        title="Drag to resize"
        className="absolute bottom-0 right-0 z-20 flex cursor-nwse-resize touch-none items-end justify-end rounded-br-[10px] rounded-tl-[10px] bg-[var(--accent)] p-1.5 text-[var(--on-accent)] shadow"
        style={{ minHeight: 0, width: handlePx, height: handlePx }}
        onFocus={resize.onArrange}
        onPointerDown={(e) => {
          e.stopPropagation();
          e.preventDefault();
          startMiniResize(e, resize, { immediate: true });
        }}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onKeyDown={(e) => {
          const article = (e.currentTarget as HTMLElement).closest<HTMLElement>(
            "[data-mini]",
          );
          const currentH =
            h ??
            clampNested(
              (article?.getBoundingClientRect().height ?? resize.rowUnit * 2) /
                (resize.rowUnit * 2),
              1,
            );
          const next: NestedSize | null =
            e.key === "ArrowRight"
              ? { w: clampNested(w + 0.5, w), h }
              : e.key === "ArrowLeft"
                ? { w: clampNested(w - 0.5, w), h }
                : e.key === "ArrowDown"
                  ? { w, h: clampNested(currentH + 0.5, currentH) }
                  : e.key === "ArrowUp"
                    ? { w, h: clampNested(currentH - 0.5, currentH) }
                    : null;
          if (!next) return;
          e.preventDefault();
          e.stopPropagation();
          if (next.w !== w || next.h !== h) resize.onCommit(next);
        }}
      >
        <Maximize2 size={handlePx < 34 ? 12 : 14} aria-hidden />
      </button>
      )}
    </>
  );
}

/** Pointer-down routing for a miniature. Threads are the
 *  base: long-press anywhere on the thread (its persistent
 *  buttons included — a tap still clicks them) to drag it
 *  (file/move out) and arm its resize button, and long-press
 *  its bottom-right corner to resize in one gesture.
 *  Cloths/tapestries keep title pickup: long-press the folder
 *  name or tab-panel title; presses elsewhere on the border
 *  just tap/scroll, and the corner resizes once held. Once
 *  held, dragging anywhere on either moves it. */
function miniPointerDown(
  _label: string,
  resize: MiniResize,
  longPressDrag: (e: ReactPointerEvent) => void,
  titleOnly = false,
) {
  return (e: ReactPointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if ((e.target as HTMLElement).closest("[data-no-longpress]")) return;
    const onTitle = Boolean(
      (e.target as HTMLElement).closest("[data-tile-title]"),
    );
    if (titleOnly && !resize.arranging && !onTitle) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const inCorner =
      e.clientX >= rect.right - MINI_CORNER &&
      e.clientY >= rect.bottom - MINI_CORNER;
    // Corner long-press resizes, except on a thread's
    // persistent buttons — long-pressing those drags it.
    const onTileButton = Boolean(
      (e.target as HTMLElement).closest("[data-tile-button]"),
    );
    if (
      inCorner &&
      !onTitle &&
      !onTileButton &&
      (resize.arranging || !titleOnly)
    ) {
      e.stopPropagation();
      startMiniResize(e, resize, { immediate: false });
      return;
    }
    longPressDrag(e);
  };
}

function MiniThread({
  thread,
  level,
  insideName,
  handlers,
  resize,
  view = "list",
}: {
  thread: Node;
  level: number;
  insideName: string;
  handlers: NestedHandlers;
  resize: MiniResize;
  view?: ViewMode;
}) {
  const hub = useHub();
  // While dragging out, the miniature ghosts in place (its slot
  // stays, so the parent doesn't reflow under the finger) and
  // the clone follows the finger instead.
  const [dragging, setDragging] = useState(false);
  const startDrag = useThreadFileDrag(thread, handlers.onChip, {
    onActive: () => setDragging(true),
    // A drag that moved lets go on drop; a still long-press
    // stays held for the resize button.
    onEnd: (wasActive) => {
      setDragging(false);
      if (wasActive) resize.onRelease();
    },
  });
  const longPress = useLongPressDrag(startDrag, resize.onArrange);
  const title = nodeDisplayTitle(thread);
  const recipients = recipientsOfNode(thread).join(", ");
  const { w, h } = resize.size;
  const height = miniHeight(h ?? 1, resize, view);
  const tiny = w < 1 || (h ?? 1) < 1;
  // Threads are the base, nested or not: no ∨ tab (that's for
  // the cloth/tapestry border around them) — title, buttons
  // and an icon persistently on the face at every size,
  // scaling down instead of hiding, and long-press anywhere
  // on the thread drags/resizes it.
  const shows = tileShows(thread, w, h ?? 1);
  const art = nodeArt(thread);
  const shortRow = view === "list" || ((h ?? 1) < 1 && w >= 1);
  // Quarter-cell miniature: buttons spread across the full
  // width at the largest hit target the cell allows (three
  // buttons incl. remove-from-cloth included), icon/title
  // shrunk above — persistent, tappable, never overlapping.
  const quarter = view === "grid" && w < 1 && (h ?? 1) < 1;
  // Quarter cell carries the two persistent thread buttons
  // (details + ⋯) at 26px; the remove-from-cloth ✕ is dropped
  // at this size only (drag out, or ⋯ edit, still ungroups) so
  // no hit target shrinks below tappable.
  const btnCount = handlers.onUngroupThread && !quarter ? 3 : 2;
  const btnPx = view === "list" ? 24 : quarter ? 26 : tiny ? 18 : 22;
  const iconPx = shortRow ? 26 : quarter ? 14 : tiny ? 18 : 30;
  const showMeta =
    !tiny &&
    (view === "list" ? w >= 1 : w >= 1.5 && (h ?? 1) >= 1.5);
  const label = (
    <span
      title="Long-press anywhere on the thread to move or resize"
      className={`font-display flex max-w-full items-center gap-0.5 px-0.5 font-semibold leading-tight text-[var(--text)] ${
        shortRow ? "justify-start text-left" : "justify-center text-center"
      }`}
      style={{
        fontSize: Math.max(10, miniTitleSize(level) - (tiny ? 3 : 1.5)),
      }}
    >
      <span className={tiny && !shortRow ? "truncate" : "line-clamp-2"}>
        {title}
      </span>
      {thread.pinned ? <span aria-hidden>📌</span> : null}
    </span>
  );
  const iconEl = art.iconImg ? (
    <img
      src={art.iconImg}
      alt=""
      loading="lazy"
      className="shrink-0 rounded-[10px] object-cover shadow"
      style={{ width: iconPx, height: iconPx }}
    />
  ) : (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-[10px] bg-[var(--surface)] shadow"
      style={{ width: iconPx, height: iconPx }}
    >
      <NodeGlyph node={thread} size={Math.round(iconPx * 0.56)} />
    </span>
  );
  const iconBtn =
    "grid shrink-0 place-items-center rounded-full bg-[var(--surface)] text-[var(--text)] shadow-sm";
  return (
    <article
      data-mini
      data-mini-key={resize.key}
      {...(resize.arranging ? { "data-held": true } : {})}
      className={`tile-press relative rounded-[10px] bg-[var(--raised)] ${
        resize.arranging ? "z-10 outline-2 outline-[var(--accent)] [outline-offset:-2px]" : ""
      } ${dragging ? "opacity-35 saturate-50" : ""}`}
      style={{
        padding: 0,
        ...(view === "grid"
          ? {
              gridColumn: `span ${Math.min(resize.halfCols, Math.round(w * 2))}`,
              gridRow: `span ${Math.round((h ?? 1) * 2)}`,
              height,
            }
          : {
              width: `${Math.min(1, w) * 100}%`,
              alignSelf: "flex-start" as const,
              minHeight: height,
            }),
      }}
      title={`${title} (inside ${insideName}) — long-press anywhere on it to drag it onto another cloth or outside to move it out, or its corner to resize (${w} wide)`}
      onPointerDown={miniPointerDown(`thread ${title}`, resize, longPress)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <button
        type="button"
        aria-label={`Open thread ${title} (inside ${insideName})`}
        className={`relative flex h-full w-full min-w-0 items-center justify-center overflow-hidden rounded-[10px] ${
          shortRow
            ? "flex-row gap-2 px-1.5 py-1 text-left"
            : quarter
              ? "flex-col justify-start gap-0 px-0.5 pt-0.5 text-center"
              : "flex-col gap-0.5 px-1 pt-1 text-center"
        }`}
        style={{
          minHeight: 0,
          ...(shortRow
            ? { paddingRight: btnCount * (btnPx + 4) + 8 }
            : { paddingBottom: btnPx + (quarter ? 4 : 6) }),
        }}
        onClick={() => hub.openChat(thread.id)}
      >
        {shows.thumb && art.thumb ? (
          <>
            <img
              src={art.thumb}
              alt=""
              loading="lazy"
              className="absolute inset-0 h-full w-full object-cover object-center"
            />
            <span className="absolute left-1 top-1">{iconEl}</span>
            <span
              title="Long-press anywhere on the thread to move or resize"
              className="font-display absolute left-1/2 flex -translate-x-1/2 items-center gap-0.5 truncate rounded-full bg-black/45 px-1.5 py-px font-semibold leading-tight text-white backdrop-blur"
              style={{
                fontSize: Math.max(10, miniTitleSize(level) - 2),
                bottom: shortRow ? 4 : btnPx + (quarter ? 5 : 8),
                maxWidth: shortRow
                  ? `calc(100% - ${btnCount * (btnPx + 4) + 16}px)`
                  : "calc(100% - 0.5rem)",
              }}
            >
              <span className="truncate">{title}</span>
              {thread.pinned ? <span aria-hidden>📌</span> : null}
            </span>
          </>
        ) : (
          <>
            {iconEl}
            <span className={shortRow ? "min-w-0 flex-1" : "max-w-full"}>
              {label}
              {showMeta && (
                <span
                  className={`mt-0.5 block text-[11px] leading-tight text-[var(--dim)] ${
                    shortRow ? "truncate text-left" : "text-center"
                  }`}
                >
                  inside {insideName} · {recipients}
                  {thread.archived ? " · archived" : ""}
                  {!shortRow && thread.body.trim() && (
                    <span className="mt-0.5 line-clamp-2 block">
                      {thread.body.trim()}
                    </span>
                  )}
                </span>
              )}
            </span>
          </>
        )}
      </button>
      <span
        className={
          shortRow
            ? "absolute right-1 top-1/2 z-10 flex -translate-y-1/2 items-center gap-1"
            : quarter
              ? "absolute bottom-0.5 left-0.5 right-0.5 z-10 flex items-center justify-between gap-0.5"
              : "absolute bottom-1 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1"
        }
      >
        <button
          type="button"
          data-tile-button
          aria-label={`Details for thread ${title} (inside ${insideName})`}
          title={`Details for ${title}`}
          className={iconBtn}
          style={{ minHeight: 0, minWidth: 0, width: btnPx, height: btnPx }}
          onClick={() => hub.openNode(thread)}
        >
          <Info size={Math.round(btnPx * 0.52)} aria-hidden />
        </button>
        <button
          type="button"
          data-tile-button
          aria-label={`Rename or edit thread ${title} (inside ${insideName})`}
          title={`Rename or edit ${title}`}
          className={iconBtn}
          style={{ minHeight: 0, minWidth: 0, width: btnPx, height: btnPx }}
          onClick={() => hub.editNode(thread)}
        >
          <MoreHorizontal size={Math.round(btnPx * 0.58)} aria-hidden />
        </button>
        {handlers.onUngroupThread && !quarter && (
          <button
            type="button"
            data-tile-button
            aria-label={`Remove ${title} from ${insideName}`}
            title={`Remove from ${insideName}`}
            className={iconBtn}
            style={{ minHeight: 0, minWidth: 0, width: btnPx, height: btnPx }}
            onClick={() => handlers.onUngroupThread?.(thread)}
          >
            <X size={Math.round(btnPx * 0.52)} aria-hidden />
          </button>
        )}
      </span>
      <MiniResizeChrome label={`thread ${title}`} resize={resize} />
    </article>
  );
}

function MiniCloth({
  cloth,
  level,
  visited,
  handlers,
  resize,
  expandAll = false,
  view = "list",
}: {
  cloth: Cloth;
  level: number;
  visited: Set<number>;
  handlers: NestedHandlers;
  resize: MiniResize;
  expandAll?: boolean;
  view?: ViewMode;
}) {
  const hub = useHub();
  const [dragging, setDragging] = useState(false);
  const startNestDrag = useNestDrag(cloth, handlers.onChip, {
    onActive: () => setDragging(true),
    onEnd: (wasActive) => {
      setDragging(false);
      if (wasActive) resize.onRelease();
    },
  });
  const longPress = useLongPressDrag(startNestDrag, resize.onArrange);
  const { nestedThreads, children } = clothCounts(hub.state, cloth);
  const router = routerForCloth(hub.state, cloth.id);
  const seen = visited.has(cloth.id);
  const { w, h } = resize.size;
  // Quarter-cell condensed form: border, centred loom, dots.
  const condensed = view === "grid" && w <= 0.5 && h !== null && h <= 0.5;
  return (
    <article
      data-mini
      data-mini-key={resize.key}
      {...(resize.arranging ? { "data-held": true } : {})}
      data-cloth-drop-id={cloth.id}
      data-cloth-kind={cloth.kind}
      className={`tile-press relative flex flex-col rounded-[12px] ${
        resize.arranging ? "z-10 outline-2 outline-[var(--accent)] [outline-offset:-2px]" : ""
      } ${dragging ? "opacity-35 saturate-50" : ""}`}
      style={{
        // Just a rounded border around its contents (a tapestry
        // a further, double border): no fill, no header row,
        // minimal padding. Loom on the top-left corner, ∨ tab
        // top centre, folder name labelling the bottom.
        padding: 3,
        borderRadius: 12,
        ...clothBorderStyle(cloth.kind),
        ...(view === "grid"
          ? {
              gridColumn: `span ${Math.min(resize.halfCols, Math.round(w * 2))}`,
              gridRow: `span ${h === null ? 1 : Math.round(h * 2)}`,
              ...(h === null ? {} : { height: miniHeight(h, resize, view) }),
            }
          : {
              width: `${Math.min(1, w) * 100}%`,
              alignSelf: "flex-start" as const,
              ...(h === null ? {} : { height: miniHeight(h, resize, view) }),
            }),
      }}
      title={`${cloth.kind} folder · ${cloth.name} · ${nestedThreads} thread${nestedThreads === 1 ? "" : "s"}${children.length > 0 ? ` · ${children.length} nested` : ""}. Talk to it and messages route automatically; long-press its title to drag it onto a ${cloth.kind === "tapestry" ? "tapestry" : "cloth or tapestry"} to nest it, outside to move it out, or to resize (${w} wide${condensed ? ", quarter cell" : ""})`}
      onPointerDown={miniPointerDown(`${cloth.kind} ${cloth.name}`, resize, longPress, true)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {condensed ? (
        <div className="min-h-0 flex-1">
          <CondensedCloth
            cloth={cloth}
            onChip={handlers.onChip}
            onSelectCloth={handlers.onSelectCloth}
            onOpenSettings={handlers.onOpenSettings}
            onOpenFullscreen={handlers.onOpenFullscreen}
          />
        </div>
      ) : (
        <>
          {!seen && level < 5 ? (
            <div
              className={h === null ? "overflow-hidden" : "min-h-0 flex-1 overflow-y-auto"}
              style={{ paddingBottom: 20 }}
            >
              <NestedContents
                cloth={cloth}
                level={level + 1}
                visited={new Set([...visited, cloth.id])}
                handlers={handlers}
                expandAll={expandAll || cloth.kind === "tapestry"}
                view={view}
                halfCols={Math.min(6, Math.max(2, Math.round(w * 2)))}
              />
            </div>
          ) : (
            <button
              type="button"
              aria-label={`Open ${cloth.kind} ${cloth.name} to see deeper nesting`}
              className="flex min-h-0 flex-1 items-center justify-center text-center text-[var(--dim)] underline"
              style={{ minHeight: 0, fontSize: Math.max(9, miniTitleSize(level) - 2) }}
              onClick={() => handlers.onSelectCloth(cloth.id)}
            >
              deeper nesting inside — open to see
            </button>
          )}
          <ClothFolderChrome
            cloth={cloth}
            router={router}
            compact
            loomSize={w < 1 ? 22 : 24}
            labelAt="bottom"
            onChip={handlers.onChip}
            onOpenDetail={() => handlers.onSelectCloth(cloth.id)}
            onOpenFullscreen={
              handlers.onOpenFullscreen
                ? () => handlers.onOpenFullscreen?.(cloth.id)
                : undefined
            }
            onOpenSettings={() => handlers.onOpenSettings(cloth.id)}
          />
        </>
      )}
      <MiniResizeChrome
        label={`${cloth.kind} ${cloth.name}`}
        resize={resize}
        onResetHeight={() => resize.onCommit({ w, h: null })}
      />
    </article>
  );
}

/** The contents of a cloth/tapestry as nested miniatures inside
 *  its border: its direct threads, then its nested
 *  cloths/tapestries (each a border of their own), minimal
 *  padding (3px gaps, slight rounded corners, cells bounce a
 *  little when resized or repositioned). Long lists cap with
 *  an in-place "+N more" so a big
 *  cloth stays a tile, not a page. Contents follow the chats
 *  view: a list in list view, a grid in grid view. The grid is
 *  as many units wide as the cloth itself (halfCols half-columns,
 *  dense flow; 3 units in detail/fullscreen): a standard
 *  miniature is 1 wide — the same square tile as a top-level
 *  thread — resizing down to a 0.5 quarter cell or up to the
 *  full width, everything repositioning live while a resize
 *  drags. In list view 1 is the full row, 0.5 half the row, and
 *  wider spans cap at full width. */
export function NestedContents({
  cloth,
  level,
  visited,
  handlers,
  expandAll = false,
  view = "list",
  halfCols = 6,
}: {
  cloth: Cloth;
  level: number;
  visited: Set<number>;
  handlers: NestedHandlers;
  /** Inside a tapestry every cloth and its threads display —
   *  no +N caps hiding them. */
  expandAll?: boolean;
  view?: ViewMode;
  /** Half-columns in the contents grid: 2 per tile unit of the
   *  cloth's own width, so contents keep top-level scale. */
  halfCols?: number;
}) {
  const showAll = expandAll || cloth.kind === "tapestry";
  const hub = useHub();
  const [showAllThreads, setShowAllThreads] = useState(false);
  const [showAllChildren, setShowAllChildren] = useState(false);
  const [preview, setPreview] = useState<{ key: string; size: NestedSize } | null>(
    null,
  );
  const [pending, setPending] = useState<Record<string, NestedSize>>({});
  const [arrangingKey, setArrangingKey] = useState<string | null>(null);
  const threads = clothThreads(hub.state, cloth.id);
  const children = hub.state.cloths.filter((c) => c.parentId === cloth.id);
  const threadCap = showAll ? Number.POSITIVE_INFINITY : level <= 1 ? 6 : 4;
  const childCap = showAll ? Number.POSITIVE_INFINITY : level <= 1 ? 3 : 2;
  const shownThreads = showAllThreads ? threads : threads.slice(0, threadCap);
  const shownChildren = showAllChildren ? children : children.slice(0, childCap);
  // Minimal padding: 3px gaps, no cell borders.
  const gap = 3;
  const instanceId = useId().replace(/[^a-zA-Z0-9]/g, "");
  // Height units match width units in grid view: half-row =
  // container width / halfCols, so a 1x1 miniature is exactly
  // square — a thread inside a border is the same square as a
  // thread outside it, and a 3x3 cloth inside a 3x3 tapestry
  // fills it. Capped at the top-level tile half-unit (66px,
  // shrinking per level) so wide detail/fullscreen containers
  // don't balloon miniatures, floored at the old fixed half-row
  // so tiny containers stay legible. List view keeps the fixed
  // unit: there 1 wide is the full row, so there is no width
  // unit to match.
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const [containerW, setContainerW] = useState(0);
  useLayoutEffect(() => {
    if (!containerEl) return;
    const update = () => {
      const w = containerEl.clientWidth;
      // Ignore scrollbar-width jitter so a appearing scrollbar
      // can't oscillate the row height.
      setContainerW((prev) => (Math.abs(prev - w) > 2 ? w : prev));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(containerEl);
    return () => ro.disconnect();
  }, [containerEl]);
  const fixedHalfRow = Math.max(20, 32 - level * 2);
  const rowUnit =
    view === "grid" && containerW > 0
      ? Math.min(
          Math.max(
            (containerW - gap * (halfCols - 1)) / halfCols,
            fixedHalfRow,
          ),
          Math.max(36, 66 - (level - 1) * 6),
        )
      : fixedHalfRow;
  const moreBtn = `w-full px-2 py-1 text-center font-medium text-[var(--dim)] ${
    view === "grid" ? "col-span-full" : ""
  }`;

  // Server size caught up: drop the optimistic override.
  useEffect(() => {
    setPending((prev) => {
      const next = { ...prev };
      let changed = false;
      const check = (key: string, stored: NestedSize) => {
        const p = next[key];
        if (p && p.w === stored.w && p.h === stored.h) {
          delete next[key];
          changed = true;
        }
      };
      for (const t of threads) check(`thread:${t.id}`, threadNestedSize(t));
      for (const c of children) check(`cloth:${c.id}`, clothNestedSize(c));
      return changed ? next : prev;
    });
    // threads/children are fresh arrays each render; their sizes
    // are what matters and pending only changes on commit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hub.state]);

  const sizeFor = (key: string, stored: NestedSize): NestedSize =>
    preview?.key === key ? preview.size : (pending[key] ?? stored);

  const commit = (
    key: string,
    size: NestedSize,
    save: (size: NestedSize) => Promise<unknown>,
  ) => {
    setPending((prev) => ({ ...prev, [key]: size }));
    window.setTimeout(() => {
      setPending((prev) => {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }, 10000);
    save(size)
      .then(() => hub.refresh())
      .catch((e: unknown) => {
        setPending((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
        hub.notice(e instanceof Error ? e.message : "Resize failed.");
      });
  };

  // One held item across every grid and miniature list: holding
  // elsewhere lets go here; tapping elsewhere or Escape lets go
  // here too — no Done module to end a mode.
  useEffect(() => {
    const onHeld = (e: Event) => {
      const key = (e as CustomEvent<string>).detail;
      if (typeof key === "string" && !key.startsWith(`${instanceId}:`)) {
        setArrangingKey(null);
      }
    };
    window.addEventListener(HELD_ITEM_EVENT, onHeld);
    return () => window.removeEventListener(HELD_ITEM_EVENT, onHeld);
  }, [instanceId]);

  useEffect(() => {
    if (arrangingKey === null) return;
    const heldEl = () =>
      containerEl?.querySelector<HTMLElement>(
        `[data-mini-key="${arrangingKey}"]`,
      ) ?? null;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      const held = heldEl();
      if (held && held.contains(target)) return;
      // A press on another miniature may hold/open it; the click
      // handler below lets go if it was just a tap.
      if (target.closest("[data-mini]")) return;
      setArrangingKey(null);
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const held = heldEl();
      if (held && held.contains(target)) {
        // Taps on the held item's resize/fit buttons keep hold;
        // any other tap on it (open, ⋯, loom) lets go.
        if (target.closest("[data-resize-handle],[data-keep-held]")) return;
        setArrangingKey(null);
        return;
      }
      setArrangingKey(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setArrangingKey(null);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [arrangingKey, containerEl]);

  const resizeFor = (
    key: string,
    stored: NestedSize,
    save: (size: NestedSize) => Promise<unknown>,
  ): MiniResize => ({
    key,
    // A miniature never renders wider/taller than its parent
    // border is wide: sizes set when the cloth was bigger (or
    // under the old full-row model) clamp to the border, so a
    // 1-tile cloth shows its thread square instead of the top
    // slice of a tall miniature. Resizing commits the clamped
    // size; the stored size itself is untouched until then.
    size: sizeFor(key, {
      w: Math.min(stored.w, halfCols / 2),
      h: stored.h === null ? null : Math.min(stored.h, halfCols / 2),
    }),
    halfCols,
    arranging: arrangingKey === key,
    rowUnit,
    gap,
    onArrange: () => {
      setArrangingKey(key);
      announceHeldItem(`${instanceId}:${key}`);
    },
    onRelease: () =>
      setArrangingKey((cur) => (cur === key ? null : cur)),
    onPreview: (size) =>
      setPreview(size === null ? null : { key, size }),
    onCommit: (size) => commit(key, size, save),
  });

  // Miniatures bounce a little when a resize/reposition moves
  // them or their siblings.
  const flipKey = [
    ...shownThreads.map((t) => {
      const size = sizeFor(`thread:${t.id}`, threadNestedSize(t));
      return `thread:${t.id}:${size.w}x${size.h ?? "auto"}`;
    }),
    ...shownChildren.map((c) => {
      const size = sizeFor(`cloth:${c.id}`, clothNestedSize(c));
      return `cloth:${c.id}:${size.w}x${size.h ?? "auto"}`;
    }),
  ].join(",");
  useFlipBounce(containerEl, flipKey, "[data-mini]", view, preview !== null);

  if (threads.length === 0 && children.length === 0) {
    return (
      <p
        className="flex h-full min-h-full items-center justify-center px-3 pb-2 pt-6 text-center text-[var(--dim)]"
        style={{ fontSize: Math.max(9.5, miniTitleSize(level) - 2) }}
      >
        <span className="min-w-0">
          {cloth.kind === "tapestry"
            ? "Empty tapestry — drag a cloth in and the border wraps it."
            : "Empty cloth — drag a thread in and the border wraps it."}
        </span>
      </p>
    );
  }
  return (
    <div
      ref={setContainerEl}
      data-nested-container
      className={
        view === "grid"
          ? "relative grid grid-flow-row-dense"
          : "relative flex flex-col"
      }
      style={{
        gap,
        ...(view === "grid"
          ? {
              gridTemplateColumns: `repeat(${halfCols}, minmax(0, 1fr))`,
              gridAutoRows: `minmax(${rowUnit}px, auto)`,
            }
          : {}),
      }}
    >
      {shownThreads.map((thread) => (
        <MiniThread
          key={thread.id}
          thread={thread}
          level={level}
          insideName={cloth.name}
          handlers={handlers}
          resize={resizeFor(
            `thread:${thread.id}`,
            threadNestedSize(thread),
            (size) =>
              api.setThreadNestedSize({
                id: thread.id,
                nestedW: size.w,
                nestedH: size.h ?? 1,
              }),
          )}
          view={view}
        />
      ))}
      {threads.length > threadCap && (
        <button
          type="button"
          aria-label={
            showAllThreads
              ? `Show fewer threads inside ${cloth.name}`
              : `Show ${threads.length - threadCap} more threads inside ${cloth.name}`
          }
          className={moreBtn}
          style={{ minHeight: 0, fontSize: Math.max(9.5, miniTitleSize(level) - 2) }}
          onClick={() => setShowAllThreads((v) => !v)}
        >
          {showAllThreads
            ? "Show fewer threads"
            : `+ ${threads.length - threadCap} more thread${threads.length - threadCap === 1 ? "" : "s"} inside`}
        </button>
      )}
      {shownChildren.map((child) => (
        <MiniCloth
          key={child.id}
          cloth={child}
          level={level}
          visited={visited}
          handlers={handlers}
          resize={resizeFor(
            `cloth:${child.id}`,
            // An empty nested cloth/tapestry is one square tile.
            clothIsEmpty(hub.state, child) && child.nestedH === null
              ? { ...clothNestedSize(child), h: 1 }
              : clothNestedSize(child),
            (size) =>
              api.updateCloth({
                id: child.id,
                nestedW: size.w,
                nestedH: size.h,
              }),
          )}
          expandAll={showAll}
          view={view}
        />
      ))}
      {children.length > childCap && (
        <button
          type="button"
          aria-label={
            showAllChildren
              ? `Show fewer nested groups inside ${cloth.name}`
              : `Show ${children.length - childCap} more nested groups inside ${cloth.name}`
          }
          className={moreBtn}
          style={{ minHeight: 0, fontSize: Math.max(9.5, miniTitleSize(level) - 2) }}
          onClick={() => setShowAllChildren((v) => !v)}
        >
          {showAllChildren
            ? "Show fewer nested groups"
            : `+ ${children.length - childCap} more nested inside`}
        </button>
      )}
    </div>
  );
}

// ------------------------------------------------------------- cloth tile

export function ClothTile({
  cloth,
  depth,
  parentName,
  view,
  tileW = 1,
  tileH = 1,
  selected,
  onSelect,
  onSelectCloth,
  onOpenSettings,
  onOpenFullscreen,
  onChip,
}: {
  cloth: Cloth;
  depth: number;
  parentName: string;
  view: ViewMode;
  /** Current grid span, so a quarter cell (0.5x0.5) renders the
   *  condensed loom-and-dots form and the contents grid is as
   *  wide as the border itself. */
  tileW?: number;
  tileH?: number;
  selected: boolean;
  onSelect: () => void;
  onSelectCloth: (id: number) => void;
  onOpenSettings: (id: number) => void;
  onOpenFullscreen: (id: number) => void;
  onChip: (chip: DragChip | null) => void;
}) {
  const hub = useHub();
  const { direct, nestedThreads, children } = clothCounts(hub.state, cloth);
  const router = routerForCloth(hub.state, cloth.id);
  const condensed = view === "grid" && tileW <= 0.5 && tileH <= 0.5;

  const counts =
    cloth.kind === "cloth"
      ? `${direct.length} thread${direct.length === 1 ? "" : "s"} here${nestedThreads !== direct.length ? ` · ${nestedThreads} incl. nested` : ""}`
      : `${nestedThreads} thread${nestedThreads === 1 ? "" : "s"} in its cloths`;

  return (
    <article
      data-cloth-drop-id={cloth.id}
      data-cloth-kind={cloth.kind}
      className="relative flex h-full items-stretch rounded-[12px]"
      style={{
        // Just a rounded border around its contents — a
        // tapestry a further, double border around cloths. A
        // folder you can talk to: no fill, no header row,
        // minimal padding, loom on the top-left corner, ∨ tab
        // top centre, name labelling the bottom. Selection
        // strengthens the border.
        padding: 3,
        borderRadius: 12,
        ...clothBorderStyle(cloth.kind, selected),
      }}
      title={`${cloth.kind} folder · ${cloth.name}${parentName ? ` · in ${parentName}` : ""}${depth > 0 ? ` · nested ${depth} deep` : ""} · ${counts}${children.length > 0 ? ` · ${children.length} nested` : ""}. Talk to it and messages route automatically; long-press its title to move or resize.`}
    >
      {condensed ? (
        <div className="min-h-0 min-w-0 flex-1">
          <CondensedCloth
            cloth={cloth}
            onChip={onChip}
            onSelectCloth={onSelectCloth}
            onOpenSettings={onOpenSettings}
            onOpenFullscreen={onOpenFullscreen}
          />
        </div>
      ) : (
        <>
          {/* Its contents inside the border, minimal padding.
              The contents grid is as wide as the cloth, so a
              thread inside is the same square tile as outside. */}
          <div
            className={
              view === "grid"
                ? "min-h-0 min-w-0 flex-1 overflow-y-auto"
                : "min-w-0 flex-1"
            }
            style={{ paddingBottom: 22 }}
          >
            <NestedContents
              cloth={cloth}
              level={1}
              visited={new Set([cloth.id])}
              handlers={{ onSelectCloth, onOpenSettings, onOpenFullscreen, onChip }}
              view={view}
              halfCols={Math.min(6, Math.max(2, Math.round(tileW * 2)))}
            />
          </div>
          <ClothFolderChrome
            cloth={cloth}
            router={router}
            loomSize={view === "grid" ? 28 : 30}
            detailOpen={selected}
            labelAt="bottom"
            onChip={onChip}
            onOpenDetail={onSelect}
            onOpenFullscreen={() => onOpenFullscreen(cloth.id)}
            onOpenSettings={() => onOpenSettings(cloth.id)}
          />
        </>
      )}
    </article>
  );
}

// ----------------------------------------------------------- cloth detail

/** Rename/edit sheet for a cloth or tapestry — what every ⋯ on a
 *  cloth tile, miniature or detail panel opens. A sheet, not a
 *  panel below the grid: the old below-grid settings read as
 *  "the ⋯ does nothing" when the detail was off-screen. */
export function ClothSettingsSheet({
  cloth,
  onClose,
  onDeleted,
}: {
  cloth: Cloth;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const hub = useHub();
  const { direct, nestedThreads, children, nestedIds } = clothCounts(
    hub.state,
    cloth,
  );
  const router = routerForCloth(hub.state, cloth.id);
  const [rename, setRename] = useState(cloth.name);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fail = (e: unknown) =>
    setError(e instanceof Error ? e.message : "That didn't work.");
  const update = useMutation({
    mutationFn: (args: {
      name?: string;
      parentId?: number | null;
      threadDots?: boolean;
    }) =>
      api.updateCloth({ id: cloth.id, ...args }),
    onSuccess: (_r, args) => {
      hub.refresh();
      if (args.name) {
        hub.notice(`Renamed to “${args.name}”.`);
        onClose();
      }
    },
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: () => api.deleteCloth({ id: cloth.id }),
    onSuccess: (r) => {
      hub.notice(
        `${cloth.name} unpicked — ${r.movedChildren} nested group${r.movedChildren === 1 ? "" : "s"} moved up, ${r.ungroupedThreads} thread${r.ungroupedThreads === 1 ? "" : "s"} ungrouped${r.orphanedRouters > 0 ? ", its folder conversation kept unscoped" : ""}. Nothing deleted.`,
      );
      onDeleted?.();
      onClose();
      hub.refresh();
    },
    onError: fail,
  });
  const moveOptions = hub.state.cloths.filter(
    (c) =>
      c.id !== cloth.id &&
      !nestedIds.has(c.id) &&
      (cloth.kind === "cloth" || c.kind === "tapestry"),
  );
  const parent = hub.state.cloths.find((c) => c.id === cloth.parentId);

  return (
    <Sheet
      title={`Rename or edit ${cloth.kind}: ${cloth.name}`}
      onClose={onClose}
    >
      <div className="flex flex-col gap-4">
        <p className="text-sm text-[var(--dim)]">
          <span aria-hidden>{cloth.kind === "tapestry" ? "🖼️ " : "🧵 "}</span>
          {cloth.kind}
          {parent ? ` · inside ${parent.name}` : " · top level"} ·{" "}
          {nestedThreads} thread{nestedThreads === 1 ? "" : "s"}
          {cloth.kind === "cloth" && nestedThreads !== direct.length
            ? ` (${direct.length} directly here)`
            : ""}
          {children.length > 0
            ? ` · ${children.length} nested inside`
            : ""}
          {router ? " · 🧶 talkable folder" : " · talk to make its loom"}
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!rename.trim()) {
              setError("Give it a name first — or tap the dice for a silly one.");
              return;
            }
            if (rename.trim() === cloth.name) {
              onClose();
              return;
            }
            update.mutate({ name: rename.trim() });
          }}
        >
          <label htmlFor={`cloth-name-${cloth.id}`} className={labelCls}>
            Name
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              {...FIELDS.updateCloth.name}
              id={`cloth-name-${cloth.id}`}
              aria-label={`Name for ${cloth.name}`}
              value={rename}
              autoFocus
              onChange={(e) => setRename(e.target.value)}
              className={`${inputCls} min-w-0 flex-1`}
            />
            <button
              type="button"
              aria-label="Generate a funny name for this group"
              title="Funny name, please"
              className="rounded-full border border-[var(--border)] p-2.5 text-[var(--text)]"
              onClick={() => setRename(funnyClothName(cloth.kind))}
            >
              <Shuffle size={15} aria-hidden />
            </button>
            <button
              type="submit"
              aria-label={`Save name for ${cloth.name}`}
              className={primaryBtn}
              disabled={update.isPending || !rename.trim()}
            >
              {update.isPending ? "Saving…" : "Save name"}
            </button>
          </div>
        </form>
        <div>
          <label htmlFor={`cloth-parent-${cloth.id}`} className={labelCls}>
            Nested inside
          </label>
          <select
            id={`cloth-parent-${cloth.id}`}
            aria-label={`Move ${cloth.name} inside…`}
            value={cloth.parentId ?? ""}
            onChange={(e) =>
              update.mutate({
                parentId: e.target.value ? Number(e.target.value) : null,
              })
            }
            className={inputCls}
          >
            <option value="">Top level</option>
            {moveOptions.map((c) => (
              <option key={c.id} value={c.id}>
                inside {c.name} ({c.kind})
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-[var(--dim)]">
            Or long-press it and drag it onto another{" "}
            {cloth.kind === "tapestry" ? "tapestry" : "cloth or tapestry"}.
            Its threads and nested groups move with it, shrinking a step
            per level.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <LoomIconButton
            clothId={cloth.id}
            active={Boolean(router)}
            size={38}
            onChip={() => {}}
            onBeforeOpen={onClose}
            label={
              router
                ? `Talk to the ${cloth.name} folder — messages route automatically`
                : `Talk to the ${cloth.name} folder — messages route automatically`
            }
          />
          <span className="text-sm text-[var(--dim)]">
            Talk to this folder — routes automatically
          </span>
          {confirmDelete ? (
            <>
              <button
                type="button"
                aria-label={`Confirm unpicking ${cloth.name}`}
                className="rounded-full px-3 py-1.5 text-sm font-semibold text-white"
                style={{ background: "var(--danger)" }}
                disabled={remove.isPending}
                onClick={() => remove.mutate()}
              >
                {remove.isPending ? "Unpicking…" : "Unpick it"}
              </button>
              <button
                type="button"
                aria-label="Keep this group"
                className={ghostBtn}
                onClick={() => setConfirmDelete(false)}
              >
                Keep
              </button>
            </>
          ) : (
            <button
              type="button"
              aria-label={`Delete ${cloth.kind} ${cloth.name} (threads survive)`}
              className="flex items-center gap-1 rounded-full border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--dim)]"
              onClick={() => setConfirmDelete(true)}
            >
              <Scissors size={13} aria-hidden /> Unpick
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={Boolean(cloth.threadDots)}
            aria-label={`${cloth.threadDots ? "Hide" : "Show"} thread dots around the loom when ${cloth.name} is shrunk to a quarter cell`}
            className={`${ghostBtn} inline-flex items-center gap-1.5`}
            disabled={update.isPending}
            onClick={() => update.mutate({ threadDots: !cloth.threadDots })}
          >
            <CircleDot
              size={14}
              aria-hidden
              className={cloth.threadDots ? "text-[var(--accent)]" : "opacity-40"}
            />
            Thread dots {cloth.threadDots ? "on" : "off"}
          </button>
          <span className="min-w-0 flex-1 text-xs text-[var(--dim)]">
            Shrink this {cloth.kind} to a quarter cell (long-press its
            title, drag its resize button to 0.5×0.5) and it condenses to the loom
            centred, its name along the bottom
            {cloth.threadDots
              ? `, flanked by dots for the ${cloth.kind === "cloth" ? "threads" : "cloths"} inside`
              : ""}
            . Talk to the folder and messages route automatically
            to the right threads.
          </span>
        </div>
        <p className="text-xs text-[var(--dim)]">
          Unpicking deletes only the {cloth.kind}: nested groups move up,
          threads become ungrouped, its folder conversation survives unscoped.
        </p>
        {error && (
          <p role="alert" className="text-sm" style={{ color: "var(--danger)" }}>
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}

export function ClothDetailPanel({
  cloth,
  view,
  onClose,
  onSelectCloth,
  onOpenSettings,
  onOpenFullscreen,
  onChip,
}: {
  cloth: Cloth;
  view: ViewMode;
  onClose: () => void;
  onSelectCloth: (id: number) => void;
  onOpenSettings: (id: number) => void;
  onOpenFullscreen: (id: number) => void;
  onChip: (chip: DragChip | null) => void;
}) {
  const hub = useHub();
  const { direct, nestedThreads, children } = clothCounts(hub.state, cloth);
  const router = routerForCloth(hub.state, cloth.id);
  const routerTier = router ? loomTierOf(router) : null;
  const [error, setError] = useState("");
  const [addThreadId, setAddThreadId] = useState("");
  const fail = (e: unknown) =>
    setError(e instanceof Error ? e.message : "That didn't work.");
  const assign = useMutation({
    mutationFn: (args: { nodeId: number; clothId: number | null }) =>
      api.assignThreadCloth(args),
    onSuccess: () => hub.refresh(),
    onError: fail,
  });
  const candidates = hub.state.nodes.filter(
    (n) =>
      n.kind === "chat" &&
      !n.archived &&
      !isAgentCommunicaeChat(n) &&
      !isLoomNode(n) &&
      metaNum(n, "clothId") !== cloth.id,
  );

  return (
    <section
      aria-label={`${cloth.kind} ${cloth.name} detail`}
      data-cloth-detail-id={cloth.id}
      data-ungroup-drop
      className={`rounded-[var(--radius)] border bg-[var(--surface)] p-3 ${
        cloth.kind === "tapestry"
          ? "border-[var(--accent)]"
          : "border-[var(--border)]"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Layers size={16} style={{ color: "var(--teal)" }} aria-hidden />
        <h3 className="font-display min-w-0 flex-1 truncate text-base font-bold text-[var(--text)]">
          <span aria-hidden>{cloth.kind === "tapestry" ? "🖼️ " : "🧵 "}</span>
          {cloth.name}
        </h3>
        <span className="text-xs text-[var(--dim)]">
          {cloth.kind} · {nestedThreads} thread{nestedThreads === 1 ? "" : "s"}
          {cloth.kind === "cloth" && nestedThreads !== direct.length
            ? ` (${direct.length} here)`
            : ""}
          {children.length > 0 ? ` · ${children.length} nested` : ""}
        </span>
        <button
          type="button"
          aria-label={`Open ${cloth.kind} ${cloth.name} full screen`}
          title={`Open ${cloth.name} full screen`}
          className="rounded-full p-2 text-[var(--dim)]"
          style={{ minHeight: 0 }}
          onClick={() => onOpenFullscreen(cloth.id)}
        >
          <Maximize2 size={16} aria-hidden />
        </button>
        <button
          type="button"
          aria-label={`Rename or edit ${cloth.kind} ${cloth.name}`}
          title={`Rename or edit ${cloth.name}`}
          className="rounded-full p-2 text-[var(--dim)]"
          style={{ minHeight: 0 }}
          onClick={() => onOpenSettings(cloth.id)}
        >
          <MoreHorizontal size={18} aria-hidden />
        </button>
        <button
          type="button"
          aria-label={`Close ${cloth.kind} ${cloth.name} detail`}
          className="rounded-full p-2 text-[var(--dim)]"
          style={{ minHeight: 0 }}
          onClick={onClose}
        >
          <X size={16} aria-hidden />
        </button>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <LoomIconButton
          clothId={cloth.id}
          active={Boolean(router)}
          size={38}
          onChip={onChip}
          label={
            router
              ? `Talk to the ${cloth.name} folder — messages route automatically`
              : `Talk to the ${cloth.name} folder — messages route automatically`
          }
        />
        <span className="min-w-0 flex-1 text-xs text-[var(--dim)]">
          Talk to this folder and messages route automatically
          {cloth.kind === "tapestry"
            ? " across its cloths, directly or through a folder nested inside"
            : " to the right thread inside"}
          , receipted in the folder. 🧶 {loomTierLabel(routerTier ?? (cloth.kind === "tapestry" ? "superloom" : "loom"))}.
        </span>
      </div>

      {error && (
        <p role="alert" className="mt-1 text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {/* Contents as nested miniatures, same as inside the tile. */}
      <div className="mt-3">
        <NestedContents
          cloth={cloth}
          level={1}
          visited={new Set([cloth.id])}
          handlers={{
            onSelectCloth,
            onOpenSettings,
            onOpenFullscreen,
            onChip,
            onUngroupThread: (thread) =>
              assign.mutate({ nodeId: thread.id, clothId: null }),
          }}
          view={view}
        />
      </div>

      {cloth.kind === "cloth" && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select
            aria-label={`Thread to file into ${cloth.name}`}
            value={addThreadId}
            onChange={(e) => setAddThreadId(e.target.value)}
            className="max-w-[70vw] rounded-full border border-[var(--border)] bg-[var(--raised)] px-3 py-2 text-sm text-[var(--text)]"
          >
            <option value="">File a thread here…</option>
            {candidates.map((n) => (
              <option key={n.id} value={n.id}>
                {nodeDisplayTitle(n)}
                {metaNum(n, "clothId") ? " (moves from its cloth)" : ""}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-label={`File selected thread into ${cloth.name}`}
            className={ghostBtn}
            disabled={!addThreadId || assign.isPending}
            onClick={() => {
              assign.mutate({ nodeId: Number(addThreadId), clothId: cloth.id });
              setAddThreadId("");
            }}
          >
            File it
          </button>
        </div>
      )}
      {cloth.kind === "tapestry" && (
        <p className="mt-2 text-sm text-[var(--dim)]">
          Tapestries hold cloths — drag a cloth onto this tapestry to nest
          it here, and its superloom routes across all of them.
        </p>
      )}
    </section>
  );
}

/** Full-screen cloth/tapestry (2026-12-30): the expand icon on a
 *  cloth tile, miniature or detail panel opens this. A prominent
 *  tapestry icon heads it — 🖼️ for a tapestry or a cloth inside
 *  one (named), 🧵 for a root cloth. ◀ ▶ cycle the cloths in the
 *  tapestry (siblings under the same parent; a tapestry cycles
 *  through itself then its cloths; root cloths cycle each
 *  other), wrapping at both ends. The back icon returns to
 *  Threads. Contents show in full (no +N caps) as a list or a
 *  grid, following — and switching — the chats view. */
export function ClothFullscreen({
  cloth,
  view,
  onViewChange,
  onBack,
  onCycle,
  onOpenSettings,
  onChip,
}: {
  cloth: Cloth;
  view: ViewMode;
  onViewChange: (view: ViewMode) => void;
  onBack: () => void;
  onCycle: (id: number) => void;
  onOpenSettings: (id: number) => void;
  onChip: (chip: DragChip | null) => void;
}) {
  const hub = useHub();
  const { direct, nestedThreads, children } = clothCounts(hub.state, cloth);
  const router = routerForCloth(hub.state, cloth.id);
  const [error, setError] = useState("");
  const [addThreadId, setAddThreadId] = useState("");
  const assign = useMutation({
    mutationFn: (args: { nodeId: number; clothId: number | null }) =>
      api.assignThreadCloth(args),
    onSuccess: () => hub.refresh(),
    onError: (e) =>
      setError(e instanceof Error ? e.message : "That didn't work."),
  });
  const candidates = hub.state.nodes.filter(
    (n) =>
      n.kind === "chat" &&
      !n.archived &&
      !isAgentCommunicaeChat(n) &&
      !isLoomNode(n) &&
      metaNum(n, "clothId") !== cloth.id,
  );

  const parent =
    hub.state.cloths.find((c) => c.id === cloth.parentId) ?? null;
  const tapestry =
    cloth.kind === "tapestry"
      ? cloth
      : parent?.kind === "tapestry"
        ? parent
        : null;
  // The cycle group: cloths in the same tapestry (or cloth), a
  // tapestry then its cloths, else the root cloths/tapestries.
  const group = parent
    ? hub.state.cloths.filter((c) => c.parentId === parent.id)
    : cloth.kind === "tapestry" && children.length > 0
      ? [cloth, ...children]
      : hub.state.cloths.filter((c) => c.parentId === null);
  const groupLabel = parent
    ? `in ${parent.kind} ${parent.name}`
    : cloth.kind === "tapestry" && children.length > 0
      ? `in tapestry ${cloth.name}`
      : "top-level cloths & tapestries";
  const index = Math.max(
    0,
    group.findIndex((c) => c.id === cloth.id),
  );
  const prev = group[(index - 1 + group.length) % group.length];
  const next = group[(index + 1) % group.length];
  const canCycle = group.length > 1;

  const backRef = useRef(onBack);
  backRef.current = onBack;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") backRef.current();
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  const iconBtn =
    "flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] disabled:opacity-40";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${cloth.kind} ${cloth.name} full screen`}
      data-cloth-drop-id={cloth.id}
      data-cloth-kind={cloth.kind}
      data-ungroup-drop
      className="fixed inset-0 z-[35] overflow-y-auto bg-[var(--bg)]"
    >
      <div className="sticky top-0 z-10 flex items-center gap-2 bg-[var(--bg)]/95 px-3 pb-2 pt-safe backdrop-blur sm:px-5">
        <button
          type="button"
          autoFocus
          aria-label="Back to threads"
          title="Back to threads"
          className={iconBtn}
          onClick={onBack}
        >
          <ArrowLeft size={19} aria-hidden />
        </button>
        <button
          type="button"
          aria-label={
            canCycle && prev
              ? `Previous cloth ${groupLabel}: ${prev.name}`
              : `Previous cloth ${groupLabel} (only one)`
          }
          title={canCycle && prev ? `Previous: ${prev.name}` : "Previous cloth"}
          className={iconBtn}
          disabled={!canCycle || !prev}
          onClick={() => prev && onCycle(prev.id)}
        >
          <ChevronLeft size={20} aria-hidden />
        </button>
        <button
          type="button"
          aria-label={
            canCycle && next
              ? `Next cloth ${groupLabel}: ${next.name}`
              : `Next cloth ${groupLabel} (only one)`
          }
          title={canCycle && next ? `Next: ${next.name}` : "Next cloth"}
          className={iconBtn}
          disabled={!canCycle || !next}
          onClick={() => next && onCycle(next.id)}
        >
          <ChevronRight size={20} aria-hidden />
        </button>
        <span className="min-w-0 flex-1" />
        <ViewToggle view={view} onChange={onViewChange} label={cloth.name} />
        <LoomIconButton
          clothId={cloth.id}
          active={Boolean(router)}
          size={38}
          onChip={onChip}
          label={
            router
              ? `Talk to the ${cloth.name} folder — messages route automatically`
              : `Talk to the ${cloth.name} folder — messages route automatically`
          }
        />
        <button
          type="button"
          aria-label={`Rename or edit ${cloth.kind} ${cloth.name}`}
          title={`Rename or edit ${cloth.name}`}
          className={iconBtn}
          onClick={() => onOpenSettings(cloth.id)}
        >
          <MoreHorizontal size={18} aria-hidden />
        </button>
      </div>

      <div className="mx-auto w-full max-w-5xl px-3 pb-10 sm:px-5">
        <div className="flex items-center gap-3 pt-2">
          <span
            aria-hidden
            className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-full border-2 text-4xl ${
              tapestry
                ? "border-[var(--accent)] bg-[var(--accent)]/15"
                : "border-[var(--border)] bg-[var(--surface)]"
            }`}
          >
            {tapestry ? "🖼️" : "🧵"}
          </span>
          <div className="min-w-0">
            <h2 className="font-display break-words text-2xl font-bold leading-tight text-[var(--text)]">
              {cloth.name}
            </h2>
            <p className="text-sm text-[var(--dim)]">
              {cloth.kind} · {nestedThreads} thread
              {nestedThreads === 1 ? "" : "s"}
              {cloth.kind === "cloth" && nestedThreads !== direct.length
                ? ` (${direct.length} here)`
                : ""}
              {children.length > 0 ? ` · ${children.length} nested` : ""}
              {tapestry && tapestry.id !== cloth.id
                ? ` · in tapestry ${tapestry.name}`
                : parent
                  ? ` · in ${parent.kind} ${parent.name}`
                  : ""}
              {" · "}
              {index + 1} of {group.length}
              {parent ? "" : ` ${groupLabel}`}
            </p>
          </div>
        </div>

        {error && (
          <p role="alert" className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
            {error}
          </p>
        )}

        <div className="mt-4">
          <NestedContents
            cloth={cloth}
            level={1}
            visited={new Set([cloth.id])}
            handlers={{
              onSelectCloth: onCycle,
              onOpenSettings,
              onOpenFullscreen: onCycle,
              onChip,
              onUngroupThread: (thread) =>
                assign.mutate({ nodeId: thread.id, clothId: null }),
            }}
            expandAll
            view={view}
          />
        </div>

        {cloth.kind === "cloth" && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <select
              aria-label={`Thread to file into ${cloth.name}`}
              value={addThreadId}
              onChange={(e) => setAddThreadId(e.target.value)}
              className="max-w-[70vw] rounded-full border border-[var(--border)] bg-[var(--raised)] px-3 py-2 text-sm text-[var(--text)]"
            >
              <option value="">File a thread here…</option>
              {candidates.map((n) => (
                <option key={n.id} value={n.id}>
                  {nodeDisplayTitle(n)}
                  {metaNum(n, "clothId") ? " (moves from its cloth)" : ""}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label={`File selected thread into ${cloth.name}`}
              className={ghostBtn}
              disabled={!addThreadId || assign.isPending}
              onClick={() => {
                assign.mutate({ nodeId: Number(addThreadId), clothId: cloth.id });
                setAddThreadId("");
              }}
            >
              File it
            </button>
          </div>
        )}
        {cloth.kind === "tapestry" && (
          <p className="mt-4 text-sm text-[var(--dim)]">
            Tapestries hold cloths — drag a cloth onto this tapestry to
            nest it here, and its superloom routes across all of them.
            Use ◀ ▶ to cycle through its cloths.
          </p>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------- loom

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "about",
  "have", "what", "when", "your", "you", "are", "was", "will", "can",
  "please", "thanks", "just", "like", "get", "got", "make", "made",
]);

export interface LoomSuggestion {
  node: Node;
  score: number;
  reasons: string[];
  /** direct = weave into a thread; delegate = hand to a router below. */
  via: "direct" | "delegate";
}

/** Threads and delegate routers inside a router's scope. */
export function loomScopeTargets(
  state: State,
  source: Node,
): { threads: Node[]; delegates: Node[]; orphaned: boolean } {
  const tier = loomTierOf(source) ?? "omniloom";
  const scopeClothId = loomClothIdOf(source);
  if (tier !== "omniloom" && !scopeClothId) {
    return { threads: [], delegates: [], orphaned: true };
  }
  const scope =
    tier === "omniloom"
      ? null
      : descendantClothIds(state.cloths, scopeClothId);
  const threads = state.nodes.filter(
    (n) =>
      n.kind === "chat" &&
      !n.archived &&
      !isAgentCommunicaeChat(n) &&
      !isLoomNode(n) &&
      (scope === null || scope.has(metaNum(n, "clothId"))),
  );
  const delegates = state.nodes.filter((n) => {
    const t = loomTierOf(n);
    if (t === null || t === "omniloom" || n.id === source.id) return false;
    if (scope === null) return true;
    const cid = loomClothIdOf(n);
    return cid !== scopeClothId && scope.has(cid);
  });
  return { threads, delegates, orphaned: false };
}

export function loomSuggestions(
  state: State,
  text: string,
  source: Node,
): LoomSuggestion[] {
  const tokens = [
    ...new Set(
      text
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length > 2 && !STOPWORDS.has(t)),
    ),
  ];
  if (tokens.length === 0) return [];
  const clothName = new Map(state.cloths.map((c) => [c.id, c.name]));
  const { threads, delegates } = loomScopeTargets(state, source);
  const scored: LoomSuggestion[] = [];
  const directScores = new Map<number, number>();
  for (const node of threads) {
    let score = 0;
    const reasons: string[] = [];
    const title = nodeDisplayTitle(node).toLowerCase();
    const body = node.body.toLowerCase();
    const titleHits = tokens.filter((t) => title.includes(t));
    if (titleHits.length > 0) {
      score += titleHits.length * 3;
      reasons.push(`title matches “${titleHits.slice(0, 3).join(", ")}”`);
    }
    for (const recipient of recipientsOfNode(node)) {
      if (recipient !== GANG && text.toLowerCase().includes(recipient.toLowerCase())) {
        score += 5;
        reasons.push(`recipient ${recipient} named`);
      }
    }
    const cloth = clothName.get(metaNum(node, "clothId"));
    if (cloth && tokens.some((t) => cloth.toLowerCase().includes(t))) {
      score += 2;
      reasons.push(`cloth ${cloth}`);
    }
    const bodyHits = tokens.filter((t) => body.includes(t));
    if (bodyHits.length > 0) {
      score += Math.min(bodyHits.length, 3);
      reasons.push("notes match");
    }
    if (score > 0) {
      scored.push({ node, score, reasons, via: "direct" });
      directScores.set(node.id, score);
    }
  }
  // Delegation candidates: a router below this one, scored by the
  // best direct match inside its own scope (it may weave better
  // than this router can judge from here) plus its group's name.
  for (const router of delegates) {
    const cid = loomClothIdOf(router);
    const scope = descendantClothIds(state.cloths, cid);
    const best = threads
      .filter((n) => scope.has(metaNum(n, "clothId")))
      .reduce((max, n) => Math.max(max, directScores.get(n.id) ?? 0), 0);
    const name = clothName.get(cid) ?? nodeDisplayTitle(router);
    const nameHit = tokens.some((t) => name.toLowerCase().includes(t));
    const score = Math.round(best * 0.8) + (nameHit ? 3 : 0);
    if (score <= 0) continue;
    const reasons: string[] = [];
    if (nameHit) reasons.push(`group ${name} named`);
    if (best > 0) reasons.push(`best thread match ${best} inside ${name}`);
    reasons.push("delegates — that router picks the thread");
    scored.push({ node: router, score, reasons, via: "delegate" });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.node.id - b.node.id)
    .slice(0, 5);
}

export function LoomPanel({
  node: source,
  onWoven,
}: {
  node: Node;
  onWoven: () => void;
}) {
  const hub = useHub();
  const [text, setText] = useState("");
  const [pickedId, setPickedId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const tier = loomTierOf(source) ?? "omniloom";
  const scopeCloth = hub.state.cloths.find(
    (c) => c.id === loomClothIdOf(source),
  );
  const { threads, delegates, orphaned } = loomScopeTargets(hub.state, source);
  const suggestions = useMemo(
    () => loomSuggestions(hub.state, text, source),
    [hub.state, text, source],
  );
  const top = suggestions[0];
  const second = suggestions[1];
  const strong =
    !!top && top.score >= 6 && (!second || top.score >= second.score * 1.5);
  const targetId = pickedId ?? top?.node.id ?? null;
  const target = hub.state.nodes.find((n) => n.id === targetId);
  const targetIsRouter = target ? isLoomNode(target) : false;

  // One routing id per weave attempt (same text + target):
  // retrying after a failure reuses it, so the server can
  // never deliver the message twice. Editing the text or
  // picking another target mints a fresh attempt.
  const weaveAttemptRef = useRef<{ key: string; routingId: string } | null>(
    null,
  );
  const weave = useMutation({
    mutationFn: async () => {
      if (!target) throw new Error("Pick a thread or router to weave into first.");
      const mode: "suggested" | "manual" =
        top && target.id === top.node.id ? "suggested" : "manual";
      const key = `${source.id}:${target.id}:${text.trim()}`;
      if (weaveAttemptRef.current?.key !== key) {
        weaveAttemptRef.current = {
          key,
          routingId: `loom-manual-${crypto.randomUUID()}`,
        };
      }
      // Single server-validated operation: scope is checked
      // before delivery, delivery is exactly-once by
      // routingId, and the receipt lands in this folder.
      const routed = await api.routeLoomMessage({
        routingId: weaveAttemptRef.current.routingId,
        text: text.trim(),
        targetNodeId: target.id,
        loomNodeId: source.id,
        mode,
        score: top && target.id === top.node.id ? top.score : 0,
        reason:
          top && target.id === top.node.id ? top.reasons.join("; ") : "picked by hand",
      });
      if (!routed.ok) {
        throw new Error(routed.error ?? "Weaving failed — text kept.");
      }
      return {
        mode,
        title: nodeDisplayTitle(target),
        delegated: routed.delegated,
      };
    },
    onSuccess: (r) => {
      weaveAttemptRef.current = null;
      setText("");
      setPickedId(null);
      setError("");
      hub.notice(
        `${r.delegated ? "Delegated to" : "Woven into"} “${r.title}” (${r.mode}). Receipt is in ${nodeDisplayTitle(source)}.`,
      );
      onWoven();
    },
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Weaving failed — text kept."),
  });

  const scopeText =
    tier === "omniloom"
      ? "every thread, directly or through a folder inside"
      : scopeCloth
        ? `the threads in ${scopeCloth.kind === "tapestry" ? "the cloths nested in" : ""} “${scopeCloth.name}”${delegates.length > 0 ? ", or through a folder nested inside" : ""}`
        : "nothing — its folder was unpicked";

  return (
    <section
      aria-label={`${loomTierLabel(tier)} router`}
      className="rounded-[var(--radius)] border border-[var(--accent)] bg-[var(--surface)] p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span aria-hidden>📁</span>
        <h3 className="font-display text-base font-bold text-[var(--text)]">
          {scopeCloth
            ? `Talk to the ${scopeCloth.name} folder`
            : tier === "omniloom"
              ? "Talk to the Omniloom"
              : "Folder"}
        </h3>
        <span className="font-mono2 text-[11px] uppercase tracking-wide text-[var(--dim)]">
          🧶 {loomTierLabel(tier)} · routes automatically
        </span>
      </div>
      {tier === "omniloom" && (
        <div className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-sm text-[var(--text)]">
          <p className="font-display font-bold">🧶 Folders you can talk to</p>
          <p className="mt-1 text-[var(--dim)]">
            Every cloth and tapestry is a <strong>folder</strong>: talk
            to it and your message routes automatically to the right
            thread inside. A tapestry folder routes across its cloths,
            the <strong>Omniloom</strong> across everything. Looms
            never list as separate chats — the folder is the chat.
            Every route is receipted in the folder it came from.
          </p>
        </div>
      )}
      <p className="mt-1 text-xs text-[var(--dim)]">
        Just talk in the composer below — each message routes
        automatically among {scopeText}, and the receipt lands here
        naming where it went. If nothing fits, it says so here
        instead of forcing it into the wrong thread.
      </p>
      {orphaned ? (
        <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
          This folder was unpicked, so it has no scope to route
          within. Drag the 🧶 onto a cloth or tapestry in the chats
          list to talk to that folder instead; receipts here stay.
        </p>
      ) : threads.length === 0 && delegates.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">
          Nothing in scope yet — file threads into{" "}
          {scopeCloth ? `“${scopeCloth.name}”` : "a cloth"} (drag them
          onto it in the chats grid) and talking to this folder can
          route into them.
        </p>
      ) : (
        <details className="mt-2">
          <summary
            aria-label="Route a message by hand instead"
            className="cursor-pointer text-xs font-semibold text-[var(--dim)]"
          >
            Route by hand instead
          </summary>
          <label className="sr-only" htmlFor="loom-text">
            Message to weave into a thread
          </label>
          <textarea
            {...FIELDS.sendMessage.text}
            id="loom-text"
            aria-label="Message to weave into a thread"
            placeholder="Message for whichever thread it belongs in…"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setPickedId(null);
            }}
            rows={3}
            className={`${inputCls} mt-2 resize-y`}
          />
          {text.trim() && (
            <div className="mt-2">
              {suggestions.length === 0 ? (
                <p className="text-sm text-[var(--dim)]">
                  Nothing in scope matches that yet — pick a target by
                  hand below.
                </p>
              ) : (
                <ul className="flex flex-col gap-1" aria-label="Suggested targets">
                  {suggestions.map((s, i) => (
                    <li key={s.node.id}>
                      <button
                        type="button"
                        aria-label={`${s.via === "delegate" ? "Delegate to" : "Weave into"} ${nodeDisplayTitle(s.node)} (match ${s.score}: ${s.reasons.join("; ")})`}
                        aria-pressed={targetId === s.node.id}
                        className={`flex w-full flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-left ${
                          targetId === s.node.id
                            ? "border-[var(--accent)] bg-[var(--raised)]"
                            : "border-[var(--border)]"
                        }`}
                        onClick={() => setPickedId(s.node.id)}
                      >
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-[var(--text)]">
                          {s.via === "delegate" ? "🧶 " : ""}
                          {nodeDisplayTitle(s.node)}
                        </span>
                        <span className="font-mono2 shrink-0 text-xs text-[var(--accent)]">
                          {s.via === "delegate" ? "delegate · " : ""}
                          match {s.score}
                          {i === 0 && strong ? " · strong" : ""}
                        </span>
                        <span className="w-full text-xs text-[var(--dim)]">
                          {s.reasons.join(" · ")}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <select
                  aria-label="Target to weave into"
                  value={targetId ?? ""}
                  onChange={(e) =>
                    setPickedId(e.target.value ? Number(e.target.value) : null)
                  }
                  className="max-w-[70vw] rounded-full border border-[var(--border)] bg-[var(--raised)] px-3 py-2 text-sm text-[var(--text)]"
                >
                  <option value="">Pick a target…</option>
                  {delegates.length > 0 && (
                    <optgroup label="Delegate to a folder inside">
                      {delegates.map((n) => (
                        <option key={n.id} value={n.id}>
                          🧶 {nodeDisplayTitle(n)}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="Weave directly into a thread">
                    {threads.map((n) => (
                      <option key={n.id} value={n.id}>
                        {nodeDisplayTitle(n)}
                      </option>
                    ))}
                  </optgroup>
                </select>
                <button
                  type="button"
                  aria-label={
                    target
                      ? `${targetIsRouter ? "Delegate this message to" : "Weave this message into"} ${nodeDisplayTitle(target)}`
                      : "Weave this message"
                  }
                  className={primaryBtn}
                  disabled={!target || weave.isPending}
                  onClick={() => weave.mutate()}
                >
                  {weave.isPending
                    ? "Weaving…"
                    : target
                      ? `${targetIsRouter ? "Delegate to" : "Weave into"} ${nodeDisplayTitle(target)}`
                      : "Weave"}
                </button>
              </div>
            </div>
          )}
        </details>
      )}
      {error && (
        <p role="alert" className="mt-1 text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}
    </section>
  );
}
