# permission-preview の内訳カードが、解決済みの許可要求を表示し続けた

- 日付: 2026-12-23
- 対象: plugins/permission-preview

## 起きたこと

別の許可要求が保留中なのに、すでに解決した要求のコマンドの内訳カードが出続けた。カードが出ないこともあった。

## 原因

- 保留中の許可は `agent_update` で確実には届かない。ハンドルの `subscribe` が転送するのは `agent_update` の upsert だけで、許可の要求・解決のたびには来なかった。
- 許可待ちの間、エージェントの `status` は `running` のまま、`attentionReason` は `null` のままで、変化を拾う effect が動かなかった。
- ハンドルの `pendingPermissions` は最後のスナップショットのキャッシュにすぎず、最後の `refresh()` と同じ新しさしかなかった。

## 対応

- ハンドルのタイムラインの購読（`handle.timeline.subscribe`）を主な信号にした。`permission_requested` で追加、`permission_resolved` で削除する。
- 解決済みの id を「墓石」として覚え、どの経路の一覧もそれを通す。遅れて返った `refresh()` が復活させない。`refresh()` は発行順で古い結果を捨てる。
- 表示中と、エージェントが実行中（`status === "running"`）の間は 3 秒ごとに `refresh()` する。どの信号が途切れても、カードの出現も消去も 3 秒以内に追いつかせるため。
- 一覧と墓石の処理は `client/pendingStore.ts` の純粋関数にして、テストを足した。

## 次に気をつけること

ハンドルのスナップショット系フィールド（`pendingPermissions` など）は、ライブの値ではなくキャッシュ。いつ更新されるかを SDK のソースとアプリ上の実測で確かめ、頼るなら更新の信号と、途切れたときの取り直しをセットにする。
