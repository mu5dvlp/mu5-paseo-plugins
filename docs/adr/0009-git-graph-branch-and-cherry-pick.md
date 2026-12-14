# 0009. git-graph にブランチの作成・チェックアウト・削除と cherry-pick、コミット検索を足す

- 状態: 採用
- 日付: 2026-12-14
- 対象: plugins/git-graph

## 背景

ADR 0006 でタグ操作を右クリックメニューから行えるようにした。同じ方針で、ブランチの作成・チェックアウト・削除と cherry-pick を足したい。また、読み込んだコミットが増えると目的のコミットを探しにくいので、検索も欲しい。

## 決定

- ブランチの作成（`git-graph.branch.create`）、チェックアウト（`.branch.checkout`）、削除（`.branch.delete`）、cherry-pick（`git-graph.cherry-pick`）を、ADR 0006 の方針（操作ごとの RPC、入力の照合、`--end-of-options`、確認ダイアログ）で足す。
  - ブランチ名は先頭 `-` を弾き、`check-ref-format refs/heads/<name>` で検証する。`check-ref-format --branch` は `--end-of-options` を受け付けないので使わない。
  - チェックアウトと削除の対象は、必ず `git for-each-ref`（`listBranches`）の結果と照合し、一致したものだけを使う。リモートブランチは `git switch -c <local> --track --end-of-options refs/remotes/<remote>/<local>` で追跡ブランチを作る。同名のローカルブランチがあればエラーにする。
  - `--force` / `--discard-changes` は使わない。未コミットの変更との衝突や、別 worktree で使用中のブランチは、git の失敗をそのままエラー文（`redact` 済み）で返す。
  - 削除は `git branch -d`。ダイアログで明示的に選んだときだけ `-D`。現在のブランチは削除できない。
  - 作成と同時のチェックアウトに失敗したときは、作成は成功・切り替えだけ失敗として返す（タグの `pushError` と同じ扱い）。
- cherry-pick は、HEAD がブランチ上にあり、対象が HEAD 自体でも merge コミットでもなく、別の cherry-pick が進行中でなく、`git status --porcelain --untracked-files=no` が空のときだけ実行する（追跡外のファイルは許す）。失敗して `CHERRY_PICK_HEAD` が残っていたら `git cherry-pick --abort` で元に戻し、コンフリクト（または空になる変更）として報告する。`GIT_EDITOR=true` を渡し、エディタを起動させない。
- コミット検索はクライアントだけで行い、読み込み済みのコミットの範囲を対象にする（件名・作者・メール・ハッシュ前方一致・ref 名）。

## 理由

- ブランチ操作と cherry-pick はタグ操作と同じ性質（クライアント入力を git に渡す書き換え）なので、同じ防御（照合・検証・`--end-of-options`）で足りる。一時リポジトリで `branch` / `switch` / `switch --track` / `branch -d` / `cherry-pick` が `--end-of-options` を受け付けることを確かめた。
- 強制オプションを使わないことで、エージェントが作業中の作業ツリーを壊すリスクを下げる。git が拒否したときは、そのまま利用者に見せる。
- cherry-pick が途中状態（コンフリクト）のまま残ると、デーモン側に端末がなく、利用者がグラフ上から解消できない。きれいな作業ツリーだけを対象にして、失敗したら元に戻すほうが安全。
- 検索を全履歴に対して行うにはサーバー側の `git log --grep` などが要り、RPC と表示の仕組みが増える。読み込み済みの範囲で十分な用途なので、クライアントだけにした。「さらに読み込む」で範囲を広げられる。

## 影響

- 実行する git コマンドに `branch` / `branch -d` / `branch -D` / `switch` / `cherry-pick` / `cherry-pick --abort` / `status --porcelain --untracked-files=no` / `rev-list` / `ls-files -u` が加わる。
- チェックアウトは作業ツリーを切り替える。エージェントが作業中のワークスペースでは影響があるため、ダイアログで注意を出す。
- 検索はまだ読み込んでいないコミットには効かない。`hasMore` のときは「読み込み済み N 件」と表示する。
