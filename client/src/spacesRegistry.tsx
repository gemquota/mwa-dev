// Spaces page — the standalone Spaces Space incorporated here
// (2026-12-27) in Muse's own style: comprehensive registry (placement,
// category, status, notes, pins, provenance) above the hub's existing
// space tiles/folders (KindSection, unchanged). Registry data comes
// from listSpaces; edits go through updateSpace; catalog re-sync is
// syncCatalog — the exact contract the Spaces Space published, so the
// heartbeat catalog sync repoints from `spaces` to `muse` unchanged.
// Court: name/icon/placement only, never a description.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  Copy,
  Crosshair,
  Download,
  Info,
  Pin,
  RefreshCw,
  Shapes,
  X,
} from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { SPACE_ART } from "./assets/spaceArt";
import { KindSection } from "./sections";
import {
  EmptyState,
  forceGatedFetch,
  gatedFetch,
  ghostBtn,
  invalidateGated,
  inputCls,
  labelCls,
  metaStr,
  playNode,
  primaryBtn,
  timeAgo,
  useHub,
} from "./shared";

const FIELDS = actionFields<typeof Actions>();

type Registry = ApiResponse<typeof api, "listSpaces">;
type RegSpace = Registry["spaces"][number];
type Inventory = Registry["inventory"];
type Status = RegSpace["status"];
type Category = RegSpace["category"];
type Placement = RegSpace["placement"];

const CATEGORIES: Category[] = [
  "Simulations",
  "Building spaces",
  "Personal & comms",
  "Tools & research",
  "Gang organs",
  "Other",
];
const PLACEMENTS: Placement[] = ["sidebar", "library"];
const PLACEMENT_MEANING: Record<Placement, string> = {
  sidebar: "In the Muse sidebar — one tap away.",
  library: "In the Muse library — filed away, still registered here.",
};
const STATUSES: Status[] = ["active", "parked", "retired"];
const STATUS_COLOR: Record<Status, string> = {
  active: "#2dd4bf",
  parked: "#f5b544",
  retired: "#8a8a99",
};
const STATUS_MEANING: Record<Status, string> = {
  active: "In current use — worth opening, maintaining and keeping accurate.",
  parked:
    "Alive but not in current use. Kept registered so it isn't lost; no upkeep expected.",
  retired:
    "Done with. Kept in the registry for the record, dimmed in the menu, not maintained.",
};
const CATEGORY_MEANING: Record<Category, string> = {
  Simulations: "Playable artificial-life and simulation-theory spaces.",
  "Building spaces":
    "Tools and questionnaires for creating and improving spaces themselves.",
  "Personal & comms":
    "Spaces about Dayne, Gang, projects and talking to other agents.",
  "Tools & research":
    "Working tools and research threads — project research and this hub.",
  "Gang organs":
    "Gang's organ spaces: Self (Dreaming · Curiosity · Dissent), Gang KB, Console and Heartbeat. The Library originals were deleted 2026-12-23; Interiority was retired 2026-12-27.",
  Other: "Anything that doesn't fit the other shelves yet.",
};

// Consolidated organs (2026-12-19). The Library originals (Curiosity,
// Interiority, Dreaming, Dissent, Meta, Memory Scanner, Organs) were
// deleted 2026-12-23 — they are a deleted record now, not live spaces.
const COMBINED_ORGANS = ["self", "gang-kb", "console", "heartbeat"];
const ORGAN_LABEL: Record<string, string> = {
  self: "Self — Dreaming (Insight · Outcomes) · Curiosity · Dissent tabs",
  "gang-kb": "Gang KB (Memory) — knowledge base + Scanner tab",
  console: "Console + Registry tab",
  heartbeat: "Heartbeat",
};
const DELETED_ORIGINALS = [
  "Curiosity",
  "Interiority",
  "Dreaming",
  "Dissent",
  "Meta",
  "Memory Scanner",
  "Organs",
];

const RELATED: Record<string, string[]> = {
  "alien-ecology": ["neural-boids", "field-life-vs-particle-life"],
  "neural-boids": ["alien-ecology", "neural-boids-phone-bench"],
  "field-life-vs-particle-life": ["alien-ecology", "vepa"],
  "space-creation": ["space2", "the-brief-builder-questionnaire", "space3"],
  space2: ["space3", "the-brief-builder-questionnaire", "space-creation"],
  space3: ["space2", "space-creation", "console-visual-upgrades"],
  "the-brief-builder-questionnaire": ["space2", "space-creation"],
  "console-visual-upgrades": ["space3", "space2"],
  "about-dayne": ["gang", "projects"],
  gang: ["about-dayne", "trio-chat"],
  projects: ["about-dayne", "research"],
  "trio-chat": ["gang", "research"],
  research: ["projects", "trio-chat"],
  self: ["gang-kb", "console", "heartbeat"],
  "gang-kb": ["self", "console"],
  console: ["heartbeat", "console-visual-upgrades", "self"],
  heartbeat: ["console", "self"],
  muse: ["console", "gang-kb", "space2"],
  nyx: ["nyx-2"],
  "nyx-2": ["nyx"],
  court: ["about-dayne"],
};

const EXTRA: Record<string, string> = {
  court:
    "Private space. Its description is deliberately not copied into this registry — details stay in Court itself.",
  research:
    "Dayne project research, advanced by Gang's breaths. A static viewer export exists, so this one embeds in its detail panel — labelled as the last export snapshot, not the live space.",
  self: "Combined organ space: Dreaming (Insight + Outcomes tabs), Curiosity and Dissent live here. Interiority was retired 2026-12-27 after its falsifier; the original organ spaces were deleted 2026-12-23.",
  "gang-kb":
    "Combined organ space (2026-12-19): the Memory space — knowledge base plus the Scanner tab. The Memory Scanner original was deleted 2026-12-23.",
  console:
    "Combined organ space (2026-12-19): Console plus the Registry tab. The Meta original was deleted 2026-12-23.",
  heartbeat:
    "Combined organ space: heartbeat and telemetry, with Vitals merged in 2026-12-15 (Vitals itself was deleted that day).",
  muse: "This hub itself, counted in the registry like every other space. The standalone Spaces registry was incorporated into this page 2026-12-27.",
  spaces:
    "The former standalone registry hub — incorporated into this Spaces page 2026-12-27 and deleted as its own space.",
};

const DELETED = [
  {
    name: "Lore",
    slug: "lore",
    detail:
      "Deleted 2026-12-15 after backup to gemquota/central organs-backup/. Lore canon merged into IDENTITY.md.",
  },
  {
    name: "Vitals",
    slug: "vitals",
    detail:
      "Deleted 2026-12-15 after backup to gemquota/central organs-backup/. Merged into Heartbeat telemetry.",
  },
  {
    name: "Library organ originals",
    slug: "curiosity · interiority · dreaming · dissent · meta · memory-scanner · organs",
    detail:
      "Deleted 2026-12-23 after the 2026-12-19 consolidation into Self / Gang KB / Console / Heartbeat. Their live content is the combined spaces' tabs.",
  },
];

// Research's static viewer export (snapshot, not the live space).
const STATIC_VIEWER: Record<string, string> = {
  research: "https://gang-organs.vercel.app/viewer.html?org=research",
};

function fmtWhen(iso: string): string {
  return new Date(iso).toLocaleString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
function inventoryLabel(inv: Inventory | null): string {
  if (!inv) return "inventory not loaded yet";
  if (inv.source === "live-scan" && inv.scanned_at)
    return `live disk scan, ${fmtWhen(inv.scanned_at)}; placement from catalog as of ${inv.catalog_as_of}`;
  return `saved registry, catalog as of ${inv.catalog_as_of} — live disk scan unavailable from inside this artifact`;
}
function relatedSpaces(space: RegSpace, all: RegSpace[]): RegSpace[] {
  const bySlug = new Map(all.map((s) => [s.slug, s]));
  const curated = (RELATED[space.slug] ?? [])
    .map((slug) => bySlug.get(slug))
    .filter((s): s is RegSpace => !!s);
  if (curated.length > 0) return curated;
  return all
    .filter((s) => s.category === space.category && s.slug !== space.slug)
    .slice(0, 4);
}

// ------------------------------------------------- long-press tooltip
// Universal 450ms long-press (move cancels; right-click and focused
// "i"/"?" too) opening a multi-section sheet: what it is, content/state,
// related, source+date, actions. Ported from the Spaces Space.

type TipAction = { label: string; href?: string; onClick?: () => void };
type TipSpec = {
  title: string;
  subtitle?: string;
  sections: Array<{ heading: string; body: string }>;
  actions?: TipAction[];
};
const TipContext = createContext<(spec: TipSpec) => void>(() => {});

function useLongPress(spec: () => TipSpec) {
  const show = useContext(TipContext);
  const timer = useRef<number | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const [pressing, setPressing] = useState(false);
  const cancel = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
    setPressing(false);
  }, []);
  return {
    pressing,
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        fired.current = false;
        start.current = { x: e.clientX, y: e.clientY };
        setPressing(true);
        timer.current = window.setTimeout(() => {
          fired.current = true;
          setPressing(false);
          navigator.vibrate?.(12);
          show(spec());
        }, 450);
      },
      onPointerMove: (e: React.PointerEvent) => {
        if (!start.current) return;
        if (Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 12)
          cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault();
        cancel();
        fired.current = true;
        show(spec());
      },
      onClickCapture: (e: React.MouseEvent) => {
        if (fired.current) {
          e.preventDefault();
          e.stopPropagation();
          fired.current = false;
        }
      },
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === "i" || e.key === "?") {
          e.preventDefault();
          show(spec());
        }
      },
    },
  };
}
function pressStyle(pressing: boolean): React.CSSProperties {
  return pressing
    ? { outline: "2px solid var(--accent)", outlineOffset: 2, transform: "scale(0.985)" }
    : {};
}

function TooltipSheet({ spec, onClose }: { spec: TipSpec; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={`Details: ${spec.title}`}
    >
      <button
        type="button"
        aria-label="Close tooltip backdrop"
        onClick={onClose}
        className="absolute inset-0 h-full w-full cursor-default bg-black/55"
      />
      <div className="relative max-h-[86dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-[var(--border)] bg-[var(--surface)] p-5 pb-safe sm:rounded-3xl">
        <div className="flex items-start gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-bold leading-tight text-[var(--text)]">
              {spec.title}
            </h2>
            {spec.subtitle && (
              <p className="font-mono2 mt-0.5 text-sm text-[var(--dim)]">{spec.subtitle}</p>
            )}
          </div>
          <button
            type="button"
            aria-label="Close tooltip"
            onClick={onClose}
            className="ml-auto shrink-0 rounded-full border border-[var(--border)] px-3 py-1 text-sm text-[var(--text)]"
          >
            ✕ Close
          </button>
        </div>
        <div className="mt-4 space-y-4">
          {spec.sections.map((s) => (
            <section key={s.heading} aria-label={s.heading}>
              <h3 className="font-mono2 text-xs uppercase tracking-widest text-[var(--dim)]">
                {s.heading}
              </h3>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-[var(--text)]">
                {s.body}
              </p>
            </section>
          ))}
        </div>
        {spec.actions && spec.actions.length > 0 && (
          <div className="mt-5 flex flex-wrap gap-2 border-t border-[var(--border)] pt-4">
            {spec.actions.map((a) =>
              a.href ? (
                <a
                  key={a.label}
                  href={a.href}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={a.label}
                  onClick={onClose}
                  className="rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--on-accent)]"
                >
                  {a.label}
                </a>
              ) : (
                <button
                  key={a.label}
                  type="button"
                  aria-label={a.label}
                  onClick={() => {
                    onClose();
                    a.onClick?.();
                  }}
                  className={ghostBtn}
                >
                  {a.label}
                </button>
              ),
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function spaceTip(
  space: RegSpace,
  all: RegSpace[],
  inv: Inventory | null,
  actions: { onExpand: () => void; onTogglePin: () => void },
): TipSpec {
  const related = relatedSpaces(space, all);
  const extra = EXTRA[space.slug];
  return {
    title: space.name,
    subtitle: `${space.slug} · ${space.placement} · ${space.category} · ${space.status}${space.pinned ? " · pinned" : ""}`,
    sections: [
      {
        heading: "What it is",
        body:
          space.description ||
          (space.slug === "court"
            ? "Description deliberately not copied into this registry — details stay in Court itself."
            : "No description recorded. Add one from Manage in its detail panel — until then this registry honestly doesn't know more than its name, placement, category and status."),
      },
      ...(extra ? [{ heading: "More detail", body: extra }] : []),
      {
        heading: "Content & state",
        body: [
          `Placement: ${space.placement} — ${PLACEMENT_MEANING[space.placement]}`,
          `Status: ${space.status} — ${STATUS_MEANING[space.status]}`,
          `Category: ${space.category} — ${CATEGORY_MEANING[space.category]}`,
          `Runtime: ${space.runtime || "unknown"} (${inventoryLabel(inv)})`,
          `Pinned: ${space.pinned ? "yes — shown first" : "no"}`,
          `Registry entry last updated: ${fmtWhen(space.updated_at)}`,
          space.notes ? `Notes: ${space.notes}` : "Notes: none yet.",
        ].join("\n"),
      },
      {
        heading: "Related spaces",
        body: related.length
          ? related.map((r) => `${r.name} (${r.slug}, ${r.status})`).join("\n")
          : "No related spaces recorded.",
      },
      {
        heading: "Source & date",
        body: `Inventory: ${inventoryLabel(inv)}${inv ? ` — ${inv.total} spaces (${inv.sidebar} sidebar + ${inv.library} library)` : ""}. Description source: ${space.description_source}. Status, category, notes and pin are editable registry fields, persisted server-side; placement is a catalog fact updated by catalog sync.${STATIC_VIEWER[space.slug] ? " A static viewer export embeds in its detail panel (snapshot, not live)." : ""}`,
      },
    ],
    actions: [
      { label: `Expand ${space.name} details`, onClick: actions.onExpand },
      {
        label: space.pinned ? `Unpin ${space.name}` : `Pin ${space.name}`,
        onClick: actions.onTogglePin,
      },
    ],
  };
}

// ------------------------------------------------------------------ page

export function SpacesSection() {
  const [tip, setTip] = useState<TipSpec | null>(null);
  return (
    <TipContext.Provider value={setTip}>
      <div className="flex flex-col gap-6">
        <RegistrySection />
        <section aria-label="Space tiles and folders">
          <h2 className="font-display mb-2 text-base font-bold text-[var(--text)]">
            Tiles &amp; folders
          </h2>
          <KindSection kind="space" />
        </section>
      </div>
      {tip && <TooltipSheet spec={tip} onClose={() => setTip(null)} />}
    </TipContext.Provider>
  );
}

function RegistrySection() {
  const hub = useHub();
  const queryClient = useQueryClient();
  const registry = useQuery({
    queryKey: ["spaces-registry"],
    queryFn: () => gatedFetch("spaces-registry", 10000, () => api.listSpaces({})),
    refetchOnMount: "always",
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<Status | "">("");
  const [placementFilter, setPlacementFilter] = useState<Placement | "">("");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [focusedSlug, setFocusedSlug] = useState<string | null>(null);
  const [focusLabel, setFocusLabel] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [checkedAt, setCheckedAt] = useState<string | null>(null);

  const update = useMutation({
    mutationFn: (args: Parameters<typeof api.updateSpace>[0]) =>
      api.updateSpace(args),
    onSuccess: () => {
      invalidateGated(queryClient, "spaces-registry", ["spaces-registry"]);
      hub.refresh();
    },
    onError: (e) =>
      hub.notice(e instanceof Error ? e.message : "Registry update failed."),
  });

  const spaces = registry.data?.spaces ?? [];
  const inv = registry.data?.inventory ?? null;
  const selected = spaces.find((s) => s.slug === selectedSlug) ?? null;

  const counts = useMemo(
    () => ({
      total: spaces.length,
      sidebar: spaces.filter((s) => s.placement === "sidebar").length,
      library: spaces.filter((s) => s.placement === "library").length,
      active: spaces.filter((s) => s.status === "active").length,
      parked: spaces.filter((s) => s.status === "parked").length,
      retired: spaces.filter((s) => s.status === "retired").length,
      pinned: spaces.filter((s) => s.pinned).length,
    }),
    [spaces],
  );

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return spaces.filter(
      (s) =>
        (!statusFilter || s.status === statusFilter) &&
        (!placementFilter || s.placement === placementFilter) &&
        (!q ||
          `${s.name} ${s.slug} ${s.category} ${s.placement} ${s.description}`
            .toLowerCase()
            .includes(q)),
    );
  }, [spaces, search, statusFilter, placementFilter]);

  const groups = useMemo(() => {
    const out: Array<{ key: string; label: string; items: RegSpace[] }> = [];
    const pinned = shown.filter((s) => s.pinned);
    if (pinned.length) out.push({ key: "pinned", label: "Pinned", items: pinned });
    for (const placement of PLACEMENTS) {
      for (const category of CATEGORIES) {
        const items = shown.filter(
          (s) => !s.pinned && s.placement === placement && s.category === category,
        );
        if (items.length)
          out.push({
            key: `${placement}:${category}`,
            label: `${placement === "sidebar" ? "Sidebar" : "Library"} · ${category}`,
            items,
          });
      }
    }
    return out;
  }, [shown]);

  const recent = useMemo(
    () =>
      [...spaces]
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .slice(0, 3),
    [spaces],
  );

  const exportRegistry = () => {
    const blob = new Blob(
      [JSON.stringify({ inventory: inv, spaces }, null, 2)],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `spaces-registry-${inv?.catalog_as_of ?? "export"}.json`;
    a.click();
    URL.revokeObjectURL(url);
    hub.notice("Registry JSON exported.");
  };

  const refresh = () => {
    setCheckedAt(new Date().toISOString());
    forceGatedFetch("spaces-registry");
    void registry.refetch();
  };

  const focusSpace = (space: RegSpace) => {
    setFocusedSlug(space.slug);
    setSelectedSlug(space.slug);
    setFocusLabel(space.name);
    requestAnimationFrame(() => {
      document
        .getElementById(`registry-space-${space.slug}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  };

  if (registry.isPending) {
    return <p className="text-sm text-[var(--dim)]">Loading the spaces registry…</p>;
  }
  if (registry.isError || !inv) {
    return (
      <EmptyState
        title="Registry couldn't load"
        body={
          registry.error instanceof Error
            ? registry.error.message
            : "The spaces registry didn't answer."
        }
        actionLabel="Retry"
        onAction={refresh}
      />
    );
  }

  return (
    <section aria-label="Spaces registry" className="flex flex-col gap-3">
      {/* Header reconciliation + freshness */}
      <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="flex flex-wrap items-start gap-2">
          <div className="min-w-[min(20rem,100%)] flex-1">
            <h2 className="font-display text-base font-bold text-[var(--text)]">
              {counts.total} spaces = {counts.sidebar} sidebar + {counts.library}{" "}
              library
            </h2>
            <p className="mt-0.5 text-sm text-[var(--dim)]">
              {counts.active} active · {counts.parked} parked · {counts.retired}{" "}
              retired
              {counts.pinned > 0 ? ` · ${counts.pinned} pinned` : ""}
              {inv.removed.length > 0
                ? ` · ${inv.removed.length} removed from catalog (record kept)`
                : ""}
            </p>
            <p className="mt-1 text-xs text-[var(--dim)]">
              {inv.note}
              {checkedAt ? ` Checked ${timeAgo(checkedAt)}.` : ""}
            </p>
          </div>
          <button
            type="button"
            aria-label="Refresh spaces registry"
            className={ghostBtn}
            disabled={registry.isFetching}
            onClick={refresh}
          >
            <span className="flex items-center gap-1.5">
              <RefreshCw size={14} /> {registry.isFetching ? "Refreshing…" : "Refresh"}
            </span>
          </button>
          <button
            type="button"
            aria-label="Export registry JSON"
            className={ghostBtn}
            onClick={exportRegistry}
          >
            <span className="flex items-center gap-1.5">
              <Download size={14} /> Export registry JSON
            </span>
          </button>
        </div>
        <p className="mt-2 text-xs text-[var(--dim)]">
          Tap a space to expand its detail panel. Long-press anything here for a
          multi-section tooltip (what it is, state, related, source, actions).
          Status, category, notes and pin are yours to edit; placement follows
          the catalog sync.
        </p>
      </div>

      <RegistryOverview
        spaces={spaces}
        inv={inv}
        counts={counts}
        recent={recent}
        focusLabel={focusLabel}
        onFocus={focusSpace}
        onFilter={(status, placement, label) => {
          setStatusFilter(status);
          setPlacementFilter(placement);
          setFocusLabel(label);
        }}
        onExport={exportRegistry}
      />

      {/* Search + chips */}
      <div className="flex flex-col gap-2">
        <input
          aria-label="Search spaces by name, slug, category, placement or description"
          placeholder="Search name, slug, category, placement, description…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]"
        />
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by status">
          <FilterChip
            label={`All statuses (${counts.total})`}
            active={statusFilter === ""}
            onClick={() => setStatusFilter("")}
            tip={{
              title: "All statuses",
              sections: STATUSES.map((st) => ({
                heading: st,
                body: STATUS_MEANING[st],
              })),
            }}
          />
          {STATUSES.map((st) => (
            <FilterChip
              key={st}
              label={`${st} (${spaces.filter((s) => s.status === st).length})`}
              active={statusFilter === st}
              dot={STATUS_COLOR[st]}
              onClick={() => setStatusFilter(statusFilter === st ? "" : st)}
              tip={{
                title: `${st} spaces`,
                sections: [
                  { heading: "Meaning", body: STATUS_MEANING[st] },
                  {
                    heading: "Count",
                    body: `${spaces.filter((s) => s.status === st).length} of ${counts.total} spaces (catalog as of ${inv.catalog_as_of}).`,
                  },
                ],
              }}
            />
          ))}
          <span className="mx-1 h-4 w-px bg-[var(--border)]" aria-hidden />
          <span role="group" aria-label="Filter by placement" className="flex flex-wrap gap-1.5">
            <FilterChip
              label={`Sidebar + library (${counts.total})`}
              active={placementFilter === ""}
              onClick={() => setPlacementFilter("")}
              tip={{
                title: "Placement",
                sections: PLACEMENTS.map((pl) => ({
                  heading: pl,
                  body: PLACEMENT_MEANING[pl],
                })),
              }}
            />
            {PLACEMENTS.map((pl) => (
              <FilterChip
                key={pl}
                label={`${pl} (${spaces.filter((s) => s.placement === pl).length})`}
                active={placementFilter === pl}
                onClick={() =>
                  setPlacementFilter(placementFilter === pl ? "" : pl)
                }
                tip={{
                  title: `${pl} spaces`,
                  sections: [
                    { heading: "Meaning", body: PLACEMENT_MEANING[pl] },
                    {
                      heading: "Source & date",
                      body: `Placement is a catalog fact, catalog as of ${inv.catalog_as_of}; it changes only via catalog sync, never by hand here.`,
                    },
                  ],
                }}
              />
            ))}
          </span>
        </div>
        <p className="text-xs text-[var(--dim)]" aria-live="polite">
          Showing {shown.length} of {counts.total}
          {focusLabel ? ` · focus: ${focusLabel}` : ""}.{" "}
          {STATUSES.map((st) => `${st}: ${STATUS_MEANING[st].split(".")[0]}.`).join(" ")}
        </p>
      </div>

      {selected && (
        <SpaceDetail
          key={selected.slug}
          space={selected}
          all={spaces}
          inv={inv}
          busy={update.isPending}
          onPatch={(patch) => update.mutate({ slug: selected.slug, ...patch })}
          onFocus={focusSpace}
          onClose={() => setSelectedSlug(null)}
        />
      )}

      {shown.length === 0 ? (
        <EmptyState
          title="No spaces match"
          body="Try a different search, status or placement — or reset the filters."
          actionLabel="Reset filters"
          onAction={() => {
            setSearch("");
            setStatusFilter("");
            setPlacementFilter("");
            setFocusLabel("");
          }}
        />
      ) : (
        groups.map((group) => {
          const isCollapsed = collapsed.has(group.key);
          return (
            <div key={group.key}>
              <GroupHeader
                label={group.label}
                count={group.items.length}
                collapsed={isCollapsed}
                onToggle={() =>
                  setCollapsed((prev) => {
                    const next = new Set(prev);
                    if (next.has(group.key)) next.delete(group.key);
                    else next.add(group.key);
                    return next;
                  })
                }
              />
              {!isCollapsed && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                  {group.items.map((space) => (
                    <SpaceCard
                      key={space.slug}
                      space={space}
                      all={spaces}
                      inv={inv}
                      focused={focusedSlug === space.slug}
                      selected={selectedSlug === space.slug}
                      onExpand={() =>
                        setSelectedSlug(
                          selectedSlug === space.slug ? null : space.slug,
                        )
                      }
                      onTogglePin={() =>
                        update.mutate({ slug: space.slug, pinned: !space.pinned })
                      }
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })
      )}
    </section>
  );
}

function FilterChip({
  label,
  active,
  dot,
  onClick,
  tip,
}: {
  label: string;
  active: boolean;
  dot?: string;
  onClick: () => void;
  tip: TipSpec;
}) {
  const lp = useLongPress(() => tip);
  return (
    <button
      type="button"
      aria-label={`Filter: ${label}`}
      aria-pressed={active}
      {...lp.handlers}
      style={pressStyle(lp.pressing)}
      className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
        active
          ? "bg-[var(--accent)] text-[var(--on-accent)]"
          : "border border-[var(--border)] text-[var(--dim)]"
      }`}
      onClick={onClick}
    >
      {dot && (
        <span
          className="h-2 w-2 rounded-full"
          style={{ background: dot }}
          aria-hidden
        />
      )}
      {label}
    </button>
  );
}

function GroupHeader({
  label,
  count,
  collapsed,
  onToggle,
}: {
  label: string;
  count: number;
  collapsed: boolean;
  onToggle: () => void;
}) {
  const lp = useLongPress(() => ({
    title: label,
    sections: [
      {
        heading: "What it is",
        body: `A registry group: ${count} space${count === 1 ? "" : "s"} under ${label}. Groups run Pinned first, then Sidebar/Library by category.`,
      },
      {
        heading: "Actions",
        body: "Tap the header to collapse or expand the group. Long-press a card inside for its full tooltip.",
      },
    ],
    actions: [{ label: collapsed ? "Expand group" : "Collapse group", onClick: onToggle }],
  }));
  return (
    <button
      type="button"
      aria-label={`${collapsed ? "Expand" : "Collapse"} group ${label} (${count})`}
      aria-expanded={!collapsed}
      {...lp.handlers}
      style={pressStyle(lp.pressing)}
      className="mb-2 mt-3 flex w-full items-center gap-2 text-left"
      onClick={onToggle}
    >
      <h3 className="font-mono2 shrink-0 text-[11px] uppercase tracking-widest text-[var(--dim)]">
        {label} ({count})
      </h3>
      <span className="h-px min-w-0 flex-1 bg-[var(--border)]" aria-hidden />
      <ChevronDown
        size={15}
        className="shrink-0 text-[var(--dim)]"
        style={{ transform: collapsed ? "rotate(-90deg)" : undefined }}
        aria-hidden
      />
    </button>
  );
}

function SpaceCard({
  space,
  all,
  inv,
  focused,
  selected,
  onExpand,
  onTogglePin,
}: {
  space: RegSpace;
  all: RegSpace[];
  inv: Inventory;
  focused: boolean;
  selected: boolean;
  onExpand: () => void;
  onTogglePin: () => void;
}) {
  const lp = useLongPress(() =>
    spaceTip(space, all, inv, { onExpand, onTogglePin }),
  );
  const icon = SPACE_ART[space.slug]?.icon;
  return (
    <button
      type="button"
      id={`registry-space-${space.slug}`}
      aria-label={`${space.name} (${space.slug}) — ${space.placement}, ${space.category}, ${space.status}${space.pinned ? ", pinned" : ""}. Tap to ${selected ? "close" : "expand"} details, long-press for tooltip`}
      aria-expanded={selected}
      {...lp.handlers}
      style={{
        ...pressStyle(lp.pressing),
        ...(focused || selected
          ? { outline: "2px solid var(--accent)", outlineOffset: 2 }
          : {}),
      }}
      className={`tile-press rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3 text-left ${
        space.status === "retired" ? "opacity-55" : ""
      }`}
      onClick={onExpand}
    >
      <span className="flex items-start gap-2">
        {icon ? (
          <img
            src={icon}
            alt=""
            className="h-10 w-10 shrink-0 rounded-lg object-cover"
            loading="lazy"
          />
        ) : (
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-[var(--raised)]">
            <Shapes size={18} style={{ color: "var(--accent)" }} aria-hidden />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="font-display block truncate text-sm font-semibold text-[var(--text)]">
            {space.name}
          </span>
          <span className="font-mono2 block truncate text-[10px] text-[var(--dim)]">
            {space.slug}
          </span>
        </span>
        <span
          className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
          style={{ background: STATUS_COLOR[space.status] }}
          title={space.status}
          aria-hidden
        />
        {space.pinned && (
          <Pin size={13} className="mt-0.5 shrink-0 text-[var(--accent)]" fill="currentColor" aria-hidden />
        )}
      </span>
      <span className="font-mono2 mt-2 block truncate text-[10px] uppercase tracking-wide text-[var(--dim)]">
        {space.placement} · {space.category} · {space.status}
      </span>
    </button>
  );
}

// ------------------------------------------------------------- overview

function RegistryOverview({
  spaces,
  inv,
  counts,
  recent,
  focusLabel,
  onFocus,
  onFilter,
  onExport,
}: {
  spaces: RegSpace[];
  inv: Inventory;
  counts: { total: number; sidebar: number; library: number; active: number; parked: number; retired: number; pinned: number };
  recent: RegSpace[];
  focusLabel: string;
  onFocus: (space: RegSpace) => void;
  onFilter: (status: Status | "", placement: Placement | "", label: string) => void;
  onExport: () => void;
}) {
  const [open, setOpen] = useState(true);
  const bySlug = new Map(spaces.map((s) => [s.slug, s]));
  const tiles: Array<{
    label: string;
    value: number;
    detail: string;
    onClick: () => void;
  }> = [
    {
      label: "Total",
      value: counts.total,
      detail: `${counts.sidebar} sidebar + ${counts.library} library, catalog as of ${inv.catalog_as_of}.`,
      onClick: () => onFilter("", "", "all spaces"),
    },
    {
      label: "Sidebar",
      value: counts.sidebar,
      detail: PLACEMENT_MEANING.sidebar,
      onClick: () => onFilter("", "sidebar", "sidebar spaces"),
    },
    {
      label: "Library",
      value: counts.library,
      detail: PLACEMENT_MEANING.library,
      onClick: () => onFilter("", "library", "library spaces"),
    },
    {
      label: "Active",
      value: counts.active,
      detail: STATUS_MEANING.active,
      onClick: () => onFilter("active", "", "active spaces"),
    },
    {
      label: "Parked",
      value: counts.parked,
      detail: STATUS_MEANING.parked,
      onClick: () => onFilter("parked", "", "parked spaces"),
    },
    {
      label: "Retired",
      value: counts.retired,
      detail: STATUS_MEANING.retired,
      onClick: () => onFilter("retired", "", "retired spaces"),
    },
  ];
  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <button
        type="button"
        aria-label={`${open ? "Collapse" : "Expand"} registry overview`}
        aria-expanded={open}
        className="flex w-full items-center gap-2 text-left"
        onClick={() => setOpen((v) => !v)}
      >
        <Info size={16} className="shrink-0 text-[var(--accent)]" aria-hidden />
        <span className="font-display min-w-0 flex-1 text-base font-bold text-[var(--text)]">
          Registry overview
        </span>
        <ChevronDown
          size={16}
          className="shrink-0 text-[var(--dim)]"
          style={{ transform: open ? undefined : "rotate(-90deg)" }}
          aria-hidden
        />
      </button>
      {open && (
        <div className="mt-3 flex flex-col gap-3">
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {tiles.map((tile) => (
              <StatTile key={tile.label} {...tile} inv={inv} />
            ))}
          </div>
          {focusLabel && (
            <p className="text-xs text-[var(--dim)]">
              Focus: <strong className="text-[var(--text)]">{focusLabel}</strong> —
              the list below follows it; reset filters to clear.
            </p>
          )}
          <div>
            <h3 className="font-mono2 text-[11px] uppercase tracking-widest text-[var(--dim)]">
              Recently updated
            </h3>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {recent.map((space) => (
                <button
                  key={space.slug}
                  type="button"
                  aria-label={`Focus ${space.name}, updated ${timeAgo(space.updated_at)}`}
                  className="rounded-full border border-[var(--border)] px-3 py-1 text-xs text-[var(--text)]"
                  onClick={() => onFocus(space)}
                >
                  {space.name} · {timeAgo(space.updated_at)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <h3 className="font-mono2 text-[11px] uppercase tracking-widest text-[var(--dim)]">
              Gang organs
            </h3>
            <p className="mt-1 text-sm text-[var(--dim)]">
              Four combined organ spaces carry the organs as tabs. The Library
              originals ({DELETED_ORIGINALS.join(", ")}) were deleted 2026-12-23 —
              they are not live spaces any more.
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {COMBINED_ORGANS.map((slug) => {
                const space = bySlug.get(slug);
                return (
                  <button
                    key={slug}
                    type="button"
                    aria-label={
                      space
                        ? `Focus ${ORGAN_LABEL[slug]}`
                        : `${ORGAN_LABEL[slug]} — not in the current catalog`
                    }
                    disabled={!space}
                    className="rounded-full border border-[var(--border)] px-3 py-1 text-xs text-[var(--text)] disabled:opacity-50"
                    onClick={() => space && onFocus(space)}
                  >
                    {ORGAN_LABEL[slug]}
                    {space ? "" : " (not in catalog)"}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <h3 className="font-mono2 text-[11px] uppercase tracking-widest text-[var(--dim)]">
              Deleted record
            </h3>
            <ul className="mt-1 flex flex-col gap-1 text-sm text-[var(--dim)]">
              {DELETED.map((d) => (
                <li key={d.slug}>
                  <strong className="text-[var(--text)]">{d.name}</strong>{" "}
                  <span className="font-mono2 text-[11px]">{d.slug}</span> — {d.detail}
                </li>
              ))}
              {inv.removed.length > 0 && (
                <li>
                  <strong className="text-[var(--text)]">Removed from catalog</strong>{" "}
                  <span className="font-mono2 text-[11px]">
                    {inv.removed.join(" · ")}
                  </span>{" "}
                  — registry edits kept; they return intact if the space comes back.
                </li>
              )}
            </ul>
          </div>
          <div>
            <button
              type="button"
              aria-label="Export registry JSON from overview"
              className={ghostBtn}
              onClick={onExport}
            >
              <span className="flex items-center gap-1.5">
                <Download size={14} /> Export registry JSON
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function StatTile({
  label,
  value,
  detail,
  inv,
  onClick,
}: {
  label: string;
  value: number;
  detail: string;
  inv: Inventory;
  onClick: () => void;
}) {
  const lp = useLongPress(() => ({
    title: `${label}: ${value}`,
    sections: [
      { heading: "What it is", body: detail },
      {
        heading: "Source & date",
        body: `${inventoryLabel(inv)} — ${inv.total} spaces (${inv.sidebar} sidebar + ${inv.library} library).`,
      },
    ],
    actions: [{ label: `Show ${label.toLowerCase()} spaces`, onClick }],
  }));
  return (
    <button
      type="button"
      aria-label={`${label}: ${value}. Tap to filter the registry`}
      {...lp.handlers}
      style={pressStyle(lp.pressing)}
      className="rounded-xl border border-[var(--border)] bg-[var(--raised)] px-2 py-2.5 text-center"
      onClick={onClick}
    >
      <span className="font-display block text-lg font-extrabold text-[var(--text)]">
        {value}
      </span>
      <span className="font-mono2 block text-[10px] uppercase tracking-wide text-[var(--dim)]">
        {label}
      </span>
    </button>
  );
}

// --------------------------------------------------------------- detail

function SpaceDetail({
  space,
  all,
  inv,
  busy,
  onPatch,
  onFocus,
  onClose,
}: {
  space: RegSpace;
  all: RegSpace[];
  inv: Inventory;
  busy: boolean;
  onPatch: (patch: {
    status?: Status;
    category?: Category;
    description?: string;
    notes?: string;
    pinned?: boolean;
  }) => void;
  onFocus: (space: RegSpace) => void;
  onClose: () => void;
}) {
  const hub = useHub();
  const [desc, setDesc] = useState(space.description);
  const [notes, setNotes] = useState(space.notes);
  const [reloadNonce, setReloadNonce] = useState(0);
  const viewer = STATIC_VIEWER[space.slug];
  const related = relatedSpaces(space, all);
  const node = hub.state.nodes.find(
    (n) =>
      n.kind === "space" &&
      metaStr(n, "slug") === space.slug &&
      (!metaStr(n, "host") || metaStr(n, "host") === "Dayne"),
  );
  const icon = SPACE_ART[space.slug]?.icon;
  const lp = useLongPress(() =>
    spaceTip(space, all, inv, {
      onExpand: onClose,
      onTogglePin: () => onPatch({ pinned: !space.pinned }),
    }),
  );
  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      hub.notice(`${label} copied.`);
    } catch {
      hub.notice(`Couldn't copy — ${label}: ${text}`);
    }
  };
  const facts: Array<{ label: string; value: string; detail: string }> = [
    { label: "Placement", value: space.placement, detail: PLACEMENT_MEANING[space.placement] },
    { label: "Status", value: space.status, detail: STATUS_MEANING[space.status] },
    { label: "Category", value: space.category, detail: CATEGORY_MEANING[space.category] },
    {
      label: "Runtime",
      value: space.runtime || "unknown",
      detail: `From the catalog/scan (${inventoryLabel(inv)}).`,
    },
    {
      label: "Pinned",
      value: space.pinned ? "yes" : "no",
      detail: "Pinned spaces list first in the registry and the sidebar Spaces expansion.",
    },
    {
      label: "Updated",
      value: timeAgo(space.updated_at),
      detail: `Registry entry last updated ${fmtWhen(space.updated_at)}.`,
    },
    {
      label: "Description source",
      value: space.description_source,
      detail:
        space.description_source === "user"
          ? "Edited by hand — catalog sync never overwrites it."
          : space.description_source === "space.json"
            ? "Verbatim from the space's space.json at catalog time."
            : "Short registry one-liner (space.json had no description).",
    },
  ];
  return (
    <article
      aria-label={`${space.name} detail`}
      className="rounded-[var(--radius)] border border-[var(--accent)] bg-[var(--surface)] p-4"
    >
      <div className="flex items-start gap-3" {...lp.handlers} style={pressStyle(lp.pressing)}>
        {icon ? (
          <img src={icon} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
        ) : (
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[var(--raised)]">
            <Shapes size={22} style={{ color: "var(--accent)" }} aria-hidden />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="font-display truncate text-lg font-bold text-[var(--text)]">
            {space.name}
          </h3>
          <button
            type="button"
            aria-label={`Copy slug ${space.slug}`}
            className="font-mono2 flex items-center gap-1 text-xs text-[var(--dim)]"
            onClick={() => void copy(space.slug, "Slug")}
          >
            {space.slug} <Copy size={11} aria-hidden />
          </button>
        </div>
        <span
          className="mt-1.5 h-3 w-3 shrink-0 rounded-full"
          style={{ background: STATUS_COLOR[space.status] }}
          title={space.status}
          aria-hidden
        />
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          aria-label={`Open space ${space.name}`}
          className={primaryBtn}
          onClick={() => {
            if (node) void playNode(hub, node);
            else hub.notice(`No hub tile for ${space.name} yet — catalog sync will add one.`);
          }}
        >
          <span className="flex items-center gap-1.5">
            Open
          </span>
        </button>
        <button
          type="button"
          aria-label={`${space.pinned ? "Unpin" : "Pin"} ${space.name}`}
          aria-pressed={space.pinned}
          className={ghostBtn}
          disabled={busy}
          onClick={() => onPatch({ pinned: !space.pinned })}
        >
          <span className="flex items-center gap-1.5">
            <Pin size={14} /> {space.pinned ? "Unpin" : "Pin"}
          </span>
        </button>
        <button
          type="button"
          aria-label={`Focus ${space.name} in the registry list`}
          className={ghostBtn}
          onClick={() => onFocus(space)}
        >
          <span className="flex items-center gap-1.5">
            <Crosshair size={14} /> Focus
          </span>
        </button>
        <button
          type="button"
          aria-label={`Copy ${space.name} registry entry`}
          className={ghostBtn}
          onClick={() =>
            void copy(
              `${space.name} (${space.slug}) — ${space.placement}, ${space.category}, ${space.status}${space.description ? `\n${space.description}` : ""}`,
              "Registry entry",
            )
          }
        >
          <span className="flex items-center gap-1.5">
            <Copy size={14} /> Copy
          </span>
        </button>
        <button
          type="button"
          aria-label={`Close ${space.name} detail`}
          className={ghostBtn}
          onClick={onClose}
        >
          <span className="flex items-center gap-1.5">
            <X size={14} /> Close
          </span>
        </button>
      </div>

      {/* Snapshot panel */}
      <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--raised)] p-3">
        {viewer ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 text-sm font-medium text-[var(--text)]">
                Static viewer export — snapshot, not the live space
              </span>
              <button
                type="button"
                aria-label={`Reload ${space.name} static viewer`}
                className={ghostBtn}
                onClick={() => setReloadNonce((n) => n + 1)}
              >
                Reload viewer
              </button>
              <a
                href={viewer}
                target="_blank"
                rel="noreferrer"
                aria-label={`Open ${space.name} static viewer in a new tab`}
                className={ghostBtn}
              >
                Open viewer ↗
              </a>
            </div>
            <iframe
              key={reloadNonce}
              src={viewer}
              title={`${space.name} static viewer export`}
              className="mt-2 h-80 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)]"
              loading="lazy"
            />
          </>
        ) : (
          <p className="text-sm text-[var(--dim)]">
            Snapshot/detail panel — sibling spaces can't embed live inside this
            one, so there are no dead blank frames: use <strong>Open</strong> for
            the real space. Research is the exception (static viewer export).
          </p>
        )}
      </div>

      {/* 7 fact tiles */}
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {facts.map((fact) => (
          <FactTile key={fact.label} {...fact} inv={inv} />
        ))}
      </div>

      <DetailSection title="About">
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text)]">
          {space.description ||
            (space.slug === "court"
              ? "Description deliberately not copied into this registry — details stay in Court itself."
              : "No description recorded yet — add one under Manage.")}
        </p>
        {EXTRA[space.slug] && (
          <p className="mt-1.5 text-sm text-[var(--dim)]">{EXTRA[space.slug]}</p>
        )}
        {space.notes && (
          <p className="mt-1.5 whitespace-pre-wrap text-sm text-[var(--dim)]">
            Notes: {space.notes}
          </p>
        )}
      </DetailSection>

      <DetailSection title="Related">
        {related.length === 0 ? (
          <p className="text-sm text-[var(--dim)]">No related spaces recorded.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {related.map((rel) => (
              <RelatedChip key={rel.slug} space={rel} all={all} inv={inv} onFocus={onFocus} />
            ))}
          </div>
        )}
      </DetailSection>

      <DetailSection title="Manage">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={labelCls} htmlFor={`reg-status-${space.slug}`}>
              Status
            </label>
            <select
              id={`reg-status-${space.slug}`}
              aria-label={`Status for ${space.name}`}
              value={space.status}
              disabled={busy}
              onChange={(e) => onPatch({ status: e.target.value as Status })}
              className={inputCls}
            >
              {STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-[var(--dim)]">{STATUS_MEANING[space.status]}</p>
          </div>
          <div>
            <label className={labelCls} htmlFor={`reg-category-${space.slug}`}>
              Category
            </label>
            <select
              id={`reg-category-${space.slug}`}
              aria-label={`Category for ${space.name}`}
              value={space.category}
              disabled={busy}
              onChange={(e) => onPatch({ category: e.target.value as Category })}
              className={inputCls}
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-[var(--dim)]">
              {CATEGORY_MEANING[space.category]}
            </p>
          </div>
        </div>
        <form
          className="mt-3 flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            onPatch({
              ...(space.slug === "court" ? {} : { description: desc }),
              notes,
            });
            hub.notice(`${space.name} registry entry saved.`);
          }}
        >
          {space.slug !== "court" && (
            <div>
              <label className={labelCls} htmlFor={`reg-desc-${space.slug}`}>
                Description
              </label>
              <textarea
                id={`reg-desc-${space.slug}`}
                {...FIELDS.updateSpace.description}
                aria-label={`Description for ${space.name}`}
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                rows={3}
                className={inputCls}
              />
            </div>
          )}
          <div>
            <label className={labelCls} htmlFor={`reg-notes-${space.slug}`}>
              Notes
            </label>
            <textarea
              id={`reg-notes-${space.slug}`}
              {...FIELDS.updateSpace.notes}
              aria-label={`Notes for ${space.name}`}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className={inputCls}
            />
          </div>
          <div>
            <button
              type="submit"
              aria-label={`Save ${space.name} description and notes`}
              className={primaryBtn}
              disabled={busy}
            >
              {busy ? "Saving…" : "Save description & notes"}
            </button>
          </div>
        </form>
      </DetailSection>

      <DetailSection title="Provenance">
        <p className="text-sm leading-relaxed text-[var(--dim)]">
          Inventory: {inventoryLabel(inv)} — {inv.total} spaces ({inv.sidebar}{" "}
          sidebar + {inv.library} library). Description source:{" "}
          {space.description_source}. Placement is a catalog fact (syncCatalog);
          status, category, notes and pin are editable here and preserved across
          catalog syncs. Registry entry last updated {fmtWhen(space.updated_at)}.
          {viewer
            ? " Embedded viewer is the static central export snapshot, not the live space."
            : ""}
        </p>
      </DetailSection>
    </article>
  );
}

function DetailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="mt-4">
      <h4 className="font-mono2 text-[11px] uppercase tracking-widest text-[var(--dim)]">
        {title}
      </h4>
      <div className="mt-1.5">{children}</div>
    </section>
  );
}

function FactTile({
  label,
  value,
  detail,
  inv,
}: {
  label: string;
  value: string;
  detail: string;
  inv: Inventory;
}) {
  const lp = useLongPress(() => ({
    title: `${label}: ${value}`,
    sections: [
      { heading: "What it means", body: detail },
      { heading: "Source & date", body: inventoryLabel(inv) },
    ],
  }));
  return (
    <div
      {...lp.handlers}
      style={pressStyle(lp.pressing)}
      className="rounded-xl border border-[var(--border)] bg-[var(--raised)] px-3 py-2"
      tabIndex={0}
      role="button"
      aria-label={`${label}: ${value}. Long-press for detail`}
    >
      <span className="font-mono2 block text-[10px] uppercase tracking-wide text-[var(--dim)]">
        {label}
      </span>
      <span className="block truncate text-sm font-semibold text-[var(--text)]">
        {value}
      </span>
    </div>
  );
}

function RelatedChip({
  space,
  all,
  inv,
  onFocus,
}: {
  space: RegSpace;
  all: RegSpace[];
  inv: Inventory;
  onFocus: (space: RegSpace) => void;
}) {
  const lp = useLongPress(() =>
    spaceTip(space, all, inv, {
      onExpand: () => onFocus(space),
      onTogglePin: () => {},
    }),
  );
  return (
    <button
      type="button"
      aria-label={`Focus related space ${space.name} (${space.status})`}
      {...lp.handlers}
      style={pressStyle(lp.pressing)}
      className="flex items-center gap-1.5 rounded-full border border-[var(--border)] px-3 py-1 text-xs text-[var(--text)]"
      onClick={() => onFocus(space)}
    >
      <span
        className="h-2 w-2 rounded-full"
        style={{ background: STATUS_COLOR[space.status] }}
        aria-hidden
      />
      {space.name}
    </button>
  );
}
