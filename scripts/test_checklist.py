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
  python3 scripts/test_checklist.py build --merge a.csv b.csv   also takes 担当者 and 備考 (and a hand-written 結果 and
                                             実施日 where no run says anything) from CSVs exported from the shared Sheet
  python3 scripts/test_checklist.py build --check   exits 1 when the lists of tests in the CSVs are not current

A test is 実施済み when a run says it passed: a local run of this working tree, else a CI run whose commit holds the
test (a passing job means that every test of its commit passed). A test that no run reached is 未実施. The E2E coverage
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

PASS, FAIL, SKIP, NOT_RUN, PARTIAL = "実施済み", "不合格", "スキップ", "未実施", "一部実施"
WEB_WORKSPACES = ["shared", "admin", "customer", "partner", "technician", "portal"]
ROLES = {"admin": "管理者 (HQ)", "customer": "顧客", "partner": "施工会社", "technician": "技術者",
         "shared": "共通 (全アプリ)", "scenarios": "業務シナリオ"}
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
    found["govulncheck"] = {"ok": code == 0, "detail": "既知の脆弱性に届くコードなし" if code == 0 else
                            f"{len(ids)} 件 ({', '.join(ids)})" if ids else f"終了コード {code} (govulncheck.txt)"}
    for name, extra in (("npm-audit-prod", ["--omit=dev"]), ("npm-audit-all", [])):
        out = dest / f"{name}.json"
        sh(["npm", "audit", "--json", *extra], WEB, out=out)
        counts = json.loads(read(out)).get("metadata", {}).get("vulnerabilities", {})
        total = sum(v for k, v in counts.items() if k != "total" and isinstance(v, int))
        found[name] = {"ok": total == 0, "detail": "脆弱性 0 件" if total == 0 else
                       "・".join(f"{k} {v}" for k, v in counts.items() if k != "total" and v)}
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
    fetch_load()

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
    kind: str           # 区分 (the sheet)
    target: str         # 対象
    name: str           # テスト名
    file: str           # ファイル (repository path)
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
                integration.append(Case("Go 結合", "Core API (単一サーバー)", name, rel(f), f"{pkg} {name}"))
            else:
                unit.append(Case("Go ユニット", pkg.removeprefix(MODULE + "/"), name, rel(f), f"{pkg} {name}"))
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
            cases.append(Case("Web ユニット", ws, shown, rel(Path(file)), name))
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
                unit.append(Case("iOS ユニット", target.name.removesuffix("Tests"), f"{display} ({sig})" if display else sig,
                                 rel(f), f"{target.name} {sig}"))
    for app in ("Customer", "Technician"):
        f = IOS / f"{app}UITests/{app}UITests.swift"
        text = read(f)
        for m in re.finditer(r"func (test\w+)\(", text):
            body = text[m.end():].split("\n    func ", 1)[0]
            ui.append(Case("iOS UI", f"{app} アプリ", f"{words(m.group(1))} ({m.group(1)})", rel(f), m.group(1), "XCTSkip" in body))
    return unit, ui


def load_cases() -> list[Case]:
    text = read(ROOT / ".github/workflows/load.yml")
    described = dict(re.findall(r"([a-z-]+) \(([^)]*)\)", re.search(r'description: "(API:[^"]*)"', text).group(1)))
    options = [o.strip() for o in re.search(r"options: \[([^\]]*)\]", text).group(1).split(",")]

    def target(n: str) -> str:
        return "IoT 経路" if n.startswith("iot") else "Web アプリ" if n in ("web-smoke", "web", "spike", "soak") else "Core API"
    return [Case("負荷テスト", target(n), f"{n}: {described.get(n, '')}", ".github/workflows/load.yml", n) for n in options]


GO_LINT = "Go lint (gofmt, vet, golangci-lint, generated files, Swagger)"
OTHER_LINT = "Python, shell, workflows and Dockerfiles"
STATIC = [  # (対象, the check, the CI job that runs it, the command)
    ("Go", "gofmt (書式)", GO_LINT, "gofmt -l . (service/api)"),
    ("Go", "go vet", GO_LINT, "go vet ./... (service/api)"),
    ("Go", "golangci-lint (0 件)", GO_LINT, "make lint (service/api)"),
    ("Go・Web・iOS", "生成物が最新 (オペレーションカタログ・ルート・契約・Swagger)", GO_LINT, "sh scripts/check.sh の最初の手順"),
    *[("Web", f"ESLint {ws} (警告 0)", f"Web lint ({ws})", f"npm run lint --workspace={ws} (service/web)") for ws in WEB_WORKSPACES],
    ("Web", "ESLint e2e・load・codegen (警告 0)", "Web lint (e2e)", "npx eslint --max-warnings=0 -c e2e/eslint.config.mjs e2e ほか"),
    ("Web", "TypeScript 型チェック (全ワークスペース)", "Web typecheck", "npm run typecheck (service/web)"),
    ("Web", "knip (使われていないファイル・export・依存)", "Web dead code (knip)", "npm run knip (service/web)"),
    ("iOS", "Swift 生成コードが最新 (gen:swift --check)", "Web typecheck", "npm run gen:swift -- --check (service/web)"),
    ("iOS", "SwiftLint --strict", "iOS: lint", "sh service/ios/scripts/check.sh lint"),
    ("iOS", "swift format lint --strict", "iOS: lint", "sh service/ios/scripts/check.sh lint"),
    ("docs", "validate_documents.py (--tsc で契約の型チェック)", "Design document validators",
     "python3 docs/tools/validate_documents.py --tsc service/web/node_modules/typescript/lib/tsc.js"),
    ("docs", "check_review_regressions.py", "Design document validators", "python3 docs/tools/check_review_regressions.py"),
    ("Python", "ruff", OTHER_LINT, "ruff check ."),
    ("シェル", "shellcheck", OTHER_LINT, "shellcheck (全 .sh)"),
    ("ワークフロー", "actionlint", OTHER_LINT, "actionlint -config-file .github/actionlint.yaml"),
    ("ワークフロー", "zizmor (ワークフローのセキュリティ)", OTHER_LINT, "zizmor --offline .github/workflows"),
    ("Dockerfile", "hadolint", OTHER_LINT, "hadolint (全 Dockerfile)"),
    ("インフラ", "mosquitto passwd スクリプト", OTHER_LINT, "sh docker/mosquitto/passwd.test.sh"),
    ("インフラ", "テスト環境の realm (unittest)", OTHER_LINT, "python3 -m unittest deploy/test/test_realm.py"),
    ("インフラ", "負荷テストの realm (unittest)", OTHER_LINT, "python3 -m unittest deploy/load/test_realm.py"),
    ("インフラ", "IoT 負荷の合否判定 (unittest)", OTHER_LINT, "python3 -m unittest deploy/load/test_iot_check.py"),
    ("インフラ", "サインインテーマの言語 (unittest)", OTHER_LINT, "python3 -m unittest docker/keycloak/test_themes.py"),
    ("インフラ", "keep-prs-current (unittest)", OTHER_LINT, "python3 .github/scripts/test_keep_prs_current.py"),
]


def static_cases() -> list[Case]:
    return [Case("静的チェック", target, check, command, job) for target, check, job, command in STATIC]


CODEQL_LANGUAGES = {"actions": "GitHub Actions", "c-cpp": "C/C++ (ファームウェア)", "go": "Go", "javascript-typescript": "JavaScript/TypeScript",
                    "python": "Python", "swift": "Swift"}
DEPENDABOT = {"npm": ("npm (service/web)", "service/web/package-lock.json"), "go": ("Go モジュール (service/api)", "service/api/go.mod"),
              "actions": ("GitHub Actions", ".github/workflows")}
# one sheet per security tool (IR936): (sheet, file, ID prefix, 実行コマンド, 実行タイミング), then its checks
DAST_TARGETS = [  # (the report's name in deploy/dast/plan.py, 対象, how it is scanned)
    ("customer", "顧客アプリ", "サインインして巡回・能動検査"), ("partner", "施工会社アプリ", "サインインして巡回・能動検査"),
    ("technician", "技術者アプリ", "サインインして巡回・能動検査"), ("admin", "管理者 (HQ) アプリ", "サインインして巡回・能動検査"),
    ("portal", "ポータル (API の説明)", "巡回・能動検査"), ("identity", "サインイン画面 (Keycloak)", "巡回・受動検査のみ"),
]
SECURITY_SHEETS = [
    ("セキュリティ CodeQL", "12-security-codeql.csv", "CQL", "GitHub のコードスキャン (CodeQL 既定の設定)", "push と PR ごと (GitHub)"),
    ("セキュリティ gosec", "13-security-gosec.csv", "GOSEC", "make lint (service/api、golangci-lint の一部)", "PR ごと (CI)・コミット前"),
    ("セキュリティ ESLint security", "14-security-eslint.csv", "ESEC", "npm run lint (service/web、eslint.base.mjs)", "PR ごと (CI)・コミット前"),
    ("セキュリティ zizmor", "15-security-zizmor.csv", "ZIZ", "zizmor --offline .github/workflows", "PR ごと (CI)・コミット前"),
    ("セキュリティ hadolint", "16-security-hadolint.csv", "HADO", "hadolint (全 Dockerfile)", "PR ごと (CI)・コミット前"),
    ("セキュリティ Dependabot", "17-security-dependabot.csv", "DEPB", "python3 scripts/test_checklist.py fetch", "アラートは随時 (GitHub)"),
    ("セキュリティ govulncheck", "18-security-govulncheck.csv", "GOVC", "python3 scripts/test_checklist.py run --only security",
     "チェックシート更新時"),
    ("セキュリティ npm audit", "19-security-npm-audit.csv", "NPMA", "python3 scripts/test_checklist.py run --only security",
     "チェックシート更新時"),
    ("セキュリティ secret scanning", "20-security-secrets.csv", "SECR", "python3 scripts/test_checklist.py fetch", "push ごと (GitHub)"),
    ("セキュリティ DAST (OWASP ZAP)", "21-security-dast.csv", "DAST", "Actions の dast.yml を手動起動", "毎週月曜 03:00 WIB (dast.yml)・手動"),
]
SECURITY_CHECKS = [  # (sheet, 対象, テスト名, ファイル: where it runs, match: what the result is read from)
    *[("セキュリティ CodeQL", label, "main の未解決アラート 0 件", f"CodeQL {lang}", f"codeql:{lang}")
      for lang, label in CODEQL_LANGUAGES.items()],
    ("セキュリティ gosec", "Go (service/api)", "gosec の指摘 0 件", "service/api/.golangci.yml", f"ci:{GO_LINT}"),
    *[("セキュリティ ESLint security", f"Web {ws}", "eslint-plugin-security の指摘 0 件", f"service/web/{ws}", f"ci:Web lint ({ws})")
      for ws in [*WEB_WORKSPACES, "e2e"]],
    ("セキュリティ zizmor", "ワークフロー (.github/workflows)", "zizmor の指摘 0 件", ".github/workflows", f"ci:{OTHER_LINT}"),
    ("セキュリティ hadolint", "Dockerfile (全部)", "hadolint の指摘 0 件", "Dockerfile", f"ci:{OTHER_LINT}"),
    *[("セキュリティ Dependabot", label, "未解決アラート 0 件", manifest, f"dependabot:{eco}") for eco, (label, manifest) in DEPENDABOT.items()],
    ("セキュリティ govulncheck", "Go モジュール (service/api)", "既知の脆弱性に届くコード 0 件 (依存と標準ライブラリ)", "service/api/go.mod",
     "local:govulncheck"),
    ("セキュリティ npm audit", "npm (service/web) 出荷する依存", "脆弱性 0 件 (npm audit --omit=dev)", "service/web/package-lock.json",
     "local:npm-audit-prod"),
    ("セキュリティ npm audit", "npm (service/web) 開発用を含む全依存", "脆弱性 0 件 (npm audit)", "service/web/package-lock.json",
     "local:npm-audit-all"),
    ("セキュリティ secret scanning", "リポジトリ", "未解決アラート 0 件", "GitHub の secret scanning", "secrets"),
    ("セキュリティ secret scanning", "リポジトリ", "プッシュ保護が有効 (秘密情報を含む push を拒否する)", "GitHub の push protection",
     "push-protection"),
    *[("セキュリティ DAST (OWASP ZAP)", label, f"リスク High・Medium のアラート 0 件 ({how})", f"deploy/dast/plan.py {name}", f"dast:{name}")
      for name, label, how in DAST_TARGETS],
]


def items_of(folder: Path) -> dict[str, object]:
    path = folder / security_items.ITEMS
    return json.loads(read(path)) if path.exists() else {}


DEPENDABOT_ITEMS = {"npm": "npm (service/web)", "go": "Go モジュール (service/api)", "actions": "GitHub Actions"}


def security_item_rows() -> list[tuple[str, str, str, str, str]]:
    """One row per thing each tool checks (IR943): (sheet, 対象, テスト名, ファイル, match)."""
    local, remote, rows = items_of(LOCAL), items_of(CI), []
    for lang, label in CODEQL_LANGUAGES.items():
        for rule, text, severity in remote.get("codeql", {}).get(lang, {}).get("rules", []):
            rows.append(("セキュリティ CodeQL", label, f"{rule}: {text}" + (f" (深刻度 {severity})" if severity else ""), f"CodeQL {lang}",
                         f"codeql-rule:{lang}:{rule}"))
    if local:
        rows += [("セキュリティ gosec", "Go (service/api)", f"{rule}: {text}", "service/api/.golangci.yml", f"rule:{GO_LINT}|gosec:{rule}")
                 for rule, text in local["gosec"]["rules"]]
        rows += [("セキュリティ ESLint security", "Web (全ワークスペース)", f"{rule}: {text}" if text else rule, "service/web/eslint.base.mjs",
                  f"rule:Web lint|eslint:{rule}") for rule, text in local["eslint"]["rules"]]
        rows += [("セキュリティ zizmor", "ワークフロー (.github/workflows)", f"{audit}: {text}", ".github/workflows",
                  f"rule:{OTHER_LINT}|zizmor:{audit}" if offline else "online-only:") for audit, text, offline in local["zizmor"]["audits"]]
        rows += [("セキュリティ hadolint", "Dockerfile (全部)", f"{rule}: {text}", "Dockerfile", f"rule:{OTHER_LINT}|hadolint:{rule}")
                 for rule, text in local["hadolint"]["rules"]]
        direct = {"npm": [(n, f"{n}@{v}") for n, v, _ in local["npm"]],
                  "go": [(p, f"{p}@{v}" + (" (間接)" if ind else "")) for p, v, ind in local["go"]["modules"]],
                  "actions": [(a, a) for a in local["actions"]]}
        for eco, label in DEPENDABOT_ITEMS.items():
            rows += [("セキュリティ Dependabot", label, f"{shown}: 未解決アラート 0 件", DEPENDABOT[eco][1], f"depb:{eco}:{name}")
                     for name, shown in direct[eco]]
            if eco == "npm":
                rows.append(("セキュリティ Dependabot", label, "上記以外 (間接依存): 未解決アラート 0 件", DEPENDABOT[eco][1], "depb-other:npm"))
        rows.append(("セキュリティ govulncheck", "Go 標準ライブラリ", f"Go {local['go']['go']}: 呼んでいる関数に既知の脆弱性なし",
                     "service/api/go.mod", "govuln:stdlib"))
        rows += [("セキュリティ govulncheck", "間接依存" if ind else "直接依存", f"{p}@{v}: 呼んでいる関数に既知の脆弱性なし",
                  "service/api/go.mod", f"govuln:{p}") for p, v, ind in local["go"]["modules"]]
        rows += [("セキュリティ npm audit", "出荷する依存" if kind == "prod" else "開発用の依存", f"{name}@{v}: 既知の脆弱性なし",
                  "service/web/package-lock.json", f"npm:{name}") for name, v, kind in local["npm"]]
        rows.append(("セキュリティ npm audit", "間接依存", "上記以外のパッケージ (間接依存): 既知の脆弱性なし",
                     "service/web/package-lock.json", "npm-other:"))
    for rule, name, kind in security_items.zap_rules(CI / "dast"):
        rows.append(("セキュリティ DAST (OWASP ZAP)", f"{kind}検査のルール", f"{rule}: {name}", f"ZAP {kind}", f"zap:{rule}"))
    return rows


def security_cases() -> dict[str, list[Case]]:
    sheets: dict[str, list[Case]] = {sheet: [] for sheet, *_ in SECURITY_SHEETS}
    items = security_item_rows()
    with_items = {sheet for sheet, *_ in items}
    for sheet, target, name, where, match in SECURITY_CHECKS:
        # a tool's items replace its one-line check; secret scanning has none, and DAST keeps its per-target checks
        if sheet not in with_items or sheet in ("セキュリティ secret scanning", "セキュリティ DAST (OWASP ZAP)"):
            sheets[sheet].append(Case(sheet, target, name, where, match))
    for sheet, target, name, where, match in items:
        sheets[sheet].append(Case(sheet, target, name, where, match))
    checks = {(sheet, target, name) for sheet, target, name, *_ in SECURITY_CHECKS}
    for sheet, file, *_ in SECURITY_SHEETS:  # no items at hand for a tool that had them: its last list stays
        path = OUT / "sheets" / file
        if sheet in with_items or not path.exists():
            continue
        old = [Case(sheet, r["対象"], r["テスト名"], r["ファイル"], "kept:") for r in csv.DictReader(path.open(encoding="utf-8-sig"))
               if (sheet, r["対象"], r["テスト名"]) not in checks]
        if old:
            keep_checks = sheet in ("セキュリティ secret scanning", "セキュリティ DAST (OWASP ZAP)")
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
        tree = f"{m['branch']} {m['head']}" + (" + 未コミットの変更" if m["dirty"] else "")
        return day(m["time"]), f"ローカル実行 ({tree})"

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
            note = " (一部のアプリではスキップ)" if status == PASS and "-" in seen else ""
            c.result = Result(status, day(run["createdAt"]), f"E2E #{run['number']} {run['headSha'][:8]}{note}")


LOAD_KINDS = {"read": "読み取り", "write": "書き込み", "page": "ページ", "signin": "サインイン", "command": "コマンド"}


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
            shown.append(f"エラー {metrics['ac_errors']['values']['rate']:.2%}")
        if (folder / "iotload.json").exists():
            probes = json.loads(read(folder / "iotload.json"))["probes"]
            shown.append(f"計測値の保存まで p95 {probes['p95Ms']:.0f} ms")
            if probes["lost"]:
                shown.append(f"保存されなかった計測値 {probes['lost']} / {probes['sent']}")
        broken = [f"{name} {limit}" for name, m in metrics.items() for limit, t in m.get("thresholds", {}).items() if not t["ok"]]
        if broken:
            shown.append("基準を超過: " + ", ".join(broken))
        c.result = Result(PASS if run["conclusion"] == "success" else FAIL, day(run["createdAt"]),
                          f"負荷 #{run['number']} {run['headSha'][:8]} ({'ラボサーバー' if run['lab'] else 'GitHub のサーバー'}で測定): " + "・".join(shown))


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
    src = (day(run["createdAt"]), f"iOS UI 夜間 #{run['number']} {run['headSha'][:8]}")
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
# ZAP alerts of the sign-in server accepted after review (IR940): alert → (what each of its addresses holds, why). They stay
# on the alerts sheet as 受容 with the reason, and do not fail the target's check. The same alert on another page does.
THIRD_PARTY = ("/3p-cookies/", "3p-cookies/step1.html と step2.html は Keycloak 自身が他サイトの iframe で読み込む確認用ページで、操作できるものがない。"
                               "他のページは frame-ancestors 'self'")
DAST_ACCEPTED: dict[str, tuple[str, str]] = {
    "Absence of Anti-CSRF Tokens": ("/realms/", "Keycloak のサインインフォーム。送信先 URL の session_code / execution / tab_id と AUTH_SESSION_ID Cookie で"
                                                "その画面を出したブラウザーに限られる (Keycloak の設計)"),
    "Missing Anti-clickjacking Header": THIRD_PARTY,
    "CSP: Failure to Define Directive with No Fallback": THIRD_PARTY,
}


def dast_accepted(alert: dict[str, str]) -> str | None:
    """Why this alert (a row of dast_alerts) is accepted, or None."""
    part, why = DAST_ACCEPTED.get(alert["アラート"], ("", ""))
    return why if part and alert["name"] == "identity" and all(part in u for u in alert["addresses"].split("\n")) else None


DAST_COLUMNS = ["ID", "対象", "リスク", "アラート", "CWE", "件数", "例の URL", "結果", "根拠", "担当者", "備考"]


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
                rows.append({"対象": label, "name": name, "リスク": risk, "アラート": a.get("name", a.get("alert", "")),
                             "pluginid": str(a.get("pluginid", "")),
                             "CWE": f"CWE-{a['cweid']}" if a.get("cweid", "-1") not in ("-1", "0", "") else "",
                             "件数": str(a.get("count", len(instances))), "例の URL": instances[0]["uri"] if instances else "",
                             "addresses": "\n".join(i["uri"] for i in instances)})
    order = {r: i for i, r in enumerate(DAST_RISKS)}
    rows.sort(key=lambda r: (order.get(r["リスク"], len(order)), r["対象"], r["アラート"]))
    return rows


def dast_alert_rows() -> list[dict[str, str]]:
    run = json.loads(read(CI / "dast.json")) if (CI / "dast.json").exists() else None
    rows = dast_alerts()
    for i, r in enumerate(rows, 1):
        r["ID"] = f"ZAP-{i:04d}"
        why = dast_accepted(r)
        r["結果"] = "受容" if why else "要対応" if r["リスク"] in ("High", "Medium") else "確認"
        r["根拠"] = f"DAST #{run['number']} {run['headSha'][:8]}" if run else ""
        r["担当者"], r["備考"] = "", why or ""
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
        return Result(PASS, date, source + (f"・抑止 {n} 箇所 (理由付き)" if n else ""))
    if kind == "online-only":
        return Result(SKIP, *(ev.ci_source()[0], "CI は --offline で実行 (この監査はネットワークが要る)")) if ev.ci else None
    if kind == "codeql-rule":
        lang, _, rule = what.partition(":")
        data = remote.get("codeql", {}).get(lang, {})
        counts = data.get("alerts", {}).get(rule, {})
        n = counts.get("open", 0)
        extra = "".join(f"・{label} {counts[state]}" for state, label in (("dismissed", "却下"), ("fixed", "修正済み")) if counts.get(state))
        return Result(PASS if n == 0 else FAIL, day(data["analysed"]) if data.get("analysed") else "", f"GitHub API: 未解決 {n} 件{extra}")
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
        return Result(PASS if n == 0 else FAIL, date, f"GitHub API: 未解決 {n} 件")
    if kind == "govuln":
        if not src or "govulncheck" not in items:
            return None
        hit = items["govulncheck"].get(what, {"called": [], "imported": []})
        note = f"・呼ばない関数のみ {', '.join(hit['imported'])}" if hit["imported"] else ""
        return Result(FAIL if hit["called"] else PASS, src[0],
                      f"{src[1]}: " + (f"呼んでいる {', '.join(hit['called'])}" if hit["called"] else "該当なし") + note)
    if kind in ("npm", "npm-other"):
        audit = LOCAL / "npm-audit-all.json"
        if not src or not audit.exists():
            return None
        vulns = json.loads(read(audit)).get("vulnerabilities", {})
        if kind == "npm":
            v = vulns.get(what)
            return Result(FAIL if v else PASS, src[0], f"{src[1]}: " + (f"{v['severity']}" if v else "該当なし"))
        direct = {x[0] for x in items.get("npm", [])}
        other = sorted(k for k in vulns if k not in direct)
        return Result(FAIL if other else PASS, src[0], f"{src[1]}: " + (", ".join(other) if other else "該当なし"))
    run, alerts = dast
    if not run:
        return None
    hits = [a for a in alerts if a.get("pluginid") == what]
    open_hits = [a for a in hits if a["リスク"] in ("High", "Medium") and not dast_accepted(a)]
    # one rule raises several alerts (the CSP checks): each target and risk once
    shown = "・".join(dict.fromkeys(
        f"{a['対象']} {a['リスク']}" + (" 受容" if dast_accepted(a) else "") for a in hits))
    return Result(FAIL if open_hits else PASS, day(run["createdAt"]),
                  f"DAST #{run['number']} {run['headSha'][:8]}: " + (shown or "検出なし"))


def apply_security(cases: list[Case], ev: Evidence) -> None:
    remote = json.loads(read(CI / "security.json")) if (CI / "security.json").exists() else None
    local_path = LOCAL / "security.json"
    local = json.loads(read(local_path)) if local_path.exists() else {}
    src = ev.local_source("security")
    dast_run = json.loads(read(CI / "dast.json")) if (CI / "dast.json").exists() else None
    alerts = dast_alerts()
    dast = {name: {k: sum(a["name"] == name and a["リスク"] == k for a in alerts) for k in DAST_RISKS} for name, *_ in DAST_TARGETS
            if (CI / "dast" / f"{name}.json").exists()}
    open_alerts = {name: sum(a["name"] == name and a["リスク"] in ("High", "Medium") and not dast_accepted(a) for a in alerts)
                   for name in dast}
    items, remote_items = items_of(LOCAL), items_of(CI)
    for c in cases:
        kind, _, what = c.match.partition(":")
        if kind in ("rule", "online-only", "codeql-rule", "depb", "depb-other", "govuln", "npm", "npm-other", "zap"):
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
                                  f"DAST #{dast_run['number']} {dast_run['headSha'][:8]}: " + "・".join(f"{k} {v}" for k, v in n.items())
                                  + (f" (High/Medium のうち受容 {accepted})" if accepted else ""))
        elif kind == "local" and src and what in local:
            c.result = Result(PASS if local[what]["ok"] else FAIL, src[0], f"{src[1]}: {local[what]['detail']}")
        elif remote:
            when = day(remote["time"])
            if kind == "codeql" and what in remote["codeql"]:
                n = remote["codeql"][what]["open"]
                c.result = Result(PASS if n == 0 else FAIL, when, f"GitHub API: 未解決 {n} 件 (最終解析 {day(remote['codeql'][what]['analysed'])})"
                                  if remote["codeql"][what]["analysed"] else f"GitHub API: 未解決 {n} 件")
            elif kind == "dependabot":
                n = remote["dependabot"].get(what, 0)
                c.result = Result(PASS if n == 0 else FAIL, when, f"GitHub API: 未解決 {n} 件")
            elif kind == "secrets":
                n = remote["scanning_open"]
                c.result = Result(PASS if n == 0 else FAIL, when, f"GitHub API: 未解決 {n} 件")
            elif kind == "push-protection":
                c.result = Result(PASS if remote["push_protection"] else FAIL, when, "GitHub API: " + ("有効" if remote["push_protection"] else "無効"))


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
    return [("service/api 全体", sum(r[1] for r in rows), sum(r[2] for r in rows)), *rows]


def pct(covered: int, total: int) -> str:
    return f"{100 * covered / total:.1f}%" if total else "-"


def coverage_rows(ev: Evidence) -> list[dict[str, str]]:
    rows = []
    go_src, web_src, ios_src = ev.local_source("go"), ev.local_source("web"), ev.local_source("ios")
    profile = LOCAL / "go-coverage.out"
    if go_src and profile.exists():
        for pkg, covered, total in go_coverage(profile):
            rows.append({"区分": "Go", "対象": pkg, "文": pct(covered, total), "カバー数 / 全体": f"{covered} / {total} 文",
                         "計測日": go_src[0], "計測元": f"{go_src[1]}: make cover と同じ計測 (ユニット + 結合)"})
    for ws in WEB_WORKSPACES:
        summary = LOCAL / f"web-coverage/{ws}/coverage-summary.json"
        if web_src and summary.exists():
            t = json.loads(read(summary))["total"]
            rows.append({"区分": "Web (Vitest)", "対象": ws, "行": f"{t['lines']['pct']}%", "文": f"{t['statements']['pct']}%",
                         "関数": f"{t['functions']['pct']}%", "分岐": f"{t['branches']['pct']}%",
                         "カバー数 / 全体": f"{t['lines']['covered']} / {t['lines']['total']} 行", "計測日": web_src[0],
                         "計測元": f"{web_src[1]}: vitest --coverage (v8)"})
    report = LOCAL / "ios-coverage.txt"
    if ios_src and report.exists():
        module = ""
        for line in read(report).splitlines():
            if line.startswith("== "):
                module = line[3:].strip()
            elif line.startswith("TOTAL") and module:
                f = line.split()  # TOTAL regions missed cover functions missed executed lines missed cover [branches missed cover]
                rows.append({"区分": "iOS (手書きコード)", "対象": module, "行": f[9], "関数": f[6], "分岐": f[12] if len(f) > 12 else "",
                             "カバー数 / 全体": f"{int(f[7]) - int(f[8])} / {f[7]} 行", "計測日": ios_src[0],
                             "計測元": f"{ios_src[1]}: scripts/coverage.sh (生成コード・画面は除く)"})
                module = ""
    rows.extend(e2e_screen_rows())
    return rows


# ------------------------------------------------------------------------- E2E controls and requirements (IR933)

CONTROL_COLUMNS = ["ID", "アプリ", "画面", "種類", "名前", "結果", "根拠", "担当者", "備考"]
REQUIREMENT_COLUMNS = ["ID", "ロール", "優先度", "要件", "結果", "テスト件数", "テストのファイル", "根拠", "担当者", "備考"]
USED, UNUSED, EXCLUDED, UNTESTED = "操作済み", "未操作", "対象外", "テストなし"
APP_LABEL = {"customer": "顧客", "partner": "施工会社", "technician": "技術者", "admin": "管理者 (HQ)"}
REQ_ROLE = {"C": "顧客", "P": "施工会社", "T": "技術者", "A": "管理者 (HQ)", "X": "共通 (全アプリ)"}
REQUIREMENT_ROW = re.compile(r"^\|\s*(FR-([A-Z])\d+)\s*\|\s*([^|]*?)\s*\|[^|]*\|\s*([^|]*?)\s*\|")


# Controls the E2E suite leaves alone on purpose: 対象外 with the reason in 備考, unless a spec operates them after all.
EXCLUDED_CONTROLS = {
    "Reset demo data": "デモデータを初期状態に戻す: 同じスタックの他のテストのデータが消える",
    "+1 min": "デモの時計を進める: 時計は戻せないので、E2E_ADVANCE_CLOCK=1 のときだけ動かす",
    "+1 hour": "デモの時計を進める: 時計は戻せないので、E2E_ADVANCE_CLOCK=1 のときだけ動かす",
    "+{n} hours": "デモの時計を進める: 時計は戻せないので、E2E_ADVANCE_CLOCK=1 のときだけ動かす",
    "Continue to payment — Demo": "支払いを始める: Stripe のテストモードで手動確認 (IR827)",
    "Remove permanently": "完全に消す: 取り消せない",
    "Delete account…": "アカウントを消す: 取り消せない",
    "Resend set-up e-mail": "メールを送る",
    "Send reminder": "請求の督促を送る",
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
    rows = [{"アプリ": APP_LABEL.get(c["app"], c["app"]), "画面": c["screen"], "種類": c["role"], "名前": c["name"],
             "結果": USED if c["used"] else UNUSED, "根拠": source, "担当者": "", "備考": ""} for c in json.loads(read(report))]
    for r in rows:
        if r["結果"] == UNUSED and r["名前"] in EXCLUDED_CONTROLS:
            r["結果"], r["備考"] = EXCLUDED, EXCLUDED_CONTROLS[r["名前"]]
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
            sources = sorted({c.result.source.split(" (一部")[0] for c in tests if c.result})
            rows.append({"ID": fr, "ロール": REQ_ROLE.get(role, role), "優先度": priority, "要件": title, "結果": status,
                         "テスト件数": str(len(tests)), "テストのファイル": "\n".join(f.removeprefix("service/web/e2e/specs/") for f in files),
                         "根拠": "・".join(sources), "担当者": "", "備考": ""})
    return sorted(rows, key=lambda r: (list(REQ_ROLE).index(r["ID"][3]) if r["ID"][3] in REQ_ROLE else 9, int(r["ID"][4:])))


def e2e_extra_coverage(controls: list[dict[str, str]], requirements: list[dict[str, str]]) -> list[dict[str, str]]:
    """The 操作 rows per app and the 要件 rows per role of the カバレッジ sheet."""
    out, run = [], e2e_run()
    for app in APP_LABEL.values():
        rs = [r for r in controls if r["アプリ"] == app and r["結果"] != EXCLUDED]
        if rs and run:
            n = sum(r["結果"] == USED for r in rs)
            out.append({"区分": "E2E (操作)", "対象": app, "操作": pct(n, len(rs)), "カバー数 / 全体": f"{n} / {len(rs)} 操作",
                        "計測日": day(run["createdAt"]), "計測元": f"E2E #{run['number']} {run['headSha'][:8]}: 表示されたボタン・リンク・入力欄のうち、テストが操作したもの (E2E 操作のページ)"})
    for role in REQ_ROLE.values():
        rs = [r for r in requirements if r["ロール"] == role and r["結果"] != EXCLUDED]
        if rs:
            n = sum(r["結果"] != UNTESTED for r in rs)
            ok = sum(r["結果"] == PASS for r in rs)
            out.append({"区分": "E2E (要件)", "対象": role, "要件": pct(n, len(rs)), "カバー数 / 全体": f"{n} / {len(rs)} 要件 (合格 {ok})",
                        "計測日": day(run["createdAt"]) if run else "",
                        "計測元": "E2E のテストファイルが名指しする要件 ID (FR-…)。合格はそのテストが最新の E2E で合格したもの (E2E 要件のページ)"})
    return out


def keep_marks(rows: list[dict[str, str]], path: Path, fields: tuple[str, ...], merge: list[Path]) -> None:
    """People's 担当者 and 備考 stay, and a control someone marked 対象外 stays so while no spec operates it."""
    kept: dict[tuple[str, ...], dict[str, str]] = {}
    for p in [path, *merge]:
        if p.exists():
            for r in csv.DictReader(p.open(encoding="utf-8-sig")):
                if all(f in r for f in fields):
                    kept[tuple(r[f] for f in fields)] = r
    for r in rows:
        if old := kept.get(tuple(r[f] for f in fields)):
            r["担当者"], r["備考"] = old.get("担当者", ""), old.get("備考", "") or r["備考"]
            if old.get("結果") == EXCLUDED and r["結果"] == UNUSED:
                r["結果"] = EXCLUDED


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
            note = f"、開いていない画面: {missed}" if missed else ""
            rows[app] = {"区分": "E2E (画面)", "対象": ROLES.get(app, app), "画面": f"{percent}%",
                         "カバー数 / 全体": f"{covered} / {total} 画面", "計測日": day(run["createdAt"]),
                         "計測元": f"E2E #{run['number']} {run['headSha'][:8]}: 開いた URL と各アプリの page.tsx{note}"}
    return list(rows.values())  # the last lines of the log win (a re-run job)


# ----------------------------------------------------------------------------------------------------------- building

SHEETS = [  # file, sheet (区分), ID prefix, 実行コマンド, 実行タイミング
    ("01-go-unit.csv", "Go ユニット", "GOU", "make test-unit (service/api)", "PR ごと (CI)・コミット前"),
    ("02-go-integration.csv", "Go 結合", "GOI", "make test-all (service/api)", "PR ごと (CI)・コミット前"),
    ("03-go-cluster.csv", "Go 結合 (分割サービス)", "GOC", "make test-all (service/api)", "PR ごと (CI)・コミット前"),
    ("04-web-unit.csv", "Web ユニット", "WEB", "npm test --workspace=<対象> (service/web)", "PR ごと (CI)・コミット前"),
    ("05-e2e.csv", "E2E", "E2E", "npm run e2e (service/web)", "PR ごと・毎晩 02:00 WIB (e2e.yml)・手動"),
    ("06-ios-unit.csv", "iOS ユニット", "IOU", "sh service/ios/scripts/check.sh unit", "PR ごと (CI)・コミット前"),
    ("07-ios-ui.csv", "iOS UI", "IUI", "sh service/ios/scripts/check.sh ui <アプリ>App", "毎晩 03:00 WIB (ios-ui.yml、iOS に変更があった日)・手動"),
    ("08-load.csv", "負荷テスト", "LOAD", "Actions の load.yml を scenario を選んで手動起動", "手動 (依頼があったとき)"),
    ("09-static.csv", "静的チェック", "STC", "sh scripts/check.sh", "PR ごと (CI)・コミット前"),
    *[(file, sheet, prefix, command, when) for sheet, file, prefix, command, when in SECURITY_SHEETS],
]
DETAIL_COLUMNS = ["ID", "区分", "対象", "テスト名", "結果", "実施日", "根拠", "担当者", "備考", "ファイル"]
SUMMARY_COLUMNS = ["ID", "区分", "対象", "結果", "実施済み", "不合格", "スキップ", "未実施", "全件", "カバレッジ", "最終実施日", "根拠",
                   "担当者", "備考", "実行コマンド", "実行タイミング"]
COVERAGE_COLUMNS = ["区分", "対象", "行", "文", "関数", "分岐", "画面", "操作", "要件", "カバー数 / 全体", "計測日", "計測元"]


def collect() -> dict[str, list[Case]]:
    ev = Evidence()
    go_unit, go_int = go_cases()
    go_cluster = [Case("Go 結合 (分割サービス)", "Core API (分割サービス + ゲートウェイ)", c.name, c.file, c.match) for c in go_int]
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
    return {"Go ユニット": go_unit, "Go 結合": go_int, "Go 結合 (分割サービス)": go_cluster, "Web ユニット": web, "E2E": e2e,
            "iOS ユニット": ios_unit, "iOS UI": ios_ui, "負荷テスト": load, "静的チェック": static,
            **security}


def detail_rows(prefix: str, cases: list[Case]) -> list[dict[str, str]]:
    return [{"ID": f"{prefix}-{i:04d}", "区分": c.kind, "対象": c.target, "テスト名": c.name,
             "結果": c.result.status if c.result else NOT_RUN, "実施日": c.result.date if c.result else "",
             "根拠": c.result.source if c.result else "", "担当者": "", "備考": "", "ファイル": c.file} for i, c in enumerate(cases, 1)]


def summary_rows(details: dict[str, list[dict[str, str]]], coverage: list[dict[str, str]]) -> list[dict[str, str]]:
    cover = {}
    for c in coverage:
        if c["区分"] == "Go" and c["対象"] == "service/api 全体":
            cover["Go"] = f"文 {c['文']} (service/api 全体)"
        elif c["区分"] == "Web (Vitest)":
            cover[f"Web ユニット {c['対象']}"] = f"行 {c['行']}・分岐 {c['分岐']}"
        elif c["区分"] == "E2E (画面)":
            cover[f"E2E {c['対象']}"] = "・".join(filter(None, [cover.get(f"E2E {c['対象']}"), f"画面 {c['画面']}"]))
        elif c["区分"] in ("E2E (操作)", "E2E (要件)"):
            what = c["区分"][5:7]
            cover[f"E2E {c['対象']}"] = "・".join(filter(None, [cover.get(f"E2E {c['対象']}"), f"{what} {c[what]}"]))
        elif c["区分"].startswith("iOS"):
            cover[f"iOS ユニット {c['対象']}"] = f"行 {c['行']}・関数 {c['関数']}"
    rows = []
    for _, kind, prefix, command, when in SHEETS:
        targets: dict[str, list[dict[str, str]]] = {}
        for r in details[kind]:
            # one row for the static and security checks and for the Go packages (their sheets list each check and test)
            group = "全体" if kind.startswith("セキュリティ") else {"静的チェック": "全体", "Go ユニット": "service/api の全パッケージ"}.get(kind, r["対象"])
            targets.setdefault(group, []).append(r)
        for i, (target, rs) in enumerate(targets.items(), 1):
            n = {s: sum(r["結果"] == s for r in rs) for s in (PASS, FAIL, SKIP, NOT_RUN)}
            status = FAIL if n[FAIL] else NOT_RUN if n[NOT_RUN] == len(rs) else PARTIAL if n[NOT_RUN] else PASS
            dates = sorted({r["実施日"] for r in rs if r["実施日"]})
            # the run alone (its findings stand on the kind's own sheet): "DAST #6 e3223bf6: High 0・…" → "DAST #6 e3223bf6"
            sources = sorted({re.split(r" \(一部|: |・抑止", r["根拠"])[0] for r in rs if r["根拠"]})
            rows.append({"ID": f"{prefix}-{i:02d}" if len(targets) > 1 else prefix, "区分": kind, "対象": target, "結果": status,
                         "実施済み": str(n[PASS]), "不合格": str(n[FAIL]), "スキップ": str(n[SKIP]), "未実施": str(n[NOT_RUN]),
                         "全件": str(len(rs)), "カバレッジ": cover.get("Go" if kind.startswith("Go") else f"{kind} {target}", ""),
                         "最終実施日": dates[-1] if dates else "", "根拠": "・".join(sources), "担当者": "", "備考": "",
                         "実行コマンド": command, "実行タイミング": when})
    return rows


def key(r: dict[str, str]) -> tuple[str, str, str]:
    """A summary row by 区分 and 対象; a test by 区分, ファイル and テスト名 (IDs move when tests come and go)."""
    if "テスト名" in r:
        return r.get("区分", ""), r.get("ファイル", ""), r.get("テスト名", "")
    return r.get("区分", ""), r.get("対象", ""), ""


def kept_columns(paths: list[Path]) -> dict[tuple[str, str, str], dict[str, str]]:
    kept = {}
    for path in paths:
        with path.open(encoding="utf-8-sig", newline="") as f:
            for r in csv.DictReader(f):
                kept[key(r)] = {c: (r.get(c) or "").strip() for c in ("結果", "実施日", "根拠", "担当者", "備考")}
    return kept


def keep(rows: list[dict[str, str]], kept: dict[tuple[str, str, str], dict[str, str]]) -> None:
    """People's 担当者 and 備考 stay. Where no run at hand says anything of a test, its last known 結果 stays with its 実施日
    and 根拠 (one an earlier run gave, or one written by hand); a summary row is counted again from its tests."""
    for r in rows:
        old = kept.get(key(r))
        if not old:
            continue
        r["担当者"], r["備考"] = old["担当者"], old["備考"]
        if r["結果"] == NOT_RUN and old["結果"] not in ("", NOT_RUN) and "テスト名" in r:
            r["結果"], r["実施日"], r["根拠"] = old["結果"], old["実施日"], old["根拠"]


def render(columns: list[str], rows: list[dict[str, str]]) -> str:
    buf = io.StringIO()
    writer = csv.DictWriter(buf, columns, lineterminator="\n", extrasaction="ignore")
    writer.writeheader()
    writer.writerows(rows)
    return buf.getvalue()


def listed(rows: list[dict[str, str]]) -> list[tuple[str, ...]]:
    """The tests of a sheet; the rows a loop's title made in a run (apply_e2e) count as that loop's one title."""
    loops = {(r["ファイル"], r["テスト名"]) for r in rows if "${" in r["テスト名"]}
    def made(r: dict[str, str]) -> str:
        for file, name in loops:
            if file == r["ファイル"] and re.match("^" + ".+".join(re.escape(x) for x in re.split(r"\$\{[^}]*\}", name)) + "$", r["テスト名"]):
                return name
        return r["テスト名"]
    return sorted({(r["区分"], r["対象"], made(r), r["ファイル"]) for r in rows})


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
            loops = [r for r in rows if "${" in r["テスト名"]]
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
    measured, cover_path = {r["区分"] for r in coverage}, OUT / "coverage.csv"
    if cover_path.exists():  # a kind no result at hand measured keeps its last figures (and their date and source)
        coverage += [r for r in csv.DictReader(cover_path.open(encoding="utf-8-sig")) if r["区分"] not in measured]
    merge = [Path(m) for m in args.merge or []]
    controls_path, requirements_path = OUT / "sheets/10-e2e-controls.csv", OUT / "sheets/11-e2e-requirements.csv"
    controls = control_rows()
    if not controls and controls_path.exists():  # no run at hand kept its controls: the last list stays
        controls = list(csv.DictReader(controls_path.open(encoding="utf-8-sig")))
    keep_marks(controls, controls_path, ("アプリ", "画面", "種類", "名前"), merge)
    requirements = requirement_rows(cases["E2E"])
    keep_marks(requirements, requirements_path, ("ID",), merge)
    extra = e2e_extra_coverage(controls, requirements)  # a kind it cannot measure now (no E2E run at hand) keeps its last rows
    coverage = [r for r in coverage if r["区分"] not in {x["区分"] for x in extra}] + extra
    order = ["Go", "Web (Vitest)", "iOS (手書きコード)", "E2E (画面)", "E2E (操作)", "E2E (要件)"]
    coverage.sort(key=lambda r: order.index(r["区分"]) if r["区分"] in order else len(order))
    alerts_path = OUT / "sheets/22-security-dast-alerts.csv"
    alerts = dast_alert_rows()
    if not alerts and alerts_path.exists():  # no DAST run at hand: the last list stays
        alerts = list(csv.DictReader(alerts_path.open(encoding="utf-8-sig")))
    keep_marks(alerts, alerts_path, ("対象", "リスク", "アラート"), merge)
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
        print(f"{r['区分']:<14} {r['対象']:<26} {r['結果']:<4} {r['実施済み']:>5} / {r['全件']:<5} 不合格 {r['不合格']} {r['カバレッジ']}")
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
