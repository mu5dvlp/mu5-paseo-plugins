# activity-monitor 設計

## 1. 概要

デーモンが動かしているもののうち、Paseo（デスクトップアプリ）を閉じると止まるものを 1 画面に集める。この環境のデーモンはアプリの子プロセス（`paseo daemon status --json` の `desktopManaged: true`）なので、アプリを閉じると全部止まる。入口はサイドバー上部（header）の「稼働状況」行と Command Center の項目。プラグイン ID は `activity-monitor`、要求 Paseo は `>=0.21.4`。操作系は持たない（読み取りだけ）。

## 2. 構成

| ファイル | 役割 |
| --- | --- |
| `index.client.tsx` | 画面 `activity`、サイドバー header 項目 `activity`、Command Center 項目を登録 |
| `index.server.ts` | RPC `activity.schedules` だけ登録 |
| `shared/schedules.ts` | スケジュールの RPC 契約と zod スキーマ |
| `server/schedules.ts` | `paseo schedule ls --all --json` の実行（PATH に無いときの探索）と出力の寛容なパース |
| `client/model.ts` | 純粋関数。エージェントの分類、スナップショット作成、件数、プロジェクト → ワークスペースのグループ化、時間表記、直近のスケジュール抽出 |
| `client/useActivity.ts` | react-query フック `useSnapshot`（エージェントとワークスペース）、`useSchedules` |
| `client/ActivityScreen.tsx` | 画面。ヘッダー行 → 判定バナー → サマリーカード → 一覧。選択状態 `selected: CategoryId \| null`（null = すべて）をローカル state に持つ |
| `client/SidebarItem.tsx` | サイドバー行と件数 |
| `client/common.tsx` / `icons.ts` | チップ・行・`SummaryCard`（dependabot-dashboard の `SeverityTile` に合わせた見た目）・`TextButton`、アイコン（SVG 埋め込み） |

## 2.1 画面の構成

カードは 7 種（`CategoryId`: running / background / waiting / scripts / terminals / schedules / idle）。running と background と waiting は `AgentRow.kind` で分ける（補助は running に含める）。blocking 側（running / background / scripts は警告色、waiting は危険色）は 1 件以上で件数を色付けし、terminals / schedules / idle は常に無彩色。0 件のカードは opacity を下げる（選択中を除く）。カードはラベルと件数だけで、説明文は出さない（詳細は下の一覧で見る）。選択なしのときは 0 件のカテゴリの一覧を出さず、選択したときは 0 件でも「なし」を出す。terminals と idle は件数しか取れないので、選択時は説明文だけを出す。

## 3. データの取得元

| 節 | 取得元 |
| --- | --- |
| 実行中・操作待ち・バックグラウンド | `usePaseo().agents.list({ scope: "active", includeBackground: true, page })`（クライアント SDK）。`includeBackground` が MCP `list_agents` の `includeBackground` に相当する。エントリの `agent.status` / `pendingPermissions` / `backgroundWork` / `background` / `activeTurn` / `workspaceId`、`project.projectName` を使う。ページは `hasMore` の間たどる（最大 10 ページ × 200） |
| ワークスペース名・スクリプト・セットアップ | `usePaseo().workspaces.list({ includeBackground: true })` の `name` / `scripts[].lifecycle` / `setupStatus` |
| ターミナル | `useTerminals({ where: (t) => !t.isScript })`（購読型。スクリプト用ターミナルは除く）。件数のみ |
| スケジュール | サーバー RPC → `paseo schedule ls --all --json`（`docs/adr/0011`） |
| エージェントを開く | `PluginScreenProps.navigation.openAgent`（無い古いホストでは行を押せない） |

更新は react-query のポーリング。画面 4 秒、サイドバーのみ 15 秒（同じキーを共有するので画面を開くと短いほうに揃う）、スケジュール 30 秒。購読型の `useAgents` は参照 (`AgentRef`) だけを返し、補助エージェントが含まれるか保証されないため、一覧は `list` のポーリングにした。

## 4. 「閉じると止まる」の定義

件数に数える（`blockingCount`）:

- エージェントが `running` / `initializing`（補助 = `background` を含む）
- `pendingPermissions` があるエージェント（種別 `waiting`。実行中より優先して分類し、別の節に出す）
- idle だが、シェル・モニターを残している（`backgroundWork.runningCount`、無ければ `count - heartbeatCount`）エージェント（種別 `background`）
- `scripts[].lifecycle === "running"` のスクリプト・サービス
- `setupStatus === "running"` のワークスペース

数えない: idle で何も残していないエージェント（末尾に件数だけ）、ターミナル（実行中か不明）、スケジュールと、エージェントのハートビート（`heartbeatCount`。行の注記にだけ出す）。スケジュールは取得失敗がありうるので判定に使わない。

## 5. 制約・不確実な点

- Claude Code のプロセス内 Task サブエージェントは Paseo のエージェントではなく、SDK に出ない。画面の注記と README に書く。親が `running` なら親として出る。
- `scope: "active"` の厳密な意味は SDK の型からは分からない（アプリの一覧が使う値）。実行中かの判定はクライアントで `status` を見て行い、取りこぼしがあれば `filter.statuses` に切り替える。
- スケジュールの JSON の形は `paseo schedule ls --json` の実出力（スケジュールが 0 件の `[]` のみ確認済み）ではなくプロトコルの型から推定している。必須は `id` だけで、他は欠けても動く。
- 画面は 1 ホスト分（その画面のホスト）だけを扱う。複数ホスト横断はしない。
- ワークスペースのスクリプトの「実行中」はデーモンが報告する `lifecycle`。ターミナル由来のプロセスは含まない。

## 6. 変更時の注意

- UI は React Native のプリミティブとテーマ色だけ。`rg -n "document\.|window\.|localStorage|navigator\.|className=|onClick=" client/` が 0 件であること。
- `@getpaseo/client` を直接 import しない。型は `ReturnType` / `Awaited` で `usePaseo()` から導く（`client/model.ts`）。
- RPC 名は小文字（`activity.schedules`）。
