#!/usr/bin/env python3
"""The test checklist (docs/06-test) as one .xlsx file, a page per CSV, to import into the shared Sheet (IR957).

  python3 scripts/checklist_xlsx.py OUT.xlsx

Columns are as wide as their text (long ones wrap), the header row stays in sight, a Result is picked from its list and has
its colour. The file is written with the standard library alone.
"""
from __future__ import annotations

import csv
import datetime as dt
import re
import sys
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape, quoteattr

DOCS = Path(__file__).resolve().parent.parent / "docs/06-test"
WIDEST = 70  # characters; longer text wraps
COLORS = {"Passed": "B7E1CD", "Operated": "B7E1CD", "Failed": "F4C7C3", "To fix": "F4C7C3", "Partly run": "FCE0B8", "Skipped": "FFF2CC",
          "To review": "FFF2CC", "Not run": "E3E3E3", "Not operated": "E3E3E3", "No test": "E3E3E3", "Excluded": "D6E4F5", "Accepted": "D6E4F5"}
PAGES = {"10-e2e-controls": "E2E controls", "11-e2e-requirements": "E2E requirements", "22-security-dast-alerts": "Security DAST alerts"}
RESULTS = {"E2E controls": ["Operated", "Not operated", "Excluded"], "E2E requirements": ["Passed", "Failed", "No test", "Excluded"],
           "Security DAST alerts": ["To fix", "To review", "Accepted"], "Summary": ["Passed", "Partly run", "Failed", "Not run"]}
TESTS = ["Passed", "Failed", "Skipped", "Not run", "Excluded"]
NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PACKAGE = "http://schemas.openxmlformats.org/package/2006"


def pages() -> list[tuple[str, list[list[str]]]]:
    """(page name, rows) of every CSV: the summary, the coverage, then the sheets in their order."""
    out = []
    for path in [DOCS / "test-checklist.csv", DOCS / "coverage.csv", *sorted((DOCS / "sheets").glob("*.csv"))]:
        with path.open(encoding="utf-8-sig", newline="") as fh:
            rows = list(csv.reader(fh))
        name = {"test-checklist": "Summary", "coverage": "Coverage"}.get(path.stem) or PAGES.get(path.stem) or rows[1][rows[0].index("Category")]
        out.append((name, rows))
    return out


def letter(i: int) -> str:
    return letter(i // 26 - 1) + chr(65 + i % 26) if i >= 26 else chr(65 + i)


def cell(ref: str, value: str, header: bool) -> str:
    if value == "":
        return ""
    if not header and re.fullmatch(r"\d{4}-\d\d-\d\d", value):
        return f'<c r="{ref}" s="3"><v>{(dt.date.fromisoformat(value) - dt.date(1899, 12, 30)).days}</v></c>'
    if not header and re.fullmatch(r"0|[1-9]\d{0,8}", value):
        return f'<c r="{ref}" s="2"><v>{value}</v></c>'
    return f'<c r="{ref}" s="{1 if header else 2}" t="inlineStr"><is><t xml:space="preserve">{escape(value)}</t></is></c>'


def sheet(name: str, rows: list[list[str]]) -> str:
    head, last = rows[0], len(rows)
    widths = [min(WIDEST, max(len(line) for r in rows for line in (r[i].split("\n") or [""])) + 3) for i in range(len(head))]
    cols = "".join(f'<col min="{i}" max="{i}" width="{w}" customWidth="1"/>' for i, w in enumerate(widths, 1))
    data = "".join(f'<row r="{n}">{"".join(cell(f"{letter(i)}{n}", v, n == 1) for i, v in enumerate(r))}</row>' for n, r in enumerate(rows, 1))
    xml = (f'<?xml version="1.0" encoding="UTF-8"?><worksheet {NS}><sheetViews><sheetView workbookViewId="0">'
           '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
           f"<cols>{cols}</cols><sheetData>{data}</sheetData>")
    if "Result" in head:
        area, options = f"{letter(head.index('Result'))}2:{letter(head.index('Result'))}{last}", RESULTS.get(name, TESTS)
        rules = "".join(f'<cfRule type="cellIs" dxfId="{list(COLORS).index(o)}" priority="{p}" operator="equal"><formula>"{o}"</formula></cfRule>'
                        for p, o in enumerate(options, 1))
        choices = quoteattr(",".join(options))[1:-1]
        xml += (f'<conditionalFormatting sqref="{area}">{rules}</conditionalFormatting><dataValidations count="1"><dataValidation type="list" '
                f'allowBlank="1" showErrorMessage="1" sqref="{area}"><formula1>"{choices}"</formula1></dataValidation></dataValidations>')
    return xml + "</worksheet>"


def styles() -> str:
    fills = "".join(f'<dxf><fill><patternFill patternType="solid"><fgColor rgb="FF{c}"/><bgColor rgb="FF{c}"/></patternFill></fill></dxf>' for c in COLORS.values())
    wrap = '<alignment vertical="top" wrapText="1"/>'
    return (f'<?xml version="1.0" encoding="UTF-8"?><styleSheet {NS}><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts>'
            '<fonts count="2"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><name val="Arial"/></font></fonts>'
            '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
            '<fill><patternFill patternType="solid"><fgColor rgb="FFF3F3F3"/></patternFill></fill></fills>'
            '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf/>'
            '<xf fontId="1" fillId="2" applyFont="1" applyFill="1"/>'
            f'<xf applyAlignment="1">{wrap}</xf><xf numFmtId="164" applyNumberFormat="1" applyAlignment="1">{wrap}</xf></cellXfs>'
            f'<dxfs count="{len(COLORS)}">{fills}</dxfs></styleSheet>')


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    all_pages = pages()
    kind = "application/vnd.openxmlformats-officedocument.spreadsheetml."
    with zipfile.ZipFile(sys.argv[1], "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", f'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="{PACKAGE}/content-types">'
                   '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                   f'<Override PartName="/xl/workbook.xml" ContentType="{kind}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="{kind}styles+xml"/>'
                   + "".join(f'<Override PartName="/xl/worksheets/sheet{i}.xml" ContentType="{kind}worksheet+xml"/>' for i in range(1, len(all_pages) + 1)) + "</Types>")
        z.writestr("_rels/.rels", f'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="{PACKAGE}/relationships">'
                   f'<Relationship Id="rId1" Type="{REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        z.writestr("xl/workbook.xml", f'<?xml version="1.0" encoding="UTF-8"?><workbook {NS} xmlns:r="{REL}"><sheets>'
                   + "".join(f'<sheet name={quoteattr(name)} sheetId="{i}" r:id="rId{i}"/>' for i, (name, _) in enumerate(all_pages, 1)) + "</sheets></workbook>")
        z.writestr("xl/_rels/workbook.xml.rels", f'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="{PACKAGE}/relationships">'
                   + "".join(f'<Relationship Id="rId{i}" Type="{REL}/worksheet" Target="worksheets/sheet{i}.xml"/>' for i in range(1, len(all_pages) + 1))
                   + f'<Relationship Id="rId{len(all_pages) + 1}" Type="{REL}/styles" Target="styles.xml"/></Relationships>')
        z.writestr("xl/styles.xml", styles())
        for i, (name, rows) in enumerate(all_pages, 1):
            z.writestr(f"xl/worksheets/sheet{i}.xml", sheet(name, rows))
    print(f"wrote {sys.argv[1]}: {len(all_pages)} pages, {sum(len(r) - 1 for _, r in all_pages)} rows")
    return 0


if __name__ == "__main__":
    sys.exit(main())
