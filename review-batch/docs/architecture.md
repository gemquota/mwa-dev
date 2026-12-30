# Architecture boundaries

Evidence base (complete, per Stage 3): the public repository was accessible
but empty; no implementation, tests, or architecture were inspectable; the
intended relationship to MWA, MWA Space, Muse, and Central was not
documented; no correctness/security/performance/mobile claim is verified.

## Boundaries

- This repository, if it proceeds, owns only its own future development
  foundation and whatever scope Dayne explicitly assigns it.
- It does not duplicate MWA or MWA Space, and does not replace Muse,
  Central, or WW.
- No integration contract with any of those systems is assumed. Any future
  contract must be documented here with source and date before code depends
  on it.
- No speculative agent orchestration, microservices, or dependencies.

## Unresolved decisions (block scaffolding)

1. Ownership: who owns `gemquota/mwa-dev` content and decisions, and how it
   relates to the existing MWA space/repo?
2. Scope: what, concretely, is developed here that is not already owned
   elsewhere?
3. Stack: which technology stack, justified by the scope in (2)?
4. Deployment: is there a deployment target at all? Card 32 could not
   establish access to `https://gemquota.github.io/mwa-dev/`; that is
   unverified, not proof the deployment is broken.

Until 1–3 are answered, the correct implementation is this foundation and
nothing more.
