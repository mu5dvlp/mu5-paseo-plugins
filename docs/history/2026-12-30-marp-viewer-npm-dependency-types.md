# npm の依存を持つプラグインは、依存の型定義まで Paseo のコンパイラに解決される

- 日付: 2026-12-30
- 対象: plugins/marp-viewer（npm の依存を持つプラグイン全般）、plugins/deck-variants

## 起きたこと

- `@marp-team/marp-core` を `dependencies` に入れると、`npm run typecheck` は通るのに、Paseo のコンパイラでは依存パッケージの `.d.ts` 内の import（`highlight.js/private`、`markdown-it/lib` など）が解決できず失敗した。
- プラグイン API のドキュメントにある `defineRpc` / `defineSubscription` の `permissions` が、SDK 0.22.4 の型に無かった。

## 原因

- Paseo のコンパイラは境界チェックのため、型だけの import も依存の `.d.ts` までたどる。`skipLibCheck` は効かない。
- 公開ドキュメントは、インストール済みの SDK より新しい版の内容を含む。

## 対応

- `plugins/marp-viewer/tsconfig.json` の `paths` で、依存の型を `server/shims/deps.d.ts` に向けた。配布時にも要るので、`tsconfig.json` を `package.json` の `files` に含めた。
- `permissions` は、オブジェクトを展開して渡し、型の検査を避けた。

## 次に気をつけること

- 依存を足す・更新したら、`git:file:///<複製>:plugins/<name>` でインストールし、GitHub からの導入と同じ経路（`npm ci --omit=dev` → コンパイル）で通ることを push 前に確かめる。
- 画面の確認は、`PASEO_HOME` を一時フォルダにした別デーモン（`PASEO_WEB_UI_ENABLED=true`、別ポート）とヘッドレス Chrome でできる。普段のデーモンを再起動しなくてよい。
