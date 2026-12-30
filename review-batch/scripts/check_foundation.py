#!/usr/bin/env python3
"""Check the mwa-dev foundation is complete and stays honest.

Fails (exit 1) if required docs are missing, if verification semantics are
dropped, if unsupported product/mobile claims appear, or if scaffolding
(package.json / CI workflows) appears before the stack decision is
recorded in docs/architecture.md.
"""
import pathlib
import sys

REQUIRED = [
    "README.md",
    "docs/architecture.md",
    "docs/development.md",
    "docs/verification.md",
    "docs/ux-baseline.md",
]
REQUIRED_PHRASES = {
    "README.md": ["PARTIAL", "superseded", "review-batch"],
    "docs/verification.md": [
        "Dispatch", "Acknowledgement", "Execution evidence",
        "Fresh observation", "Independently verified outcome",
        "Timeout is not failure", "Fallback must fail loudly",
    ],
    "docs/ux-baseline.md": ["BLOCKED at M0", "Unknown"],
    "docs/architecture.md": ["Unresolved decisions"],
}
FORBIDDEN_CLAIMS = [
    "mobile-ready", "mobile ready", "production-ready", "production ready",
    "verified on moto", "deployed at",
]


def check(root):
    root = pathlib.Path(root)
    errors = []
    for rel in REQUIRED:
        if not (root / rel).is_file():
            errors.append(f"missing required file: {rel}")
    for rel, phrases in REQUIRED_PHRASES.items():
        path = root / rel
        if not path.is_file():
            continue
        text = path.read_text(encoding="utf-8")
        for phrase in phrases:
            if phrase not in text:
                errors.append(f"{rel}: missing required phrase {phrase!r}")
    for path in sorted(root.rglob("*.md")):
        text = path.read_text(encoding="utf-8").lower()
        for claim in FORBIDDEN_CLAIMS:
            if claim in text:
                errors.append(
                    f"{path.relative_to(root)}: unsupported claim {claim!r}")
    arch = root / "docs/architecture.md"
    stack_decided = arch.is_file() and "Stack decision:" in arch.read_text(
        encoding="utf-8")
    if not stack_decided:
        if (root / "package.json").exists():
            errors.append("package.json present before stack decision recorded")
        if (root / ".github/workflows").exists():
            errors.append("CI workflows present before stack decision recorded")
    return errors


def main(argv):
    root = argv[1] if len(argv) > 1 else pathlib.Path(__file__).resolve().parent.parent
    errors = check(root)
    if errors:
        for e in errors:
            print(f"FAIL: {e}")
        return 1
    print("OK: mwa-dev review-batch foundation docs complete and honest (PARTIAL, superseded)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
