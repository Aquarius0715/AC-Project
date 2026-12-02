#!/usr/bin/env python3
"""Counts the alerts of each ZAP JSON report by risk: one line per target in the job log, which the test checklist reads
from the run's dast-reports artifact (IR937). A plan (NAME.yaml) without its report (NAME.json) is a scan that did not
run: it is named, and the exit status is 1 (IR940).

  python3 deploy/dast/summary.py REPORT_DIR
"""

import json
import sys
from pathlib import Path

RISKS = ["High", "Medium", "Low", "Informational"]


def main() -> int:
    folder = Path(sys.argv[1])
    missing = sorted(p.stem for p in folder.glob("*.yaml") if not (folder / f"{p.stem}.json").exists())
    for name in missing:
        print(f"DAST {name}: no report (the scan did not run)")
    for report in sorted(folder.glob("*.json")):
        counts = dict.fromkeys(RISKS, 0)
        for site in json.loads(report.read_text()).get("site", []):
            for alert in site.get("alerts", []):
                risk = alert.get("riskdesc", "").split(" ")[0]
                if risk in counts:
                    counts[risk] += 1
        print(f"DAST {report.stem}: " + ", ".join(f"{k} {v}" for k, v in counts.items()))
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
