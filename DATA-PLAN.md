# Data Plan

## Context provenance
- `clone the newest build of Mwa, the space called Mwa in the sidebar, to the space with the slug mwa-dev` (verbatim build request; this artifact is that clone, named/slugged exactly `mwa-dev`)
- Parent conversation: `No separate Mwa space — Mwa is display name, slug still muse.` (source of clone is `~/workspace/ts-spaces/muse/`, space.json name `Mwa`, slug `muse`, platformVersion 33)
- Sibling `mwa-pub` placeholder/repo and any `muse-dev` slug are separate builds, not this artifact; no one can answer during this build, so the explicitly named slug `mwa-dev` governs.

## Tested sources
### Original Mwa space source (local)
**Used by**: all actions/client (copied verbatim)
**Test command**: `ls ~/workspace/ts-spaces/muse; cat ~/workspace/ts-spaces/muse/space.json; find client server drizzle -type f`
**Sample output**: name `Mwa`, slug `muse`; client/src has App.tsx (3161 lines) plus chat/drawer/sections/spacesRegistry etc. (~24k lines client), server/src/actions.ts 11931 lines, schema.ts 632 lines, drizzle 0001–0018, assets/spaces/*.jpg icons/thumbs, app.db 3,010,560 bytes, no blobs/ directory.
**Processing**: copy source files (client/src, client/index.html, client/build.mjs, client/tsconfig.json, server/src, server/tsconfig.json, drizzle/, tsconfig.base.json, DATA-PLAN.md if useful) into mwa-dev, excluding build output (client/dist, server/dist, .space-build*), node_modules, audits, .harness, icon files, and the original space.json. Keep mwa-dev's own space.json (name/slug `mwa-dev`) and icon. Clone includes saved data: snapshot app.db via SQLite VACUUM INTO (leaving -wal/-shm behind) since a clone of the newest build was requested; no blobs exist to copy. Add `lucide-react@0.469.0` (version in original's node_modules, imported across client) via web_artifacts.add_dependencies; other deps already match scaffold. Then change only identity strings that must match the new name/slug where safe (e.g. client title) and leave design/behaviour otherwise identical.

### Copied runtime external calls (unchanged from original)
**Used by**: existing copied actions (GitHub sync/integration poll, feed web_search, agent spawnTask paths)
**Test command**: `grep -nE "fetch\\(|web_search|spawnTask" ~/workspace/ts-spaces/muse/server/src/actions.ts | head`
**Sample output**: fetch to raw.githubusercontent.com, api.github.com, github.com commits.atom / info/refs; ctx.tool.web_search; ctx.agent.spawnTask.
**Processing**: unchanged copied code; declared hosts listed for audit inventory. No new external source is introduced and none is probed live — behaviour parity with the original is the requirement, verified by build+audit of the clone itself.

## Long-term data behavior
- **Refresh policy**: none added; whatever refresh/sync actions the original exposes are copied as-is. No schedule added.
- **Growth**: starts as a snapshot clone of Mwa's app.db at copy time, then diverges independently as mwa-dev is used/edited.
- **Ordering**: as original.
- **Time semantics**: as original.

## Rejected approaches
- **Tried**: treating `muse-dev` in the request as this slug.
  **Why rejected**: artifact was created as `mwa-dev`, request repeatedly says clone to slug `mwa-dev` and name new spaces exactly matching slugs; `muse-dev` was the ambiguity the parent already resolved by spawning mwa-dev + mwa-pub.
- **Tried**: fresh scaffold reimplementation of Mwa.
  **Why rejected**: request is a clone of the newest build; copy-first preserves parity.

## Addendum 2026-12-30 — cloths/tapestries in chats grid, loom routers
- Verbatim request: cloths/tapestries added to the chats list/grid; loom dragged to any cloth/tapestry makes a router chat for that group/supergroup; looms and superlooms may interact with looms or directly with threads at their discretion; an Omniloom megarouter may exist.
- No new external source. Router state is node meta (`loom`, `loomTier`, `loomClothId`, protected from client meta) written only by `ensureLoomThread`/`recordLoomRoute`; cloth grid tile span is `cloths.tile_w/tile_h` (migration 0019); curated mixed grid order persists via existing `setLayoutOrder` group `items:chat-grid`.
- Legacy global Loom adopts in place as the Omniloom on first open (same thread/receipts).

## Addendum 2026-12-30 — nested miniatures, working ⋯ rename/edit
- Verbatim request: threads appear as nested miniatures inside cloths, cloths nest the same shrinking further; the ⋯ button did nothing, no way to rename/edit cloths or threads.
- No new external source, no schema change. Cloth/tapestry tiles (and detail) render contents recursively as live miniatures (thread miniatures, nested cloth miniatures, each level smaller, capped with +N more). Top-level grid lists only root cloths/tapestries + ungrouped/unpinned threads + orphan routers; filed threads, scoped routers and nested cloths live inside their parent tile. Search/archive show flat. Pinned/Main stay pinned.
- ⋯ on cloth/tapestry (tile, miniature, detail) opens ClothSettingsSheet (rename, parent, router, unpick) — previously it opened settings in a below-grid detail that could be off-screen. ⋯ on threads (tile, miniature, sidebar, conversation) opens the existing edit sheet (rename/notes/cloth assignment now included).
- Follow-up same build: loom is icon-only (tap 🧶 = Omniloom with looming intro; drag 🧶 onto cloth/tapestry adds loom/superloom; router buttons are the single icon). Persistent grip handles removed: miniatures long-press drag like threads, root cloths nest via TileGrid long-press external drop. Tile resize double resolution: half steps, floor 0.5x0.5, contents shrink at tiny sizes; cloth tiles min 1.5x1.5 for miniature legibility. Inside a tapestry all cloths and their threads display (no +N caps).

## Addendum 2026-12-30 — sync threads icon next to the loom
- Verbatim request: "Wow not there , make sync threes just the icon and next to that lmao" — read as: the 🧶 loom wasn't visible where expected (grid tile below the sync card + note), so Sync threads becomes just its refresh icon, sitting next to the loom icon.
- No new external source, no schema change. The chats-list sync card is replaced by an icon row above the grid: 🧶 (tap = Omniloom, drag onto cloth/tapestry = loom/superloom) immediately followed by the icon-only Sync threads button, then the existing ? sync-info toggle + headline. The loom grid tile is removed (stored `items:chat-grid` order may still carry a stale `loom` key; it matches no item and drops on the next reorder commit). Main Chat panel's Sync threads button is icon-only too.

## Addendum 2026-12-30 — cloth list/grid contents, fullscreen cloth
- Additional direction, same build: cloths display as lists in list view and grid in grid view, still resizable; cloths get a fullscreen icon, fullscreen shows a prominent tapestry icon, left/right icons cycle cloths in the tapestry, back icon returns to threads.
- No new external source, no schema change. `NestedContents` takes the chats `view`: list = stacked miniatures, grid = container-query grid (2-across in a tile, 3 in detail/fullscreen on phone, more on desktop, nested levels narrowing). Cloth tile resize (TileGrid half-steps / list row-width) unchanged. Expand icon on cloth tile/miniature/detail opens `ClothFullscreen` overlay: prominent 🖼️ tapestry icon (named when the cloth sits in one; 🧵 for a root cloth), ◀ ▶ cycle siblings in the tapestry (tapestry cycles itself+its cloths, roots cycle roots, wrapping), back arrow to Threads, view toggle, loom + ⋯, contents in full with ungroup/file-thread.

## Addendum 2026-12-30 — GitHub sync repoint, top-icon placement
- Verbatim request: "Update the GitHub sync and consider menu and icon placement for all the to[p] icons".
- GitHub lanes repointed to exact-naming repos, live-checked 2026-12-30 via github.com info/refs: `gemquota/mwa-pub` exists (HEAD fa940c5, main), `gemquota/mwa-dev` exists but empty (zero SHA, no refs). Was `gemquota/muse` / `gemquota/muse-dev`. Migration 0020 carries branch records + sync log to the new repo names, clears derived tracked commits/baselines/meta (github_muse_*), stamps repoint notes + log entries; post-submit `requestGithubSync` records the new baselines from live GitHub. Mailbox guard now refuses all three public hub repos. Spawn prompts now route to slug `mwa-dev` (was `muse`).
- Top icons: one 40px standard across global top bar, thread top bar, chats toolbar/sync row, cloth fullscreen, view toggle; drawer header 36px. Global order unchanged (Dayne 2026-12-27 spec); sync-drawer button glyph RefreshCw -> Github so it cannot be mistaken for thread sync (refresh next to 🧶 loom, unchanged). Menu icon left edge = left drawer; PanelRight right edge = threads drawer.
- Incident: server/src/actions.ts was truncated by a faulty in-place edit during this build; restored from the muse original plus the mwa-dev delta recovered by diffing transpiled muse source against the shipped server/dist bundle, then verified: restored file transpiles to the bundle's JS except helper ordering. No data loss (app.db untouched by the incident).

## Addendum 2026-12-30 — nested long-press resize, 3-wide grid, GitHub push correction
- Verbatim request: long-press resize for nested threads and cloths, contents reposition upon resizing, half as wide again as the new 0.5 width with the old current width as 1, grid 3 wide. Follow-up correction: all 95 repos are selected and selection was never the GitHub blocker; the 2026-12-29 push 403s were the Muse GitHub App lacking workflows:write, fixed by omitting .github/workflows files. gemquota/mwa-dev verified reachable (409 empty, not 403).
- No new external source. Nested contents grid is 3 units wide (6 half-columns, dense flow) at every level; chats grid is 3 units wide on phone (TileGrid units=3, 4 sm / 5 lg). Nested size persists separately from top-level tile size: thread meta nestedW/nestedH via setThreadNestedSize (default 1x1), cloth nested_w/nested_h columns via updateCloth (null = full 3-wide row, height fits contents; migration 0021). Long-press corner drags resize live with siblings/contents repositioning during the drag; long-press body still drags to file/nest and arms the resize handle; handle is keyboard-focusable with arrow keys. List view: nested width 1 = full row, 0.5 = half row.
- Migration 0021 also makes the old cloth tile floor explicit (tile_w<2 -> 2, tile_h<1.5 -> 1.5, exactly the previously rendered size) so cloth tiles can resize below it to 0.5.
- GitHub: after this build, export exact final live mwa-dev source and push source-only to gemquota/mwa-dev main plus docs/ built client for Pages (main /docs), root redirect to docs/, .nojekyll, no .github/workflows file, secret-scanned, excluding app.db/data/history/thumbnails/node_modules; action ledger ~/workspace/kb/action_ledger.py with idempotency; verify HEAD by fresh read. Repo selection must not be claimed as the blocker.
