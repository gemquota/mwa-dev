// Long-press to reorganise, shared by both drawers (main menu + threads).
//
// Long-press a row (quick tap still activates it; movement before the
// press fires is scroll intent and stands down) to enter reorganise
// mode and drag the row among its siblings in the same gesture. The
// dragged row is a fixed clone following the pointer; its slot is a
// placeholder that moves through the order live. Releasing commits via
// the caller's onCommit and stays in reorganise mode (Done exits, as
// does Escape). In reorganise mode dragging starts on movement, row
// clicks are suppressed, and ↑/↓ buttons give a keyboard path.
//
// Sidebar rows may also rename/delete (opt-in per row): the long-press
// first arms the row (highlighted clone, still in place). Releasing
// without moving past the threshold asks the caller to rename it
// inline; moving past the threshold starts the drag instead, and a
// red "Drag here to delete" region appears at the bottom of the
// sidebar — dropping there asks the caller to delete/remove the row
// (the caller owns the semantics and any confirm) instead of
// committing a reorder. A row that cannot reorder (e.g. a recent
// chat) can still arm, rename, and drag to the delete region.
//
// Rows are identified by (group, id): dragging only reorders within a
// group — a menu group, a folder's siblings, a thread's siblings.
// The hook holds an optimistic order per group until the caller's base
// order catches up (or the commit fails, which reverts).

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { Check, ChevronDown, ChevronUp, Trash2 } from "lucide-react";

export type ReorderId = string | number;

const LONG_PRESS_MS = 380;
/** Movement (px) that turns an armed long-press into a drag — and
 *  therefore decides rename (release still) vs reorganise/delete. */
const MOVE_THRESHOLD_PX = 10;

interface PressState {
  id: ReorderId;
  group: string;
  pointerId: number;
  startX: number;
  startY: number;
  rect: { left: number; top: number; width: number; height: number };
  grabDX: number;
  grabDY: number;
  timer: number | null;
  activated: boolean;
  /** Long-press timer fired: armed for rename (release still) or drag. */
  longPressed: boolean;
  /** Pointer moved past the threshold after arming: this is a drag. */
  moved: boolean;
  reorderable: boolean;
  canRename: boolean;
  canDelete: boolean;
  deleteHint: string;
  /** Sidebar (aside) bounds the delete region spans; row as fallback. */
  anchor: { left: number; width: number };
  initialIds: ReorderId[];
  currentIds: ReorderId[];
  preview: ReactNode;
  scrollEl: HTMLElement | null;
}

interface DragView {
  id: ReorderId;
  group: string;
  x: number;
  y: number;
  width: number;
  height: number;
  preview: ReactNode;
  /** armed = long-pressed, not yet moved (rename on release);
   *  dragging = moved past the threshold (reorder / delete). */
  phase: "armed" | "dragging";
  canDelete: boolean;
  deleteHint: string;
  overDelete: boolean;
  anchor: { left: number; width: number };
}

export interface RowSpec {
  id: ReorderId;
  group: string;
  /** Current sibling ids in display order (base order for this group). */
  ids: ReorderId[];
  preview: ReactNode;
  /** No reorder drag (order is derived); rename/delete may still apply. */
  disabled?: boolean;
  /** Release after a still long-press renames this row inline. */
  canRename?: boolean;
  /** Dragging shows the red delete region; dropping there deletes. */
  canDelete?: boolean;
  /** Honest subtext under "Drag here to delete" (what deletion means). */
  deleteHint?: string;
}

export interface LongPressReorder {
  arranging: boolean;
  setArranging: (v: boolean) => void;
  draggingId: ReorderId | null;
  draggingGroup: string | null;
  /** Display order for a group: optimistic override reconciled with base. */
  orderFor: (group: string, baseIds: ReorderId[]) => ReorderId[];
  /** Spread onto the row element. */
  rowProps: (spec: RowSpec) => Record<string, unknown>;
  /** Keyboard/button move within a group; commits like a drag. */
  move: (group: string, ids: ReorderId[], id: ReorderId, delta: number) => void;
  /** Fixed clone of the dragged row; render once inside the drawer. */
  dragClone: ReactNode;
}

export function useLongPressReorder({
  enabled = true,
  onCommit,
  onRenameRequest,
  onDeleteRequest,
}: {
  enabled?: boolean;
  onCommit: (group: string, ids: ReorderId[]) => Promise<void> | void;
  /** Still long-press released on a canRename row: open inline rename. */
  onRenameRequest?: (group: string, id: ReorderId) => void;
  /** Drag dropped on the red delete region: delete/remove the row. */
  onDeleteRequest?: (group: string, id: ReorderId) => void;
}): LongPressReorder {
  const [arranging, setArrangingState] = useState(false);
  const [dragView, setDragView] = useState<DragView | null>(null);
  const [overrides, setOverrides] = useState<Record<string, ReorderId[]>>({});

  const arrangingRef = useRef(false);
  const pressRef = useRef<PressState | null>(null);
  const overridesRef = useRef(overrides);
  overridesRef.current = overrides;
  const baseOrdersRef = useRef<Record<string, ReorderId[]>>({});
  const suppressClickUntilRef = useRef(0);
  const commitTimersRef = useRef<Record<string, number>>({});
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  const onRenameRef = useRef(onRenameRequest);
  onRenameRef.current = onRenameRequest;
  const onDeleteRef = useRef(onDeleteRequest);
  onDeleteRef.current = onDeleteRequest;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const setArranging = useCallback((v: boolean) => {
    arrangingRef.current = v;
    setArrangingState(v);
  }, []);

  const setOverride = useCallback((group: string, ids: ReorderId[] | null) => {
    setOverrides((prev) => {
      if (ids === null) {
        if (!(group in prev)) return prev;
        const next = { ...prev };
        delete next[group];
        return next;
      }
      return { ...prev, [group]: ids };
    });
  }, []);

  const orderFor = useCallback(
    (group: string, baseIds: ReorderId[]): ReorderId[] => {
      baseOrdersRef.current[group] = baseIds;
      const override = overrides[group];
      if (!override) return baseIds;
      const present = new Set(baseIds.map(String));
      const kept = override.filter((id) => present.has(String(id)));
      const keptKeys = new Set(kept.map(String));
      return [...kept, ...baseIds.filter((id) => !keptKeys.has(String(id)))];
    },
    [overrides],
  );

  // Base order caught up with a committed override: drop the override so
  // later base changes (new chat, sync) flow through again.
  useEffect(() => {
    for (const [group, override] of Object.entries(overrides)) {
      const base = baseOrdersRef.current[group];
      if (base && base.map(String).join(",") === override.map(String).join(",")) {
        setOverride(group, null);
      }
    }
  }, [overrides, setOverride]);

  const commit = useCallback(
    (group: string, ids: ReorderId[], initialIds: ReorderId[]) => {
      if (ids.map(String).join(",") === initialIds.map(String).join(",")) return;
      setOverride(group, ids);
      const existing = commitTimersRef.current[group];
      if (existing) window.clearTimeout(existing);
      // Safety net: if the base order never matches (filtered subset),
      // release the override rather than pinning a stale order forever.
      commitTimersRef.current[group] = window.setTimeout(
        () => setOverride(group, null),
        10000,
      );
      Promise.resolve(onCommitRef.current(group, ids)).catch(() => {
        // Commit failed (caller surfaces the error): revert the order.
        setOverride(group, null);
      });
    },
    [setOverride],
  );

  const move = useCallback(
    (group: string, ids: ReorderId[], id: ReorderId, delta: number) => {
      const from = ids.findIndex((x) => String(x) === String(id));
      const to = from + delta;
      if (from < 0 || to < 0 || to >= ids.length) return;
      const next = [...ids];
      next.splice(from, 1);
      next.splice(to, 0, id);
      commit(group, next, ids);
    },
    [commit],
  );

  const blockScroll = useCallback((e: TouchEvent) => {
    e.preventDefault();
  }, []);

  const activate = useCallback(
    (press: PressState) => {
      if (press.activated) return;
      press.activated = true;
      if (press.timer !== null) {
        window.clearTimeout(press.timer);
        press.timer = null;
      }
      if (press.reorderable) setArranging(true);
      suppressClickUntilRef.current = Date.now() + 600;
      document.addEventListener("touchmove", blockScroll, { passive: false });
      if (navigator.vibrate) navigator.vibrate(15);
      if (press.reorderable) setOverride(press.group, press.currentIds);
      setDragView({
        id: press.id,
        group: press.group,
        x: press.rect.left,
        y: press.rect.top,
        width: press.rect.width,
        height: press.rect.height,
        preview: press.preview,
        phase: "dragging",
        canDelete: press.canDelete,
        deleteHint: press.deleteHint,
        overDelete: false,
        anchor: press.anchor,
      });
    },
    [blockScroll, setArranging, setOverride],
  );

  /** Long-press fired on a rename/delete row: highlight in place and
   *  wait — release still renames, moving past the threshold drags. */
  const arm = useCallback(
    (press: PressState) => {
      if (press.longPressed || press.activated) return;
      press.longPressed = true;
      press.timer = null;
      suppressClickUntilRef.current = Date.now() + 600;
      document.addEventListener("touchmove", blockScroll, { passive: false });
      if (navigator.vibrate) navigator.vibrate(15);
      setDragView({
        id: press.id,
        group: press.group,
        x: press.rect.left,
        y: press.rect.top,
        width: press.rect.width,
        height: press.rect.height,
        preview: press.preview,
        phase: "armed",
        canDelete: press.canDelete,
        deleteHint: press.deleteHint,
        overDelete: false,
        anchor: press.anchor,
      });
    },
    [blockScroll],
  );

  const overDeleteZone = useCallback((x: number, y: number): boolean => {
    const zone = document.querySelector<HTMLElement>("[data-drag-delete-zone]");
    if (!zone) return false;
    const r = zone.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }, []);

  const endPress = useCallback(
    (drop?: { x: number; y: number; cancelled?: boolean }) => {
      const press = pressRef.current;
      pressRef.current = null;
      document.removeEventListener("touchmove", blockScroll);
      if (!press) return;
      if (press.timer !== null) window.clearTimeout(press.timer);
      if (
        press.longPressed &&
        !press.moved &&
        press.canRename &&
        !drop?.cancelled
      ) {
        // Held still: rename inline, no reorganise mode.
        suppressClickUntilRef.current = Date.now() + 400;
        setDragView(null);
        setArranging(false);
        onRenameRef.current?.(press.group, press.id);
        return;
      }
      if (!press.activated) {
        setDragView(null);
        // Still long-press on a row with no rename (divider, footer):
        // keep the old behaviour — enter reorganise mode. A
        // pointercancel never does any of this.
        if (
          press.longPressed &&
          !press.moved &&
          press.reorderable &&
          !drop?.cancelled
        ) {
          setArranging(true);
        }
        return;
      }
      if (drop?.cancelled) {
        // pointercancel aborts: the preview order reverts and
        // nothing commits (no reorder, rename or delete).
        suppressClickUntilRef.current = Date.now() + 400;
        setDragView(null);
        setOverride(press.group, null);
        return;
      }
      suppressClickUntilRef.current = Date.now() + 400;
      setDragView(null);
      if (
        press.moved &&
        press.canDelete &&
        drop &&
        !drop.cancelled &&
        overDeleteZone(drop.x, drop.y)
      ) {
        // Dropped on the red region: delete/remove instead of
        // committing the reorder; order reverts to where it was.
        setOverride(press.group, null);
        setArranging(false);
        onDeleteRef.current?.(press.group, press.id);
        return;
      }
      if (press.reorderable) {
        commit(press.group, press.currentIds, press.initialIds);
      }
    },
    [blockScroll, commit, overDeleteZone, setArranging, setOverride],
  );

  // Window-level tracking: the pointer can leave the row mid-gesture.
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const press = pressRef.current;
      if (!press || e.pointerId !== press.pointerId) return;
      const dx = e.clientX - press.startX;
      const dy = e.clientY - press.startY;
      if (!press.activated) {
        const dist = Math.hypot(dx, dy);
        if (press.longPressed) {
          // Armed: only movement past the threshold turns the
          // long-press into a drag (release still renames).
          if (dist <= MOVE_THRESHOLD_PX) return;
          press.moved = true;
          activate(press);
        } else if (
          arrangingRef.current &&
          press.reorderable &&
          dist > (press.canRename || press.canDelete ? MOVE_THRESHOLD_PX : 6)
        ) {
          press.moved = true;
          activate(press);
        } else if (dist > 12) {
          // Scroll intent before the long-press fired: stand down.
          if (press.timer !== null) window.clearTimeout(press.timer);
          pressRef.current = null;
          return;
        } else {
          return;
        }
      }
      e.preventDefault();
      const overDelete =
        press.canDelete && overDeleteZone(e.clientX, e.clientY);
      setDragView((current) =>
        current
          ? {
              ...current,
              x: e.clientX - press.grabDX,
              y: e.clientY - press.grabDY,
              phase: "dragging" as const,
              overDelete,
            }
          : current,
      );
      if (!press.reorderable) return;
      // Edge auto-scroll so long lists/modules reorder in one drag:
      // the nearest reorder scroller (drawers), else the page itself.
      const scrollEl = press.scrollEl;
      if (scrollEl) {
        const sRect = scrollEl.getBoundingClientRect();
        if (e.clientY < sRect.top + 56) scrollEl.scrollTop -= 14;
        else if (e.clientY > sRect.bottom - 56) scrollEl.scrollTop += 14;
      } else if (e.clientY < 90) {
        window.scrollBy(0, -14);
      } else if (e.clientY > window.innerHeight - 110) {
        window.scrollBy(0, 14);
      }
      // The pointer is usually over a nested reorderable (a row inside
      // a module): walk up until an ancestor belongs to this group.
      let probe: HTMLElement | null =
        document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      let under: HTMLElement | null = null;
      while (probe) {
        const candidate = probe.closest<HTMLElement>("[data-reorder-id]");
        if (!candidate) break;
        if (candidate.dataset.reorderGroup === press.group) {
          under = candidate;
          break;
        }
        probe = candidate.parentElement;
      }
      if (!under) return;
      const overId = under.dataset.reorderId;
      if (!overId || overId === String(press.id)) return;
      const without = press.currentIds.filter((x) => String(x) !== String(press.id));
      const targetIndex = without.findIndex((x) => String(x) === overId);
      if (targetIndex < 0) return;
      const tRect = under.getBoundingClientRect();
      // Grids/wrapped rows insert by column within the same row band;
      // plain vertical lists insert by row midpoint.
      const parentStyle = under.parentElement
        ? getComputedStyle(under.parentElement)
        : null;
      const horizontal =
        parentStyle !== null &&
        (parentStyle.display === "grid" ||
          (parentStyle.display === "flex" &&
            parentStyle.flexDirection.startsWith("row")));
      const centreY = tRect.top + tRect.height / 2;
      const after = horizontal
        ? Math.abs(e.clientY - centreY) <= tRect.height / 2
          ? e.clientX > tRect.left + tRect.width / 2
          : e.clientY > centreY
        : e.clientY > centreY;
      const insertAt = targetIndex + (after ? 1 : 0);
      const next = [
        ...without.slice(0, insertAt),
        press.id,
        ...without.slice(insertAt),
      ];
      if (next.map(String).join(",") !== press.currentIds.map(String).join(",")) {
        press.currentIds = next;
        setOverride(press.group, next);
      }
    };
    const onUp = (e: PointerEvent) => {
      const press = pressRef.current;
      if (!press || e.pointerId !== press.pointerId) return;
      endPress({ x: e.clientX, y: e.clientY });
    };
    const onCancel = (e: PointerEvent) => {
      const press = pressRef.current;
      if (!press || e.pointerId !== press.pointerId) return;
      // pointercancel aborts the gesture: preview reverts, no
      // reorder/rename/delete commits. Only pointerup commits.
      endPress({ x: e.clientX, y: e.clientY, cancelled: true });
    };
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, [activate, endPress, overDeleteZone, setOverride]);

  // Escape exits reorganise mode before it closes the drawer.
  useEffect(() => {
    if (!arranging) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setArranging(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [arranging, setArranging]);

  const rowProps = useCallback(
    (spec: RowSpec): Record<string, unknown> => ({
      "data-reorder-id": String(spec.id),
      "data-reorder-group": spec.group,
      onPointerDown: (e: ReactPointerEvent) => {
        if (!enabledRef.current) return;
        if (spec.disabled && !spec.canRename && !spec.canDelete) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        if (pressRef.current) return;
        const target = e.target as HTMLElement;
        // ↑/↓ controls never start a drag; small icon buttons (info,
        // edit, expand…) only drag once already reorganising. Tiles run
        // their own gesture engine, so a press on a tile never also
        // starts dragging the module around it.
        if (target.closest("[data-reorder-control]")) return;
        if (target.closest("[data-tile-id]")) return;
        if (
          !arrangingRef.current &&
          target.closest("[data-reorder-ignore], input, select, textarea")
        ) {
          return;
        }
        const el = e.currentTarget as HTMLElement;
        const rect = el.getBoundingClientRect();
        const anchorEl =
          el.closest<HTMLElement>("[data-drag-delete-anchor]") ??
          el.closest<HTMLElement>("aside");
        const anchorRect = anchorEl?.getBoundingClientRect();
        const ids = orderFor(spec.group, spec.ids);
        const press: PressState = {
          id: spec.id,
          group: spec.group,
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
          grabDX: e.clientX - rect.left,
          grabDY: e.clientY - rect.top,
          timer: null,
          activated: false,
          longPressed: false,
          moved: false,
          reorderable: !spec.disabled,
          canRename: Boolean(spec.canRename && onRenameRef.current),
          canDelete: Boolean(spec.canDelete && onDeleteRef.current),
          deleteHint: spec.deleteHint ?? "",
          anchor: anchorRect
            ? { left: anchorRect.left, width: anchorRect.width }
            : { left: rect.left, width: rect.width },
          initialIds: ids,
          currentIds: ids,
          preview: spec.preview,
          scrollEl: el.closest<HTMLElement>("[data-reorder-scroll]"),
        };
        pressRef.current = press;
        // Innermost reorderable wins: a row press must not also arm
        // the module wrapper around it (separate hook instances).
        e.stopPropagation();
        if (press.canRename || press.canDelete) {
          // Arm first: release still renames (when renameable),
          // moving past the threshold drags (reorder and/or delete).
          // In reorganise mode the timer still distinguishes a still
          // hold (rename) from a tap (nothing) and a drag.
          press.timer = window.setTimeout(() => arm(press), LONG_PRESS_MS);
        } else if (!arrangingRef.current) {
          press.timer = window.setTimeout(() => activate(press), LONG_PRESS_MS);
        }
      },
      onClickCapture: (e: React.MouseEvent) => {
        const target = e.target as HTMLElement;
        if (target.closest("[data-reorder-control]")) return;
        if (arrangingRef.current || Date.now() < suppressClickUntilRef.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      onContextMenu: (e: React.MouseEvent) => {
        if (
          enabledRef.current &&
          (!spec.disabled || spec.canRename || spec.canDelete)
        )
          e.preventDefault();
      },
      onDragStart: (e: React.DragEvent) => e.preventDefault(),
    }),
    [activate, arm, orderFor],
  );

  const dragClone = dragView ? (
    <>
      <div
        aria-hidden
        data-drag-clone
        data-drag-phase={dragView.phase}
        className={`pointer-events-none fixed z-50 rounded-lg bg-[var(--raised)] opacity-95 shadow-2xl ${
          dragView.phase === "armed"
            ? "ring-2 ring-[var(--accent)]"
            : dragView.overDelete
              ? "ring-2 ring-red-600"
              : "ring-1 ring-[var(--accent)]"
        }`}
        style={{
          left: dragView.x,
          top: dragView.y,
          width: dragView.width,
          minHeight: dragView.height,
          transform: dragView.phase === "armed" ? "scale(1.02)" : undefined,
        }}
      >
        {dragView.preview}
      </div>
      {dragView.phase === "dragging" && dragView.canDelete && (
        <div
          data-drag-delete-zone
          role="status"
          aria-label={
            dragView.deleteHint
              ? `Drag here to delete. ${dragView.deleteHint}`
              : "Drag here to delete"
          }
          className={`pointer-events-none fixed bottom-safe-offset-4 z-50 flex flex-col items-center justify-center gap-0.5 rounded-2xl px-3 py-3 text-center text-white shadow-2xl transition-colors ${
            dragView.overDelete
              ? "bg-red-800 ring-2 ring-white"
              : "bg-red-700"
          }`}
          style={{
            left: dragView.anchor.left + 8,
            width: Math.max(160, dragView.anchor.width - 16),
            minHeight: 72,
          }}
        >
          <span className="flex items-center gap-2 text-base font-bold">
            <Trash2 size={18} aria-hidden /> Drag here to delete
          </span>
          {dragView.deleteHint && (
            <span className="text-xs font-medium text-red-100">
              {dragView.deleteHint}
            </span>
          )}
        </div>
      )}
    </>
  ) : null;

  return {
    arranging,
    setArranging,
    draggingId: dragView?.id ?? null,
    draggingGroup: dragView?.group ?? null,
    orderFor,
    rowProps,
    move,
    dragClone,
  };
}

/**
 * Inline rename box that replaces a sidebar item's title after a
 * still long-press. Prefilled with the current title, selected.
 * Enter or blur commits (async: server errors stay inline and keep
 * the box open), Escape cancels without committing.
 *
 * `className` carries the displayed title's own typography (family,
 * size, weight, letter-spacing, case, colour) and replaces the
 * default type classes wholesale, so entering/leaving edit never
 * changes the font — e.g. a sidebar heading keeps its stylish
 * mono caps while being renamed.
 */
export function InlineRenameInput({
  initial,
  ariaLabel,
  inputProps,
  className = "text-base font-medium text-[var(--text)]",
  onCommit,
  onCancel,
}: {
  initial: string;
  ariaLabel: string;
  /** Server field limits (FIELDS spread) for the action this feeds. */
  inputProps?: Record<string, unknown>;
  /** Typography of the title being replaced; replaces the defaults. */
  className?: string;
  onCommit: (value: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const settledRef = useRef(false);

  const commit = async () => {
    if (settledRef.current || saving) return;
    const next = value.trim();
    if (!next) {
      setError("Write a title first — or press Escape to keep the old one.");
      return;
    }
    if (next === initial) {
      settledRef.current = true;
      onCancel();
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onCommit(next);
      settledRef.current = true;
    } catch (e) {
      setSaving(false);
      setError(e instanceof Error ? e.message : "Couldn't rename that.");
    }
  };

  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <input
        {...inputProps}
        data-reorder-ignore
        autoFocus
        aria-label={ariaLabel}
        value={value}
        disabled={saving}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setValue(e.target.value);
          setError("");
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void commit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            settledRef.current = true;
            onCancel();
          }
        }}
        onBlur={() => void commit()}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className={`min-w-0 flex-1 rounded-lg border border-[var(--accent)] bg-[var(--raised)] px-2 py-1 outline-none ${className}`}
      />
      {error && (
        <span role="alert" className="px-1 pt-0.5 text-xs" style={{ color: "var(--danger)" }}>
          {error}
        </span>
      )}
      {saving && <span className="px-1 pt-0.5 text-xs text-[var(--dim)]">Saving…</span>}
    </span>
  );
}

/** Bar shown while reorganising: what to do + Done. */
export function ReorderBar({
  label,
  hint,
  onDone,
}: {
  label: string;
  hint: string;
  onDone: () => void;
}) {
  return (
    <div
      className="mx-2 mb-2 flex items-center gap-2 rounded-[var(--radius)] border border-[var(--accent)] bg-[var(--surface)] px-3 py-2"
      role="group"
      aria-label={`Reorganise ${label}`}
    >
      <span className="min-w-0 flex-1 text-xs font-semibold text-[var(--text)]">
        Reorganising — {hint}
      </span>
      <button
        type="button"
        aria-label={`Done reorganising ${label}`}
        className="flex shrink-0 items-center gap-1 rounded-full bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--on-accent)]"
        onClick={onDone}
      >
        <Check size={13} /> Done
      </button>
    </div>
  );
}

/** ↑/↓ move buttons shown on a row while reorganising (keyboard path). */
export function ReorderMoveButtons({
  label,
  canMoveUp,
  canMoveDown,
  onMoveUp,
  onMoveDown,
}: {
  label: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
}) {
  const btn =
    "flex h-8 w-7 items-center justify-center rounded-full border border-[var(--border)] text-[var(--text)] disabled:opacity-30";
  return (
    <span className="flex shrink-0 items-center gap-1" data-reorder-control>
      <button
        type="button"
        aria-label={`Move ${label} up`}
        className={btn}
        disabled={!canMoveUp}
        onClick={onMoveUp}
      >
        <ChevronUp size={14} />
      </button>
      <button
        type="button"
        aria-label={`Move ${label} down`}
        className={btn}
        disabled={!canMoveDown}
        onClick={onMoveDown}
      >
        <ChevronDown size={14} />
      </button>
    </span>
  );
}
