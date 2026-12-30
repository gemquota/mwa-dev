// Typed RPC client. Types come straight from `server/src/actions.ts` — no
// codegen. `createActionClient` returns a proxy that POSTs `{action, args}`
// to `./actions` and returns the typed response.
//
// `import type { Actions }` is type-only by design: the client bundle never
// pulls in any server runtime (bun:sqlite, file APIs, etc.). With
// `verbatimModuleSyntax: true`, dropping `type` is a compile error.

import type { Actions } from "../../server/src/actions";
import { createActionClient } from "@hatch/space-sdk/client";

// Public deployments (2026-12-31): the GitHub Pages build
// (gemquota.github.io/mwa-dev) has no Space server, so it talks to
// the public demo server on Vercel (api/actions.mjs in this repo —
// seeded sample data, in-memory, no private data). The Vercel
// deployment itself serves the same client from docs/ and answers
// ./actions via rewrite, so the default endpoint works there. The
// live Space host matches neither check and keeps ./actions.
export const DEMO_SERVER_URL = "https://mwa-dev.vercel.app/actions";

export function isPagesHost(): boolean {
  try {
    return window.location.hostname.endsWith(".github.io");
  } catch {
    return false;
  }
}

/** Hosts served by the demo server rather than the live Space. */
export function isDemoServerHost(): boolean {
  try {
    const host = window.location.hostname;
    return host.endsWith(".github.io") || host.endsWith(".vercel.app");
  } catch {
    return false;
  }
}

export const api = createActionClient<typeof Actions>(
  isPagesHost() ? { endpoint: DEMO_SERVER_URL } : {},
);

// Re-exported for convenience so client code can do
//
//     import { api, type ApiResponse } from "./api";
//     type Article = ApiResponse<typeof api, "listArticles">["articles"][number];
//
// They are also available directly from "@hatch/space-sdk/client".
export type { ApiRequest, ApiResponse } from "@hatch/space-sdk/client";
