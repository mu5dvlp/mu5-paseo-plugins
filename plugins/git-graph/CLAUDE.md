# git-graph 設計

## 1. 概要

ワークスペースの Git コミットグラフ (`git log --graph` 相当) を Paseo のパネルに表示し、コミット行の右クリック (web / デスクトップ) または長押し (モバイル) のコンテキストメニューからタグの作成・削除・push、ブランチの作成・チェックアウト・削除、cherry-pick、コミットハッシュのコピーができるプラグイン。ツールバーの検索でコミットを探すこともできる（クライアントのみ、読み込み済みの範囲）。ツールバーの「リモートを管理」から、リモートの一覧・追加・削除・名前変更・URL 変更・fetch もできる。`git` はデーモン側で実行し、レーン配置と描画はクライアントが行う。リポジトリへ書き込む判断は `docs/adr/0006-git-graph-write-operations.md`、ブランチ・cherry-pick・検索は `docs/adr/0009-git-graph-branch-and-cherry-pick.md`、リモートの管理は `docs/adr/0013-git-graph-remote-management.md` に記録する。表示するブランチはツールバーのブランチボタンから選べ、選択はプロジェクトごとに保存される。プラグイン ID は `paseo-git-graph`、要求 Paseo は `>=0.19.2`。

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
| `index.server.ts` | サーバー入口。`branchSettings` を `registerSettings` で登録し、`git-graph.log` / `git-graph.branches` / `git-graph.tag.create` / `git-graph.tag.delete` / `git-graph.tag.push` / `git-graph.branch.create` / `git-graph.branch.checkout` / `git-graph.branch.delete` / `git-graph.cherry-pick` / `git-graph.remotes` / `git-graph.remote.add` / `git-graph.remote.remove` / `git-graph.remote.rename` / `git-graph.remote.set-url` / `git-graph.remote.fetch` のハンドラを登録する |
| `shared/git.ts` | RPC 契約 (`gitLogRpc` / `gitBranchesRpc` / `createTagRpc` / `deleteTagRpc` / `pushTagRpc` / `createBranchRpc` / `checkoutBranchRpc` / `deleteBranchRpc` / `cherryPickRpc` / `gitRemotesRpc` / `addRemoteRpc` / `removeRemoteRpc` / `renameRemoteRpc` / `setRemoteUrlRpc` / `fetchRemoteRpc`)、zod スキーマ、ブランチ選択の設定 (`branchSettings`)、`DEFAULT_SELECTION`、`DEFAULT_LIMIT` |
| `server/git.ts` | git 実行のラッパー (`git`、`timeout` / `env` を任意指定できる)、`git log` の出力パース (`parseLog`)、ブランチ一覧 (`listBranches`、サーバー内で再利用するため export)、`readLog` / `readBranches` |
| `server/common.ts` | 書き換え操作の共通部品: `NOT_REPO`、`envWith` (`process.env` を展開して env を足す)、認証情報のマスク (`redact`)、`errorText` / `fail`、`succeeds` / `isRepo` / `validCommit` |
| `server/tags.ts` | タグ操作 (`createTag` / `deleteTag` / `pushTag`)、タグ名・リモートの検証 |
| `server/branches.ts` | ブランチ操作 (`createBranch` / `checkoutBranch` / `deleteBranch`)、ブランチ名の検証 |
| `server/cherryPick.ts` | `cherryPick` (事前チェック、失敗時の abort) |
| `server/remotes.ts` | リモート操作 (`readRemotes` / `addRemote` / `removeRemote` / `renameRemote` / `setRemoteUrl` / `fetchRemote`)、リモート名・URL の検証 (`validNewName` / `cleanUrl`)、URL の認証情報のマスク (`maskUrl`) |
| `client/ContextMenu.tsx` | 汎用コンテキストメニュー (`MenuEntry` = item / header / separator)。パネル全面の透明な背景と、位置調整つきのメニュー |
| `client/TagDialogs.tsx` | タグの作成・削除・push のダイアログ (SDK の `Modal`、`useMutation`)。`Shell` / `Checkbox` / `Label` / `inputStyle` はブランチ側のダイアログでも使う |
| `client/BranchDialogs.tsx` | ブランチの作成・チェックアウト・削除と cherry-pick の確認ダイアログ |
| `client/RemotePanel.tsx` | リモートの一覧 (`RemotePanel`)。ツールバーの下に出す。行ごとに fetch・URL 変更・名前変更・削除のボタン |
| `client/RemoteDialogs.tsx` | リモートの追加・削除・名前変更・URL 変更のダイアログ (`Shell` を使う) |
| `client/web.ts` | 右クリック用の `contextMenuProps`。web 以外では空オブジェクト |
| `client/layout.ts` | レーン (列) 割り当て `layoutGraph` |
| `client/GitGraphPanel.tsx` | パネル UI。行描画 (React Native の View で線を描く)、詳細表示、ツールバー、コミット検索 (`SearchBar`)、react-query、設定の読み書き |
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
- `git-graph.branch.create`: 入力 `{ directory, commit (64 文字以下), name (1〜255), checkout (既定 false) }`。出力は `{ ok: true, switchError: string|null }` または `{ ok: false, error }`。`switchError` はブランチは作れたがチェックアウトに失敗したとき。
- `git-graph.branch.checkout`: 入力 `{ directory, ref (完全名、1〜1024) }`。出力 `{ ok: true }` または `{ ok: false, error }`。
- `git-graph.branch.delete`: 入力 `{ directory, name (ローカルブランチの短縮名), force (既定 false) }`。出力は checkout と同じ。
- `git-graph.cherry-pick`: 入力 `{ directory, commit }`。出力は checkout と同じ。
- `git-graph.remotes`: 入力 `{ directory }`、出力 `{ ok: true, remotes: Remote[] }` または `{ ok: false, error }`。
- `git-graph.remote.add`: 入力 `{ directory, name (1〜255), url (1〜2048), fetch (既定 false) }`。出力は `{ ok: true, fetchError: string|null }` または `{ ok: false, error }`。`fetchError` はリモートは追加できたが fetch に失敗したとき。
- `git-graph.remote.remove`: 入力 `{ directory, name }`。出力は checkout と同じ。
- `git-graph.remote.rename`: 入力 `{ directory, name, newName }`。出力は checkout と同じ。
- `git-graph.remote.set-url`: 入力 `{ directory, name, url }`。fetch 用の URL (`remote.<name>.url`) だけを変える。出力は checkout と同じ。
- `git-graph.remote.fetch`: 入力 `{ directory, name }`。出力は checkout と同じ。
- `Remote` = `{ name, url: string|null (fetch 用、認証情報は伏せる), pushUrl: string|null (fetch 用と違うときだけ), masked (伏せた箇所があるか) }`。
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

### ブランチ操作 (`server/branches.ts`)

- 共通: リポジトリ判定の後、`listBranches` (`for-each-ref`) の結果と照合する。照合できた値だけを `--end-of-options` の後ろに置く。
- create: コミット検証 → ブランチ名検証 (先頭 `-` を弾き、`check-ref-format refs/heads/<name>`。`check-ref-format --branch` は `--end-of-options` を受け付けない) → 既存なら `show-ref --verify --quiet refs/heads/<name>` でエラー → `branch --end-of-options <name> <commit>`。`checkout` なら続けて `switch --end-of-options <name>`。切り替えの失敗は `{ ok: true, switchError }`。
- checkout: `ref` が `listBranches` の `ref` に一致すること。現在のブランチはエラー。ローカルは `switch --end-of-options <name>`。リモートは `git remote` から最長一致でリモート名を決め、残りをローカル名にする。同名のローカルブランチがあればエラー (「ローカルブランチ x が既にあります」)。なければ `switch -c <local> --track --end-of-options <完全名>`。`--force` / `--discard-changes` は使わない。未コミットの変更との衝突や別 worktree での使用中は git のエラー文 (stderr、`redact` 済み) をそのまま返す。
- delete: ローカルブランチ (`refs/heads/<name>` が一致) のみ、現在のブランチは拒否。`branch -d` (force 時 `-D`) `--end-of-options <name>`。

### cherry-pick (`server/cherryPick.ts`)

検証の順: リポジトリ → コミット (タグ作成と同じ) → `symbolic-ref -q HEAD` (detached は拒否) → HEAD 自体は拒否 → `rev-list --parents -n 1` で親が 2 つ以上 (マージ) は拒否 → `CHERRY_PICK_HEAD` が既にあれば (ユーザーの cherry-pick が進行中) 拒否。後の abort でそれを取り消さないため → `status --porcelain --untracked-files=no` が空でなければ「未コミットの変更があります」(追跡外ファイルは許し、上書きになる場合は git 自身が拒否する)。実行は `cherry-pick --end-of-options <hash>`、env は `envWith({ GIT_EDITOR: "true", GIT_TERMINAL_PROMPT: "0" })`。失敗したら `rev-parse --verify --quiet CHERRY_PICK_HEAD` を見て、あれば `ls-files -u` でコンフリクトか空の変更かを判定してから `cherry-pick --abort` し、「コンフリクトしたため取り消しました: …」または「変更が空になるため…取り消しました: …」を返す。abort に失敗したら手動での abort を促すエラーを返す。

### リモート操作 (`server/remotes.ts`)

タグ・ブランチと同じく、クライアント入力は信頼しない。検証をすべて終えてから書き換える。値はすべて `--end-of-options` の後ろに置く。

- 既存のリモートの名前: `git remote` の出力のどれかと完全一致すること。先頭 `-` は弾かない (`-x` というリモートが既にあっても削除できるようにする。`--end-of-options` の後ろなのでオプションにはならない)。
- 新しい名前 (add / rename の `newName`): 空と先頭 `-` を弾き、`check-ref-format refs/remotes/<name>/x` が成功すること。`git remote add --end-of-options -x <url>` は成功してしまうので、自前で弾く。既に同名があればエラー。
- URL (`cleanUrl`): trim した値を使う。空、先頭 `-`、制御文字 (`/[\x00-\x1f\x7f]/`)、`<transport>::<address>` 形式 (`/^[A-Za-z0-9][A-Za-z0-9+.-]*::/`、`ext::` など) を弾く。スキームは限定しない (ローカルのパスや `git@host:path` も通す)。
- 一覧 (`readRemotes`): `git remote` の各名前について `remote get-url --end-of-options <name>` と `remote get-url --push --end-of-options <name>` (それぞれ最初の行) を並列に実行する。URL は `maskUrl` で伏せてから返す。`http(s)://` はユーザー情報の全体を `***` に、それ以外の `scheme://` はパスワードだけを `***` にする (`ssh://git@host/...` は変えない)。push 用が fetch 用と同じなら `pushUrl: null`。URL の無いリモートでは、git が名前をそのまま URL として返す。
- add: `remote add --end-of-options <name> <url>`。`fetch` なら続けて fetch。fetch の失敗は `{ ok: true, fetchError }` で返し、リモートは残す。
- remove: `remote remove --end-of-options <name>`。リモート追跡ブランチと、それを追跡先にするブランチの upstream 設定も消える (git の仕様)。
- rename: `remote rename --end-of-options <name> <newName>` (タイムアウト 60 秒)。
- set-url: `remote set-url --end-of-options <name> <url>`。`pushurl` は変えない。
- fetch: `fetch --end-of-options <name>`、env は `envWith({ GIT_TERMINAL_PROMPT: "0" })`、タイムアウト 120 秒。`--prune` は付けない。

### リモートの一覧 (クライアント)

- ツールバーの「リモートを管理」(アイコン `Cloud`) で `RemotePanel` を開閉する。ブランチピッカーと同じ場所に出し、片方を開くともう片方を閉じる。
- 一覧: キー `["git-graph-remotes", directory]`。パネルを開いている間だけ有効、フォーカス復帰で再取得。定期取得はしない。
- 追加・削除・名前変更・URL 変更は `RemoteDialogs.tsx` のダイアログを通し、結果は他のダイアログと同じ `onDone` で処理する (`["git-graph-remotes", directory]` も無効化する)。
- fetch はダイアログを挟まず、`GitGraphPanel` の `useMutation` が直接呼ぶ。実行中はその行にスピナーを出し、他の行の fetch ボタンを無効にする。終わったらトーストを出し、ログ・ブランチ一覧・リモート一覧のクエリを無効化する。
- URL 変更のダイアログは、`masked` のリモートでは入力欄を空にする (伏せた URL をそのまま保存させないため)。

### コンテキストメニュー (クライアント)

- `CommitRow` の `Pressable` に `onLongPress` と `contextMenuProps` (web の `onContextMenu`) を付け、`GitGraphPanel` の `openMenu` がルート View の `measureInWindow` でパネル内座標に直して `menu` state を設定する。
- メニュー項目: 「コミット abc1234」見出し、「タグを作成…」、「ブランチを作成…」、「現在のブランチに cherry-pick…」(HEAD が detached・対象が HEAD 自体・マージコミットのときは出さない)、「コミットハッシュをコピー」。コミット上のタグごとに区切り線、「タグ <name>」見出し、「リモートに push…」(リモートがあるときだけ)、「削除…」。コミット上のブランチ (ローカル / リモート) ごとに区切り線、「ブランチ <name>」見出し、「チェックアウト…」(現在のブランチ `HEAD -> x` には出さない)、「削除…」(ローカルかつ現在のブランチ以外)。クライアントの `classifyRefs` が完全名 (`refs/heads/...` / `refs/remotes/...`) を組み立てるが、サーバーが必ず照合する。
- ダイアログ結果は `onDone(message, variant)` でトースト表示し、`["git-graph", directory]` と `["git-graph-branches", directory]` のクエリを無効化して再取得する。`directory` が変わるとメニューを閉じる。

### コミット検索 (クライアントのみ)

- ツールバーの虫眼鏡ボタンで検索欄 (`SearchBar`) を開閉する。閉じると入力を消す。
- `findMatches` が `layoutGraph` の行 (読み込み済みのコミット) だけを対象に、件名・作者名・メール・ハッシュ前方一致・ref 名を大文字小文字無視で照合する。`hasMore` のときは placeholder と件数の横に「読み込み済み N 件」を出す。
- 一致件数は「3 / 12」。前へ / 次へ (Enter で次へ、循環)。移動時にその行を `setSelected` し、`FlatList.scrollToIndex` でスクロールする。行高が固定 (26px) なので `getItemLayout` を使う。一致しない行は不透明度を下げ、現在の一致の行は左にアクセント色の線を引く。
- スクロールと選択は入力・前へ / 次へのイベントで行い、10 秒ごとの再取得では動かさない (`matchPos` は件数に合わせて丸めるだけ)。詳細表示で行が伸びるため、選択中の行より下では `getItemLayout` のオフセットがずれうる。ずれたら `onScrollToIndexFailed` が `scrollToOffset` で補う。

## 4. 前提と制約

- `git` がデーモン側の PATH にあること。無ければ `rev-parse` が失敗し、Git リポジトリではないときと同じエラー文になる。
- Git でないワークスペースは `ok: false` のエラー文を表示する。コミットが 0 件のリポジトリは「まだコミットがありません。」。
- `custom` 選択ではタグを含めない (`--tags` は `all` のときだけ)。`head` も同様。
- 大きなリポジトリでは、`--max-count` の 5001 件まで、タイムアウト 20 秒、出力 64MB が上限。`--date-order` のため全体の走査コストはリポジトリ規模に依存する。
- 描画は FlatList (`initialNumToRender` 40、`windowSize` 11)。行高は固定 26px。
- 読み取りに加えて、タグ操作のために書き込みも行う (`docs/adr/0006-git-graph-write-operations.md`)。実行するのは `log` / `for-each-ref` / `rev-parse` / `symbolic-ref` / `remote` / `tag` / `tag -d` / `push` / `check-ref-format` / `show-ref` / `branch` / `branch -d` / `branch -D` / `switch` / `switch -c --track` / `cherry-pick` / `cherry-pick --abort` / `status --porcelain --untracked-files=no` / `rev-list` / `ls-files -u` / `remote add` / `remote remove` / `remote rename` / `remote set-url` / `remote get-url` / `fetch` (ブランチ・cherry-pick は `docs/adr/0009-git-graph-branch-and-cherry-pick.md`、リモートは `docs/adr/0013-git-graph-remote-management.md`)。
- チェックアウトはワークスペースの作業ツリーを切り替える。`--force` は使わないので、未コミットの変更と衝突したときは失敗する。cherry-pick は追跡中のファイルに未コミットの変更がないときだけ実行する。
- 検索はまだ読み込んでいないコミットには効かない。
- リモートを削除・名前変更すると、保存済みのブランチ選択にあるそのリモートのブランチは `missingRefs` になる (選択の書き換えはしない)。
- push と fetch はデーモンのホストの git の認証情報を使う。プロンプトは出さず、認証が必要で通らなければ失敗として返す。
- 設定の保存先はデーモンのホスト (scope `host`)。別ホストのデーモンには引き継がれない。

## 5. 変更時の注意

- 引数インジェクション対策を維持する。`custom` の `refs` はクライアント入力なので、必ず `for-each-ref` の出力と照合した値だけを `git log` に渡し、`--end-of-options` の後ろに置く。コマンド文字列の連結や、照合を外す変更をしない。スキーマの `max(1024)` / `max(1000)` は件数と長さの上限にすぎず、安全性の根拠ではない。
- パースは `FORMAT` の並び (`%H %P %D %an %ae %at %s`) と US/RS 区切りに直結している。フィールドを足す・並べ替えるときは `parseLog` の分割と `commitSchema` を揃える。件名に US/RS が含まれると壊れる。`BRANCH_FORMAT` も `listBranches` の分割と対応している。
- `refs/stash` の除外と `%D` の分類 (`HEAD -> `, `tag: `) は git の出力文言に依存する。
- `server.registerSettings(branchSettings)` を外さない。外すとクライアントの `useSettings` が `ready` にならず、ブランチの選択が保存されない。
- 設定スキーマ (`branchSettings`) の形を変えるときは `version` を上げ、移行処理を検討する。現状は version 1 で migrate は無い。キー `repos` / id `branches` を変えると保存済みの選択が失われる。
- `selection` は `git-graph` のクエリキーに入っている。選択の形を変えると別キャッシュになる。ブランチ一覧キーを変えるなら `GitGraphPanel.tsx` だけを直せばよい。
- タグ操作の検証 (リポジトリ → コミット → タグ名 → リモート → 存在) と `--end-of-options` を外さない。クライアント入力をコマンド文字列に連結しない。エラー文・ログの `redact` も外さない。
- ブランチ操作・cherry-pick も同じ。`--force` / `--discard-changes` を足さない。ブランチ名は `check-ref-format refs/heads/<name>` + 先頭 `-` の拒否 (`--branch` は `--end-of-options` と併用できない)。チェックアウト・削除の対象は `listBranches` と照合する。cherry-pick は失敗後に途中状態 (`CHERRY_PICK_HEAD`) を残さない。
- リモート操作も同じ。新しい名前と URL の検証 (`validNewName` / `cleanUrl`) を外さない。git 自身は `-x` という名前や `--upload-pack=x` という URL、空の URL を受け付ける (`docs/history/2026-12-22-git-graph-remote-commands-pitfalls.md`)。一覧で返す URL は必ず `maskUrl` を通し、生の URL をログやエラー文に出さない。fetch に `--prune` を足さない。
- `server/common.ts` の `envWith` を使い、`execCommand` の `env` には必ず `process.env` を展開する。
- RPC 名は `git-graph.log` / `git-graph.branches` / `git-graph.tag.create` / `git-graph.tag.delete` / `git-graph.tag.push` / `git-graph.branch.create` / `git-graph.branch.checkout` / `git-graph.branch.delete` / `git-graph.cherry-pick` / `git-graph.remotes` / `git-graph.remote.add` / `git-graph.remote.remove` / `git-graph.remote.rename` / `git-graph.remote.set-url` / `git-graph.remote.fetch`。変更時は `shared/git.ts` と `index.server.ts`、クライアントの `useRpc` を揃える。
- `limit` の上限 5000 は `shared/git.ts` (スキーマ) と `GitGraphPanel.tsx` (`Math.min(.., 5000)`) の 2 か所にある。
- 配布物は `package.json` の `files` に列挙されたものだけ。ファイルを足したら `files` も更新する (`client/` などはディレクトリ単位で含まれる)。
- 確認は `npm run typecheck`。反映は `paseo plugin reload paseo-git-graph`。
