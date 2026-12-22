# 0013. git-graph でリモートの一覧・追加・削除・名前変更・URL 変更・fetch を行えるようにする

- 状態: 採用
- 日付: 2026-12-22
- 対象: plugins/git-graph

## 背景

git-graph はタグの push 先としてリモートの名前を使っているが、リモート自体は確認も変更もできなかった。どの URL を向いているかを見る、リモートを足す・外す、といった操作のたびに端末へ移る必要があった。

## 決定

- ツールバーに「リモートを管理」ボタンを置き、ツールバーの下にリモートの一覧（名前、fetch 用の URL、異なるときは push 用の URL）を出す。表示ブランチの選択と同じ場所に出し、同時には開かない。
- 操作は ADR 0006 の方針（操作ごとの RPC、入力の照合、`--end-of-options`、確認ダイアログ）で足す。
  - `git-graph.remotes`: 一覧。
  - `git-graph.remote.add`: 追加。追加後の fetch を選べる。
  - `git-graph.remote.remove`: 削除。
  - `git-graph.remote.rename`: 名前の変更。
  - `git-graph.remote.set-url`: fetch 用の URL（`remote.<name>.url`）の変更。
  - `git-graph.remote.fetch`: fetch。確認ダイアログは挟まない。
- 既存のリモートを指す名前は、`git remote` の出力と完全に一致するものだけを使う。
- 新しい名前（追加・名前変更）は、先頭の `-` を弾き、`check-ref-format refs/remotes/<name>/x` で検証する。
- URL は次のものを弾く: 空、先頭が `-`、制御文字を含む、`<transport>::<address>` 形式（`ext::` などのリモートヘルパー）。スキームは限定せず、ローカルのパスや `git@host:path` も通す。
- 一覧で返す URL は、認証情報を伏せる。`http(s)://` はユーザー情報の全体、それ以外のスキームはパスワードだけを `***` にする。伏せたかどうかを `masked` で返す。
- fetch は `GIT_TERMINAL_PROMPT=0`、タイムアウト 120 秒で実行する。`--prune` は付けない。
- 追加と同時の fetch に失敗したときは、追加は成功・fetch だけ失敗として返す（タグの `pushError` と同じ扱い）。

## 理由

- `git remote add` / `remove` / `rename` / `set-url` / `get-url` と `fetch` は、一時リポジトリ（git 2.51.2）で `--end-of-options` を受け付けることを確かめた。
- `git remote add --end-of-options -x <url>` は成功し、`-x` という名前のリモートができる。空の URL や `--upload-pack=x` のような URL も受け付ける。git 側の検証には任せられないので、名前と URL を自前で検証する（`docs/history/2026-12-22-git-graph-remote-commands-pitfalls.md`）。
- `ext::<command>` は fetch のときに任意のコマンドを実行できる。git の既定では拒否される（`protocol.ext.allow` が `never`）が、設定次第で通るので、登録の時点で弾く。
- URL にトークンが埋め込まれていることがある（`https://<token>@github.com/...`）。一覧は画面に出るので伏せる。`ssh://git@host/...` のようにユーザー名だけのものまで伏せると、URL の変更ダイアログに現在の値を入れられなくなるため、パスワードだけを伏せる。
- fetch は作業ツリーを変えず、取り消す必要もないので、確認を挟まない。`--prune` はリモート追跡ブランチを消すため、付けない。
- 一覧は、リモートごとに `git remote get-url` を実行して作る。`git remote -v` の出力を解釈するより、URL に空白が含まれる場合などに強い。リモートの数は少ないので、コマンドの数は問題にならない。

## 影響

- 実行する git コマンドに `remote add` / `remote remove` / `remote rename` / `remote set-url` / `remote get-url` / `fetch` が加わる。
- リモートを削除すると、そのリモート追跡ブランチと、それを追跡先にしているブランチの upstream 設定も消える（git の仕様）。ダイアログで知らせる。リモート側のリポジトリは変更しない。
- リモートを削除・名前変更すると、表示ブランチの選択に保存していたそのリモートのブランチは見つからなくなる。既存の「見つからないブランチを除外しました」の警告が出る。選択の書き換えはしない。
- URL の変更は fetch 用の URL だけを変える。push 用の URL（`pushurl`）が別に設定されているときは、その旨をダイアログに出す。
- URL に認証情報が含まれるリモートは、URL の変更ダイアログに現在の値を入れない。変更するときは URL 全体を入力する。
- fetch と push は、デーモンが動いているマシンの git の認証情報で実行する。入力を求められる場合は失敗する。
