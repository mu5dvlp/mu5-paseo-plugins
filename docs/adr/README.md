# ADR（Architecture Decision Record）

アーキテクチャ上の決定事項と、その理由を残す。

## 書き方

- ファイル名は `NNNN-短い名前.md`（連番）。
- 一度決まった ADR は書き換えない。方針を変えるときは新しい ADR を作り、古い方の状態を「置き換え済み（NNNN）」にする。
- 書式:

```markdown
# NNNN. タイトル

- 状態: 採用 / 置き換え済み（NNNN） / 廃止
- 日付: YYYY-MM-DD
- 対象: リポジトリ全体 / plugins/<name>

## 背景

## 決定

## 理由

## 影響
```

## 一覧

| 番号 | タイトル | 状態 |
| --- | --- | --- |
| [0001](0001-plugin-toolchain.md) | プラグインを独立パッケージにし、npm + tsc で管理する | 採用 |
| [0002](0002-sidebar-hide-projects.md) | mu5-sidebar のプロジェクト除外は、端末ごとの非表示設定で実現する | 採用 |
| [0003](0003-project-icon-from-paseo-home.md) | mu5-sidebar のプロジェクトアイコンを Paseo のホームから読む | 採用 |
| [0004](0004-quick-workspace-idle-agent.md) | mu5-sidebar の `+` はプロンプトなしのエージェントでワークスペースを作る | 採用 |
| [0005](0005-dependabot-active-gh-account.md) | dependabot-dashboard は gh のアクティブアカウントと GraphQL でアラートを集める | 採用 |
| [0006](0006-git-graph-write-operations.md) | git-graph からリポジトリを書き換える操作を、右クリックメニューで行えるようにする | 採用 |
| [0007](0007-sidebar-remove-project-via-cli.md) | mu5-sidebar のプロジェクト削除は、同梱の paseo CLI をサーバーから実行して行う | 採用 |
| [0008](0008-docker-dashboard-operations.md) | docker-dashboard は docker CLI を使い、操作は起動・停止・再起動だけにする | 採用 |
| [0009](0009-git-graph-branch-and-cherry-pick.md) | git-graph にブランチの作成・チェックアウト・削除と cherry-pick、コミット検索を足す | 採用 |
| [0010](0010-browser-profiles-chrome-internals.md) | browser-profiles は Chrome の拡張ストレージ (LevelDB) を読んで deviceId を得る | 採用 |
| [0011](0011-activity-monitor-schedules-via-cli.md) | activity-monitor は予定のスケジュールを paseo CLI から読む | 採用 |
| [0012](0012-sidebar-pull-requests-via-gh.md) | mu5-sidebar はワークスペースの PR を、プロジェクト単位の `gh pr list` で取りブランチ名で対応づける | 採用 |
| [0013](0013-git-graph-remote-management.md) | git-graph でリモートの一覧・追加・削除・名前変更・URL 変更・fetch を行えるようにする | 採用 |
| [0014](0014-marp-viewer-and-deck-variants.md) | Marp のビューワーと、バリアントの差分表示を別々のプラグインにする | 採用 |
