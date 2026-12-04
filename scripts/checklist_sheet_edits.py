#!/usr/bin/env python3
"""The edits that bring the shared Sheet from the checklist of one commit to the files of docs/06-test (IR977).

  python3 scripts/checklist_sheet_edits.py BASE

A workbook holds 200 sheets, deleted ones counted, so its pages are edited in place instead of imported anew. BASE is the
commit whose checklist the Sheet shows. Each printed line is the `edits` of one `applyEdits`, to send in that order.
A page that BASE does not have is written whole: its sheet has to be there, blank and under the page's name.
"""
from __future__ import annotations

import csv
import difflib
import io
import json
import re
import subprocess
import sys

from checklist_xlsx import DOCS, letter, pages

MOST = 60  # operations in one update, which takes 64
COST = {"copyCells": 3, "insertRows": 4, "sortRows": 5, "deleteColumns": 2}  # operations of an edit, 1 for any other
SCRATCH = "AA"  # a column right of every page's table


def before(commit: str) -> list[list[list[str]]]:
    """The rows of each page as the commit has them, in the order of pages(); none for a page that it does not have."""
    out = []
    there = subprocess.run(["git", "ls-tree", "-r", "--name-only", commit, "."], cwd=DOCS, capture_output=True, check=True, text=True).stdout.split("\n")
    for path in [DOCS / "test-checklist.csv", DOCS / "coverage.csv", *sorted((DOCS / "sheets").glob("*.csv"))]:
        if path.relative_to(DOCS).as_posix() not in there:
            out.append([])
            continue
        text = subprocess.run(["git", "show", f"{commit}:./{path.name}"], cwd=path.parent, capture_output=True, check=True).stdout.decode("utf-8-sig")
        out.append(list(csv.reader(io.StringIO(text))))
    return out


def typed(value: str) -> object:
    """The value as checklist_xlsx.py puts it in a cell: whole numbers and dates as such, all else as text."""
    if value == "":
        return None
    if re.fullmatch(r"0|[1-9]\d{0,8}", value):
        return int(value)
    if re.fullmatch(r"\d{4}-\d\d-\d\d", value) or re.match(r"[A-Za-z(/]", value) and not re.match(r"(?i)(true|false|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b", value):
        return value
    return "'" + value


def write(sheet: str, row: int, col: int, rows: list[list[str]]) -> dict:
    return {"kind": "writeCells", "sheet": sheet, "topLeft": f"{letter(col)}{row}", "rows": [[typed(v) for v in r] for r in rows]}


def copy(sheet: str, source: str, to: str, top_left: str) -> dict:
    return {"kind": "copyCells", "sheet": sheet, "range": source, "toSheet": to, "toTopLeft": top_left}


def fill(sheet: str, col: int, first: int, count: int, value: str) -> list[dict]:
    """The value in `count` cells of a column: written in the first ones, then copied in doubling blocks."""
    done = min(16, count)
    c, edits = letter(col), [write(sheet, first, col, [[value]] * done)]
    while done < count:
        n = min(done, count - done)
        edits.append(copy(sheet, f"{c}{first}:{c}{first + n - 1}", sheet, f"{c}{first + done}"))
        done += n
    return edits


def reshape(name: str, old: list[list[str]], new: list[list[str]]) -> tuple[list[dict], list[list[str]]]:
    """Writes the new rows over those that go, sorts them into their places by the ID column, and returns the rows as they then are."""
    key = old[0].index("Result")
    matcher = difflib.SequenceMatcher(None, [tuple(r[1:key]) for r in old], [tuple(r[1:key]) for r in new], autojunk=False)
    cells: dict[int, list[str]] = {}  # row -> its new cells
    free: list[int] = []
    more: list[tuple[str, list[str]]] = []  # (what sorts it behind the row before it, the row)
    now = [list(r) for r in old]
    for tag, a, b, c, d in reversed(matcher.get_opcodes()):
        if tag == "equal":
            continue
        both = min(b - a, d - c)
        for k in range(both):
            cells[a + k] = [old[a + k][0], *new[c + k][1:]]
        free += range(a + both, b)
        more += [(f"{old[a + both - 1][0]}-{k:02}", new[c + k]) for k in range(both, d - c)]
        now[a:b] = [["", *r[1:]] for r in new[c:d]]
    free.sort()
    room = len(more) - len(free)
    # the IDs are a plain sequence: they are kept aside over the change and put back; those of the page that holds them
    # aside, whose sort would take them along, are written anew
    aside = name != "Web unit"
    edits = [copy(name, f"A1:A{len(old)}", "Web unit", f"{SCRATCH}1")] if aside else []
    if room > 0:
        edits.append({"kind": "insertRows", "sheet": name, "besideRow": len(old), "side": "below", "count": room})
        free += range(len(old), len(old) + room)
    for n, i in enumerate(free):
        cells[i] = [more[n][0], *more[n][1][1:]] if n < len(more) else ["zzz"]
    rows = sorted(cells)
    while rows:  # runs of neighbours go in one edit
        n = next((k for k in range(1, len(rows)) if rows[k] != rows[0] + k or len(cells[rows[k]]) != len(cells[rows[0]])), len(rows))
        edits.append(write(name, rows[0] + 1, 0, [cells[i] for i in rows[:n]]))
        rows = rows[n:]
    edits.append({"kind": "sortRows", "sheet": name, "rows": f"2:{max(len(old), len(old) + room)}", "byColumn": "A", "direction": "ascending"})
    if room < 0:
        edits.append({"kind": "deleteRows", "sheet": name, "rows": f"{len(new) + 1}:{len(old)}"})
    if not aside:
        return edits, [now[0], *(["", *r[1:]] for r in now[1:])]
    last = min(len(old), len(new))
    edits += [copy("Web unit", f"{SCRATCH}1:{SCRATCH}{last}", name, "A1"), {"kind": "deleteColumns", "sheet": "Web unit", "columns": SCRATCH}]
    for i in range(last):
        now[i][0] = old[i][0]
    return edits, now


def main() -> None:
    edits: list[dict] = []
    filled: dict[str, tuple[str, int, int, int]] = {}  # a value: where most cells hold it already (sheet, column, first row, count)
    todo = list(zip(pages(), before(sys.argv[1]), strict=True))
    for (name, new), old in sorted(todo, key=lambda t: -len(t[0][1])):
        if not old:
            edits.append(write(name, 1, 0, new))
            continue
        now = old
        names = slice(1, old[0].index("Result")) if "Result" in old[0] else slice(0, 2)  # the columns that say what a row is about
        if len(old) < len(new) and all(a[names] == b[names] for a, b in zip(old, new)):  # rows more at the end only
            edits.append(write(name, len(old) + 1, 0, new[len(old):]))
            now = [*old, *new[len(old):]]
        elif len(old) != len(new):
            more, now = reshape(name, old, new)
            edits += more
        for col in range(len(new[0])):
            rows = [i for i in range(1, len(new)) if now[i][col] != new[i][col]]
            values = [new[i][col] for i in range(1, len(new))]
            common = max(set(values), key=values.count)
            if len(rows) > 12 and (len(values) - values.count(common)) * 2 < len(rows):  # nearly the whole column gets one value
                c, count = letter(col), len(values)
                source = filled.get(common)
                if source and source[3] >= count:
                    edits.append(copy(source[0], f"{letter(source[1])}{source[2]}:{letter(source[1])}{source[2] + count - 1}", name, f"{c}2"))
                else:
                    edits += fill(name, col, 2, count, common)
                    if values.count(common) == count:
                        filled[common] = (name, col, 2, count)
                rows = [i for i in range(1, len(new)) if new[i][col] != common]
            while rows:  # runs of neighbours go in one edit
                n = next((k for k in range(1, len(rows)) if rows[k] != rows[0] + k), len(rows))
                edits.append(write(name, rows[0] + 1, col, [[new[i][col]] for i in rows[:n]]))
                rows = rows[n:]
    batch: list[dict] = []
    for edit in [*edits, None]:
        if edit is None or sum(COST.get(e["kind"], 1) for e in [*batch, edit]) > MOST:
            print(json.dumps(batch, ensure_ascii=False, separators=(",", ":")))
            batch = []
        if edit:
            batch.append(edit)


if __name__ == "__main__":
    main()
