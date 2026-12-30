# mwa-dev review-batch foundation (PARTIAL, superseded)

Status: **PARTIAL / foundation only, 2026-12-30, superseded.** These docs
were created for ChatGPT review-batch cards 11 (Code) and 32 (UX) when the
public `gemquota/mwa-dev` repository was reported empty/missing and no
local clone existed. The repository now contains the real Mwa hub source
(client, server, migrations, docs/ Pages build), so this foundation is
preserved under `review-batch/` only — it does not replace the root
README, stack, or product, and its "no stack / no product" statements
describe the review-time state, not the current repository.

## What exists here

- `docs/architecture.md` — boundaries and unresolved ownership questions.
- `docs/development.md` — reproducible setup rules and the stack gate.
- `docs/verification.md` — dispatch/acknowledgement/execution/verified
  semantics; timeout is not failure; fallback must fail loudly.
- `docs/ux-baseline.md` — card 32 M0 baseline protocol; access and rendered
  state are **not verified** (no deployment evidence, no browser capture,
  no 390px or Moto g57 proof).
- `scripts/check_foundation.py` — checks these docs stay honest and
  complete. Run: `python3 review-batch/scripts/check_foundation.py`
- `tests/test_check_foundation.py` —
  `python3 -m unittest discover -s review-batch/tests`

A successful command, build, or API response is not verified behaviour.
