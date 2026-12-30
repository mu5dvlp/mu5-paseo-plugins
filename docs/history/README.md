# 開発中の記録

ツールや SDK が想定と違う仕様だった、バグに遭遇した、など、あとで同じことで迷わないための記録。

## 書き方

- ファイル名は `YYYY-MM-DD-短い名前.md`。
- 書式:

```markdown
# タイトル

- 日付: YYYY-MM-DD
- 対象: plugins/<name> / リポジトリ全体

## 起きたこと

## 原因

## 対応

## 次に気をつけること
```

- 設計の方針が変わった場合は、あわせて `docs/adr/` にも書く。

## 一覧

- [2026-12-30 marp-viewer で画像のパスを使うテーマが崩れ、タブ名が既定に戻る](2026-12-30-marp-viewer-asset-selectors-and-tab-titles.md)
- [2026-12-30 npm の依存を持つプラグインは、依存の型定義まで Paseo のコンパイラに解決される](2026-12-30-marp-viewer-npm-dependency-types.md)
- [2026-12-24 permission-preview が、一部の書き方で中のコマンドを見落として「読み取り」と表示していた](2026-12-24-permission-preview-hidden-commands.md)
- [2026-12-23 permission-preview の内訳カードが、解決済みの許可要求を表示し続けた](2026-12-23-permission-preview-stale-pending-permissions.md)
- [2026-12-22 git-graph のリモート操作で、想定と違った git の仕様](2026-12-22-git-graph-remote-commands-pitfalls.md)
- [2026-12-17 browser-profiles のヘッダーボタンとプロファイル画像の表示崩れ](2026-12-17-browser-profiles-header-and-avatar-rendering.md)
- [2026-12-14 git-graph のブランチ操作・cherry-pick で、想定と違った git の仕様](2026-12-14-git-graph-branch-commands-pitfalls.md)
- [2026-12-14 ローカルから GitHub へ切り替えるとき、git-graph の設定をまた消した](2026-12-14-plugin-remove-wiped-settings-again.md)
- [2026-12-11 git-graph のタグ操作で、想定と違った git と SDK の仕様](2026-12-11-git-graph-tag-operations-pitfalls.md)
- [2026-12-11 GitHub からのインストールでは node_modules が無く、SDK 内部のパッケージを import できない](2026-12-11-git-install-without-node-modules.md)
- [2026-12-10 権限のないリポジトリの Dependabot アラートが、GraphQL では 0 件になる](2026-12-10-dependabot-graphql-zero-without-permission.md)
- [2026-12-08 プラグイン SDK にプロジェクトを削除する API が無い](2026-12-08-sdk-no-project-removal.md)
- [2026-12-08 git-graph のブランチ選択が動かなかった](2026-12-08-git-graph-branch-selection-bugs.md)
