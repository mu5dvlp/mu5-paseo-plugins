# 0011. activity-monitor は予定のスケジュールを paseo CLI から読む

- 状態: 採用
- 日付: 2026-12-17
- 対象: plugins/activity-monitor

## 背景

「Paseo を閉じると止まるもの」の一つに、スケジュール（定期実行）がある。閉じている間は次回の実行が走らない。エージェント・ワークスペース・ターミナルはクライアント SDK（`useAgents` / `usePaseo().agents.list` / `workspaces.list`）で読めるが、`@getpaseo/plugin` 0.21.4 の公開 API（クライアントとサーバーの `PaseoApi`）にはスケジュールの一覧が無い。

## 決定

- サーバー側の RPC `activity.schedules` が `paseo schedule ls --all --json` を `execCommand` で実行し、`id` / `name` / `status` / `cadence` / `nextRunAt` / `lastRunAt` だけを取り出す。引数は固定の配列で、ユーザー入力は渡さない。
- `paseo` が PATH に無いときは `~/.local/bin`、`/opt/homebrew/bin`、`/usr/local/bin`、Paseo.app 内を順に探す。
- 失敗（コマンドが無い、出力の形が違う、タイムアウト）は `{ ok: false, error }` で返し、画面の「スケジュール」節に「取得できません: 理由」と出す。判定バナーと件数には含めない（スケジュールは「閉じると止まる件数」に数えない）。

## 理由

- ほかの経路が無い。`~/.paseo/schedules/` の内部ファイルを読むより、CLI のほうが出力形式（`--json`）が安定している（ADR 0007 と同じ判断）。
- スケジュールの有無で「今は閉じてよい」の判定を変えると、取得に失敗したときに誤った安心を与える。参考表示にとどめる。

## 影響

- CLI の JSON の形に依存する。配列と `{ schedules: [...] }` の両方を受け、必須は `id` だけにしてある。形が変わっても他の節は動き続ける。
- CLI は既定でローカルのホーム（`~/.paseo`）のデーモンに接続する。リモートのホストを開いている画面でも、読むのはデーモンと同じマシンのスケジュール。
- 公開 API にスケジュールが入ったら、この RPC をクライアント SDK に置き換える。
