# git-graph のブランチ操作・cherry-pick で、想定と違った git の仕様

- 日付: 2026-12-14
- 対象: plugins/git-graph

## 起きたこと

ブランチの作成・チェックアウト・削除と cherry-pick を足すとき（`docs/adr/0009-git-graph-branch-and-cherry-pick.md`）、一時リポジトリ（bare のリモート付き、git 2.51.2）で組み立てた引数のまま実行して確かめたところ、次の点が想定と違った。

1. `git check-ref-format --branch --end-of-options <name>` は使えない（usage が出て終了コード 129）。
2. `git check-ref-format refs/heads/-x` は成功する（タグと同じく、先頭 `-` を通す）。
3. 空になる cherry-pick（既に取り込み済みの変更）は、失敗するが `CHERRY_PICK_HEAD` が残る。`git cherry-pick --abort` で戻せる。
4. コンフリクトの `CONFLICT ...` は stdout に出て、stderr には `error: could not apply ...` が出る。
5. `git switch` は未コミットの変更が衝突しない限り、変更を持ち越して成功する。

`--end-of-options` は `branch` / `branch -d` / `branch -D` / `switch` / `switch --track` / `switch -c ... --track` / `cherry-pick` / `rev-list` で受け付けられた。

## 原因

1. `--branch` は別の動作モードで、`check-ref-format` は `--end-of-options` を解釈しない。
2. `check-ref-format` は ref 名の形式だけを見る（`docs/history/2026-12-11-git-graph-tag-operations-pitfalls.md` と同じ）。
3. git は結果が空のコミットを自動では作らず、cherry-pick を途中状態のまま止める。
4. git の出力先の振り分け。

## 対応

1. ブランチ名は `check-ref-format refs/heads/<name>` で検証する。
2. 先頭 `-` を自前で弾く。
3. cherry-pick が失敗したら `CHERRY_PICK_HEAD` を確認し、あれば `--abort` する。`git ls-files -u` が空ならコンフリクトではなく空の変更として報告する。
4. エラー文は stderr を使う（既存の `errorText`）。
5. 強制オプションは付けず、衝突したときの git のエラーをそのまま返す。

## 次に気をつけること

- `--end-of-options` が使えるかは、サブコマンドごとに実際のリポジトリで確かめる。
- cherry-pick を足す・変えるときは、失敗後に途中状態が残らないことを確認する。

## 追記: RPC 名に大文字を使って読み込みに失敗した

- `git-graph.cherryPick` という RPC 名で push し、`paseo plugin update` したところ「Plugin failed to load: Invalid plugin RPC method: git-graph.cherryPick」で失敗した（Paseo は直前の版に戻して動かし続けた）。
- 原因: SDK の `defineRpc` が名前を `/^[a-z][a-z0-9._-]*$/` で検証する（`node_modules/@getpaseo/plugin/dist/rpc.js`）。大文字は使えない。型には現れないので `npm run typecheck` は通る。
- 対応: `git-graph.cherry-pick` に改めた。
- 次に気をつけること: RPC 名は小文字・数字・`.` `_` `-` だけにする（設定の id は `/^[a-z][a-z0-9_-]*$/`、エージェントツール名は `/^[a-z][a-z0-9_]*$/`）。サーバー側の登録エラーは型チェックでは見つからないので、push 前に `paseo plugin logs <id>` で読み込めることを確かめる。
