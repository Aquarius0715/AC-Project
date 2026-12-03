#!/usr/bin/env python3
"""Counts the alerts of each ZAP JSON report by risk: one line per target in the job log, which the test checklist reads
from the run's dast-reports artifact (IR937). A plan (NAME.yaml) without its report (NAME.json) is a scan that did not
run: it is named, and the exit status is 1 (IR940). So is a report that covers no site: ZAP could not reach the target,
and "no alerts" would say nothing about it (IR946).

  python3 deploy/dast/summary.py REPORT_DIR
"""

import json
import os
import sys
import tempfile
from pathlib import Path


REPO = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../.."))


def local_path(path: str) -> str:
    """`path` made absolute; it must be inside the working directory, the repository, the temporary directory or the
    user's home, so this script reads and writes no file elsewhere (IR945)."""
    full = os.path.realpath(path)
    roots = tuple(os.path.join(os.path.realpath(r), "") for r in (os.getcwd(), REPO, tempfile.gettempdir(), os.path.expanduser("~")))
    if full.startswith(roots):  # the path is used only where the check passed: CodeQL's form (IR945)
        return full
    sys.exit(f"{path}: outside the working directory, the repository, the temporary directory and the home directory")


RISKS = ["High", "Medium", "Low", "Informational"]


def main() -> int:
    folder = Path(local_path(sys.argv[1]))
    missing = sorted(p.stem for p in folder.glob("*.yaml") if not (folder / f"{p.stem}.json").exists())
    for name in missing:
        print(f"DAST {name}: no report (the scan did not run)")
    for report in sorted(folder.glob("*.json")):
        sites = json.loads(report.read_text()).get("site", [])
        if not sites:
            print(f"DAST {report.stem}: no site in the report (ZAP could not reach the target)")
            missing.append(report.stem)
            continue
        counts = dict.fromkeys(RISKS, 0)
        for site in sites:
            for alert in site.get("alerts", []):
                risk = alert.get("riskdesc", "").split(" ")[0]
                if risk in counts:
                    counts[risk] += 1
        print(f"DAST {report.stem}: " + ", ".join(f"{k} {v}" for k, v in counts.items()))
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
