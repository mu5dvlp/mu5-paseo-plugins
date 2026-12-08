# paseo-git-graph

ワークスペースの Git コミットグラフ（`git log --graph` 相当）を Paseo のパネルに表示するプラグインです。

## 使い方

- ワークスペースのヘッダー右側にある「Git グラフ」（狭い画面では「…」→「Git グラフを開く」）
- Command Center (⌘K) →「Git グラフを開く」
- またはワークスペースのタブ追加 / Explorer から「Git グラフ」

ツールバーのブランチボタン（「全ブランチ ▾」など）で表示するブランチを選べます。

- 「全ブランチ」: ローカル・リモートの全ブランチとタグ、HEAD
- 「HEAD のみ」: 現在の HEAD から辿れる履歴だけ
- 「現在のブランチと追跡先」: チェックアウト中のブランチと upstream
- 一覧のチェックボックスで個別に選択（絞り込み入力あり）

選択はプロジェクト（リポジトリのルート）ごとにデーモンのホストへ保存され、同じプロジェクトのワークツリー間で共有されます。
タグは「全ブランチ」のときだけ表示されます。

選んだブランチが削除された場合は表示から外して警告を出し、1 本も残らなければ HEAD を表示します。

「更新」で再取得できます（10 秒ごとと、フォーカス復帰時にも自動更新）。
コミット行をタップすると詳細（フルハッシュ・作成者・日時・親・参照）を表示します。

## 構成

```
shared/git.ts             RPC 契約 (git-graph.log / git-graph.branches) とブランチ選択の設定
server/git.ts             git log・git for-each-ref の実行とパース（デーモン側）
client/layout.ts          レーン（列）割り当てアルゴリズム
client/GitGraphPanel.tsx  パネル UI（React Native View で線を描画）
client/BranchPicker.tsx   表示ブランチの選択 UI
index.client.tsx          パネル、ヘッダーボタン、Command Center 項目の登録
index.server.ts           RPC ハンドラ登録
```

## 開発

```bash
npm install
npm run typecheck
paseo plugin install "$PWD"      # 初回
paseo plugin reload paseo-git-graph  # 変更後
```
