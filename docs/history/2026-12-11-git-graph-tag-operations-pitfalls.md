# git-graph のタグ操作で、想定と違った git と SDK の仕様

- 日付: 2026-12-11
- 対象: plugins/git-graph

## 起きたこと

git-graph にタグの作成・削除・push を足すとき（`docs/adr/0006-git-graph-write-operations.md`）、次の 4 点が想定と違った。

1. `git check-ref-format refs/tags/-x` が成功する。名前の検証を `check-ref-format` だけに任せると、`-x` のような名前が通ってしまう。
2. SDK の `execCommand` の `env` は、デーモンの環境変数に足されるのではなく、置き換わる。`{ GIT_TERMINAL_PROMPT: "0" }` だけを渡すと `PATH` や `HOME` が消える。
3. プラグインに `@types/node` が入っていないため、サーバー側のコードで `process` や `NodeJS.ProcessEnv` を使うと型チェックが通らない。
4. SDK に右クリックメニューの部品がなく、React Native の型にも `onContextMenu` が無い。

## 原因

1. `check-ref-format` は ref 名の形式だけを見る。コマンドラインのオプションと紛らわしいかどうかは見ない。
2. `execCommand` は Node の `child_process` に `env` をそのまま渡す（SDK の型コメントにも「The caller owns env」とある）。
3. プラグインの devDependencies は `@getpaseo/plugin` と React 系だけで、Node の型を入れていない。
4. 右クリックは Web だけの操作なので、React Native の API には無い。

## 対応

1. 先頭が `-` の名前を自前で弾いてから `check-ref-format` を通す。git の引数は `--end-of-options` の後ろに置く。
2. `{ ...process.env, GIT_TERMINAL_PROMPT: "0" }` を渡す。
3. `server/tags.ts` で `declare const process: { env: Record<string, string | undefined> }` を宣言した。
4. Paseo アプリ（0.20.3）の JS を調べ、react-native-web の `Pressable` が `onContextMenu` を自前の処理と合わせて DOM へ渡すことを確かめた。Paseo 自身もファイル一覧で同じ方法を使っている。prop は `client/web.ts` で作り、`Platform.OS === "web"` のときだけ spread で付ける。モバイルは `onLongPress` で同じメニューを開く。

## 次に気をつけること

- git のコマンドを足すときは、`check-ref-format` などの形式チェックがオプションの紛れ込みまで防ぐとは考えない。
- `execCommand` に `env` を渡すときは、必ず `process.env` を展開してから足す。
- Paseo のアプリが react-native-web の扱いを変えると、右クリックが効かなくなるおそれがある。その場合も長押しでメニューを開ける。
