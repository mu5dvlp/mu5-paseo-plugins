# marp-viewer 設計

## 1. 概要

汎用の Marp デッキビューワー。プラグイン ID は `marp-viewer`、要求 Paseo は `>=0.22.4`。サーバーが marp-core で HTML / CSS にし、クライアントは固定の 1 ページを載せた `HtmlFrame` に postMessage で流し込む。読み取り専用。**特定のプロジェクトの仕組みを知らない状態を保つ** (拡張は別プラグインから下の契約で呼ぶ)。

## 2. 外部との契約 (他プラグインが依存する。変えない)

ワークスペースパネル `preview` (タイトル「Marp」、アイコン `Presentation`、workspace / explorer)。

- params: `{ path?: string; slide?: number }`。`path` はワークスペース相対 (内側の絶対パスも可)、`slide` は 1 始まり。
- identity は `path ?? ""`。`path` が無ければデッキ一覧。
- 開き直すと `revision` が増え、`slide` の位置へ移動する。

他プラグインからは `workspaceLayout.open({ panelId: "marp-viewer/preview", params: { path, slide } })`。

`.md` への `addFilePanel` は意図して登録しない。すべての Markdown で「Open with」を聞かれるようになるため。

## 3. 構成

| ファイル | 役割 |
| --- | --- |
| `index.client.tsx` | パネル 1 つと Command Center 2 項目 |
| `index.server.ts` | RPC 3 つと購読 1 つ。フォルダは `workspaceId` から `context.paseo` で引く |
| `shared/rpc.ts` | RPC 契約。`shared/media.ts` は拡張子 → {mime, kind} の表 |
| `server/render.ts` | テーマ収集、marp 変換、ランタイム script の抜き出し、アセットの確認 |
| `server/rewrite.ts` | HTML / CSS のローカル参照をトークンにする (純粋) |
| `server/markdown.ts` | front matter、見出し、行番号、JSONC (純粋) |
| `server/paths.ts` | ワークスペース内への封じ込め (realpath) |
| `server/assets.ts` / `decks.ts` / `watch.ts` / `stamps.ts` | アセットの分割読み出し / デッキ一覧 / 監視 |
| `server/shims/deps.d.ts` | 依存の型の差し替え (§7) |
| `client/Panel.tsx` / `DeckPicker.tsx` / `DeckViewer.tsx` | パネル、一覧、ビューワーとツールバー |
| `client/transport.ts` / `assetLoader.ts` | フレームへの分割送信 / アセットの中継 (同時 3 件、重複排除) |
| `client/frame/page.ts` / `core.ts` | フレームの固定ページと、その中で動く JS |
| `client/frame/media/` | メディア種類ごとのハンドラ (§5) |

`client/frame/` の `source` 文字列はフレーム内の JS なので DOM を使う。それ以外の client は React Native だけ。`client/frame/` と `transport.ts`、`assetLoader.ts`、`server/` は Node から直接読む (テストと撮影) ため、実行時の相対 import に `.ts` を付ける。`String.raw` の中では `` ` `` と `${` を書かない。

## 4. データの流れ

### RPC (すべて `permissions: ["workspace.read"]`)

SDK 0.22.4 の型に `permissions` が無いので、オブジェクトを展開して渡している。

- `decks.list` → `.md` のうち `marp: true` のもの (深さ 5、300 件まで。dot フォルダと `node_modules` は見ない)。
- `deck.render { workspaceId, path }` → `slides[{html, line, title}]`、`css`、`script` (marp のランタイム)、`warnings`、`remoteOrigins`、`assets`。`line` はスライドの最初の中身の行。
- `asset.read { workspaceId, path, offset }` → 768 KiB ずつの base64。拡張子は `shared/media.ts` にあるものだけ (symlink の先も確認)。200 MB まで。
- 購読 `deck.watch`: 描画時に記録した mtime と大きさ (デッキ、テーマとそのフォルダ、settings.json、参照アセット) を 700ms ごとに比べ、違えば `{type:"changed"}`。描画の記録が無いまま 5 秒たったら一度だけ通知する。

失敗は `{ ok: false, error }` で返し、画面に出す。

### アセットのトークン

ローカル参照 (`src`、`poster`、SVG `<image>` の `href`、style と CSS の `url()`) は `__MARP_ASSET_<n>__` になり、`assets[n] = {key, path, mime, kind, size, error?}`。`key` は path + mtime + size。相対パスの基準は CSS 内も含めてデッキのフォルダ (marp と同じ)。`https` の参照は残し、origin を `HtmlFrame` の `csp.resourceDomains` に渡す。

### host ↔ page

- page → host: `ready`、`asset {key}`、`current {index}` (0 始まり)。
- host → page: `theme`、`mode`、`deck`、`goto {index}`、`asset {key, i, data, mime, done, total}`、`assetError`。約 1 MB を超えるものは `chunk {id, i, n, data}` に分ける (上限 4 MB)。
- `html` prop は固定。変えるとフレームが読み直される。`csp` の変化でも読み直されるので、origin の一覧は中身が変わるまで同じ参照を使い、`ready` のたびにデッキを送り直して位置を戻す。

### ページ内

- スライドは `div.slot > div.marpit > svg` (marp の CSS が `div.marpit > svg` を前提にする)。画面の近くに来たものだけ DOM に入れる。一度入れたものは残す。
- スライドは `<template>` で解析し、`script` / `iframe` / `on*` / `javascript:` / `autoplay` などを除いてから、トークンを置き換えて入れる。画像は 1px の GIF を仮に入れる。
- フォントは CSP が `data:` だけなので data URL、他は blob URL。使わなくなった `key` は revoke する。
- marp のランタイムは最初のデッキの後に 1 回だけ実行する。

## 5. メディアの UI を足す

`shared/media.ts` の表で拡張子が `kind` になり、`client/frame/media/<kind>.ts` のハンドラがその要素を受け持つ。UI を足すときは、そのファイルの `source` を書き換える (新しい種類なら `MediaKind` と表に足し、`media/index.ts` の登録を 1 行増やす)。

`source` はページ内の関数式 `function (el, ctx) { ...; return unmount; }`。`el` は `<img>` / `<video>` / `<audio>`、`ctx` は `{ asset, theme, requestUrl(): Promise<url>, onProgress(fn), mountPlayer(el, ctx) }`。`onProgress` は `requestUrl` より前に登録する。

例: GIF をクリックで隠す・出す (`gif.ts`)。

```ts
export const gif: MediaHandler = {
  kind: "gif",
  load: "eager",
  source: String.raw`function (el, ctx) {
  ctx.requestUrl().then(function (url) { el.src = url; });
  function toggle() { el.style.opacity = el.style.opacity ? "" : "0.2"; }
  el.addEventListener("click", toggle);
  return function () { el.removeEventListener("click", toggle); };
}`,
};
```

今は image と gif は読み込んで表示するだけ、video と audio は `player.ts` の「▶ 読み込んで再生」。`load` は意図を表す値で、実際に読み始めるのは `requestUrl` を呼んだとき。フレームは `allow-scripts` だけなので、全画面や保存はできない。

## 6. 確認の方法

- `npm test`: 書き換え、JSONC、パスの封じ込め、メディア表、変換、監視。
- `npm run smoke -- <workspace> <deck>`。
- `node scripts/render/shoot.mjs <workspace> <deck> [--slides 1,5] [--scroll] [--play] [--rerender] [--width 390]`: 実物のページと host 側の中継を、同じ sandbox と CSP (Paseo の実装ではなく写し) の iframe で撮る。PNG は `/tmp/marp-viewer-shots`。依存は無い。

## 7. 変更時の注意

- **依存の型**: Paseo のサーバーコンパイラは依存の `.d.ts` まで import を辿り、解決できない型 import があると失敗する (`highlight.js/private`、`markdown-it/lib`)。`tsc` は通るので気づけない。`tsconfig.json` の `paths` で依存の型を `server/shims/deps.d.ts` に向けている。依存を足したり上げたりしたら `paths` も見直し、`paseo plugin reload` でビルドできることを確認する。
- GitHub からの導入には `node_modules` が無いので、`paseo-plugin.json` の `build` で `npm ci --omit=dev` する。`package-lock.json` をコミットする。`dependencies` は marp-core だけ。
- サーバーは CJS にバンドルされる。`import.meta` や `__dirname` に頼らない。

## 8. 未確認

- デスクトップアプリとモバイルアプリ。確認したのは Web UI (Chrome) で、導入 (ローカルと Git)、パネル、1 枚表示とキー操作、390px 幅、保存時の自動更新、動画・音声・GIF の再生まで。Command Center の「開いているファイルをプレビュー」も未確認。
- iOS / Android と Safari 系 (WebKit は `foreignObject` 内の `<video>` に不具合が出ることがある)。
- 数十 MB 以上の動画を実機の接続越しに読む時間とメモリ。読み込み後の自動再生は、時間がかかるとブラウザに拒まれることがある。
- Windows のデーモン。
