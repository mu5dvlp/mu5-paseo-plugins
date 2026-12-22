# git-graph のリモート操作で、想定と違った git の仕様

- 日付: 2026-12-22
- 対象: plugins/git-graph

## 起きたこと

リモートの一覧・追加・削除・名前変更・URL 変更・fetch を足すとき（`docs/adr/0013-git-graph-remote-management.md`）、一時リポジトリ（bare のリモート付き、git 2.51.2）で組み立てた引数のまま実行して確かめたところ、次の点が想定と違った。

1. `git remote add --end-of-options -x <url>` は成功し、`-x` という名前のリモートができる。`git check-ref-format refs/remotes/-x/x` も成功する。
2. `git remote add --end-of-options e --upload-pack=x` は成功し、`--upload-pack=x` が URL として登録される。空文字列の URL も登録できる。
3. URL が設定されていないリモート（`remote.<name>.pushurl` だけがあるなど）に `git remote get-url` を実行すると、失敗せずにリモートの名前を返す。
4. `git remote remove` は、リモート追跡ブランチだけでなく、そのリモートを追跡先にしているローカルブランチの upstream 設定（`branch.<name>.remote` / `.merge`）も消す。

`--end-of-options` は `remote add` / `remote remove` / `remote rename` / `remote set-url` / `remote get-url` / `remote get-url --push` / `fetch` で受け付けられた。`a b` のように空白を含む名前は git が拒否する（`is not a valid remote name`）。`a/b` のようにスラッシュを含む名前は通る。`ext::sh -c ...` の URL は登録できるが、fetch は既定の設定では `transport 'ext' not allowed` で失敗する。

## 原因

1. タグ名・ブランチ名と同じ。`check-ref-format` も `git remote add` も ref 名の形式だけを見る。
2. `git remote add` は URL の中身を検証しない。使われるのは fetch / push のとき。
3. git は URL の無いリモートを「名前がそのまま URL」として扱う。
4. git の仕様。

## 対応

1. 新しいリモート名は、先頭 `-` を自前で弾いてから `check-ref-format refs/remotes/<name>/x` を通す。既存のリモートの名前は `git remote` の出力と照合し、`--end-of-options` の後ろに置く（`-x` のようなリモートが既にあっても削除できる）。
2. URL は、空・先頭 `-`・制御文字・`<transport>::<address>` 形式を自前で弾く。
3. そのまま表示する（まれな設定なので、特別扱いしない）。
4. 削除の確認ダイアログに書く。

## 次に気をつけること

- git のコマンドが受け付けたからといって、値が安全・妥当とは限らない。登録するだけのコマンド（`remote add` / `remote set-url`）は特に検証が緩い。
- 一覧に出す URL には認証情報が含まれうる。画面・ログ・エラー文に出す前に必ず伏せる。
