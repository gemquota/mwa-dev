// Standalone GitHub Pages shim (2026-12-31).
//
// The docs/ build of this client is published to GitHub Pages
// (gemquota.github.io/mwa-dev), where there is no Space server.
// The Pages client now talks to the public demo server on Vercel
// (api/actions.mjs); this read-only shim is the graceful fallback
// when that server is unreachable, and renders directly for
// file: / ?standalone=1. Same cloth / tapestry / loom ideas with
// clearly-labelled sample content, no network calls, nothing read
// from or written to the real hub. The live Space never takes
// this path, so live behaviour is unchanged.

import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  BookMarked,
  ChevronDown,
  ClipboardList,
  ExternalLink,
  Github,
  Info,
  MessagesSquare,
  Shapes,
  Waypoints,
  type LucideIcon,
} from "lucide-react";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";

export function isStandaloneHost(): boolean {
  try {
    const { protocol, search } = window.location;
    if (new URLSearchParams(search).get("standalone") === "1") return true;
    return protocol === "file:";
  } catch {
    return false;
  }
}

const REPO_URL = "https://github.com/gemquota/mwa-dev";

// ------------------------------------------------------------ demo data
// Sample content only. Nothing here is Dayne's live hub data; the
// names are generic stand-ins for the kinds of threads, spaces and
// work the real hub holds.

interface DemoThread {
  id: string;
  title: string;
  blurb: string;
  keywords: string[];
}

const SIM_THREADS: DemoThread[] = [
  {
    id: "boids",
    title: "Neural Boids",
    blurb: "Flocking agents with small neural controllers; parity and FPS proof live here.",
    keywords: ["boid", "flock", "neural", "agent", "fps", "parity"],
  },
  {
    id: "vepa",
    title: "VEPA particles",
    blurb: "Particle sandbox experiments — energy audits, emergence claims kept honest.",
    keywords: ["vepa", "particle", "energy", "emergence", "sandbox"],
  },
  {
    id: "ecology",
    title: "Alien Ecology",
    blurb: "Flora and fauna simulation; every organism visible, counts match the alive count.",
    keywords: ["ecology", "alien", "flora", "fauna", "tree", "organism"],
  },
];

const HUB_THREADS: DemoThread[] = [
  {
    id: "hub-build",
    title: "Hub building",
    blurb: "Threads grid, cloths and tapestries, loom routing — the mwa-dev build itself.",
    keywords: ["hub", "cloth", "tapestry", "loom", "grid", "thread", "tile"],
  },
  {
    id: "deploy",
    title: "Deploy & review",
    blurb: "GitHub pushes, Pages publishing, outside review rounds and their fixes.",
    keywords: ["deploy", "github", "pages", "push", "review", "ship"],
  },
];

const ALL_THREADS = [...SIM_THREADS, ...HUB_THREADS];

const FALLBACK_THREAD: DemoThread = {
  id: "hub-build",
  title: "Hub building",
  blurb: "Threads grid, cloths and tapestries, loom routing — the mwa-dev build itself.",
  keywords: ["hub", "cloth", "tapestry", "loom"],
};

const DEMO_SPACES: Array<{ name: string; blurb: string; status: string }> = [
  { name: "Neural Boids", blurb: "Artificial-life flocking simulation", status: "active" },
  { name: "VEPA", blurb: "Particle sandbox", status: "active" },
  { name: "Alien Ecology", blurb: "Ecosystem simulation", status: "active" },
  { name: "Gang KB", blurb: "Structured knowledge base", status: "active" },
  { name: "Heartbeat", blurb: "Background pulse and checks", status: "active" },
  { name: "Research", blurb: "Deep-research reports", status: "parked" },
];

const DEMO_WORK: Array<{ title: string; status: string; detail: string }> = [
  { title: "Loom routing scope check", status: "done", detail: "Validated server-side before delivery" },
  { title: "Exactly-once routing ledger", status: "done", detail: "Stable routing IDs, retries dedupe" },
  { title: "Pages standalone shim", status: "working", detail: "This read-only demo surface" },
  { title: "Phone feel check", status: "queued", detail: "Grid gestures on the moto g57" },
];

type DemoSection = "threads" | "spaces" | "work" | "about";

const SECTIONS: Array<{ id: DemoSection; label: string; icon: LucideIcon }> = [
  { id: "threads", label: "Threads", icon: MessagesSquare },
  { id: "spaces", label: "Spaces", icon: Shapes },
  { id: "work", label: "Work", icon: ClipboardList },
  { id: "about", label: "How it works", icon: BookMarked },
];

// ------------------------------------------------------------- pieces

function ThreadTile({
  thread,
  selected,
  onSelect,
}: {
  thread: DemoThread;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <div
      className={`relative flex min-h-24 flex-col justify-between rounded-[10px] bg-[var(--raised)] p-2 ${
        selected ? "outline-2 outline-[var(--accent)] -outline-offset-2" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-1">
        <MessagesSquare size={18} className="shrink-0 text-[#7dd3fc]" aria-hidden />
        <button
          type="button"
          aria-label={`About demo thread ${thread.title}`}
          aria-pressed={selected}
          onClick={onSelect}
          className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--dim)]"
        >
          <Info size={16} aria-hidden />
        </button>
      </div>
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className="mt-1 text-left text-sm font-semibold leading-tight text-[var(--text)]"
      >
        {thread.title}
      </button>
    </div>
  );
}

/** A cloth is just a border around its threads; a tapestry is a
 *  further (double) border around cloths. The ∨ tab at the top
 *  centre expands the title and detail downward — cloths and
 *  tapestries only; threads keep title, icon and buttons on the
 *  face persistently, exactly as in the live hub. */
function BorderGroup({
  kind,
  name,
  detail,
  children,
}: {
  kind: "cloth" | "tapestry";
  name: string;
  detail: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section
      aria-label={`${kind === "cloth" ? "Cloth" : "Tapestry"} ${name} (demo)`}
      className={`relative rounded-[14px] p-2 pt-4 ${
        kind === "tapestry"
          ? "border-2 border-double border-[var(--accent)]"
          : "border-2 border-[var(--accent)]"
      }`}
    >
      <span className="absolute -top-2.5 left-3 bg-[var(--bg)] px-1.5 text-xs font-semibold text-[var(--text)]">
        {name}
        <span className="ml-1 font-normal text-[var(--dim)]">
          {kind === "cloth" ? "cloth" : "tapestry"}
        </span>
      </span>
      <button
        type="button"
        aria-label={`${open ? "Collapse" : "Expand"} ${name} details`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="absolute -top-3.5 left-1/2 flex h-7 w-9 -translate-x-1/2 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)]"
      >
        <ChevronDown
          size={16}
          aria-hidden
          className={open ? "rotate-180 transition-transform" : "transition-transform"}
        />
      </button>
      {open && (
        <p className="tile-tab-expand mb-2 rounded-[10px] bg-[var(--surface)] px-2.5 py-2 text-sm text-[var(--dim)]">
          {detail}
        </p>
      )}
      {children}
    </section>
  );
}

function LoomDemo() {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<{
    target: DemoThread;
    matched: string[];
  } | null>(null);

  const route = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) {
      setError("Write a message for the demo Loom to route first.");
      setReceipt(null);
      return;
    }
    setError("");
    const lower = trimmed.toLowerCase();
    let best: { target: DemoThread; matched: string[] } | null = null;
    for (const thread of ALL_THREADS) {
      const matched = thread.keywords.filter((k) => lower.includes(k));
      if (matched.length > 0 && (!best || matched.length > best.matched.length)) {
        best = { target: thread, matched };
      }
    }
    // No keyword hit: the demo Loom holds it rather than guessing —
    // the live one asks the router model and validates scope.
    setReceipt(best ?? { target: FALLBACK_THREAD, matched: [] });
  };

  return (
    <section
      aria-label="Loom routing demo"
      className="rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-3"
    >
      <h2 className="flex items-center gap-2 font-display text-base font-bold text-[var(--text)]">
        <Waypoints size={18} className="text-[var(--accent)]" aria-hidden />
        Talk to the Loom
      </h2>
      <p className="mt-1 text-sm text-[var(--dim)]">
        In the live hub you talk to a cloth's Loom and it routes your message to
        the right thread. Try the demo version — keyword matching only, nothing
        leaves this page.
      </p>
      <form onSubmit={route} className="mt-3">
        <label htmlFor="loom-demo-input" className="text-sm font-medium text-[var(--text)]">
          Message for the Loom
        </label>
        <div className="mt-1 flex gap-2">
          <input
            id="loom-demo-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="e.g. check the boids FPS parity"
            className="min-w-0 flex-1 rounded-[10px] border border-[var(--border)] bg-[var(--raised)] px-3 py-2 text-base text-[var(--text)]"
          />
          <button
            type="submit"
            className="shrink-0 rounded-[10px] bg-[var(--accent)] px-4 py-2 font-semibold text-[var(--on-accent)]"
          >
            Route
          </button>
        </div>
        {error && (
          <p role="alert" className="mt-2 text-sm text-[var(--danger)]">
            {error}
          </p>
        )}
      </form>
      {receipt && (
        <p className="mt-3 rounded-[10px] bg-[var(--raised)] px-3 py-2 text-sm text-[var(--text)]">
          Demo route → <strong>{receipt.target.title}</strong>
          {receipt.matched.length > 0
            ? ` (matched: ${receipt.matched.join(", ")})`
            : " (no keyword match — held at the hub thread rather than guessed)"}
          . In the live Space the Loom validates scope server-side before
          delivery and records an exactly-once receipt.
        </p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- app

export function StandaloneHub() {
  const [section, setSection] = useState<DemoSection>("threads");
  const [selectedThread, setSelectedThread] = useState<DemoThread>(
    () => SIM_THREADS.find((t) => t.id === "boids") ?? FALLBACK_THREAD,
  );
  const [selectedSpace, setSelectedSpace] = useState<{ name: string; blurb: string; status: string }>(
    DEMO_SPACES[0] ?? { name: "Spaces", blurb: "Sample entry", status: "demo" },
  );

  const threadGrid = (threads: DemoThread[]) => (
    <div className="grid grid-cols-3 gap-1.5">
      {threads.map((t) => (
        <ThreadTile
          key={t.id}
          thread={t}
          selected={selectedThread.id === t.id}
          onSelect={() => setSelectedThread(t)}
        />
      ))}
    </div>
  );

  const body = useMemo(() => {
    if (section === "spaces") {
      return (
        <div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {DEMO_SPACES.map((s) => (
              <button
                key={s.name}
                type="button"
                aria-pressed={selectedSpace.name === s.name}
                onClick={() => setSelectedSpace(s)}
                className={`rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-3 text-left ${
                  selectedSpace.name === s.name
                    ? "outline-2 outline-[var(--accent)] -outline-offset-2"
                    : ""
                }`}
              >
                <Shapes size={20} className="text-[var(--accent)]" aria-hidden />
                <span className="mt-2 block font-display text-sm font-bold text-[var(--text)]">
                  {s.name}
                </span>
                <span className="mt-0.5 block text-xs text-[var(--dim)]">{s.status}</span>
              </button>
            ))}
          </div>
          <p className="mt-3 rounded-[12px] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--text)]">
            <strong>{selectedSpace.name}</strong> — {selectedSpace.blurb}. Sample
            entry; the live registry tracks every real Space, its placement and
            status.
          </p>
        </div>
      );
    }
    if (section === "work") {
      return (
        <ul className="divide-y divide-[var(--border)] rounded-[14px] border border-[var(--border)] bg-[var(--surface)]">
          {DEMO_WORK.map((w) => (
            <li key={w.title} className="px-3 py-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-semibold text-[var(--text)]">{w.title}</span>
                <span className="shrink-0 rounded-full border border-[var(--border)] px-2 py-0.5 text-xs text-[var(--dim)]">
                  {w.status}
                </span>
              </div>
              <p className="mt-0.5 text-sm text-[var(--dim)]">{w.detail}</p>
            </li>
          ))}
        </ul>
      );
    }
    if (section === "about") {
      return (
        <div className="space-y-3 text-sm leading-relaxed text-[var(--text)]">
          <p>
            <strong>mwa-dev</strong> is the development clone of Mwa, a personal
            hub Space in Muse: threads, Spaces, feed, goals, files and a work
            queue in one place, organised by hand on a phone-first grid.
          </p>
          <p>
            Threads file into <strong>cloths</strong> — nothing but a border
            around them — and cloths nest inside <strong>tapestries</strong>, a
            further border. Cloths and tapestries carry a ∨ tab that expands
            their title and controls; threads keep their title, icon and
            buttons on the face at every size, down to a quarter cell.
          </p>
          <p>
            Each cloth has a <strong>Loom</strong>: a router thread you talk to
            instead of picking a destination. It validates scope server-side
            before delivery — a message can never land outside its cloth — and
            an exactly-once ledger means a retry can never deliver twice.
          </p>
          <p>
            This GitHub Pages build is a static, read-only demo of that surface.
            It has no server, no account and no live data. The real app runs as
            the mwa-dev Space in Muse; the source, including this shim, is in
            the repository.
          </p>
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-[10px] bg-[var(--accent)] px-4 py-2 font-semibold text-[var(--on-accent)]"
          >
            <Github size={18} aria-hidden />
            gemquota/mwa-dev on GitHub
            <ExternalLink size={14} aria-hidden />
          </a>
        </div>
      );
    }
    return (
      <div className="space-y-4">
        <BorderGroup
          kind="tapestry"
          name="Simulations & hub"
          detail="A tapestry is a further border around cloths. Its Superloom routes across everything inside it. Tap the ∨ again to retract."
        >
          <div className="space-y-3">
            <BorderGroup
              kind="cloth"
              name="Simulations"
              detail="A cloth is just a border around its threads. Long-press a thread in the live hub to drag it in or out; the cloth grows to wrap its contents."
            >
              {threadGrid(SIM_THREADS)}
            </BorderGroup>
            <BorderGroup
              kind="cloth"
              name="Building the hub"
              detail="Threads about the hub itself, filed in their own cloth inside the same tapestry."
            >
              {threadGrid(HUB_THREADS)}
            </BorderGroup>
          </div>
        </BorderGroup>
        <p className="rounded-[12px] bg-[var(--surface)] px-3 py-2.5 text-sm text-[var(--text)]">
          <strong>{selectedThread.title}</strong> — {selectedThread.blurb}
        </p>
        <LoomDemo />
      </div>
    );
    // threadGrid/selectedThread are read inside; deps below cover them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, selectedThread, selectedSpace]);

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <div className="mx-auto max-w-3xl px-4 pb-safe-offset-6 lg:pb-10">
        <header className="pt-5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl font-extrabold">mwa-dev</h1>
            <span className="rounded-full border border-[var(--accent)] px-2.5 py-0.5 text-xs font-semibold text-[var(--accent)]">
              GitHub Pages · read-only demo
            </span>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
            This is the public static build of the mwa-dev hub. It runs without
            the Space server, so it shows sample content only — nothing here
            reads or writes the real hub. The live app is the mwa-dev Space in
            Muse;{" "}
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-[var(--accent)] underline"
            >
              source on GitHub
            </a>
            .
          </p>
        </header>

        <nav aria-label="Demo sections" className="mt-4 flex flex-wrap gap-1.5">
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={section === id}
              onClick={() => setSection(id)}
              className={`flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-semibold ${
                section === id
                  ? "bg-[var(--accent)] text-[var(--on-accent)]"
                  : "border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
              }`}
            >
              <Icon size={16} aria-hidden />
              {label}
            </button>
          ))}
        </nav>

        <main className="mt-4">{body}</main>

        <footer className="mt-6 border-t border-[var(--border)] pt-3 text-xs text-[var(--dim)]">
          Sample threads, spaces and work shown for demonstration. No live data,
          no account, no writes — open the mwa-dev Space in Muse for the real
          hub.
        </footer>
      </div>
    </div>
  );
}
