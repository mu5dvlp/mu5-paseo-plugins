# deck-variants — 設計

バリアントデッキと本家の違いを、左右比較（行単位）とスライド別で表示する。表示専用。Marp の描画はせず、marp-viewer とはパネル ID だけで緩くつながる。

## 形式（特定のリポジトリに依存しない）

このプラグインが前提にしてよいのは次だけ。フォルダ構成やタスクランナーを決め打ちしない。

- `*.md` の front-matter に `variant-of: <本家>@<git blob sha>`。`<本家>` はバリアントのフォルダ D からの相対パス（空白なし）。
- 取り込み済みの版は `D/.variants/<ファイル名>.base`。無ければ D で `git cat-file blob <sha>`。どちらも sha を検証する。
- sha は本家から `variant-of` 行を除いた内容の blob ID。
- `D/scripts/variant.py` があれば同期コマンドを表示する（有無の確認だけで、実行しない）。

スライド分割・対応付けは、この形式の管理ツール `variant.py` の移植。**変えるときは variant.py と揃える**。確認は `npm run parity -- <リポジトリ>`（直下に置いた場合と、下の階層に置いた場合の両方を比べる）。

## ファイル

| ファイル | 役割 |
| --- | --- |
| `server/difflib.ts` | `difflib.SequenceMatcher`（autojunk=False、junk なし）の移植。`ratioAtLeast` は上限値で足切りする |
| `server/slides.ts` | `split_marker` / `SlideMap` / `describe_changes` の対応付け。`splitlines` `strip` `\s` も Python の定義に合わせる |
| `server/diff.ts` | スライド単位のエントリ、行差分と行内差分、競合の印、`status` 形式のラベル |
| `server/split.ts` | ファイル全体の左右比較の行 |
| `server/files.ts` | ワークスペース内に閉じた読み取りとパスの正規化 |
| `server/discover.ts` | バリアントの探索（先頭 64 KB だけ読み、mtime とサイズでキャッシュ） |
| `server/repo.ts` | 同期状態、本家の関係、一覧と差分の組み立て |
| `server/watch.ts` | 監視（ワークスペースごとに 1 つを共有） |
| `shared/variants.ts` | RPC `variants.list` / `diff` / `split` / `locate` と購読 `variants.watch` |
| `client/VariantsPanel.tsx` | `params.path` で一覧・本家の詳細・差分を切り替える |
| `client/tree.ts` / `splitItems.ts` | 純粋なロジック（系譜と検索 / 折りたたみ・上下表示・変更位置） |
| `client/VariantView.tsx` | 系譜、状態、表示の切り替え |
| `client/SplitView.tsx` / `SplitLines.tsx` | 左右比較 |
| `client/DiffView.tsx` / `EntryRow.tsx` | スライド別 |
| `client/actions.ts` | 「ソース」「スライド」「本家のスライド」 |

`server/` と、テストが読む `client/tree.ts` `client/splitItems.ts` は Node で直接読むため、実行時の相対 import には `.ts` を付ける（`client/` の 2 つは型の import だけにする）。

## 決めたこと

- 状態は `base-missing` → `snapshot-missing` → `behind` → `synced` の順に判定する。
- `variant.py status` と違い housekeeping はしない（ファイルを消さない）。
- パスはワークスペース相対。読むのは realpath がワークスペース内にある 4 MB 以下の UTF-8 ファイルだけ。
- 探索は 6 階層・フォルダ 5000・`*.md` 5000 まで。`node_modules`、`.` で始まるフォルダ、リンクのフォルダは除く。上限に当たったら一覧に表示する。探索の対象外にある親バリアントは、本家を辿って足す。
- バリアントでない本家が「本家（origin）」。循環は訪問済みを見て止め、印を出す。
- パネルは `identity = path` でファイルごとに 1 タブ（一覧は空文字）。
- 行番号は実ファイル基準。`variant-of` 行は `marker` 行として中立に表示し、変更に数えない。
- 左右比較は、スライドの対応付けで区切ってから行差分を取る（`---` や見出しの繰り返しでずれないように）。片側の行を順に並べるとそのファイルと一致する。同じ行の本文は右側だけ送る。
- 左右の見出し（どちらの版か）は一覧のヘッダー内に置き、上端に達したら同じものを一覧の上に重ねて固定する（`SplitView.tsx` の `pinned`）。
- 左右の切り替え幅は画面ではなくパネルの実測 640px。表示の選択は `useTabState` に保存する。
- 「本家のスライド」はページ番号がずれないときだけ出す（overrides は `synced`、pending は現在の本家の側）。
- ビューワーは `marp-viewer/preview` に `{path, slide}` を渡す。`open()` が失敗したら `paseo/file` を開く。
- 競合の印（スライド別の未取り込み表示）は「overrides 側もさわった旧スライド、または同じ挿入位置」。3-way マージの結果そのものではない。
- 監視は 700 ms ごとに既知のファイルを stat し、5 秒ごと（走査が遅ければその 20 倍）に探し直す。
- SDK 0.22.4 の型には RPC の `permissions` が無いため、`shared/variants.ts` は展開して渡している。型が対応したら普通に書く。

## 未確認

Web UI (Chrome) では、一覧・系譜・左右比較・上下比較 (分割ペインと 390px 幅)・変更間の移動 (50 か所中 20 か所まで)・折り返した行の高さ・ビューワーを開いた状態からの「開いているファイルの差分」を確認した。次は未確認。

- デスクトップアプリとモバイルアプリ、Explorer 配置。
- 0.23 以降の権限検査。
