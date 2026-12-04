"""What each security tool checks, one item each, for the security sheets of the test checklist (IR943).

The sheets list every item a tool looks for: CodeQL's queries, gosec's and ESLint's security rules, zizmor's audits,
hadolint's rules and ZAP's scan rules. For the dependency checks (Dependabot, govulncheck, npm audit) the items are the
dependencies. Each list is read from the tool at the version this repository pins, not written by hand:

- gosec: the rule and analyzer lists in the gosec module that golangci-lint (service/api/Makefile) is built with
- ESLint: the rules a web app's configuration turns on (eslint --print-config), with each plugin's description
- zizmor and hadolint: the tools' documentation at the version CI installs (.github/workflows/ci.yml)
- CodeQL: the queries in the latest analysis of each language on main (its SARIF)
- ZAP: the passive and active scan rules of the image dast.yml runs (the run's rules/ files)

test_checklist.py calls gather_local from `run --only security` and gather_remote from `fetch`.
"""

import base64
import json
import re
import subprocess
from collections.abc import Callable
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
API, WEB = ROOT / "service/api", ROOT / "service/web"
CI_YML = ROOT / ".github/workflows/ci.yml"
ITEMS = "security-items.json"

# ESLint rules counted as security checks: the security plugin's, and the core and React rules against code from text
SECURITY_ESLINT = re.compile(r"^(security/|no-unsanitized/)|^(no-eval|no-implied-eval|no-new-func|no-script-url|"
                             r"@typescript-eslint/no-implied-eval|react/no-danger|react/no-danger-with-children|"
                             r"react/jsx-no-target-blank|react/jsx-no-script-url)$")
ESLINT_DESCRIPTIONS = """
// a plugin the configuration takes through another package (React's, through eslint-config-next) is found from there
const load = (name) => {
  for (const from of [[__dirname], [require.resolve("eslint-config-next")]]) {
    try { return require(require.resolve(name, { paths: from })); } catch { /* the next place */ }
  }
  return undefined;
};
const plugins = { security: load("eslint-plugin-security"), react: load("eslint-plugin-react"),
  "@typescript-eslint": load("@typescript-eslint/eslint-plugin") };
const core = require("eslint/use-at-your-own-risk").builtinRules;
const out = {};
for (const rule of JSON.parse(process.argv[1])) {
  const i = rule.lastIndexOf("/");
  const meta = i < 0 ? core.get(rule)?.meta : plugins[rule.slice(0, i)]?.rules?.[rule.slice(i + 1)]?.meta;
  out[rule] = meta?.docs?.description ?? "";
}
console.log(JSON.stringify(out));
"""


def _run(cmd: list[str], cwd: Path = ROOT) -> str:
    return subprocess.run(cmd, cwd=cwd, check=True, capture_output=True, text=True).stdout


def _github_file(repo: str, path: str, ref: str) -> str:
    content = _run(["gh", "api", f"repos/{repo}/contents/{path}?ref={ref}", "-q", ".content"])
    return base64.b64decode(content).decode("utf-8")


def gosec_rules() -> dict[str, object]:
    lint = re.search(r"golangci-lint/v2/cmd/golangci-lint@(v[\d.]+)", (API / "Makefile").read_text(encoding="utf-8"))
    if not lint:
        raise SystemExit("security_items: no golangci-lint version in service/api/Makefile")
    mod = json.loads(_run(["go", "mod", "download", "-json", f"github.com/golangci/golangci-lint/v2@{lint.group(1)}"], API))
    gosec = re.search(r"github.com/securego/gosec/v2 (v\S+)", Path(mod["GoMod"]).read_text(encoding="utf-8"))
    if not gosec:
        raise SystemExit("security_items: golangci-lint's go.mod names no gosec")
    src = Path(json.loads(_run(["go", "mod", "download", "-json", f"github.com/securego/gosec/v2@{gosec.group(1)}"], API))["Dir"])
    rules: dict[str, str] = {}
    for name in ("rules/rulelist.go", "analyzers/analyzerslist.go"):
        for rule, text in re.findall(r'\{"(G\d+)",\s*"([^"]+)"', (src / name).read_text(encoding="utf-8")):
            rules.setdefault(rule, text)
    return {"version": f"gosec {gosec.group(1)} (golangci-lint {lint.group(1)})", "rules": sorted(rules.items())}


def eslint_rules() -> dict[str, object]:
    config = json.loads(_run(["npx", "eslint", "-c", "admin/eslint.config.mjs", "--print-config", "admin/app/page.tsx"], WEB))
    on = sorted(rule for rule, value in config["rules"].items()
                if SECURITY_ESLINT.search(rule) and (value[0] if isinstance(value, list) else value) not in (0, "off"))
    text = json.loads(_run(["node", "-e", ESLINT_DESCRIPTIONS, json.dumps(on)], WEB))
    return {"version": "ESLint configuration of service/web (eslint.base.mjs)", "rules": [(rule, text.get(rule, "")) for rule in on]}


def zizmor_audits() -> dict[str, object]:
    version = re.search(r"zizmor==([\d.]+)", CI_YML.read_text(encoding="utf-8"))
    if not version:
        raise SystemExit("security_items: no zizmor version in ci.yml")
    doc = _github_file("zizmorcore/zizmor", "docs/audits.md", f"v{version.group(1)}")
    audits = []
    for name, body in re.findall(r"^## `([\w-]+)`\n(.*?)(?=^## |\Z)", doc, re.M | re.S):
        table = [line for line in body.splitlines() if line.startswith("|")]
        offline = "❌" not in table[2].split("|")[4] if len(table) > 2 and len(table[2].split("|")) > 4 else True
        prose = [line.strip() for line in body.split("\n\n")
                 if line.strip() and not line.lstrip().startswith(("|", "[", "!!!", "<", "```", "#", "*"))]
        first = re.sub(r"\s+", " ", prose[0]) if prose else ""  # the first paragraph, without the docs' markup
        first = re.sub(r"\[([^\]]+)\](?:\[[^\]]*\]|\([^)]*\))?", r"\1", first.replace("#!yaml ", ""))
        audits.append((name, first, offline))
    return {"version": f"zizmor {version.group(1)} (--offline)", "audits": audits}


def hadolint_rules() -> dict[str, object]:
    version = re.search(r"hadolint-py==(\d+\.\d+\.\d+)", CI_YML.read_text(encoding="utf-8"))
    if not version:
        raise SystemExit("security_items: no hadolint-py version in ci.yml")
    readme = _github_file("hadolint/hadolint", "README.md", f"v{version.group(1)}")
    rules = re.findall(r"^\|\s*\[(DL\d+)\]\([^)]*\)\s*\|\s*(\w+)\s*\|\s*(.+?)\s*\|\s*$", readme, re.M)
    return {"version": f"hadolint {version.group(1)}", "rules": [(rule, f"{text} ({level})") for rule, level, text in rules]}


def suppressions() -> dict[str, dict[str, int]]:
    """How many times the code turns each rule off (each with its reason on the line, CLAUDE.md §1)."""
    found: dict[str, dict[str, int]] = {"gosec": {}, "eslint": {}, "zizmor": {}, "hadolint": {}}

    def add(tool: str, rule: str) -> None:
        found[tool][rule] = found[tool].get(rule, 0) + 1

    for path in _run(["git", "ls-files"]).splitlines():
        if not re.search(r"(\.(go|ts|tsx|mjs|js|ya?ml)|Dockerfile)$", path):
            continue
        try:
            text = (ROOT / path).read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError):
            continue
        for line in re.findall(r"//nolint:[\w,-]*gosec[^\n]*", text):
            for rule in re.findall(r"\bG\d{3}\b", line) or ["G?"]:
                add("gosec", rule)
        for rules in re.findall(r"eslint-disable(?:-next-line|-line)?[ \t]+([@\w/,\t -]+?)(?:[ \t]+--|[ \t]*\*/|$)", text, re.M):
            for rule in filter(None, (r.strip() for r in rules.split(","))):
                add("eslint", rule)
        for rule in re.findall(r"zizmor: ignore\[([\w-]+)\]", text):
            add("zizmor", rule)
        for rules in re.findall(r"hadolint ignore=([A-Z0-9,]+)", text):
            for rule in rules.split(","):
                add("hadolint", rule)
    config = (ROOT / ".github/zizmor-auditor.yml").read_text(encoding="utf-8")
    for rule, files in re.findall(r"^  ([\w-]+):\n    ignore:\n((?: {6}.*\n)+)", config, re.M):
        for _ in re.findall(r"^ +- ", files, re.M):
            add("zizmor", rule)
    return found


def go_modules() -> dict[str, object]:
    text = (API / "go.mod").read_text(encoding="utf-8")
    mods = [(path, version, "// indirect" in rest) for block in re.findall(r"^require \((.*?)^\)", text, re.M | re.S)
            for path, version, rest in re.findall(r"^\s+(\S+) (v\S+)(.*)$", block, re.M)]
    go = re.search(r"^toolchain go(\S+)", text, re.M) or re.search(r"^go (\S+)", text, re.M)
    return {"go": go.group(1) if go else "", "modules": mods}


def npm_packages() -> list[tuple[str, str, str]]:
    """The web apps' direct dependencies: name, the locked version, and whether it ships (prod) or only builds (dev)."""
    lock = json.loads((WEB / "package-lock.json").read_text(encoding="utf-8"))["packages"]
    kinds: dict[str, str] = {}
    for manifest in [WEB / "package.json", *sorted(WEB.glob("*/package.json"))]:
        data = json.loads(manifest.read_text(encoding="utf-8"))
        for name in data.get("dependencies", {}):
            kinds[name] = "prod"
        for name in data.get("devDependencies", {}):
            kinds.setdefault(name, "dev")
    return [(name, lock.get(f"node_modules/{name}", {}).get("version", ""), kind)
            for name, kind in sorted(kinds.items()) if not name.startswith("@ac/")]


def workflow_actions() -> list[str]:
    found = set()
    for path in sorted((ROOT / ".github").rglob("*.y*ml")):
        for uses in re.findall(r"uses:\s*([\w.-]+/[\w.-]+)[\w./-]*@", path.read_text(encoding="utf-8")):
            found.add(uses)
    return sorted(found)


def govulncheck_findings(stream: str) -> dict[str, dict[str, list[str]]]:
    """govulncheck -format json: the vulnerabilities by module, those the code calls and those only in a module it uses."""
    found: dict[str, dict[str, list[str]]] = {}
    decoder, i = json.JSONDecoder(), 0
    while i < len(stream):
        while i < len(stream) and stream[i].isspace():
            i += 1
        if i >= len(stream):
            break
        if stream[i] != "{":  # a line the go command wrote (the toolchain it switched to): not part of the stream
            i = stream.find("\n", i) + 1 or len(stream)
            continue
        obj, i = decoder.raw_decode(stream, i)
        finding = obj.get("finding") if isinstance(obj, dict) else None
        if not finding or not finding.get("trace"):
            continue
        top = finding["trace"][0]
        kind = "called" if top.get("function") else "imported"
        ids = found.setdefault(top.get("module", "stdlib"), {"called": [], "imported": []})[kind]
        if finding["osv"] not in ids:
            ids.append(finding["osv"])
    return found


def gather_local(dest: Path, govulncheck_json: Path) -> None:
    items = {"gosec": gosec_rules(), "eslint": eslint_rules(), "zizmor": zizmor_audits(), "hadolint": hadolint_rules(),
             "suppressions": suppressions(), "go": go_modules(), "npm": npm_packages(), "actions": workflow_actions(),
             "govulncheck": govulncheck_findings(govulncheck_json.read_text(encoding="utf-8")) if govulncheck_json.exists() else {}}
    (dest / ITEMS).write_text(json.dumps(items, indent=2, ensure_ascii=False), encoding="utf-8")


def gather_remote(dest: Path, gh_json: Callable[..., object], repo: str) -> None:
    """CodeQL's queries on main, with each query's alerts by state, and the open Dependabot alerts by package."""
    analyses = gh_json("api", f"{repo}/code-scanning/analyses?ref=refs/heads/main&per_page=100")
    latest: dict[str, dict[str, object]] = {}
    for a in analyses:
        latest.setdefault(a["category"].removeprefix("/language:"), a)
    codeql: dict[str, dict[str, object]] = {}
    for lang, a in latest.items():
        sarif = gh_json("api", "-H", "Accept: application/sarif+json", f"{repo}/code-scanning/analyses/{a['id']}")
        run = sarif["runs"][0]
        rules = run["tool"]["driver"].get("rules", []) + [r for e in run["tool"].get("extensions", []) for r in e.get("rules", [])]
        codeql[lang] = {"analysed": a["created_at"], "alerts": {}, "rules": sorted(
            {r["id"]: (r["id"], (r.get("shortDescription") or {}).get("text", r.get("name", "")),
                       str((r.get("properties") or {}).get("security-severity", ""))) for r in rules}.values())}
    for page in gh_json("api", "--paginate", "--slurp", f"{repo}/code-scanning/alerts?ref=refs/heads/main&per_page=100"):
        for a in page:
            lang = a["most_recent_instance"]["category"].removeprefix("/language:")
            counts = codeql.setdefault(lang, {"analysed": "", "rules": [], "alerts": {}})["alerts"].setdefault(a["rule"]["id"], {})
            counts[a["state"]] = counts.get(a["state"], 0) + 1
    dependabot: dict[str, dict[str, int]] = {}
    for page in gh_json("api", "--paginate", "--slurp", f"{repo}/dependabot/alerts?state=open&per_page=100"):
        for a in page:
            per = dependabot.setdefault(a["dependency"]["package"]["ecosystem"], {})
            name = a["dependency"]["package"]["name"]
            per[name] = per.get(name, 0) + 1
    (dest / ITEMS).write_text(json.dumps({"codeql": codeql, "dependabot": dependabot}, indent=2, ensure_ascii=False), encoding="utf-8")


def zap_rules(folder: Path) -> list[tuple[str, str, str]]:
    """The scan rules of the DAST run (rules/ of its dast-reports): id, name, passive or active."""
    rules = []
    for kind, label in (("passive", "Passive"), ("active", "Active")):
        path = folder / "rules" / f"{kind}.json"
        if path.exists():
            rules += [(s["id"], s["name"], label) for s in json.loads(path.read_text(encoding="utf-8")).get("scanners", [])
                      if str(s.get("enabled", "true")) == "true"]
    return sorted(rules, key=lambda r: (r[2] != "Passive", int(r[0]) if r[0].isdigit() else 0))
