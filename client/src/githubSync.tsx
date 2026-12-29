// GitHub sync panel — the Work Queue's actual GitHub sync, like
// Console / 💕🦑🐙: mwa-pub (gemquota/mwa-pub) and mwa-dev
// (gemquota/mwa-dev), UI labels exactly mwa-pub / mwa-dev with real
// repo names as provenance. Live HEAD/branches/commits are fetched
// from GitHub server-side (public repos); Sync diffs live HEAD
// against the recorded baseline and records the new one. Branch
// create/delete needs write access, so those stay agent-mediated and
// read requested/refused until evidence lands — never fake-done.
// The gang-queue tasks below it are kept and refined, not replaced.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { GitBranch, GitCommitHorizontal, RefreshCw, Trash2 } from "lucide-react";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { gatedFetch, ghostBtn, inputCls, invalidateGated, labelCls, primaryBtn, timeAgo, useHub } from "./shared";

const FIELDS = actionFields<typeof Actions>();

type GithubState = ApiResponse<typeof api, "getGithubSync">;
type Repo = GithubState["repos"][number]["repo"];
type Branch = GithubState["branches"][number];

/** UI labels for Mwa's own repos; the real repo name is provenance. */
const REPO_LABEL: Record<Repo, string> = {
  "gemquota/mwa-pub": "mwa-pub",
  "gemquota/mwa-dev": "mwa-dev",
};
const repoLabel = (repo: Repo) => REPO_LABEL[repo];

const LANES: Array<{ status: Branch["status"]; label: string; color: string }> = [
  { status: "active", label: "Active", color: "#2dd4bf" },
  { status: "requested", label: "Requested", color: "#f5b544" },
  { status: "parked", label: "Parked", color: "#8a8a99" },
  { status: "merged", label: "Merged", color: "#c084fc" },
  { status: "refused", label: "Refused", color: "#f28b82" },
  { status: "deleted", label: "Deleted", color: "#65626f" },
];

export function GithubSyncPanel() {
  const hub = useHub();
  const queryClient = useQueryClient();
  const state = useQuery({
    queryKey: ["github-sync"],
    queryFn: () => gatedFetch("github-sync", 10000, () => api.getGithubSync({ force: false })),
    notifyOnChangeProps: ["data", "error", "isPending", "isError"],
    refetchInterval: (query) =>
      query.state.data?.repos.some((r) => r.syncPendingAt) ||
      query.state.data?.branches.some((b) => b.status === "requested")
        ? 20000
        : false,
  });
  const invalidate = () => {
    invalidateGated(queryClient, "github-sync", ["github-sync"]);
    hub.refresh();
  };
  const sync = useMutation({
    mutationFn: (repo?: Repo) => api.requestGithubSync(repo ? { repo } : {}),
    onSuccess: (r) => {
      hub.notice(r.note);
      invalidate();
    },
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Sync request failed."),
  });

  const data = state.data;
  return (
    <section
      aria-label="GitHub repo sync for Mwa — mwa-pub (gemquota/mwa-pub) and mwa-dev (gemquota/mwa-dev)"
      className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4"
    >
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="font-display flex items-center gap-2 text-base font-bold text-[var(--text)]">
            <GitBranch size={17} style={{ color: "var(--accent)" }} aria-hidden />
            Mwa GitHub sync
          </h3>
          <p className="mt-0.5 text-sm text-[var(--dim)]">
            The Work Queue's GitHub sync for the Mwa Space itself:{" "}
            <span className="font-mono2 text-xs font-semibold text-[var(--text)]">mwa-pub</span>{" "}
            (<span className="font-mono2 text-xs">gemquota/mwa-pub</span>) ·{" "}
            <span className="font-mono2 text-xs font-semibold text-[var(--text)]">mwa-dev</span>{" "}
            (<span className="font-mono2 text-xs">gemquota/mwa-dev</span>).
            Live HEAD, branches and commits fetch from GitHub; Sync
            records the baseline. Branch create/delete runs through your
            agent and reads requested until evidence lands.
          </p>
        </div>
        <button
          type="button"
          aria-label="Sync both Mwa repos now — mwa-pub and mwa-dev"
          className={primaryBtn}
          disabled={sync.isPending || (data ? !data.canAct : false)}
          title={data && !data.canAct ? "Owner/Gem only" : undefined}
          onClick={() => sync.mutate(undefined)}
        >
          <span className="flex items-center gap-1.5">
            <RefreshCw size={14} /> {sync.isPending ? "Requesting…" : "Sync repos"}
          </span>
        </button>
      </div>
      {data && !data.canAct && (
        <p className="mt-2 text-xs text-[var(--dim)]">
          Read-only for this viewer — sync and branch ops are owner/Gem tasks.
        </p>
      )}
      {data && <GithubOverallStatus repos={data.repos} />}
      {state.isPending ? (
        <p className="mt-3 text-sm text-[var(--dim)]">Loading GitHub sync state…</p>
      ) : state.isError || !data ? (
        <p className="mt-3 text-sm" style={{ color: "var(--danger)" }}>
          GitHub sync state couldn't load
          {state.error instanceof Error ? `: ${state.error.message}` : ""}.
        </p>
      ) : (
        <div className="mt-3 flex flex-col gap-5">
          {data.repos.map((repo) => (
            <RepoBlock
              key={repo.repo}
              repo={repo}
              branches={data.branches.filter((b) => b.repo === repo.repo)}
              commits={data.commits.filter((c) => c.repo === repo.repo)}
              log={data.log.filter((l) => l.repo === repo.repo)}
              canAct={data.canAct}
              syncing={sync.isPending}
              onSync={() => sync.mutate(repo.repo)}
              invalidate={invalidate}
            />
          ))}
        </div>
      )}
    </section>
  );
}

/** Overall line derived from the same repo states it sits above. */
function GithubOverallStatus({ repos }: { repos: GithubState["repos"] }) {
  const failed = repos.filter((r) => r.liveError);
  const never = repos.filter((r) => !r.lastSyncAt && !r.empty);
  const behind = repos.filter(
    (r) => r.liveHead && (!r.baseVersion || r.behindBy === null || r.behindBy > 0),
  );
  const empty = repos.filter((r) => r.empty);
  const text = failed.length
    ? `❌ GitHub fetch failed for ${failed.map((r) => r.label).join(", ")} — showing last good state, baselines not moved`
    : never.length
      ? `🕐 Never synced — press Sync repos to set the ${never.map((r) => r.label).join(" + ")} baseline${never.length === 1 ? "" : "s"}${empty.length ? ` (${empty.map((r) => r.label).join(", ")} is empty on GitHub)` : ""}`
      : behind.length
        ? `⚠️ ${behind.map((r) => `${r.label}${r.behindBy ? ` ${r.behindBy} new` : " new commits"}`).join(" · ")} since baseline — press Sync repos`
        : `✅ In sync${empty.length ? ` · ${empty.map((r) => r.label).join(", ")} empty (no commits yet)` : ""}`;
  return (
    <p className="font-mono2 mt-2 text-xs font-semibold text-[var(--text)]" aria-live="polite">
      {text}
    </p>
  );
}

function RepoBlock({
  repo,
  branches,
  commits,
  log,
  canAct,
  syncing,
  onSync,
  invalidate,
}: {
  repo: GithubState["repos"][number];
  branches: Branch[];
  commits: GithubState["commits"];
  log: GithubState["log"];
  canAct: boolean;
  syncing: boolean;
  onSync: () => void;
  invalidate: () => void;
}) {
  const hub = useHub();
  const label = repoLabel(repo.repo);
  const [branchName, setBranchName] = useState("");
  const [branchBase, setBranchBase] = useState("main");
  const [branchNote, setBranchNote] = useState("");
  const [formError, setFormError] = useState("");

  const saveRecord = useMutation({
    mutationFn: () =>
      api.upsertBranchRecord({
        repo: repo.repo,
        name: branchName.trim(),
        base: branchBase.trim() || "main",
        status: "parked",
        note: branchNote.trim(),
      }),
    onSuccess: () => {
      hub.notice(`Branch record ${branchName.trim()} saved on ${label} (parked, local record).`);
      setBranchName("");
      setBranchNote("");
      invalidate();
    },
    onError: (e) => setFormError(e instanceof Error ? e.message : "Save failed."),
  });
  const branchOp = useMutation({
    mutationFn: (args: { op: "create" | "delete"; name: string }) =>
      api.requestBranchOp({
        repo: repo.repo,
        op: args.op,
        name: args.name,
        base: branchBase.trim() || "main",
        note: branchNote.trim(),
      }),
    onSuccess: (r) => {
      hub.notice(r.note);
      invalidate();
    },
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Branch op failed."),
  });
  const deleteRecord = useMutation({
    mutationFn: (id: number) => api.deleteBranchRecord({ id }),
    onSuccess: () => {
      hub.notice("Branch record deleted (GitHub branch untouched).");
      invalidate();
    },
    onError: (e) => hub.notice(e instanceof Error ? e.message : "Delete failed."),
  });

  const versionLine = (label: string, value: string) => (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--raised)] px-3 py-2">
      <span className="font-mono2 block text-[10px] uppercase tracking-wide text-[var(--dim)]">
        {label}
      </span>
      <span className="font-mono2 block truncate text-xs font-semibold text-[var(--text)]">
        {value || "— not recorded"}
      </span>
    </div>
  );

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-mono2 min-w-0 flex-1 truncate text-sm font-semibold text-[var(--text)]">
          {label}{" "}
          <span className="font-normal text-[var(--dim)]">· {repo.repo}</span>
        </h4>
        <button
          type="button"
          aria-label={`Sync ${label} (${repo.repo}) now`}
          className={ghostBtn}
          disabled={syncing || !canAct}
          onClick={onSync}
        >
          Sync
        </button>
      </div>
      <p className="mt-1 text-xs text-[var(--dim)]" aria-live="polite">
        {repo.syncPendingAt
          ? `Sync requested ${timeAgo(repo.syncPendingAt)} — waiting on result.`
          : repo.lastSyncAt
            ? `Last synced ${timeAgo(repo.lastSyncAt)}${repo.syncNote ? ` · ${repo.syncNote}` : ""}`
            : "Never synced yet — live GitHub state is shown above; press Sync to record the baseline."}
      </p>
      <p
        data-github-line
        className="font-mono2 mt-2 flex flex-wrap items-baseline gap-x-[0.6em] text-xs leading-[1.6] text-[var(--dim)]"
      >
        <span className="font-semibold text-[var(--text)]">{label}</span>
        <span>{repo.repo}</span>
        {repo.empty ? (
          <span>empty — no commits yet on GitHub</span>
        ) : (
          <>
            <span>
              live {repo.liveHead ? repo.liveHead.slice(0, 7) : "—"}
              {repo.defaultBranch ? ` (${repo.defaultBranch})` : ""}
            </span>
            <span>base {repo.baseVersion ? repo.baseVersion.slice(0, 7) : "none recorded"}</span>
            <span>
              {repo.behindBy === null
                ? repo.baseVersion
                  ? "new since base (count unknown)"
                  : "not synced yet"
                : repo.behindBy === 0
                  ? "✅ up to date"
                  : `⚠️ ${repo.behindBy} new since base`}
            </span>
            <span>{repo.liveBranchCount} branches on GitHub</span>
          </>
        )}
        <span>
          fetched {repo.liveFetchedAt ? timeAgo(repo.liveFetchedAt) : "—"}
        </span>
      </p>
      {repo.liveError && (
        <p className="mt-1 text-xs" style={{ color: "var(--danger)" }}>
          {repo.liveError} Showing last good state — not proof GitHub is empty.
        </p>
      )}
      <div className="mt-2 grid grid-cols-3 gap-2">
        {versionLine("Base baseline", repo.baseVersion ? repo.baseVersion.slice(0, 12) : "")}
        {versionLine("Live HEAD", repo.liveHead ? repo.liveHead.slice(0, 12) : repo.empty ? "empty" : "")}
        {versionLine("Last synced head", repo.repoHead ? repo.repoHead.slice(0, 12) : "")}
      </div>

      {/* Branch lanes */}
      <h5 className="font-mono2 mt-4 text-[11px] uppercase tracking-widest text-[var(--dim)]">
        Branches ({branches.length})
      </h5>
      {branches.length === 0 ? (
        <p className="mt-1 text-sm text-[var(--dim)]">
          No branch records yet — sync the repo or add a feature-branch record
          below.
        </p>
      ) : (
        LANES.filter((lane) => branches.some((b) => b.status === lane.status)).map(
          (lane) => (
            <div key={lane.status} className="mt-2">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: lane.color }}
                  aria-hidden
                />
                {lane.label} ({branches.filter((b) => b.status === lane.status).length})
              </p>
              <ul className="mt-1 flex flex-col gap-1">
                {branches
                  .filter((b) => b.status === lane.status)
                  .map((b) => (
                    <li
                      key={b.id}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--raised)] px-3 py-2"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="font-mono2 block truncate text-sm font-semibold text-[var(--text)]">
                          {b.name}
                        </span>
                        <span className="block truncate text-xs text-[var(--dim)]">
                          {b.onGithub ? "🌐 on GitHub" : "○ record only — not on GitHub"} · base {b.base}
                          {(b.githubSha || b.headSha) ? ` · head ${(b.githubSha || b.headSha).slice(0, 12)}` : ""}
                          {b.note ? ` · ${b.note}` : ""}
                          {b.evidence ? ` · ${b.evidence}` : ""} · {timeAgo(b.updatedAt)}
                        </span>
                      </span>
                      {canAct && b.name !== "main" && b.status !== "deleted" && (
                        <button
                          type="button"
                          aria-label={`Delete branch ${b.name} on ${label} (${repo.repo}) via agent`}
                          className={ghostBtn}
                          disabled={branchOp.isPending}
                          onClick={() => branchOp.mutate({ op: "delete", name: b.name })}
                        >
                          Delete on GitHub
                        </button>
                      )}
                      {canAct && (
                        <button
                          type="button"
                          aria-label={`Delete local record for branch ${b.name}`}
                          title="Delete local record only"
                          className="rounded-full p-1.5"
                          style={{ color: "var(--danger)" }}
                          disabled={deleteRecord.isPending}
                          onClick={() => deleteRecord.mutate(b.id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </li>
                  ))}
              </ul>
            </div>
          ),
        )
      )}

      {/* Feature-branch management */}
      {canAct && (
        <form
          className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--raised)] p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!branchName.trim()) {
              setFormError("Name the feature branch first.");
              return;
            }
            setFormError("");
            saveRecord.mutate();
          }}
        >
          <p className="text-sm font-semibold text-[var(--text)]">
            Feature branch on <span className="font-mono2">{label}</span>{" "}
            <span className="font-mono2 text-xs font-normal text-[var(--dim)]">
              ({repo.repo})
            </span>
          </p>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            <div>
              <label className={labelCls} htmlFor={`gh-branch-${repo.role}`}>
                Branch name
              </label>
              <input
                id={`gh-branch-${repo.role}`}
                {...FIELDS.upsertBranchRecord.name}
                aria-label={`Feature branch name for ${label} (${repo.repo})`}
                placeholder="feature/…"
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls} htmlFor={`gh-base-${repo.role}`}>
                Base
              </label>
              <input
                id={`gh-base-${repo.role}`}
                {...FIELDS.upsertBranchRecord.base}
                aria-label={`Base branch for ${label} (${repo.repo})`}
                value={branchBase}
                onChange={(e) => setBranchBase(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls} htmlFor={`gh-note-${repo.role}`}>
                Note
              </label>
              <input
                id={`gh-note-${repo.role}`}
                {...FIELDS.upsertBranchRecord.note}
                aria-label={`Branch note for ${label} (${repo.repo})`}
                placeholder="What it's for"
                value={branchNote}
                onChange={(e) => setBranchNote(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>
          {formError && (
            <p role="alert" className="mt-1 text-sm" style={{ color: "var(--danger)" }}>
              {formError}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="submit"
              aria-label={`Save parked branch record on ${label} (${repo.repo})`}
              className={ghostBtn}
              disabled={saveRecord.isPending}
            >
              Save record (parked)
            </button>
            <button
              type="button"
              aria-label={`Create branch on ${label} (${repo.repo}) via agent`}
              className={primaryBtn}
              disabled={branchOp.isPending}
              onClick={() => {
                if (!branchName.trim()) {
                  setFormError("Name the feature branch first.");
                  return;
                }
                setFormError("");
                branchOp.mutate({ op: "create", name: branchName.trim() });
              }}
            >
              Create on GitHub
            </button>
          </div>
          <p className="mt-1.5 text-xs text-[var(--dim)]">
            Create/delete run through your agent's GitHub connector; the record
            stays “requested” until the result lands with evidence.
          </p>
        </form>
      )}

      {/* Commit tracker */}
      <h5 className="font-mono2 mt-4 text-[11px] uppercase tracking-widest text-[var(--dim)]">
        Commits ({commits.length})
      </h5>
      {commits.length === 0 ? (
        <p className="mt-1 text-sm text-[var(--dim)]">
          No tracked commits yet — they land with the first verified sync.
        </p>
      ) : (
        <ul className="mt-1 flex flex-col gap-1">
          {commits.slice(0, 20).map((c) => (
            <li
              key={c.id}
              className="flex items-start gap-2 rounded-lg border border-[var(--border)] bg-[var(--raised)] px-3 py-2"
            >
              <GitCommitHorizontal
                size={15}
                className="mt-0.5 shrink-0 text-[var(--accent)]"
                aria-hidden
              />
              <span className="min-w-0 flex-1">
                <a
                  href={`https://github.com/${repo.repo}/commit/${c.sha}`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Commit ${c.sha.slice(0, 7)} on ${label} — open on GitHub`}
                  className="block truncate text-sm text-[var(--text)] underline-offset-2 hover:underline"
                >
                  {c.message || "(no message recorded)"}
                </a>
                <span className="font-mono2 block truncate text-[11px] text-[var(--dim)]">
                  {c.sha.slice(0, 12)}
                  {c.branch ? ` · ${c.branch}` : ""}
                  {c.author ? ` · ${c.author}` : ""}
                  {c.committedAt ? ` · ${timeAgo(c.committedAt)}` : ""}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}

      {/* Sync log */}
      <h5 className="font-mono2 mt-4 text-[11px] uppercase tracking-widest text-[var(--dim)]">
        Sync log
      </h5>
      {log.length === 0 ? (
        <p className="mt-1 text-sm text-[var(--dim)]">No sync events yet.</p>
      ) : (
        <ul className="mt-1 flex flex-col gap-1 text-sm text-[var(--dim)]">
          {log.slice(0, 12).map((l) => (
            <li key={l.id} className="flex flex-wrap gap-x-2">
              <span className="font-mono2 text-[11px] uppercase">{l.kind}</span>
              <span className="min-w-0 flex-1">
                {l.detail}
                {l.evidence ? ` — ${l.evidence}` : ""}
              </span>
              <span className="text-xs">{timeAgo(l.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
