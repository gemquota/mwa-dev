// Threading (2026-12-29, routers 2026-12-30): recipients on every
// thread, cloths & tapestries as entries in the chats list/grid
// alongside threads, and router chats — dragging the loom onto a
// cloth makes that cloth's Loom, onto a tapestry its Superloom,
// and the unscoped megarouter is the Omniloom. A superloom (or the
// Omniloom) may weave directly into a thread in its scope or
// delegate to a router below it, at its discretion: both kinds of
// target are suggested with reasons.
//
// Honesty rules, same as the rest of the hub: adding a recipient
// queues their joining thread-log for the agent to deliver — the UI
// says queued until delivery confirms in-thread. A router suggests
// a target with reasons; auto-weave only fires on a strong match
// and every weave/delegation is receipted in the router thread.

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Layers,
  Maximize2,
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
  ViewToggle,
  startTargetDrag,
  type DragChip,
  type ViewMode,
} from "./tiles";
import {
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
  nodeDisplayTitle,
  parseMeta,
  primaryBtn,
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
          ? `${r.title} made — write there and it suggests where each message belongs.`
          : `Opened ${r.title}.`,
      );
    },
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Couldn't open that router."),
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
function miniPad(level: number): number {
  return Math.max(4, 8 - level * 1.5);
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

/** Grip-drag a cloth/tapestry onto a valid new parent. */
function useNestDrag(
  cloth: Cloth,
  onChip: (chip: DragChip | null) => void,
  setDragging?: (v: boolean) => void,
) {
  const hub = useHub();
  const nestedIds = descendantClothIds(hub.state.cloths, cloth.id);
  const update = useMutation({
    mutationFn: (parentId: number) => api.updateCloth({ id: cloth.id, parentId }),
    onSuccess: () => hub.refresh(),
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Nesting failed."),
  });
  return (e: ReactPointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.stopPropagation();
    startTargetDrag({
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      label: `Nest “${cloth.name}” — drop on a ${cloth.kind === "tapestry" ? "tapestry" : "cloth or tapestry"}`,
      selector: "[data-cloth-drop-id]",
      isValid: (el) => {
        const targetId = Number(el.dataset.clothDropId);
        if (!Number.isFinite(targetId) || nestedIds.has(targetId)) return false;
        if (cloth.kind === "tapestry" && el.dataset.clothKind !== "tapestry") {
          return false;
        }
        return targetId !== cloth.parentId;
      },
      onDrop: (el) => {
        const parentId = Number(el.dataset.clothDropId);
        const parent = hub.state.cloths.find((c) => c.id === parentId);
        update.mutate(parentId, {
          onSuccess: () =>
            hub.notice(
              `“${cloth.name}” nested inside “${parent?.name ?? "its new parent"}”.`,
            ),
        });
      },
      onChip,
      onActive: () => setDragging?.(true),
      onEnd: () => setDragging?.(false),
    });
  };
}

/** Grip-drag a thread miniature onto another cloth to re-file it. */
function useThreadFileDrag(
  thread: Node,
  onChip: (chip: DragChip | null) => void,
) {
  const hub = useHub();
  const assign = useMutation({
    mutationFn: (clothId: number) =>
      api.assignThreadCloth({ nodeId: thread.id, clothId }),
    onSuccess: () => hub.refresh(),
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Filing failed."),
  });
  return (e: ReactPointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.stopPropagation();
    startTargetDrag({
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      label: `File “${nodeDisplayTitle(thread)}” — drop on a cloth`,
      selector: "[data-cloth-drop-id]",
      isValid: (el) =>
        el.dataset.clothKind === "cloth" &&
        Number(el.dataset.clothDropId) !== metaNum(thread, "clothId"),
      onDrop: (el) => {
        const clothId = Number(el.dataset.clothDropId);
        const target = hub.state.cloths.find((c) => c.id === clothId);
        assign.mutate(clothId, {
          onSuccess: () =>
            hub.notice(
              `“${nodeDisplayTitle(thread)}” filed into “${target?.name ?? "the cloth"}”.`,
            ),
        });
      },
      onChip,
    });
  };
}

/**
 * Long-press drag, matching the threads repositioning system:
 * press and hold a miniature (not its ⋯/🧶 buttons), then drag it
 * onto a cloth/tapestry. A quick tap still clicks through.
 */
function useLongPressDrag(
  start: (e: ReactPointerEvent) => void,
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
      // Long-press also arms resize: the handle appears on the
      // miniature, so releasing without dragging leaves it there
      // to grab (same arrange pattern as the tile grid).
      onLongPress?.();
      start(e);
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
      style={{ minHeight: 0, width: size, height: size, fontSize: size * 0.52 }}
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

// ------------------------------------------------- nested resize
//
// Nested miniatures resize in the same unit system as the chats
// grid (2026-12-30): the contents grid is 3 wide (6 half-columns),
// 1 is the standard width a miniature had before, and 0.5 — half
// as wide again — is the new floor. Sizes persist per item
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
    // A cloth never resized nested keeps its old full-row width:
    // 3 in the 3-wide grid, height fitting its contents.
    w: clampNested(cloth.nestedW, 3),
    h: cloth.nestedH === null ? null : clampNested(cloth.nestedH, 1),
  };
}

interface MiniResize {
  size: NestedSize;
  arranging: boolean;
  /** Half-row height in px at this nesting level. */
  rowUnit: number;
  onArrange: () => void;
  onDone: () => void;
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
  const containerW = container?.clientWidth ?? rect.width * (3 / resize.size.w);
  const halfColPx = Math.max(12, containerW / 6);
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
    document.addEventListener("touchmove", blockScroll, { passive: false });
    if (navigator.vibrate) navigator.vibrate(15);
  };
  const cleanup = () => {
    if (timer !== null) window.clearTimeout(timer);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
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
  const timer = opts.immediate
    ? null
    : window.setTimeout(activate, 300);
  if (opts.immediate) activate();
  window.addEventListener("pointermove", onMove, { passive: false });
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
}

/** Size badge + resize handle shown on a miniature once a
 *  long-press has armed it. The handle drags immediately and
 *  takes arrow keys when focused. */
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
  return (
    <>
      {resize.arranging && (
      <span className="absolute left-1 top-1 z-20 flex items-center gap-0.5 rounded-full bg-[var(--text)] py-0.5 pl-2 pr-0.5 text-[var(--bg)] shadow">
        <span aria-hidden className="font-mono2 text-[11px] font-bold">
          {w}×{h ?? "auto"}
        </span>
        {onResetHeight && h !== null && (
          <button
            type="button"
            data-no-longpress
            aria-label={`Reset ${label} height to fit its contents`}
            title="Height fits contents"
            className="rounded-full px-1 text-[10px] font-semibold underline"
            style={{ minHeight: 0 }}
            onClick={onResetHeight}
          >
            fit
          </button>
        )}
        <button
          type="button"
          data-no-longpress
          aria-label={`Done resizing ${label}`}
          title="Done resizing"
          className="rounded-full p-0.5"
          style={{ minHeight: 0 }}
          onClick={resize.onDone}
        >
          <Check size={12} aria-hidden />
        </button>
      </span>
      )}
      <button
        type="button"
        data-no-longpress
        data-resize-handle
        aria-label={`Resize ${label}, currently ${w} wide by ${h === null ? "auto height" : h}. Drag to resize, or focus and use arrow keys.`}
        title="Drag to resize"
        className={`absolute bottom-0 right-0 z-20 flex h-9 w-9 cursor-nwse-resize touch-none items-end justify-end rounded-tl-xl bg-[var(--accent)] p-1.5 text-[var(--on-accent)] shadow ${
          resize.arranging
            ? ""
            : "pointer-events-none opacity-0 focus:pointer-events-auto focus:opacity-100"
        }`}
        style={{ minHeight: 0 }}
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
        <Maximize2 size={14} aria-hidden />
      </button>
    </>
  );
}

/** Pointer-down routing for a miniature: bottom-right corner
 *  long-presses into resize, anywhere else long-presses into
 *  drag-to-file/nest (and arms the resize handle). */
function miniPointerDown(
  label: string,
  resize: MiniResize,
  longPressDrag: (e: ReactPointerEvent) => void,
) {
  return (e: ReactPointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if ((e.target as HTMLElement).closest("[data-no-longpress]")) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const inCorner =
      e.clientX >= rect.right - MINI_CORNER &&
      e.clientY >= rect.bottom - MINI_CORNER;
    if (inCorner) {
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
  const startDrag = useThreadFileDrag(thread, handlers.onChip);
  const longPress = useLongPressDrag(startDrag, resize.onArrange);
  const title = nodeDisplayTitle(thread);
  const recipients = recipientsOfNode(thread).join(", ");
  const { w, h } = resize.size;
  const height = (h ?? 1) * resize.rowUnit * 2;
  const showSub = w >= 1.5 && (h ?? 1) >= 1;
  return (
    <article
      data-mini
      className={`tile-press relative flex gap-0.5 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--raised)] ${
        view === "grid" ? "items-start" : "items-center"
      } ${resize.arranging ? "outline-2 outline-[var(--accent)]" : ""}`}
      style={{
        padding: `${miniPad(level) - 2}px ${w < 1 ? 4 : miniPad(level)}px`,
        ...(view === "grid"
          ? {
              gridColumn: `span ${Math.round(w * 2)}`,
              gridRow: `span ${Math.round((h ?? 1) * 2)}`,
              height,
            }
          : {
              width: `${Math.min(1, w) * 100}%`,
              alignSelf: "flex-start" as const,
              minHeight: height,
            }),
      }}
      title={`Long-press to drag ${title} onto another cloth; long-press its bottom-right corner to resize (${w} wide)`}
      onPointerDown={miniPointerDown(`thread ${title}`, resize, longPress)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <button
        type="button"
        aria-label={`Open thread ${title} (inside ${insideName})`}
        className="min-w-0 flex-1 pr-6 text-left"
        style={{ minHeight: 0 }}
        onClick={() => hub.openChat(thread.id)}
      >
        <span
          className={`font-display block font-semibold leading-tight text-[var(--text)] ${
            view === "grid" && (h ?? 1) > 1 && w >= 1 ? "line-clamp-2" : "truncate"
          }`}
          style={{
            fontSize: w < 1.5 ? Math.max(10, miniTitleSize(level) - 2.5) : miniTitleSize(level) - 0.5,
          }}
        >
          {w >= 1 && <span aria-hidden>💬 </span>}
          {title}
          {thread.pinned ? <span aria-hidden> 📌</span> : null}
        </span>
        {showSub && (
          <span
            className={`block leading-tight text-[var(--dim)] ${
              view === "grid" ? "line-clamp-2" : "truncate"
            }`}
            style={{ fontSize: Math.max(9, miniTitleSize(level) - 2.5) }}
          >
            {thread.body.trim() || recipients}
          </span>
        )}
      </button>
      {handlers.onUngroupThread && w >= 2 && (
        <button
          type="button"
          data-no-longpress
          aria-label={`Remove ${title} from ${insideName}`}
          title="Ungroup"
          className="absolute right-7 top-1 grid h-[22px] w-[22px] place-items-center rounded-full border border-[var(--border)] bg-[var(--raised)] text-[var(--dim)]"
          style={{ minHeight: 0 }}
          onClick={() => handlers.onUngroupThread?.(thread)}
        >
          <X size={11} aria-hidden />
        </button>
      )}
      <button
        type="button"
        data-no-longpress
        aria-label={`Rename or edit thread ${title} (inside ${insideName})`}
        title={`Rename or edit ${title}`}
        className="absolute right-1 top-1 grid place-items-center rounded-full bg-[var(--raised)]/85 text-[var(--dim)]"
        style={{ minHeight: 0, minWidth: 0, width: 20, height: 20 }}
        onClick={() => hub.editNode(thread)}
      >
        <MoreHorizontal size={Math.max(12, 16 - level)} aria-hidden />
      </button>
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
  const startNestDrag = useNestDrag(cloth, handlers.onChip);
  const longPress = useLongPressDrag(startNestDrag, resize.onArrange);
  const { direct, nestedThreads, children } = clothCounts(hub.state, cloth);
  const router = routerForCloth(hub.state, cloth.id);
  const seen = visited.has(cloth.id);
  const { w, h } = resize.size;
  return (
    <article
      data-mini
      data-cloth-drop-id={cloth.id}
      data-cloth-kind={cloth.kind}
      className={`relative flex flex-col overflow-hidden rounded-lg border ${
        cloth.kind === "tapestry"
          ? "border-[var(--accent)]"
          : "border-[var(--border)]"
      } ${resize.arranging ? "outline-2 outline-[var(--accent)]" : ""}`}
      style={{
        padding: w < 1 ? 4 : miniPad(level),
        background: `color-mix(in srgb, var(--accent) ${Math.max(3, 10 - level * 2)}%, var(--surface))`,
        ...(view === "grid"
          ? {
              gridColumn: `span ${Math.round(w * 2)}`,
              gridRow: `span ${h === null ? 1 : Math.round(h * 2)}`,
              ...(h === null ? {} : { height: h * resize.rowUnit * 2 }),
            }
          : {
              width: `${Math.min(1, w) * 100}%`,
              alignSelf: "flex-start" as const,
              ...(h === null ? {} : { height: h * resize.rowUnit * 2 }),
            }),
      }}
      title={`Long-press to drag ${cloth.name} onto a ${cloth.kind === "tapestry" ? "tapestry" : "cloth or tapestry"} to nest it; long-press its bottom-right corner to resize (${w} wide)`}
      onPointerDown={miniPointerDown(`${cloth.kind} ${cloth.name}`, resize, longPress)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          aria-label={`Open ${cloth.kind} ${cloth.name} (nested miniature)`}
          className="min-w-0 flex-1 text-left"
          style={{ minHeight: 0 }}
          onClick={() => handlers.onSelectCloth(cloth.id)}
        >
          <span
            className="font-display block truncate font-bold leading-tight text-[var(--text)]"
            style={{ fontSize: miniTitleSize(level) }}
          >
            <span aria-hidden>{cloth.kind === "tapestry" ? "🖼️ " : "🧵 "}</span>
            {cloth.name}
          </span>
          {w >= 1.5 && (
            <span
              className="block truncate leading-tight text-[var(--dim)]"
              style={{ fontSize: Math.max(9, miniTitleSize(level) - 2.5) }}
            >
              {cloth.kind} · {nestedThreads} thread{nestedThreads === 1 ? "" : "s"}
              {children.length > 0 ? ` · ${children.length} nested` : ""}
              {cloth.kind === "cloth" && direct.length !== nestedThreads
                ? ` · ${direct.length} here`
                : ""}
            </span>
          )}
        </button>
        {w >= 1 && (
          <LoomIconButton
            clothId={cloth.id}
            active={Boolean(router)}
            size={w < 2 ? 24 : Math.max(24, 32 - level * 2)}
            onChip={handlers.onChip}
            label={
              router
                ? `Open ${nodeDisplayTitle(router)}, the router for ${cloth.name}`
                : `Make a ${cloth.kind === "tapestry" ? "superloom" : "loom"} router chat for ${cloth.name}`
            }
          />
        )}
        {handlers.onOpenFullscreen && w >= 1.5 && (
          <button
            type="button"
            data-no-longpress
            aria-label={`Open ${cloth.kind} ${cloth.name} full screen (nested miniature)`}
            title={`Open ${cloth.name} full screen`}
            className="grid shrink-0 place-items-center rounded-full text-[var(--dim)]"
            style={{ minHeight: 0, minWidth: 0, width: 22, height: 22 }}
            onClick={() => handlers.onOpenFullscreen?.(cloth.id)}
          >
            <Maximize2 size={Math.max(11, 15 - level)} aria-hidden />
          </button>
        )}
        <button
          type="button"
          data-no-longpress
          aria-label={`Rename or edit ${cloth.kind} ${cloth.name} (nested miniature)`}
          title={`Rename or edit ${cloth.name}`}
          className="grid shrink-0 place-items-center rounded-full text-[var(--dim)]"
          style={{ minHeight: 0, minWidth: 0, width: 22, height: 22 }}
          onClick={() => handlers.onOpenSettings(cloth.id)}
        >
          <MoreHorizontal size={Math.max(12, 16 - level)} aria-hidden />
        </button>
      </div>
      {!seen && level < 5 ? (
        <div
          className={h === null ? "" : "min-h-0 flex-1 overflow-y-auto pr-0.5"}
          style={{ marginTop: miniPad(level) - 2 }}
        >
          <NestedContents
            cloth={cloth}
            level={level + 1}
            visited={new Set([...visited, cloth.id])}
            handlers={handlers}
            expandAll={expandAll || cloth.kind === "tapestry"}
            view={view}
          />
        </div>
      ) : (
        <button
          type="button"
          aria-label={`Open ${cloth.kind} ${cloth.name} to see deeper nesting`}
          className="mt-1 text-left text-[var(--dim)] underline"
          style={{ minHeight: 0, fontSize: Math.max(9, miniTitleSize(level) - 2) }}
          onClick={() => handlers.onSelectCloth(cloth.id)}
        >
          deeper nesting inside — open to see
        </button>
      )}
      <MiniResizeChrome
        label={`${cloth.kind} ${cloth.name}`}
        resize={resize}
        onResetHeight={() => resize.onCommit({ w, h: null })}
      />
    </article>
  );
}

/** The contents of a cloth/tapestry as nested miniatures: its
 *  direct threads, then its nested cloths/tapestries (each with
 *  their own contents, one step smaller). Long lists cap with an
 *  in-place "+N more" so a big cloth stays a tile, not a page.
 *  Contents follow the chats view: a list in list view, a grid
 *  in grid view. The grid is 3 wide at every level (6
 *  half-columns, dense flow): a standard miniature is 1 wide,
 *  resizing down to 0.5 (half as wide again) or up to the full
 *  3, and everything repositions live while a resize drags. In
 *  list view 1 is the full row (the old list width), 0.5 is
 *  half the row, and wider spans cap at full width. */
export function NestedContents({
  cloth,
  level,
  visited,
  handlers,
  expandAll = false,
  view = "list",
}: {
  cloth: Cloth;
  level: number;
  visited: Set<number>;
  handlers: NestedHandlers;
  /** Inside a tapestry every cloth and its threads display —
   *  no +N caps hiding them. */
  expandAll?: boolean;
  view?: ViewMode;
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
  const gap = Math.max(3, 6 - level);
  const rowUnit = Math.max(20, 32 - level * 2);
  const moreBtn = `w-full rounded-lg border border-dashed border-[var(--border)] px-2 py-1 text-center font-medium text-[var(--dim)] ${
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

  const resizeFor = (
    key: string,
    stored: NestedSize,
    save: (size: NestedSize) => Promise<unknown>,
  ): MiniResize => ({
    size: sizeFor(key, stored),
    arranging: arrangingKey === key,
    rowUnit,
    onArrange: () => setArrangingKey(key),
    onDone: () => setArrangingKey((cur) => (cur === key ? null : cur)),
    onPreview: (size) =>
      setPreview(size === null ? null : { key, size }),
    onCommit: (size) => commit(key, size, save),
  });

  if (threads.length === 0 && children.length === 0) {
    return (
      <p
        className="rounded-lg border border-dashed border-[var(--border)] px-2 py-1.5 text-center text-[var(--dim)]"
        style={{ fontSize: Math.max(9.5, miniTitleSize(level) - 2) }}
      >
        {cloth.kind === "tapestry"
          ? "Nothing nested yet — drag a cloth onto this tapestry."
          : "No threads yet — drag a thread onto this cloth."}
      </p>
    );
  }
  return (
    <div
      data-nested-container
      className={
        view === "grid"
          ? "grid grid-cols-6 grid-flow-row-dense"
          : "flex flex-col"
      }
      style={{
        gap,
        ...(view === "grid"
          ? { gridAutoRows: `minmax(${rowUnit}px, auto)` }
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
            clothNestedSize(child),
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

  const counts =
    cloth.kind === "cloth"
      ? `${direct.length} thread${direct.length === 1 ? "" : "s"} here${nestedThreads !== direct.length ? ` · ${nestedThreads} incl. nested` : ""}`
      : `${nestedThreads} thread${nestedThreads === 1 ? "" : "s"} in its cloths`;

  return (
    <article
      data-cloth-drop-id={cloth.id}
      data-cloth-kind={cloth.kind}
      className={`flex h-full items-stretch gap-1 overflow-hidden rounded-[var(--radius)] border bg-[var(--surface)] ${
        cloth.kind === "tapestry"
          ? "border-[var(--accent)]"
          : "border-[var(--border)]"
      } ${selected ? "outline-2 outline-[var(--accent)]" : ""} ${view === "list" ? "p-2.5" : "p-2"}`}
      style={
        view === "list" && depth > 0
          ? { marginLeft: Math.min(depth, 4) * 14 }
          : undefined
      }
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <button
          type="button"
          aria-label={`${selected ? "Close" : "Open"} ${cloth.kind} ${cloth.name}`}
          aria-expanded={selected}
          className="min-w-0 text-left"
          style={{ minHeight: 0 }}
          onClick={onSelect}
        >
          <span
            className={`font-display block truncate font-bold leading-tight text-[var(--text)] ${
              view === "grid" ? "text-[13px]" : "text-[15px]"
            }`}
          >
            <span aria-hidden>{cloth.kind === "tapestry" ? "🖼️ " : "🧵 "}</span>
            {cloth.name}
          </span>
          <span
            className={`block leading-snug text-[var(--dim)] ${
              view === "grid" ? "line-clamp-1 text-[10px]" : "line-clamp-2 text-xs"
            }`}
          >
            {cloth.kind}
            {parentName && view !== "grid" ? ` · in ${parentName}` : ""} · {counts}
            {children.length > 0 ? ` · ${children.length} nested` : ""}
          </span>
        </button>
        <span className="mt-0.5 flex flex-wrap items-center gap-1">
          <LoomIconButton
            clothId={cloth.id}
            active={Boolean(router)}
            size={view === "grid" ? 30 : 34}
            onChip={onChip}
            label={
              router
                ? `Open ${nodeDisplayTitle(router)}, the router for ${cloth.name}`
                : `Make a ${cloth.kind === "tapestry" ? "superloom" : "loom"} router chat for ${cloth.name}`
            }
          />
          <button
            type="button"
            data-no-longpress
            aria-label={`Open ${cloth.kind} ${cloth.name} full screen`}
            title={`Open ${cloth.name} full screen`}
            className="rounded-full p-1.5 text-[var(--dim)]"
            style={{ minHeight: 0 }}
            onClick={() => onOpenFullscreen(cloth.id)}
          >
            <Maximize2 size={16} aria-hidden />
          </button>
          <button
            type="button"
            data-no-longpress
            aria-label={`Rename or edit ${cloth.kind} ${cloth.name}`}
            title={`Rename or edit ${cloth.name}`}
            className="rounded-full p-1.5 text-[var(--dim)]"
            style={{ minHeight: 0 }}
            onClick={() => onOpenSettings(cloth.id)}
          >
            <MoreHorizontal size={18} aria-hidden />
          </button>
        </span>
        {/* Its contents, as nested miniatures inside the tile. */}
        <div
          className={
            view === "grid"
              ? "mt-1.5 min-h-0 flex-1 overflow-y-auto pr-0.5"
              : "mt-1.5"
          }
        >
          <NestedContents
            cloth={cloth}
            level={1}
            visited={new Set([cloth.id])}
            handlers={{ onSelectCloth, onOpenSettings, onOpenFullscreen, onChip }}
            view={view}
          />
        </div>
      </div>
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
    mutationFn: (args: { name?: string; parentId?: number | null }) =>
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
        `${cloth.name} unpicked — ${r.movedChildren} nested group${r.movedChildren === 1 ? "" : "s"} moved up, ${r.ungroupedThreads} thread${r.ungroupedThreads === 1 ? "" : "s"} ungrouped${r.orphanedRouters > 0 ? ", its router kept unscoped" : ""}. Nothing deleted.`,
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
          {router ? ` · 🧶 ${nodeDisplayTitle(router)}` : " · no router yet"}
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
                ? `Open ${nodeDisplayTitle(router)}, the router for ${cloth.name}`
                : `Make a ${cloth.kind === "tapestry" ? "superloom" : "loom"} router chat for ${cloth.name}`
            }
          />
          <span className="text-sm text-[var(--dim)]">
            {router
              ? `Open ${nodeDisplayTitle(router)}`
              : cloth.kind === "tapestry"
                ? "Make its superloom"
                : "Make its loom"}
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
        <p className="text-xs text-[var(--dim)]">
          Unpicking deletes only the {cloth.kind}: nested groups move up,
          threads become ungrouped, its router survives unscoped.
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
              ? `Open ${nodeDisplayTitle(router)}, the router for ${cloth.name}`
              : `Make a ${cloth.kind === "tapestry" ? "superloom" : "loom"} router chat for ${cloth.name}`
          }
        />
        <span className="min-w-0 flex-1 text-xs text-[var(--dim)]">
          {router
            ? `${loomTierLabel(routerTier ?? "loom")} routes this ${cloth.kind === "tapestry" ? "supergroup" : "group"}: directly into its threads${cloth.kind === "tapestry" ? ", or by delegating to a nested cloth's loom" : ""} — its discretion, receipted in the router chat.`
            : `No router yet — drag the 🧶 icon onto this ${cloth.kind} in the grid, or make its ${cloth.kind === "tapestry" ? "superloom" : "loom"} here.`}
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
              ? `Open ${nodeDisplayTitle(router)}, the router for ${cloth.name}`
              : `Make a ${cloth.kind === "tapestry" ? "superloom" : "loom"} router chat for ${cloth.name}`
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

const LOOM_AUTO_KEY = "muse-hub-loom-auto-v1";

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
  const [auto, setAuto] = useState(() => {
    try {
      return localStorage.getItem(LOOM_AUTO_KEY) === "1";
    } catch {
      return false;
    }
  });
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

  const weave = useMutation({
    mutationFn: async () => {
      if (!target) throw new Error("Pick a thread or router to weave into first.");
      const mode: "suggested" | "auto" | "manual" =
        auto && strong && target.id === top?.node.id
          ? "auto"
          : top && target.id === top.node.id
            ? "suggested"
            : "manual";
      const body = targetIsRouter
        ? `🧶 Delegated from ${nodeDisplayTitle(source)}: weave this into the right thread in your scope — or delegate further down if a nested loom fits better.\n\n${text.trim()}`
        : text.trim();
      const sent = await api.sendMessage({ nodeId: target.id, text: body });
      if (!sent.ok) throw new Error(sent.error ?? "Weaving failed — text kept.");
      await api.recordLoomRoute({
        text: text.trim(),
        targetNodeId: target.id,
        loomNodeId: source.id,
        mode,
        score: top && target.id === top.node.id ? top.score : 0,
        reason:
          top && target.id === top.node.id ? top.reasons.join("; ") : "picked by hand",
      });
      return {
        mode,
        title: nodeDisplayTitle(target),
        delegated: targetIsRouter,
      };
    },
    onSuccess: (r) => {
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
      ? "every thread — directly, or by delegating to a cloth's loom or a tapestry's superloom"
      : scopeCloth
        ? `the threads in ${scopeCloth.kind === "tapestry" ? "the cloths nested in" : ""} “${scopeCloth.name}”${delegates.length > 0 ? ", directly or by delegating to a nested router" : ""}`
        : "nothing — its cloth/tapestry was unpicked";

  return (
    <section
      aria-label={`${loomTierLabel(tier)} router`}
      className="rounded-[var(--radius)] border border-[var(--accent)] bg-[var(--surface)] p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span aria-hidden>🧶</span>
        <h3 className="font-display text-base font-bold text-[var(--text)]">
          Weave a message
        </h3>
        <span className="font-mono2 text-[11px] uppercase tracking-wide text-[var(--dim)]">
          {loomTierLabel(tier)}
          {scopeCloth ? ` · ${scopeCloth.name}` : " · megarouter"}
        </span>
        <label className="ml-auto flex items-center gap-2 text-xs text-[var(--dim)]">
          Auto-weave strong matches
          <button
            type="button"
            role="switch"
            aria-checked={auto}
            aria-label={`Auto-weave strong matches ${auto ? "on" : "off"}`}
            className="relative h-7 w-12 shrink-0 rounded-full border border-[var(--border)] transition-colors"
            style={{ background: auto ? "var(--teal)" : "var(--raised)" }}
            onClick={() => {
              const next = !auto;
              setAuto(next);
              try {
                localStorage.setItem(LOOM_AUTO_KEY, next ? "1" : "0");
              } catch {
                // Session-only is fine.
              }
            }}
          >
            <span
              aria-hidden
              className="absolute top-1/2 h-5 w-5 -translate-y-1/2 rounded-full bg-white shadow transition-all"
              style={{ left: auto ? "calc(100% - 1.375rem)" : "0.125rem" }}
            />
          </button>
        </label>
      </div>
      {tier === "omniloom" && (
        <div className="mt-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-sm text-[var(--text)]">
          <p className="font-display font-bold">🧶 Looming, briefly</p>
          <p className="mt-1 text-[var(--dim)]">
            A <strong>loom</strong> is a router chat for one cloth: write
            there and it weaves each message into the right thread in
            that cloth. A <strong>superloom</strong> routes a whole
            tapestry — it can weave directly into any thread in its
            cloths, or delegate to a cloth's loom and let that loom
            pick. The <strong>Omniloom</strong> is the megarouter over
            everything, with the same discretion across looms,
            superlooms and threads.
          </p>
          <p className="mt-1 text-[var(--dim)]">
            To add one: drag the 🧶 icon in the threads list onto any
            cloth (adds its loom) or tapestry (adds its superloom) —
            miniature or full-size. Tap a cloth's 🧶 to open its
            router. Every weave and delegation is receipted in the
            router chat.
          </p>
        </div>
      )}
      <p className="mt-1 text-xs text-[var(--dim)]">
        Write it here; this {loomTierLabel(tier).toLowerCase()} suggests
        where it belongs among {scopeText} (title, recipient and cloth
        match — reasons shown).{" "}
        {auto
          ? "Auto-weave is on: a strong match weaves straight there, anything weaker waits for your pick."
          : "Suggestions only — nothing moves until you weave it."}
      </p>
      {orphaned ? (
        <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>
          This router's cloth/tapestry was unpicked, so it has no scope
          to route within. Drag the loom onto a cloth or tapestry in
          the chats list to make a scoped router; receipts here stay.
        </p>
      ) : threads.length === 0 && delegates.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--dim)]">
          Nothing in scope yet — file threads into{" "}
          {scopeCloth ? `“${scopeCloth.name}”` : "a cloth"} (drag them
          onto it in the chats grid) and this router can weave into
          them.
        </p>
      ) : (
        <>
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
                    <optgroup label="Delegate to a router below">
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
                      ? `${auto && strong && target.id === top?.node.id ? "Auto-" : ""}${targetIsRouter ? "Delegate to" : "Weave into"} ${nodeDisplayTitle(target)}`
                      : "Weave"}
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="mt-1 text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}
    </section>
  );
}
