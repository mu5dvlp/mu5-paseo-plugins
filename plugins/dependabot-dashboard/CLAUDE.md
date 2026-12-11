# dependabot-dashboard 設計

## 1. 概要

`gh` のアクティブアカウントが見られる全リポジトリの、未対応 (OPEN) の Dependabot アラートを 1 画面にまとめる。入口はサイドバー上部 (header) の行と Command Center。読み取り専用。プラグイン ID は `dependabot-dashboard`、要求 Paseo は `>=0.20.2`。方式を選んだ理由は `docs/adr/0005-dependabot-active-gh-account.md`。

## 2. 構成

| ファイル | 役割 |
| --- | --- |
| `index.client.tsx` | 画面 `alerts`、サイドバー header 項目 `dependabot`、Command Center 項目、設定画面を登録 |
| `index.server.ts` | 設定と 3 つの RPC を登録し、終了時に `DashboardStore.dispose()` を呼ぶ |
| `shared/alerts.ts` | RPC 契約、zod スキーマ、設定定義、深刻度の集計・比較関数 |
| `server/gh.ts` | `GhCli`: gh の実行 (パス解決、タイムアウト 60 秒、中止、GraphQL の部分成功とエラーの読み取り) |
| `server/redact.ts` | エラー文の短縮とトークンの伏せ字 |
| `server/scan.ts` | 1 回分の取得。`classifyRepo` / `toAlert` は通信しない変換関数 |
| `server/store.ts` | `DashboardStore`: 結果・進捗・エラーの保持、取り直しの判断 |
| `client/useDashboard.ts` | react-query フック `useOverview` / `useSnapshot` / `useRefresh` |
| `client/filter.ts` | 絞り込み、件数、行の平坦化、相対時刻。純粋関数だけを置く |
| `client/AlertsScreen.tsx` | 画面本体。1 つの `FlatList` と、読み込み中・エラー・0 件の出し分け |
| `client/Header.tsx` / `Rows.tsx` / `Footer.tsx` | 更新ボタンと絞り込み / リポジトリ行とアラート行 / 対象外の内訳 |
| `client/common.tsx` | 深刻度の見た目、チップ、外部リンク、現在時刻のフック |
| `client/icons.ts` | サイドバーと Command Center のアイコン (SVG) |
| `client/SidebarItem.tsx` / `SettingsScreen.tsx` | サイドバー行 / 設定画面 |

## 3. データの流れ

### RPC (`shared/alerts.ts`)

- `dependabot.overview`: 件数・取得中か・進捗・エラー。アラート本体は含まない。古ければ裏で取得を始めるが、**完了は待たない**。
- `dependabot.snapshot`: 最後の取得結果 (アラート本体)。取得は始めない。
- `dependabot.refresh`: 取得を始めて、すぐ overview を返す。

クライアントは overview を普段 60 秒、取得中は 2 秒ごとに呼ぶ。`fetchedAt` が変わったときだけ、大きい snapshot を読み直す。

### 取得 (`server/scan.ts`)

1. `viewer.repositories` を 100 件ずつ読み、リポジトリを分類する。
2. 未対応が 1 件以上のリポジトリだけ、同時 4 本でアラートを 100 件ずつ最後まで読む。1 つ失敗しても全体は続け、`warnings` に入れる。

| 分類 | 条件 (上から順に判定) |
| --- | --- |
| 除外 | アーカイブ済みで `includeArchived` がオフ |
| 取得対象 | 未対応の件数が 1 以上 |
| `disabled` | `hasVulnerabilityAlertsEnabled` が false |
| `noAccess` | `viewerPermission` が ADMIN / MAINTAIN / WRITE 以外、または件数が読めない |
| `cleanCount` | 残り |

### 状態 (`server/store.ts`)

- 取得は同時に 1 本。結果はメモリだけに置く。
- 自動で取り直すのは、結果が無い、`refreshIntervalMinutes` を過ぎた、アカウントが変わった、`ghPath` / `includeArchived` が変わった、のいずれか。
- 失敗後の自動再試行は 5 分空ける。前回の結果は残す。手動の更新は待たない。
- アカウントは `gh config get user -h github.com` (通信なし) で見る。変わったら前の結果を捨てる。取得中に変わった場合も捨てて取り直す (最大 3 回)。空文字は「不明」として扱い、結果は捨てない。

## 4. 前提と制約

- 定期的に動くのは、Paseo のアプリが overview を呼んでいる間だけ。サーバー側にタイマーは無い。
- アクティブでない gh アカウントのアラートは取れない (トークンを取り出さない方針のため)。
- GraphQL は、権限のないリポジトリの未対応件数を 0 で返す。`docs/history/2026-12-10-dependabot-graphql-zero-without-permission.md` を参照。
- `gh config get user` は gh のローカル設定を読む。環境変数 `GH_TOKEN` でログインしている場合、アカウントの変化は検知できない。画面に出すアカウント名は API の `viewer.login`。

## 5. 変更時の注意

- `noAccess` を「アラートなし」に含めない。安全だと誤解させる。
- `gh auth token`、`--show-token`、gh の `hosts.yml` の読み取りは使わない。gh の出力をログやエラーに出すときは `firstLine` / `redactSecrets` を通す。
- GraphQL の変数は `-f` で渡す。`-F` は `@file` や型変換を解釈する。
- アラートは数百件になる。一覧は 1 つの `FlatList` に平らな配列で渡し、縦スクロールを入れ子にしない。検索欄を含むヘッダーは要素として渡す (コンポーネント関数にすると入力のたびに作り直され、フォーカスを失う)。
- 行の `Pressable` を入れ子にしない。Web で button の入れ子になる。
- 深刻度は色だけで区別しない。`theme.colors` には危険色が 1 つしかないので、塗り・枠・文字で分けている。
- サイドバーと Command Center のアイコンは SVG で埋め込む。Lucide の `ShieldAlert` は Paseo 0.20.2 (Lucide 1.50) にはあるが、Lucide 1.89 では無くなっていて、名前で指定すると将来の Paseo で登録に失敗する。
- 配布物は `package.json` の `files` にあるものだけ。
