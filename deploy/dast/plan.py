#!/usr/bin/env python3
"""The OWASP ZAP automation plans of the black-box scan (dast.yml, IR937), one per target.

  python3 deploy/dast/plan.py OUT_DIR AUTH_DIR

Each target gets OUT_DIR/<name>.yaml: a context on the target's address with the sign-out and session-ending addresses
left out, the signed-in session cookie of AUTH_DIR/<app>.json (the E2E sign-in's browser state) on every request, the
spider and the browser spider, the passive scan, the active scan (not for the identity provider, which is Keycloak's
own product), and a JSON and an HTML report. JSON is YAML, so the plans are written as JSON.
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


# (name, start URL, app whose session it uses or None, active scan)
TARGETS = [
    # through the TLS edge (deploy/dast/Caddyfile, IR946), as production serves them
    ("customer", "https://localhost:4300/customer", "customer", True),
    ("partner", "https://localhost:4301/partner", "partner", True),
    ("technician", "https://localhost:4302/technician", "technician", True),
    ("admin", "https://localhost:4303/admin", "admin", True),
    ("portal", "https://localhost:4304/", None, True),
    ("identity", "https://localhost:8443/realms/ac/account", None, False),
]
# requests that would end the scan's own session: sign-out, and the operations that end sessions (IR384, IR876)
EXCLUDED = [r".*/bff/auth/logout.*", r".*/bff/ops/demoSession\.signOut.*", r".*/bff/ops/members\.revokeSessions.*",
            r".*/protocol/openid-connect/logout.*"]
SPIDER_MINUTES, AJAX_MINUTES, ACTIVE_MINUTES = 3, 4, 15


def cookie_header(state: Path) -> str:
    """The Cookie header the signed-in browser sends to localhost."""
    cookies = json.loads(state.read_text())["cookies"]
    return "; ".join(f"{c['name']}={c['value']}" for c in cookies if c["domain"].lstrip(".") in ("localhost", "127.0.0.1"))


def plan(name: str, url: str, session: str | None, active: bool) -> dict[str, object]:
    origin = url.split("/", 3)[:3]
    base = "/".join(origin)
    jobs: list[dict[str, object]] = []
    if session:
        jobs.append({"type": "replacer", "parameters": {"deleteAllRules": True}, "rules": [
            {"description": "the signed-in session", "url": "", "matchType": "req_header", "matchString": "Cookie",
             "matchRegex": False, "replacementString": session, "tokenProcessing": False}]})
    jobs += [
        {"type": "spider", "parameters": {"context": name, "url": url, "maxDuration": SPIDER_MINUTES}},
        {"type": "spiderAjax", "parameters": {"context": name, "url": url, "maxDuration": AJAX_MINUTES, "browserId": "firefox-headless"}},
        {"type": "passiveScan-wait", "parameters": {"maxDuration": 10}},
    ]
    if active:
        jobs.append({"type": "activeScan", "parameters": {"context": name, "maxScanDurationInMins": ACTIVE_MINUTES}})
    jobs += [{"type": "report", "parameters": {"template": template, "reportDir": "/zap/wrk", "reportFile": f"{name}{ext}",
                                               "reportTitle": f"ZAP {name}"}}
             for template, ext in (("traditional-json", ".json"), ("traditional-html", ".html"))]
    return {"env": {"contexts": [{"name": name, "urls": [url], "includePaths": [f"{base}.*"], "excludePaths": EXCLUDED}],
                    "parameters": {"failOnError": False, "progressToStdout": True}},
            "jobs": jobs}


def main() -> int:
    out, auth = Path(local_path(sys.argv[1])), Path(local_path(sys.argv[2]))
    out.mkdir(parents=True, exist_ok=True)
    for name, url, app, active in TARGETS:
        session = cookie_header(auth / f"{app}.json") if app else None
        if app and not session:
            print(f"{name}: no session cookie in {auth / (app + '.json')}", file=sys.stderr)
            return 1
        (out / f"{name}.yaml").write_text(json.dumps(plan(name, url, session, active), indent=2))
        print(" ".join((name, url, "signed in" if session else "not signed in", "active" if active else "passive only")))
    return 0


if __name__ == "__main__":
    sys.exit(main())
