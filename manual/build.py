"""Generate the offline role books and coverage registers from the reviewed sources."""

import argparse
import base64
import csv
import html
import json
import re
from collections import OrderedDict
from functools import lru_cache
from pathlib import Path


ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / "source"
CHECKED_COMMIT = "2dbc3249cb863a985b208d9ba250b29021cf38af"
LOCALES = {"en": "English", "ja": "日本語", "ms": "Bahasa Melayu", "id": "Bahasa Indonesia"}
ROLES = {
    "customer": ("Customer", "Customer", "顧客", "Pelanggan", "Pelanggan"),
    "admin": ("HQ Admin", "HQ administrator", "本部管理者", "Pentadbir HQ", "Admin HQ"),
    "contractor": ("Partner", "Service partner", "協力会社", "Rakan kongsi", "Mitra layanan"),
    "technician": ("Technician", "Technician", "技術者", "Juruteknik", "Teknisi"),
}
NEW = {
    "admin-manual-payment": ("admin-billing", "/admin/billing"),
    "admin-payment-result": ("admin-manual-payment", "/admin/billing"),
    "admin-book-internal": ("admin-job", "/admin/jobs?jobId=:id"),
    "admin-book-contractor": ("admin-job", "/admin/jobs?jobId=:id"),
}
UI = {
    "en": ("User manual", "Contents", "Start here", "Workflows", "Screens and functions", "Where to start", "Steps and expected result", "Read the display", "Numbered items", "List and filters", "Fields", "Actions", "Tabs and links", "Status and findings", "Controls and related information", "Back to contents", "Your step", "Screenshot language", "This state could not be photographed. Follow the steps and conditions below.", "This control was unavailable in the photographed state.", "Checked commit"),
    "ja": ("利用者向けマニュアル", "目次", "はじめに", "業務フロー", "画面と機能", "開き方", "手順と完了の確認", "表示の見方", "図の番号", "一覧と絞り込み", "入力欄", "操作", "タブとリンク", "状態と確認事項", "操作・表示項目", "目次へ戻る", "あなたの担当", "画像の表示言語", "この状態の画像は取得できませんでした。本文の手順と条件を確認してください。", "撮影時の状態では利用できませんでした。", "確認コミット"),
    "ms": ("Manual pengguna", "Kandungan", "Mula di sini", "Aliran kerja", "Skrin dan fungsi", "Tempat bermula", "Langkah dan hasil", "Baca paparan", "Item bernombor", "Senarai dan penapis", "Medan", "Tindakan", "Tab dan pautan", "Status dan penemuan", "Kawalan dan maklumat berkaitan", "Kembali ke kandungan", "Langkah anda", "Bahasa tangkapan skrin", "Keadaan ini belum dapat dirakam. Ikut langkah dan syarat di bawah.", "Kawalan ini tidak tersedia untuk keadaan dalam gambar.", "Komit yang disemak"),
    "id": ("Manual pengguna", "Daftar isi", "Mulai di sini", "Alur kerja", "Layar dan fungsi", "Tempat memulai", "Langkah dan hasil", "Membaca tampilan", "Item bernomor", "Daftar dan filter", "Kolom", "Tindakan", "Tab dan tautan", "Status dan temuan", "Kontrol dan informasi terkait", "Kembali ke daftar isi", "Langkah Anda", "Bahasa tangkapan layar", "Kondisi ini belum dapat direkam. Ikuti langkah dan ketentuan di bawah.", "Kontrol ini tidak tersedia pada kondisi dalam gambar.", "Commit yang diperiksa"),
}
LABELS = ("title toc start work screens opening how reading number filters fields actions links status controls back yours photo missing disabled commit").split()
DESCRIPTIONS = {
    "en": {
        "field": "Enter the value for this record. Check required fields and any inline error before submitting.",
        "filter": "Set this filter, then check the list or chart under the new scope. Clear it if a record is missing.",
        "link": "Open this view. Check its heading and record before continuing.",
        "view": "Use this label to identify the scope or current result. Values are for the current selection.",
        "button": "Select this when the procedure calls for it. Check the dialog, notification or updated record before repeating it.",
        "cancel": "Close without submitting the current changes. Check that you have returned to the original record.",
        "toggle": "Change the display option. Confirm the selected option or the newly shown value.",
    },
    "ja": {
        "field": "対象レコードの値を入力します。送信前に必須項目と欄のエラーを確認します。",
        "filter": "条件を選び、一覧やグラフが新しい条件に変わったことを確認します。対象が出ない場合は条件を解除します。",
        "link": "選ぶと関連画面が開きます。移動先の見出しと対象を確認します。",
        "view": "現在の対象や結果を見分ける項目です。表示値は現在の選択条件に対応します。",
        "button": "本文の手順で指定されたときに押します。繰り返す前にダイアログ、通知、更新後のレコードを確認します。",
        "cancel": "変更を送信せずに閉じます。元の対象画面に戻ったことを確認します。",
        "toggle": "表示を切り替えます。選択中の表示や切り替え後の値を確認します。",
    },
    "ms": {
        "field": "Masukkan nilai untuk rekod ini. Semak medan wajib dan ralat pada medan sebelum menghantar.",
        "filter": "Tetapkan penapis dan semak senarai atau carta untuk skop baharu. Kosongkan penapis jika rekod tiada.",
        "link": "Buka paparan ini. Semak tajuk dan rekodnya sebelum meneruskan.",
        "view": "Gunakan label ini untuk mengenal pasti skop atau hasil semasa. Nilai mengikut pilihan semasa.",
        "button": "Pilih apabila langkah memerlukannya. Semak dialog, pemberitahuan atau rekod sebelum mengulanginya.",
        "cancel": "Tutup tanpa menghantar perubahan. Pastikan anda kembali ke rekod asal.",
        "toggle": "Tukar pilihan paparan dan semak pilihan atau nilai yang dipaparkan.",
    },
    "id": {
        "field": "Masukkan nilai untuk data ini. Periksa kolom wajib dan pesan kesalahan sebelum mengirim.",
        "filter": "Tetapkan filter lalu periksa daftar atau grafik untuk cakupan baru. Bersihkan filter jika data hilang.",
        "link": "Buka tampilan ini. Periksa judul dan data tujuan sebelum melanjutkan.",
        "view": "Gunakan label ini untuk mengenali cakupan atau hasil saat ini. Nilai mengikuti pilihan sekarang.",
        "button": "Pilih saat langkah memerlukannya. Periksa dialog, notifikasi, atau data yang diperbarui sebelum mengulangi.",
        "cancel": "Tutup tanpa mengirim perubahan. Pastikan Anda kembali ke data asal.",
        "toggle": "Ubah pilihan tampilan. Periksa pilihan atau nilai yang baru ditampilkan.",
    },
}
PORTAL_STEP = {
    "en": "Select the marked role application. Its sign-in page opens.",
    "ja": "番号が付いたロールのカードを押します。そのアプリのサインイン画面が開きます。",
    "ms": "Pilih aplikasi peranan yang ditanda. Skrin log masuknya akan terbuka.",
    "id": "Pilih aplikasi peran yang ditandai. Halaman masuknya terbuka.",
}
AUTH_STEPS = {
    "login-select-toggle": ("select", "Choose the language of this sign-in screen.", "サインイン画面の言語を選びます。", "Pilih bahasa skrin log masuk.", "Pilih bahasa layar masuk."),
    "username": ("input", "Enter the email address registered with your organization.", "所属先に登録したメールアドレスを入力します。", "Masukkan e-mel yang didaftarkan dengan organisasi.", "Masukkan email yang terdaftar pada organisasi."),
    "password": ("input", "Enter the password. It is hidden by default.", "パスワードを入力します。初期状態では文字が隠れます。", "Masukkan kata laluan. Aksara disembunyikan secara lalai.", "Masukkan kata sandi. Karakter disembunyikan secara bawaan."),
    "password-show-password": ("button", "Show or hide what you typed.", "入力したパスワードの表示と非表示を切り替えます。", "Tunjukkan atau sembunyikan teks yang ditaip.", "Tampilkan atau sembunyikan teks yang diketik."),
    "kc-login": ("button", "Submit the form and check the resulting page or error.", "フォームを送信し、遷移先または画面のエラーを確認します。", "Hantar borang dan semak skrin seterusnya atau ralat.", "Kirim formulir dan periksa layar berikutnya atau pesan kesalahan."),
    "otp": ("input", "Enter the current code from your registered authenticator.", "登録した認証アプリの現在のコードを入力します。", "Masukkan kod semasa daripada pengesah berdaftar.", "Masukkan kode terbaru dari aplikasi autentikasi terdaftar."),
}
AUTH_LANGUAGE = {"en": "Language", "ja": "言語", "ms": "Bahasa", "id": "Bahasa"}
FALLBACK_AUTH = {
    "en": ("Email address", "Password", "Sign in", "Forgot password?"),
    "ja": ("メールアドレス", "パスワード", "サインイン", "パスワードをお忘れですか？"),
    "ms": ("Alamat e-mel", "Kata laluan", "Log masuk", "Lupa kata laluan?"),
    "id": ("Alamat email", "Kata sandi", "Masuk", "Lupa kata sandi?"),
}
# Archived production-mode sign-in at 1440×980. Used only until a role-specific capture is available.
FALLBACK_AUTH_RECTS = ([496, 512, 448, 36], [496, 600, 447, 36], [496, 689, 448, 36], [496, 641, 125, 18])
TABLE_TYPES = {"buttons": "button", "fields": "input", "links": "a", "results": "h3"}
FEATURE_REASONS = {
    "en": "For conditions and untested branches, use the separate coverage register supplied with the manual.",
    "ja": "条件付き表示と未確認の分岐は、配布元の画面・機能対応表で確認できます。",
    "ms": "Lihat daftar liputan yang dibekalkan untuk syarat dan cabang yang belum diuji.",
    "id": "Lihat daftar cakupan yang disertakan untuk kondisi dan cabang yang belum diuji.",
}
FLOW_BRANCH = {
    "en": ("Internal assignment", "Contractor delivery", "Customer payment", "Payment received outside the app", "Confirm the handoff"),
    "ja": ("社内で割り当て", "協力会社へ委託", "顧客が支払う", "アプリ外の入金", "引き継ぎ後の確認"),
    "ms": ("Tugasan dalaman", "Kerja rakan kongsi", "Bayaran pelanggan", "Bayaran di luar aplikasi", "Sahkan penyerahan"),
    "id": ("Penugasan internal", "Pengerjaan mitra", "Pembayaran pelanggan", "Pembayaran di luar aplikasi", "Konfirmasi serah terima"),
}


def read_json(name, default=None):
    path = SOURCE / f"{name}.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else default


DATA = {locale: read_json(locale) for locale in LOCALES}
UPDATES = read_json("updates")
READING = read_json("reading")
MARKER_NOTES = read_json("marker-notes", {})
WORKFLOW = read_json("workflows")
CAPTURES = read_json("captures", {})
ARCHIVE_MARKS = read_json("archive-marks", {})
STRINGS = read_json("labels", {})
STYLE = (ROOT / "manual.css").read_text(encoding="utf-8")


def esc(text):
    return html.escape(str(text), quote=True)


def translate_markup(text, lang, role):
    labels = STRINGS.get(lang, {})
    text = re.sub(r"\[\[([^\]]+)\]\]", lambda m: f'<strong>{esc(labels.get(m[1], m[1]))}</strong>', text or "")
    return text.replace("{app}", esc(ROLES[role][0])).replace("{role}", role)


def name_of(role, lang):
    return ROLES[role][1 + list(LOCALES).index(lang)]


def link(anchor, text):
    return f'<a href="#{esc(anchor)}">{esc(text)}</a>'


def document(lang, title, body, embed=False):
    style = f"<style>{STYLE}</style>" if embed else '<link rel="stylesheet" href="manual.css">'
    return (f'<!doctype html>\n<html lang="{lang}"><head><meta charset="utf-8">'
            f'<meta name="viewport" content="width=device-width, initial-scale=1"><title>{esc(title)}</title>'
            f'{style}</head><body>{body}</body></html>\n')


def set_captions(screen, key, lang, role):
    is_role_specific = key in ("common-portal", "common-sign-in")
    capture_key = f"{key}-{role}" if is_role_specific else key
    candidates = CAPTURES.get(capture_key, {})
    photo = candidates.get(lang)
    if photo and photo.get("actual") != lang:
        photo = None
    if key == "common-portal":
        photo = candidates.get("en", photo)
    if not photo and key in NEW | {"common-sign-in": ""}:
        photo = next((candidates.get(code) for code in LOCALES if candidates.get(code)), None)
    if photo:
        return photo
    old = screen.get("photo")
    if not old:
        return None
    actual = old["file"].split("/")[-1].split("-")[0]
    marks = [{**item, "type": "archive"} for item in old["marks"]]
    marks.extend(ARCHIVE_MARKS.get(old["file"], {}).get(key, ()))
    if key == "common-sign-in":
        marks = [{"label": label, "rect": rect, "type": "input" if i < 2 else "button",
                  "stable": ("username", "password", "kc-login", "password-recovery")[i]}
                 for i, (label, rect) in enumerate(zip(FALLBACK_AUTH[actual], FALLBACK_AUTH_RECTS))]
    return {**old, "actual": actual, "items": marks, "archive": True}


@lru_cache(maxsize=None)
def image_data(file):
    path = ROOT / file
    kind = "png" if path.suffix == ".png" else "jpeg"
    return f"data:image/{kind};base64,{base64.b64encode(path.read_bytes()).decode('ascii')}"


def owner_of(key):
    return key.split("-", 1)[0]


def section_data(key, lang):
    known = DATA[lang]["screens"]
    if key in NEW:
        parent, route = NEW[key]
        base = {"role": owner_of(key), "route": route, "table": {}, "limits": [], "parent": parent}
    else:
        base = known[key]
    if key == "common-reset":
        base = {**base, "title": {"en": "Reset your password", "ja": "パスワードを再設定", "ms": "Tetapkan semula kata laluan", "id": "Atur ulang kata sandi"}[lang]}
    return {**base, **UPDATES.get(key, {}).get(lang, {})}


def get_title(key, lang):
    return section_data(key, lang)["title"]


def sort_key(item):
    x, y, *_ = item["rect"]
    return (y // 25, x, y)


def panel_kind(item):
    label, kind = item["label"], item.get("type")
    if kind in ("a", "tab", "link"):
        return "links"
    if kind in ("input", "select", "textarea", "combobox", "radio", "switch"):
        return "fields"
    if kind in ("h1", "h2", "h3", "h4", "img", "figure", "dt", "status") or kind == "archive":
        return "status"
    if re.search(r"(?i)^(sort|filter|search|all|検索|並べ替え|絞り込み|semua|tapis|urut|cari)", label):
        return "filters"
    return "actions"


def mark_items(key, photo):
    useful = []
    found = set()
    for item in photo["items"]:
        identity = (item["label"], item.get("type"), tuple(item["rect"]))
        if identity in found or not item["label"]:
            continue
        found.add(identity)
        if key == "common-portal" and item.get("type") != "a":
            continue
        if key == "admin-payment-result":
            _, y, _, _ = item["rect"]
            if not (465 <= y <= 631 and item["rect"][0] >= 630):
                continue
        useful.append(item)
    return useful


def split_panels(items, key):
    if key in ("common-portal", "common-sign-in", "common-reset", "common-otp"):
        return [("number", sorted(items, key=sort_key))]
    if key in ("admin-manual-payment", "admin-book-internal", "admin-book-contractor"):
        return [("actions", sorted(items, key=sort_key))]
    if key == "admin-payment-result":
        return [("status", sorted(items, key=sort_key))]
    groups = OrderedDict()
    for item in sorted(items, key=sort_key):
        groups.setdefault(panel_kind(item), []).append(item)
    result = []
    for kind, members in groups.items():
        # A crop becomes crowded as targets spread vertically or grow in count. Start a new crop
        # at each boundary and keep the remaining items for the next crop.
        chunk = []
        for item in members:
            if chunk and (len(chunk) >= 7 or item["rect"][1] - chunk[0]["rect"][1] > 500):
                result.append((kind, chunk))
                chunk = []
            chunk.append(item)
        if chunk:
            result.append((kind, chunk))
    return result


def crop_bounds(items, photo, key):
    width, height = photo["width"], photo["height"]
    if not items:
        return (0, 0, width, height)
    if key in ("common-sign-in", "common-reset", "common-otp", "admin-manual-payment",
               "admin-book-internal", "admin-book-contractor") and photo.get("bounds"):
        x, y, w, h = photo["bounds"]
        pad = 12
        return (max(0, x-pad), max(0, y-pad), min(width, x+w+pad), min(height, y+h+pad))
    if photo.get("archive") and all(item.get("type") == "archive" for item in items):
        # Archived photographs retain surrounding UI so the original crop is still identifiable.
        return (0, 0, width, height)
    margin = 24 if key == "common-portal" else 32
    left = max(0, min(item["rect"][0] for item in items) - margin)
    right = min(width, max(item["rect"][0] + item["rect"][2] for item in items) + margin)
    top = max(0, min(item["rect"][1] for item in items) - margin)
    bottom = min(height, max(item["rect"][1] + item["rect"][3] for item in items) + margin)
    return left, top, right, bottom


def intersects(left, right):
    x, y, w, h = left
    a, b, c, d = right
    return x < a+c and a < x+w and y < b+d and b < y+h


def description(item, key, lang, ui, actual=None):
    stable, label = item.get("stable", ""), item["label"]
    if key == "common-portal":
        return PORTAL_STEP[lang]
    if stable in AUTH_STEPS and key.startswith("common-"):
        return AUTH_STEPS[stable][1 + list(LOCALES).index(lang)]
    if "reset-credentials" in stable or stable == "password-recovery":
        names = {"en": "Continue with the password reset instructions.", "ja": "パスワードの再設定手順に進みます。", "ms": "Teruskan ke langkah tetapan semula kata laluan.", "id": "Lanjutkan ke langkah pengaturan ulang kata sandi."}
        return f'<a href="#common-reset">{esc(names[lang])}</a>'
    if item.get("disabled"):
        return esc(ui["disabled"])
    labels = STRINGS.get(actual or lang, {})
    for english, notes in MARKER_NOTES.get(key, {}).items():
        if label == labels.get(english, english):
            return esc(notes[list(LOCALES).index(lang)])
    if item.get("text"):
        return esc(item["text"])
    cancel = {"en": ("Cancel", "Close"), "ja": ("キャンセル", "閉じる"), "ms": ("Batal", "Tutup"), "id": ("Batal", "Tutup")}
    if label in cancel[lang]:
        kind = "cancel"
    else:
        kind = {"fields": "field", "actions": "button", "status": "view", "filters": "filter", "links": "link"}[panel_kind(item)]
        if item.get("type") in ("switch", "radio"):
            kind = "toggle"
    return esc(DESCRIPTIONS[lang][kind])


class Book:
    def __init__(self, role, lang):
        self.role, self.lang = role, lang
        self.ui = dict(zip(LABELS, UI[lang], strict=True))
        self.screens = [
            name for name, section in DATA[lang]["screens"].items()
            if section["role"] in ("common", role)
        ]
        for child, (parent, _) in NEW.items():
            if owner_of(child) == role:
                self.screens.insert(self.screens.index(parent) + 1, child)
        self.images = {}
        self.controls = {}

    def svg(self, key, photo, group, numbered, count):
        x0, y0, x1, y1 = crop_bounds([v for _, v in numbered], photo, key)
        width, height = x1-x0, y1-y0
        margin = 25 if numbered else 0
        image_id = self.images.setdefault(photo["file"], f"image-{len(self.images)+1}")
        clip_id = f"{key}-clip-{count}"
        fig_title = f"{key}-caption-{count}"
        clips = f'<clipPath id="{clip_id}"><rect x="{x0}" y="{y0}" width="{width}" height="{height}"/></clipPath>'
        graph = [f'<defs>{clips}</defs><use href="#{image_id}" clip-path="url(#{clip_id})"/>']
        occupied = [tuple(node["rect"]) for node in photo["items"]]
        for no, item in numbered:
            x, y, w, h = item["rect"]
            color = {"fields": "#125275", "actions": "#8b3211", "filters": "#553284",
                     "links": "#125d45", "status": "#3b4650", "number": "#8b3211"}[group]
            options = [
                (x-24, y), (x+w+4, y), (x+3, y-18), (x+3, y+h+4),
                (x+w-22, y-18), (x+w-22, y+h+4),
            ]
            label_w, label_h = 21, 14
            for tx, ty in options:
                in_crop = tx >= x0-12 and tx+label_w <= x1+12 and y0 <= ty <= y1-label_h
                if in_crop and not any(intersects((tx, ty, label_w, label_h), other) for other in occupied):
                    break
            else:
                tx = x0 + 3 + 25 * ((no-numbered[0][0]) % len(numbered))
                ty = y0 - 20
                graph.append(f'<path d="M{tx+10} {ty+14}L{x} {y-2}" stroke="{color}" stroke-width="1" stroke-dasharray="3 2" fill="none"/>')
            occupied.append((tx, ty, label_w, label_h))
            graph.append(
                f'<rect class="target" x="{x-2}" y="{y-2}" width="{w+4}" height="{h+4}" rx="3" stroke="{color}"/>'
                f'<rect class="keytab" x="{tx}" y="{ty}" width="{label_w}" height="{label_h}" rx="3" fill="{color}"/>'
                f'<text class="figure-number" x="{tx+10.5}" y="{ty+11}" data-number="{no}">{no}</text>'
            )
        title = get_title(key, self.lang)
        actual = photo.get("actual", self.lang)
        locale_caption = f" · {self.ui['photo']} {LOCALES.get(actual, actual)}" if actual != self.lang else ""
        caption = f"{title} · {self.ui[group]}{locale_caption}"
        view = f'{x0-12} {y0-margin} {width+24} {height+margin+4}'
        dimensions = f'width="{width+24}" height="{height+margin+4}"'
        return (f'<figure class="panel"><svg class="shot" viewBox="{view}" {dimensions} role="img" '
                f'aria-labelledby="{fig_title}">{"".join(graph)}</svg>'
                f'<figcaption id="{fig_title}">{esc(caption)}</figcaption>')

    def figure(self, key, photo):
        if not photo:
            return f'<p class="condition">{esc(self.ui["missing"])}</p>'
        items = mark_items(key, photo)
        panels = split_panels(items, key) if items else [("status", [])]
        rendered = []
        n = 0
        for count, (group, targets) in enumerate(panels, 1):
            numbered = [(i, item) for i, item in enumerate(targets, n+1)]
            n += len(numbered)
            for no, item in numbered:
                self.controls.setdefault(key, {}).setdefault(item["label"], f"{key}-control-{no}")
            graphic = self.svg(key, photo, group, numbered, count)
            notes = "".join(
                f'<li id="{key}-control-{no}"><span class="ref-number" aria-hidden="true">{no}</span>'
                f'<strong>{esc(AUTH_LANGUAGE[self.lang] if item.get("stable") == "login-select-toggle" else item["label"])}</strong> '
                f'{description(item, key, self.lang, self.ui, photo.get("actual"))}</li>' for no, item in numbered
            )
            legend = f'<ol class="callouts" start="{numbered[0][0]}">{notes}</ol>' if notes else ""
            rendered.append(f"{graphic}{legend}</figure>")
        return "".join(rendered)

    def details(self, key, table):
        remaining = []
        numbered = self.controls.get(key, {})
        ui_names = {"fields": "fields", "links": "links", "buttons": "actions", "results": "status"}
        for kind, items in table.items():
            unique = {item["label"]: item for item in items if item["label"] not in numbered}
            if not unique:
                continue
            lis = []
            for j, item in enumerate(unique.values(), 1):
                label = item["label"]
                anchor = f"{key}-{kind}-{j}"
                self.controls.setdefault(key, {})[label] = anchor
                note = description({**item, "type": TABLE_TYPES[kind]}, key, self.lang, self.ui)
                lis.append(f'<li id="{anchor}"><strong>{esc(label)}</strong> {note}</li>')
            remaining.append(f'<h4>{esc(self.ui[ui_names[kind]])}</h4><ul class="additional">{"".join(lis)}</ul>')
        if not remaining:
            return ""
        return f'<div class="controls"><h4>{esc(self.ui["controls"])}</h4>{"".join(remaining)}</div>'

    def section(self, key):
        lang, role, ui = self.lang, self.role, self.ui
        section = section_data(key, lang)
        opening = section.get("opening", "")
        if section.get("parent"):
            parent = section["parent"]
            opening = f'{esc(ui["opening"])} · {link(parent, get_title(parent, lang))}'
        body = translate_markup(section.get("body", section.get("procedure", "")), lang, role)
        body = body if body.startswith("<ol>") else f'<p>{body}</p>'
        reading = READING.get(key, {}).get(lang)
        read_html = f'<h4>{esc(ui["reading"])}</h4><p>{esc(reading)}</p>' if reading else ""
        condition = "".join(f'<p class="condition">{esc(line)}</p>' for line in section.get("limits", []))
        route = section.get("route", "")
        route_html = f'<p class="route"><code>{esc(route)}</code></p>' if route else ""
        figure = self.figure(key, set_captions(section, key, lang, role))
        controls = self.details(key, section.get("table", {}))
        return (f'<section id="{key}" class="screen"><h3>{esc(section["title"])}</h3>'
                f'{f"<p class=context>{opening}</p>" if opening else ""}{route_html}'
                f'<h4>{esc(ui["how"])}</h4>{body}{read_html}{figure}{condition}{controls}'
                f'<p class="nav-back">{link("toc", ui["back"])}</p></section>')

    def own_step(self, target, action):
        role = owner_of(target)
        title = get_title(target, self.lang)
        owner = name_of(role, self.lang)
        own = role == self.role
        state = f'<span class="you">{esc(self.ui["yours"])}</span>' if own else ""
        screen = link(target, title) if own else esc(title)
        return f'<li class="flow-step{" own" if own else ""}"><strong>{esc(owner)} · {screen}</strong>{state}<p>{esc(action)}</p></li>'

    def flow(self, flow):
        lang = self.lang
        key = flow["id"].removeprefix("flow-")
        additions = WORKFLOW.get(key, {})
        phases = FLOW_BRANCH[lang]
        arrow = '<li class="arrow" aria-hidden="true">↓</li>'

        def customized(*steps):
            return arrow.join(self.own_step(additions[s]["target"], additions[s]["text"][lang]) for s in steps)

        def adopted(*indices):
            return arrow.join(self.own_step(flow["steps"][i]["target"], flow["steps"][i]["action"]) for i in indices)

        def branches(head_left, left, head_right, right):
            return (f'<li class="branch"><div><h4>{esc(head_left)}</h4><ol>{left}</ol></div>'
                    f'<div><h4>{esc(head_right)}</h4><ol>{right}</ol></div></li>')

        if key == "maintenance":
            body = (customized("send", "decision") + arrow +
                    branches(phases[0], customized("internal"), phases[1], customized("external", "offer", "schedule")) +
                    arrow + customized("accept", "finish"))
        elif key == "completion":
            body = (customized("check", "submit") + arrow +
                    branches(phases[0], customized("hq"), phases[1], customized("partner")) +
                    arrow + customized("customer"))
        elif key == "billing":
            body = (adopted(0, 1) + arrow +
                    branches(phases[2], adopted(2), phases[3], customized("manual")) + arrow + adopted(3))
        else:
            body = customized(*additions) if additions else adopted(*range(len(flow["steps"])))
        return f'<section class="flow" id="{flow["id"]}"><h3>{esc(flow["title"])}</h3><ol class="flow-steps">{body}</ol></section>'

    def html(self):
        lang, role, ui = self.lang, self.role, self.ui
        screens = "".join(self.section(key) for key in self.screens)
        flowdata = [f for f in DATA[lang]["flows"] if any(owner_of(step["target"]) == role for step in f["steps"])]
        flows = "".join(self.flow(flow) for flow in flowdata)
        flow_toc = "".join(f'<li>{link(flow["id"], flow["title"])}</li>' for flow in flowdata)
        role_toc = "".join(f'<li>{link(key, get_title(key, lang))}</li>' for key in self.screens if owner_of(key) == role)
        common_toc = "".join(f'<li>{link(key, get_title(key, lang))}</li>' for key in self.screens if owner_of(key) == "common")
        guides = DATA[lang]["guides"]
        guide = guides[role]["html"]
        introductions = re.findall(r"<p>.*?</p>", guides["common"]["html"], re.S)
        common_guide = "".join(introductions[:2])
        entry_steps = ("common-portal", "common-sign-in", "common-preferences", "common-reset", "common-signed-out", "common-notifications")
        common_guide += "<ol>" + "".join(f"<li>{link(key, get_title(key, lang))}</li>" for key in entry_steps) + "</ol>"
        guide = re.sub(r'<p><a href="#common-examples">.*?</a></p>', "", guide)
        summary = f'<section class="guide" id="common-examples"><h2>{esc(ui["start"])}</h2>{common_guide}</section>'
        summary += f'<section class="guide" id="{role}-examples"><h2>{esc(guides[role]["title"])}</h2>{guide}</section>'
        entry = f'<header class="cover"><p>AC Project · {esc(LOCALES[lang])}</p><h1>{esc(ui["title"])}<small>{esc(name_of(role, lang))}</small></h1><p>{esc(ui["commit"])} <code>{CHECKED_COMMIT}</code></p></header>'
        toc = (f'<nav class="toc" id="toc" aria-label="{esc(ui["toc"])}"><h2>{esc(ui["toc"])}</h2>'
               f'<p>{link("common-portal", get_title("common-portal", lang))} · {link("common-sign-in", get_title("common-sign-in", lang))}'
               f' · {link(f"{role}-examples", guides[role]["title"])}</p>'
               f'<h3>{esc(ui["work"])}</h3><ul>{flow_toc}</ul>'
               f'<div class="toc-grid"><section><h3>{esc(ui["start"])}</h3><ul>{common_toc}</ul></section>'
               f'<section><h3>{esc(ui["screens"])}</h3><ul>{role_toc}</ul></section></div></nav>')
        library = "".join(self.asset(file, key) for file, key in self.images.items())
        definitions = f'<svg class="image-library" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><defs>{library}</defs></svg>'
        body = f'{definitions}{entry}<main>{toc}{summary}{flows}<h2>{esc(ui["screens"])}</h2>{screens}<p>{esc(FEATURE_REASONS[lang])}</p></main>'
        return document(lang, f'AC Project · {name_of(role, lang)} · {ui["title"]}', body, embed=True)

    @staticmethod
    def asset(file, ident):
        # Each book embeds its own photographs, allowing it to be sent as a single HTML file.
        image = CAPTURE_FILE_INFO.get(file, LEGACY_FILE_INFO.get(file))
        return f'<image id="{ident}" width="{image[0]}" height="{image[1]}" href="{image_data(file)}"/>'


CAPTURE_FILE_INFO = {item["file"]: (item["width"], item["height"])
                     for shots in CAPTURES.values() for item in shots.values()}
LEGACY_FILE_INFO = {photo["file"]: (photo["width"], photo["height"])
                    for content in DATA.values() for node in content["screens"].values()
                    if (photo := node.get("photo"))}


def index_page():
    cells = []
    for role in ROLES:
        heading = name_of(role, "ja")
        row = [f'<th scope="row">{esc(heading)} <small lang="en">{esc(ROLES[role][0])}</small></th>']
        for lang in LOCALES:
            row.append(f'<td><a href="{role}/{lang}.html">HTML</a> · <a href="{role}/{lang}.pdf">PDF</a></td>')
        cells.append(f'<tr>{"".join(row)}</tr>')
    headings = "".join(f'<th scope="col" lang="{lang}">{esc(label)}</th>' for lang, label in LOCALES.items())
    body = (f'<header class="cover"><p>AC Project</p><h1>利用者向けマニュアル</h1>'
            f'<p>ロールと言語を選択すると、そのロールだけの冊子が開きます。各HTML・PDFは単独で配布できます。</p></header>'
            f'<main><table class="register"><caption>ロール別マニュアル / Role manuals</caption>'
            f'<thead><tr><th scope="col">ロール</th>{headings}</tr></thead><tbody>{"".join(cells)}</tbody></table>'
            f'<p><a href="coverage.html">画面・機能対応表</a> · <a href="coverage.csv">CSV</a> · <a href="verification.html">確認結果と未確認項目</a></p></main>')
    (ROOT / "index.html").write_text(document("ja", "AC Project · 利用者向けマニュアル", body), encoding="utf-8")


def selected():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--role", choices=ROLES)
    parser.add_argument("--locale", choices=LOCALES)
    return parser.parse_args()


def main():
    args = selected()
    books = {}
    for role in ([args.role] if args.role else ROLES):
        folder = ROOT / role
        folder.mkdir(exist_ok=True)
        for lang in ([args.locale] if args.locale else LOCALES):
            book = Book(role, lang)
            output = folder / f"{lang}.html"
            content = book.html()
            if not output.is_file() or output.read_text(encoding="utf-8") != content:
                output.write_text(content, encoding="utf-8")
            books[role, lang] = book
            print(role, lang, len(book.screens), "screens", len(book.images), "photographs")
    if not args.role and not args.locale:
        from register import build_register
        index_page()
        build_register(ROOT, books, ROLES, LOCALES, get_title, set_captions, section_data, NEW, document)


if __name__ == "__main__":
    main()
