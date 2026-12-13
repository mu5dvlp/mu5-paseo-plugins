# docker-dashboard 設計

## 1. 概要

デーモンと同じマシンの Docker から、Compose プロジェクトとコンテナ (と、イメージ・ボリューム・ネットワーク) を一覧し、コンテナとプロジェクトの起動・停止・再起動、ログの表示ができる。入口はサイドバー上部 (header) の行、Command Center、ワークスペースのパネル。プラグイン ID は `docker-dashboard`、要求 Paseo は `>=0.20.2`。docker の CLI を `execCommand` で呼ぶだけで、Docker Engine API には直接つながない。破壊的な操作 (`down`、削除、`exec`) は作らない。方式を選んだ理由は `docs/adr/0008-docker-dashboard-operations.md`。

## 2. 構成

| ファイル | 役割 |
| --- | --- |
| `index.client.tsx` | 画面 `dashboard`、ワークスペースパネル `docker`、サイドバー header 項目 `docker`、Command Center 項目 2 つ、設定画面を登録 |
| `index.server.ts` | 設定と 7 つの RPC を登録。RPC のたびに設定の `dockerPath` を `DockerCli` に反映する |
| `shared/docker.ts` | RPC 契約、zod スキーマ、設定定義、ID とプロジェクト名の正規表現、状態の表示名 |
| `server/docker.ts` | `DockerCli`: docker の実行 (パス解決、タイムアウト、中止) と、失敗文言の整形 (`describeFailure`) |
| `server/parse.ts` | docker の出力を読む純粋関数。ラベル解析、compose プロジェクトへのグループ化、ログの stdout / stderr の混合 |
| `server/service.ts` | `DockerService`: RPC の中身。ID・プロジェクト名の検証と存在確認、操作の実行 |
| `client/useDocker.ts` | react-query フック `useOverview` / `useResource` / `useLogs` / `useDockerActions` |
| `client/filter.ts` | 検索、行の平坦化と並べ替え、ワークスペースとの一致判定。純粋関数だけを置く |
| `client/DockerScreen.tsx` | 画面。タブと検索の状態を持ち、`ContainerList` か `ResourceList` を出す |
| `client/WorkspacePanel.tsx` | ワークスペースパネル。`ContainerList` にワークスペースのフォルダを渡す |
| `client/ContainerList.tsx` | 画面とパネルで共有するコンテナ一覧。1 つの `FlatList`、確認・ログのダイアログ、操作の呼び出し |
| `client/ResourceList.tsx` | イメージ・ボリューム・ネットワークの読み取り専用の一覧 |
| `client/Rows.tsx` | プロジェクト見出し行 (`GroupRow`) とコンテナ行 (`ContainerRow`) |
| `client/Toolbar.tsx` | タブ・更新・検索・エラー。FlatList のヘッダーに要素として渡す |
| `client/Dialogs.tsx` | 確認 (`ConfirmDialog`) とログ (`LogsDialog`) の Modal |
| `client/common.tsx` | 状態の色と点、ボタン、チップ、ポート表記の短縮 |
| `client/icons.ts` | サイドバー・パネル・Command Center のアイコン (SVG) |
| `client/SidebarItem.tsx` / `SettingsScreen.tsx` | サイドバー行 / 設定画面 |

## 3. データの流れ

### RPC (`shared/docker.ts`)

出力は `{ ok: true, ... } | { ok: false, error }`。docker の失敗は例外ではなくこの形で返し、クライアントのフックが例外に直す。

- `docker.overview`: `docker ps -a --no-trunc --format '{{json .}}'` と `docker compose ls -a --format json` を並行に実行し、compose プロジェクトごとにまとめた `projects` と、ラベルの無い `standalone`。
- `docker.images` / `docker.volumes` / `docker.networks`: `docker images` / `volume ls` / `network ls` の `{{json .}}`。
- `docker.container.action`: `{ id, action: start|stop|restart }`。
- `docker.project.action`: `{ project, action }`。
- `docker.logs`: `{ id, tail (1..2000、既定 200) }` → `{ text, truncated }`。

### 概要の組み立て (`server/parse.ts`)

1. `parseJsonLines` が 1 行ずつ `JSON.parse` する (壊れた行は捨てる)。
2. `Labels` は `k=v,k=v` の 1 本の文字列。値にカンマが入る (`config_files` は複数ファイルをカンマで連結) ので、**`,` の直後が `key=` の形のときだけ**区切る (`parseLabels`)。
3. `com.docker.compose.project` があればそのプロジェクト、無ければ単体コンテナ。サービス名は `.service`、番号は `.container-number`、フォルダは `.project.working_dir`、設定ファイルは `.project.config_files`。
4. `compose ls -a` にだけあるプロジェクト (停止中でコンテナが無い) は、コンテナ 0 件で加える。`compose ls` が失敗しても概要は返す。フォルダは設定ファイルの 1 つ目の場所から推定する。
5. 状態は `State` を小文字にして 7 種 (`running` `exited` `restarting` `paused` `created` `dead` `removing`)。知らない値は `dead`。

### 操作 (`server/service.ts`)

- コンテナ: ID が `^[0-9a-f]{12,64}$` か検証し、さらに `docker ps -a --no-trunc --format {{.ID}}` に存在する (短縮 ID は前方一致で 1 件) ことを確認してから `docker container <action> -- <フル ID>` を実行する。`--` でオプションとして解釈されない。
- プロジェクト: 名前が `^[a-z0-9][a-z0-9_-]*$` か検証し、概要に同名のプロジェクトがあることを確認する。まず `docker compose -p <名前> <action>` (compose ファイルを読まない)。失敗したら、**実在する**設定ファイルがあるときだけ `-f` を全部と `--project-directory` を付けて 1 回やり直す。start / stop / restart は何度実行しても結果が同じ。
- 操作のタイムアウトは 60 秒、一覧は 15 秒。
- ログ: `docker logs --tail N --timestamps -- <id>`。stdout と stderr を行頭のタイムスタンプで混ぜる (`mergeLogs`)。200,000 文字を超えたら末尾を残して先頭の欠けた行を捨て、`truncated` を立てる。

### docker の見つけ方 (`server/docker.ts`)

設定 `dockerPath` が最優先。空なら `docker` を PATH から探し、`ENOENT` のときだけ `/usr/local/bin/docker`、`/opt/homebrew/bin/docker`、`/Applications/Docker.app/Contents/Resources/bin/docker`、`/usr/bin/docker` (と Windows の標準の場所) を順に試して、見つかった場所を覚える。絶対パスで起動するときは、そのフォルダを `PATH` の先頭に足す (`docker compose` のプラグインや認証ヘルパーを見つけさせるため)。デーモン停止・権限不足・compose 無しは `describeFailure` が分かりやすい文言にする。

### クライアント

- `useOverview` はサイドバー・画面・パネルが同じキー (`["docker","overview"]`) で共有する。取り直す間隔は設定 `refreshSeconds` (0 で自動更新なし)。react-query は observer が無いと取り直さないので、**画面・パネルを開いている間だけ**動く。サイドバー (`background`) は 30 秒以上に抑える。複数の observer があるときは短い方になる。
- `useDockerActions` は `busy` (キー `c:<id>` / `p:<名前>` → 実行中の操作) を持ち、終わったら概要を `invalidate` して取り直しを待ってから busy を外す。プロジェクトの操作中は、そのプロジェクトのコンテナのボタンも無効。成功は toast、失敗は一覧の上にエラー表示。
- 停止・再起動 (コンテナ・プロジェクトとも) は `Modal` で確認する。起動は確認しない。
- `buildRows`: プロジェクトを「このワークスペース → 実行中あり → 名前順」に並べ、最後に単体コンテナ。折りたたみの既定は、このワークスペースか実行中ありなら開く、それ以外は閉じる。検索中は全部開く。コンテナ 0 件のプロジェクトを開くと「コンテナはありません」の行を出す。
- ワークスペースとの一致: `projectRootPath` と `directory` (worktree) の両方を、compose の `working_dir` と比べ、同じ or どちらかがもう一方の中にあれば一致 (`pathsRelated`)。

## 4. 前提と制約

- デーモンと同じマシンの docker だけ。別ホストの Docker (`DOCKER_HOST` を設定する) はデーモンの環境変数に従う。
- 定期的に動くのは、アプリが画面・パネル・サイドバーを表示している間だけ。サーバー側にタイマーは無い。
- ポート表記は docker の文字列をそのまま使う。クライアントで `0.0.0.0:` を省き、同じ内容の `[::]:` を重複として出さない。
- `compose ls` のプロジェクト名には大文字などが入りうるが、操作は `^[a-z0-9][a-z0-9_-]*$` に合うものだけ (compose 自身の名前の規則と同じ)。合わないものは操作ボタンを押すとエラーになる。
- 一時停止 (`paused`) のコンテナは「起動」できない (`docker unpause` は未対応)。停止と再起動は押せる。
- 設定ファイルの値にカンマを含むパスは、ラベルの解析で分かれてしまう。

## 5. 変更時の注意

- `down`、`rm`、`exec`、`prune` などの破壊的な操作を足すときは、確認の文言と ADR を先に用意する。
- docker に渡すコマンドは必ず引数配列。ID・プロジェクト名は正規表現で検証した上で、**実在確認**まで通す。コンテナ ID は `--` の後ろに置く。ラベル由来の文字列 (設定ファイル・フォルダ) は `-f` / `--project-directory` の値としてだけ渡す。
- docker の出力はエラー文を `describeFailure` で短くしてから画面に出す。環境変数や設定ファイルの中身は出さない。
- コンテナは数十個になりうる。一覧は 1 つの `FlatList` に平らな配列で渡し、縦スクロールを入れ子にしない (ログは Modal 内の固定高の `ScrollView` に限る)。検索欄を含むツールバーは**要素として**渡す (コンポーネント関数にすると入力のたびに作り直され、フォーカスを失う)。
- 行の `Pressable` を入れ子にしない。見出しの開閉ボタンと操作ボタンは兄弟にしている。
- 状態は色だけで区別しない。点 (実行中は塗り、それ以外は枠) と状態の文字を必ず出す。色は `theme.colors` だけ。
- サイドバー・パネル・Command Center のアイコンは SVG で埋め込む (Lucide の名前は版で変わるため)。`Icon name=` を使う `ChevronDown` / `ChevronRight` / `RefreshCw` / `Search` は画面内の描画だけで、無くなっても登録には失敗しない。
- `ToastApi` には `show` と `error` しか無い。成功は `show(message, { variant: "success" })`。
- 配布物は `package.json` の `files` にあるものだけ。
- 動作確認は実際の docker で行う (操作は影響の小さいコンテナで)。`docker compose -p <名前> stop` が compose ファイル無しで通るかは Compose のバージョン次第なので、通らなかったときの再試行 (`-f` つき) の経路も確認する。
