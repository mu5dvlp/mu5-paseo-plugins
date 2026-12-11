# GitHub からのインストールでは node_modules が無く、SDK 内部のパッケージを import できない

- 日付: 2026-12-11
- 対象: リポジトリ全体（実際に失敗したのは plugins/mu5-sidebar）

## 起きたこと

外付け SSD 上のローカルパスでインストールしていたプラグインが、SSD を外すと `Plugin manifest is missing` で読み込めなくなった。GitHub からのインストール（`paseo plugin install git:mu5dvlp/mu5-paseo-plugins:plugins/<dir> --id <plugin-id> --ref main`）に切り替えたところ、git-graph と gh-auth-selector は動いたが、mu5-sidebar だけ次のエラーで失敗した。

```
[plugin: paseo-plugin-client-runtime-boundary] Could not resolve type dependency "@getpaseo/client"
imported by .../checkout/plugins/mu5-sidebar/client/quick-workspace.ts
```

あわせて、切り替えのために `paseo plugin remove` したところ、`~/.paseo/plugin-settings/paseo-git-graph/` も消えた。

## 原因

- Paseo は Git から取得したチェックアウトをそのままビルドし、`npm install` を走らせない（`paseo-plugin.json` に `build` が無い場合）。`@getpaseo/plugin` や `react` などはアプリ側が用意するが、`@getpaseo/client` は用意されない。
- `client/quick-workspace.ts` が `import type { PaseoAgentConfig } from "@getpaseo/client"` をしていた。ローカルの開発フォルダには `npm install` で `@getpaseo/plugin` の devDependency として `@getpaseo/client` が入っていたため、ローカルでは型チェックもインストールも通っていた。型だけの import でもビルドの境界チェックが解決しようとする。
- `paseo plugin remove` はホスト側の保存済み設定も削除する（paseo-plugin スキルにも記載あり）。

## 対応

- `PaseoAgentConfig` を `Parameters<ReturnType<typeof getPaseoClient>["agents"]["create"]>[0]["config"]` で導くように変更した。
- git-graph の設定は事前にコピーしておき、入れ直したあと戻して `paseo plugin reload` した。
- COMMON.md の技術規約に「SDK が内部で使うパッケージは直接 import しない」「普段使いは GitHub からインストールする」を、README に切り替え手順を追記した。

## 次に気をつけること

- import は `@getpaseo/plugin`（と `/client` `/client/ui` `/server`）、`react`、`react-native`、`@tanstack/react-query`、`zod` に限る。ローカルで通っても GitHub からのインストールで落ちることがある。
- 変更を push したら、GitHub からのインストールで `paseo plugin update <plugin-id>` が通るかも確かめる。
- ローカルパスと GitHub を切り替えるときは、先に `~/.paseo/plugin-settings/<plugin-id>/` を退避する。
