# 見た目確認ハーネス（開発用）

Paseo アプリを使わずに `client/PermissionPreview.tsx` をそのまま描画し、ヘッドレス Chrome で PNG にする。プラグインの配布物には含まれない。

## 実行

`plugins/permission-preview` で:

```sh
(cd scripts/render && npm install)   # 初回だけ
node scripts/render/shoot.mjs        # 出力先は /tmp/pp-render/out
node scripts/render/shoot.mjs --out <dir>
```

Chrome は `/Applications/Google Chrome.app` を使う（別の場所なら環境変数 `CHROME`）。

## 出力

- `<out>/<dark|light>-<desktop|phone>/<サンプル id>.png`: 1 件ずつ（2 倍解像度）
- `<out>/sheet-<dark|light>-<desktop|phone>.png`: 全サンプルを縦に並べた一覧（等倍）。まずはこの 4 枚を見る
- `<out>/_build/`: バンドルと HTML

はみ出しとカードの欠落は、実行の最後に表示する。

## 再現の範囲

- `react-native` は `react-native-web`、`usePendingShellPermissions` は `mockPendingPermissions.mjs`、SDK の `useAgent` は `mockPluginClient.mjs` に差し替える。
- `samples.mjs` で `mock: true` のサンプルは、`mockShell.mjs` がパーサの結果に理由・書き込みリダイレクトのリスク・入れ子の深さを足す。パーサがそのフィールドをもう出す場合（起動時に固定の入力で調べる）は足さない。何か足しているときだけ、一覧の見出しに `(mock)` と出る。
- 色・文字サイズ・列幅（最大 820px）は Paseo アプリのバンドルから写した値（`theme.mjs`）。アプリが更新されても自動では追従しない。
- カードの下の「Bash / 拒否 / 承認」は標準の許可カードの代役で、本物の見た目ではない。
- フォントはこの Mac にあるもの。iOS / Android のネイティブ描画は確認できない。

サンプルは `samples.mjs` に足す。
