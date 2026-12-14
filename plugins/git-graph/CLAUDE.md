# git-graph 設計

## 1. 概要

ワークスペースの Git コミットグラフ (`git log --graph` 相当) を Paseo のパネルに表示し、コミット行の右クリック (web / デスクトップ) または長押し (モバイル) のコンテキストメニューからタグの作成・削除・push とコミットハッシュのコピーができるプラグイン。`git` はデーモン側で実行し、レーン配置と描画はクライアントが行う。リポジトリへ書き込む判断は `docs/adr/0006-git-graph-write-operations.md` に記録する。表示するブランチはツールバーのブランチボタンから選べ、選択はプロジェクトごとに保存される。プラグイン ID は `paseo-git-graph`、要求 Paseo は `>=0.19.2`。

Paseo への登場箇所 (`index.client.tsx`):

- ワークスペースパネル `git-graph` (title「Git グラフ」、配置は `workspace` と `explorer`)。
- Command Center 項目「Git グラフを開く」(`open-git-graph`、context `workspace`)。
- 全ワークスペースのヘッダーボタン。`workspaces.list` (100 件ずつ、subscribe 付き) の初回スナップショットと `workspaces.subscribe` の upsert / delete でボタンを追加・削除する。

## 2. 構成

| ファイル | 役割 |
| --- | --- |
| `paseo-plugin.json` | プラグイン ID・名前・Paseo バージョン要件 |
| `package.json` | 配布対象 (`files`)、`typecheck` (`tsc --noEmit`)、依存 (`@getpaseo/plugin` 0.19.2 ほか) |
| `index.client.tsx` | クライアント入口。パネル、Command Center 項目、ヘッダーボタンを登録し、解除関数を返す |
| `index.server.ts` | サーバー入口。`branchSettings` を `registerSettings` で登録し、`git-graph.log` / `git-graph.branches` / `git-graph.tag.create` / `git-graph.tag.delete` / `git-graph.tag.push` のハンドラを登録する |
| `shared/git.ts` | RPC 契約 (`gitLogRpc` / `gitBranchesRpc` / `createTagRpc` / `deleteTagRpc` / `pushTagRpc`)、zod スキーマ、ブランチ選択の設定 (`branchSettings`)、`DEFAULT_SELECTION`、`DEFAULT_LIMIT` |
| `server/git.ts` | git 実行のラッパー (`git`、`timeout` / `env` を任意指定できる)、`git log` の出力パース (`parseLog`)、ブランチ一覧 (`listBranches`)、`readLog` / `readBranches` |
| `server/tags.ts` | タグ操作 (`createTag` / `deleteTag` / `pushTag`)、入力検証、認証情報のマスク (`redact`) |
| `client/ContextMenu.tsx` | 汎用コンテキストメニュー (`MenuEntry` = item / header / separator)。パネル全面の透明な背景と、位置調整つきのメニュー |
| `client/TagDialogs.tsx` | タグの作成・削除・push のダイアログ (SDK の `Modal`、`useMutation`) |
| `client/web.ts` | 右クリック用の `contextMenuProps`。web 以外では空オブジェクト |
| `client/layout.ts` | レーン (列) 割り当て `layoutGraph` |
| `client/GitGraphPanel.tsx` | パネル UI。行描画 (React Native の View で線を描く)、詳細表示、ツールバー、react-query、設定の読み書き |
| `client/BranchPicker.tsx` | 表示ブランチの選択 UI (モードのチップ、絞り込み入力、チェックボックス一覧) と `selectionLabel` |
| `README.md` / `OVERVIEW.md` | 利用者向け説明 (README は日本語、OVERVIEW は英語) |

## 3. データの流れ

### RPC 契約 (`shared/git.ts`)

- `git-graph.log`: 入力 `{ directory, limit (整数 1〜5000), selection }`。出力は `ok` で分かれる union。
  - 成功: `{ ok: true, head: string|null, branch: string|null, remotes: string[], commits: Commit[], hasMore, missingRefs: string[], fellBackToHead }`
  - 失敗: `{ ok: false, error }`
- `git-graph.branches`: 入力 `{ directory }`、出力 `{ ok: true, branches: Branch[] }` または `{ ok: false, error }`。
- `git-graph.tag.create`: 入力 `{ directory, commit (64 文字以下), name (1〜255), message (10000 文字以下、既定 ""), pushTo (255 文字以下 | null、既定 null) }`。出力は `{ ok: true, pushError: string|null }` または `{ ok: false, error }`。`pushError` はタグは作れたが push に失敗したとき。
- `git-graph.tag.delete`: 入力 `{ directory, name, remote: string|null (既定 null) }`。出力 `{ ok: true }` または `{ ok: false, error }`。
- `git-graph.tag.push`: 入力 `{ directory, name, remote }`。出力は delete と同じ。
- `Commit` = `{ hash, parents[], refs[], author, email, timestamp (秒), subject }`。
- `Branch` = `{ ref (refs/heads/... など完全名), name (短縮名), kind: "local"|"remote", current, upstream: string|null }`。
- `BranchSelection` = `{ mode: "all"|"head"|"custom", refs: string[] }`。`refs` は各 1024 文字以下、最大 1000 件、既定 `[]`。

### サーバー処理 (`server/git.ts`)

すべて `git -c color.ui=never <args>` を引数配列で `execCommand` に渡す (cwd は `directory`、タイムアウト 20 秒、`maxBuffer` 64MB)。

`readLog` の手順:

1. `git rev-parse --is-inside-work-tree` が `true` でなければ `ok: false` (「Git リポジトリではありません」)。
2. `git rev-parse HEAD` が失敗 (コミットなし) なら、空の `commits` と `head: null` で `ok: true` を返す。
3. `git symbolic-ref --short -q HEAD` (`branch`、detached では null)、`git remote` (`remotes`)。
4. リビジョン指定 `revs` を `selection.mode` で決める。
   - `all`: `--branches --remotes --tags`（`--end-of-options` の前に置く擬似オプション）と `HEAD`
   - `head`: `HEAD`
   - `custom`: `listBranches` (`git for-each-ref`) が返した `ref` の集合に含まれるものだけを採用する。含まれないものは `missingRefs` に入れる。採用が 0 件なら `HEAD` にして `fellBackToHead: true`。`for-each-ref` 自体が失敗したときは known を空として扱い、HEAD にフォールバックする。
5. `git log --date-order --decorate=short --format=<FORMAT> --max-count=<limit+1> [--branches --remotes --tags] --end-of-options <revs...> --`。`--end-of-options` の後ろは全部リビジョンとして扱われるので、`--branches` などの擬似オプションは必ずその前に置く（後ろに置くと `fatal: bad revision '--branches'` になる）。`limit+1` 件取って、超えたら `hasMore: true`、返すのは `limit` 件。失敗時は `ok: false` と `git log に失敗しました: ...` (サーバーログにも出す)。

`readBranches`: リポジトリ判定の後 `git for-each-ref --sort=refname --format=<BRANCH_FORMAT> refs/heads refs/remotes`。`symref` が空でない行 (`origin/HEAD` など) は除く。`current` は `%(HEAD)` が `*`、`upstream` は `%(upstream)` (空なら null)。

### パース

- `FORMAT` = `%H %P %D %an %ae %at %s` を `%x1f` (US) で連結し、末尾に `%x1e` (RS)。出力を RS で分割し、各レコードを US で分割する。`parents` は空白区切り、`timestamp` は `Number(%at) || 0`。
- `%D` はカンマ区切りで `refs` にし、`refs/stash` は除く。クライアントは `HEAD -> x` (head)、`tag: x` (tag)、`remotes` に前方一致するもの (remote)、その他 (branch) に分類してラベル表示する。ラベルの色は head がアクセント色の塗り、branch / remote が緑（`statusSuccess`）の枠と文字に白背景（`BRANCH_PILL_BG`）、tag が警告色の枠と文字。
- `BRANCH_FORMAT` = `%(refname) %(refname:short) %(HEAD) %(symref) %(upstream)` を `%1f` で連結。1 行 1 ブランチ。

### レーン配置 (`client/layout.ts`)

`git log --graph` と同じ考え方。各レーンは「待っているコミットハッシュ」を持つ。コミットは自分を待つ最も左のレーンを列にする (無ければ空きレーン)。自分を待つ他のレーンは `links` で合流させて空ける。第 1 親が同じ列を引き継ぎ、第 2 親以降は既存レーンがあればそこへ、無ければ空きレーンへ割り当てて `links` で結ぶ。行ごとに `top` / `bottom` (上下半分に線があるレーン)、`links`、`width` を持つ。表示列数は `maxWidth` を、通常 16、compact 6 で頭打ちにする。

### ブランチ選択の保存と適用

- 設定 `branchSettings`: id `branches`、scope `host`、version 1。値は `{ repos: Record<string, BranchSelection> }` (既定 `{}`)。デーモンのホストに保存される。保存には `index.server.ts` での `server.registerSettings(branchSettings)` が必要。設定を読めない・保存できないとき（`ready` でない、または repoKey が無い）は、選んだ内容をそのタブの中だけで使う（`unsaved`）。
- キーは `workspace.projectRootPath || workspace.directory`。同じプロジェクトのワークツリーで共有される。
- クライアントは `useSettings(branchSettings)` で読む。保存済みが無ければ `DEFAULT_SELECTION` (all)。旧版のタブ状態 `allBranches === false` のときだけ `head` を暫定値にする。
- 変更時 (`changeSelection`) は `settings.save(values, revision)` を呼び、保存中は revision 付きの楽観値を表示する。revision が進むか保存失敗で楽観値を捨てる。設定が `ready` でない、または repoKey が無いときは何もしない。
- ピッカーの操作: 「全ブランチ」「HEAD のみ」「現在のブランチ (と追跡先)」のチップ、チェックボックスで個別選択。`all` から 1 つ外すと残り全ブランチの `custom` になり、全部外すと `head` になる。
- 保存済みの ref が消えていると、ピッカーに「削除されたブランチ」として出し、ログ側では `missingRefs` の警告帯を出す。1 本も残らなければ「HEAD を表示」の警告帯。

### react-query とリフレッシュ

- ログ: キー `["git-graph", directory, limit, selection]`。設定の読み込み完了後に有効。`refetchInterval` 10 秒、`refetchOnWindowFocus: true`、`placeholderData: keepPreviousData`。「更新」ボタンは `refetch()`。
- ブランチ一覧: キー `["git-graph-branches", directory]`。ピッカーを開いている間だけ有効、フォーカス復帰で再取得。定期取得はしない。
- 件数: `limit` は 300 (`DEFAULT_LIMIT`) から始まり、「さらに読み込む」で倍にして 5000 まで。`limit` はクエリキーに入るので変更ごとに再取得する。`directory` が変わっても `limit` はリセットしない (同じパネル内の state)。購読 (subscription) は使っていない。

### タグ操作 (`server/tags.ts`)

クライアント入力はすべて信頼しない。検証は次の順で、何かを作る・消す前にすべて終える。

1. リポジトリ: `rev-parse --is-inside-work-tree` (`readLog` と同じ日本語エラー)。
2. コミット (create のみ): `/^[0-9a-f]{40}$|^[0-9a-f]{64}$/` に一致し、`rev-parse --verify --quiet --end-of-options <hash>^{commit}` が成功すること。
3. タグ名: 先頭が `-` でなく、`git check-ref-format refs/tags/<name>` が成功すること (`check-ref-format` は先頭 `-` を通すので自前で弾く)。エラーは「タグ名「…」は使えません。」。
4. リモート (指定時): `git remote` が出力する名前のどれかと完全一致し、先頭が `-` でないこと。
5. 存在: `show-ref --verify --quiet refs/tags/<name>`。create は既存ならエラー、delete / push は無ければエラー。

実行する git:

- create: `message.trim()` が空なら軽量 `tag --end-of-options <name> <commit>`、あれば注釈付き `tag -a -m <message> --end-of-options <name> <commit>`。`pushTo` があれば続けて `push --end-of-options <remote> refs/tags/<n>:refs/tags/<n>`。push の失敗は `{ ok: true, pushError }` で返し、ローカルのタグは残す。
- delete: リモート指定があれば先に `push --end-of-options <remote> :refs/tags/<n>`。失敗したら「リモート (origin) からの削除に失敗しました: …」を返し、ローカルは消さない。成功後に `tag -d --end-of-options <name>`。
- push: 上と同じ push。

push は環境変数 `GIT_TERMINAL_PROMPT=0` とタイムアウト 60 秒で実行する。`execCommand` の `env` は継承ではなく置き換えなので `{ ...process.env, GIT_TERMINAL_PROMPT: "0" }` を渡す。エラー文は子プロセスの `stderr` (trim) を優先し、返す前・ログに出す前に URL の認証情報を `scheme://***@` にマスクする (`redact`)。

### コンテキストメニュー (クライアント)

- `CommitRow` の `Pressable` に `onLongPress` と `contextMenuProps` (web の `onContextMenu`) を付け、`GitGraphPanel` の `openMenu` がルート View の `measureInWindow` でパネル内座標に直して `menu` state を設定する。
- メニュー項目: 「コミット abc1234」見出し、「タグを作成…」、「コミットハッシュをコピー」。コミット上のタグごとに区切り線、「タグ <name>」見出し、「リモートに push…」(リモートがあるときだけ)、「削除…」。
- ダイアログ結果は `onDone(message, variant)` でトースト表示し、`["git-graph", directory]` のクエリを無効化して再取得する。`directory` が変わるとメニューを閉じる。

## 4. 前提と制約

- `git` がデーモン側の PATH にあること。無ければ `rev-parse` が失敗し、Git リポジトリではないときと同じエラー文になる。
- Git でないワークスペースは `ok: false` のエラー文を表示する。コミットが 0 件のリポジトリは「まだコミットがありません。」。
- `custom` 選択ではタグを含めない (`--tags` は `all` のときだけ)。`head` も同様。
- 大きなリポジトリでは、`--max-count` の 5001 件まで、タイムアウト 20 秒、出力 64MB が上限。`--date-order` のため全体の走査コストはリポジトリ規模に依存する。
- 描画は FlatList (`initialNumToRender` 40、`windowSize` 11)。行高は固定 26px。
- 読み取りに加えて、タグ操作のために書き込みも行う (`docs/adr/0006-git-graph-write-operations.md`)。実行するのは `log` / `for-each-ref` / `rev-parse` / `symbolic-ref` / `remote` / `tag` / `tag -d` / `push` / `check-ref-format` / `show-ref`。
- push はデーモンのホストの git の認証情報を使う。プロンプトは出さず、認証が必要で通らなければ失敗として返す。
- 設定の保存先はデーモンのホスト (scope `host`)。別ホストのデーモンには引き継がれない。

## 5. 変更時の注意

- 引数インジェクション対策を維持する。`custom` の `refs` はクライアント入力なので、必ず `for-each-ref` の出力と照合した値だけを `git log` に渡し、`--end-of-options` の後ろに置く。コマンド文字列の連結や、照合を外す変更をしない。スキーマの `max(1024)` / `max(1000)` は件数と長さの上限にすぎず、安全性の根拠ではない。
- パースは `FORMAT` の並び (`%H %P %D %an %ae %at %s`) と US/RS 区切りに直結している。フィールドを足す・並べ替えるときは `parseLog` の分割と `commitSchema` を揃える。件名に US/RS が含まれると壊れる。`BRANCH_FORMAT` も `listBranches` の分割と対応している。
- `refs/stash` の除外と `%D` の分類 (`HEAD -> `, `tag: `) は git の出力文言に依存する。
- `server.registerSettings(branchSettings)` を外さない。外すとクライアントの `useSettings` が `ready` にならず、ブランチの選択が保存されない。
- 設定スキーマ (`branchSettings`) の形を変えるときは `version` を上げ、移行処理を検討する。現状は version 1 で migrate は無い。キー `repos` / id `branches` を変えると保存済みの選択が失われる。
- `selection` は `git-graph` のクエリキーに入っている。選択の形を変えると別キャッシュになる。ブランチ一覧キーを変えるなら `GitGraphPanel.tsx` だけを直せばよい。
- タグ操作の検証 (リポジトリ → コミット → タグ名 → リモート → 存在) と `--end-of-options` を外さない。クライアント入力をコマンド文字列に連結しない。エラー文・ログの `redact` も外さない。
- RPC 名は `git-graph.log` / `git-graph.branches` / `git-graph.tag.create` / `git-graph.tag.delete` / `git-graph.tag.push`。変更時は `shared/git.ts` と `index.server.ts`、クライアントの `useRpc` を揃える。
- `limit` の上限 5000 は `shared/git.ts` (スキーマ) と `GitGraphPanel.tsx` (`Math.min(.., 5000)`) の 2 か所にある。
- 配布物は `package.json` の `files` に列挙されたものだけ。ファイルを足したら `files` も更新する (`client/` などはディレクトリ単位で含まれる)。
- 確認は `npm run typecheck`。反映は `paseo plugin reload paseo-git-graph`。
