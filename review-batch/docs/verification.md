# Verification contracts

These states are distinct and must never be collapsed:

1. **Dispatch** — a request/action was sent.
2. **Acknowledgement** — the receiver confirmed receipt. Acknowledgement
   alone never establishes successful execution.
3. **Execution evidence** — observable output that the work ran.
4. **Fresh observation** — current state read back after execution, not a
   cached or assumed result.
5. **Independently verified outcome** — the observed state matches the
   intended outcome, checked by a means other than the actor's own claim.

## Failure semantics

- **Timeout is not failure.** A timeout means the outcome is unresolved
  until fresh observation reconciles it; never auto-retry blindly and
  never report it as success or as proven failure.
- **Fallback must fail loudly.** A degraded/fallback path must be visible
  as such; silently substituting a placeholder while reporting success is
  a defect.
- **Missing configuration fails explicitly**, naming what is missing.
- Unsupported operations return explicit errors, never success-shaped
  responses.

## Device verification

If an application interface is ever introduced: verify at 390px viewport
(no unintended horizontal overflow, unclipped controls, touch targets
aiming for at least 44x44 CSS pixels, usable navigation/drawers) and on a
physical Moto g57. Record device, build identifier, and actual evidence.
Desktop emulation is not a substitute for physical-device verification,
and no mobile claim is made before that evidence exists.
