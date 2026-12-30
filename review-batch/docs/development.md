# Development workflow

## Current reproducible setup

No dependencies. Python 3 standard library only:

```sh
python3 scripts/check_foundation.py
python3 -m unittest discover -s tests
git status --short   # once this directory is a real clone
git diff --check
```

Missing required configuration must produce an explicit error, never a
silent default that looks like success.

## Stack gate

Do not add `package.json`, a lockfile, framework scaffolding, or CI until
the architecture doc's ownership/scope/stack decisions are recorded with
source and date. When a stack is confirmed, this file gains the exact
install/lint/test/build commands for that stack, CI is added to run them,
and CI must be shown to fail on a deliberately broken test before it is
trusted.

## Rules

- Preserve existing content; inspect before overwriting.
- No secrets or credentials in the repository, ever.
- Small, isolated changes; report changed files, commands actually run,
  exit results, and unresolved decisions.
- Never report skipped or unavailable tests as passing.
