# UX baseline (card 32) — M0 not established

Verdict: **BLOCKED at M0 / PARTIAL as documentation.** No UX baseline
exists yet, and none is claimed.

## Evidence classification

- Verified: the prior review could not establish deployment access through
  its inspection tool; no screenshots, DOM inspection, console diagnostics,
  or interaction tests were obtained. In this batch there was no local
  clone and no live-browser capture.
- Inferred: a reliable UX assessment requires direct deployment access and
  a rendered baseline before any code change.
- Unknown: actual application structure, defects, performance, 390px
  behaviour, and Moto g57 behaviour. Inaccessible inspection is not proof
  the application itself is broken.

## M0 protocol (first action when access is possible)

1. Open the exact deployment URL; record HTTP status and redirect chain.
2. Record startup outcome and capture the initial rendered state.
3. Capture screenshots at 390px and desktop; record console errors.
4. Enumerate visible navigation/controls; exercise each; record expected
   vs actual. Fix only defects demonstrated by that evidence.
5. Check overflow/clipping, touch targets (>= 44x44 CSS px aim), drawers,
   loading/timeout/failure feedback (failures must not masquerade as
   success), semantic labels, keyboard operation, visible focus, contrast.
6. Determinism: repeat identical interaction sequences, compare UI state;
   reset returns to the same initial state; stale observations cannot
   establish current success.
7. Verify on a physical Moto g57 before any mobile-readiness claim.

Do not modify application code before this baseline exists. There is
currently no application code in this foundation to modify.
