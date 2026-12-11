# mu5-paseo-plugins

mu5dvlp の Paseo プラグイン集。各プラグインは `plugins/<name>` に独立して置かれ、個別にインストールできます。

| ディレクトリ | プラグイン ID | 内容 |
| --- | --- | --- |
| [`plugins/dependabot-dashboard`](plugins/dependabot-dashboard) | `dependabot-dashboard` | 閲覧できる全リポジトリの Dependabot アラートを 1 画面に集約 |
| [`plugins/gh-auth-selector`](plugins/gh-auth-selector) | `paseo-gh-auth-selector` | サイドバーから GitHub CLI (`gh`) のアカウントを切り替え |
| [`plugins/git-graph`](plugins/git-graph) | `paseo-git-graph` | ワークスペースの Git コミットグラフをパネル表示 |
| [`plugins/mu5-sidebar`](plugins/mu5-sidebar) | `mu5-sidebar` | プロジェクト区切り・アイコン・並べ替え・非表示・ワークスペース操作付きのサイドバービュー |

## インストール

GitHub から（サブディレクトリを指定）:

```bash
paseo plugin install github:mu5dvlp/mu5-paseo-plugins:plugins/dependabot-dashboard
paseo plugin install github:mu5dvlp/mu5-paseo-plugins:plugins/gh-auth-selector
paseo plugin install github:mu5dvlp/mu5-paseo-plugins:plugins/git-graph
paseo plugin install github:mu5dvlp/mu5-paseo-plugins:plugins/mu5-sidebar
```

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
