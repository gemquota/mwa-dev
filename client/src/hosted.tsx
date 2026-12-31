// Hosted-hub login gate (2026-12-31): on the public hosts
// (mwa-dev.vercel.app, gemquota.github.io/mwa-dev) the client talks
// to Dayne's private hosted server, which serves his real imported
// hub behind a single-user password. This gate checks auth status,
// shows first-run setup (one-time code from his Vercel env vars +
// choose a password) or login, and only then renders the hub. The
// session token lives in localStorage for the cross-origin Pages
// client and as an HttpOnly cookie same-origin on Vercel; api.ts
// attaches it as a bearer header either way. The live Space host
// never renders this — it has its own viewer auth.

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { DEMO_SERVER_URL, HOSTED_TOKEN_KEY, isPagesHost } from "./api";

function endpoint(): string {
  return isPagesHost() ? DEMO_SERVER_URL : "./actions";
}

async function authAction(action: string, args: Record<string, unknown>) {
  const res = await fetch(endpoint(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ action, args }),
  });
  const body = (await res.json().catch(() => null)) as
    | { data?: Record<string, unknown>; error?: string }
    | null;
  if (!res.ok || body?.error) {
    throw new Error(body?.error ?? `Hosted server answered ${res.status}.`);
  }
  return body?.data ?? {};
}

type GateState =
  | { phase: "checking" }
  | { phase: "setup" }
  | { phase: "login" }
  | { phase: "in" }
  | { phase: "unreachable"; message: string };

export function HostedGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<GateState>({ phase: "checking" });
  const [agentWired, setAgentWired] = useState(false);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = localStorage.getItem(HOSTED_TOKEN_KEY) ?? "";
        const res = await fetch(endpoint(), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(token ? { authorization: `Bearer ${token}` } : {}),
          },
          credentials: "include",
          body: JSON.stringify({ action: "__auth_status", args: {} }),
        });
        const body = (await res.json().catch(() => null)) as
          | {
              data?: {
                setupRequired?: boolean;
                authenticated?: boolean;
                agentConfigured?: boolean;
              };
            }
          | null;
        if (cancelled) return;
        setAgentWired(body?.data?.agentConfigured === true);
        if (!res.ok || !body?.data) {
          setState({
            phase: "unreachable",
            message: `Hosted server answered ${res.status}.`,
          });
        } else if (body.data.authenticated) {
          setState({ phase: "in" });
        } else if (body.data.setupRequired) {
          setState({ phase: "setup" });
        } else {
          setState({ phase: "login" });
        }
      } catch (e) {
        if (!cancelled) {
          setState({
            phase: "unreachable",
            message:
              e instanceof Error ? e.message : "Hosted server unreachable.",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (state.phase === "setup") {
      if (password.length < 10) {
        setError("Choose a password of at least 10 characters.");
        return;
      }
      if (password !== confirm) {
        setError("Passwords don't match.");
        return;
      }
    }
    setBusy(true);
    try {
      const data =
        state.phase === "setup"
          ? await authAction("__setup", { code: code.trim(), password })
          : await authAction("__login", { password });
      if (typeof data.token === "string") {
        localStorage.setItem(HOSTED_TOKEN_KEY, data.token);
      }
      setPassword("");
      setConfirm("");
      setCode("");
      setState({ phase: "in" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    localStorage.removeItem(HOSTED_TOKEN_KEY);
    try {
      await authAction("__logout", {});
    } catch {
      // Cookie clearing is best-effort; token removal already logs out.
    }
    window.location.reload();
  };

  if (state.phase === "in") {
    return (
      <>
        {children}
        <div className="fixed bottom-safe-offset-3 left-3 z-50 flex items-center gap-2">
          <span className="rounded-full border border-[var(--teal)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--teal)] shadow-lg">
            {agentWired
              ? "Hosted · Gang wired in 🎱"
              : "Hosted · your real hub, private"}
          </span>
          <button
            type="button"
            onClick={logout}
            className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--dim)] shadow-lg"
          >
            Log out
          </button>
        </div>
      </>
    );
  }

  const inputCls =
    "w-full rounded-xl border border-[var(--border)] bg-[var(--raised)] px-3 py-2.5 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]";

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[var(--bg)] px-4 py-10">
      <section className="w-full max-w-sm rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-xl">
        <h1 className="font-display text-2xl font-bold text-[var(--text)]">
          mwa-dev hosted
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
          Your real hub, hosted privately — and Gang is wired in.
          Send in any thread or loom folder and the message queues
          durably; he usually picks it up within a minute (seconds
          once you're talking) and replies in-thread. Sync and
          connectors still live in the Space.
        </p>

        {state.phase === "checking" && (
          <p className="mt-6 text-sm text-[var(--dim)]">
            Checking the hosted server…
          </p>
        )}

        {state.phase === "unreachable" && (
          <div className="mt-6">
            <p className="text-sm font-medium text-[var(--danger)]">
              Couldn't reach the hosted server.
            </p>
            <p className="mt-1 text-sm text-[var(--dim)]">{state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 font-semibold text-[var(--on-accent)]"
            >
              Retry
            </button>
          </div>
        )}

        {(state.phase === "setup" || state.phase === "login") && (
          <form onSubmit={submit} className="mt-6 space-y-3">
            {state.phase === "setup" && (
              <>
                <p className="text-sm leading-relaxed text-[var(--dim)]">
                  First run: enter the one-time setup code from your
                  Vercel project (mwa-dev → Settings → Environment
                  Variables → <span className="font-mono2">MWA_SETUP_CODE</span>),
                  then choose your password. The code stops working
                  once you're set up.
                </p>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-[var(--dim)]">
                    Setup code
                  </span>
                  <input
                    aria-label="Setup code"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    autoComplete="one-time-code"
                    className={inputCls}
                    placeholder="XXXX-XXXX-XXXX-XXXX"
                  />
                </label>
              </>
            )}
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-[var(--dim)]">
                {state.phase === "setup" ? "Choose a password" : "Password"}
              </span>
              <input
                aria-label="Password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={
                  state.phase === "setup" ? "new-password" : "current-password"
                }
                className={inputCls}
              />
            </label>
            {state.phase === "setup" && (
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[var(--dim)]">
                  Confirm password
                </span>
                <input
                  aria-label="Confirm password"
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  autoComplete="new-password"
                  className={inputCls}
                />
              </label>
            )}
            {error && (
              <p className="text-sm font-medium text-[var(--danger)]">{error}</p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 font-semibold text-[var(--on-accent)] disabled:opacity-60"
            >
              {busy
                ? "Working…"
                : state.phase === "setup"
                  ? "Claim my hosted hub"
                  : "Log in"}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
