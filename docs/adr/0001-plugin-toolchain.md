# 0001. プラグインを独立パッケージにし、npm + tsc で管理する

- 状態: 採用
- 日付: 2026-12-08
- 対象: リポジトリ全体

## 背景

mu5dvlp のテンプレート（`_template/init.md`）では、Web 系の TypeScript プロジェクトに bun / vitest / oxlint / knip / dependency cruiser と Next.js を使う。一方、このリポジトリの成果物は Paseo のプラグインで、Paseo がインストール・読み込みを行う。`paseo plugin install github:<owner>/<repo>:<subdir>` でサブディレクトリを指定して、プラグインを 1 つずつ入れる。

## 決定

- 各プラグインを `plugins/<name>` の独立した npm パッケージにする（ワークスペース機能やルートの package.json は使わない）。
- パッケージ管理は npm、検査は `tsc --noEmit`（`npm run typecheck`）とする。
- Next.js は使わない。UI は Paseo が用意する React Native の環境で書く。

## 理由

- サブディレクトリ単位でインストールされるので、各プラグインが単独で依存を解決できる必要がある。
- Paseo のプラグイン雛形と SDK のドキュメントが npm と `tsc` を前提にしている。
- ビルドやバンドルは Paseo 側が行うため、アプリ用のフレームワークは要らない。

## 影響

- テスト（vitest）と linter（oxlint ほか）は今のところ入れていない。ロジックが増えたら（例: git-graph のレーン割り当て、gh の出力のパース）、プラグイン単位で vitest を足すことを検討する。その場合は新しい ADR を書く。
- ルートに Makefile は置いていない。プラグインをまとめて型チェックするなどの共通コマンドが必要になったら、先頭を `help` にした Makefile を足す。
