"""Build the screen and feature register against the generated book anchors."""

import csv
from collections import defaultdict
from html import escape


def capture_note(photo, lang, locales):
    if photo is None:
        return "未撮影。検証用データの該当状態で画面を取得できなかったため、実装と手順を記載。"
    if photo.get("demo"):
        prefix = "ローカルのWebデモで撮影"
    else:
        prefix = "同一アプリ実装の既存画像" if photo.get("archive") else "現行環境で再撮影"
    actual = photo.get("actual", lang)
    if actual != lang:
        return f"{prefix}。{locales.get(actual, actual)}画像を掲載。当該言語の撮影状況は本文を参照。"
    return prefix


def feature_reason(row):
    kind = row["type"]
    if kind == "UI":
        return row["reason"] or "検証画面で表示を確認。操作後の状態は画面章・作業報告で確認。"
    if kind in ("write", "read"):
        return row["reason"] or "ルーティング・処理・権限を照合。外部接続または条件付きデータが必要な分岐は未実行。"
    return row["reason"]


def build_register(root, books, roles, locales, get_title, get_photo, section_data, new, document):
    with (root / "source" / "inventory.csv").open(encoding="utf-8", newline="") as source:
        inventory = defaultdict(list)
        for row in csv.DictReader(source):
            inventory[row["screen_id"]].append(row)
    new_rows = {
        "admin-book-internal": [
            ("合意枠・資格・空きの照合と社内割り当て", "job.write。枠の全時間に適格な本部技術者が空いている。", "service/web/admin/app/admin/jobs/_components/jobs-view.tsx"),
        ],
        "admin-book-contractor": [
            ("協力会社へのオファー。有効期限、アクセス期間、条件の版", "job.write。有効な協力会社、訪問を含むアクセス期間、訪問開始までのオファー期限。", "service/web/admin/app/admin/jobs/_components/jobs-view.tsx"),
        ],
        "admin-manual-payment": [
            ("手動の支払い記録。金額、参照、理由、確定", "billing.payment。対象の請求書が未払いまたは期限超過。保留中のオンライン決済がなく、請求額と通貨が一致する。", "service/web/admin/app/admin/billing/actions.ts"),
        ],
        "admin-payment-result": [
            ("入金明細と請求書の支払済み状態。利用制限への引き継ぎ", "billing.read。入金が確定した同じ請求書を選ぶ。", "service/web/admin/app/admin/billing/_components/billing-view.tsx"),
        ],
    }
    verification = {
        row["id"]: row for row in load_checks(root)
    }
    columns = ["role", "screen", "route", "type", "feature"]
    columns += [f"chapter {lang}" for lang in locales]
    columns += [f"capture {lang}" for lang in locales]
    columns += ["verification / reason", "condition or permission", "implementation"]
    coverage = []
    blocks = []
    for role in roles:
        heading = roles[role][2]
        sections = []
        for key in books[role, "en"].screens:
            title = get_title(key, "ja")
            info = section_data(key, "en")
            screen_route = info.get("route", "/")
            photos = {lang: get_photo(section_data(key, lang), key, lang, role) for lang in locales}
            states = [capture_note(photos[lang], lang, locales) for lang in locales]
            record = verification.get(key, {})

            def observed(label):
                return {
                    "route": screen_route,
                    "type": "UI",
                    "feature": label,
                    "condition": "",
                    "reason": "実画面に表示。送信・保存などの完了確認は画面章と作業報告を参照。",
                    "source": "",
                }

            entries = list(inventory.get(key, ()))
            unique = {row["feature"] for row in entries}
            if key == "common-portal":
                entries = [row for row in entries if row["type"] not in ("UI", "read", "write")]
                entries.append(observed(roles[role][0]))
            if key in new:
                entries.append({"route": screen_route, "type": "screen", "feature": title, "condition": "", "reason": record.get("result", "実装・権限・再現条件を照合。表示の取得状況は言語別欄を参照。"), "source": ""})
                for label, condition, source in new_rows.get(key, ()):
                    entries.append({"route": screen_route, "type": "task", "feature": label, "condition": condition, "reason": record.get("result", "検証環境では該当する操作結果を未確認。実装の分岐と権限を確認。"), "source": source})
            book = books[role, "en"]
            aliases = book.stable_aliases.get(key, set())
            labels = (label for label in book.controls.get(key, {}) if label not in aliases)
            for label in dict.fromkeys((*book.observed.get(key, {}), *labels)):
                if label not in unique:
                    entries.append(observed(label))
                    unique.add(label)
            if key != "common-portal":
                for items in info.get("table", {}).values():
                    for item in items:
                        label = item["label"]
                        if label and label not in unique:
                            entries.append({**observed(label), "reason": "既存の画面・操作記録に掲載。現在の図で操作や結果を確認できる範囲は画面章を参照。"})
                            unique.add(label)
            rows = []
            for row in entries:
                hrefs = []
                for lang in locales:
                    anchor = books[role, lang].control_anchor(key, row["feature"]) or key
                    hrefs.append(f"{role}/{lang}.html#{anchor}")
                reason = feature_reason(row)
                if row["type"] == "screen" and record.get("result"):
                    reason = record["result"]
                coverage.append([heading, title, row["route"], row["type"], row["feature"], *hrefs, *states, reason, row["condition"], row["source"]])
                links = " · ".join(f'<a href="{escape(href, quote=True)}">{lang}</a>' for lang, href in zip(locales, hrefs))
                rows.append(f'<tr><td>{escape(row["feature"])}</td><td>{links}</td><td>{escape(row["condition"])}</td><td>{escape(reason)}</td></tr>')
            state = " / ".join(f"{lang} {text}" for lang, text in zip(locales, states))
            sections.append(
                f'<details id="{role}-{key}"><summary>{escape(title)} · {len(entries)} 件</summary>'
                f'<p><code>{escape(screen_route)}</code></p><p>{escape(state)}</p>'
                f'<div class="table-scroll"><table class="register"><thead><tr><th scope="col">機能</th><th scope="col">掲載箇所</th>'
                f'<th scope="col">条件・権限</th><th scope="col">確認状況・理由</th></tr></thead>'
                f'<tbody>{"".join(rows)}</tbody></table></div></details>'
            )
        blocks.append(f'<section class="guide" id="{role}"><h2>{escape(heading)}</h2>{"".join(sections)}</section>')
    with (root / "coverage.csv").open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.writer(file, lineterminator="\n")
        writer.writerow(columns)
        writer.writerows(coverage)
    nav = " · ".join(f'<a href="#{role}">{escape(roles[role][2])}</a>' for role in roles)
    index = ('<p><a href="index.html">入口</a> · <a href="coverage.csv">CSV</a> · '
             '<a href="verification.html">確認結果と未確認項目</a></p>')
    body = ('<header class="cover"><p>AC Project</p><h1>画面・機能対応表</h1>'
            '<p>画面単位で開き、操作の注釈や手順、条件と検証の範囲を確認できます。対応する項目を特定できない言語のリンクは画面章の先頭を開きます。</p></header>'
            f'<main>{index}<nav aria-label="ロール">{nav}</nav>{"".join(blocks)}</main>')
    (root / "coverage.html").write_text(document("ja", "AC Project · 画面・機能対応表", body), encoding="utf-8")
    print(len(coverage), "register rows")


def load_checks(root):
    import json
    path = root / "source" / "checks.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else []
