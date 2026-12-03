#!/usr/bin/env python3
"""Check that relative Markdown links point to files that exist.

External links, mailto links, and same-document anchors are ignored. The check
is deliberately dependency-free so it can run in CI and pre-commit without a
project install.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

SKIP_DIRS = {
    ".git",
    ".tox",
    ".venv",
    "__pycache__",
    "coverage",
    "dist",
    "node_modules",
    "venv",
}
FENCE_RE = re.compile(r"```.*?```", re.DOTALL)
LINK_RE = re.compile(r"\[[^\]]*\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")


def iter_markdown_files(root: Path) -> list[Path]:
    return [
        path
        for path in root.rglob("*.md")
        if not any(part in SKIP_DIRS for part in path.parts)
    ]


def check(root: Path) -> int:
    failures: list[str] = []
    checked = 0

    for path in iter_markdown_files(root):
        text = FENCE_RE.sub("", path.read_text(encoding="utf-8"))
        for target in LINK_RE.findall(text):
            if target.startswith(("http://", "https://", "mailto:", "#")):
                continue
            relative = target.split("#", 1)[0]
            if not relative:
                continue
            checked += 1
            resolved = (path.parent / relative).resolve()
            if not resolved.exists():
                failures.append(f"{path.relative_to(root)}: {target} -> {resolved}")

    print(f"Checked {checked} local Markdown links")
    if failures:
        print("Broken links:", file=sys.stderr)
        for failure in failures:
            print(f"  {failure}", file=sys.stderr)
        return 1
    print("All local Markdown links resolve")
    return 0


def main() -> int:
    return check(Path(__file__).resolve().parent.parent)


if __name__ == "__main__":
    raise SystemExit(main())
