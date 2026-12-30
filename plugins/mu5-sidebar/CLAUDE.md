# mu5-sidebar 設計

## 1. 概要

Paseo のサイドバービュー「mu5 Sidebar」を追加するプラグイン。プロジェクトごとに区切り線を入れ、ワークスペースを見出しの下にインデントして並べる。Settings > Sidebar > Sidebar view で選んだときだけ使われる。プラグイン ID は `mu5-sidebar`、要求 Paseo は `>=0.19.2`。

## 2. 構成

| ファイル | 役割 |
| --- | --- |
| `index.client.tsx` | `client.addSidebarView` で `divided-workspaces`、`client.addSettingsScreen` で設定画面を登録する |
| `index.server.ts` | `project_icon.get`・`project.remove`・`project.reveal`・`pull_requests.list` / `pull_request.get` の RPC ハンドラを登録し、対応中セッション用のターンのフックを付ける |
| `client/divided-workspaces.tsx` | ビュー本体。Pinned、プロジェクトの見出しとワークスペース行、非表示のプロジェクト一覧、設定の読み書き |
| `client/follow-up-sessions.tsx` | ワークスペース一覧の上の「対応中」セクション `FollowUpSessions`（許可待ち・実行中・未確認・下書きありなどのセッションと「完了」ボタン）。見出しで折りたためる |
| `client/settings-screen.tsx` | プラグイン設定画面 `SettingsScreen`（非表示ボタンと PR 表示のスイッチ、サブエージェントのワークスペースの扱い、名前・ブランチ・PR タイトルの切り詰め/折り返し、文字の大きさ） |
| `client/text-scale.ts` | 文字の大きさの倍率をかける `scaled(textScale, n)` |
| `client/reorderable.tsx` | ドラッグで並べ替える縦リスト `Reorderable`（PanResponder 製）と、並び順の適用・保存用の `applyOrder` / `mergeOrder` |
| `client/workspace-menu.tsx` | ワークスペースの「…」メニュー（名前変更・ピン留め・ラベル・Git サブページ（ブランチ名のコピー・PR の関連づけ）・パスのコピー・アーカイブ） |
| `client/remove-project.tsx` | プロジェクト削除の確認ダイアログ `RemoveProjectDialog`（`project.remove` RPC を呼ぶ） |
| `client/project-menu.tsx` | プロジェクトの見出しの右クリック／長押しで出るメニュー `ProjectMenu`（Finder で表示・プロジェクト設定・削除） |
| `client/project-icon.tsx` | プロジェクトアイコン。RPC で取得し、無ければ頭文字を出す |
| `client/pull-request.tsx` | フック `useWorkspacePullRequests`（`pull_requests.list` を react-query で取り、ブランチに合う PR と手動で関連づけた PR を返す）と `usePullRequestSuggestions`（関連づけの候補）、`useBranchPullRequest`（メニュー用にブランチに合う PR を返す。スイッチは無視）、メタデータの読み書きヘルパー（`readLinkedPullRequests` / `readBranchPullRequestEnabled` / `parsePullRequestInput`）、PR の行 `PullRequestLine` |
| `client/status-indicator.tsx` | ワークスペースの状態表示（実行中のスピナー、入力待ち・失敗・完了の色付きの点、待機中は `foregroundMuted` の中抜きの丸。スピナーは自身のエージェントの実行中がテーマの `accent`、バックグラウンド作業・サブエージェントの待ちだけなら青） |
| `client/workspace-activity.ts` | フック `useWaitingWorkspaces`（実行中・待ちのワークスペース key の集合）と、その判定をする純粋関数 `computeWorkspaceActivity` |
| `client/quick-workspace.ts` | フック `useQuickWorkspace`。見出しの `+` で、ワークスペースとエージェント・ターミナルを作って開く |
| `client/chat-title.ts` | フック `useChatTitle`。名前が未設定のワークスペースに出す、最初のチャットのタイトル |
| `client/errors.ts` | エラー文言の整形 `errorMessage` |
| `client/web.ts` | アプリ内ルートへの遷移（プロジェクト設定を開く） |
| `server/project-icon.ts` | `project_icon.get` のハンドラ。デーモンからプロジェクトを引き、カスタムアイコンは Paseo のホームから読み、無ければ `auto-icon.ts` に任せて data URI で返す |
| `server/auto-icon.ts` | リポジトリ内のアイコン（`favicon.*`・`icon.png`・`logo.*` など）を Paseo と同じ規則で探す |
| `server/pull-requests.ts` | `pull_requests.list`（`gh pr list`）と `pull_request.get`（`gh pr view <番号>`）のハンドラ。プロジェクトのルートで実行し、同じ `toItem` で項目に変換する |
| `server/project-remove.ts` | 同梱の paseo CLI を `execFile` で実行して、プロジェクトを削除する |
| `server/project-reveal.ts` | `project.reveal` のハンドラ。プロジェクトのルートを `open -R` で Finder に表示する |
| `server/follow-up.ts` | `agent.turn.before` / `agent.turn.after` のフックで、ターンの ID と返信待ちかをエージェントのメタデータに書く |
| `shared/project-reveal.ts` | `project.reveal` の RPC 定義 |
| `shared/follow-up.ts` | 対応中の判定 `followUpStatus` とメタデータのキー |
| `shared/preferences.ts` | 端末ごとの表示設定 `layoutPreferences` |
| `shared/options.ts` | 端末ごとの機能スイッチ `sidebarOptions` |
| `shared/project-icon.ts` | `project_icon.get` の RPC 定義 |
| `shared/pull-requests.ts` | `pull_requests.list` / `pull_request.get` の RPC 定義 |
| `shared/project-remove.ts` | `project.remove` の RPC 定義とプロジェクト ID の正規表現 |

## 3. データの流れ

### プロジェクトとワークスペース

- `useProjects({ orderBy: "displayName" })` で全プロジェクト、`useWorkspaces` でワークスペースを取る。
- 表示するのは `!background && !archivingAt` のワークスペースだけ。ピン留めされたものは Pinned に、それ以外は所属プロジェクトの下に出る。ただし、ほかのワークスペースの子は下の「親子のワークスペース」に従う。
- `DividedWorkspaces` は表示中の全ワークスペースを `groupBy: item => item.project.key` で 1 回取り、ワークスペース key → プロジェクト key の Map を作って `isChild` に使う（`where` は 1 件ずつしか見られないため）。
- 表示名は `workspace.title ?? 最初のチャットのタイトル ?? workspace.name`（`useChatTitle`）。最初のチャットは、そのワークスペースの `background` でなく親の無いエージェントのうち、タイトルが空でない最も古いもの。アーカイブ済みのエージェントはクライアント状態に無いので、最初のチャットをアーカイブすると次のチャット、無ければ既定の名前に戻る。表示だけで Paseo 側の名前は変えない（`setTitle` を呼ばない）ので、既定のサイドバーではブランチ名のまま。並び順（`sortWorkspaces`）には影響しない。
- 状態の丸は `workspace.indicator` と、`useWaitingWorkspaces` が返す 2 つの集合で決まる。`DividedWorkspaces` で 1 回だけ呼び、`PrefsContext` の `activity` で各行に配る。
  - `running`: `background` でないエージェントが実行中（`running` / `initializing`）のワークスペース。ただし親エージェントが同じワークスペースにいるサブエージェントは `waiting` に入れる。
  - `waiting`: 上のサブエージェントのあるワークスペース、`backgroundWork.count > 0` のエージェントがいるワークスペース、そうした実行中・作業ありのエージェントの祖先エージェントがいるワークスペース、さらにそれらの祖先ワークスペース（`parentWorkspace`）。親子の表示設定（ツリー・非表示・通常の行）、プロジェクト、ピン留めには左右されない。循環は訪問済みの記録で打ち切る。
  - 表示の優先順位: 入力待ち・失敗の点 → `indicator === "running"` ならスピナー（`waiting` かつ `running` に無ければ青、それ以外はテーマの `accent`）→ `waiting` なら青のスピナー（完了の緑の点より優先。子が作業中の親はたいてい自分のターンを終えているため）→ 完了の点 → 待機中の中抜きの丸。
  - 青はテーマに対応するトークンが無いので固定の 2 色（明るい背景 `#2563eb`、暗い背景 `#60a5fa`）を `surface0` とのコントラストで選ぶ（`follow-up-colors.ts` の `contrastingColor`）。詳細テキスト（待機中）は変えない。
- 手動の並び順が無いワークスペースは `lastPromptAt`（無ければ `createdAt`）の新しい順、同じなら名前順。

### 表示設定（`layoutPreferences`）

- `defineSettings`、`id: "layout"`、`scope: "device"`、`version: 1`。キーはホストをまたいで一意な ref の key。
  - `collapsed`: 折りたたんだプロジェクトと、子を畳んだ親ワークスペース。「対応中」セクションを折りたたむと `FOLLOW_UP_GROUP`（`"__follow-up__"`）も入る
  - `projectOrder`: プロジェクトの手動の並び順。載っていないものは後ろ
  - `workspaceOrder`: グループ（プロジェクトの key、`PINNED_GROUP`、または子を持つ親ワークスペースの key）ごとのワークスペースの並び順。載っていないものは前
  - `hidden`: 非表示にしたプロジェクト
- 読み込み前は `EMPTY_PREFS`。読み込み後は `{ ...EMPTY_PREFS, ...settings.values }` にして、古い保存値に無い項目を補う。
- 保存は楽観的更新。`settings.save(next, revision)` の間は `optimistic` を出し、revision が進むか保存に失敗したら捨てる。
- 子コンポーネントは `PrefsContext` から `prefs` と操作（`toggleCollapsed` / `saveProjectOrder` / `saveWorkspaceOrder` / `setHidden` / `openMenu` / `openProjectMenu` / `openRemove` / `forgetProject` / `setDragging`）を受け取る。

### 機能スイッチ（`sidebarOptions`）

- `defineSettings`、`id: "options"`、`scope: "device"`、`version: 3`（サーバー側の登録は不要）。`layoutPreferences` とは別の定義。
  - `showHideButton`: 見出しの非表示ボタン（目のアイコン）を出すか。既定は `false`
  - `showPullRequests`: ワークスペースの行にブランチの PR を出すか。既定は `true`（バージョンは上げず `.default` で補う）。読み込み前は `false`（クエリを早まって発行しないため）
  - `childWorkspaces`: ほかのワークスペースのエージェントが作ったワークスペースの扱い。`"tree"`（親の下に入れ子、既定。読み込み前もこれ）、`"hide"`（出さない）、`"flat"`（通常の行と同じ）。バージョンは上げず `.default` で補う
  - `projectNameOverflow` / `workspaceNameOverflow` / `branchOverflow` / `pullRequestTitleOverflow`: それぞれ長い文字を `"truncate"`（1 行で切り詰め、既定）か `"wrap"`（折り返し）で出すか。対象は順に、プロジェクト名（見出しと非表示一覧）・ワークスペース名・その下の詳細（ブランチ名または状態の表示）・PR タイトル
  - `fontSize`: ワークスペース名の文字の大きさ（px）。`z.number().int().min(9).max(24)`、既定は `12`（`BASE_FONT_SIZE`）。ほかの文字の大きさは同じ比率で変わる（倍率 = `fontSize / BASE_FONT_SIZE`）
  - バージョン 2: v1 の単一の `textOverflow` を廃止。`migrate` が v1 の `textOverflow` の値を 4 つの新フィールドすべてに引き継ぎ、他のフィールドはそのまま残す
  - バージョン 3: `textScale`（文字列の倍率）を廃止して `fontSize` に置き換え。`migrate` は v1 を v1→v2 の変換にかけたあと v2→v3 を行う。v2→v3 は `fontSize = clamp(round(12 * Number(textScale)), 9, 24)` を入れて `textScale` を消す（`textScale` が無い・不正なら `fontSize` を入れず既定の 12 になる）
- 編集はプラグイン設定画面（`client/settings-screen.tsx`、`addSettingsScreen`）のスイッチ・セレクト・文字の大きさの入力欄（`SettingsInput`。入力のたびに 9〜24 の整数か調べ、有効なときだけ保存し、無効ならエラーを出して保存しない）。保存失敗は画面に出す。
- `DividedWorkspaces` が `useSettings(sidebarOptions)` で読み、`PrefsContext` の `showHideButton`、`projectNameLines` / `workspaceNameLines` / `branchLines` / `pullRequestTitleLines`（`numberOfLines` に渡す値。切り詰めは `1`、折り返しは `undefined`）として渡す。読み込み前は `false` と、すべて `1`。`textScale` は数値の倍率（`values.fontSize / BASE_FONT_SIZE`、読み込み前は `1`）を `PrefsContext` に入れる。`client/text-scale.ts` の `scaled(textScale, n)` が `Math.round(n * textScale)` を返し、ビューの `fontSize` / `lineHeight` はすべてこれを通す。`FollowUpSessions` と `PullRequestLine` は `PrefsContext` の外の部品なので `textScale` を props で受け取る。`ProjectIcon` は `textScale` の props で枠を `max(16, scaled(16))` に広げる（頭文字がはみ出さないように。画像のアイコンも同じ大きさ）。ポップオーバーのメニュー・ダイアログと設定画面は拡大しない。

### 親子のワークスペース

サブエージェントを専用のワークスペース（worktree など）で起動すると、プロジェクトに無関係に見える行が増える。スナップショットの `parentWorkspace`（作成元エージェントのワークスペース）を使って、親の下に入れるか隠す。

- 子とみなす条件（`DividedWorkspaces` の `isChild`。`PrefsContext` で配る）: `childWorkspaces` が `"flat"` でない、自身がピン留めされていない、`parentWorkspace` があり、その親が表示中（`visible`）で同じプロジェクト。満たさないもの（親がアーカイブ済み・無い、別のプロジェクト、ピン留めした子）はどの設定でも通常の行になるので、親をアーカイブしても辿れなくならない。
- プロジェクトの一覧は子を除く（`"tree"` と `"hide"`）。折りたたみ時の数も残った最上位の行の数。
- `"tree"` では `WorkspaceRow` が `useChildWorkspaces` で直接の子を取り、自分の行の下に `WorkspaceList`（`group` は親の key、字下げは 1 段ごとに `CHILD_INDENT`）を出す。再帰するので孫も入る。Pinned の親の子は Pinned の中に入る。
- 子を持つ行は、状態の丸の左（ほかの行ではグリップの位置）に開閉のシェブロンを常に出し、グリップは `GRIP_WIDTH - 2` だけ左（下限 0）にずらす。シェブロンは行の `Pressable` の兄弟なので、押してもワークスペースは開かない。状態は `prefs.collapsed`（`toggleCollapsed(親の key)`、既定は展開）。畳んでいる間は子を描画せず、直接の子の数を「…」の前に出す。
- 子は行のホバー領域とグリップの外だが、親と同じ `Reorderable` の項目の中にあるので、親をドラッグすると一緒に動く。
- `"hide"` で隠した子のセッションも「対応中」には出る。

### 並べ替え

- `Reorderable` は各項目の高さだけを測り、位置は現在の順で高さを足して出す（react-native-web の onLayout は移動だけでは発火しないため）。
- ドロップ後は `mergeOrder(表示中のkey, 保存済み)` で保存する。今は表示していない key（オフラインのホストや非表示のプロジェクト）は末尾に残る。
- ドラッグ中は ScrollView のスクロールを止め、ドラッグ中のプロジェクトはワークスペースを畳んで出す。

### プロジェクトの非表示

- 見出しの目のアイコン（ホバー時、またはタッチ用レイアウトでは常に表示）で `hidden` に追加する。このボタンは既定でオフで、プラグイン設定の「プロジェクトの非表示ボタンを表示」（`showHideButton`）をオンにしたときだけ出る。
- 一覧の一番下の「非表示のプロジェクト (N)」（既定で閉じている。ボタンの設定に関係なく、非表示のプロジェクトがあれば出る）から `hidden` を外して戻す。
- 非表示は Paseo からプロジェクトを消さない。プラグイン SDK にプロジェクトを削除・アーカイブする API が無いため（`docs/adr/0002-sidebar-hide-projects.md`）。削除は別の操作（下の「プロジェクトの削除」）。
- 非表示のプロジェクトでも、ピン留めしたワークスペースは Pinned に残る。

### プロジェクトのメニュー

見出しの左側（開閉のシェブロン・アイコン・名前）を右クリック（web / デスクトップ）／長押しすると `ProjectMenu` が開く。`+` の右クリック／長押しは別で、New workspace 画面を開く。`DividedWorkspaces` がメニューを 1 つ持ち、`PrefsContext` の `openProjectMenu(reference)` で開く。

- 「Finder で表示」: `project.reveal` RPC を `useMutation` で呼ぶ。成功したら閉じ、失敗は toast（メニューは開いたまま）。
- 「プロジェクト設定」: 歯車と同じ `openProjectSettings`。
- 「削除…」: メニューを閉じて、下の「プロジェクトの削除」の確認ダイアログを開く。

サーバー（`server/project-reveal.ts`）は `paseo.projects.list()` から `projectId` のルートを引き（クライアントからパスは受け取らない）、`/usr/bin/open -R <ルート>` を `execFile`（引数配列、10 秒、シェルなし）で実行する。このホストに無いプロジェクト、絶対パスでないルート、存在しないルート（外付け SSD を外したときなど）、macOS 以外、コマンドの失敗は、投げずに `{ revealed: false, error }`（日本語）で返す。

### プロジェクトの削除

見出しの右側は、ホバーで出るボタンが現れても名前の幅が変わらないようにしている（折り返し表示で行の高さが揺れないため）。目のアイコンは `showHideButton` のとき常に幅を取り、ホバー外では透明・無効。ゴミ箱と、折りたたみ時のワークスペース数は同じ固定幅の枠 `ACTION_SLOT_WIDTH` を共有し、ホバー時（タッチ用レイアウトでは常に）はゴミ箱、それ以外は数を出す。

見出しのゴミ箱アイコン（赤。目のアイコンと同じ条件で表示）と、非表示一覧の各行のゴミ箱アイコンから、Paseo 既定のサイドバーの「Remove project」と同じ削除ができる。

- クライアント: `DividedWorkspaces` が `removeFor` を持つ単一のダイアログ（`RemoveProjectDialog`）を出し、`PrefsContext` の `openRemove(reference)` で開く。確認後に `project.remove` RPC を `useMutation` で呼び、失敗は toast、成功したら閉じて `forgetProject` で `hidden` / `collapsed` / `projectOrder` / `workspaceOrder[key]` からそのプロジェクトの key を 1 回の `save` で消す。
- サーバー: SDK に削除 API が無いので、同梱の paseo CLI を実行する（`docs/adr/0007-sidebar-remove-project-via-cli.md`）。実行ファイルは環境変数 `PASEO_CLI`（無ければ PATH の `paseo`）、`PASEO_HOME` があれば `--home` で渡す。シェルを通さず引数配列で、30 秒のタイムアウト付き。
  1. `project ls --json [--home H]` で、そのデーモンが対象の `projectId` を持つか確認する。無ければ削除せずエラーを返す。
  2. `project delete <projectId> --json [--home H]` を実行する。
- `projectId` は `^prj_[A-Za-z0-9]+$` で、RPC の入力とサーバーの両方で検証する。
- ディスク上のファイルは変更されない。

### プロジェクトアイコン

- クライアントは `iconRevision` の有無に関係なく `project_icon.get` を呼ぶ。`iconRevision` はアプリ側で `projectCustomIconRevision ?? projectIconRevision ?? null` として作られ、自動アイコンでは null になりうるため。react-query のキーは `["project-icon", hostId, projectId, iconRevision]` で、`staleTime: Infinity`。
- サーバーはハンドラの `context.paseo.projects.list()` から `projectId` のプロジェクトを引く（RPC 1 回につき 1 回。ルートパスはクライアントから受け取らない）。無ければ `{ uri: null }`。
  - `projectCustomIconRevision` があれば、`<PASEO_HOME or ~/.paseo>/projects/icons/<sha256(projectId)>.bin` を読み、先頭のバイトから MIME を判定して data URI を返す。1 MiB を超えるもの、判定できないもの、ファイルが無いものは `{ uri: null }`。
  - 無ければ、`server/auto-icon.ts` が Paseo デーモンと同じ規則でリポジトリ内のアイコンを探す（`public` / `static` / `assets` などの優先ディレクトリ → `packages/*`・`apps/*` → ルート直下の順。ファイル名の優先順位、無視するディレクトリ、32 KiB 以下、正方形のみ、ICO は最大の PNG フレームを使う、といった規則も同じ）。見つけたファイルの realpath がプロジェクトのルートの外なら使わない。ルートが絶対パスでない場合も探さない。

### ワークスペースの PR 表示

- サーバー（`server/pull-requests.ts`）: `paseo.projects.list()` から `projectId` のルートを引き（クライアントからパスは受け取らない。無い・絶対パスでないときは空）、そのルートを cwd に `gh pr list --state all --limit 100 --json number,title,url,state,isDraft,headRefName,isCrossRepository,updatedAt` を `execFile`（引数配列、20 秒、シェルなし）で実行する。`gh` は PATH → `FALLBACK_PATHS`（gh-auth-selector と同じ一覧を複製）の順に探す。
- `isCrossRepository: true`（フォークの PR）は捨てる（ヘッド名がローカルのブランチと偶然一致するのを避ける）。状態は `OPEN`+`isDraft` → `draft`、`OPEN` → `open`、`MERGED` → `merged`、`CLOSED` → `closed`。
- 失敗（gh が無い・GitHub のリポジトリでない・未ログイン・JSON が不正）は投げず `{ pullRequests: [], error }`（短い 1 行、トークンは含めない）で返し、`console.error` を 1 回出す。クライアントはエラーのとき何も出さない。
- クライアント（`client/pull-request.tsx`）: キー `["pull-requests", hostId, projectId]`、`staleTime` 60 秒、`refetchInterval` 120 秒。1 プロジェクトにつき 1 クエリで、同じプロジェクトの全行が react-query のキャッシュを共有する。`showPullRequests` が off、または `workspace.branch` が null のときは無効。
- 対応づけ: `headRefName === workspace.branch` の PR のうち、open / draft を merged / closed より優先し、同じなら `updatedAt` が新しいもの。
- 表示: 行のタイトル・詳細の下に Lucide アイコン（draft `GitPullRequestDraft`、open `GitPullRequest`、merged `GitMerge`、closed `GitPullRequestClosed`）と `#番号 タイトル`。色は open `statusSuccess`、draft `foregroundMuted`、merged は固定の `#a371f7`（テーマにトークンが無い）、closed `statusDanger`。PR の行は押せる要素にしていない（`View`）。押すと行と同じくワークスペースが開く。以前はブラウザで PR を開いていたが、誤クリックが多かったのでやめた。
- 手動の関連づけ（ハイブリッド）: 行には「ブランチに合う PR」に続けて「ユーザーが関連づけた PR」を、番号で重複を除いて出す。ワークスペース名からの推測はしない（採用して取り消した）。関連づけはワークスペースのメタデータ `mu5-sidebar.pullRequests`（`number[]`。正の整数・重複なし・最大 10 件）に `handle.setMetadata` で保存し、空になったら `null` を書く。読むときは整数以外を無視する。番号はそのプロジェクトのリポジトリの PR として解釈する。
- 関連づけた番号は、一覧クエリに載っていればその項目を使い、無ければ `["pull-request", hostId, projectId, number]`（`useQueries`、`staleTime` 60 秒、`refetchInterval` 120 秒）で `pull_request.get` を呼ぶ。一覧クエリは `branch` があるか関連づけがあるとき有効。`pull_request.get` は `gh pr view <番号> --json` を実行し（番号は `String(number)` で渡す）、明示的に関連づけたものなのでフォークの PR も許す。失敗は `{ pullRequest: null, error }` で返す。
- ブランチの自動対応のワークスペースごとのスイッチ: メタデータ `mu5-sidebar.branchPullRequest` が厳密に `false` のときだけ自動対応をやめる（それ以外は既定どおりオン。`readBranchPullRequestEnabled`）。オフのとき `useWorkspacePullRequests` は `pickPullRequest` の結果を足さず、一覧クエリの `enabled` でもブランチを無いものとして扱う（関連づけがあるときだけ一覧を取る）。`local` のワークスペースはプロジェクトのチェックアウトを共有するため、そこが古いブランチにいると新しいワークスペースがみなその（マージ済みの）PR を出してしまうのを避けるためのもの。
- 取得は直近 100 件までなので、古いブランチの PR は一致しないことがある（`docs/adr/0012-sidebar-pull-requests-via-gh.md`）。

### ワークスペースのメニュー

- `paseo.workspaces.ref(reference)` の操作（`rename` / `setPinned` / `setLabel` / `archive` など）を `useMutation` で実行する。
- メインページは Rename / Pin・Unpin / Labels… / Git… / Copy path / 区切り / Archive…。ブランチ関連は「Git…」ページ（`page === "git"`。ブランチ名の薄い表示、Copy branch name、「PR を関連づける…」、Back）にまとめ、「PR を関連づける」ページの Back は Git ページに戻る。`#N の関連づけを解除` の行は PR ページにだけある。
- 「PR を関連づける」: テキスト入力で `123` / `#123` / `https://github.com/<owner>/<repo>/pull/<n>` を受け付け、番号を取り出して `mu5-sidebar.pullRequests` に足す。不正な入力はインラインでエラーを出して保存しない。重複は何もしない。入力欄の下に候補（`usePullRequestSuggestions`）を最大 3 件出す。`pull_requests.list` の一覧（キー `["pull-requests", hostId, projectId]` を行の表示と共有。このページを開いている間だけ有効）から、関連づけ済みを除き、入力が URL でなければ番号の前方一致かタイトルの部分一致（大文字小文字無視、先頭の `#` は無視）で絞り、`updatedAt` の新しい順に並べる。押すと入力と同じ経路（`linkPullRequestNumber`）で足す。関連づけ済みの PR は「#N の関連づけを解除」の行として並び、押すとその番号を除いて保存する。ワークスペースのメタデータは `useWorkspace` のスナップショットから読む。
- 「PR を関連づける」ページの関連づけ解除の行の先頭に、ブランチの PR の扱いを出す（`useBranchPullRequest` が同じ一覧クエリ `["pull-requests", hostId, projectId]` を共有。ページを開いている間だけ有効）。スイッチがオンでブランチに合う PR があり、手動の関連づけに無ければ「#N の関連づけを解除（ブランチ）」（`Unlink`）を出し、押すと `handle.setMetadata({ "mu5-sidebar.branchPullRequest": false })` を `run.mutate` で書く。スイッチがオフで `workspace.branch` があれば「ブランチ（<branch>）の PR を自動で関連づける」（`GitBranch`）を出し、押すと `null`（既定のオン）を書く。ブランチ経由で出ている PR は候補（`usePullRequestSuggestions`）から除く。チェックボックスは廃止した。どちらも `run.isPending` の間は無効。
- 既読・未読の切り替え、フォルダを開く、複数選択は SDK に API が無いので出していない。

### ワークスペースの即時作成

見出しの `+` は New workspace 画面を出さず、プロジェクトのディレクトリでワークスペースを作る（`useQuickWorkspace`）。従来の画面は `+` の右クリック（web / デスクトップ）／長押しで開く。

- `getPaseoClient(hostId).agents.list` で直近 50 件（作成日の新しい順、アーカイブ済みを含む）を取り、`background` でなく、親エージェントのラベル `paseo.parent-agent-id` が無く、`model` があるものを 1 つ選ぶ。ペイロードに `parentAgentId` は無く、親の有無はこのラベルで判定する（アプリ側の `createPluginAgentSnapshot` も同じラベルから親を出す）。
- 選んだエージェントの provider / model / modeId / thinkingOptionId を `PaseoAgentConfig` に引き継ぐ（`provider` は `provider/model` 形式）。該当が無ければ `openProject` で従来の画面を開く。そこで一度始めれば次回から引き継げる。
- `projects.ref(reference).createWorkspace()` でワークスペースを作り、`terminals.create()` と `agents.create({ config })`（プロンプトなし）を並行に始める。作成とエージェント起動の失敗を分けるため、`createWorkspace` に agent は渡さない。失敗は toast で知らせ、片方が失敗してももう片方は残す。
- エージェントがクライアント状態に現れたら `navigation.openAgent(ref)` を呼ぶ。`openAgent` がチャットタブを前面で開き、ターミナルのタブは Paseo が後ろに足す。`openWorkspace` を先に呼ぶとタブの順序と前面が不定になるため使わない。
- エージェントの作成に失敗した、または作成後 5 秒たっても ref が現れない場合は、`useWorkspaces` から取った ref で `openWorkspace` を呼ぶ。それも 5 秒で現れなければ何も開かずに終える。どの経路でも最後は `creating` が false に戻り、開くのは 1 回だけ。
- ref は自作せず、`useAgents` / `useWorkspaces` が返したものを使う。待っていない間の購読は空を返す `where` にしている。

## 4. 前提と制約

- プロジェクトアイコンの保存場所と、リポジトリ内のアイコンを探す規則（Paseo デーモンのロジックの複製）は、どちらも Paseo の公開 API ではない（`docs/adr/0003-project-icon-from-paseo-home.md`）。配置や規則が変わると、ずれた結果になるか頭文字の表示に戻る。
- プロジェクト設定を開く処理もアプリのルートに依存する（Web では `history.pushState` + `popstate`、ネイティブでは `paseo://` のディープリンク）。ルートが変わると開けなくなる。
- `+` で作るワークスペースはプロンプトなしで作るので、Paseo が最初のプロンプトから付ける自動命名は働かず、Paseo 側の名前はブランチ名などの既定のままになる。このビューでは最初のチャットのタイトルを表示名にして補っている。既定のサイドバーでは補われない。名前は「…」メニューで変更できる。
- `+` は使わなくてもエージェントを 1 つ作り、権限モードなども直近のエージェントから引き継ぐ（`docs/adr/0004-quick-workspace-idle-agent.md`）。
- プロジェクトの削除は同梱の paseo CLI（`PASEO_CLI`）の `project ls` / `project delete` に依存する。CLI の引数や出力が変わると削除できなくなる（エラーを toast で出す）。`useRpc` は送り先のホストを選べず、RPC はアプリが選んだホストに届くので、別ホストのプロジェクトは削除できない（サーバーが自分のデーモンに無い ID を拒否する）。
- PR 表示はデーモンのマシンに `gh` があり、リポジトリを見られるアカウントでログイン済みであることが前提。GitHub のみ。RPC はアプリが選んだホストに届く。
- 「Finder で表示」はデーモンのマシンで Finder を開くので、別のマシンから操作しているときは手元には出ない。macOS のみ。RPC はアプリが選んだホストに届くので、そのホストのプロジェクトにしか使えない。
- 設定は端末ごとなので、別の端末では折りたたみ・並び順・非表示が引き継がれない。

## 5. 変更時の注意

- `layoutPreferences` の既存の項目の型や意味を変えるときは `version` を上げて `migrate` を書く。項目の追加は `.default(...)` を付ければ version を上げなくてよい（読み込み時に `EMPTY_PREFS` でも補っている）。
- 並び順を保存するときは `mergeOrder` を通す。表示中の key だけで上書きすると、オフラインのホストや非表示のプロジェクトの位置が消える。
- `PaseoAgentConfig`（`client/quick-workspace.ts`）は `@getpaseo/client` から import せず、`getPaseoClient` の戻り値の `agents.create` の引数から導いている。直接 import すると GitHub からのインストールでビルドに失敗する（`docs/history/2026-12-11-git-install-without-node-modules.md`）。
- 型チェックは DOM ライブラリ無しで通している。`window` などを使うときは `client/web.ts` のように必要な分だけ宣言する。
- react-native-web 専用のプロパティ（`onContextMenu`、`cursor` など）は `Platform.OS === "web"` のときだけ渡し、型は `as object` で逃がしている。
- サイドバービューに文字を足すときは、`fontSize` / `lineHeight` に直接数値を書かず `scaled(textScale, n)` を使い、スタイルを `useMemo` で作る場合は依存に `textScale` を入れる。
- 機能を変えたら `README.md`（日本語）と `OVERVIEW.md`（英語）も更新する。
