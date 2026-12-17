# 0010. browser-profiles は Chrome の拡張ストレージ (LevelDB) を読んで deviceId を得る

- 状態: 採用
- 日付: 2026-12-17
- 対象: plugins/browser-profiles

## 背景

Claude in Chrome 拡張を複数のプロファイルに入れると、どの拡張も同じ既定の表示名で接続される。Claude Code は `claude-in-chrome` MCP サーバーの `list_connected_browsers`（deviceId や表示名を返す）と `select_browser(deviceId)` を持つが、エージェントはどの deviceId がどのプロファイルか分からない。選択はセッションのメモリにしか残らないので、エージェントを開くたびに正しい deviceId を教える必要がある。

## 決定

- Chrome の `Local State`（プロファイル名・メール）と、各プロファイルの `Local Extension Settings/<Claude 拡張の ID>`（chrome.storage.local の LevelDB）を、Node 組み込みだけで読み取り専用で読む。`bridgeDeviceId`、`bridgeDisplayName`、`bridgeDefaultDisplayName` だけを取り出す。
- ワークスペース（またはパス）にプロファイルを紐づけ、`agent.open.before` で deviceId を指定した指示を `appendSystemPrompt` に足す。
- deviceId が読めないときは、プロファイル名と表示名で選ぶ指示にフォールバックする。それも特定できないときはユーザーに確認させる。
- Chrome のディレクトリには書き込まない。
- 追記（2026-12-17）: 一覧の見分けのため、各プロファイルの `Google Profile Picture.png`（`info_cache` の `gaia_picture_file_name`）と色（`profile_highlight_color`）も読む。PNG の署名と 512KB の上限を確かめてデータ URI で渡す。読めないときは色の丸と頭文字に落とす。

## 理由

- deviceId を得る公開 API が無い。拡張の保存領域を読むのが、プロファイルごとの値を一括で取れる唯一の方法だった。
- 代案 1: 拡張の `pairing.html` から表示名を見る方法。プロファイルごとに手で開いて操作する必要があり、自動化できない。
- 代案 2: 表示名を設定してエージェントに表示名で選ばせる方法。ローカルから名前を設定する API が無い（拡張は `get_display_name` しか受け付けず、設定は claude.ai の中継経由のペアリングで行う）。
- 指示を先に作っておけば、エージェントはツール側の一覧と突き合わせるだけで済む。

## 影響

- Chrome の内部形式（LevelDB、Snappy、拡張 ID、ストレージのキー名）に依存する。Chrome や拡張の更新で壊れうるので、読み取りエラーは設定画面に出し、指示文は名前ベースに落とす。
- LevelDB の `.log` にまだ書き出されていない値は読めない。deviceId は拡張を入れ直すと変わる。
- macOS の Google Chrome のみ対応。
