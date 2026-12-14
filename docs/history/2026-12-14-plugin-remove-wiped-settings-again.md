# ローカルから GitHub へ切り替えるとき、git-graph の設定をまた消した

- 日付: 2026-12-14
- 対象: plugins/git-graph（手順はリポジトリ全体）

## 起きたこと

git-graph のタグ操作を試すために、git-graph をローカルパスでインストールしていた。その変更を push したあと、GitHub からのインストールに戻そうとした。`paseo plugin install git:...` は「Plugin ID "paseo-git-graph" is already configured」で失敗したので、`paseo plugin remove paseo-git-graph` を実行してから入れ直した。このとき `~/.paseo/plugin-settings/paseo-git-graph/` が消え、表示するブランチの選択（`branches`、`scope: "host"`）が既定に戻った。退避していなかったので復元できなかった。

## 原因

- `paseo plugin remove` は、ホストに保存したプラグインの設定も削除する。この仕様は 2026-12-11 の記録（`2026-12-11-git-install-without-node-modules.md`）とルートの README の切り替え手順に書いてあった。
- 作業したエージェントはその記録と README を読まなかった。最初に読む COMMON.md には「普段使いは GitHub から」としか書いておらず、切り替えると設定が消えるという注意が無かった。
- 試し終わったあともローカルパスでのインストールが残っていたので、切り替える作業そのものが必要になった。

## 対応

- git-graph を GitHub から入れ直した。ブランチの選択は利用者が選び直す。
- COMMON.md の技術規約に、切り替えの前に設定を退避することと、ローカルパスでのインストールを残さないことを追記した。

## 次に気をつけること

- `paseo plugin remove` を実行する前に、`~/.paseo/plugin-settings/<plugin-id>/` を一時ディレクトリにコピーする。入れ直したら戻して `paseo plugin reload <plugin-id>` する。
- GitHub の新しいコミットを取り込むだけなら `paseo plugin update <plugin-id> --yes` を使い、`remove` はしない（`reload` では新しいコミットを取り込めない）。
- ローカルパスでのインストールは試すときだけにして、試し終わったらすぐ GitHub からのインストールに戻す。
