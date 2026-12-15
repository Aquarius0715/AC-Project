"""Generate the offline role books and coverage registers from the reviewed sources."""

import argparse
import base64
import html
import json
import re
import unicodedata
from collections import OrderedDict, defaultdict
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
    "common-reset-sent": ("common-reset", "/realms/ac/login-actions/reset-credentials"),
    "common-reset-email": ("common-reset-sent", "email"),
    "common-reset-change": ("common-reset-email", "/realms/ac/login-actions/action-token"),
    "common-reset-done": ("common-reset-change", "/realms/ac/login-actions/required-action"),
    "customer-unit-confirm": ("customer-unit", "/customer/units/:id"),
    "customer-unit-history": ("customer-unit-confirm", "/customer/units/:id"),
    "customer-unit-attach": ("customer-unit-history", "/customer/units/:id"),
    "contractor-first-assignment": ("contractor-schedule", "/partner/schedule?jobId=:id"),
    "contractor-first-assignment-result": ("contractor-first-assignment", "/partner/schedule?jobId=:id"),
    "contractor-return-report": ("contractor-review", "/partner/jobs/:id/review"),
}
UI = {
    "en": ("User manual", "Contents", "Start here", "Workflows", "Screens and functions", "Where to start", "Steps and expected result", "Read the display", "Numbered items", "List and filters", "Fields", "Actions", "Tabs and links", "Status and findings", "Controls and related information", "Back to contents", "Your step", "Screenshot language", "This state could not be photographed. Follow the steps and conditions below.", "This control was unavailable in the photographed state.", "Checked commit"),
    "ja": ("利用者向けマニュアル", "目次", "はじめに", "業務フロー", "画面と機能", "開き方", "手順と完了の確認", "表示の見方", "図の番号", "一覧と絞り込み", "入力欄", "操作", "タブとリンク", "状態と確認事項", "操作・表示項目", "目次へ戻る", "あなたの担当", "画像の表示言語", "この状態の画像は取得できませんでした。本文の手順と条件を確認してください。", "撮影時の状態では利用できませんでした。", "確認コミット"),
    "ms": ("Manual pengguna", "Kandungan", "Mula di sini", "Aliran kerja", "Skrin dan fungsi", "Tempat bermula", "Langkah dan hasil", "Baca paparan", "Item bernombor", "Senarai dan penapis", "Medan", "Tindakan", "Tab dan pautan", "Status dan penemuan", "Kawalan dan maklumat berkaitan", "Kembali ke kandungan", "Langkah anda", "Bahasa tangkapan skrin", "Keadaan ini belum dapat dirakam. Ikut langkah dan syarat di bawah.", "Kawalan ini tidak tersedia untuk keadaan dalam gambar.", "Komit yang disemak"),
    "id": ("Manual pengguna", "Daftar isi", "Mulai di sini", "Alur kerja", "Layar dan fungsi", "Tempat memulai", "Langkah dan hasil", "Membaca tampilan", "Item bernomor", "Daftar dan filter", "Kolom", "Tindakan", "Tab dan tautan", "Status dan temuan", "Kontrol dan informasi terkait", "Kembali ke daftar isi", "Langkah Anda", "Bahasa tangkapan layar", "Kondisi ini belum dapat direkam. Ikuti langkah dan ketentuan di bawah.", "Kontrol ini tidak tersedia pada kondisi dalam gambar.", "Commit yang diperiksa"),
}
LABELS = ("title toc start work screens opening how reading number filters fields actions links status controls back yours photo missing disabled commit").split()
CANCEL_NOTE = {
    "en": "Close the form without submitting your changes.",
    "ja": "変更を送信せずにフォームを閉じます。",
    "ms": "Tutup borang tanpa menghantar perubahan.",
    "id": "Tutup formulir tanpa mengirim perubahan.",
}
OPEN_NOTE = {
    "en": "Opens {screen}.",
    "ja": "{screen}を開きます。",
    "ms": "Membuka {screen}.",
    "id": "Membuka {screen}.",
}
SEE_NOTE = {
    "en": "See {screen}.",
    "ja": "{screen}の手順を参照してください。",
    "ms": "Lihat {screen}.",
    "id": "Lihat {screen}.",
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
    "kc-login": ("button", "Sign in to open your app’s overview. If a one-time code is required, its entry screen opens first. If sign-in fails, check the error on this form.", "サインインすると自分のアプリの概要が開きます。ワンタイムコードが必要な場合は、先にコードの入力画面が開きます。失敗した場合はこの画面のエラーを確認します。", "Log masuk untuk membuka gambaran keseluruhan aplikasi. Jika kod sekali guna diperlukan, skrin untuk memasukkannya dibuka dahulu. Jika log masuk gagal, semak ralat pada borang ini.", "Masuk untuk membuka ringkasan aplikasi. Jika kode sekali pakai diperlukan, layar untuk memasukkannya terbuka lebih dahulu. Jika gagal masuk, periksa pesan kesalahan pada formulir ini."),
    "otp": ("input", "Enter the current code from your registered authenticator.", "登録した認証アプリの現在のコードを入力します。", "Masukkan kod semasa daripada pengesah berdaftar.", "Masukkan kode terbaru dari aplikasi autentikasi terdaftar."),
}
AUTH_LANGUAGE = {"en": "Language", "ja": "言語", "ms": "Bahasa", "id": "Bahasa"}
RESET_FORMS = {
    "common-reset", "common-reset-sent", "common-reset-email",
    "common-reset-change", "common-reset-done",
}
MARKER_GUIDANCE = {
    "en": {
        "fields": "Use the procedure above to check what goes in this field and whether it is required.",
        "filters": "Check the selected criteria here. If the expected row is missing, clear the filters and look in the list again.",
        "actions": "Check the procedure above for when to use this control and where to confirm the result.",
        "links": "Use the opening steps above to follow this part of the screen or switch its view.",
        "status": "Read this against the item selected on the screen. The procedure above explains which values and states to check.",
    },
    "ja": {
        "fields": "入力する値や必須条件は、上の手順で確認します。",
        "filters": "ここで選択中の条件を確認します。対象が見つからないときは条件を解除して一覧を見直します。",
        "actions": "使う場面と操作後の確認先は、上の手順に沿って確認します。",
        "links": "この位置からの操作や表示の切り替えは、上の手順を参照します。",
        "status": "画面で選んでいる対象と照らし合わせます。確認する値や状態は上の手順を参照します。",
    },
    "ms": {
        "fields": "Semak prosedur di atas untuk nilai yang perlu diisi dan sama ada medan ini wajib.",
        "filters": "Semak kriteria di sini. Jika rekod tiada, kosongkan penapis dan semak senarai semula.",
        "actions": "Semak prosedur di atas untuk masa menggunakan kawalan ini dan tempat menyemak hasilnya.",
        "links": "Ikut langkah di atas untuk membuka bahagian ini atau menukar paparan.",
        "status": "Padankan paparan ini dengan item yang dipilih. Semak nilai dan keadaan mengikut prosedur di atas.",
    },
    "id": {
        "fields": "Lihat prosedur di atas untuk nilai yang perlu diisi dan apakah kolom ini wajib.",
        "filters": "Periksa kriteria di sini. Jika item tidak terlihat, hapus filter lalu periksa daftar kembali.",
        "actions": "Lihat prosedur di atas untuk kondisi penggunaan kontrol dan tempat memeriksa hasilnya.",
        "links": "Ikuti langkah di atas untuk membuka bagian ini atau mengganti tampilan.",
        "status": "Cocokkan informasi ini dengan item yang dipilih. Periksa nilai dan keadaan sesuai prosedur di atas.",
    },
}
FALLBACK_AUTH = {
    "en": ("Email address", "Password", "Sign in", "Forgot password?"),
    "ja": ("メールアドレス", "パスワード", "サインイン", "パスワードをお忘れですか？"),
    "ms": ("Alamat e-mel", "Kata laluan", "Log masuk", "Lupa kata laluan?"),
    "id": ("Alamat email", "Kata sandi", "Masuk", "Lupa kata sandi?"),
}
# Archived production-mode sign-in at 1440×980. Used only until a role-specific capture is available.
FALLBACK_AUTH_RECTS = ([496, 512, 448, 36], [496, 600, 447, 36], [496, 689, 448, 36], [496, 641, 125, 18])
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
CONTROL_OVERRIDES = read_json("control-overrides")
FIGURE_TEXT = {
    "en": ("Full screen", "Area of the screen", "marker"),
    "ja": ("画面全体", "画面の一部", "図の"),
    "ms": ("Skrin penuh", "Kawasan skrin", "penanda"),
    "id": ("Layar penuh", "Bagian layar", "penanda"),
}
DEMO_PHOTO = {"en": "Web demo", "ja": "Webデモ", "ms": "Demo Web", "id": "Demo Web"}


def label_key(label):
    text = unicodedata.normalize("NFKC", label).casefold().strip()
    return re.sub(r"\s+\d+$", "", text.removesuffix("…").removesuffix("...")).strip()


def app_labels():
    dictionaries = {}
    for locale in ("ja", "ms", "id"):
        source = ROOT.parent / "service" / "web" / "shared" / "lib" / f"i18n-{locale}.ts"
        pairs = re.findall(r'^\s*("(?:[^"\\]|\\.)+"):\s*("(?:[^"\\]|\\.)*"),?$', source.read_text(encoding="utf-8"), re.M)
        translations = {json.loads(key): json.loads(value) for key, value in pairs}
        dictionaries[locale] = {**translations, **STRINGS.get(locale, {})}
    return dictionaries


APP_LABELS = app_labels()


def label_aliases():
    aliases = defaultdict(set)
    for locale, dictionary in APP_LABELS.items():
        for english, translated in dictionary.items():
            source, target = label_key(english), label_key(translated)
            if source and target:
                aliases[locale, source].add(target)
                aliases[locale, target].add(source)
    return aliases


LABEL_ALIASES = label_aliases()


def esc(text):
    return html.escape(str(text), quote=True)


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
    if not photo and (key in NEW or key in RESET_FORMS or key == "common-sign-in"):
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
        base = {**base, "parent": "common-sign-in"}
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


def contract_panels(photo, submit_photo, lang):
    groups = []
    for group, source, locale in (("fields", photo, lang), ("actions", submit_photo, submit_photo["actual"])):
        entries = CONTROL_OVERRIDES["admin-contract-create"][locale][group]
        labels = APP_LABELS.get(locale, {})
        items = [{"label": labels.get(label, label), "control": label, "type": kind, "rect": rect}
                 for label, kind, rect in entries]
        if group == "fields":
            groups.extend((("fields", source, items[:2]), ("fields", source, items[2:])))
        else:
            localized = APP_LABELS.get(lang, {})
            for item in items:
                item["legend"] = localized.get(item["control"], item["control"])
            groups.append((group, source, items))
    return groups


def split_panels(items, key):
    if key in RESET_FORMS or key in ("common-portal", "common-sign-in", "common-otp"):
        return [("number", sorted(items, key=sort_key))]
    if key in ("admin-manual-payment", "admin-book-internal", "admin-book-contractor"):
        return [("actions", sorted(items, key=sort_key))]
    if key == "admin-payment-result":
        return [("status", sorted(items, key=sort_key))]
    if key == "technician-unit":
        return [("number", sorted(items, key=sort_key))]
    if key == "customer-unit":
        settings = ("Power", "Set temperature", "Mode", "Fan speed", "Review & send")
        overview, remote = [], []
        for item in sorted(items, key=sort_key):
            (remote if item.get("control") in settings else overview).append(item)
        return [("number", overview), ("actions", remote)]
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


def expand_crop(start, stop, minimum, limit):
    size = min(limit, max(stop - start, minimum))
    start = max(0, min((start + stop - size) // 2, limit - size))
    return start, start + size


def crop_bounds(items, photo, key, context):
    width, height = photo["width"], photo["height"]
    if not items or context == "overview":
        return (0, 0, width, height)
    if (photo.get("demo") or key in RESET_FORMS or key in ("common-sign-in", "common-otp", "admin-manual-payment",
                                    "admin-book-internal", "admin-book-contractor")) and photo.get("bounds"):
        x, y, w, h = photo["bounds"]
        pad = 12
        return (max(0, x-pad), max(0, y-pad), min(width, x+w+pad), min(height, y+h+pad))
    if context is None and photo.get("archive") and all(item.get("type") == "archive" for item in items):
        # Archived photographs retain surrounding UI so the original crop is still identifiable.
        return (0, 0, width, height)
    margin = 24 if key == "common-portal" else 32
    left = max(0, min(item["rect"][0] for item in items) - margin)
    right = min(width, max(item["rect"][0] + item["rect"][2] for item in items) + margin)
    top = max(0, min(item["rect"][1] for item in items) - margin)
    bottom = min(height, max(item["rect"][1] + item["rect"][3] for item in items) + margin)
    if context == "area":
        # Keep neighboring controls and enough of the surrounding panel to identify its location.
        left, right = expand_crop(left, right, round(width * .62), width)
        top, bottom = expand_crop(top, bottom, round(height * .48), height)
        if key in ("customer-air", "technician-monitoring"):
            # Include the chart title at the left and the period/view controls at the right.
            left, right = min(left, 248), width
    return left, top, right, bottom


def intersects(left, right):
    x, y, w, h = left
    a, b, c, d = right
    return x < a+c and a < x+w and y < b+d and b < y+h


def matches_label(label, template):
    parts = re.split(r"\{[^{}]+\}", label_key(template))
    if len(parts) == 1:
        return label_key(label) == parts[0]
    return re.fullmatch(".+?".join(re.escape(part) for part in parts), label_key(label)) is not None


def description(item, key, lang, available, actual):
    stable, label = item.get("stable", ""), item["label"]
    if key == "common-portal":
        return PORTAL_STEP[lang]
    if stable in AUTH_STEPS and key.startswith("common-"):
        return esc(AUTH_STEPS[stable][1 + list(LOCALES).index(lang)])
    if "reset-credentials" in stable or stable == "password-recovery":
        names = {"en": "Continue with the password reset instructions.", "ja": "パスワードの再設定手順に進みます。", "ms": "Teruskan ke langkah tetapan semula kata laluan.", "id": "Lanjutkan ke langkah pengaturan ulang kata sandi."}
        return f'<a href="#common-reset">{esc(names[lang])}</a>'
    labels = APP_LABELS.get(actual, {})
    for control, note in MARKER_NOTES.get(key, {}).items():
        aliases = note.get("aliases", []) if isinstance(note, dict) else []
        if control not in (stable, item.get("control")) and not any(
                matches_label(label, labels.get(name, name)) for name in (control, *aliases)):
            continue
        values = note if isinstance(note, list) else note.get("text")
        target = note.get("target") if isinstance(note, dict) else None
        text = esc(values[list(LOCALES).index(lang)]) if values else ""
        if target:
            screen = get_title(target, lang)
            destination = link(target, screen) if target in available else f'<strong>{esc(screen)}</strong>'
            text += (" " if text else "") + (SEE_NOTE if values else OPEN_NOTE)[lang].format(screen=destination)
        return text
    cancel = {"en": ("Cancel", "Close"), "ja": ("キャンセル", "閉じる"), "ms": ("Batal", "Tutup"), "id": ("Batal", "Tutup")}
    return esc(CANCEL_NOTE[lang]) if label in cancel[actual] else ""


class Book:
    def __init__(self, role, lang):
        self.role, self.lang = role, lang
        self.ui = dict(zip(LABELS, UI[lang], strict=True))
        self.screens = [
            name for name, section in DATA[lang]["screens"].items()
            if section["role"] in ("common", role)
        ]
        for child, (parent, _) in NEW.items():
            if owner_of(child) in ("common", role):
                self.screens.insert(self.screens.index(parent) + 1, child)
        self.images = {}
        self.controls = {}
        self.markers = {}
        self.marker_labels = {}
        self.stable_aliases = {}
        self.observed = {}

    def svg(self, key, photo, group, numbered, count, context):
        x0, y0, x1, y1 = crop_bounds([v for _, v in numbered], photo, key, context)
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
        overview, area, _ = FIGURE_TEXT[self.lang]
        context_caption = f" · {overview if context == 'overview' else area}" if context else ""
        demo_caption = f" · {DEMO_PHOTO[self.lang]}" if photo.get("demo") else ""
        caption = f"{title}{context_caption} · {self.ui[group]}{locale_caption}{demo_caption}"
        view = f'{x0-12} {y0-margin} {width+24} {height+margin+4}'
        dimensions = f'width="{width+24}" height="{height+margin+4}"'
        region = f' data-context="{context}"' if context else ""
        return (f'<figure class="panel"{region}><figcaption id="{fig_title}">{esc(caption)}</figcaption>'
                f'<svg class="shot" viewBox="{view}" {dimensions} role="img" '
                f'aria-labelledby="{fig_title}">{"".join(graph)}</svg>')

    def figure(self, key, photo):
        if not photo:
            return f'<p class="condition">{esc(self.ui["missing"])}</p>'
        items = mark_items(key, photo)
        observed = {item["label"]: None for item in items}
        if key in ("customer-air", "technician-monitoring", "technician-unit", "customer-unit"):
            locale = photo["actual"]
            for label, kind, rect in CONTROL_OVERRIDES[key].get(locale, ()):
                localized = APP_LABELS.get(locale, {}).get(label, label)
                observed[localized] = None
                items = [item for item in items if item["label"] != localized]
                items.append({"label": localized, "control": label, "type": kind, "rect": rect})
            if key == "customer-unit":
                # The fan buttons are described as a single setting in the same row.
                labels = APP_LABELS.get(locale, {})
                fan_buttons = {labels.get(label, label) for label in ("Low", "Mid", "High")}
                items = [item for item in items if item["label"] not in fan_buttons]
        if key == "admin-contract-create":
            # The Malay and Indonesian captures end before the complete submit button.
            submit_photo = photo if self.lang in ("en", "ja") else set_captions(section_data(key, "en"), key, "en", self.role)
            panels = [
                (group, source, self.explain(key, targets, source))
                for group, source, targets in contract_panels(photo, submit_photo, self.lang)
            ]
        elif photo.get("demo"):
            panels = [("number", photo, self.explain(key, sorted(items, key=sort_key), photo))]
        else:
            panels = [(group, photo, targets) for group, targets in split_panels(self.explain(key, items, photo), key)]
        self.observed[key] = observed
        panels = [panel for panel in panels if panel[2]] or [("status", photo, [])]
        focused = (photo.get("demo") and photo.get("bounds")) or key in RESET_FORMS or key in (
            "common-portal", "common-sign-in", "common-otp", "admin-manual-payment",
            "admin-payment-result", "admin-book-internal", "admin-book-contractor",
        )
        rendered = []
        n = 0
        for count, (group, source, targets) in enumerate(panels, 1):
            numbered = [(i, item) for i, item in enumerate(targets, n+1)]
            n += len(numbered)
            for no, item in numbered:
                controls = self.controls.setdefault(key, {})
                markers = self.markers.setdefault(key, {})
                anchor = f"{key}-control-{no}"
                self.marker_labels[anchor] = item.get("legend", item["label"])
                stable = item.get("stable")
                if stable == "password-recovery" or "reset-credentials" in (stable or ""):
                    stable = "reset-link" if key == "common-sign-in" else stable
                if stable:
                    self.stable_aliases.setdefault(key, set()).add(stable)
                for label in dict.fromkeys((item.get("control", item["label"]), stable,
                                            item.get("legend", item["label"]), item["label"])):
                    if not label:
                        continue
                    controls.setdefault(label, anchor)
                markers[anchor] = no
            context = None if len(panels) == 1 and focused else ("overview" if count == 1 else "area")
            graphic = self.svg(key, source, group, numbered, count, context)
            notes = "".join(
                f'<li id="{key}-control-{no}"><span class="ref-number" aria-hidden="true">{no}</span>'
                f'<div><strong>{esc(AUTH_LANGUAGE[self.lang] if item.get("stable") == "login-select-toggle" else item.get("legend", item["label"]))}</strong>'
                f'<p class="control-note">{item["note"]}</p></div></li>' for no, item in numbered
            )
            legend = f'<ol class="callouts" start="{numbered[0][0]}">{notes}</ol>' if notes else ""
            rendered.append(f"{graphic}{legend}</figure>")
        return "".join(rendered)

    def explain(self, key, items, photo):
        actual = photo["actual"]
        types = {"fields": "input", "links": "link", "buttons": "button", "results": "status"}
        archived = {label_key(item["label"]): types[group]
                    for group, rows in section_data(key, actual).get("table", {}).items()
                    for item in rows if group in types}
        enriched = []
        for item in items:
            if item["type"] == "archive":
                item = {**item, "type": archived.get(label_key(item["label"]), "status")}
            note = description(item, key, self.lang, self.screens, actual)
            if not note:
                note = esc(MARKER_GUIDANCE[self.lang][panel_kind(item)])
            enriched.append({**item, "note": note})
        return enriched

    def control_anchor(self, key, label, *, numbered_only=False):
        controls = self.controls.get(key, {})
        marked = self.markers.get(key, {})
        if numbered_only:
            controls = {name: anchor for name, anchor in controls.items() if anchor in marked}
        if label in controls:
            return controls[label]
        wanted = label_key(label)
        normalized = {control: label_key(control) for control in controls}
        candidates = {controls[name] for name, norm in normalized.items() if norm == wanted}
        if not candidates:
            aliases = LABEL_ALIASES.get((self.lang, wanted), ())
            candidates = {controls[name] for name, norm in normalized.items() if norm in aliases}
        return next(iter(candidates)) if len(candidates) == 1 else None

    def procedure(self, key, text):
        lang = self.lang
        labels = APP_LABELS.get(lang, {})
        text = (text or "").replace("{app}", esc(ROLES[self.role][0])).replace("{role}", self.role)

        def reference(screen, label):
            anchor = self.control_anchor(screen, label, numbered_only=True)
            if not anchor:
                return ""
            number = self.markers[screen][anchor]
            prefix = FIGURE_TEXT[lang][2]
            caption = f"{prefix}{number}" if lang == "ja" else f"{prefix} {number}"
            if screen != key:
                title = get_title(screen, lang)
                return f' <a class="figure-ref cross-ref" href="#{esc(anchor)}">{esc(title)} · {esc(caption)}</a>'
            return f' <a class="figure-ref" href="#{esc(anchor)}">{esc(caption)}</a>'

        def explicit(match):
            token = match[1]
            screen, separator, label = token.partition("|")
            if not separator:
                screen, label = key, screen
            anchor = self.control_anchor(screen, label, numbered_only=True)
            display = self.marker_labels.get(anchor, label) if label.startswith(("reset-", "password-")) else labels.get(label, label)
            return f'<strong>{esc(display)}</strong>{reference(screen, label)}'

        # Keep existing links intact and make exact control labels in the original prose clickable.
        text = re.sub(
            r'<a\b[^>]*>.*?</a>|<strong>([^<]+)</strong>',
            lambda m: m[0] + (reference(key, html.unescape(m[1])) if m[1] else ""),
            text, flags=re.S,
        )
        return re.sub(r"\[\[([^\]]+)\]\]", explicit, text)

    def section(self, key):
        lang, ui = self.lang, self.ui
        section = section_data(key, lang)
        opening = section.get("opening", "")
        if section.get("parent"):
            parent = section["parent"]
            opening = f'{esc(ui["opening"])} · {link(parent, get_title(parent, lang))}'
        body = self.procedure(key, section.get("body", section.get("procedure", "")))
        body = body if body.startswith(("<ol>", "<p>")) else f'<p>{body}</p>'
        reading = READING.get(key, {}).get(lang)
        read_html = f'<h4>{esc(ui["reading"])}</h4><p>{esc(reading)}</p>' if reading else ""
        condition = "".join(f'<p class="condition">{esc(line)}</p>' for line in section.get("limits", []))
        return (f'<section id="{key}" class="screen"><h3>{esc(section["title"])}</h3>'
                f'{f"<p class=context>{opening}</p>" if opening else ""}'
                f'<h4>{esc(ui["how"])}</h4>{body}{read_html}{self.figures[key]}{condition}'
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
        self.figures = {key: self.figure(key, set_captions(section_data(key, lang), key, lang, role)) for key in self.screens}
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
    for role in ROLES:
        if args.role is not None and role != args.role:
            continue
        folder = ROOT / role
        folder.mkdir(exist_ok=True)
        for lang in LOCALES:
            if args.locale is not None and lang != args.locale:
                continue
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
