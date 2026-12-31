import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useMutation } from "@tanstack/react-query";
import {
  Archive,
  ArrowLeft,
  ChevronDown,
  ArrowRight,
  Info,
  LayoutGrid,
  List,
  Maximize2,
  MessageCircle,
  MoreHorizontal,
  Pin,
} from "lucide-react";
import { api } from "./api";
import {
  KIND_META,
  NodeGlyph,
  clampRowWidth,
  folderPath,
  isMainChat,
  loomClothIdOf, loomTierOf,
  metaNum,
  metaStr,
  nodeArt,
  nodeDisplayTitle,
  tileShows,
  tileSize,
  timeAgo,
  useHub,
  type Node
} from "./shared";

// ------------------------------------------------------------ view toggle

export type ViewMode = "grid" | "list";

export function useViewMode(key: string, fallback: ViewMode): [ViewMode, (v: ViewMode) => void] {
  const [view, setView] = useState<ViewMode>(() => {
    try {
      const v = localStorage.getItem(`muse-view-${key}`);
      return v === "grid" || v === "list" ? v : fallback;
    } catch {
      return fallback;
    }
  });
  const set = useCallback(
    (v: ViewMode) => {
      setView(v);
      try {
        localStorage.setItem(`muse-view-${key}`, v);
      } catch {
        // storage unavailable; view just won't persist
      }
    },
    [key],
  );
  return [view, set];
}

export function ViewToggle({
  view,
  onChange,
  label,
}: {
  view: ViewMode;
  onChange: (v: ViewMode) => void;
  label: string;
}) {
  return (
    <div
      className="flex shrink-0 overflow-hidden rounded-full border border-[var(--border)]"
      role="group"
      aria-label={`${label} view`}
    >
      <button
        type="button"
        aria-label={`${label}: grid view`}
        aria-pressed={view === "grid"}
        className={`grid h-10 w-10 place-items-center ${view === "grid" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--dim)]"}`}
        onClick={() => onChange("grid")}
      >
        <LayoutGrid size={17} aria-hidden />
      </button>
      <button
        type="button"
        aria-label={`${label}: list view`}
        aria-pressed={view === "list"}
        className={`grid h-10 w-10 place-items-center ${view === "list" ? "bg-[var(--accent)] text-[var(--on-accent)]" : "text-[var(--dim)]"}`}
        onClick={() => onChange("list")}
      >
        <List size={17} aria-hidden />
      </button>
    </div>
  );
}

// ------------------------------------------- row width resize handle
//
// Bottom-right handle that drags a row to less than full width
// (35-100% of its container). Pointer capture + touch-action:none so
// it works with a finger on the moto, not only a mouse; arrow keys
// when focused. The anchor is the closest [data-resizable-row]
// ancestor; its parent is the width container. Used by thread rows
// (TileGrid list view) and cloth/tapestry rows alike — same handle,
// same persistence shape (a percent, stored server-side).

export function RowWidthHandle({
  label,
  pct,
  onPreview,
  onCommit,
  visible = true,
  onFocus,
}: {
  label: string;
  pct: number;
  onPreview: (pct: number | null) => void;
  onCommit: (pct: number) => void;
  /** Only the held (long-pressed) row shows its resize button;
   *  keyboard focus reveals and arms it the same way. */
  visible?: boolean;
  onFocus?: () => void;
}) {
  const [active, setActive] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startWidthPx: number;
    containerW: number;
    lastPct: number;
    moved: boolean;
  } | null>(null);

  return (
    <button
      type="button"
      data-resize-handle
      aria-label={`Resize ${label} width, currently ${pct} percent. Drag to resize, or focus and use left and right arrow keys.`}
      title="Drag to resize width"
      className={`absolute bottom-0 right-0 z-20 flex h-10 w-10 cursor-ew-resize touch-none items-end justify-end rounded-br-[10px] rounded-tl-[10px] p-1.5 shadow-sm ${
        active
          ? "bg-[var(--accent)] text-[var(--on-accent)]"
          : "bg-[var(--accent)] text-[var(--on-accent)]"
      } ${visible ? "" : "pointer-events-none opacity-0 focus:pointer-events-auto focus:opacity-100"}`}
      onFocus={onFocus}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        e.stopPropagation();
        e.preventDefault();
        const anchor = (e.currentTarget as HTMLElement).closest<HTMLElement>(
          "[data-resizable-row]",
        );
        const parent = anchor?.parentElement;
        if (!anchor || !parent) return;
        const parentStyle = getComputedStyle(parent);
        const containerW =
          parent.clientWidth -
          parseFloat(parentStyle.paddingLeft || "0") -
          parseFloat(parentStyle.paddingRight || "0");
        if (containerW <= 0) return;
        dragRef.current = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startWidthPx: anchor.getBoundingClientRect().width,
          containerW,
          lastPct: pct,
          moved: false,
        };
        setActive(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Capture is best-effort; move/up still fire on the handle.
        }
      }}
      onPointerMove={(e) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== e.pointerId) return;
        const dx = e.clientX - drag.startX;
        if (Math.abs(dx) > 3) drag.moved = true;
        if (!drag.moved) return;
        e.preventDefault();
        const next = clampRowWidth(
          ((drag.startWidthPx + dx) / drag.containerW) * 100,
        );
        drag.lastPct = next;
        onPreview(next);
      }}
      onPointerUp={(e) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== e.pointerId) return;
        dragRef.current = null;
        setActive(false);
        if (drag.moved && drag.lastPct !== pct) onCommit(drag.lastPct);
        onPreview(null);
      }}
      onPointerCancel={() => {
        dragRef.current = null;
        setActive(false);
        onPreview(null);
      }}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onKeyDown={(e) => {
        const next =
          e.key === "ArrowRight"
            ? clampRowWidth(pct + 5)
            : e.key === "ArrowLeft"
              ? clampRowWidth(pct - 5)
              : null;
        if (next === null) return;
        e.preventDefault();
        e.stopPropagation();
        if (next !== pct) onCommit(next);
      }}
    >
      <Maximize2 size={15} aria-hidden />
    </button>
  );
}

// -------------------------------------- drag onto a drop target (touch)
//
// Pointer-based drag for filing things into containers: drag a
// thread onto a cloth, a cloth onto a tapestry. Window-level
// move/up tracking, edge auto-scroll, a floating label chip, and
// the valid target under the finger highlighted (.drop-target-on).
// HTML5 drag-and-drop never fires for touch, so this is pointer
// events only — it works with a finger on the moto.

export interface DragChip {
  x: number;
  y: number;
  label: string;
}

export function DragChipView({ chip }: { chip: DragChip | null }) {
  if (!chip) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed z-50 max-w-[70vw] -translate-x-1/2 -translate-y-[130%] truncate rounded-full bg-[var(--text)] px-3 py-1.5 text-xs font-semibold text-[var(--bg)] shadow-xl"
      style={{ left: chip.x, top: chip.y }}
    >
      {chip.label}
    </div>
  );
}

export function highlightDropTarget(
  prev: HTMLElement | null,
  next: HTMLElement | null,
): HTMLElement | null {
  if (prev === next) return prev;
  prev?.classList.remove("drop-target-on");
  next?.classList.add("drop-target-on");
  return next;
}

/** True when the pointer is in an element's centre zone (the
 *  middle `frac` on both axes). Dragging a cloth/thread over a
 *  cloth's centre nests/files into it; over its edges it slots
 *  in beside it instead, rearranging the grid to make room. */
export function inCentreZone(
  el: HTMLElement,
  x: number,
  y: number,
  frac = 0.52,
): boolean {
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return false;
  const mx = (r.width * (1 - frac)) / 2;
  const my = (r.height * (1 - frac)) / 2;
  return (
    x >= r.left + mx && x <= r.right - mx && y >= r.top + my && y <= r.bottom - my
  );
}

export function startTargetDrag(opts: {
  pointerId: number;
  startX: number;
  startY: number;
  label: string;
  /** Selector for candidate drop targets under the pointer. */
  selector: string;
  isValid: (el: HTMLElement) => boolean;
  /** Full target resolution (e.g. cloth vs. drag-out background),
   *  overriding selector/isValid when supplied. */
  resolveTarget?: (x: number, y: number) => HTMLElement | null;
  onDrop: (el: HTMLElement) => void;
  onChip: (chip: DragChip | null) => void;
  /** Fired once the drag actually moves (past tap threshold). */
  onActive?: () => void;
  /** Full move/drop handling (extract-out drags): onDragMove
   *  returns the element to highlight (or null); onDragDrop
   *  returns true when it committed the drop itself. When
   *  supplied they replace resolveTarget/onDrop. */
  onDragMove?: (x: number, y: number) => HTMLElement | null;
  onDragDrop?: (x: number, y: number) => boolean;
  onEnd?: (dropped: boolean) => void;
}): void {
  let active = false;
  let highlighted: HTMLElement | null = null;
  let lastX = opts.startX;
  let lastY = opts.startY;
  let scrollTimer: number | null = null;
  const blockScroll = (e: TouchEvent) => e.preventDefault();

  const targetAt = (x: number, y: number): HTMLElement | null => {
    if (opts.resolveTarget) return opts.resolveTarget(x, y);
    const el = document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>(opts.selector);
    return el && opts.isValid(el) ? el : null;
  };

  const track = (x: number, y: number) => {
    lastX = x;
    lastY = y;
    opts.onChip({ x, y, label: opts.label });
    highlighted = highlightDropTarget(
      highlighted,
      opts.onDragMove ? opts.onDragMove(x, y) : targetAt(x, y),
    );
  };

  // Edge auto-scroll that keeps going while the finger is held
  // at the edge, re-tracking after each scroll so the insertion
  // slot follows the content moving under a still finger —
  // dragging out to a place below the fold never stalls.
  const autoScroll = () => {
    if (!active) return;
    const dy =
      lastY < 90 ? -14 : lastY > window.innerHeight - 110 ? 14 : 0;
    if (dy !== 0) {
      window.scrollBy(0, dy);
      track(lastX, lastY);
    }
  };

  const cleanup = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    document.removeEventListener("touchmove", blockScroll);
    if (scrollTimer !== null) window.clearInterval(scrollTimer);
    scrollTimer = null;
    highlighted = highlightDropTarget(highlighted, null);
    opts.onChip(null);
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== opts.pointerId) return;
    if (!active) {
      if (Math.hypot(e.clientX - opts.startX, e.clientY - opts.startY) < 8) {
        return;
      }
      active = true;
      document.addEventListener("touchmove", blockScroll, { passive: false });
      if (navigator.vibrate) navigator.vibrate(15);
      scrollTimer = window.setInterval(autoScroll, 16);
      opts.onActive?.();
    }
    e.preventDefault();
    track(e.clientX, e.clientY);
  };

  const finish = (e: PointerEvent, commit: boolean) => {
    if (e.pointerId !== opts.pointerId) return;
    const wasActive = active;
    // pointercancel (browser scroll-takeover, palm rejection,
    // OS gesture) ABORTS the drag: nothing drops, files or
    // nests at the last tracked place. Only a real pointerup
    // commits. onEnd(false) lets callers clear previews.
    const x = e.clientX;
    const y = e.clientY;
    const target =
      commit && wasActive && !opts.onDragDrop ? targetAt(x, y) : null;
    cleanup();
    if (wasActive) {
      // Swallow the click this drag would otherwise fire on release.
      const swallow = (ev: Event) => {
        ev.preventDefault();
        ev.stopPropagation();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      window.setTimeout(
        () => window.removeEventListener("click", swallow, { capture: true }),
        350,
      );
    }
    let dropped = false;
    if (commit && wasActive && opts.onDragDrop) dropped = opts.onDragDrop(x, y);
    else if (target) {
      opts.onDrop(target);
      dropped = true;
    }
    opts.onEnd?.(dropped);
  };

  const onUp = (e: PointerEvent) => finish(e, true);
  const onCancel = (e: PointerEvent) => finish(e, false);

  window.addEventListener("pointermove", onMove, { passive: false });
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onCancel);
}

// ------------------------------------------------------------ held item
//
// One item is "held" at a time across every grid and nested
// miniature list: long-press picks it up (border + its resize
// button appear on that item only), dragging moves it, and
// releasing after a still long-press leaves it held so its
// resize button stays reachable. Tapping elsewhere or Escape
// lets go — there is no reorganise mode and no Done module.
// Arming an item announces it so every other grid lets go.

export const HELD_ITEM_EVENT = "mwa-held-item";

export function announceHeldItem(key: string): void {
  window.dispatchEvent(new CustomEvent<string>(HELD_ITEM_EVENT, { detail: key }));
}

// ------------------------------------------------------------ tile tab
//
// The cloth/tapestry folder's chrome (2026-12-30, corrected
// same day: arrow tabs are for cloths and tapestries only —
// threads are the base and keep the old way, below). A little
// ∨ tab hangs from the top centre of the folder border; the
// face stays clean, its contents inside the border. Tapping
// the tab expands the full title and the folder's icons
// downward out of the tab as an overlay panel. Long-pressing
// the title — the folder name or the panel title — picks the
// folder up to move it, and the held item's resize button
// appears for resizing; a quick tap on the title talks to the
// folder. One panel open at a time; picking anything up,
// tapping elsewhere, or Escape retracts it. (Non-thread node
// tiles in other collections use the same tab; thread tiles
// never do — they persistently show title, buttons and icon,
// and long-press anywhere on them picks them up.)

export const TILE_TAB_EVENT = "mwa-tile-tab";
export const TILE_PICKED_UP_EVENT = "mwa-tile-picked-up";

export function announceTilePickedUp(): void {
  window.dispatchEvent(new Event(TILE_PICKED_UP_EVENT));
}

export function TileTab({
  label,
  title,
  onTitleClick,
  titleHint,
  meta,
  tiny = false,
  prominent = false,
  children,
}: {
  /** Item name for accessible labels. */
  label: string;
  title: ReactNode;
  onTitleClick?: () => void;
  titleHint?: string;
  meta?: ReactNode;
  tiny?: boolean;
  /** Quarter-cell condensed folder: the tab is the only route
   *  to the title/icons panel, so it renders bigger and in the
   *  accent colour instead of reading as a border notch
   *  (Dayne on the moto, 2026-12-31: the quarter cell "just
   *  has the loom button"). */
  prominent?: boolean;
  /** The item's icons, centred under the title. */
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const rootRef = useRef<HTMLSpanElement>(null);
  const panelRef = useRef<HTMLSpanElement>(null);
  const instanceId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const panelW = tiny ? 172 : 212;

  useEffect(() => {
    const onTab = (e: Event) => {
      const key = (e as CustomEvent<string>).detail;
      if (typeof key === "string" && key !== instanceId) setOpen(false);
    };
    const onPickup = () => setOpen(false);
    window.addEventListener(TILE_TAB_EVENT, onTab);
    window.addEventListener(TILE_PICKED_UP_EVENT, onPickup);
    return () => {
      window.removeEventListener(TILE_TAB_EVENT, onTab);
      window.removeEventListener(TILE_PICKED_UP_EVENT, onPickup);
    };
  }, [instanceId]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      if (
        rootRef.current &&
        !rootRef.current.contains(target) &&
        !panelRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    // The panel is portalled fixed under the tab; scrolling
    // would leave it hanging over the wrong cell, so retract.
    const onScroll = () => setOpen(false);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open]);

  // The panel expands downward from the tab as a fixed portal,
  // so a cloth's overflow never clips it and it can overlay
  // neighbouring cells. Keep it on screen: shift inward at the
  // edges, and flip above the tab only when there is no room
  // below.
  useLayoutEffect(() => {
    if (!open || !rootRef.current) {
      setPos(null);
      return;
    }
    const rect = rootRef.current.getBoundingClientRect();
    const width = Math.min(panelW, window.innerWidth - 16);
    const left = Math.min(
      Math.max(8, rect.left + rect.width / 2 - width / 2),
      window.innerWidth - width - 8,
    );
    const panelH = panelRef.current?.offsetHeight ?? 150;
    const top =
      rect.bottom + panelH > window.innerHeight - 8 &&
      rect.top - panelH > 8
        ? rect.top - panelH
        : rect.bottom;
    setPos((prev) =>
      prev && prev.left === left && prev.top === top ? prev : { left, top },
    );
  }, [open, panelW]);

  const titleCls =
    "font-display block w-full cursor-grab px-1 py-0.5 text-center text-[13px] font-bold leading-tight text-[var(--text)] active:cursor-grabbing";
  return (
    <span
      ref={rootRef}
      className="absolute left-1/2 top-0 z-40 flex -translate-x-1/2 flex-col items-center"
    >
      <button
        type="button"
        data-no-longpress
        aria-expanded={open}
        aria-label={
          open
            ? `Hide title and actions for ${label}`
            : `Show title and actions for ${label}`
        }
        title={open ? "Hide title and actions" : "Title and actions"}
        className={`grid place-items-center rounded-b-[10px] border border-t-0 shadow-sm ${
          prominent
            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]"
            : "border-[var(--border)] bg-[var(--raised)]/95 text-[var(--dim)]"
        }`}
        style={{
          minHeight: 0,
          minWidth: 0,
          width: prominent ? 32 : tiny ? 30 : 38,
          height: prominent ? 15 : tiny ? 15 : 18,
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          if (!open) {
            window.dispatchEvent(
              new CustomEvent<string>(TILE_TAB_EVENT, { detail: instanceId }),
            );
          }
          setOpen((v) => !v);
        }}
      >
        <ChevronDown
          size={prominent ? 14 : tiny ? 12 : 14}
          aria-hidden
          className={`transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open &&
        createPortal(
        <span
          ref={panelRef}
          role="group"
          aria-label={`${label} title and actions`}
          className="tile-tab-expand fixed z-[90] flex flex-col items-center rounded-[12px] border border-[var(--border)] bg-[var(--raised)] p-2 shadow-xl"
          style={{
            width: panelW,
            maxWidth: "calc(100vw - 16px)",
            left: pos?.left ?? -9999,
            top: pos?.top ?? -9999,
            visibility: pos ? "visible" : "hidden",
          }}
          onPointerDown={(e) => {
            // The title is the long-press handle: its press must
            // bubble to the grid/miniature gesture. Everything
            // else in the panel is just taps.
            if (!(e.target as HTMLElement).closest("[data-tile-title]")) {
              e.stopPropagation();
            }
          }}
          onClickCapture={(e) => {
            const target = e.target as HTMLElement;
            if (
              target.closest("button") &&
              !target.closest("[data-tile-title]")
            ) {
              window.setTimeout(() => setOpen(false), 0);
            }
          }}
        >
          {onTitleClick ? (
            <button
              type="button"
              data-tile-title
              aria-label={titleHint ?? `Open ${label}`}
              title={
                titleHint ??
                `Tap to open · long-press to move or resize`
              }
              className={titleCls}
              style={{ minHeight: 0 }}
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                onTitleClick();
              }}
            >
              {title}
            </button>
          ) : (
            <span
              data-tile-title
              title="Long-press to move or resize"
              className={titleCls}
            >
              {title}
            </span>
          )}
          {meta}
          {children && (
            <span className="mt-1.5 flex items-center justify-center gap-1.5">
              {children}
            </span>
          )}
        </span>,
        document.body,
        )}
    </span>
  );
}

// ---------------------------------------------------------- cell bounce
//
// Cells bounce a little when resized or repositioned: a FLIP
// glide from the old slot with a small overshoot past the new
// one and a 2% scale settle, instead of teleporting or sliding
// flat. Reduced motion lands instantly.

export function bounceCell(el: HTMLElement, dx = 0, dy = 0): void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (const a of el.getAnimations()) a.cancel();
  el.animate(
    [
      { transform: `translate(${dx}px, ${dy}px) scale(1)` },
      {
        transform: `translate(${-dx * 0.07}px, ${-dy * 0.07}px) scale(1.02)`,
        offset: 0.68,
      },
      { transform: "translate(0px, 0px) scale(0.995)", offset: 0.86 },
      { transform: "translate(0px, 0px) scale(1)" },
    ],
    { duration: 340, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
  );
}

/** FLIP-bounce every cell in a container whose slot or size
 *  changed under `key` (order + spans). A changed item set
 *  (filter/search) or a reset (view switch) just re-baselines —
 *  only repositioning/resizing the same cells bounces them. */
export function useFlipBounce(
  container: HTMLElement | null,
  key: string,
  selector: string,
  resetKey: string,
  animateSetChange = false,
): void {
  const prevRef = useRef(
    new Map<string, { left: number; top: number; width: number; height: number }>(),
  );
  const prevKeyRef = useRef<string | null>(null);
  const prevResetRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!container) return;
    const els = Array.from(container.querySelectorAll<HTMLElement>(selector));
    const next = new Map<
      string,
      { left: number; top: number; width: number; height: number }
    >();
    for (const el of els) {
      const id = el.dataset.tileId ?? el.dataset.miniKey ?? "";
      if (!id) continue;
      next.set(id, {
        left: el.offsetLeft,
        top: el.offsetTop,
        width: el.offsetWidth,
        height: el.offsetHeight,
      });
    }
    const sameSet =
      prevRef.current.size === next.size &&
      [...next.keys()].every((id) => prevRef.current.has(id));
    const animate =
      prevKeyRef.current !== null &&
      prevKeyRef.current !== key &&
      prevResetRef.current === resetKey &&
      (sameSet || animateSetChange);
    if (animate) {
      let displaced = 0;
      for (const el of els) {
        const id = el.dataset.tileId ?? el.dataset.miniKey ?? "";
        const prev = prevRef.current.get(id);
        const pos = next.get(id);
        if (!prev || !pos) continue;
        const dx = prev.left - pos.left;
        const dy = prev.top - pos.top;
        const resized = prev.width !== pos.width || prev.height !== pos.height;
        if (dx === 0 && dy === 0 && !resized) continue;
        displaced += 1;
        if (displaced > 16) break;
        bounceCell(el, dx, dy);
      }
    }
    prevRef.current = next;
    prevKeyRef.current = key;
    prevResetRef.current = resetKey;
  }, [container, key, selector, resetKey, animateSetChange]);
}

// --------------------------------------------------------------- tile grid
//
// Natural long-press, no reorganise mode (2026-12-30): threads
// are the base — long-press anywhere on a thread and it is
// held, bottom-right-corner long-press resizing in the same
// gesture, the old way. Cloths/tapestries are the exception:
// long-press the folder's title — its name label, or the title
// in the panel its top-centre ∨ tab expands downward — to pick
// it up (titleHandleOnly, per item). Either way the only
// border in the grid draws around the held cell, and that
// item's own drag-to-resize button (bottom-right, sized to the
// item) plus move buttons appear on it alone. Drag while
// holding to reorder, file into a cloth/tapestry, or drop on
// the grid background to move out; releasing after a drag
// drops it and lets go. Releasing after a still long-press
// leaves it held so the resize button can be grabbed next;
// tapping anywhere else (or Escape) lets go. Nothing is added
// above the grid — no information module, no Done button — so
// the grid never shifts under the finger. Cells have slight
// rounded corners and minimal padding (3px gaps); the held
// cell's outline is the only border drawn, and cells bounce a
// little when resized or repositioned (useFlipBounce).
//
// Gesture engine notes (why the first version failed on the moto):
// - The old handler ignored presses starting on buttons, which is most of
//   a tile's surface, so long-press usually never started.
// - Drag used transform on the in-flow tile while live-reordering moved
//   its grid slot, so the tile jumped away from the finger. Now the
//   dragged tile is a clone following the pointer and its slot is
//   a placeholder that moves through the order.
// - Move/up are tracked on window, not the tile, and scrolling is blocked
//   with a non-passive touchmove preventDefault once a gesture activates
//   (touch-action:none on tiles would make the page unscrollable).

export interface TileItem {
  id: number;
  w: number;
  h: number;
}

interface PressState {
  id: number;
  pointerId: number;
  startX: number;
  startY: number;
  mode: "drag" | "resize";
  /** Grabbed the held item's visible handle: movement resizes at
   *  once. A corner press on an unheld tile must long-press first,
   *  so a scroll starting in the corner still scrolls. */
  immediateResize: boolean;
  startW: number;
  startH: number;
  rect: { left: number; top: number; width: number; height: number };
  grabDX: number;
  grabDY: number;
  timer: number | null;
  activated: boolean;
  /** Furthest the pointer travelled: a drag that moved lets go on
   *  release; a still long-press stays held. */
  travelled: number;
  cellW: number;
  cellH: number;
  lastX: number;
  lastY: number;
}

interface DragView {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

// Double-resolution spans: tile w/h run 0.5-4 / 0.5-3 in half
// steps over a half-size cell grid (4/6/8 half-columns by
// breakpoint), so a tile can shrink to half the old floor width
// and height. Half-rows are container-relative (100cqw / half-
// columns) so a 1x1 tile is exactly square at every width — a
// thread's current width with the equivalent height — and a
// 0.5x0.5 tile is a square quarter cell. Keys are half-units (w*2).
const COL_SPAN: Record<number, string> = {
  1: "col-span-1",
  2: "col-span-2",
  3: "col-span-3",
  4: "col-span-4",
  5: "col-span-4 sm:col-span-5",
  6: "col-span-4 sm:col-span-6",
  7: "col-span-4 sm:col-span-6 lg:col-span-7",
  8: "col-span-4 sm:col-span-6 lg:col-span-8",
};
// 3-wide variant (chats grid, 2026-12-30): 3 units across on a
// phone (6 half-columns), 4 on sm, 5 on lg. A 1-wide tile is a
// third of the row; 0.5 is half that again.
const COL_SPAN_3: Record<number, string> = {
  1: "col-span-1",
  2: "col-span-2",
  3: "col-span-3",
  4: "col-span-4",
  5: "col-span-5",
  6: "col-span-6",
  7: "col-span-6 sm:col-span-7",
  8: "col-span-6 sm:col-span-8",
};
const ROW_SPAN: Record<number, string> = {
  1: "row-span-1",
  2: "row-span-2",
  3: "row-span-3",
  4: "row-span-4",
  5: "row-span-5",
  6: "row-span-6",
};
const LONG_PRESS_MS = 360;
const RESIZE_PRESS_MS = 300;
/** Bottom-right corner zone that long-presses into resize; matches the
 *  held item's resize button hit area. */
const HANDLE_ZONE = 44;

export function TileGrid<T extends TileItem>({
  items,
  view,
  arrange = true,
  arrangeSignal = 0,
  onReorder,
  onResize,
  renderTile,
  label,
  normalizeOrder,
  rowWidthOf,
  onRowWidth,
  itemLabel,
  externalDrop,
  units = 2,
  animateLayout = false,
  titleHandleOnly = false,
}: {
  items: T[];
  view: ViewMode;
  /** Grid width in tile units on a phone: 2 (default) or 3. */
  units?: 2 | 3;
  /** Long-press drag/resize enabled. */
  arrange?: boolean;
  /** Increment to hold the first tile from outside the grid
   *  (Threads' Reorganise/Arrange entries — the no-long-press
   *  route to the held item's move/resize buttons). */
  arrangeSignal?: number;
  onReorder: (ids: number[]) => void;
  onResize: (item: T, w: number, h: number) => void;
  /** `arranging` is true only for the actively held item. */
  renderTile: (item: T, ctx: { w: number; h: number; arranging: boolean }) => ReactNode;
  label: string;
  /** List view only: each row's width percent (35-100). When set,
   *  rows render at that width and the held row shows a
   *  bottom-right resize handle, so a thread can sit at less
   *  than full width. */
  rowWidthOf?: (item: T) => number;
  onRowWidth?: (item: T, pct: number) => void;
  itemLabel?: (item: T) => string;
  /** Pickup only by long-pressing the item's title (name label
   *  or tab-panel title) — cloths/tapestries in the chats
   *  grid/list, passed per item; threads long-press anywhere.
   *  Once held, the whole cell drags and its resize button
   *  resizes. */
  titleHandleOnly?: boolean | ((item: T) => boolean);
  /** An extract-out drag from a nested miniature is inserting a
   *  preview slot into this grid: animate tiles gliding to make
   *  room for it (FLIP), same as during this grid's own drags. */
  animateLayout?: boolean;
  /** Dragging a tile onto a matching element outside its slot
   *  (e.g. a thread onto a cloth's centre to file it) highlights
   *  it and drops there instead of reordering; over a cloth's
   *  edges it reorders beside it. resolveTarget overrides
   *  selector/isValid, and may return { el, block: true } for a
   *  no-op zone (the item's current home): highlighted, reorder
   *  paused, and dropping there restores the starting order. */
  externalDrop?: {
    selector: string;
    isValid: (item: T, el: HTMLElement) => boolean;
    onDrop: (item: T, el: HTMLElement) => void;
    resolveTarget?: (
      item: T,
      x: number,
      y: number,
    ) => HTMLElement | { el: HTMLElement | null; block?: boolean } | null;
  };
  /** Fixed-block rules (Chats pin block): applied to the live drag
   *  order and every commit, so a locked tile snaps back instead of
   *  ever landing outside its block. */
  normalizeOrder?: (ids: number[]) => number[];
}) {
  const [heldId, setHeldId] = useState<number | null>(null);
  const [order, setOrderState] = useState<number[] | null>(null);
  const [dragView, setDragView] = useState<DragView | null>(null);
  const [resizeView, setResizeView] = useState<{ id: number; w: number; h: number } | null>(null);
  const [pendingSizes, setPendingSizes] = useState<Record<number, { w: number; h: number }>>({});
  const [pendingRowWidths, setPendingRowWidths] = useState<Record<number, number>>({});
  const [previewRowWidth, setPreviewRowWidth] = useState<{ id: number; pct: number } | null>(null);
  const dropTargetRef = useRef<HTMLElement | null>(null);
  const dropBlockedRef = useRef(false);
  const tileElsRef = useRef(new Map<number, HTMLElement>());
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const instanceId = useId().replace(/[^a-zA-Z0-9]/g, "");

  const containerRef = useRef<HTMLDivElement>(null);
  const pressRef = useRef<PressState | null>(null);
  const orderRef = useRef<number[] | null>(null);
  const initialOrderRef = useRef<number[]>([]);
  const heldRef = useRef<number | null>(null);
  const itemsRef = useRef(items);
  const viewRef = useRef(view);
  const suppressClickUntilRef = useRef(0);
  const orderTimeoutRef = useRef<number | null>(null);
  const callbacksRef = useRef({ onReorder, onResize, normalizeOrder, onRowWidth, externalDrop });
  itemsRef.current = items;
  viewRef.current = view;
  callbacksRef.current = { onReorder, onResize, normalizeOrder, onRowWidth, externalDrop };

  const setOrder = useCallback((ids: number[] | null) => {
    orderRef.current = ids;
    setOrderState(ids);
  }, []);

  const hold = useCallback(
    (id: number | null) => {
      heldRef.current = id;
      setHeldId(id);
      if (id !== null) announceHeldItem(`${instanceId}:${id}`);
    },
    [instanceId],
  );

  // Another grid/miniature held an item: let go here. Escape and
  // a press outside this grid also let go — no Done module.
  useEffect(() => {
    const onHeld = (e: Event) => {
      const key = (e as CustomEvent<string>).detail;
      if (typeof key === "string" && !key.startsWith(`${instanceId}:`)) {
        heldRef.current = null;
        setHeldId(null);
      }
    };
    window.addEventListener(HELD_ITEM_EVENT, onHeld);
    return () => window.removeEventListener(HELD_ITEM_EVENT, onHeld);
  }, [instanceId]);

  useEffect(() => {
    if (heldId === null) return;
    const onPointerDown = (e: PointerEvent) => {
      const container = containerRef.current;
      if (container && e.target instanceof Node && !container.contains(e.target)) {
        hold(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") hold(null);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [heldId, hold]);

  // External hold entry (header Reorganise/Arrange): each
  // increment holds the first tile. The mount value is ignored so
  // a grid that mounts after the tap doesn't hold itself.
  const arrangeSignalRef = useRef(arrangeSignal);
  useEffect(() => {
    if (arrangeSignal === arrangeSignalRef.current) return;
    arrangeSignalRef.current = arrangeSignal;
    if (!arrange) return;
    const first = itemsRef.current[0];
    if (!first) return;
    hold(first.id);
    containerRef.current
      ?.querySelector<HTMLElement>(`[data-tile-id="${first.id}"]`)
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [arrangeSignal, arrange, hold]);

  const byId = new Map(items.map((i) => [i.id, i]));
  // Optimistic order override, merged with the prop order: an
  // item the override doesn't know yet (a just-created tile, or
  // the extract-out preview slot) takes its prop position
  // instead of being dumped at the bottom.
  const ordered: T[] = (() => {
    if (!order) return items;
    const result = order
      .map((id) => byId.get(id))
      .filter((i): i is T => Boolean(i));
    items.forEach((item, index) => {
      if (!order.includes(item.id)) {
        result.splice(Math.min(index, result.length), 0, item);
      }
    });
    return result;
  })();

  const sizeOf = useCallback(
    (item: T): { w: number; h: number } => {
      if (resizeView && resizeView.id === item.id) return { w: resizeView.w, h: resizeView.h };
      return pendingSizes[item.id] ?? { w: item.w, h: item.h };
    },
    [resizeView, pendingSizes],
  );

  const pctOf = useCallback(
    (item: T): number => {
      if (previewRowWidth && previewRowWidth.id === item.id) return previewRowWidth.pct;
      return pendingRowWidths[item.id] ?? (rowWidthOf ? rowWidthOf(item) : 100);
    },
    [previewRowWidth, pendingRowWidths, rowWidthOf],
  );

  // Cells bounce a little when resized or repositioned: any
  // same-set order/span/row-width change FLIP-glides displaced
  // cells with a small overshoot (dragging, extract-out preview
  // slots, move buttons, resize steps, keyboard resize alike).
  const layoutKey = ordered
    .map((i) => {
      const size = sizeOf(i);
      return `${i.id}:${size.w}x${size.h}:${view === "list" && onRowWidth ? pctOf(i) : ""}`;
    })
    .join(",");
  useFlipBounce(containerEl, layoutKey, "[data-tile-id]", view, animateLayout);

  // Server order caught up with our optimistic order: drop the override.
  useEffect(() => {
    if (order && items.map((i) => i.id).join(",") === order.join(",")) {
      setOrder(null);
    }
  }, [items, order, setOrder]);

  // Server size caught up: drop optimistic size overrides.
  useEffect(() => {
    setPendingSizes((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const item of items) {
        const pending = next[item.id];
        if (pending && pending.w === item.w && pending.h === item.h) {
          delete next[item.id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [items]);

  // Server row width caught up: drop optimistic overrides.
  useEffect(() => {
    if (!rowWidthOf) return;
    setPendingRowWidths((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const item of items) {
        if (next[item.id] !== undefined && next[item.id] === rowWidthOf(item)) {
          delete next[item.id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [items, rowWidthOf]);

  const commitRowWidth = useCallback((item: T, pct: number) => {
    setPendingRowWidths((prev) => ({ ...prev, [item.id]: pct }));
    callbacksRef.current.onRowWidth?.(item, pct);
    window.setTimeout(() => {
      setPendingRowWidths((prev) => {
        if (prev[item.id] === undefined) return prev;
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }, 10000);
  }, []);

  const commitOrder = useCallback(
    (rawIds: number[]) => {
      const ids = callbacksRef.current.normalizeOrder
        ? callbacksRef.current.normalizeOrder(rawIds)
        : rawIds;
      setOrder(ids);
      callbacksRef.current.onReorder(ids);
      if (orderTimeoutRef.current !== null) window.clearTimeout(orderTimeoutRef.current);
      // Safety net: if the server order never matches (filtered subset),
      // release the override after a while instead of pinning stale order.
      orderTimeoutRef.current = window.setTimeout(() => setOrder(null), 10000);
    },
    [setOrder],
  );

  const commitResize = useCallback((item: T, w: number, h: number) => {
    setPendingSizes((prev) => ({ ...prev, [item.id]: { w, h } }));
    callbacksRef.current.onResize(item, w, h);
    window.setTimeout(() => {
      setPendingSizes((prev) => {
        if (!prev[item.id]) return prev;
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }, 10000);
  }, []);

  const currentIds = useCallback((): number[] => {
    const ids = orderRef.current ?? itemsRef.current.map((i) => i.id);
    const present = new Set(itemsRef.current.map((i) => i.id));
    return [
      ...ids.filter((id) => present.has(id)),
      ...itemsRef.current.map((i) => i.id).filter((id) => !ids.includes(id)),
    ];
  }, []);

  const moveBy = useCallback(
    (id: number, delta: number) => {
      const ids = currentIds();
      const from = ids.indexOf(id);
      const to = from + delta;
      if (from < 0 || to < 0 || to >= ids.length) return;
      ids.splice(from, 1);
      ids.splice(to, 0, id);
      commitOrder(ids);
    },
    [commitOrder, currentIds],
  );

  // ---------------------------------------------------------- gestures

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
      hold(press.id);
      announceTilePickedUp();
      suppressClickUntilRef.current = Date.now() + 600;
      document.addEventListener("touchmove", blockScroll, { passive: false });
      if (navigator.vibrate) navigator.vibrate(15);
      const container = containerRef.current;
      if (press.mode === "drag") {
        initialOrderRef.current = currentIds();
        setOrder(initialOrderRef.current);
        if (container) {
          const cRect = container.getBoundingClientRect();
          setDragView({
            id: press.id,
            x: press.rect.left - cRect.left,
            y: press.rect.top - cRect.top,
            width: press.rect.width,
            height: press.rect.height,
          });
        }
      } else {
        setResizeView({ id: press.id, w: press.startW, h: press.startH });
      }
    },
    [blockScroll, currentIds, hold, setOrder],
  );

  const endPress = useCallback(
    (commit: boolean) => {
      const press = pressRef.current;
      pressRef.current = null;
      document.removeEventListener("touchmove", blockScroll);
      if (!press) return;
      if (press.timer !== null) window.clearTimeout(press.timer);
      if (!press.activated) return;
      suppressClickUntilRef.current = Date.now() + 400;
      if (press.mode === "drag") {
        setDragView(null);
        const dropEl = dropTargetRef.current;
        const blocked = dropBlockedRef.current;
        dropBlockedRef.current = false;
        dropTargetRef.current = highlightDropTarget(dropTargetRef.current, null);
        const ext = callbacksRef.current.externalDrop;
        const draggedItem = itemsRef.current.find((i) => i.id === press.id);
        if (commit && blocked) {
          // Dropped back on its current home: nothing moves,
          // starting order restored — no interruption, no dump
          // at the bottom.
          setOrder(initialOrderRef.current);
        } else if (commit && dropEl && ext && draggedItem && ext.isValid(draggedItem, dropEl)) {
          // Dropped on an external target (a cloth's centre):
          // file/nest it there and put the list order back how
          // it was.
          setOrder(initialOrderRef.current);
          ext.onDrop(draggedItem, dropEl);
        } else if (!commit) {
          // Cancelled (pointercancel): restore the starting
          // order — the preview rearrangement never commits.
          setOrder(initialOrderRef.current);
        } else {
          const ids = orderRef.current;
          if (ids && ids.join(",") !== initialOrderRef.current.join(",")) {
            commitOrder(ids);
          }
        }
        // A drag that actually travelled ends the hold on drop;
        // a still long-press stays held for its resize button.
        // The landed cell bounces a little as it settles.
        if (press.travelled > 12) {
          hold(null);
          const el = tileElsRef.current.get(press.id);
          if (el) window.requestAnimationFrame(() => bounceCell(el));
        }
      } else {
        setResizeView((current) => {
          if (commit && current && (current.w !== press.startW || current.h !== press.startH)) {
            const item = itemsRef.current.find((i) => i.id === press.id);
            if (item) commitResize(item, current.w, current.h);
          }
          return null;
        });
        // Resize keeps the hold: the button stays reachable for
        // another adjustment until a tap elsewhere lets go.
      }
    },
    [blockScroll, commitOrder, commitResize, hold, setOrder],
  );

  // Window-level tracking: the pointer can leave the tile mid-gesture.
  useEffect(() => {
    const trackDrag = (press: PressState, clientX: number, clientY: number) => {
      press.lastX = clientX;
      press.lastY = clientY;
      const container = containerRef.current;
      if (container) {
        const cRect = container.getBoundingClientRect();
        setDragView({
          id: press.id,
          x: clientX - cRect.left - press.grabDX,
          y: clientY - cRect.top - press.grabDY,
          width: press.rect.width,
          height: press.rect.height,
        });
      }
      const ext = callbacksRef.current.externalDrop;
      if (ext) {
        const draggedItem = itemsRef.current.find((i) => i.id === press.id);
        const resolved = draggedItem
          ? ext.resolveTarget
            ? ext.resolveTarget(draggedItem, clientX, clientY)
            : (() => {
                const candidate = document
                  .elementFromPoint(clientX, clientY)
                  ?.closest<HTMLElement>(ext.selector);
                return candidate && ext.isValid(draggedItem, candidate)
                  ? candidate
                  : null;
              })()
          : null;
        const targetEl =
          resolved instanceof HTMLElement ? resolved : (resolved?.el ?? null);
        dropBlockedRef.current =
          resolved instanceof HTMLElement ? false : Boolean(resolved?.block);
        dropTargetRef.current = highlightDropTarget(
          dropTargetRef.current,
          targetEl,
        );
        // A nest/file target or the current home pauses the
        // reorder placeholder; everywhere else (cloth edges,
        // thread tiles, grid background) the placeholder keeps
        // rearranging tiles to make room at the dragged place.
        if (targetEl || dropBlockedRef.current) return;
      }
      const under = document
        .elementFromPoint(clientX, clientY)
        ?.closest<HTMLElement>("[data-tile-id]");
      const overId = under ? Number(under.dataset.tileId) : NaN;
      if (Number.isFinite(overId) && overId !== press.id && under && container?.contains(under)) {
        const ids = currentIds();
        const from = ids.indexOf(press.id);
        const to = ids.indexOf(overId);
        if (from >= 0 && to >= 0 && from !== to) {
          ids.splice(from, 1);
          ids.splice(to, 0, press.id);
          setOrder(
            callbacksRef.current.normalizeOrder
              ? callbacksRef.current.normalizeOrder(ids)
              : ids,
          );
        }
      }
    };
    const onMove = (e: PointerEvent) => {
      const press = pressRef.current;
      if (!press || e.pointerId !== press.pointerId) return;
      const dx = e.clientX - press.startX;
      const dy = e.clientY - press.startY;
      press.travelled = Math.max(press.travelled, Math.hypot(dx, dy));
      if (!press.activated) {
        const dist = Math.hypot(dx, dy);
        if (press.immediateResize && dist > 4) {
          activate(press);
        } else if (press.mode === "drag" && heldRef.current === press.id && dist > 6) {
          // Already held (still long-press earlier, or Reorganise):
          // dragging it needs no second long-press.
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
      if (press.mode === "drag") {
        trackDrag(press, e.clientX, e.clientY);
      } else {
        // Handle drag: the first span change lands after ~35% of a cell
        // (half a phone-width cell felt like the handle did nothing),
        // then one span per cell after that. Cells are flush, so
        // there is no gap to add to the step.
        const steps = (delta: number, cell: number) =>
          delta >= 0
            ? Math.floor((delta + cell * 0.65) / cell)
            : -Math.floor((-delta + cell * 0.65) / cell);
        // Half-step resize: cellW/cellH are half-unit sizes, so
        // each step is 0.5 of a tile unit, floor 0.5.
        const w = Math.min(4, Math.max(0.5, press.startW + steps(dx, press.cellW) / 2));
        const h = Math.min(3, Math.max(0.5, press.startH + steps(dy, press.cellH) / 2));
        setResizeView((current) =>
          current && current.id === press.id && current.w === w && current.h === h
            ? current
            : { id: press.id, w, h },
        );
      }
    };
    // Edge auto-scroll that keeps going under a still finger at
    // the edge, re-tracking after each scroll so the placeholder
    // follows the tiles moving beneath it.
    const scrollTimer = window.setInterval(() => {
      const press = pressRef.current;
      if (!press?.activated || press.mode !== "drag") return;
      const dy =
        press.lastY < 90 ? -14 : press.lastY > window.innerHeight - 110 ? 14 : 0;
      if (dy === 0) return;
      window.scrollBy(0, dy);
      trackDrag(press, press.lastX, press.lastY);
    }, 16);
    const onUp = (e: PointerEvent) => {
      const press = pressRef.current;
      if (!press || e.pointerId !== press.pointerId) return;
      endPress(true);
    };
    const onCancel = (e: PointerEvent) => {
      const press = pressRef.current;
      if (!press || e.pointerId !== press.pointerId) return;
      // pointercancel aborts: drag/resize previews revert,
      // nothing commits. Only pointerup commits.
      endPress(false);
    };
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.clearInterval(scrollTimer);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, [activate, currentIds, endPress, setOrder]);

  const onTilePointerDown = (
    e: ReactPointerEvent,
    item: T,
    opts?: { forceResize?: boolean; tileEl?: HTMLElement },
  ) => {
    if (!arrange) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (pressRef.current) return;
    const el = opts?.tileEl ?? (e.currentTarget as HTMLElement);
    const rect = el.getBoundingClientRect();
    const size = sizeOf(item);
    // Resize starts from the bottom-right handle only: grabbing the
    // held item's visible handle, or (outside title-handle grids)
    // long-pressing that corner, where the handle appears once held.
    const onHandle = Boolean(
      opts?.forceResize ||
        (e.target as HTMLElement).closest("[data-resize-handle]"),
    );
    // Cloths/tapestries: pickup is by the title alone —
    // long-press the folder name or the tab panel's title to
    // move/resize; presses elsewhere on the border just
    // tap/scroll (its contents are their own items). Threads
    // are the base: long-press anywhere on the thread picks it
    // up, buttons included (a tap still clicks them). Once
    // held, the whole cell drags either way.
    const titleOnly =
      typeof titleHandleOnly === "function"
        ? titleHandleOnly(item)
        : Boolean(titleHandleOnly);
    if (
      titleOnly &&
      heldRef.current !== item.id &&
      !onHandle &&
      !(e.target as HTMLElement).closest("[data-tile-title]")
    ) {
      return;
    }
    // A tile press is the tile's gesture; don't let an enclosing
    // long-press module wrapper arm its own drag from the same press.
    e.stopPropagation();
    const inCorner =
      e.clientX >= rect.right - HANDLE_ZONE &&
      e.clientY >= rect.bottom - HANDLE_ZONE;
    const rowWidthList = view === "list" && Boolean(onRowWidth);
    // Corner long-press resizes in one gesture (the old way),
    // except on a thread's persistent buttons — long-pressing
    // those drags the thread like anywhere else on it.
    const onTileButton = Boolean(
      (e.target as HTMLElement).closest("[data-tile-button]"),
    );
    const mode: PressState["mode"] =
      onHandle || (inCorner && !rowWidthList && !titleOnly && !onTileButton)
        ? "resize"
        : "drag";

    const container = containerRef.current;
    // Half-unit pixel sizes (double-resolution resize steps).
    let cellW = rect.width / Math.max(1, size.w * 2);
    let cellH = view === "grid" ? 66 : 28;
    if (container && view === "grid") {
      const cols = getComputedStyle(container).gridTemplateColumns.split(" ").length;
      cellW = (container.clientWidth - (cols - 1) * 3) / Math.max(1, cols) + 3;
    } else if (container) {
      cellW = container.clientWidth / 4;
    }
    if (view === "grid") cellH = rect.height / Math.max(1, size.h * 2);

    const press: PressState = {
      id: item.id,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      mode,
      immediateResize: mode === "resize" && heldRef.current === item.id && onHandle,
      startW: size.w,
      startH: size.h,
      rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      grabDX: e.clientX - rect.left,
      grabDY: e.clientY - rect.top,
      timer: null,
      activated: false,
      travelled: 0,
      cellW,
      cellH,
      lastX: e.clientX,
      lastY: e.clientY,
    };
    pressRef.current = press;
    if (heldRef.current !== item.id) {
      press.timer = window.setTimeout(
        () => activate(press),
        mode === "resize" ? RESIZE_PRESS_MS : LONG_PRESS_MS,
      );
    }
    // Already held: movement drags/resizes at once (onMove), a
    // still tap clicks through and lets go (click capture below).
  };

  const dragItem = dragView ? (byId.get(dragView.id) ?? null) : null;

  return (
    <div className="relative [container-type:inline-size]">
      <div
        ref={(el) => {
          containerRef.current = el;
          setContainerEl(el);
        }}
        data-grid-root
        className={
          view === "grid"
            ? units === 3
              ? "relative grid grid-flow-row-dense grid-cols-6 gap-[3px] [grid-auto-rows:calc((100cqw-15px)/6)] sm:grid-cols-8 sm:[grid-auto-rows:calc((100cqw-21px)/8)] lg:grid-cols-10 lg:[grid-auto-rows:calc((100cqw-27px)/10)]"
              : "relative grid grid-flow-row-dense grid-cols-4 gap-[3px] [grid-auto-rows:calc((100cqw-9px)/4)] sm:grid-cols-6 sm:[grid-auto-rows:calc((100cqw-15px)/6)] lg:grid-cols-8 lg:[grid-auto-rows:calc((100cqw-21px)/8)]"
            : "relative flex flex-col gap-[3px]"
        }
        role="list"
        aria-label={label}
      >
        {ordered.map((item) => {
          const { w, h } = sizeOf(item);
          const isHeld = heldId === item.id;
          const isDragged = dragView?.id === item.id;
          const isResizing = resizeView?.id === item.id;
          const rowPct = view === "list" && onRowWidth ? pctOf(item) : null;
          const name = itemLabel ? itemLabel(item) : label;
          // The held item determines its resize button: sized to
          // the item so a 0.5 cell isn't covered by a 44px handle.
          const handlePx = w < 1 || h < 1 ? 30 : w < 1.5 ? 38 : 44;
          return (
            <div
              key={item.id}
              ref={(el) => {
                if (el) tileElsRef.current.set(item.id, el);
                else tileElsRef.current.delete(item.id);
              }}
              role="listitem"
              data-tile-id={item.id}
              {...(isHeld ? { "data-held": true } : {})}
              {...(rowPct !== null ? { "data-resizable-row": true } : {})}
              className={`tile-press relative select-none rounded-[10px] ${
                view === "grid" ? `${(units === 3 ? COL_SPAN_3 : COL_SPAN)[Math.round(w * 2)] ?? "col-span-2"} ${ROW_SPAN[Math.round(h * 2)] ?? "row-span-2"}` : ""
              } ${isHeld ? "tile-selected z-10" : ""} ${isDragged ? "opacity-35 saturate-50" : ""}`}
              style={
                view === "list"
                  ? {
                      minHeight: 34 + h * 42,
                      ...(rowPct !== null
                        ? { width: `${rowPct}%`, alignSelf: "flex-start" as const }
                        : null),
                    }
                  : undefined
              }
              onPointerDown={(e) => onTilePointerDown(e, item)}
              onDragStart={(e) => e.preventDefault()}
              onContextMenu={(e) => {
                if (arrange) e.preventDefault();
              }}
              onClickCapture={(e) => {
                if (Date.now() < suppressClickUntilRef.current) {
                  e.preventDefault();
                  e.stopPropagation();
                  return;
                }
                // A plain tap lets go of whatever was held (this
                // tile opens, another tile opens) — except taps on
                // the held item's own move/resize buttons.
                if (
                  heldRef.current !== null &&
                  !(e.target as HTMLElement).closest(
                    "[data-resize-handle],[data-move-button]",
                  )
                ) {
                  hold(null);
                }
              }}
            >
              {renderTile(item, { w, h, arranging: isHeld })}
              {rowPct !== null && !isDragged && arrange && isHeld && (
                <RowWidthHandle
                  label={name}
                  pct={rowPct}
                  visible={isHeld}
                  onFocus={() => hold(item.id)}
                  onPreview={(pct) =>
                    setPreviewRowWidth(pct === null ? null : { id: item.id, pct })
                  }
                  onCommit={(pct) => commitRowWidth(item, pct)}
                />
              )}
              {previewRowWidth?.id === item.id && (
                <span
                  aria-hidden
                  className="font-mono2 pointer-events-none absolute left-1/2 top-2 z-20 -translate-x-1/2 rounded-full bg-[var(--text)] px-2.5 py-1 text-xs font-bold text-[var(--bg)] shadow"
                >
                  {previewRowWidth.pct}%
                </span>
              )}
              {isHeld && !isDragged && w >= 1 && (
                <span className="absolute bottom-0 left-0 z-20 flex">
                  <button
                    type="button"
                    data-move-button
                    aria-label={`Move ${name} earlier`}
                    title="Move earlier"
                    className="grid place-items-center bg-[var(--text)] text-[var(--bg)] shadow first:rounded-bl-[10px]"
                    style={{ minHeight: 0, width: handlePx - 6, height: handlePx - 6 }}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      moveBy(item.id, -1);
                    }}
                  >
                    <ArrowLeft size={14} aria-hidden />
                  </button>
                  <button
                    type="button"
                    data-move-button
                    aria-label={`Move ${name} later`}
                    title="Move later"
                    className="grid place-items-center bg-[var(--text)] text-[var(--bg)] shadow first:rounded-bl-[10px]"
                    style={{ minHeight: 0, width: handlePx - 6, height: handlePx - 6 }}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      moveBy(item.id, 1);
                    }}
                  >
                    <ArrowRight size={14} aria-hidden />
                  </button>
                </span>
              )}
              {arrange && isHeld && !isDragged && rowPct === null && (
                <button
                  type="button"
                  data-resize-handle
                  aria-label={`Resize ${name}, currently ${w} by ${h}. Drag to resize, or focus and use arrow keys. Shift plus left or right arrow moves it.`}
                  title="Drag to resize"
                  className={`absolute bottom-0 right-0 z-20 flex cursor-nwse-resize touch-none items-end justify-end rounded-br-[10px] rounded-tl-[10px] p-1.5 shadow ${
                    isResizing
                      ? "bg-[var(--text)] text-[var(--bg)]"
                      : "bg-[var(--accent)] text-[var(--on-accent)]"
                  }`}
                  style={{ minHeight: 0, width: handlePx, height: handlePx }}
                  onFocus={() => hold(item.id)}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const tileEl =
                      (e.currentTarget as HTMLElement).closest<HTMLElement>(
                        "[data-tile-id]",
                      ) ?? undefined;
                    onTilePointerDown(e, item, { forceResize: true, tileEl });
                  }}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onKeyDown={(e) => {
                    if (e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
                      e.preventDefault();
                      e.stopPropagation();
                      moveBy(item.id, e.key === "ArrowLeft" ? -1 : 1);
                      return;
                    }
                    const next =
                      e.key === "ArrowRight"
                        ? { w: Math.min(4, w + 0.5), h }
                        : e.key === "ArrowLeft"
                          ? { w: Math.max(0.5, w - 0.5), h }
                          : e.key === "ArrowDown"
                            ? { w, h: Math.min(3, h + 0.5) }
                            : e.key === "ArrowUp"
                              ? { w, h: Math.max(0.5, h - 0.5) }
                              : null;
                    if (!next) return;
                    e.preventDefault();
                    e.stopPropagation();
                    hold(item.id);
                    if (next.w !== w || next.h !== h) {
                      commitResize(item, next.w, next.h);
                    }
                  }}
                >
                  <Maximize2 size={handlePx < 38 ? 13 : 16} aria-hidden />
                </button>
              )}
              {(isHeld || isResizing) && !isDragged && (
                <span
                  aria-hidden
                  className={`font-mono2 pointer-events-none absolute bottom-1 z-20 rounded-full bg-[var(--text)] px-2 py-0.5 text-[11px] font-bold text-[var(--bg)] shadow ${
                    h < 1
                      ? "right-10"
                      : "left-1/2 -translate-x-1/2"
                  }`}
                >
                  {w}×{h}
                </span>
              )}
            </div>
          );
        })}

        {dragView && dragItem && (
          <div
            aria-hidden
            className="pointer-events-none absolute z-30 rotate-1 overflow-hidden rounded-[12px] opacity-95 shadow-2xl outline-2 outline-[var(--accent)] [will-change:left,top]"
            style={{
              left: dragView.x,
              top: dragView.y,
              width: dragView.width,
              height: dragView.height,
            }}
          >
            {renderTile(dragItem, { ...sizeOf(dragItem), arranging: true })}
          </div>
        )}
      </div>
    </div>
  );
}


// ------------------------------------------------------------- node tile

export function statusLabel(node: Node): string {
  // A chat with failed messages or a non-ok last attempt is never
  // plain "synced" beside its failed chip (Main Chat finding).
  if (
    node.kind === "chat" &&
    node.status === "synced" &&
    (metaNum(node, "failedCount") > 0 ||
      (metaStr(node, "lastSyncStatus") &&
        metaStr(node, "lastSyncStatus") !== "ok"))
  ) {
    return "partially synced";
  }
  if (node.kind === "connector") {
    return node.status === "connected"
      ? "connected"
      : node.status === "not-connected"
        ? "not connected"
        : "not checked";
  }
  return node.status;
}

export function launchState(node: Node): "pending" | "surfaced" | "failed" | "" {
  if (node.kind !== "space") return "";
  const state = metaStr(node, "launchState");
  const at = metaStr(node, "launchAt");
  // A pending launch older than 10 minutes is stale, not live.
  if (state === "pending" && at && Date.now() - new Date(at).getTime() > 10 * 60 * 1000) {
    return "";
  }
  return state === "pending" || state === "surfaced" || state === "failed" ? state : "";
}

export function TileButtons({
  node,
  compact = false,
  tiny = false,
  px,
  spread = false,
}: {
  node: Node;
  compact?: boolean;
  tiny?: boolean;
  /** Exact button size in px (thread faces scale their
   *  persistent buttons down to fit small cells instead of
   *  hiding one). */
  px?: number;
  /** Quarter cell: spread the buttons across the full cell
   *  width so each keeps a tappable hit target without
   *  overlapping the title/icon above. */
  spread?: boolean;
}) {
  const hub = useHub();
  const btn = `flex items-center justify-center rounded-full ${
    px ? "" : compact ? "h-8 w-8" : "h-9 w-9"
  } bg-[var(--raised)]/90 text-[var(--text)] shadow-sm backdrop-blur`;
  const btnStyle = px
    ? { minHeight: 0, minWidth: 0, width: px, height: px }
    : undefined;
  return (
    <span
      className={`flex shrink-0 items-center ${
        spread ? "w-full justify-between gap-0.5" : "gap-1"
      }`}
    >
      {!tiny && (
      <button
        type="button"
        data-tile-button
        aria-label={`Details for ${nodeDisplayTitle(node)}`}
        className={btn}
        style={btnStyle}
        onClick={(e) => {
          e.stopPropagation();
          hub.openNode(node);
        }}
      >
        <Info size={px ? Math.round(px * 0.52) : compact ? 14 : 16} />
      </button>
      )}
      <button
        type="button"
        data-tile-button
        aria-label={`Rename or edit ${node.kind === "chat" ? "thread " : ""}${nodeDisplayTitle(node)}`}
        title={`Rename or edit ${nodeDisplayTitle(node)}`}
        className={btn}
        style={btnStyle}
        onClick={(e) => {
          e.stopPropagation();
          hub.editNode(node);
        }}
      >
        <MoreHorizontal size={px ? Math.round(px * 0.58) : compact ? 16 : 18} />
      </button>
    </span>
  );
}

function IconBadge({ node, size }: { node: Node; size: number }) {
  const { iconImg } = nodeArt(node);
  if (iconImg) {
    return (
      <img
        src={iconImg}
        alt=""
        loading="lazy"
        className="shrink-0 rounded-[10px] object-cover shadow"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-[10px] bg-[var(--raised)] shadow"
      style={{ width: size, height: size }}
      aria-hidden
    >
      <NodeGlyph node={node} size={Math.round(size * 0.55)} />
    </span>
  );
}

export function NodeTile({
  node,
  w,
  h,
  view,
  showFolder = true,
}: {
  node: Node;
  w: number;
  h: number;
  view: ViewMode;
  showFolder?: boolean;
}) {
  const hub = useHub();
  const { thumb } = nodeArt(node);
  // List rows are wide enough for thumbnail + icon badge even at 1x1.
  const shows = view === "list" ? tileShows(node, Math.max(w, 2), h) : tileShows(node, w, h);
  const big = w >= 2 && h >= 2;
  const tiny = w < 1 || h < 1;
  const progress = node.kind === "goal" ? metaNum(node, "progress") : 0;
  const milestones = hub.state.milestones.filter((m) => m.nodeId === node.id);
  const branches =
    node.kind === "chat"
      ? hub.state.nodes.filter(
          (n) => n.kind === "chat" && metaNum(n, "branchOf") === node.id,
        ).length
      : 0;
  const status = statusLabel(node);
  const loomTier = loomTierOf(node);
  const loomScope =
    loomTier && loomTier !== "omniloom"
      ? hub.state.cloths.find((c) => c.id === loomClothIdOf(node))
      : undefined;

  const metaLine = (
    <span className="font-mono2 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--dim)]">
      <span>{KIND_META[node.kind].label}</span>
      {!isMainChat(node) && node.pinned ? (
        <span style={{ color: "var(--accent)" }}>pinned</span>
      ) : null}
      {node.kind === "space" && (metaStr(node, "slug") || node.externalKey) && (
        <span>
          {metaStr(node, "slug") || node.externalKey}
          {metaStr(node, "host") ? ` · ${metaStr(node, "host")}` : ""}
        </span>
      )}
      {node.kind === "space" && launchState(node) && (
        <span
          style={{
            color:
              launchState(node) === "failed"
                ? "var(--danger)"
                : launchState(node) === "surfaced"
                  ? "var(--teal)"
                  : "var(--accent)",
          }}
        >
          open {launchState(node)}
        </span>
      )}
      {loomTier && (
        <span style={{ color: "var(--accent)" }}>
          🧶 folder · routes automatically
          {loomTier === "omniloom"
            ? " · every thread"
            : loomScope
              ? ` · ${loomScope.name}`
              : " · folder unpicked"}
        </span>
      )}
      {node.kind === "chat" && !loomTier && metaStr(node, "peer") && (
        <span style={{ color: "var(--teal)" }}>peer · {metaStr(node, "peerLabel") || metaStr(node, "peer")}</span>
      )}
      {node.kind === "chat" && !loomTier && !metaStr(node, "peer") && node.externalKey?.startsWith("muse-chat:") && (
        <span style={{ color: "var(--teal)" }}>
          linked{!isMainChat(node) && metaStr(node, "linkedTitle") && metaStr(node, "linkedTitle") !== node.title ? ` · ${metaStr(node, "linkedTitle")}` : " · two-way"}
        </span>
      )}
      {node.kind === "chat" && !loomTier && !metaStr(node, "peer") && !node.externalKey?.startsWith("muse-chat:") && (
        <span
          style={
            metaStr(node, "linkState") === "pending"
              ? { color: "var(--accent)" }
              : metaStr(node, "linkState") === "failed"
                ? { color: "var(--danger)" }
                : undefined
          }
        >
          {metaStr(node, "linkState") === "pending"
            ? "linking…"
            : metaStr(node, "linkState") === "failed"
              ? "link failed · local-only"
              : "local-only"}
        </span>
      )}
      {node.kind === "chat" && metaNum(node, "queuedCount") > 0 && (
        <span style={{ color: "var(--accent)" }}>
          {metaNum(node, "queuedCount")} awaiting delivery
        </span>
      )}
      {node.kind === "chat" && metaNum(node, "failedCount") > 0 && (
        <span style={{ color: "var(--danger)" }}>
          {metaNum(node, "failedCount")} failed — Retry in thread
        </span>
      )}
      {status && !loomTier && <span>{status}</span>}
      {branches > 0 && <span>{branches} branch{branches === 1 ? "" : "es"}</span>}
      {node.kind === "goal" && milestones.length > 0 && (
        <span>
          {milestones.filter((m) => m.done).length}/{milestones.length} milestones
        </span>
      )}
      {showFolder && node.folderId !== null && (
        <span className="truncate">{folderPath(hub.state.folders, node.folderId)}</span>
      )}
      <span>{timeAgo(node.updatedAt)}</span>
    </span>
  );

  const progressBar = node.kind === "goal" && (
    <span className="block h-1.5 overflow-hidden rounded-full bg-[var(--border)]">
      <span
        className="block h-full rounded-full"
        style={{
          width: `${Math.min(100, Math.max(0, progress))}%`,
          background: "#4ade80",
        }}
      />
    </span>
  );

  const open = () => (node.kind === "chat" ? hub.openChat(node.id) : hub.openNode(node));
  const openLabel =
    node.kind === "chat"
      ? `Open thread ${nodeDisplayTitle(node)}`
      : `Expand details for ${node.title}`;
  // Threads are the base: title, buttons and an icon stay
  // persistently on the face (no ∨ tab, no name-only face),
  // whatever display mode/size — they scale down instead.
  const isThread = node.kind === "chat";
  const nameOnly = !isThread && !shows.thumb && !shows.icon;
  const pinMark = isMainChat(node) ? (
    <MessageCircle size={13} className="shrink-0 text-[var(--accent)]" aria-hidden />
  ) : node.pinned ? (
    <Pin size={11} className="shrink-0 text-[var(--accent)]" fill="currentColor" aria-hidden />
  ) : null;
  const archivedBadge = node.archived ? (
    <span className="font-mono2 inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--raised)] px-1.5 py-px text-[9px] uppercase text-[var(--dim)]">
      <Archive size={9} /> archived
    </span>
  ) : null;

  if (view === "list") {
    return (
      <article
        className={`flex h-full items-stretch overflow-hidden rounded-[10px] bg-[var(--surface)] ${tiny ? "gap-2 p-1.5" : "gap-2.5 p-2"} ${
          node.archived ? "opacity-60 saturate-50" : ""
        }`}
      >
        <button
          type="button"
          aria-label={openLabel}
          className={`flex min-w-0 flex-1 items-center gap-3 ${nameOnly ? "justify-center text-center" : "text-left"}`}
          onClick={open}
        >
          {nameOnly ? null : shows.thumb && thumb ? (
            <span className="relative shrink-0">
              <img
                src={thumb}
                alt=""
                loading="lazy"
                className="h-14 w-20 rounded-[10px] object-cover"
              />
              {(shows.icon || isThread) && (
                <span className="absolute -bottom-1.5 -right-1.5">
                  <IconBadge node={node} size={24} />
                </span>
              )}
            </span>
          ) : (
            <IconBadge node={node} size={tiny ? 30 : 48} />
          )}
          <span className={`min-w-0 ${nameOnly ? "" : "flex-1"}`}>
            <span className={`flex items-center gap-1.5 ${nameOnly ? "justify-center" : ""}`}>
              {pinMark}
              <span
                {...(isThread ? {} : { "data-tile-title": true })}
                title={
                  isThread
                    ? "Long-press anywhere on the thread to move or resize"
                    : "Long-press to move or resize"
                }
                className={`font-display truncate font-semibold text-[var(--text)] ${tiny ? "text-[13px]" : "text-[15px]"}`}
              >
                {nodeDisplayTitle(node)}
              </span>
              {archivedBadge}
            </span>
            {node.body && h >= 1 && (
              <span className={`mt-0.5 block text-sm text-[var(--dim)] ${h >= 2 ? "line-clamp-3" : "line-clamp-1"}`}>
                {node.body}
              </span>
            )}
            {h >= 1 && <span className="mt-0.5 block">{metaLine}</span>}
            {progressBar && <span className="mt-1.5 block">{progressBar}</span>}
          </span>
        </button>
        <span className="flex items-center pr-1">
          <TileButtons node={node} compact tiny={tiny && !isThread} />
        </span>
      </article>
    );
  }

  // Grid cell: slight rounded corners, minimal padding.
  // Threads (the base) keep the old way — title, buttons and
  // an icon persistently on the face, long-press anywhere to
  // move/resize, tap to open. Other nodes keep the clean face
  // (thumbnail full-bleed, icon + centred name, or name alone)
  // with the ∨ tab expanding title/icons downward; cloths and
  // tapestries have that same tab on their border.
  const statusDot =
    node.kind === "chat" &&
    (metaNum(node, "failedCount") > 0 || metaStr(node, "linkState") === "failed")
      ? "var(--danger)"
      : node.kind === "chat" &&
          (metaNum(node, "queuedCount") > 0 ||
            metaStr(node, "linkState") === "pending")
        ? "var(--accent)"
        : null;
  const faceLabel = (
    <span
      data-tile-title
      title="Long-press to move or resize"
      className={`font-display flex max-w-full items-center justify-center gap-1 px-1 font-semibold leading-tight text-[var(--text)] ${
        big ? "text-[15px]" : tiny ? "text-[10px]" : "text-[12px]"
      }`}
    >
      {pinMark}
      <span className={tiny ? "truncate" : "line-clamp-2"}>
        {nodeDisplayTitle(node)}
      </span>
    </span>
  );
  const panelMeta = (
    <span className="mt-1 flex w-full flex-col items-center gap-1">
      {archivedBadge}
      {node.body && (
        <span className="line-clamp-3 text-center text-xs text-[var(--dim)]">
          {node.body}
        </span>
      )}
      <span className="[&>span]:justify-center">{metaLine}</span>
      {progressBar && <span className="block w-full">{progressBar}</span>}
      {node.kind === "connector" && (
        <span
          className="font-mono2 inline-flex items-center gap-1 text-[10px]"
          style={{
            color:
              node.status === "connected"
                ? "var(--teal)"
                : node.status === "not-connected"
                  ? "var(--danger)"
                  : "var(--dim)",
          }}
        >
          <span
            className="inline-block h-1.5 w-1.5 rounded-full"
            style={{ background: "currentColor" }}
            aria-hidden
          />
          {status}
          {metaStr(node, "statusAsOf") ? ` · ${metaStr(node, "statusAsOf")}` : ""}
        </span>
      )}
    </span>
  );

  if (isThread) {
    // Persistent title + buttons + icon at every size: they
    // scale down (quarter cell included) rather than hiding
    // behind a tab. Buttons overlay the face as siblings of
    // the open button, so long-pressing them drags the thread
    // like anywhere else; tapping them still clicks.
    const shortRow = h < 1 && w >= 1;
    // Quarter cell (57px on a 390px phone, measured): the
    // persistent buttons get MORE room, not less — 26px hit
    // targets spread across the cell bottom (28px squeezed to
    // 26 wide in the 53px inner width), icon and one-line
    // title shrunk above them, nothing overlapping.
    const quarter = w < 1 && h < 1;
    const btnPx = quarter ? 26 : tiny ? 20 : shortRow ? 24 : 28;
    const threadTitle = (
      <span
        title="Long-press anywhere on the thread to move or resize"
        className={`font-display flex max-w-full items-center gap-1 font-semibold leading-tight text-[var(--text)] ${
          shortRow ? "justify-start text-left" : "justify-center text-center"
        } ${big ? "text-[15px]" : tiny ? "text-[10px]" : "text-[12px]"}`}
      >
        {pinMark}
        <span className={tiny && !shortRow ? "truncate" : "line-clamp-2"}>
          {nodeDisplayTitle(node)}
        </span>
      </span>
    );
    const threadButtons = (
      <span
        className={
          shortRow
            ? "absolute right-1 top-1/2 z-10 -translate-y-1/2"
            : quarter
              ? "absolute bottom-0.5 left-0.5 right-0.5 z-10"
              : "absolute bottom-1 left-1/2 z-10 -translate-x-1/2"
        }
      >
        <TileButtons node={node} px={btnPx} spread={quarter} />
      </span>
    );
    const threadStatusDot = statusDot && (
      <span
        aria-hidden
        title={
          metaNum(node, "failedCount") > 0
            ? `${metaNum(node, "failedCount")} failed — Retry in thread`
            : "Awaiting delivery"
        }
        className="absolute right-1.5 top-1.5 z-10 h-2 w-2 rounded-full shadow"
        style={{ background: statusDot }}
      />
    );
    return (
      <article
        className={`relative h-full rounded-[10px] bg-[var(--surface)] ${
          node.archived ? "opacity-60 saturate-50" : ""
        }`}
      >
        {shows.thumb && thumb ? (
          <button
            type="button"
            aria-label={openLabel}
            className="absolute inset-0 block overflow-hidden rounded-[10px]"
            onClick={open}
          >
            <img
              src={thumb}
              alt=""
              loading="lazy"
              className="absolute inset-0 h-full w-full object-cover object-center"
            />
            <span className="absolute left-1.5 top-1.5">
              <IconBadge node={node} size={big ? 32 : quarter ? 16 : tiny ? 20 : 24} />
            </span>
            <span
              title="Long-press anywhere on the thread to move or resize"
              className={`font-display absolute left-1/2 flex max-w-[calc(100%-0.75rem)] -translate-x-1/2 items-center gap-1 truncate rounded-full bg-black/45 px-2 py-0.5 font-semibold leading-tight text-white backdrop-blur ${
                shortRow ? "bottom-1.5" : ""
              } ${big ? "text-[14px]" : tiny ? "text-[10px]" : "text-[12px]"}`}
              style={shortRow ? undefined : { bottom: btnPx + (quarter ? 4 : 8) }}
            >
              {pinMark}
              <span className="truncate">{nodeDisplayTitle(node)}</span>
            </span>
          </button>
        ) : (
          <button
            type="button"
            aria-label={openLabel}
            className={`absolute inset-0 flex items-center justify-center overflow-hidden rounded-[10px] ${
              shortRow
                ? "flex-row gap-2 px-1.5 py-1 pr-[60px]"
                : quarter
                  ? "flex-col justify-start gap-0 px-0.5 pt-0.5"
                  : `flex-col px-1.5 pt-1 ${tiny ? "gap-0.5" : "gap-1"}`
            }`}
            onClick={open}
            style={{
              background: `linear-gradient(150deg, ${KIND_META[node.kind].color}26, transparent 65%)`,
              ...(shortRow
                ? null
                : { paddingBottom: btnPx + (quarter ? 4 : 6) }),
            }}
          >
            <IconBadge
              node={node}
              size={
                shortRow
                  ? 26
                  : big
                    ? 52
                    : w >= 2 || h >= 2
                      ? 44
                      : quarter
                        ? 16
                        : tiny
                          ? 18
                          : 36
              }
            />
            <span className={shortRow ? "min-w-0 flex-1" : "max-w-full"}>
              {threadTitle}
              {archivedBadge && !shortRow && (
                <span className="mt-0.5 flex justify-center">
                  {archivedBadge}
                </span>
              )}
              {big && node.body && (
                <span className="mt-1 line-clamp-2 block text-center text-xs text-[var(--dim)]">
                  {node.body}
                </span>
              )}
              {(big || (w >= 2 && h >= 1.5)) && (
                <span className="mt-1 block [&>span]:justify-center">
                  {metaLine}
                </span>
              )}
            </span>
          </button>
        )}
        {threadStatusDot}
        {threadButtons}
      </article>
    );
  }

  return (
    <article
      className={`relative h-full rounded-[10px] bg-[var(--surface)] ${
        node.archived ? "opacity-60 saturate-50" : ""
      }`}
    >
      {shows.thumb && thumb ? (
        <button
          type="button"
          aria-label={openLabel}
          className="absolute inset-0 block overflow-hidden rounded-[10px]"
          onClick={open}
        >
          <img
            src={thumb}
            alt=""
            loading="lazy"
            className="absolute inset-0 h-full w-full object-cover object-center"
          />
          {shows.icon && (
            <span className="absolute left-1.5 top-1.5">
              <IconBadge node={node} size={big ? 32 : 24} />
            </span>
          )}
          <span
            data-tile-title
            title="Long-press to move or resize"
            className={`font-display absolute bottom-1.5 left-1/2 flex max-w-[calc(100%-0.75rem)] -translate-x-1/2 items-center gap-1 truncate rounded-full bg-black/45 px-2 py-0.5 font-semibold leading-tight text-white backdrop-blur ${
              big ? "text-[14px]" : tiny ? "text-[10px]" : "text-[12px]"
            }`}
          >
            {pinMark}
            <span className="truncate">{nodeDisplayTitle(node)}</span>
          </span>
        </button>
      ) : shows.icon ? (
        <button
          type="button"
          aria-label={openLabel}
          className={`absolute inset-0 flex items-center justify-center overflow-hidden rounded-[10px] px-1.5 pb-1.5 pt-5 ${
            h < 1 ? "flex-row gap-2" : "flex-col gap-1"
          }`}
          onClick={open}
          style={{
            background: `linear-gradient(150deg, ${KIND_META[node.kind].color}26, transparent 65%)`,
          }}
        >
          <IconBadge
            node={node}
            size={
              h < 1 ? 26 : big ? 64 : w >= 2 || h >= 2 ? 48 : tiny ? 24 : 40
            }
          />
          {faceLabel}
        </button>
      ) : (
        <button
          type="button"
          aria-label={openLabel}
          className="absolute inset-0 flex flex-col items-center justify-center gap-1 overflow-hidden rounded-[10px] px-2 pb-1.5 pt-5 text-center"
          onClick={open}
          style={{
            background: `linear-gradient(150deg, ${KIND_META[node.kind].color}26, transparent 65%)`,
          }}
        >
          <span
            data-tile-title
            title="Long-press to move or resize"
            className={`font-display flex max-w-full items-center justify-center gap-1 font-semibold leading-tight text-[var(--text)] ${
              big ? "text-base" : tiny ? "text-[11px]" : "text-[13px]"
            }`}
          >
            {pinMark}
            <span className={tiny ? "truncate" : "line-clamp-3"}>
              {nodeDisplayTitle(node)}
            </span>
          </span>
          {archivedBadge}
        </button>
      )}
      {statusDot && (
        <span
          aria-hidden
          title={
            metaNum(node, "failedCount") > 0
              ? `${metaNum(node, "failedCount")} failed — Retry in thread`
              : "Awaiting delivery"
          }
          className="absolute right-1.5 top-1.5 z-10 h-2 w-2 rounded-full shadow"
          style={{ background: statusDot }}
        />
      )}
      <TileTab
        label={nodeDisplayTitle(node)}
        title={nodeDisplayTitle(node)}
        onTitleClick={open}
        titleHint={`${openLabel} · long-press to move or resize`}
        meta={panelMeta}
        tiny={tiny}
      >
        <TileButtons node={node} compact tiny={tiny} />
      </TileTab>
    </article>
  );
}

// ------------------------------------------------- node collection helpers

export type SortMode = "manual" | "recent" | "az" | "status";

export function sortNodes(nodes: Node[], mode: SortMode): Node[] {
  const arr = [...nodes];
  if (mode === "az") return arr.sort((a, b) => a.title.localeCompare(b.title));
  if (mode === "recent")
    return arr.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (mode === "status")
    return arr.sort(
      (a, b) =>
        a.status.localeCompare(b.status) || a.title.localeCompare(b.title),
    );
  // manual: once anything has a sort position, positions rule; before
  // that, pinned-then-recent (the server order) stands.
  if (arr.some((n) => n.sort > 0)) {
    return arr.sort(
      (a, b) =>
        (a.sort || Number.MAX_SAFE_INTEGER) - (b.sort || Number.MAX_SAFE_INTEGER) ||
        b.updatedAt.localeCompare(a.updatedAt),
    );
  }
  return arr;
}

export function useNodeTileActions() {
  const hub = useHub();
  const reorder = useMutation({
    mutationFn: (ids: number[]) => api.reorderNodes({ ids }),
    onSuccess: hub.refresh,
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Reorder failed."),
  });
  const resize = useMutation({
    mutationFn: (args: { node: Node; w: number; h: number }) =>
      api.setNodeTile({ id: args.node.id, tileW: args.w, tileH: args.h }),
    onSuccess: hub.refresh,
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Resize failed."),
  });
  const rowWidthMut = useMutation({
    mutationFn: (args: { node: Node; pct: number }) =>
      api.setNodeRowWidth({ id: args.node.id, rowW: args.pct }),
    onSuccess: hub.refresh,
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Resize failed."),
  });
  return {
    onReorder: (ids: number[]) => reorder.mutate(ids),
    onResizeNode: (node: Node, w: number, h: number) => resize.mutate({ node, w, h }),
    onRowWidthNode: (node: Node, pct: number) => rowWidthMut.mutate({ node, pct }),
  };
}

export function nodeTileItems(nodes: Node[]): Array<{ id: number; w: number; h: number; node: Node }> {
  return nodes.map((node) => ({ id: node.id, ...tileSize(node), node }));
}
