# Test checklist

The CSV files in this folder list the tests of this repository and their results. `scripts/test_checklist.py` builds them from the test files and the runs. Only the Assignee and Notes columns are edited by hand (and Result and Run date on a row that no run has a result for). A row with no new run at hand keeps its last result, run date and evidence.

| File | Page of the Sheet | Content |
|---|---|---|
| `test-checklist.csv` | Summary | One row per category and target: the result, the numbers passed, failed, skipped and not run, the coverage, the evidence and the command |
| `coverage.csv` | Coverage | Go (statements per package), Web (lines, statements, functions and branches per workspace), iOS (lines and functions per module), E2E (screens and controls per app, requirements per role) |
| `sheets/01-go-unit.csv` … `09-static.csv` | Go unit … Static checks | One row per test: Go test functions, Vitest cases, E2E, iOS, load test scenarios and each static check |
| `sheets/10-e2e-controls.csv` | E2E controls | One row per control (button, link, field, tab) the E2E run showed: app, screen, kind, name, and Operated, Not operated or Excluded |
| `sheets/11-e2e-requirements.csv` | E2E requirements | One row per functional requirement (the FR-… of `docs/01-requirements`): the E2E test files that name it and their newest result |
| `sheets/12-security-codeql.csv` … `20-security-secrets.csv` | Security CodeQL … Security secret scanning | One page per security tool, one row per thing it checks (IR943): CodeQL's queries; the rules of gosec, ESLint security, zizmor and hadolint, with the suppressions in the code; the packages of Dependabot, govulncheck and npm audit; secret scanning's open alerts and push protection |
| `sheets/21-security-dast.csv` | Security DAST (OWASP ZAP) | One row per target of the black-box scan `dast.yml` (the four apps, the portal and the sign-in pages), passed when no High or Medium alert is left unaccepted, then one row per passive and active rule of ZAP (IR943) |
| `sheets/22-security-dast-alerts.csv` | Security DAST alerts | One row per ZAP alert (target, risk, kind): CWE, count and an example URL. High and Medium are To fix, Low and Informational To review |
| `sheets/23-security-images.csv` … `26-security-mqtt.csv` | Security container images … Security MQTT broker | The nightly security tests (`security.yml`): one row per image, operation, fuzz test and case of the broker |
| `sheets/27-security-ios.csv` | Security iOS apps (MobSF) | What MobSF reported of each app, and why it stays |
| `sheets/28-faults.csv` … `31-look.csv` | Fault tests … Look of the screens | One row per check of the fault tests, the upgrade test and the ESP32 program, and one per screen whose picture is compared with the newest run on `main` (IR984) |

## How a result is decided

- **Passed**: a run passed the test. The Evidence column names the run.
  - Local runs (`run`): Go, Vitest and the iOS unit tests, on the current working tree.
  - CI: the newest CI of `main`. A passing job means that every test of its commit passed. It serves the categories without a local run, and the static checks. CI's logs have no result per test, so a test that skips itself (Go's `t.Skip`) counts as passed; a local `run` tells them apart.
  - The log of the nightly E2E (`e2e.yml`): a result per test. The shared tests run in all four apps.
  - The nightly iOS UI tests (`ios-ui.yml`): a failed job is read test by test from its result file (xcresult); a passing job passed them all. The Live tests, which skip themselves (`XCTSkip`) without a development stack, are Skipped.
  - Security tests: `fetch` reads the open alerts of `main` for CodeQL, Dependabot and secret scanning from the GitHub API (none: Passed, any: Failed). gosec, ESLint security, zizmor and hadolint are jobs of `main`'s CI. govulncheck and npm audit need the network, so `run --only security` runs them locally.
  - DAST: `fetch` takes ZAP's reports (the artifact `dast-reports`) from the newest run of `dast.yml`, or from `--dast-run ID`.
  - The lists of rules and packages (IR943, `scripts/security_items.py`) come from the tool versions the repository pins: gosec's from golangci-lint's gosec module, ESLint's from `--print-config`, zizmor's and hadolint's from the documentation of the version CI installs, CodeQL's from the newest analysis of `main` (SARIF), and ZAP's from the rules `dast.yml` saves (`dast-reports/rules/`). zizmor's audits that need the network take their results from the nightly `security.yml` (IR975). When a list cannot be read, its last rows stay.
- **Failed** and **Skipped**: the result in that run.
- **Not run**: no run has reached it, such as a new test, or a load test, which is started by hand.
- E2E coverage counts **screens**: the share of an app's screens (Next.js `page.tsx`, without the 404 catch-all) that the browser opened in the run, by URL, click or redirect. `e2e/fixtures/visits.ts` records them, and `e2e/fixtures/screens.ts` writes one line per app to the log at the end. The Source column lists the screens not opened.
- E2E **controls** are the share of the controls shown in the run that a test clicked, typed in or changed. `e2e/fixtures/controls.ts` records them on each page, and the run gathers them in `test-results/e2e-coverage/controls.json`, which CI keeps as the artifact `e2e-coverage` and `fetch` takes.
  - A control is one app, screen, kind and name. A name that is a text of the screen (a key of the English dictionary, or a text with a count such as "Alerts 3") stays as that text, and one made from a text, such as `Rename {name}`, takes its key. Any other name comes from data (a device or an AC in a list), and those are one row per screen and kind, "(a name from data, such as a row of a list)". Pages shown in another language (the language tests) and controls without a name do not count. The sidebar and the header are the same on every screen, so they are one screen, "(the app's frame: sidebar and header)".
  - A control the suite leaves alone on purpose (resetting the demo data, advancing the demo clock, paying, deleting for good, sending e-mail) is **Excluded**, with the reason in Notes, and does not count in the share. `EXCLUDED_CONTROLS` in `scripts/test_checklist.py` holds the ones with a fixed name. For any other, change its Result to **Excluded** on the E2E controls page. It stays so in the next builds until a test operates it.
- E2E **requirements** are the share of the functional requirements that an E2E test file names (`FR-C01` anywhere in the file; a range such as `FR-T10–FR-T13` counts too). A requirement is **Failed** when one of its tests failed in the newest E2E run, **Passed** when one passed, and **No test** when there is none. A withdrawn requirement (priority "—") is **Excluded**.
- The summary's **Result** comes from the tests of its category and target: **Failed** when one failed, **Not run** when none ran, **Partly run** when some did not run, else **Passed** (skipped ones included).

## Updating it

```sh
python3 scripts/test_checklist.py fetch     # CI's results into .test-checklist/ci/ (gh)
python3 scripts/test_checklist.py fetch --e2e-run <ID>   # the E2E results from a branch's run (gh workflow run e2e.yml --ref <branch>)
python3 scripts/test_checklist.py run       # the tests and coverage locally (.test-checklist/local/, about 30 minutes)
python3 scripts/test_checklist.py build     # the CSV files again (Assignee and Notes stay)
python3 scripts/test_checklist.py build --check   # exits 1 when the list of tests is out of date
```

- The Go part of `run` needs the compose PostgreSQL (`docker compose --profile infra up -d postgres`). Stop the development stack's API and workers first, or the connections run out.
- `run --only web` runs one part.
- The iOS part needs Xcode and is left out without it.

To carry over what people wrote in the Sheet:

1. Download each page of the Sheet as CSV.
2. Run `python3 scripts/test_checklist.py build --merge <CSV> <CSV> …`.
3. Run `python3 scripts/checklist_sheet_edits.py <commit>`, where the Sheet shows that commit's checklist: it prints the edits that
   bring the Sheet up to date in place (Claude can send them). A Sheet holds 200 pages, deleted ones counted, so its pages are not
   imported anew. `scripts/checklist_xlsx.py` writes one file for a new Sheet.

Rows are matched by Category, File and Test (the summary's by Category and Target). A renamed test does not keep what was written on its row.
