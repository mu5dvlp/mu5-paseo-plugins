# プラグイン SDK にプロジェクトを削除する API が無い

- 日付: 2026-12-08
- 対象: plugins/mu5-sidebar

## 起きたこと

mu5-sidebar に「いらないプロジェクトを除く」機能を足そうとした。ワークスペースには `paseo.workspaces.ref(...).archive()` があるので、プロジェクトにも同じような操作があると考えていた。

## 原因

`@getpaseo/plugin` 0.19.2 の型（`node_modules/@getpaseo/plugin/dist/*.d.ts`）を探したところ、プロジェクトは `PluginProjectSnapshot`（`ref` / `hostId` / `displayName` / `rootPath` / `kind` / `iconRevision`）を読むだけで、削除・アーカイブ・非表示の API は無かった。

## 対応

端末ごとの表示設定に `hidden` を足し、サイドバーでだけ非表示にした（`docs/adr/0002-sidebar-hide-projects.md`）。

## 次に気をつけること

- SDK に操作があるかどうかは、作り始める前に `dist/*.d.ts` を検索して確かめる。
- プラグインからは、アプリのルートやプロジェクト設定画面など、Paseo 本体の機能に直接届かないことが多い。届かない部分は代わりの手段と、その限界を ADR に残す。
