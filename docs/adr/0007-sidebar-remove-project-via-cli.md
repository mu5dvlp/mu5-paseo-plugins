# 0007. mu5-sidebar のプロジェクト削除は、同梱の paseo CLI をサーバーから実行して行う

- 状態: 採用
- 日付: 2026-12-12
- 対象: plugins/mu5-sidebar

## 背景

Paseo 既定のサイドバーには「Remove project」があり、デーモンの `project.remove.request` を呼ぶ。mu5-sidebar には非表示（`0002`）しか無く、不要なプロジェクトを Paseo から消せなかった。プラグイン SDK（0.19.2）の `PaseoApi.projects` は list / subscribe だけで、`server.paseo` も同じ。一方、アプリ同梱の CLI には `paseo project delete <project-id>` と `paseo project ls --json` がある。プラグインのサーバープロセスには環境変数 `PASEO_CLI`（CLI スクリプトの絶対パス）と `PASEO_HOME` が渡される。

## 決定

- サーバーに `project.remove` RPC を置き、`execFile`（シェルなし、引数配列、30 秒のタイムアウト）で CLI を実行する。実行ファイルは `PASEO_CLI`、無ければ PATH の `paseo`。`PASEO_HOME` があれば `--home` を付ける。
- 先に `project ls --json` で、そのデーモンが対象の `projectId` を持つことを確認し、あれば `project delete <projectId> --json` を実行する。
- `projectId` は `^prj_[A-Za-z0-9]+$` で、RPC の入力とサーバーで検証する。
- クライアントは確認ダイアログの後に RPC を呼び、成功したらそのプロジェクトの key を表示設定（`hidden` / `collapsed` / `projectOrder` / `workspaceOrder`）から消す。

## 理由

- SDK の公開 API に削除が無く、CLI が同じデーモン RPC を呼ぶ唯一の公式な経路。
- `useRpc` は送り先のホストを選べず、アプリが選んだホストに届く。別ホストのプロジェクトを誤って（あるいは同じ ID の別物を）消さないよう、先に自分のデーモンの一覧で確認する。
- 引数を配列で渡し、ID を検証すれば、オプションの注入を防げる。

## 影響

- CLI の引数や出力形式、`PASEO_CLI` / `PASEO_HOME` の渡し方が変わると削除できなくなる。失敗は stderr を toast に出すだけで、他の機能には影響しない。
- 別のホストのプロジェクトは削除できない。
- `0002` の「非表示」は残す。削除は元に戻せないが、非表示は戻せる。
