# mu5-paseo-plugins

mu5dvlp の Paseo プラグイン集。各プラグインは `plugins/<name>` に独立して置かれ、個別にインストールできます。

| ディレクトリ | プラグイン ID | 内容 |
| --- | --- | --- |
| [`plugins/activity-monitor`](plugins/activity-monitor) | `activity-monitor` | Paseo を閉じても大丈夫かを 1 画面で確認（実行中のエージェント・操作待ち・スクリプト・スケジュールを集約） |
| [`plugins/browser-profiles`](plugins/browser-profiles) | `browser-profiles` | Chrome プロファイルをワークスペースに紐づけ、Claude in Chrome で正しいブラウザを操作させる |
| [`plugins/dependabot-dashboard`](plugins/dependabot-dashboard) | `dependabot-dashboard` | 閲覧できる全リポジトリの Dependabot アラートを 1 画面に集約 |
| [`plugins/deck-variants`](plugins/deck-variants) | `deck-variants` | 本家デッキに追従する別バージョン（バリアント）を本家ごとに一覧し、md のソースを左右に並べて差分表示 |
| [`plugins/docker-dashboard`](plugins/docker-dashboard) | `docker-dashboard` | Docker Compose のプロジェクトとコンテナを一覧し、起動・停止・再起動・ログ表示 |
| [`plugins/gh-auth-selector`](plugins/gh-auth-selector) | `paseo-gh-auth-selector` | サイドバーから GitHub CLI (`gh`) のアカウントを切り替え |
| [`plugins/git-graph`](plugins/git-graph) | `paseo-git-graph` | ワークスペースの Git コミットグラフをパネル表示し、右クリックメニューからタグ・ブランチの操作と cherry-pick、コミットの検索、リモートの管理ができる |
| [`plugins/marp-viewer`](plugins/marp-viewer) | `marp-viewer` | Marp のデッキをパネルでプレビュー（保存すると自動更新、テーマ・画像・動画・音声に対応） |
| [`plugins/mu5-sidebar`](plugins/mu5-sidebar) | `mu5-sidebar` | プロジェクト区切り・アイコン・並べ替え・非表示・ワークスペース操作付きのサイドバービュー |
| [`plugins/permission-preview`](plugins/permission-preview) | `permission-preview` | シェルコマンドの許可要求の上に、コマンドを 1 行ずつに分けた内訳カードを出す（リスクを色分け） |

## インストール

GitHub から（サブディレクトリを指定）:

```bash
paseo plugin install git:mu5dvlp/mu5-paseo-plugins:plugins/activity-monitor --ref main
paseo plugin install git:mu5dvlp/mu5-paseo-plugins:plugins/browser-profiles --ref main
paseo plugin install git:mu5dvlp/mu5-paseo-plugins:plugins/dependabot-dashboard --ref main
paseo plugin install git:mu5dvlp/mu5-paseo-plugins:plugins/deck-variants --ref main
paseo plugin install git:mu5dvlp/mu5-paseo-plugins:plugins/docker-dashboard --ref main
paseo plugin install git:mu5dvlp/mu5-paseo-plugins:plugins/gh-auth-selector --ref main
paseo plugin install git:mu5dvlp/mu5-paseo-plugins:plugins/git-graph --ref main
paseo plugin install git:mu5dvlp/mu5-paseo-plugins:plugins/marp-viewer --ref main
paseo plugin install git:mu5dvlp/mu5-paseo-plugins:plugins/mu5-sidebar --ref main
paseo plugin install git:mu5dvlp/mu5-paseo-plugins:plugins/permission-preview --ref main
```

新しいコミットを取り込むときは `paseo plugin update <plugin-id>`。

ローカルパスでインストール済みのものを GitHub からに切り替えるときは、`paseo plugin remove <plugin-id>` のあと上のコマンドで入れ直す。`remove` はホストに保存された設定（`~/.paseo/plugin-settings/<plugin-id>/`）も消すので、残したいときは先にコピーしておき、入れ直したあと戻して `paseo plugin reload <plugin-id>` する。

ローカルで開発する場合:

```bash
cd plugins/<name>
npm install
npm run typecheck
paseo plugin install "$PWD"
# 編集後
paseo plugin reload <plugin-id>
```

## ドキュメント

| 場所 | 内容 |
| --- | --- |
| `plugins/<name>/README.md` | 各プラグインの使い方 |
| `plugins/<name>/CLAUDE.md` | 各プラグインの詳細設計（エージェント向け） |
| [`COMMON.md`](COMMON.md) | エージェント共通のルール（[`CLAUDE.md`](CLAUDE.md) / [`AGENTS.md`](AGENTS.md) から参照） |
| [`docs/adr/`](docs/adr) | アーキテクチャ上の決定事項 |
| [`docs/history/`](docs/history) | 開発中の記録（想定と違った仕様、遭遇したバグ） |
| [`docs/experiments/`](docs/experiments) | 改善サイクルの記録 |

## ライセンス

MIT
