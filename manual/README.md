# AC Project 利用者向けマニュアル

[ロールと言語を選ぶ](index.html) · [画面・機能対応表](coverage.html) · [確認結果](verification.html)

顧客、本部管理者、協力会社、技術者の冊子を、英語、日本語、マレー語、インドネシア語で用意しています。ロール別のディレクトリにあるHTMLとPDFは、それぞれ単独で配布できます。HTMLには画像とスタイルを収録しています。

## 原稿と生成

- `source/en.json`、`source/ja.json`、`source/ms.json`、`source/id.json` に画面、手順、元の見出しと画像があります。
- `source/updates.json`、`source/workflows.json`、`source/reading.json` に改訂した手順、引き継ぎ、表示の読み方があります。
- `source/captures.json` と `source/archive-marks.json` に実画面のラベルと座標があります。新たに撮影する際は、架空データで画像を取得し、画像と同じ言語・状態で座標を記録します。
- `source/inventory.csv` と `source/checks.json` に画面・操作の根拠と確認結果があります。

リポジトリのルートで実行します。

```sh
python3 -B manual/build.py
node manual/export.cjs
```

PDF出力にはWebワークスペースのPlaywrightとChromiumが必要です。必要に応じて `AC_MANUAL_PLAYWRIGHT` と `AC_MANUAL_CHROMIUM` でローカルのパスを指定します。出力処理は各HTMLをファイルとして開き、画像、内部リンク、図と凡例を検査してから印刷します。

キャプチャーはローカルの架空データを使用しています。各冊子には同じアプリ実装で取得した既存画像も収録し、他言語の画像を共用する場合はキャプションに表示言語を記載しています。
