// Typed RPC client. Types come straight from `server/src/actions.ts` — no
// codegen. `createActionClient` returns a proxy that POSTs `{action, args}`
// to `./actions` and returns the typed response.
//
// `import type { Actions }` is type-only by design: the client bundle never
// pulls in any server runtime (bun:sqlite, file APIs, etc.). With
// `verbatimModuleSyntax: true`, dropping `type` is a compile error.

import type { Actions } from "../../server/src/actions";
import { createActionClient } from "@hatch/space-sdk/client";

// Hosted deployment (2026-12-31): Dayne's real hub on his own
// server. The GitHub Pages build (gemquota.github.io/mwa-dev) has
// no Space server, so it talks cross-origin to the private hosted
// server on Vercel (api/actions.mjs — real imported data in a
// private Blob store, password login, see hosted.tsx). The Vercel
// deployment serves the same client from docs/ and answers
// ./actions via rewrite. The live Space host matches neither check
// and keeps its own ./actions with viewer auth; no token is sent
// there.
export const DEMO_SERVER_URL = "https://mwa-dev.vercel.app/actions";
export const HOSTED_TOKEN_KEY = "mwa-hosted-session";

export function isPagesHost(): boolean {
  try {
    return window.location.hostname.endsWith(".github.io");
  } catch {
    return false;
  }
}

/** Hosts served by the private hosted server rather than the live Space. */
export function isHostedHost(): boolean {
  try {
    const host = window.location.hostname;
    return host.endsWith(".github.io") || host.endsWith(".vercel.app");
  } catch {
    return false;
  }
}

/** Back-compat alias (the hosted server replaced the demo server). */
export const isDemoServerHost = isHostedHost;

// On hosted hosts, attach the login session as a bearer token (the
// Pages client is cross-origin, so the cookie alone can't carry
// it). On the live Space host this fetch is never installed.
const hostedFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const token = (() => {
    try {
      return localStorage.getItem(HOSTED_TOKEN_KEY) ?? "";
    } catch {
      return "";
    }
  })();
  const headers = new Headers(init?.headers);
  if (token) headers.set("authorization", `Bearer ${token}`);
  return globalThis.fetch(input, { ...init, headers, credentials: "include" });
}) as typeof globalThis.fetch;

export const api = createActionClient<typeof Actions>(
  isPagesHost()
    ? { endpoint: DEMO_SERVER_URL, fetch: hostedFetch }
    : isHostedHost()
      ? { fetch: hostedFetch }
      : {},
);

// Re-exported for convenience so client code can do
//
//     import { api, type ApiResponse } from "./api";
//     type Article = ApiResponse<typeof api, "listArticles">["articles"][number];
//
// They are also available directly from "@hatch/space-sdk/client".
export type { ApiRequest, ApiResponse } from "@hatch/space-sdk/client";
