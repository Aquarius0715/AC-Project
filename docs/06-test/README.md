# テスト一覧チェックシート

このフォルダの CSV は、このリポジトリで行っているテストの一覧と結果です。`scripts/test_checklist.py` がテストファイルと実行結果から作ります。手で編集するのは 担当者・備考 の列だけです（どの実行も結果を出していない行は、結果・実施日も手で書けます）。手元に新しい実行結果がない行は、前回の結果・実施日・根拠をそのまま残します。

| ファイル | Sheets のページ | 中身 |
| --- | --- | --- |
| `test-checklist.csv` | 一覧 | 区分と対象ごとに 1 行: 結果、実施済み / 不合格 / スキップ / 未実施 の件数、カバレッジ、根拠、実行コマンド |
| `coverage.csv` | カバレッジ | Go (パッケージごとの文)、Web (ワークスペースごとの行・文・関数・分岐)、iOS (モジュールごとの行・関数)、E2E (アプリごとの画面と操作、ロールごとの要件) |
| `sheets/01-go-unit.csv` … `09-static.csv` | Go ユニット … 静的チェック | テスト 1 件ごとに 1 行 (Go のテスト関数、Vitest のケース、E2E、iOS、負荷テストのシナリオ、静的チェックの各ツール) |
| `sheets/10-e2e-controls.csv` | E2E 操作 | E2E の実行中に画面に出た操作 (ボタン、リンク、入力欄、タブなど) 1 つごとに 1 行: アプリ、画面、種類、名前、操作済み / 未操作 / 対象外 |
| `sheets/11-e2e-requirements.csv` | E2E 要件 | 機能要件 (`docs/01-requirements` の FR-…) 1 つごとに 1 行: それを名指しする E2E のテストファイルと、その最新の結果 |
| `sheets/12-security-codeql.csv` … `20-security-secrets.csv` | セキュリティ CodeQL … セキュリティ secret scanning | セキュリティテストのツールごとに 1 ページ。ツールが検査する項目ごとに 1 行 (IR943): CodeQL はクエリ、gosec・ESLint security・zizmor・hadolint はルール (コードでの抑止の数つき)、Dependabot・govulncheck・npm audit は依存パッケージ、secret scanning は未解決アラートとプッシュ保護 |
| `sheets/21-security-dast.csv` | セキュリティ DAST (OWASP ZAP) | ブラックボックスの脆弱性検査 (`dast.yml`) の対象 (4 つのアプリ、ポータル、サインイン画面) ごとに 1 行 (受容していない High・Medium のアラートがなければ実施済み)、続けて ZAP の受動・能動の検査ルールごとに 1 行 (IR943) |
| `sheets/22-security-dast-alerts.csv` | セキュリティ DAST アラート | ZAP のアラート 1 件 (対象・リスク・種類) ごとに 1 行: CWE、件数、例の URL。High・Medium は要対応、Low・Informational は確認 |

## 結果の決め方

- **実施済み**: 実行がそのテストの合格を出した。どの実行を根拠にしたかは「根拠」列にある。
  - ローカル実行 (`run`): Go・Vitest・iOS ユニット。今の作業ツリーで実行する。
  - CI: main の最新の CI。ジョブが成功していれば、そのコミットにあるテストはすべて合格している。ローカル実行がない区分と、静的チェックに使う。CI のログには 1 件ごとの結果がないので、テストの中でスキップしたもの (Go の `t.Skip` など) も実施済みに数える。スキップを分けたいときは `run` でローカルに流す。
  - 毎晩の E2E (`e2e.yml`) のログ: テスト 1 件ごとの結果。共通 (shared) のテストは 4 つのアプリで流れる。
  - 毎晩の iOS UI (`ios-ui.yml`): 失敗したジョブは結果ファイル (xcresult) からテスト 1 件ごとに読む。成功したジョブは全件合格。ただし `XCTSkip` で開発スタックを待つ Live 系のテストはスキップとする。
  - セキュリティテスト: CodeQL・Dependabot・secret scanning は `fetch` が GitHub API から読む main の未解決アラート (0 件で実施済み、1 件以上で不合格)。gosec・ESLint security・zizmor・hadolint は main の CI のジョブ。govulncheck と npm audit はネットワークが要るので `run --only security` がローカルで流す。
  - DAST: `fetch` が最新の `dast.yml` の実行から ZAP のレポート (成果物 `dast-reports`) を取る (`--dast-run ID` でその実行)。
  - 項目の一覧 (IR943, `scripts/security_items.py`): リポジトリが固定する版のツールから読む。gosec は golangci-lint の gosec モジュールのルール一覧、ESLint は `--print-config` で有効なルール、zizmor と hadolint は CI が入れる版のドキュメント、CodeQL は main の最新の解析 (SARIF) のクエリ、ZAP は `dast.yml` が保存する検査ルール (`dast-reports/rules/`)。zizmor のネットワークが要る監査は、CI が `--offline` で流すのでスキップ。一覧を読めないときは前回の行が残る。
- **不合格** と **スキップ**: その実行での結果。
- **未実施**: どの実行も通っていない。新しく足したテストや、負荷テスト (手動で起動するもの) がこれにあたる。
- E2E のカバレッジは **画面** で数える。各アプリの画面 (Next.js の `page.tsx`、404 用の catch-all は除く) のうち、E2E の実行中にブラウザが開いた画面の割合。URL で開いた画面も、クリックやリダイレクトでたどり着いた画面も数える (`e2e/fixtures/visits.ts` が記録し、`e2e/fixtures/screens.ts` が実行の最後にログへ 1 アプリ 1 行で書く)。開いていない画面は「計測元」列に並ぶ。
- E2E の **操作** は、実行中に画面に出た操作のうち、テストがクリック・入力・変更したものの割合 (`e2e/fixtures/controls.ts` が各ページで記録し、実行の最後に `test-results/e2e-coverage/controls.json` にまとめる。CI は `e2e-coverage` の成果物として残し、`fetch` が取る)。
  - 操作は アプリ・画面・種類・名前 で 1 つと数える。名前が画面の文言 (英語の辞書のキー、または「Alerts 3」のように文言と件数) ならその文言、`Rename {name}` のように文言から作った名前ならそのキーを名前にする。どちらでもない名前 (一覧の行の機器名や AC 名など、データから来たもの) は、画面と種類ごとに「(データの名前: 一覧の行など)」の 1 つにまとめる。英語以外で表示したページ (言語のテスト) は数えない。サイドバーとヘッダーの操作は、どの画面でも同じなので「(アプリの枠: サイドバーとヘッダー)」にまとめる。名前のない操作は数えない。
  - わざと操作しないもの (デモデータのリセット、デモの時計を進める、支払い、取り消せない削除、メールの送信) は **対象外** とし、理由を備考に書く。決まった名前のものは `scripts/test_checklist.py` の `EXCLUDED_CONTROLS` が対象外にする。それ以外は E2E 操作のページで結果を **対象外** に書き換える。その操作をテストが使うまで、対象外は次の build でも残る。対象外は割合の分母に入れない。
- E2E の **要件** は、機能要件のうち、E2E のテストファイルが名指しする (ファイルのどこかに `FR-C01` のように書く。`FR-T10–FR-T13` のような範囲も数える) ものの割合。その要件のテストが最新の E2E で 1 件でも不合格なら **不合格**、合格があれば **実施済み**、テストがなければ **テストなし**。取り下げた要件 (優先度が「—」) は **対象外**。
- 一覧の **結果** は、その区分と対象のテストから決める。不合格が 1 件でもあれば **不合格**、全件が未実施なら **未実施**、未実施が一部にあれば **一部実施**、それ以外 (スキップを含む) は **実施済み**。

## 更新のしかた

```sh
python3 scripts/test_checklist.py fetch     # CI の結果を .test-checklist/ci/ に取る (gh)
python3 scripts/test_checklist.py fetch --e2e-run <ID>   # E2E だけ、ブランチで流した実行 (gh workflow run e2e.yml --ref <ブランチ>) から取る
python3 scripts/test_checklist.py run       # ローカルでテストとカバレッジを流す (.test-checklist/local/、30 分ほど)
python3 scripts/test_checklist.py build     # CSV を作り直す (担当者・備考は残る)
python3 scripts/test_checklist.py build --check   # テストの一覧が古ければ exit 1
```

- `run` の Go の部分には、compose の postgres が要る (`docker compose --profile infra up -d postgres`)。開発スタックの API とワーカーは止めておく (止めないと接続数が足りなくなる)。
- `run --only web` のように、一部だけ流すこともできる。
- iOS の部分には Xcode が要る。ない場合は飛ばす。

Sheets に記入した担当者・備考を引き継ぐ手順:

1. Sheets の各ページを CSV でダウンロードする
2. `python3 scripts/test_checklist.py build --merge <CSV> <CSV> …` を実行する
3. できた CSV を Sheets に取り込み直す (Claude に頼めば取り込める)

行は 区分・ファイル・テスト名 の組で突き合わせる (一覧は 区分・対象)。テスト名を変えると、その行の記入は引き継がれない。
