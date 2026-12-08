# paseo-git-graph

ワークスペースの Git コミットグラフ（`git log --graph` 相当）を Paseo のパネルに表示するプラグインです。

## 使い方

- ワークスペースのヘッダー右側にある「Git グラフ」（狭い画面では「…」→「Git グラフを開く」）
- Command Center (⌘K) →「Git グラフを開く」
- またはワークスペースのタブ追加 / Explorer から「Git グラフ」

ツールバーで「全ブランチ / HEAD のみ」を切り替え、「更新」で再取得できます（10 秒ごとと、フォーカス復帰時にも自動更新）。
コミット行をタップすると詳細（フルハッシュ・作成者・日時・親・参照）を表示します。

## 構成

```
shared/git.ts             RPC 契約 (git-graph.log)
server/git.ts             git log の実行とパース（デーモン側）
client/layout.ts          レーン（列）割り当てアルゴリズム
client/GitGraphPanel.tsx  パネル UI（React Native View で線を描画）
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
