# git-graph のブランチ選択が動かなかった

- 日付: 2026-12-08
- 対象: plugins/git-graph

ブランチ選択を追加した直後に、2 つの不具合が見つかった。

## 1. 「全ブランチ」で git log が失敗した

### 起きたこと

`fatal: bad revision '--branches'` で git log が失敗し、グラフが出なかった。

### 原因

引数インジェクション対策として、リビジョンを `--end-of-options` の後ろに置いていた。そのとき、`--branches --remotes --tags` も同じ配列に入れていた。`--end-of-options` の後ろの引数は、すべてリビジョンとして解釈される。

### 対応

サーバーで決めた固定の擬似オプション（`revOptions`）を `--end-of-options` の前に、リビジョン（`revs`）を後ろに分けた。

## 2. チェックボックスや「HEAD のみ」を押しても反応しなかった

### 起きたこと

ブランチ選択の画面のどこを押しても、表示が変わらなかった。

### 原因

設定 `branchSettings`（`scope: "host"`）を、サーバー側の `index.server.ts` で `server.registerSettings(...)` していなかった。そのため、クライアントの `useSettings` が `ready` にならなかった。`changeSelection` は `ready` でないと何もせずに戻る作りだったので、押しても何も起きなかった。公式リファレンスには「`index.server.ts` で登録する」とある。

### 対応

- `index.server.ts` で `server.registerSettings(branchSettings)` を呼ぶようにした。
- 設定を保存できないときも、選んだ内容をそのタブの中では反映するようにした（押しても無反応、にはしない）。

## 次に気をつけること

- 型チェックだけでは、どちらの不具合も見つからない。git のコマンドは、組み立てた引数のまま実際に実行して確かめる。UI は、Paseo の画面で一度押して確かめてから完了とする。
- `defineSettings` で `scope: "host"` の設定を足したら、`index.server.ts` での登録もあわせて行う。
- 保存できない状態を、黙って無視しない。最低限、画面に反映するか、エラーを出す。
