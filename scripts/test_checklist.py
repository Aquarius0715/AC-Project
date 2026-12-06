#!/usr/bin/env python3
"""The test checklist (docs/06-test/): a summary sheet, a coverage sheet and one sheet per kind of test listing every test.

  python3 scripts/test_checklist.py run      runs the local suites with machine-readable results and coverage into
                                             .test-checklist/local/: Go (unit, integration, split services; needs the
                                             compose postgres, with the dev-stack APIs stopped), Vitest per workspace,
                                             the iOS package's unit tests and coverage (needs Xcode); --only go web ios
  python3 scripts/test_checklist.py run --only security   runs govulncheck and npm audit into .test-checklist/local/
  python3 scripts/test_checklist.py fetch    reads what CI ran into .test-checklist/ci/ with gh: the latest finished CI
                                             run on main (job results), the latest nightly E2E log (or --e2e-run ID, a
                                             run of a branch), the latest nightly iOS UI run that ran the UI tests (job
                                             results, the result bundle of a failed job), and the repository's open
                                             security alerts on main (CodeQL, Dependabot, secret scanning)
  python3 scripts/test_checklist.py build    (the default) writes the CSVs from the repository and those results
  python3 scripts/test_checklist.py build --merge a.csv b.csv   also takes Assignee and Notes (and a hand-written Result and
                                             Run date where no run says anything) from CSVs exported from the shared Sheet
  python3 scripts/test_checklist.py build --check   exits 1 when the lists of tests in the CSVs are not current

A test is Passed when a run says it passed: a local run of this working tree, else a CI run whose commit holds the
test (a passing job means that every test of its commit passed). A test that no run reached is Not run. The E2E coverage
counts screens: the Next.js pages each app has, and how many of them the E2E run opened (e2e/fixtures/screens.ts).
"""

import argparse
import csv
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

import security_items

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs/06-test"
RESULTS = ROOT / ".test-checklist"
LOCAL, CI = RESULTS / "local", RESULTS / "ci"
API, WEB, IOS = ROOT / "service/api", ROOT / "service/web", ROOT / "service/ios"

PASS, FAIL, SKIP, NOT_RUN, PARTIAL = "Passed", "Failed", "Skipped", "Not run", "Partly run"
WEB_WORKSPACES = ["shared", "admin", "customer", "partner", "technician", "portal"]
ROLES = {"admin": "Admin (HQ)", "customer": "Customer", "partner": "Partner", "technician": "Technician",
         "shared": "Shared (all apps)", "scenarios": "Business scenarios"}
SHARDS = 3


def rel(path: Path) -> str:
    return path.resolve().relative_to(ROOT).as_posix()


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def sh(cmd: list[str], cwd: Path = ROOT, env: dict[str, str] | None = None, out: Path | None = None) -> int:
    print("$", " ".join(cmd), f"(in {rel(cwd) or '.'})", file=sys.stderr)
    with (out.open("w") if out else open(os.devnull, "w")) as sink:
        return subprocess.run(cmd, cwd=cwd, env={**os.environ, **(env or {})}, stdout=sink, stderr=subprocess.STDOUT).returncode


def capture(cmd: list[str], cwd: Path = ROOT) -> str:
    return subprocess.run(cmd, cwd=cwd, check=True, capture_output=True, text=True).stdout


def day(iso: str) -> str:
    """An ISO time as the local date."""
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone().date().isoformat()


# ---------------------------------------------------------------------------------------------------------------- run

GO_ENV = {"GOTOOLCHAIN": "auto"}


def run_go(dest: Path) -> None:
    """The packages and the integration suite with coverage, as make cover runs them, then the split services."""
    cover = dest / "go-cover"
    shutil.rmtree(cover, ignore_errors=True)
    cover.mkdir(parents=True)
    sh(["sh", "scripts/resetdb.sh"], API, {"DB": "ac_test"}, dest / "go-resetdb.log")
    unit, log = dest / "go-unit.jsonl", dest / "go-pkg.jsonl"
    unit.write_text("")
    pkgs = capture(["go", "list", "-f", "{{if or .TestGoFiles .XTestGoFiles}}{{.ImportPath}}{{end}}", "./..."], API).split()
    for pkg in (p for p in pkgs if "/test/integration" not in p):
        sh(["go", "test", "-json", "-count=1", "-coverpkg=./internal/...", f"-coverprofile={cover}/{pkg.replace('/', '_')}.out", pkg],
           API, GO_ENV, log)
        with unit.open("a") as f:
            f.write(read(log))
    log.unlink(missing_ok=True)
    # the integration suite on a fresh database of its own: it expects the seed only
    sh(["sh", "scripts/resetdb.sh"], API, {"DB": "ac_test_s1"}, dest / "go-resetdb.log")
    sh(["go", "test", "-json", "-count=1", "-timeout", "30m", "-coverpkg=./internal/...", f"-coverprofile={cover}/integration.out",
        "./test/integration"], API, {**GO_ENV, "AC_TEST_DB": "ac_test_s1"}, dest / "go-integration.jsonl")
    sh(["python3", "scripts/covermerge.py", str(dest / "go-coverage.out"), *map(str, sorted(cover.glob("*.out")))], API)
    run_go_cluster(dest)


def run_go_cluster(dest: Path) -> None:
    """The integration suite against the split services, in shards as scripts/test-shards.sh runs it, through test2json."""
    for i in range(1, SHARDS + 1):
        sh(["sh", "scripts/resetdb.sh"], API, {"DB": f"ac_test_cluster_s{i}"}, dest / "go-resetdb.log")
    with tempfile.TemporaryDirectory() as work:
        binary = Path(work) / "integration.test"
        sh(["go", "test", "-c", "-o", str(binary), "./test/integration"], API, GO_ENV)
        names = [t for t in capture([str(binary), "-test.list", ".*"], API / "test/integration").split() if t.startswith("Test")]
        pkg = capture(["go", "list", "./test/integration"], API).strip()
        procs = []
        for i in range(1, SHARDS + 1):
            out = (dest / f"go-cluster-{i}.jsonl").open("w")
            env = {**os.environ, **GO_ENV, "AC_TEST_DB": f"ac_test_cluster_s{i}", "AC_TEST_CLUSTER": "1"}
            cmd = ["go", "tool", "test2json", "-t", "-p", pkg, str(binary), "-test.v=test2json", "-test.count=1", "-test.timeout", "30m",
                   "-test.run", "^(" + "|".join(names[i - 1::SHARDS]) + ")$"]
            procs.append((subprocess.Popen(cmd, cwd=API / "test/integration", stdout=out, stderr=subprocess.STDOUT, env=env), out))
        for proc, out in procs:
            proc.wait()
            out.close()
    with (dest / "go-cluster.jsonl").open("w") as f:
        for i in range(1, SHARDS + 1):
            part = dest / f"go-cluster-{i}.jsonl"
            f.write(read(part))
            part.unlink()


def run_web(dest: Path) -> None:
    for ws in WEB_WORKSPACES:
        sh(["npx", "vitest", "run", "--reporter=json", f"--outputFile={dest}/vitest-{ws}.json", "--coverage",
            "--coverage.reporter=json-summary", f"--coverage.reportsDirectory={dest}/web-coverage/{ws}"], WEB / ws, out=dest / f"vitest-{ws}.log")


def run_ios(dest: Path) -> None:
    for old in dest.glob("ios-unit*.xml"):
        old.unlink()
    sh(["swift", "test", "--no-parallel", "--xunit-output", str(dest / "ios-unit.xml")], IOS / "ACKit", out=dest / "ios-unit.log")
    sh(["sh", "scripts/coverage.sh"], IOS, out=dest / "ios-coverage.txt")


def run_security(dest: Path) -> None:
    """The dependency checks that need the network: govulncheck (what the Go code reaches) and npm audit (the web apps'
    dependencies, the shipped ones and all)."""
    found: dict[str, dict[str, object]] = {}
    code = sh(["make", "vuln"], API, out=dest / "govulncheck.txt")
    ids = re.findall(r"^Vulnerability #\d+: (\S+)", read(dest / "govulncheck.txt"), re.M)
    found["govulncheck"] = {"ok": code == 0, "detail": "no code reaches a known vulnerability" if code == 0 else
                            f"{len(ids)} ({', '.join(ids)})" if ids else f"exit code {code} (govulncheck.txt)"}
    for name, extra in (("npm-audit-prod", ["--omit=dev"]), ("npm-audit-all", [])):
        out = dest / f"{name}.json"
        sh(["npm", "audit", "--json", *extra], WEB, out=out)
        counts = json.loads(read(out)).get("metadata", {}).get("vulnerabilities", {})
        total = sum(v for k, v in counts.items() if k != "total" and isinstance(v, int))
        found[name] = {"ok": total == 0, "detail": "0 vulnerabilities" if total == 0 else
                       ", ".join(f"{k} {v}" for k, v in counts.items() if k != "total" and v)}
    (dest / "security.json").write_text(json.dumps(found, indent=2, ensure_ascii=False))
    # each tool's check items, and govulncheck's findings by module (IR943)
    vuln = re.search(r"(golang.org/x/vuln/cmd/govulncheck@\S+)", read(API / "Makefile"))
    if vuln:
        sh(["go", "run", vuln.group(1), "-format", "json", "./..."], API, GO_ENV, out=dest / "govulncheck.json")
    security_items.gather_local(dest, dest / "govulncheck.json")


def cmd_run(args: argparse.Namespace) -> int:
    LOCAL.mkdir(parents=True, exist_ok=True)
    parts = args.only or ["go", "web", "ios", "security"]
    if "ios" in parts and (shutil.which("xcodebuild") is None or sh(["xcodebuild", "-version"]) != 0):
        print("skipped the iOS tests: no Xcode on this machine", file=sys.stderr)
        parts.remove("ios")
    meta_path = LOCAL / "meta.json"
    meta = json.loads(read(meta_path)) if meta_path.exists() else {}
    head = capture(["git", "rev-parse", "--short=8", "HEAD"]).strip()
    branch = capture(["git", "branch", "--show-current"]).strip()
    dirty = bool(capture(["git", "status", "--porcelain"]).strip())
    for part in parts:
        started = datetime.now().astimezone().isoformat(timespec="seconds")
        {"go": run_go, "web": run_web, "ios": run_ios, "security": run_security}[part](LOCAL)
        meta[part] = {"time": started, "head": head, "branch": branch, "dirty": dirty}
        meta_path.write_text(json.dumps(meta, indent=2, ensure_ascii=False))
    print(f"local results in {rel(LOCAL)}: run `python3 scripts/test_checklist.py build`", file=sys.stderr)
    return 0


# -------------------------------------------------------------------------------------------------------------- fetch

RUN_FIELDS = "databaseId,number,headSha,createdAt,conclusion,url"


def gh_json(*args: str) -> object:
    return json.loads(capture(["gh", *args]))


def ui_part(job_name: str) -> str:
    """The artifact suffix of an iOS UI job: customer, technician-1, technician-2."""
    return "customer" if "Customer" in job_name else "technician-" + job_name.rsplit(" ", 1)[-1].split("/")[0]


REPO = "repos/{owner}/{repo}"


def fetch_security() -> None:
    """The open alerts of main and when CodeQL last analysed each language there (IR936)."""
    alerts = gh_json("api", "--paginate", "--slurp", f"{REPO}/code-scanning/alerts?state=open&ref=refs/heads/main&per_page=100")
    analyses = gh_json("api", f"{REPO}/code-scanning/analyses?ref=refs/heads/main&per_page=100")
    codeql: dict[str, dict[str, object]] = {}
    for a in analyses:
        lang = a["category"].removeprefix("/language:")
        codeql.setdefault(lang, {"analysed": a["created_at"], "open": 0})
    for a in (x for page in alerts for x in page):
        lang = a["most_recent_instance"]["category"].removeprefix("/language:")
        codeql.setdefault(lang, {"analysed": "", "open": 0})["open"] += 1
    dependabot: dict[str, int] = {}
    for a in (x for page in gh_json("api", "--paginate", "--slurp", f"{REPO}/dependabot/alerts?state=open&per_page=100") for x in page):
        eco = a["dependency"]["package"]["ecosystem"]
        dependabot[eco] = dependabot.get(eco, 0) + 1
    # a count, named without "secret": CodeQL took the number for a secret written in clear text (IR945)
    scanning_open = sum(len(page) for page in gh_json("api", "--paginate", "--slurp", f"{REPO}/secret-scanning/alerts?state=open&per_page=100"))
    analysis = gh_json("api", REPO)["security_and_analysis"]
    (CI / "security.json").write_text(json.dumps({
        "time": datetime.now().astimezone().isoformat(timespec="seconds"), "codeql": codeql, "dependabot": dependabot,
        "scanning_open": scanning_open, "push_protection": analysis["secret_scanning_push_protection"]["status"] == "enabled",
    }, indent=2))


def fetch_dast(run_id: int | None) -> None:
    """The ZAP reports of the latest finished DAST run (dast.yml, any branch; or that run), IR937."""
    if run_id:
        run = gh_json("run", "view", str(run_id), "--json", RUN_FIELDS)
    else:
        run = next((r for r in gh_json("run", "list", "--workflow", "dast.yml", "--status", "completed", "-L", "10", "--json", RUN_FIELDS)
                    if r["conclusion"] in ("success", "failure")), None)
    if not run:
        print("no finished DAST run", file=sys.stderr)
        return
    shutil.rmtree(CI / "dast", ignore_errors=True)
    if sh(["gh", "run", "download", str(run["databaseId"]), "-n", "dast-reports", "-D", str(CI / "dast")]) == 0:
        (CI / "dast.json").write_text(json.dumps(run, indent=2))


def fetch_nightly() -> None:
    """The newest finished run of the security tests (security.yml, any branch), its jobs and its log (IR966)."""
    run = next((r for r in gh_json("run", "list", "--workflow", "security.yml", "--status", "completed", "-L", "10", "--json", RUN_FIELDS)
                if r["conclusion"] in ("success", "failure")), None)
    if run:
        run["jobs"] = gh_json("run", "view", str(run["databaseId"]), "--json", "jobs")["jobs"]
        (CI / "nightly.json").write_text(json.dumps(run, indent=2))
        (CI / "nightly.log").write_text(capture(["gh", "run", "view", str(run["databaseId"]), "--log"]))


def fetch_load() -> None:
    """The newest run of each load scenario that k6 finished (load.yml, any branch), and the machine it ran on (IR951)."""
    shutil.rmtree(CI / "load", ignore_errors=True)
    for run in gh_json("run", "list", "--workflow", "load.yml", "--status", "completed", "-L", "40", "--json", RUN_FIELDS):
        if run["conclusion"] not in ("success", "failure"):
            continue
        for artifact in gh_json("api", f"{REPO}/actions/runs/{run['databaseId']}/artifacts")["artifacts"]:
            dest = CI / "load" / artifact["name"].removeprefix("load-")
            if artifact["expired"] or dest.exists():
                continue
            sh(["gh", "run", "download", str(run["databaseId"]), "-n", artifact["name"], "-D", str(dest)])
            if not (dest / "summary.json").exists():  # the stack did not start: no measurement
                shutil.rmtree(dest, ignore_errors=True)
                continue
            job = gh_json("api", f"{REPO}/actions/runs/{run['databaseId']}/jobs")["jobs"][0]
            run["lab"] = "self-hosted" in job["labels"]
            (dest / "run.json").write_text(json.dumps(run, indent=2))


def fetch_results() -> None:
    """The newest results.tsv of each test of RESULT_SHEETS (IR984): the screens' look comes from the E2E run at hand."""
    for sheet in RESULT_SHEETS:
        workflow, artifact = sheet[5:7]
        if workflow == "e2e.yml":
            runs = [json.loads(read(CI / "e2e.json"))] if (CI / "e2e.json").exists() else []
        else:
            runs = [r for r in gh_json("run", "list", "--workflow", workflow, "--status", "completed", "-L", "10", "--json", RUN_FIELDS)
                    if r["conclusion"] in ("success", "failure")]
        for run in runs:
            with tempfile.TemporaryDirectory() as work:
                found = None
                if sh(["gh", "run", "download", str(run["databaseId"]), "-n", artifact, "-D", work]) == 0:
                    found = next(Path(work).rglob("results.tsv"), None)
                if found:
                    (CI / "results").mkdir(exist_ok=True)
                    shutil.copy(found, CI / "results" / f"{artifact}.tsv")
                    (CI / "results" / f"{artifact}.json").write_text(json.dumps(run, indent=2))
                    break


MUTATION_PARTS = {"web": "web/shared", "platform": "internal/platform", "ops": "internal/ops", "iotbridge": "internal/iotbridge", "devicesim": "internal/devicesim"}


def fetch_mutation() -> None:
    """How many changes of the code the unit tests noticed, from the newest report of mutation.yml (IR983)."""
    for run in gh_json("run", "list", "--workflow", "mutation.yml", "--status", "success", "-L", "1", "--json", RUN_FIELDS):
        counts: dict[str, list[int]] = {}
        for part, target in MUTATION_PARTS.items():
            with tempfile.TemporaryDirectory() as work:
                if sh(["gh", "run", "download", str(run["databaseId"]), "-n", f"mutation-{part}", "-D", work]) != 0:
                    continue
                noticed = missed = 0
                for report in map(json.loads, map(read, Path(work).rglob("*.json"))):
                    if "mutants_killed" in report:  # Gremlins
                        noticed, missed = noticed + report["mutants_killed"], missed + report["mutants_lived"]
                    else:  # Stryker
                        found = [m["status"] for f in report["files"].values() for m in f["mutants"]]
                        noticed, missed = noticed + found.count("Killed") + found.count("Timeout"), missed + found.count("Survived")
                counts[target] = [noticed, noticed + missed]
        if counts:
            (CI / "mutation.json").write_text(json.dumps({"run": run, "counts": counts}, indent=2))


def mutation_rows() -> list[dict[str, str]]:
    path = CI / "mutation.json"
    if not path.exists():
        return []
    report = json.loads(read(path))
    run = report["run"]
    return [{"Category": "Mutation tests", "Target": target, "Covered / total": f"{pct(noticed, total)}: {noticed} / {total} changes noticed",
             "Measured": day(run["createdAt"]), "Source": f"Mutation tests #{run['number']} {run['headSha'][:8]}: changes made on purpose to code the unit tests run"}
            for target, (noticed, total) in report["counts"].items()]


def cmd_fetch(args: argparse.Namespace) -> int:
    CI.mkdir(parents=True, exist_ok=True)
    ci = gh_json("run", "list", "--workflow", "ci.yml", "--branch", "main", "--status", "completed", "-L", "1", "--json", RUN_FIELDS)[0]
    ci["jobs"] = gh_json("run", "view", str(ci["databaseId"]), "--json", "jobs")["jobs"]
    sh(["git", "fetch", "--quiet", "origin", "main"])  # the run's commit, whose files say which tests it ran
    (CI / "ci.json").write_text(json.dumps(ci, indent=2))

    if args.e2e_run:  # a pull request's run or a branch's (gh workflow run e2e.yml --ref <branch>), not main's nightly one
        e2e = gh_json("run", "view", str(args.e2e_run), "--json", RUN_FIELDS)
    else:
        e2e = next((r for r in gh_json("run", "list", "--workflow", "e2e.yml", "--branch", "main", "--event", "schedule", "--status", "completed", "-L", "10",
                                       "--json", RUN_FIELDS) if r["conclusion"] in ("success", "failure")), None)
    if e2e:
        (CI / "e2e.json").write_text(json.dumps(e2e, indent=2))
        (CI / "e2e.log").write_text(capture(["gh", "run", "view", str(e2e["databaseId"]), "--log"]))
        shutil.rmtree(CI / "e2e-coverage", ignore_errors=True)  # the screens and controls of that run (IR933), if it kept them
        sh(["gh", "run", "download", str(e2e["databaseId"]), "-n", "e2e-coverage", "-D", str(CI / "e2e-coverage")])
    else:
        print("no nightly E2E run in the last 10 passed or failed (all cancelled?)", file=sys.stderr)

    fetch_security()
    security_items.gather_remote(CI, gh_json, REPO)
    fetch_dast(args.dast_run)
    fetch_nightly()
    fetch_load()
    fetch_results()
    fetch_mutation()

    for old in CI.glob("ios-ui*.json"):
        old.unlink()
    for run in gh_json("run", "list", "--workflow", "ios-ui.yml", "--status", "completed", "-L", "20", "--json", RUN_FIELDS):
        jobs = [j for j in gh_json("run", "view", str(run["databaseId"]), "--json", "jobs")["jobs"] if "UI tests" in j["name"]]
        if jobs and all(j["conclusion"] in ("success", "failure") for j in jobs):
            break
    else:
        print("no nightly iOS UI run in the last 20 ran the UI tests", file=sys.stderr)
        return 0
    run["jobs"] = jobs
    (CI / "ios-ui.json").write_text(json.dumps(run, indent=2))
    for job in (j for j in jobs if j["conclusion"] == "failure"):
        part = ui_part(job["name"])
        with tempfile.TemporaryDirectory() as work:
            if sh(["gh", "run", "download", str(run["databaseId"]), "-n", f"ios-ui-test-results-{part}", "-D", work]) != 0:
                continue
            for bundle in Path(work).rglob("*.xcresult"):
                (CI / f"ios-ui-{part}.json").write_text(
                    capture(["xcrun", "xcresulttool", "get", "test-results", "tests", "--path", str(bundle)]))
    print(f"CI results in {rel(CI)}: run `python3 scripts/test_checklist.py build`", file=sys.stderr)
    return 0


# ---------------------------------------------------------------------------------------------------------- the tests

@dataclass
class Result:
    status: str
    date: str
    source: str


@dataclass
class Case:
    kind: str           # Category (the sheet)
    target: str         # Target
    name: str           # Test
    file: str           # File (repository path)
    match: str          # what a result is looked up by
    skips: bool = False  # a UI test that skips itself without the dev stack
    result: Result | None = None


MODULE = re.search(r"^module (\S+)", read(API / "go.mod"), re.M).group(1)


def go_cases() -> tuple[list[Case], list[Case]]:
    unit, integration = [], []
    for f in sorted(API.rglob("*_test.go")):
        pkg = f"{MODULE}/{f.parent.relative_to(API).as_posix()}"
        for name in re.findall(r"^func (Test(?!Main\b)\w+)\(", read(f), re.M):  # TestMain sets a package up, no test
            if "/test/integration/" in rel(f):
                integration.append(Case("Go integration", "Core API (single server)", name, rel(f), f"{pkg} {name}"))
            else:
                unit.append(Case("Go unit", pkg.removeprefix(MODULE + "/"), name, rel(f), f"{pkg} {name}"))
    return unit, integration


def web_cases() -> list[Case]:
    cases = []
    for ws in WEB_WORKSPACES:
        report = LOCAL / f"vitest-{ws}.json"
        if report.exists():
            listed = [(r["name"], " > ".join([*a["ancestorTitles"], a["title"]]))
                      for r in json.loads(read(report))["testResults"] for a in r["assertionResults"]]
        else:
            listed = [(t["file"], t["name"]) for t in json.loads(capture(["npx", "vitest", "list", "--json"], WEB / ws))]
        seen: dict[tuple[str, str], int] = {}
        for file, name in sorted(listed):
            # test.each with a title that names no parameter lists one name per row: number the repeats
            seen[file, name] = seen.get((file, name), 0) + 1
            shown = name if seen[file, name] == 1 else f"{name} ({seen[file, name]})"
            cases.append(Case("Web unit", ws, shown, rel(Path(file)), name))
    return cases


TITLE = re.compile(r"""^(\s*)test(?:\.(?:only|fixme|fail|slow))?\(\s*(["'`])((?:\\.|(?!\2)[^\\])*)\2""")
DESCRIBE = re.compile(r"""^test\.describe(?:\.\w+)?\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1""")


def e2e_cases() -> list[Case]:
    cases = []
    for role, label in ROLES.items():
        for spec in sorted((WEB / "e2e/specs" / role).glob("*.e2e.ts")):
            group = ""
            for line in read(spec).splitlines():
                if m := DESCRIBE.match(line):
                    group = m.group(2)
                elif line.startswith("});"):
                    group = ""
                elif m := TITLE.match(line):
                    title = m.group(3).replace('\\"', '"').replace("\\'", "'")
                    title = f"{group} › {title}" if group and m.group(1) else title
                    cases.append(Case("E2E", label, title, rel(spec), title))
    return cases


SWIFT_TEST = re.compile(r"@Test(?:\(\s*\"((?:\\.|[^\"\\])*)\"[^\n]*)?[^\n]*\n?(?:[ \t]*@[^\n]*\n)*[ \t]*(?:\w+[ \t]+)*func (\w+)\(([^)]*)\)")


def swift_signature(func: str, params: str) -> str:
    """numbers + 'value: Double, text: String' -> numbers(value:text:), the name Swift Testing reports (overloads differ)."""
    labels = [p.split(":")[0].split()[0] for p in params.split(",") if ":" in p]
    return f"{func}({''.join(label + ':' for label in labels)})"


def words(name: str) -> str:
    """testSignInShowsTheCustomersACs -> Sign in shows the customers ACs"""
    parts = re.findall(r"[A-Z]{2,}s?(?=[A-Z]|$)|[A-Z]?[a-z0-9]+|[A-Z]", name.removeprefix("test"))
    text = " ".join(p if len(p) > 1 and p[:2].isupper() else p.lower() for p in parts)
    return text[:1].upper() + text[1:]


def ios_cases() -> tuple[list[Case], list[Case]]:
    unit, ui = [], []
    for target in sorted(p for p in (IOS / "ACKit/Tests").iterdir() if p.is_dir()):
        for f in sorted(target.rglob("*.swift")):
            for display, func, params in SWIFT_TEST.findall(read(f)):
                sig = swift_signature(func, params)
                unit.append(Case("iOS unit", target.name.removesuffix("Tests"), f"{display} ({sig})" if display else sig,
                                 rel(f), f"{target.name} {sig}"))
    for app in ("Customer", "Technician"):
        f = IOS / f"{app}UITests/{app}UITests.swift"
        text = read(f)
        for m in re.finditer(r"func (test\w+)\(", text):
            body = text[m.end():].split("\n    }\n", 1)[0]  # not the helper after it
            ui.append(Case("iOS UI", f"{app} app", f"{words(m.group(1))} ({m.group(1)})", rel(f), m.group(1), "XCTSkip" in body))
    return unit, ui


def load_cases() -> list[Case]:
    text = read(ROOT / ".github/workflows/load.yml")
    described = dict(re.findall(r"([a-z-]+) \(([^)]*)\)", re.search(r'description: "(API:[^"]*)"', text).group(1)))
    options = [o.strip() for o in re.search(r"options: \[([^\]]*)\]", text).group(1).split(",")]

    def target(n: str) -> str:
        return "IoT path" if n.startswith("iot") else "Web apps" if n in ("web-smoke", "web", "spike", "soak") else "Core API"
    return [Case("Load test", target(n), f"{n}: {described.get(n, '')}", ".github/workflows/load.yml", n) for n in options]


GO_LINT = "Go lint (gofmt, vet, golangci-lint, generated files, Swagger)"
OTHER_LINT = "Python, shell, workflows and Dockerfiles"
STATIC = [  # (Target, the check, the CI job that runs it, the command)
    ("Go", "gofmt (format)", GO_LINT, "gofmt -l . (service/api)"),
    ("Go", "go vet", GO_LINT, "go vet ./... (service/api)"),
    ("Go", "golangci-lint (0 issues)", GO_LINT, "make lint (service/api)"),
    ("Go, Web, iOS", "generated files are current (operation catalog, routes, contracts, Swagger)", GO_LINT, "first steps of sh scripts/check.sh"),
    *[("Web", f"ESLint {ws} (0 warnings)", f"Web lint ({ws})", f"npm run lint --workspace={ws} (service/web)") for ws in WEB_WORKSPACES],
    ("Web", "ESLint e2e, load, codegen (0 warnings)", "Web lint (e2e)", "npx eslint --max-warnings=0 -c e2e/eslint.config.mjs e2e and others"),
    ("Web", "TypeScript type check (all workspaces)", "Web typecheck", "npm run typecheck (service/web)"),
    ("Web", "knip (unused files, exports, dependencies)", "Web dead code (knip)", "npm run knip (service/web)"),
    ("iOS", "generated Swift code is current (gen:swift --check)", "Web typecheck", "npm run gen:swift -- --check (service/web)"),
    ("iOS", "SwiftLint --strict", "iOS: lint", "sh service/ios/scripts/check.sh lint"),
    ("iOS", "swift format lint --strict", "iOS: lint", "sh service/ios/scripts/check.sh lint"),
    ("docs", "validate_documents.py (contract type check with --tsc)", "Design document validators",
     "python3 docs/tools/validate_documents.py --tsc service/web/node_modules/typescript/lib/tsc.js"),
    ("docs", "check_review_regressions.py", "Design document validators", "python3 docs/tools/check_review_regressions.py"),
    ("Python", "ruff", OTHER_LINT, "ruff check ."),
    ("Shell", "shellcheck", OTHER_LINT, "shellcheck (all .sh)"),
    ("Workflows", "actionlint", OTHER_LINT, "actionlint -config-file .github/actionlint.yaml"),
    ("Workflows", "zizmor (workflow security)", OTHER_LINT, "zizmor --offline .github/workflows"),
    ("Dockerfile", "hadolint", OTHER_LINT, "hadolint (all Dockerfiles)"),
    ("Infrastructure", "mosquitto passwd script", OTHER_LINT, "sh docker/mosquitto/passwd.test.sh"),
    ("Infrastructure", "test environment's realm (unittest)", OTHER_LINT, "python3 -m unittest deploy/test/test_realm.py"),
    ("Infrastructure", "load test's realm (unittest)", OTHER_LINT, "python3 -m unittest deploy/load/test_realm.py"),
    ("Infrastructure", "IoT load pass/fail check (unittest)", OTHER_LINT, "python3 -m unittest deploy/load/test_iot_check.py"),
    ("Infrastructure", "sign-in theme languages (unittest)", OTHER_LINT, "python3 -m unittest docker/keycloak/test_themes.py"),
    ("Infrastructure", "keep-prs-current (unittest)", OTHER_LINT, "python3 .github/scripts/test_keep_prs_current.py"),
]


def static_cases() -> list[Case]:
    return [Case("Static checks", target, check, command, job) for target, check, job, command in STATIC]


CODEQL_LANGUAGES = {"actions": "GitHub Actions", "c-cpp": "C/C++ (firmware)", "go": "Go", "javascript-typescript": "JavaScript/TypeScript",
                    "python": "Python", "swift": "Swift"}
DEPENDABOT = {"npm": ("npm (service/web)", "service/web/package-lock.json"), "go": ("Go modules (service/api)", "service/api/go.mod"),
              "actions": ("GitHub Actions", ".github/workflows")}
# one sheet per security tool (IR936): (sheet, file, ID prefix, Command, When it runs), then its checks
DAST_TARGETS = [  # (the report's name in deploy/dast/plan.py, Target, how it is scanned)
    ("customer", "Customer app", "signed in, crawled and actively scanned"), ("partner", "Partner app", "signed in, crawled and actively scanned"),
    ("technician", "Technician app", "signed in, crawled and actively scanned"), ("admin", "Admin (HQ) app", "signed in, crawled and actively scanned"),
    ("portal", "Portal (API reference)", "crawled and actively scanned"), ("identity", "Sign-in pages (Keycloak)", "crawled, passive scan only"),
]
NIGHTLY = "every night 05:00 WIB (security.yml), by hand"
SECURITY_SHEETS = [
    ("Security CodeQL", "12-security-codeql.csv", "CQL", "GitHub code scanning (CodeQL default setup)", "each push and PR (GitHub)"),
    ("Security gosec", "13-security-gosec.csv", "GOSEC", "make lint (service/api, part of golangci-lint)", "each PR (CI), before a commit"),
    ("Security ESLint security", "14-security-eslint.csv", "ESEC", "npm run lint (service/web, eslint.base.mjs)", "each PR (CI), before a commit"),
    ("Security zizmor", "15-security-zizmor.csv", "ZIZ", "zizmor --offline --persona auditor --config .github/zizmor-auditor.yml .github/workflows", f"each PR (CI); the audits that need the network {NIGHTLY}"),
    ("Security hadolint", "16-security-hadolint.csv", "HADO", "hadolint (all Dockerfiles)", "each PR (CI), before a commit"),
    ("Security Dependabot", "17-security-dependabot.csv", "DEPB", "python3 scripts/test_checklist.py fetch", "alerts at any time (GitHub)"),
    ("Security govulncheck", "18-security-govulncheck.csv", "GOVC", "python3 scripts/test_checklist.py run --only security",
     "when the checklist is updated"),
    ("Security npm audit", "19-security-npm-audit.csv", "NPMA", "python3 scripts/test_checklist.py run --only security",
     "when the checklist is updated"),
    ("Security secret scanning", "20-security-secrets.csv", "SECR", "python3 scripts/test_checklist.py fetch", "each push (GitHub)"),
    ("Security DAST (OWASP ZAP)", "21-security-dast.csv", "DAST", "start dast.yml by hand in Actions", "every Monday 03:00 WIB (dast.yml), by hand"),
    ("Security container images", "23-security-images.csv", "IMG", "sh scripts/image-scan.sh <image>", NIGHTLY),
    ("Security hostile inputs", "24-security-hostile-inputs.csv", "HOST", "make test-hostile (service/api)", NIGHTLY),
    ("Security fuzz tests", "25-security-fuzz.csv", "FUZZ", "make fuzz (service/api)", NIGHTLY),
    ("Security MQTT broker", "26-security-mqtt.csv", "MQTT", "sh docker/mosquitto/broker.test.sh", NIGHTLY),
    ("Security iOS apps (MobSF)", "27-security-ios.csv", "MOB", "MobSF on the release build of each app", "by hand"),
]
RESULT_SHEETS = [  # sheet, file, ID prefix, Command, When it runs, the workflow and its artifact with results.tsv, File (IR984)
    ("Fault tests", "28-faults.csv", "FLT", "bash deploy/load/fault.sh (on a machine that is thrown away)", "every Sunday 02:23 WIB (fault.yml), by hand",
     "fault.yml", "faults", "deploy/load/fault.sh"),
    ("Upgrade test", "29-upgrade.csv", "UPG", "bash deploy/test/upgrade-test.sh <folder> (on a machine that is thrown away)",
     "every Monday 02:23 WIB (upgrade.yml), by hand, PRs that change the deployment", "upgrade.yml", "upgrade", "deploy/test/upgrade-test.sh"),
    ("ESP32 program", "30-device.csv", "ESP", "sh service/device/test/run.sh <folder>", "PRs that change it (device.yml)", "device.yml", "device",
     "service/device/test/commands_test.cpp"),
    ("Look of the screens", "31-look.csv", "LOOK", "npm run e2e -- specs/visual (service/web)", "each E2E run (e2e.yml)", "e2e.yml", "visual",
     "service/web/e2e/specs/visual/screens.e2e.ts"),
]


def result_cases() -> dict[str, list[Case]]:
    """The rows of the newest results.tsv of each test; without one at hand, the last list stays."""
    sheets: dict[str, list[Case]] = {}
    for sheet, file, _, _, _, _, artifact, where in RESULT_SHEETS:
        tsv, path = CI / "results" / f"{artifact}.tsv", OUT / "sheets" / file
        sheets[sheet] = []
        if tsv.exists():
            run = json.loads(read(tsv.with_suffix(".json")))
            for target, test, outcome, seen in (line.split("\t") for line in read(tsv).splitlines()):
                case = Case(sheet, target, test if target == "ESP32 program" else f"{target}: {test}", where, artifact)
                case.result = Result(outcome, day(run["createdAt"]), f"{sheet} #{run['number']} {run['headSha'][:8]}" + (f": {seen}" if seen else ""))
                sheets[sheet].append(case)
        elif path.exists():
            sheets[sheet] = [Case(sheet, r["Target"], r["Test"], r["File"], "kept:") for r in csv.DictReader(path.open(encoding="utf-8-sig"))]
    return sheets


SECURITY_CHECKS = [  # (sheet, Target, Test, File: where it runs, match: what the result is read from)
    *[("Security CodeQL", label, "0 open alerts on main", f"CodeQL {lang}", f"codeql:{lang}")
      for lang, label in CODEQL_LANGUAGES.items()],
    ("Security gosec", "Go (service/api)", "0 gosec findings", "service/api/.golangci.yml", f"ci:{GO_LINT}"),
    *[("Security ESLint security", f"Web {ws}", "0 eslint-plugin-security findings", f"service/web/{ws}", f"ci:Web lint ({ws})")
      for ws in [*WEB_WORKSPACES, "e2e"]],
    ("Security zizmor", "Workflows (.github/workflows)", "0 zizmor findings", ".github/workflows", f"ci:{OTHER_LINT}"),
    ("Security hadolint", "Dockerfiles (all)", "0 hadolint findings", "Dockerfile", f"ci:{OTHER_LINT}"),
    *[("Security Dependabot", label, "0 open alerts", manifest, f"dependabot:{eco}") for eco, (label, manifest) in DEPENDABOT.items()],
    ("Security govulncheck", "Go modules (service/api)", "no code reaches a known vulnerability (dependencies and standard library)", "service/api/go.mod",
     "local:govulncheck"),
    ("Security npm audit", "npm (service/web) shipped dependencies", "0 vulnerabilities (npm audit --omit=dev)", "service/web/package-lock.json",
     "local:npm-audit-prod"),
    ("Security npm audit", "npm (service/web) all dependencies, development included", "0 vulnerabilities (npm audit)", "service/web/package-lock.json",
     "local:npm-audit-all"),
    ("Security secret scanning", "Repository", "0 open alerts", "GitHub secret scanning", "secrets"),
    ("Security secret scanning", "Repository", "push protection is on (a push with a secret is refused)", "GitHub push protection",
     "push-protection"),
    *[("Security DAST (OWASP ZAP)", label, f"0 alerts of High or Medium risk ({how})", f"deploy/dast/plan.py {name}", f"dast:{name}")
      for name, label, how in DAST_TARGETS],
]


# what MobSF 4.6.9 reported of each app's release build on 2026-12-04, and why it stays (IR965)
MOBSF = [
    ("High: HTTP is allowed on the local network", "accepted: the Mac and the lab network are HTTP servers; to remove before a build for the public"),
    ("High: HTTP is allowed to the Tailscale address", "accepted: the test environment is an HTTP server; to remove before a build for the public"),
    ("Warning: no certificate transparency for the Tailscale address", "accepted: there is no certificate, the server is HTTP"),
    ("Warning: fopen, memcpy, sscanf and malloc in the binary", "false positive: the Swift runtime's, the apps call none of them"),
    ("Warning: a runtime search path (rpath) in the binary", "false positive: Xcode's default, inside the signed app"),
    ("Warning: symbols are not stripped", "false positive: an archive strips them, the scanned build is not one"),
    ("No trackers", "none found"),
]


def nightly_rows() -> list[tuple[str, str, str, str, str]]:
    """One row per thing the jobs of security.yml check: (sheet, Target, Test, File, "nightly:<job>|<its mark on a line of a failure>")."""
    rows = []
    for image in sorted(set(re.findall(r"image: (ac-[a-z-]+):\$", read(ROOT / "compose.yaml")))):
        rows.append(("Security container images", image, f"{image}: no high or critical vulnerability that has a fix", "scripts/image-scan.sh",
                     f"nightly:Container images (Grype)|{image}:scan"))
    with (ROOT / "docs/02-design/operation-catalog.csv").open(encoding="utf-8-sig") as catalog:
        for op in sorted(r["operation"] for r in csv.DictReader(catalog)):
            if not op.startswith(("demo.", "demoSession.")) and op != "payments.startCheckout":  # hostile_test.go leaves them out
                rows.append(("Security hostile inputs", op.split(".")[0], f"{op}: a result or a refusal, whatever the input",
                             "service/api/test/integration/hostile_test.go", f"nightly:Hostile inputs (Core API)|{op} as "))
    for path in sorted((API / "internal").rglob("fuzz_test.go")):
        for name, text in re.findall(r"^ (Fuzz\w+): (.*?)\.?\nfunc Fuzz", read(path).replace("\n// ", " "), re.M):
            rows.append(("Security fuzz tests", rel(path.parent).removeprefix("service/api/internal/"), f"{name}: {text}", rel(path),
                         f"nightly:Go fuzz tests|{name}"))
    for text in re.findall(r'^check "([^"]+)"', read(ROOT / "docker/mosquitto/broker.test.sh"), re.M):
        rows.append(("Security MQTT broker", "Broker", text, "docker/mosquitto/broker.test.sh",
                     f"nightly:MQTT broker (logins, topics, TLS)|FAIL {text}:"))
    for app in ("Customer", "Technician"):
        rows += [("Security iOS apps (MobSF)", f"{app} app", text, f"service/ios/{app}App", f"mobsf:{why}") for text, why in MOBSF]
    return rows


def nightly_result(what: str, run: dict | None) -> Result | None:
    """A job of security.yml that passed checked all its rows; of one that failed, the rows its log names failed, and the rest passed."""
    job, _, mark = what.partition("|")
    conclusion = next((j["conclusion"] for j in run["jobs"] if j["name"] == job), None) if run else None
    if conclusion not in ("success", "failure"):
        return None
    src = (day(run["createdAt"]), f"Security tests #{run['number']} {run['headSha'][:8]}")
    if conclusion == "success":
        return Result(PASS, *src)
    failures = [line for line in read(CI / "nightly.log").splitlines() if line.startswith(job + "\t")
                and re.search(r"hostile_test\.go:\d+: |--- FAIL|FAIL |vulnerabilities with a fix:|Grype failed:|\w\[[a-z-]+\]: ", line)]
    if any(mark in line for line in failures):
        return Result(FAIL, *src)
    marks = [m for *_, m in nightly_rows() if m.startswith(f"nightly:{job}|")]
    named = any(m.partition("|")[2] in line for m in marks for line in failures) or "zizmor" in job and bool(failures)
    return Result(PASS, *src) if named else None  # it failed before it checked anything


def items_of(folder: Path) -> dict[str, object]:
    path = folder / security_items.ITEMS
    return json.loads(read(path)) if path.exists() else {}


DEPENDABOT_ITEMS = {"npm": "npm (service/web)", "go": "Go modules (service/api)", "actions": "GitHub Actions"}


def security_item_rows() -> list[tuple[str, str, str, str, str]]:
    """One row per thing each tool checks (IR943): (sheet, Target, Test, File, match)."""
    local, remote, rows = items_of(LOCAL), items_of(CI), []
    for lang, label in CODEQL_LANGUAGES.items():
        for rule, text, severity in remote.get("codeql", {}).get(lang, {}).get("rules", []):
            rows.append(("Security CodeQL", label, f"{rule}: {text}" + (f" (severity {severity})" if severity else ""), f"CodeQL {lang}",
                         f"codeql-rule:{lang}:{rule}"))
    if local:
        rows += [("Security gosec", "Go (service/api)", f"{rule}: {text}", "service/api/.golangci.yml", f"rule:{GO_LINT}|gosec:{rule}")
                 for rule, text in local["gosec"]["rules"]]
        rows += [("Security ESLint security", "Web (all workspaces)", f"{rule}: {text}" if text else rule, "service/web/eslint.base.mjs",
                  f"rule:Web lint|eslint:{rule}") for rule, text in local["eslint"]["rules"]]
        rows += [("Security zizmor", "Workflows (.github/workflows)", f"{audit}: {text}", ".github/workflows",
                  f"rule:{OTHER_LINT}|zizmor:{audit}" if offline else f"nightly:Workflows online (zizmor)|[{audit}]: ") for audit, text, offline in local["zizmor"]["audits"]]
        rows += [("Security hadolint", "Dockerfiles (all)", f"{rule}: {text}", "Dockerfile", f"rule:{OTHER_LINT}|hadolint:{rule}")
                 for rule, text in local["hadolint"]["rules"]]
        direct = {"npm": [(n, f"{n}@{v}") for n, v, _ in local["npm"]],
                  "go": [(p, f"{p}@{v}" + (" (indirect)" if ind else "")) for p, v, ind in local["go"]["modules"]],
                  "actions": [(a, a) for a in local["actions"]]}
        for eco, label in DEPENDABOT_ITEMS.items():
            rows += [("Security Dependabot", label, f"{shown}: 0 open alerts", DEPENDABOT[eco][1], f"depb:{eco}:{name}")
                     for name, shown in direct[eco]]
            if eco == "npm":
                rows.append(("Security Dependabot", label, "all others (indirect dependencies): 0 open alerts", DEPENDABOT[eco][1], "depb-other:npm"))
        rows.append(("Security govulncheck", "Go standard library", f"Go {local['go']['go']}: no known vulnerability in a function the code calls",
                     "service/api/go.mod", "govuln:stdlib"))
        rows += [("Security govulncheck", "Indirect dependencies" if ind else "Direct dependencies", f"{p}@{v}: no known vulnerability in a function the code calls",
                  "service/api/go.mod", f"govuln:{p}") for p, v, ind in local["go"]["modules"]]
        rows += [("Security npm audit", "Shipped dependencies" if kind == "prod" else "Development dependencies", f"{name}@{v}: no known vulnerability",
                  "service/web/package-lock.json", f"npm:{name}") for name, v, kind in local["npm"]]
        rows.append(("Security npm audit", "Indirect dependencies", "all other packages (indirect dependencies): no known vulnerability",
                     "service/web/package-lock.json", "npm-other:"))
    for rule, name, kind in security_items.zap_rules(CI / "dast"):
        rows.append(("Security DAST (OWASP ZAP)", f"{kind} scan rules", f"{rule}: {name}", f"ZAP {kind}", f"zap:{rule}"))
    return rows


def security_cases() -> dict[str, list[Case]]:
    sheets: dict[str, list[Case]] = {sheet: [] for sheet, *_ in SECURITY_SHEETS}
    items = [*security_item_rows(), *nightly_rows()]
    with_items = {sheet for sheet, *_ in items}
    for sheet, target, name, where, match in SECURITY_CHECKS:
        # a tool's items replace its one-line check; secret scanning has none, and DAST keeps its per-target checks
        if sheet not in with_items or sheet in ("Security secret scanning", "Security DAST (OWASP ZAP)"):
            sheets[sheet].append(Case(sheet, target, name, where, match))
    for sheet, target, name, where, match in items:
        sheets[sheet].append(Case(sheet, target, name, where, match))
    checks = {(sheet, target, name) for sheet, target, name, *_ in SECURITY_CHECKS}
    for sheet, file, *_ in SECURITY_SHEETS:  # no items at hand for a tool that had them: its last list stays
        path = OUT / "sheets" / file
        if sheet in with_items or not path.exists():
            continue
        old = [Case(sheet, r["Target"], r["Test"], r["File"], "kept:") for r in csv.DictReader(path.open(encoding="utf-8-sig"))
               if (sheet, r["Target"], r["Test"]) not in checks]
        if old:
            keep_checks = sheet in ("Security secret scanning", "Security DAST (OWASP ZAP)")
            sheets[sheet] = [*(sheets[sheet] if keep_checks else []), *old]
    return sheets


# -------------------------------------------------------------------------------------------------------- the results

def go_events(path: Path) -> dict[str, str]:
    """'<package> <Test>' -> pass/fail/skip from go test -json; '<package> *' for a package that failed outside a test."""
    status: dict[str, str] = {}
    if not path.exists():
        return status
    for line in read(path).splitlines():
        if not line.startswith("{"):
            continue
        e = json.loads(line)
        if e.get("Action") not in ("pass", "fail", "skip"):
            continue
        if test := e.get("Test"):
            if "/" not in test:
                status[f"{e['Package']} {test}"] = e["Action"]
        elif e["Action"] == "fail":
            status[f"{e['Package']} *"] = "fail"
    return status


class Evidence:
    def __init__(self) -> None:
        meta = LOCAL / "meta.json"
        self.local = json.loads(read(meta)) if meta.exists() else {}
        self.ci = json.loads(read(CI / "ci.json")) if (CI / "ci.json").exists() else None
        self.jobs = {j["name"]: j["conclusion"] for j in self.ci["jobs"]} if self.ci else {}
        self.files_at: dict[str, str | None] = {}

    def local_source(self, part: str) -> tuple[str, str] | None:
        m = self.local.get(part)
        if not m:
            return None
        tree = f"{m['branch']} {m['head']}" + (" + uncommitted changes" if m["dirty"] else "")
        return day(m["time"]), f"local run ({tree})"

    def ci_source(self) -> tuple[str, str]:
        return day(self.ci["createdAt"]), f"CI #{self.ci['number']} main {self.ci['headSha'][:8]}"

    def at_commit(self, path: str) -> str | None:
        if path not in self.files_at:
            try:
                self.files_at[path] = capture(["git", "show", f"{self.ci['headSha']}:{path}"])
            except subprocess.CalledProcessError:
                self.files_at[path] = None
        return self.files_at[path]

    def ci_pass(self, job: str, case: Case, needle: str) -> Result | None:
        """A CI job that passed ran the case if its commit holds the case's file with the needle in it."""
        if not self.ci or self.jobs.get(job) != "success":
            return None
        text = self.at_commit(case.file)
        return Result(PASS, *self.ci_source()) if text is not None and needle in text else None


GO_STATUS = {"pass": PASS, "fail": FAIL, "skip": SKIP}


def apply_go(cases: list[Case], ev: Evidence, results: str, ci_job: str) -> None:
    events = go_events(LOCAL / results)
    src = ev.local_source("go") if events else None
    for c in cases:
        found = events.get(c.match) or events.get(c.match.split(" ")[0] + " *")
        c.result = Result(GO_STATUS[found], *src) if src and found else ev.ci_pass(ci_job, c, f"func {c.name}(")


VITEST_STATUS = {"passed": PASS, "failed": FAIL}


def apply_web(cases: list[Case], ev: Evidence) -> None:
    src = ev.local_source("web")
    status: dict[tuple[str, str], str] = {}
    for ws in WEB_WORKSPACES:
        report = LOCAL / f"vitest-{ws}.json"
        if src and report.exists():
            for r in json.loads(read(report))["testResults"]:
                for a in r["assertionResults"]:
                    k = (rel(Path(r["name"])), " > ".join([*a["ancestorTitles"], a["title"]]))
                    if status.get(k) != "failed":  # rows of one test.each under one name: a failed one decides
                        status[k] = a["status"]
    for c in cases:
        found = status.get((c.file, c.match))
        if src and found:
            c.result = Result(VITEST_STATUS.get(found, SKIP), *src)
        else:
            c.result = ev.ci_pass("Web unit tests (Vitest)", c, c.match.split(" > ")[-1][:40])


E2E_LINE = re.compile(r"Z\s+(✓|✘|-)\s+\d+ \[([^\]]+)\] › (e2e/specs/[^:]+):\d+:\d+ › (.*?)(?: \(retry #\d+\))?(?: \([\d.]+(?:ms|s|m)(?: [\d.]+s)?\))?\s*$")


def apply_e2e(cases: list[Case]) -> None:
    log, meta = CI / "e2e.log", CI / "e2e.json"
    if not (log.exists() and meta.exists()):
        return
    run = json.loads(read(meta))
    marks: dict[tuple[str, str], dict[str, str]] = {}
    for line in read(log).splitlines():
        if m := E2E_LINE.search(line):
            mark, project, file, title = m.groups()
            marks.setdefault((f"service/web/{file}", title), {})[project] = mark  # a retry's line comes later and wins
    # a title made in a loop (`every tab of ${screen} opens`) is one row per title the run gave it
    for c in [c for c in cases if "${" in c.name]:
        made = re.compile("^" + ".+".join(re.escape(part) for part in re.split(r"\$\{[^}]*\}", c.name)) + "$")
        titles = sorted({t for f, t in marks if f == c.file and made.match(t)})
        if titles:
            at = cases.index(c)
            cases[at:at + 1] = [Case(c.kind, c.target, t, c.file, t) for t in titles]
    for c in cases:
        seen = set(marks.get((c.file, c.name), {}).values())
        if seen:
            status = FAIL if "✘" in seen else PASS if "✓" in seen else SKIP
            note = " (skipped in some apps)" if status == PASS and "-" in seen else ""
            c.result = Result(status, day(run["createdAt"]), f"E2E #{run['number']} {run['headSha'][:8]}{note}")


LOAD_KINDS = {"read": "reads", "write": "writes", "page": "pages", "signin": "sign-ins", "command": "commands"}


def apply_load(cases: list[Case]) -> None:
    """Each scenario's newest finished run: its 95th percentiles, its error rate and the limits it broke (IR951)."""
    for c in cases:
        folder = CI / "load" / c.match
        if not (folder / "run.json").exists():
            continue
        run, metrics = json.loads(read(folder / "run.json")), json.loads(read(folder / "summary.json"))["metrics"]
        shown = [f"{label} p95 {metrics[f'ac_{kind}_duration']['values']['p(95)']:.0f} ms" for kind, label in LOAD_KINDS.items()
                 if metrics.get(f"ac_{kind}_duration", {}).get("values", {}).get("max")]
        if "ac_errors" in metrics:
            shown.append(f"errors {metrics['ac_errors']['values']['rate']:.2%}")
        if (folder / "iotload.json").exists():
            probes = json.loads(read(folder / "iotload.json"))["probes"]
            shown.append(f"reading stored, p95 {probes['p95Ms']:.0f} ms")
            if probes["lost"]:
                shown.append(f"readings not stored {probes['lost']} / {probes['sent']}")
        broken = [f"{name} {limit}" for name, m in metrics.items() for limit, t in m.get("thresholds", {}).items() if not t["ok"]]
        if broken:
            shown.append("over the limit: " + ", ".join(broken))
        c.result = Result(PASS if run["conclusion"] == "success" else FAIL, day(run["createdAt"]),
                          f"Load #{run['number']} {run['headSha'][:8]} (measured on {'the lab server' if run['lab'] else 'a GitHub server'}): " + ", ".join(shown))


def xcresult_cases(path: Path) -> dict[str, str]:
    found: dict[str, str] = {}

    def walk(node: dict[str, object]) -> None:
        if node.get("nodeType") == "Test Case":
            found[str(node["name"]).removesuffix("()")] = str(node.get("result"))
        for child in node.get("children", []):
            walk(child)
    for node in json.loads(read(path)).get("testNodes", []):
        walk(node)
    return found


XC_STATUS = {"Passed": PASS, "Failed": FAIL, "Skipped": SKIP}


def apply_ios_ui(cases: list[Case]) -> None:
    meta = CI / "ios-ui.json"
    if not meta.exists():
        return
    run = json.loads(read(meta))
    src = (day(run["createdAt"]), f"iOS UI nightly #{run['number']} {run['headSha'][:8]}")
    for c in cases:
        app = c.target.split(" ")[0]
        jobs = [j for j in run["jobs"] if app in j["name"]]
        bundles: dict[str, str] = {}  # the results of the app's failed jobs, read from their result bundles
        for j in jobs:
            if (f := CI / f"ios-ui-{ui_part(j['name'])}.json").exists():
                bundles.update(xcresult_cases(f))
        failed_read = all((CI / f"ios-ui-{ui_part(j['name'])}.json").exists() for j in jobs if j["conclusion"] == "failure")
        if c.match in bundles:
            c.result = Result(XC_STATUS.get(bundles[c.match], NOT_RUN), *src)
        elif jobs and failed_read and any(j["conclusion"] == "success" for j in jobs):
            c.result = Result(SKIP if c.skips else PASS, *src)  # in a job that passed: every test it ran passed


def apply_ios_unit(cases: list[Case], ev: Evidence) -> None:
    src = ev.local_source("ios")
    status: dict[str, str] = {}
    for report in LOCAL.glob("ios-unit*.xml") if src else []:
        for tc in ET.parse(report).getroot().iter("testcase"):
            k = f"{tc.get('classname', '').split('.')[0]} {tc.get('name', '')}"
            now = FAIL if tc.find("failure") is not None else SKIP if tc.find("skipped") is not None else PASS
            status[k] = FAIL if FAIL in (now, status.get(k)) else now
    for c in cases:
        if src and c.match in status:
            c.result = Result(status[c.match], *src)
        else:
            c.result = ev.ci_pass("iOS: unit tests", c, f"func {c.match.split(' ')[1].split('(')[0]}(")


def apply_static(cases: list[Case], ev: Evidence) -> None:
    for c in cases:
        conclusion = ev.jobs.get(c.match)
        if conclusion in ("success", "failure"):
            c.result = Result(PASS if conclusion == "success" else FAIL, *ev.ci_source())


DAST_RISKS = ["High", "Medium", "Low", "Informational"]
# ZAP alerts accepted after review (IR940, IR1030): alert → (the targets it is accepted on, a part every one of its addresses
# holds, why). They stay on the alerts sheet as accepted with the reason, and do not fail the target's check. The same alert
# on another target or page does.
IDENTITY, APPS, ALL = ("identity",), ("customer", "partner", "technician", "admin"), ("customer", "partner", "technician", "admin", "portal", "identity")
THIRD_PARTY = (IDENTITY, "/3p-cookies/", "3p-cookies/step1.html and step2.html are check pages that Keycloak itself loads in another site's "
                                         "iframe; they have nothing to operate. Other pages have frame-ancestors 'self'")
ACTIVE_XSS = "the active scan's Cross Site Scripting rules (40012, 40014, 40016, 40017, 40026) found nothing on these addresses"
DAST_ACCEPTED: dict[str, tuple[tuple[str, ...], str, str]] = {
    "Absence of Anti-CSRF Tokens": (IDENTITY, "/realms/", "Keycloak's sign-in form. The session_code / execution / tab_id of its URL and the "
                                                          "AUTH_SESSION_ID cookie tie it to the browser that opened the page (Keycloak's design)"),
    "Missing Anti-clickjacking Header": THIRD_PARTY,
    "CSP: Failure to Define Directive with No Fallback": THIRD_PARTY,
    # Low, the sign-in server's own
    "Cookie No HttpOnly Flag": (IDENTITY, "/realms/", "KC_AUTH_SESSION_HASH is a hash of the sign-in session, which Keycloak's sign-in page reads "
                                                      "in the browser to notice a sign-in in another tab; the session itself (AUTH_SESSION_ID) is HttpOnly"),
    "Cookie with SameSite Attribute None": (IDENTITY, "/realms/", "Keycloak's sign-in cookies, Secure and SameSite=None by its design, so that "
                                                                  "the sign-in returning from another site keeps them"),
    "Strict-Transport-Security Header Not Set": (IDENTITY, "", "/realms and /sitemap.xml are Keycloak's not-found answers outside any realm; "
                                                               "every page of the realm carries HSTS"),
    # Informational: notes for a person testing by hand, each checked by the active scan or by design
    "Modern Web Application": (ALL, "", "a note that the pages are built by scripts; the scan used the AJAX spider for them"),
    "Re-examine Cache-control Directives": (ALL, "", "the BFF's answers are no-store (the strictest), Keycloak's pages no-cache, and the "
                                                     "portal's API reference is public"),
    "User Controllable HTML Element Attribute (Potential XSS)": (ALL, "", "React and Keycloak's templates escape the values; " + ACTIVE_XSS),
    "User Agent Fuzzer": (ALL, "", "the answer differs by browser (Next.js streams less to bots); nothing is served that another browser "
                                   "does not get"),
    "Authentication Request Identified": (IDENTITY, "", "a note that ZAP found the sign-in form"),
    "Session Management Response Identified": (ALL, "", "a note that ZAP found the session cookies: the apps' __Host-ac_session_* "
                                                        "and __Secure-ac_oidc_* (HttpOnly, Secure, SameSite=Lax) and Keycloak's"),
    "Cookie Poisoning": (IDENTITY, "", "Keycloak sets KEYCLOAK_LOCALE to a locale of the realm chosen with kc_locale; the active scan's CRLF "
                                       "Injection rule (40003) found nothing"),
    "Information Disclosure - Sensitive Information in URL": (IDENTITY, "", "the session_code of Keycloak's sign-in form, single use and tied "
                                                                            "to the AUTH_SESSION_ID cookie (OIDC's design)"),
    "Information Disclosure - Suspicious Comments": (IDENTITY, "", "words such as FROM, WHERE, USER or LATER in the comments of Keycloak's "
                                                                  "third-party cookie check and of the sign-in theme's scripts; none holds a "
                                                                  "secret, an address or a query"),
}


def dast_accepted(alert: dict[str, str]) -> str | None:
    """Why this alert (a row of dast_alerts) is accepted, or None."""
    targets, part, why = DAST_ACCEPTED.get(alert["Alert"], ((), "", ""))
    return why if alert["name"] in targets and all(part in u for u in alert["addresses"].split("\n")) else None


DAST_COLUMNS = ["ID", "Target", "Risk", "Alert", "CWE", "Count", "Example URL", "Result", "Evidence", "Assignee", "Notes"]


def dast_alerts() -> list[dict[str, str]]:
    """One row per alert of each ZAP report, by target and risk (High first)."""
    rows = []
    for name, label, _ in DAST_TARGETS:
        report = CI / "dast" / f"{name}.json"
        if not report.exists():
            continue
        for site in json.loads(read(report)).get("site", []):
            for a in site.get("alerts", []):
                risk = a.get("riskdesc", "").split(" ")[0]
                instances = a.get("instances", [])
                rows.append({"Target": label, "name": name, "Risk": risk, "Alert": a.get("name", a.get("alert", "")),
                             "pluginid": str(a.get("pluginid", "")),
                             "CWE": f"CWE-{a['cweid']}" if a.get("cweid", "-1") not in ("-1", "0", "") else "",
                             "Count": str(a.get("count", len(instances))), "Example URL": instances[0]["uri"] if instances else "",
                             "addresses": "\n".join(i["uri"] for i in instances)})
    order = {r: i for i, r in enumerate(DAST_RISKS)}
    rows.sort(key=lambda r: (order.get(r["Risk"], len(order)), r["Target"], r["Alert"]))
    return rows


def dast_alert_rows() -> list[dict[str, str]]:
    run = json.loads(read(CI / "dast.json")) if (CI / "dast.json").exists() else None
    rows = dast_alerts()
    for i, r in enumerate(rows, 1):
        r["ID"] = f"ZAP-{i:04d}"
        why = dast_accepted(r)
        r["Result"] = "Accepted" if why else "To fix" if r["Risk"] in ("High", "Medium") else "To review"
        r["Evidence"] = f"DAST #{run['number']} {run['headSha'][:8]}" if run else ""
        r["Assignee"], r["Notes"] = "", why or ""
    return rows


def item_result(kind: str, what: str, ev: Evidence, items: dict, remote: dict,
                dast: tuple[dict | None, list[dict[str, str]]]) -> Result | None:
    """The result of one check item of a security tool (IR943)."""
    src = ev.local_source("security")
    if kind == "rule":  # a lint rule: its CI job passed, so nothing broke it; the code's suppressions of it are counted
        job, _, rule = what.partition("|")
        tool, _, name = rule.partition(":")
        jobs = [v for k, v in ev.jobs.items() if k == job or k.startswith(job + " (")]
        if not jobs or any(v != "success" for v in jobs):
            return None
        n = items.get("suppressions", {}).get(tool, {}).get(name, 0)
        date, source = ev.ci_source()
        return Result(PASS, date, source + (f", {n} suppressed (with reasons)" if n else ""))
    if kind == "codeql-rule":
        lang, _, rule = what.partition(":")
        data = remote.get("codeql", {}).get(lang, {})
        counts = data.get("alerts", {}).get(rule, {})
        n = counts.get("open", 0)
        extra = "".join(f", {label} {counts[state]}" for state, label in (("dismissed", "dismissed"), ("fixed", "fixed")) if counts.get(state))
        return Result(PASS if n == 0 else FAIL, day(data["analysed"]) if data.get("analysed") else "", f"GitHub API: {n} open{extra}")
    if kind in ("depb", "depb-other"):
        if "dependabot" not in remote:
            return None
        eco, _, name = what.partition(":")
        found = remote["dependabot"].get(eco, {})
        if kind == "depb":
            n = found.get(name, 0)
        else:
            direct = {x[0] for x in items.get("npm", [])}
            n = sum(v for k, v in found.items() if k not in direct)
        date = day(json.loads(read(CI / "security.json"))["time"]) if (CI / "security.json").exists() else ""
        return Result(PASS if n == 0 else FAIL, date, f"GitHub API: {n} open")
    if kind == "govuln":
        if not src or "govulncheck" not in items:
            return None
        hit = items["govulncheck"].get(what, {"called": [], "imported": []})
        note = f", only in functions not called: {', '.join(hit['imported'])}" if hit["imported"] else ""
        return Result(FAIL if hit["called"] else PASS, src[0],
                      f"{src[1]}: " + (f"called: {', '.join(hit['called'])}" if hit["called"] else "none") + note)
    if kind in ("npm", "npm-other"):
        audit = LOCAL / "npm-audit-all.json"
        if not src or not audit.exists():
            return None
        vulns = json.loads(read(audit)).get("vulnerabilities", {})
        if kind == "npm":
            v = vulns.get(what)
            return Result(FAIL if v else PASS, src[0], f"{src[1]}: " + (f"{v['severity']}" if v else "none"))
        direct = {x[0] for x in items.get("npm", [])}
        other = sorted(k for k in vulns if k not in direct)
        return Result(FAIL if other else PASS, src[0], f"{src[1]}: " + (", ".join(other) if other else "none"))
    run, alerts = dast
    if not run:
        return None
    hits = [a for a in alerts if a.get("pluginid") == what]
    open_hits = [a for a in hits if a["Risk"] in ("High", "Medium") and not dast_accepted(a)]
    # one rule raises several alerts (the CSP checks): each target and risk once
    shown = ", ".join(dict.fromkeys(
        f"{a['Target']} {a['Risk']}" + (" accepted" if dast_accepted(a) else "") for a in hits))
    return Result(FAIL if open_hits else PASS, day(run["createdAt"]),
                  f"DAST #{run['number']} {run['headSha'][:8]}: " + (shown or "nothing found"))


def apply_security(cases: list[Case], ev: Evidence) -> None:
    remote = json.loads(read(CI / "security.json")) if (CI / "security.json").exists() else None
    local_path = LOCAL / "security.json"
    local = json.loads(read(local_path)) if local_path.exists() else {}
    src = ev.local_source("security")
    dast_run = json.loads(read(CI / "dast.json")) if (CI / "dast.json").exists() else None
    alerts = dast_alerts()
    dast = {name: {k: sum(a["name"] == name and a["Risk"] == k for a in alerts) for k in DAST_RISKS} for name, *_ in DAST_TARGETS
            if (CI / "dast" / f"{name}.json").exists()}
    open_alerts = {name: sum(a["name"] == name and a["Risk"] in ("High", "Medium") and not dast_accepted(a) for a in alerts)
                   for name in dast}
    items, remote_items = items_of(LOCAL), items_of(CI)
    nightly = json.loads(read(CI / "nightly.json")) if (CI / "nightly.json").exists() else None
    for c in cases:
        kind, _, what = c.match.partition(":")
        if kind in ("rule", "codeql-rule", "depb", "depb-other", "govuln", "npm", "npm-other", "zap"):
            c.result = item_result(kind, what, ev, items, remote_items, (dast_run, alerts))
        elif kind == "ci":
            jobs = [v for k, v in ev.jobs.items() if k == what or k.startswith(what + " (")]
            if jobs and all(v in ("success", "failure") for v in jobs):
                c.result = Result(PASS if all(v == "success" for v in jobs) else FAIL, *ev.ci_source())
        elif kind == "dast":
            if dast_run and what in dast:
                n, left = dast[what], open_alerts[what]
                accepted = n["High"] + n["Medium"] - left
                c.result = Result(PASS if left == 0 else FAIL, day(dast_run["createdAt"]),
                                  f"DAST #{dast_run['number']} {dast_run['headSha'][:8]}: " + ", ".join(f"{k} {v}" for k, v in n.items())
                                  + (f" (accepted of High/Medium: {accepted})" if accepted else ""))
        elif kind == "nightly":
            c.result = nightly_result(what, nightly)
        elif kind == "mobsf":
            c.result = Result(PASS, "2026-12-04", f"MobSF 4.6.9: {what}")
        elif kind == "local" and src and what in local:
            c.result = Result(PASS if local[what]["ok"] else FAIL, src[0], f"{src[1]}: {local[what]['detail']}")
        elif remote:
            when = day(remote["time"])
            if kind == "codeql" and what in remote["codeql"]:
                n = remote["codeql"][what]["open"]
                c.result = Result(PASS if n == 0 else FAIL, when, f"GitHub API: {n} open (last analysis {day(remote['codeql'][what]['analysed'])})"
                                  if remote["codeql"][what]["analysed"] else f"GitHub API: {n} open")
            elif kind == "dependabot":
                n = remote["dependabot"].get(what, 0)
                c.result = Result(PASS if n == 0 else FAIL, when, f"GitHub API: {n} open")
            elif kind == "secrets":
                n = remote["scanning_open"]
                c.result = Result(PASS if n == 0 else FAIL, when, f"GitHub API: {n} open")
            elif kind == "push-protection":
                c.result = Result(PASS if remote["push_protection"] else FAIL, when, "GitHub API: " + ("on" if remote["push_protection"] else "off"))


# ------------------------------------------------------------------------------------------------------- the coverage

def go_coverage(path: Path) -> list[tuple[str, int, int]]:
    """(package, covered statements, statements) of a merged Go profile, the whole module first."""
    per: dict[str, list[int]] = {}
    for line in read(path).splitlines()[1:]:
        block, n, count = line.rsplit(" ", 2)
        tally = per.setdefault(block.split(":")[0].rsplit("/", 1)[0].removeprefix(MODULE + "/"), [0, 0])
        tally[0] += int(n) if int(count) > 0 else 0
        tally[1] += int(n)
    rows = [(p, c, t) for p, (c, t) in sorted(per.items())]
    return [("service/api (all)", sum(r[1] for r in rows), sum(r[2] for r in rows)), *rows]


def pct(covered: int, total: int) -> str:
    return f"{100 * covered / total:.1f}%" if total else "-"


def coverage_rows(ev: Evidence) -> list[dict[str, str]]:
    rows = []
    go_src, web_src, ios_src = ev.local_source("go"), ev.local_source("web"), ev.local_source("ios")
    profile = LOCAL / "go-coverage.out"
    if go_src and profile.exists():
        for pkg, covered, total in go_coverage(profile):
            rows.append({"Category": "Go", "Target": pkg, "Statements": pct(covered, total), "Covered / total": f"{covered} / {total} statements",
                         "Measured": go_src[0], "Source": f"{go_src[1]}: measured as make cover does (unit + integration)"})
    for ws in WEB_WORKSPACES:
        summary = LOCAL / f"web-coverage/{ws}/coverage-summary.json"
        if web_src and summary.exists():
            t = json.loads(read(summary))["total"]
            rows.append({"Category": "Web (Vitest)", "Target": ws, "Lines": f"{t['lines']['pct']}%", "Statements": f"{t['statements']['pct']}%",
                         "Functions": f"{t['functions']['pct']}%", "Branches": f"{t['branches']['pct']}%",
                         "Covered / total": f"{t['lines']['covered']} / {t['lines']['total']} lines", "Measured": web_src[0],
                         "Source": f"{web_src[1]}: vitest --coverage (v8)"})
    report = LOCAL / "ios-coverage.txt"
    if ios_src and report.exists():
        module = ""
        for line in read(report).splitlines():
            if line.startswith("== "):
                module = line[3:].strip()
            elif line.startswith("TOTAL") and module:
                f = line.split()  # TOTAL regions missed cover functions missed executed lines missed cover [branches missed cover]
                rows.append({"Category": "iOS (hand-written code)", "Target": module, "Lines": f[9], "Functions": f[6], "Branches": f[12] if len(f) > 12 else "",
                             "Covered / total": f"{int(f[7]) - int(f[8])} / {f[7]} lines", "Measured": ios_src[0],
                             "Source": f"{ios_src[1]}: scripts/coverage.sh (without generated code and screens)"})
                module = ""
    rows.extend(e2e_screen_rows())
    rows.extend(mutation_rows())
    return rows


# ------------------------------------------------------------------------- E2E controls and requirements (IR933)

CONTROL_COLUMNS = ["ID", "App", "Screen", "Kind", "Name", "Result", "Evidence", "Assignee", "Notes"]
REQUIREMENT_COLUMNS = ["ID", "Role", "Priority", "Requirement", "Result", "Tests", "Test files", "Evidence", "Assignee", "Notes"]
USED, UNUSED, EXCLUDED, UNTESTED = "Operated", "Not operated", "Excluded", "No test"
APP_LABEL = {"customer": "Customer", "partner": "Partner", "technician": "Technician", "admin": "Admin (HQ)"}
REQ_ROLE = {"C": "Customer", "P": "Partner", "T": "Technician", "A": "Admin (HQ)", "X": "Shared (all apps)"}
REQUIREMENT_ROW = re.compile(r"^\|\s*(FR-([A-Z])\d+)\s*\|\s*([^|]*?)\s*\|[^|]*\|\s*([^|]*?)\s*\|")


# Controls the E2E suite leaves alone on purpose: Excluded with the reason in Notes, unless a spec operates them after all.
EXCLUDED_CONTROLS = {
    "Reset demo data": "resets the demo data: the other tests of the stack would lose theirs",
    "+1 min": "advances the demo clock, which cannot go back: run only with E2E_ADVANCE_CLOCK=1",
    "+1 hour": "advances the demo clock, which cannot go back: run only with E2E_ADVANCE_CLOCK=1",
    "+{n} hours": "advances the demo clock, which cannot go back: run only with E2E_ADVANCE_CLOCK=1",
    "Continue to payment — Demo": "starts a payment: checked by hand in Stripe's test mode (IR827)",
    "Remove permanently": "deletes for good: cannot be undone",
    "Delete account…": "deletes an account: cannot be undone",
    "Resend set-up e-mail": "sends an e-mail",
    "Send reminder": "sends an invoice reminder",
}


def e2e_run() -> dict[str, str] | None:
    meta = CI / "e2e.json"
    return json.loads(read(meta)) if meta.exists() else None


def control_rows() -> list[dict[str, str]]:
    """Each control the E2E run showed, per app and screen, and whether a spec operated it (e2e/fixtures/controls.ts)."""
    report, run = CI / "e2e-coverage/controls.json", e2e_run()
    if not (report.exists() and run):
        return []
    source = f"E2E #{run['number']} {run['headSha'][:8]}"
    rows = [{"App": APP_LABEL.get(c["app"], c["app"]), "Screen": c["screen"], "Kind": c["role"], "Name": c["name"],
             "Result": USED if c["used"] else UNUSED, "Evidence": source, "Assignee": "", "Notes": ""} for c in json.loads(read(report))]
    for r in rows:
        if r["Result"] == UNUSED and r["Name"] in EXCLUDED_CONTROLS:
            r["Result"], r["Notes"] = EXCLUDED, EXCLUDED_CONTROLS[r["Name"]]
    return [{"ID": f"OPS-{i:05d}", **r} for i, r in enumerate(rows, 1)]


def requirement_rows(e2e: list[Case]) -> list[dict[str, str]]:
    """Each functional requirement with the E2E tests whose spec file names it (FR-…), and how they did."""
    specs: dict[str, set[str]] = {}
    for spec in (WEB / "e2e/specs").rglob("*.e2e.ts"):
        text = read(spec)
        named = set(re.findall(r"FR-[A-Z]\d+\b", text))
        for role, first, last in re.findall(r"FR-([A-Z])(\d+)\s*[–-]\s*FR-[A-Z](\d+)\b", text):  # a range, FR-T10–FR-T13
            named |= {f"FR-{role}{n:02d}" for n in range(int(first), int(last) + 1)}
        for fr in named:
            specs.setdefault(fr, set()).add(rel(spec))
    rows = []
    for doc in sorted((ROOT / "docs/01-requirements").glob("*.md")):
        for line in read(doc).splitlines():
            if not (m := REQUIREMENT_ROW.match(line)):
                continue
            fr, role, priority, title = m.groups()
            files = sorted(specs.get(fr, set()))
            tests = [c for c in e2e if c.file in files]
            seen = {c.result.status for c in tests if c.result}
            status = (EXCLUDED if priority in ("—", "-") else UNTESTED if not tests else FAIL if FAIL in seen else PASS if PASS in seen
                      else SKIP if SKIP in seen else NOT_RUN)
            sources = sorted({c.result.source.split(" (skipped in some")[0] for c in tests if c.result})
            rows.append({"ID": fr, "Role": REQ_ROLE.get(role, role), "Priority": priority, "Requirement": title, "Result": status,
                         "Tests": str(len(tests)), "Test files": "\n".join(f.removeprefix("service/web/e2e/specs/") for f in files),
                         "Evidence": ", ".join(sources), "Assignee": "", "Notes": ""})
    return sorted(rows, key=lambda r: (list(REQ_ROLE).index(r["ID"][3]) if r["ID"][3] in REQ_ROLE else 9, int(r["ID"][4:])))


def e2e_extra_coverage(controls: list[dict[str, str]], requirements: list[dict[str, str]]) -> list[dict[str, str]]:
    """The control rows per app and the requirement rows per role of the Coverage sheet."""
    out, run = [], e2e_run()
    for app in APP_LABEL.values():
        rs = [r for r in controls if r["App"] == app and r["Result"] != EXCLUDED]
        if rs and run:
            n = sum(r["Result"] == USED for r in rs)
            out.append({"Category": "E2E (controls)", "Target": app, "Controls": pct(n, len(rs)), "Covered / total": f"{n} / {len(rs)} controls",
                        "Measured": day(run["createdAt"]), "Source": f"E2E #{run['number']} {run['headSha'][:8]}: the shown buttons, links and fields that a test operated (E2E controls page)"})
    for role in REQ_ROLE.values():
        rs = [r for r in requirements if r["Role"] == role and r["Result"] != EXCLUDED]
        if rs:
            n = sum(r["Result"] != UNTESTED for r in rs)
            ok = sum(r["Result"] == PASS for r in rs)
            out.append({"Category": "E2E (requirements)", "Target": role, "Requirements": pct(n, len(rs)), "Covered / total": f"{n} / {len(rs)} requirements ({ok} passed)",
                        "Measured": day(run["createdAt"]) if run else "",
                        "Source": "requirement IDs (FR-…) named by E2E test files. Passed: the test passed in the newest E2E run (E2E requirements page)"})
    return out


def keep_marks(rows: list[dict[str, str]], path: Path, fields: tuple[str, ...], merge: list[Path]) -> None:
    """People's Assignee and Notes stay, and a control someone marked Excluded stays so while no spec operates it."""
    kept: dict[tuple[str, ...], dict[str, str]] = {}
    for p in [path, *merge]:
        if p.exists():
            for r in csv.DictReader(p.open(encoding="utf-8-sig")):
                if all(f in r for f in fields):
                    kept[tuple(r[f] for f in fields)] = r
    for r in rows:
        if old := kept.get(tuple(r[f] for f in fields)):
            r["Assignee"], r["Notes"] = old.get("Assignee", ""), old.get("Notes", "") or r["Notes"]
            if old.get("Result") == EXCLUDED and r["Result"] == UNUSED:
                r["Result"] = EXCLUDED


E2E_SCREENS = re.compile(r"Z E2E screens (\w+): (\d+)/(\d+) \(([\d.]+)%\)(?: not opened: (.*?))?\s*$")


def e2e_screen_rows() -> list[dict[str, str]]:
    """The screens of each app that the E2E run opened (its teardown's lines, e2e/fixtures/screens.ts, IR932)."""
    log, meta = CI / "e2e.log", CI / "e2e.json"
    if not (log.exists() and meta.exists()):
        return []
    run, rows = json.loads(read(meta)), {}
    for line in read(log).splitlines():
        if m := E2E_SCREENS.search(line):
            app, covered, total, percent, missed = m.groups()
            note = f"; screens not opened: {missed}" if missed else ""
            rows[app] = {"Category": "E2E (screens)", "Target": ROLES.get(app, app), "Screens": f"{percent}%",
                         "Covered / total": f"{covered} / {total} screens", "Measured": day(run["createdAt"]),
                         "Source": f"E2E #{run['number']} {run['headSha'][:8]}: opened URLs against each app's page.tsx{note}"}
    return list(rows.values())  # the last lines of the log win (a re-run job)


# ----------------------------------------------------------------------------------------------------------- building

SHEETS = [  # file, sheet (Category), ID prefix, Command, When it runs
    ("01-go-unit.csv", "Go unit", "GOU", "make test-unit (service/api)", "each PR (CI), before a commit"),
    ("02-go-integration.csv", "Go integration", "GOI", "make test-all (service/api)", "each PR (CI), before a commit"),
    ("03-go-cluster.csv", "Go integration (split services)", "GOC", "make test-all (service/api)", "each PR (CI), before a commit"),
    ("04-web-unit.csv", "Web unit", "WEB", "npm test --workspace=<target> (service/web)", "each PR (CI), before a commit"),
    ("05-e2e.csv", "E2E", "E2E", "npm run e2e (service/web)", "each PR, every night 02:00 WIB (e2e.yml), by hand"),
    ("06-ios-unit.csv", "iOS unit", "IOU", "sh service/ios/scripts/check.sh unit", "each PR (CI), before a commit"),
    ("07-ios-ui.csv", "iOS UI", "IUI", "sh service/ios/scripts/check.sh ui <app>App", "every night 03:00 WIB (ios-ui.yml, on days with an iOS change), by hand"),
    ("08-load.csv", "Load test", "LOAD", "start load.yml by hand in Actions, with a scenario", "by hand (on request)"),
    ("09-static.csv", "Static checks", "STC", "sh scripts/check.sh", "each PR (CI), before a commit"),
    *[(file, sheet, prefix, command, when) for sheet, file, prefix, command, when in SECURITY_SHEETS],
    *[(file, sheet, prefix, command, when) for sheet, file, prefix, command, when, *_ in RESULT_SHEETS],
]
DETAIL_COLUMNS = ["ID", "Category", "Target", "Test", "Result", "Run date", "Evidence", "Assignee", "Notes", "File"]
SUMMARY_COLUMNS = ["ID", "Category", "Target", "Result", "Passed", "Failed", "Skipped", "Not run", "Total", "Coverage", "Last run", "Evidence",
                   "Assignee", "Notes", "Command", "When it runs"]
COVERAGE_COLUMNS = ["Category", "Target", "Lines", "Statements", "Functions", "Branches", "Screens", "Controls", "Requirements", "Covered / total", "Measured", "Source"]


def collect() -> dict[str, list[Case]]:
    ev = Evidence()
    go_unit, go_int = go_cases()
    go_cluster = [Case("Go integration (split services)", "Core API (split services + gateway)", c.name, c.file, c.match) for c in go_int]
    web, e2e, (ios_unit, ios_ui), load, static = web_cases(), e2e_cases(), ios_cases(), load_cases(), static_cases()
    security = security_cases()
    apply_go(go_unit, ev, "go-unit.jsonl", "Go tests (unit + integration)")
    apply_go(go_int, ev, "go-integration.jsonl", "Go tests (unit + integration)")
    apply_go(go_cluster, ev, "go-cluster.jsonl", "Go integration tests (split services)")
    apply_web(web, ev)
    apply_e2e(e2e)
    apply_ios_unit(ios_unit, ev)
    apply_ios_ui(ios_ui)
    apply_static(static, ev)
    apply_load(load)
    for sheet in security.values():
        apply_security(sheet, ev)
    return {"Go unit": go_unit, "Go integration": go_int, "Go integration (split services)": go_cluster, "Web unit": web, "E2E": e2e,
            "iOS unit": ios_unit, "iOS UI": ios_ui, "Load test": load, "Static checks": static,
            **security, **result_cases()}


def detail_rows(prefix: str, cases: list[Case]) -> list[dict[str, str]]:
    return [{"ID": f"{prefix}-{i:04d}", "Category": c.kind, "Target": c.target, "Test": c.name,
             "Result": c.result.status if c.result else NOT_RUN, "Run date": c.result.date if c.result else "",
             "Evidence": c.result.source if c.result else "", "Assignee": "", "Notes": "", "File": c.file} for i, c in enumerate(cases, 1)]


def summary_rows(details: dict[str, list[dict[str, str]]], coverage: list[dict[str, str]]) -> list[dict[str, str]]:
    cover = {}
    for c in coverage:
        if c["Category"] == "Go" and c["Target"] == "service/api (all)":
            cover["Go"] = f"Statements {c['Statements']} (service/api)"
        elif c["Category"] == "Web (Vitest)":
            cover[f"Web unit {c['Target']}"] = f"Lines {c['Lines']}, branches {c['Branches']}"
        elif c["Category"] == "E2E (screens)":
            cover[f"E2E {c['Target']}"] = ", ".join(filter(None, [cover.get(f"E2E {c['Target']}"), f"screens {c['Screens']}"]))
        elif c["Category"] in ("E2E (controls)", "E2E (requirements)"):
            what = "Controls" if "controls" in c["Category"] else "Requirements"
            cover[f"E2E {c['Target']}"] = ", ".join(filter(None, [cover.get(f"E2E {c['Target']}"), f"{what.lower()} {c[what]}"]))
        elif c["Category"].startswith("iOS"):
            cover[f"iOS unit {c['Target']}"] = f"Lines {c['Lines']}, functions {c['Functions']}"
    rows = []
    for _, kind, prefix, command, when in SHEETS:
        targets: dict[str, list[dict[str, str]]] = {}
        for r in details[kind]:
            # one row for the static and security checks and for the Go packages (their sheets list each check and test)
            group = "All" if kind.startswith("Security") else {"Static checks": "All", "Go unit": "service/api (all packages)"}.get(kind, r["Target"])
            targets.setdefault(group, []).append(r)
        for i, (target, rs) in enumerate(targets.items(), 1):
            n = {s: sum(r["Result"] == s for r in rs) for s in (PASS, FAIL, SKIP, NOT_RUN)}
            status = FAIL if n[FAIL] else NOT_RUN if n[NOT_RUN] == len(rs) else SKIP if n[SKIP] == len(rs) else PARTIAL if n[NOT_RUN] else PASS
            dates = sorted({r["Run date"] for r in rs if r["Run date"]})
            # the run alone (its findings stand on the kind's own sheet): "DAST #6 e3223bf6: High 0, …" → "DAST #6 e3223bf6"
            sources = sorted({re.split(r" \(skipped in some|: |, \d+ suppressed", r["Evidence"])[0] for r in rs if r["Evidence"]})
            rows.append({"ID": f"{prefix}-{i:02d}" if len(targets) > 1 else prefix, "Category": kind, "Target": target, "Result": status,
                         "Passed": str(n[PASS]), "Failed": str(n[FAIL]), "Skipped": str(n[SKIP]), "Not run": str(n[NOT_RUN]),
                         "Total": str(len(rs)), "Coverage": cover.get("Go" if kind.startswith("Go") else f"{kind} {target}", ""),
                         "Last run": dates[-1] if dates else "", "Evidence": ", ".join(sources), "Assignee": "", "Notes": "",
                         "Command": command, "When it runs": when})
    return rows


def key(r: dict[str, str]) -> tuple[str, str, str]:
    """A summary row by Category and Target; a test by Category, File and Test (IDs move when tests come and go)."""
    if "Test" in r:
        return r.get("Category", ""), r.get("File", ""), r.get("Test", "")
    return r.get("Category", ""), r.get("Target", ""), ""


def kept_columns(paths: list[Path]) -> dict[tuple[str, str, str], dict[str, str]]:
    kept = {}
    for path in paths:
        with path.open(encoding="utf-8-sig", newline="") as f:
            for r in csv.DictReader(f):
                kept[key(r)] = {c: (r.get(c) or "").strip() for c in ("Result", "Run date", "Evidence", "Assignee", "Notes")}
    return kept


def keep(rows: list[dict[str, str]], kept: dict[tuple[str, str, str], dict[str, str]]) -> None:
    """People's Assignee and Notes stay. Where no run at hand says anything of a test, its last known Result stays with its Run date
    and Evidence (one an earlier run gave, or one written by hand); a summary row is counted again from its tests."""
    for r in rows:
        old = kept.get(key(r))
        if not old:
            continue
        r["Assignee"], r["Notes"] = old["Assignee"], old["Notes"]
        if r["Result"] == NOT_RUN and old["Result"] not in ("", NOT_RUN) and "Test" in r:
            r["Result"], r["Run date"], r["Evidence"] = old["Result"], old["Run date"], old["Evidence"]


def render(columns: list[str], rows: list[dict[str, str]]) -> str:
    buf = io.StringIO()
    writer = csv.DictWriter(buf, columns, lineterminator="\n", extrasaction="ignore")
    writer.writeheader()
    writer.writerows(rows)
    return buf.getvalue()


def listed(rows: list[dict[str, str]]) -> list[tuple[str, ...]]:
    """The tests of a sheet; the rows a loop's title made in a run (apply_e2e) count as that loop's one title."""
    loops = {(r["File"], r["Test"]) for r in rows if "${" in r["Test"]}
    def made(r: dict[str, str]) -> str:
        for file, name in loops:
            if file == r["File"] and re.match("^" + ".+".join(re.escape(x) for x in re.split(r"\$\{[^}]*\}", name)) + "$", r["Test"]):
                return name
        return r["Test"]
    return sorted({(r["Category"], r["Target"], made(r), r["File"]) for r in rows})


def cmd_build(args: argparse.Namespace) -> int:
    cases = collect()
    details = {kind: detail_rows(prefix, cases[kind]) for _, kind, prefix, _, _ in SHEETS}
    for kind, rows in details.items():
        keys = [key(r) for r in rows]
        if len(set(keys)) != len(keys):
            print(f"{kind}: two tests have the same file and name: {sorted({k for k in keys if keys.count(k) > 1})[:3]}", file=sys.stderr)
            return 1
    sheets = {OUT / "sheets" / f: details[kind] for f, kind, _, _, _ in SHEETS}
    if args.check:
        def current(p: Path, rows: list[dict[str, str]]) -> bool:  # the sheet's rows, with this build's loop titles
            loops = [r for r in rows if "${" in r["Test"]]
            return p.exists() and listed(list(csv.DictReader(p.open(encoding="utf-8-sig"))) + loops) == listed(rows)
        stale = [rel(p) for p, rows in sheets.items() if not current(p, rows)]
        if stale:
            print("not current: " + ", ".join(stale) + ": run python3 scripts/test_checklist.py build", file=sys.stderr)
        return 1 if stale else 0
    summary_path = OUT / "test-checklist.csv"
    kept = kept_columns([p for p in [summary_path, *sheets] if p.exists()] + [Path(m) for m in args.merge or []])
    for rows in details.values():
        keep(rows, kept)
    coverage = coverage_rows(Evidence())
    measured, cover_path = {r["Category"] for r in coverage}, OUT / "coverage.csv"
    if cover_path.exists():  # a kind no result at hand measured keeps its last figures (and their date and source)
        coverage += [r for r in csv.DictReader(cover_path.open(encoding="utf-8-sig")) if r["Category"] not in measured]
    merge = [Path(m) for m in args.merge or []]
    controls_path, requirements_path = OUT / "sheets/10-e2e-controls.csv", OUT / "sheets/11-e2e-requirements.csv"
    controls = control_rows()
    if not controls and controls_path.exists():  # no run at hand kept its controls: the last list stays
        controls = list(csv.DictReader(controls_path.open(encoding="utf-8-sig")))
    keep_marks(controls, controls_path, ("App", "Screen", "Kind", "Name"), merge)
    requirements = requirement_rows(cases["E2E"])
    keep_marks(requirements, requirements_path, ("ID",), merge)
    extra = e2e_extra_coverage(controls, requirements)  # a kind it cannot measure now (no E2E run at hand) keeps its last rows
    coverage = [r for r in coverage if r["Category"] not in {x["Category"] for x in extra}] + extra
    order = ["Go", "Web (Vitest)", "iOS (hand-written code)", "E2E (screens)", "E2E (controls)", "E2E (requirements)", "Mutation tests"]
    coverage.sort(key=lambda r: order.index(r["Category"]) if r["Category"] in order else len(order))
    alerts_path = OUT / "sheets/22-security-dast-alerts.csv"
    alerts = dast_alert_rows()
    if not alerts and alerts_path.exists():  # no DAST run at hand: the last list stays
        alerts = list(csv.DictReader(alerts_path.open(encoding="utf-8-sig")))
    keep_marks(alerts, alerts_path, ("Target", "Risk", "Alert"), merge)
    summary = summary_rows(details, coverage)
    keep(summary, kept)
    files = {summary_path: (SUMMARY_COLUMNS, summary), OUT / "coverage.csv": (COVERAGE_COLUMNS, coverage),
             **{p: (DETAIL_COLUMNS, rows) for p, rows in sheets.items()},
             controls_path: (CONTROL_COLUMNS, controls), requirements_path: (REQUIREMENT_COLUMNS, requirements),
             alerts_path: (DAST_COLUMNS, alerts)}
    for path, (columns, rows) in files.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("﻿" + render(columns, rows), encoding="utf-8")  # the BOM lets Excel read the Japanese as UTF-8
    for r in summary:
        print(f"{r['Category']:<14} {r['Target']:<26} {r['Result']:<4} {r['Passed']:>5} / {r['Total']:<5} Failed {r['Failed']} {r['Coverage']}")
    print(f"wrote {rel(OUT)}: test-checklist.csv, coverage.csv ({len(coverage)} rows), sheets/ ({len(SHEETS) + 3} files)")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="command")
    run = sub.add_parser("run", help="run the local suites with results and coverage")
    run.add_argument("--only", nargs="+", choices=["go", "web", "ios", "security"])
    fetch = sub.add_parser("fetch", help="read CI's results with gh")
    fetch.add_argument("--e2e-run", type=int, help="the E2E results of this run instead of the latest nightly one")
    fetch.add_argument("--dast-run", type=int, help="the ZAP reports of this DAST run instead of the latest one")
    build = sub.add_parser("build", help="write the CSVs (the default)")
    build.add_argument("--merge", nargs="+", help="CSVs exported from the shared Sheet")
    build.add_argument("--check", action="store_true", help="exit 1 when the lists of tests are not current")
    args = parser.parse_args(sys.argv[1:] if sys.argv[1:2] and sys.argv[1] in ("run", "fetch", "build", "-h", "--help")
                             else ["build", *sys.argv[1:]])
    return {"run": cmd_run, "fetch": cmd_fetch, "build": cmd_build}[args.command](args)


if __name__ == "__main__":
    sys.exit(main())
