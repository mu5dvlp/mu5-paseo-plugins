# gh-auth-selector 設計

## 1. 概要

GitHub CLI (`gh`) のアクティブアカウントを Paseo のサイドバーから切り替えるプラグイン。サイドバー下部 (footer) に現在のアカウントを表示し、クリックでポップオーバーのアカウント一覧を開く。同じ一覧は Command Center の「GitHub: gh のアカウントを切り替え」から画面としても開ける。`gh` はデーモン側で実行する。プラグイン ID は `paseo-gh-auth-selector`、要求 Paseo は `>=0.18.1`。

## 2. 構成

| ファイル | 役割 |
| --- | --- |
| `paseo-plugin.json` | プラグイン ID・名前・Paseo バージョン要件 |
| `package.json` | 配布対象 (`files`)、`typecheck` (`tsc --noEmit`) スクリプト、依存 (`@getpaseo/plugin` 0.18.1 ほか) |
| `index.client.tsx` | クライアント入口。画面、サイドバー footer 項目、Command Center 項目、設定画面を登録し、解除関数を返す |
| `index.server.ts` | サーバー入口。設定を登録し、2 つの RPC ハンドラを登録する |
| `shared/gh.ts` | RPC 契約 (`authStatusRpc` / `authSwitchRpc`)、設定定義 (`ghSettings`)、zod スキーマ、`sortAccounts` / `primaryHost` / `activeAccountOf` |
| `server/gh.ts` | `GhCli`: gh 実行のラッパー (パス解決、フォールバック、タイムアウト、終了コード処理) |
| `server/parse.ts` | gh 出力のパース (JSON / テキスト)、`redactSecrets` |
| `client/useAuth.ts` | react-query フック `useAuthState` / `useSwitchAccount`、サイドバー用ラベル `accountLabel` |
| `client/screens.tsx` | `AccountsScreen`、`AccountsPopover`、`AccountSidebarItem`、`SettingsScreen` |
| `client/AccountList.tsx` | ホスト別アカウント一覧、切り替え操作、「再取得」「別アカウントでログイン」ボタン |
| `client/icons.ts` | GitHub マークの SVG |
| `README.md` / `OVERVIEW.md` | 利用者向け説明 (README は日本語、OVERVIEW は英語) |

## 3. データの流れ

### RPC 契約 (`shared/gh.ts`)

- `gh-auth.status`: 入力 `{}`、出力 `AuthState`。
- `gh-auth.switch`: 入力 `{ host: string(min1), login: string(min1) }`、出力 `AuthState` (切り替え後に取り直した状態)。
- `AuthState` = `{ accounts: GhAccount[], error?: string, hostname: string, showHostname: boolean }`。
- `GhAccount` = `{ host, login, active, state, tokenSource?, scopes?, gitProtocol? }`。トークン本体を持つフィールドはない。

### 設定 (`ghSettings`, id `gh`, scope `host`, version 1)

`ghPath` (既定 空)、`hostname` (既定 空)、`showHostname` (既定 false)、`refreshIntervalSeconds` (整数 0 以上、既定 30、0 で無効)。サーバーは RPC のたびに設定を読み、読めなければ既定値を使う。

### サーバー処理

- `readState()`: 設定を読み、`GhCli.setConfiguredPath(ghPath)` を呼び、`authStatus(hostname.trim())` の結果を `sortAccounts` (ホスト → アクティブ優先 → login) で並べて返す。例外時は `accounts: []` と、`redactSecrets` を通した `error` を返す (RPC 自体は失敗させない)。
- `gh-auth.switch`: `GhCli.switchAccount(host, login)` の後に `readState()` を返す。switch 失敗時は例外が RPC エラーになる。
- 実行する gh のサブコマンド (引数配列を `execCommand` に渡す):
  - `gh auth status --json hosts [--hostname <host>]`
  - 旧 gh (`--json` 非対応) の場合のみ `gh auth status [--hostname <host>]`
  - `gh auth switch --hostname <host> --user <login>`
- 実行条件: タイムアウト 15 秒、`maxBuffer` 4MB、環境変数は `process.env` に `GH_PROMPT_DISABLED=1` と `NO_COLOR=1` を足す。非 0 終了でも例外にせず `{stdout, stderr, exitCode}` を返す (タイムアウトのみ例外)。
- `authStatus` の分岐: stdout が `{` で始まれば JSON として解析。そうでなく非 0 終了で、出力に `unknown flag` / `--json` を含まない場合はテキスト解析を試し、空かつ `not logged in` を含めば `[]`、それ以外は出力の先頭行でエラー。それ以外は旧 gh 用にテキスト版を再実行する。

### パース (`server/parse.ts`)

- `parseAuthStatusJson`: `{ hosts: { <host>: [ {login, host, active, state, tokenSource, scopes, gitProtocol} ] } }` を読む。`hosts` が無ければ例外。`login` が文字列でない要素は捨てる。`state` 欠落は `"unknown"`。`active` は `=== true` のみ真。
- `parseAuthStatusText`: 行ごとの正規表現。`Logged in to <host> account|as <login> (<source>)` / `Failed to log in to ...` を見出しとし、続く `- Active account:` `- Git operations protocol:` `- Token scopes:` 行を取り込む。`Logged in` なら state `success`、それ以外は `error`。ホストにアカウントが 1 件だけなら active とみなす。
- `redactSecrets`: `gh[pousr]_...`、`github_pat_...`、`token: / token=` に続く値を伏せ字にする。

### クライアント

- クエリキー `["ghAuth", "status"]` (`AUTH_QUERY_KEY`)。`useQuery` で `gh-auth.status` を呼ぶ。`refetchInterval` は設定の秒数 (設定未読込時は 30 秒、0 なら無効)、`refetchOnWindowFocus: true`、`staleTime` 5 秒。購読 (subscription) は使っていない。
- 切り替え: `useMutation` で `gh-auth.switch` を呼び、`onSuccess` で返却された状態を `setQueryData` で直接キャッシュに入れる。成功時に toast を出し、ポップオーバーなら閉じる。失敗時は `toast.error`。
- 代表ホストは `primaryHost` (設定のホスト → `github.com` → 最初のホスト)。サイドバーにはそのホストのアクティブ account を `login` または `login@host` (`showHostname`) で出す。ラベルは読み込み中 / エラー / 未ログイン / アクティブなし の文言を持つ。エラーまたは state が `success` 以外のとき `!` を付ける。
- 設定画面は revision が変わると `AUTH_QUERY_KEY` を invalidate する。テキスト入力は 600ms のデバウンスで保存、スイッチは即保存。
- 「別アカウントでログイン」は `gh auth login` をクリップボードにコピーするだけで、ログインは実行しない。

## 4. 前提と制約

- `gh` がデーモン側マシンで実行できること。PATH に無く (ENOENT) かつ `ghPath` 未指定のときだけ、`/opt/homebrew/bin/gh` など固定の候補を探し、見つかれば以後それを使う。`ghPath` 指定時は検索せず、ENOENT なら「gh が見つかりません」エラー。
- gh 未インストール: `error` 付きの `AuthState` (アカウント空)。UI にエラー文を表示し、サイドバーは「gh: エラー」。
- 未ログイン: `accounts: []`。サイドバーは「gh: 未ログイン」、一覧は空メッセージ。
- マルチホスト: 全ホストのアカウントをホスト別に一覧表示する。`hostname` 設定で 1 ホストに絞れる。サイドバー表示と「アクティブ」判定は代表ホスト 1 つだけを対象にする。切り替えは `--hostname` 付きなのでホストごとに独立。
- リモート接続時はそのデーモン側ホストの gh が対象。`gh auth setup-git` 済みなら、切り替えは git の認証情報と、そのデーモン上のエージェントにも影響する。
- `gh auth status --json hosts` の出力形式と、テキスト出力の文言 (英語) に依存する。
- ターミナルで行った切り替えは、定期再取得かフォーカス復帰/手動再取得でしか反映されない。
- 設定の `refreshIntervalSeconds` はクライアントのみが使用する。

## 5. 変更時の注意

- `server/parse.ts` は gh の出力形式に直結している。JSON のキー名 (`hosts`, `login`, `active`, `state`, `tokenSource`, `scopes`, `gitProtocol`) とテキストの正規表現を変えるときは、新旧両方の gh で確認する。`authStatus` の分岐は `unknown flag` / `--json` の文字列一致に依存する。
- トークンを取得する `--show-token` や `gh auth token` は使わない (`GhCli` の方針)。`GhAccount` / `AuthState` にトークンを足さない。ログとエラー文に gh の出力を載せるときは `redactSecrets` を通す。`switchAccount` のエラーは `firstLine` 経由で伏せ字済みだが、`readState` 以外の経路で生の出力を投げないこと。
- gh は引数配列で `execCommand` に渡している。`host` / `login` はクライアント入力なので、コマンド文字列の連結に変えない。現状 RPC 側の検証は `min(1)` のみ。
- `gh auth status` は問題のあるアカウントがあると非 0 で終わる。`run` が非 0 を例外にしないのはこのため。この挙動を変えると状態取得が壊れる。
- RPC 名は `gh-auth.status` / `gh-auth.switch` (コード上)。README の構成欄は `ghAuth.*` と書いており、実際と一致しない。名前変更時は shared と両入口を揃える。
- 切り替え後は `gh-auth.switch` が返した状態でキャッシュを上書きする。キー `AUTH_QUERY_KEY` を変える場合は `useAuth.ts` と `screens.tsx` の両方を直す。
- 配布物は `package.json` の `files` に列挙されたものだけ。ディレクトリやエントリを追加したら `files` も更新する。
- 確認は `npm run typecheck`。反映は `paseo plugin reload paseo-gh-auth-selector`。
