# browser-profiles 設計

## 1. 概要

Chrome プロファイルを Paseo のワークスペース（またはパス）に紐づけ、エージェント起動時に Claude in Chrome の操作先ブラウザを指示するプラグイン。背景: Claude in Chrome 拡張は全プロファイルで同じ既定名を報告するので、エージェントは `list_connected_browsers`（deviceId・表示名などを返す）の結果から正しいブラウザを判別できない。選択（`select_browser(deviceId)`）はセッションのメモリにしか残らない。そこで、バインドしたプロファイルの拡張の deviceId を読み、`agent.open.before` フックで deviceId を指定した指示をシステムプロンプトに足す。決定は `docs/adr/0010-browser-profiles-chrome-internals.md`。プラグイン ID は `browser-profiles`、要求 Paseo は `>=0.21.4`、SDK は `@getpaseo/plugin` 0.21.4。

Paseo への登場箇所:

- 設定画面 `settings`（`addSettingsScreen`）: プロファイル一覧（名前・メール・拡張・表示名・deviceId・エラー、再読み込み）とパスのバインドの編集。
- 全ワークスペースのヘッダーボタン `browser-profile`（`addHeaderButton`）: ポップオーバーで拡張入りプロファイルを選ぶ／解除。右上の再読み込みボタンで一覧と画像を読み直せる（開いたまま）。

## 2. 構成

| ファイル | 役割 |
| --- | --- |
| `paseo-plugin.json` / `package.json` | ID・要件、配布対象と `typecheck` |
| `shared/profiles.ts` | RPC `browser-profiles.list` / `browser-profiles.avatars`（画像は一覧と分け、クライアントで 10 分キャッシュ）、ホスト設定 `bindings`（`workspaceBindings`: workspaceId → プロファイルディレクトリ名、`pathBindings`: `{ path, profileDir }[]`）、`resolveProfileDir`（バインド解決）、`formatDeviceId` |
| `server/chrome-profiles.ts` | Chrome の `Local State` と、各プロファイルの拡張 `Local Extension Settings/<拡張ID>` の LevelDB（`.log` / `.ldb`、Snappy 展開）を直接読む。`bridgeDeviceId` / `bridgeDisplayName` / `bridgeDefaultDisplayName` だけ取り出す。読み取り専用 |
| `server/avatars.ts` | `Local State` の `gaia_picture_file_name` / `profile_highlight_color` から、各プロファイルの画像（PNG をデータ URI に）と色を読む。PNG 署名と 512KB 上限を確認、ディレクトリ名・ファイル名にパス区切りがあれば読まない |
| `index.server.ts` | `registerSettings`、RPC ハンドラ、`agent.open.before` フック、`buildInstruction`（指示文） |
| `client/hooks.ts` | `useProfiles`（react-query で RPC）、`useRefreshProfiles`（一覧と画像のクエリを無効化して読み直し、読み込み中かも返す。設定画面とポップオーバーで共有）、`useBindings`（設定の読み書き。保存が競合したら `reload`） |
| `client/WorkspaceButton.tsx` | ヘッダーボタンのアイコン部品（地球儀だけ。ラベルの書き換えも担う）とポップオーバー。プロファイルの一覧は `ScrollView`（`/client/ui`）で囲み、見出し（右端に `RefreshButton`）と注記は固定する（ポップオーバーは高さ上限があり、ホストはスクロールを付けない）。一覧の取得に失敗したらエラーを一覧欄に出す |
| `client/RefreshButton.tsx` | プロファイル再読み込みのアイコンボタン（`RefreshCw`）。読み込み中は `ActivityIndicator` に替え、枠は 22×22 で固定 |
| `client/buttonRegistry.ts` | ワークスペースごとのヘッダーボタンの登録と現在のラベル。`setButtonLabel` は変化時だけ `update` する |
| `client/ProfileAvatar.tsx` | プロファイル画像の丸アイコン。画像が無ければプロファイル色の丸に頭文字。ポップオーバーと設定画面の一覧で使う（ヘッダーボタンのアイコンは地球儀のまま） |
| `client/CopyButton.tsx` | deviceId のコピーボタン（`copyText`、`/client/ui`）。設定画面とポップオーバーで使う |
| `client/SettingsScreen.tsx` | 設定画面 |
| `index.client.tsx` | 設定画面の登録と、全ワークスペースへのヘッダーボタンの追加・削除（git-graph と同じ購読の作り） |

## 3. データの流れ

1. ユーザーがヘッダーボタンまたは設定画面でバインドを保存する（ホスト設定、`useSettings(bindingSettings).save`）。
2. エージェントが開くと `agent.open.before` が呼ばれる。`request.background` か `capabilities.appendSystemPrompt` が偽なら何もしない。
3. `resolveProfileDir`: `workspaceBindings[workspaceId]` を先に見て、無ければ `request.cwd` を含む最長の `pathBindings`（パス境界を考慮: `/a/b` は `/a/bc` に一致しない）。
4. `listChromeProfiles()` を毎回読み直す（3 秒で打ち切り）。deviceId が読めればそれを、読めなければ表示名／プロファイル名で指示文を作り、`appendSystemPrompt` の末尾に足す（既存の項目は保つ）。
5. ログはプロファイルのディレクトリ名と deviceId の有無だけ。メールや指示文は出さない。

## 4. 変更時の注意

- ホストはヘッダーボタンのアイコン枠を 16×16 に固定し、ボタン全体の幅を最大 160px にする（Paseo 0.21.4 のアプリのバンドルで確認）。アイコン部品に文字を入れると、はみ出してアイコンが押し出される。そのためアイコン（`BindingIcon`）は地球儀だけを描き、プロファイル名はボタンの `label` に出す（未選択は "Browser"）。
- `label` は `PluginButtonRegistration.update` でしか変えられず、登録側に設定を購読する手段が無い。そこで、設定を購読できる `BindingIcon` の `useEffect` から `client/buttonRegistry.ts` 経由で `update({ label })` を呼ぶ。値が変わったときだけ呼ぶ（毎回呼ぶと再描画が循環する）。
- ラベルの幅はホストの上限 160px（アイコンと余白込み）より広げられない。長い名前は切れる。
- ヘッダーボタンはワークスペースごとに登録する API（`workspaceId` を渡す）。
- deviceId は LevelDB の `.log`（memtable に相当する書き込みログ）も読むが、Chrome がまだ書き出していない値は読めない。拡張を入れ直すと deviceId は変わる（それ以外では変わらない）。
- Chrome のディレクトリには書き込まない。Chrome が動作中でもファイルは読み取りだけで開く。
- 非公開の内部形式に依存するので、壊れたときは `error` を一覧に出し、指示文は名前ベースにフォールバックする（ADR 0010）。
- RPC 名・設定 ID は `/^[a-z][a-z0-9._-]*$/`。
