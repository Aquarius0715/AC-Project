# AC Project 利用者向けマニュアル

[ロールと言語を選ぶ](index.html) · [画面・機能対応表](coverage.html) · [確認結果](verification.html)

顧客、本部管理者、協力会社、技術者の冊子を、英語、日本語、マレー語、インドネシア語で用意しています。ロール別のディレクトリにあるHTMLとPDFは、それぞれ単独で配布できます。HTMLには画像とスタイルを収録しています。

## 原稿と生成

- `source/en.json`、`source/ja.json`、`source/ms.json`、`source/id.json` に画面、手順、元の見出しと画像があります。
- `source/updates.json`、`source/workflows.json`、`source/reading.json` に改訂した手順、引き継ぎ、表示の読み方があります。
- `source/captures.json` と `source/archive-marks.json` に実画面のラベルと座標があります。新たに撮影する際は、架空データで画像を取得し、画像と同じ言語・状態で座標を記録します。
- `source/control-overrides.json` に、画像を確認して補った操作の座標があります。手順中の `[[Create contract]]` などの操作名から図番号への参照は、各言語で対応する注釈がある場合に生成されます。
- `source/marker-notes.json` に、図の番号ごとの操作結果、表示の意味、関連する画面章があります。記述は実際の画面ラベルに対応させ、ダイアログ、画面遷移、その場での表示更新を区別します。画面で確認できる注釈の説明は図の直下に置き、撮影範囲外の操作は手順で案内します。ラベルの記録は画面・機能対応表で確認できます。
- 共通のパスワード再設定は、依頼フォーム、送信後の案内、受信メール、新しいパスワードの入力、更新完了の順に掲載しています。4言語の画像はローカルの認証サービスと受信箱で撮影し、入力中のパスワードやメールの再設定URLは画像に含めていません。
- `source/inventory.csv` と `source/checks.json` に画面・操作の根拠と確認結果があります。

リポジトリのルートで実行します。

```sh
python3 -B manual/build.py
node manual/export.cjs
```

PDF出力にはWebワークスペースのPlaywrightとChromiumが必要です。ワークスペース外にインストールしたPlaywrightを使う場合は、パッケージを含む `node_modules` を `NODE_PATH` に指定します。Chromiumの実行ファイルは必要に応じて `AC_MANUAL_CHROMIUM` で指定できます。出力処理は各HTMLをファイルとして開き、画像、内部リンク、図と凡例を検査してから印刷します。

キャプチャーはローカルの架空データを使用しています。各冊子には同じアプリ実装で取得した既存画像も収録し、他言語の画像を共用する場合はキャプションに表示言語を記載しています。
