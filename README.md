# mu5-paseo-plugins

mu5dvlp の Paseo プラグイン集。各プラグインは `plugins/<name>` に独立して置かれ、個別にインストールできます。

| ディレクトリ | プラグイン ID | 内容 |
| --- | --- | --- |
| [`plugins/gh-auth-selector`](plugins/gh-auth-selector) | `paseo-gh-auth-selector` | サイドバーから GitHub CLI (`gh`) のアカウントを切り替え |
| [`plugins/git-graph`](plugins/git-graph) | `paseo-git-graph` | ワークスペースの Git コミットグラフをパネル表示 |
| [`plugins/mu5-sidebar`](plugins/mu5-sidebar) | `mu5-sidebar` | プロジェクト区切り・アイコン・並べ替え・ワークスペース操作付きのサイドバービュー |

## インストール

GitHub から（サブディレクトリを指定）:

```bash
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

## ライセンス

MIT
