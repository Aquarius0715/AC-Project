#!/usr/bin/env python3
"""Merge Go cover profiles produced per package with -coverpkg (keeps the max count per block) and print the total."""
import os
import sys
import tempfile


REPO = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../.."))


def local_path(path: str) -> str:
    """`path` made absolute; it must be inside the working directory, the repository, the temporary directory or the
    user's home, so this script reads and writes no file elsewhere (IR945)."""
    full = os.path.realpath(path)
    roots = tuple(os.path.join(os.path.realpath(r), "") for r in (os.getcwd(), REPO, tempfile.gettempdir(), os.path.expanduser("~")))
    if full.startswith(roots):  # the path is used only where the check passed: CodeQL's form (IR945)
        return full
    sys.exit(f"{path}: outside the working directory, the repository, the temporary directory and the home directory")


blocks, mode = {}, "set"
for path in sys.argv[2:]:
    for i, line in enumerate(open(local_path(path))):
        if i == 0 or line.startswith("mode:"):
            mode = line.split(":", 1)[1].strip() if line.startswith("mode:") else mode
            continue
        key, n_stmt, cnt = line.rsplit(" ", 2)
        prev = blocks.get(key, (int(n_stmt), 0))
        blocks[key] = (int(n_stmt), max(prev[1], int(cnt)))
with open(local_path(sys.argv[1]), "w") as out:
    out.write(f"mode: {mode}\n")
    for k, (n, c) in sorted(blocks.items()):
        out.write(f"{k} {n} {c}\n")
total = sum(n for n, _ in blocks.values())
covered = sum(n for n, c in blocks.values() if c > 0)
print(f"total: {covered / total * 100:.1f}% of {total} statements")
