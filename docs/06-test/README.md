# テスト一覧チェックシート

このフォルダの CSV は、このリポジトリで行っているテストの一覧と結果です。`scripts/test_checklist.py` がテストファイルと実行結果から作ります。手で編集するのは 担当者・備考 の列だけです（どの実行も結果を出していない行は、結果・実施日も手で書けます）。手元に新しい実行結果がない行は、前回の結果・実施日・根拠をそのまま残します。

| ファイル | Sheets のページ | 中身 |
| --- | --- | --- |
| `test-checklist.csv` | 一覧 | 区分と対象ごとに 1 行: 結果、実施済み / 不合格 / スキップ / 未実施 の件数、カバレッジ、根拠、実行コマンド |
| `coverage.csv` | カバレッジ | Go (パッケージごとの文)、Web (ワークスペースごとの行・文・関数・分岐)、iOS (モジュールごとの行・関数)、E2E (アプリごとの画面) |
| `sheets/01-go-unit.csv` … `09-static.csv` | Go ユニット … 静的チェック | テスト 1 件ごとに 1 行 (Go のテスト関数、Vitest のケース、E2E、iOS、負荷テストのシナリオ、静的チェックの各ツール) |

## 結果の決め方

- **実施済み**: 実行がそのテストの合格を出した。どの実行を根拠にしたかは「根拠」列にある。
  - ローカル実行 (`run`): Go・Vitest・iOS ユニット。今の作業ツリーで実行する。
  - CI: main の最新の CI。ジョブが成功していれば、そのコミットにあるテストはすべて合格している。ローカル実行がない区分と、静的チェックに使う。CI のログには 1 件ごとの結果がないので、テストの中でスキップしたもの (Go の `t.Skip` など) も実施済みに数える。スキップを分けたいときは `run` でローカルに流す。
  - 毎晩の E2E (`e2e.yml`) のログ: テスト 1 件ごとの結果。共通 (shared) のテストは 4 つのアプリで流れる。
  - 毎晩の iOS UI (`ios-ui.yml`): 失敗したジョブは結果ファイル (xcresult) からテスト 1 件ごとに読む。成功したジョブは全件合格。ただし `XCTSkip` で開発スタックを待つ Live 系のテストはスキップとする。
- **不合格** と **スキップ**: その実行での結果。
- **未実施**: どの実行も通っていない。新しく足したテストや、負荷テスト (手動で起動するもの) がこれにあたる。
- E2E のカバレッジは **画面** で数える。各アプリの画面 (Next.js の `page.tsx`、404 用の catch-all は除く) のうち、E2E の実行中にブラウザが開いた画面の割合。URL で開いた画面も、クリックやリダイレクトでたどり着いた画面も数える (`e2e/fixtures/visits.ts` が記録し、`e2e/fixtures/screens.ts` が実行の最後にログへ 1 アプリ 1 行で書く)。開いていない画面は「計測元」列に並ぶ。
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
