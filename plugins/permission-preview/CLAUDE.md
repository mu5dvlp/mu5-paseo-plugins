# permission-preview — 詳細設計

シェルコマンドの許可要求が出たとき、標準の確認カードの上に「コマンドの内訳」カード（読み取り専用）を足す、クライアントだけのプラグイン。共通ルールは `/COMMON.md`。

## 構成

| ファイル | 役割 |
| --- | --- |
| `index.client.tsx` | `client.addChatFooterItem({ id: "command-breakdown", Component })` を登録して解除関数を返す。`addChatFooterItem` が無い（0.22.2 より古い）ホストでは何もしない |
| `client/shell.ts` | 純粋なシェルパーサ＋リスク推定。import 無し。例外を投げない |
| `client/usePendingPermissions.ts` | `usePendingShellPermissions(agentId)`。保留中のシェルコマンド許可要求を返すフック（購読・refresh・ポーリング） |
| `client/pendingStore.ts` | 一覧・墓石・イベント分類の純粋関数。import 無し |
| `client/PermissionPreview.tsx` | フッター用コンポーネント。カードの描画 |
| `scripts/shell.test.ts` | パーサのテスト（`npm test`）。`node:assert` を使うため `client/` ではなく `scripts/` に置き、`package.json` の `files` に含めない |
| `scripts/invariants.ts` | 文字を失わない不変条件の検査（テストと評価で共用） |
| `scripts/extract-corpus.ts` / `scripts/eval-corpus.ts` | 実コマンドの取り出しと、参照パーサとの突き合わせ |

サーバー側（`index.server.ts` / `server/` / `shared/`）は無い。

## なぜクライアントだけか

サーバー側の `agent.permission.before` フックで足す案は、フックを登録している間は親エージェントへの通知が約 20 秒遅れる、と Paseo のプラグインリファレンスに書かれているため却下した（実際に遅れを測ったわけではない。ドキュメントの記述）。標準カードの置き換え・装飾の API は SDK に無いので、チャットのフッター枠（標準の許可カードより上、ターン状態行より上に描かれる）に別カードを置く。

## データの流れ

1. フッター枠の `PermissionPreview` が `agentId` を受け取る。
2. `usePendingShellPermissions`（`client/usePendingPermissions.ts`）が保留中のシェル要求の一覧を state に持つ。`useAgent` のスナップショットには保留中の許可が入っていない。ハンドル（`usePaseo().agents.ref(agentId)`）の `pendingPermissions` は最後に観測したスナップショットのキャッシュで、許可待ちの間は `status` も `attentionReason` も変わらず、`agent_update` も許可の要求・解決のたびには届かない。そのため次の経路をすべて使う。
   - **タイムライン**（実際に届く信号）: `handle.timeline.subscribe`。`permission_requested` は追加（墓石に無く、重複しなければ）、`permission_resolved` は墓石に入れて削除、`turn_completed` / `turn_failed` / `turn_canceled` / `subscription_restored` / `replacement` は全件 refresh。戻り値の `ready` が reject したら `console.warn`。
   - **`handle.subscribe`**（`agent_update`）: `update.agent.pendingPermissions` で一覧を丸ごと置き換える。
   - **`status` / `attentionReason` の変化**: 全件 refresh。
   - **全件 refresh** = `handle.refresh()` の `result.agent.pendingPermissions` で丸ごと置き換える。発行順の番号で、後から出したものが反映済みなら古い結果は捨てる。アンマウント後の結果も捨てる。
   - **安全網**: 一覧が空でない間と、エージェントの `status` が `running` の間は 3 秒ごとに全件 refresh（どちらでもなければ止める）。許可待ちは実行中にしか起きないので、イベントが 1 つも届かなくても出現も消去も 3 秒以内に追いつく。古いカードが承認の上に残るほうが、カードが無いより悪い。`permission_requested` を受けたときも、足したうえで全件 refresh する。
3. **墓石**（`resolvedIds` の Set）: 解決済みの要求 id を覚え（上限 200、古いものから捨てる）、どの経路の一覧もこれを通してから反映する。遅れて返った `refresh()` が解決済みの要求を復活させない。id は一意なので墓石は戻さない。シェル以外の要求は表示しないが、`permission_resolved` はどの id でも墓石にする。
4. 要求の形は `{ id, name: "Bash", kind: "tool", input: { command, description }, detail: { type: "shell", command } }`。`detail.type === "shell"` で `detail.command` が文字列のものだけを `{ id, command, cwd? }` にする。`detail` が無く `input.command` が文字列ならそれを使う。形が想定と違うものは黙って捨てる（型は `@getpaseo/client` から import せず、`unknown` から実行時に絞る）。
5. 純粋な部分（一覧と墓石の合成、イベント → 処理の変換）は import 無しの `client/pendingStore.ts` にあり、`scripts/shell.test.ts` でテストする。フックは副作用（購読・タイマー・state）だけを持つ。
6. ハンドルは `useMemo(..., [agentId])`。`usePaseo()` はコンテキストの値をそのまま返すので、同一性はホストが渡す値次第。依存に入れると毎回再購読しうるため、`paseo` は ref 経由で読む。
7. state は一覧が変わらなければ置き換えない。エラーは `console.warn` で握りつぶす（チャットを落とさない）。
8. `parseShellCommand` の結果から、表示条件（2 セグメント以上 / 80 文字超 / 全体リスクが danger か caution）を満たすものだけカードにする。満たさなければ `null`。

## パーサ（`client/shell.ts`）の規則

処理は 2 段。`lex` が行・予約語・ブロックの深さを決め、`analyze` が行ごとにコマンドとリスクを決める。

- 区切りは最上位の `&&` `||` `;` `|` `|&` `&` と引用符の外の改行だけ。引用符、`\x`、`$( )`（入れ子）、バッククォート、`${ }`、`$'...'`、`<( )` / `>( )`、`[[ ]]`、`(( ))` の中では分割しない。`2>&1` `&>file` `>&2` の `&` はリダイレクト。
- `matchParen`（`$( )` の終わりを探す）は、コメント・ヒアドキュメント本体・`case` のパターンの `)` を数えない。
- **ブロックの行と深さ**: `for` / `while` / `until` / `select` の `do ... done`、`if` の `then ... else ... fi`、`case` の腕、`{ }`、`( )`、関数本体は `depth` が +1。`do` / `then` と、その直前の `;`、腕の終わりの `;;` `;&` `;;&` は**前の行の末尾**に `keyword` として移す。`else` `elif` `fi` `done` `esac` `}` は外側の深さの行。
- **case**: `case WORD in` が 1 行。パターン（`(a|b)` `*)` を含む）は `keyword` トークンで、腕の最初のコマンドと同じ行になる。
- **関数定義**: `NAME()` `NAME ()` `function NAME` の見出しは `funcdef`（`f(){` のように `{` が付いていても分ける）。同じ入力で定義した関数の呼び出しは、本体のリスクの最大値を持つ。
- **ヒアドキュメント**: 本体は元の行のセグメントに `heredoc` トークンとして付ける。
  - 引用符なしの区切りでは `$( )`（と `${ }` の中のもの）とバッククォートだけが生きる。引用符はただの文字、`<(` `>(` は置換ではない、`\$(` はエスケープ。引用符付きの区切りは走査しない。
  - `sh|bash|zsh|dash [-s]`（スクリプトファイルも `-c` も無い）と `ssh host` に渡す本体は、引用符の有無によらずシェルのスクリプトとして読む。`<<<` の文字列と、`cat <<EOF | sh` のようにパイプの後段がシェルのとき（`sudo sh` なども）の前の行の本体も同じ。
- **スクリプト文字列**: `sh -c`、`eval`、`ssh host '...'`、`trap`、`env -S`、`watch '...'`、`git submodule foreach` の文字列は、外側のシェルが外すエスケープを外して解析し、`Part` は元の文字列の切り出しに戻す（`parseScript`）。
- **引数で指定されたコマンド**: `find -exec|-execdir|-ok`、`fd -x`、`ssh`、`docker exec|run`（`--entrypoint` も）、`kubectl exec --`、下のランナーの対象は、中のコマンド語を `command` にして自分のリスクを付ける。チップは `nested`、`via: "arg"`。
- **ランナー**（`runTarget`）: 対象を読めたらランナー自身は readonly で、行は対象のリスクになる。`WRAPPERS` には入れない（コマンド名を連結しない）。
  - パッケージを実行するもの（`npx` `bunx` `uvx` `uv tool run` `bun x` `pnpm dlx|exec` `yarn dlx|exec` `npm exec`）: 対象が `DEV_TOOLS` か python ならその規則の判定。それ以外は「パッケージを実行」の caution 以上。`@scope/x` は `SCOPED_TOOLS` にあるものだけツールとして読む。
  - プロジェクトのコマンドを実行するもの（`uv run` `poetry|pipenv|hatch|pdm|rye run` `mise exec|x --` `nix develop|shell -c`）: 対象が不明なら「コマンドを実行」の caution。`.py` は caution 以上。`uv run` は `-m` を python の規則で読み、値を取るオプション（`UV_RUN_VALUES`）にもフラグ（`UV_RUN_FLAGS`）にも無いオプションがあれば、対象の位置が怪しいのでランナーを caution にする。`uv run` が行う依存の同期は判定に含めない。
  - 対象の名前と引数は `Segment.runs` に持ち、`curl ... | uv run python -` を「ダウンロードして実行」と判定するのに使う。
- **lftp のスクリプト**: `lftp -e|-c` の文字列と、`lftp` / `sftp` / `ftp` に渡すヒアドキュメントは、同じ字句解析で分けたうえで、コマンド語を `LFTP_ROWS` / `lftpRule` で判定する（`Dialect`）。シェルの表は使わないので、lftp の `rm` に一時ディレクトリの引き下げは効かない。`!cmd` と `|` の後ろはローカルのシェルとして読む。表に無いコマンドは caution。`mirror` は `-R`（向き）と `--delete` / `-e`（削除）を見る。`lftp -e` 自身は、中身が読めれば readonly。文字列が変数だけのときや、コマンドの位置が `$( )` の行があるときは読めないので「FTP サーバーに接続」の caution。
- **HTTP クライアント**（`curlRule` / `wgetRule` / `httpRule`）:
  - `curl` は、本文を送らず、ファイルも書かなければ readonly（メソッド指定なしか GET / HEAD、出力は標準出力か `/dev/null`）。`-o ファイル` `-O` `-D` `-c` などは「ファイルへ保存」、`-d` `-F` `-T` `--json` `-X POST` などは「データを送信」、`-X DELETE` は danger、`-K` は「設定ファイルの内容で実行」。結合した短いオプション（`-so /dev/null` `-XPOST`）も読む。`$CURL_OPTS` や配列の展開があれば caution。
  - `wget` は既定でファイルに保存するので caution。`-O -` と `--spider` は readonly。
  - `http` / `https` / `xh` は、データ項目・標準入力・GET / HEAD 以外のメソッドがあれば caution（DELETE は danger）。
- **データベースのクライアント**（`databaseRule` / `queryRule` / `redisRule`）: 既定は「データベースを操作」の caution。コマンドラインの問い合わせ（`--eval` `-c` `-e`、`sqlite3` の後ろの引数）を大文字小文字を問わず語の単位で見て、削除の語があれば danger、書き込みの語があれば caution、読む語だけなら readonly。任意の処理やファイル操作につながる語（`runCommand` `require` `fs` `\!` `.output` `into` など。`mongosh --eval` は JavaScript なので、読む語があっても別のコードを実行しうる）、`$( )`、スクリプトファイルや出力先の指定があれば readonly にしない。ヒアドキュメント・`<<<` の中身は削除の語だけを見る。`redis-cli` はコマンド名で判定する。
- **ラッパー**: `WRAPPERS` の表（値を取るオプション、コマンドの前の位置引数の数）。ラッパーと対象の両方を `command` にし、チップは 1 つ（`sudo rm`）。`time -p`、`coproc [NAME]`、`{rm,-rf,x}`（ブレース展開）も扱う。`command -v` は実行ではない。`su` `sg` `runuser` は「別ユーザーで実行」の danger で、`-c` の文字列（`flock -c` も）はスクリプトとして読む。
- **`xargs`**: 対象が `XARGS_READONLY`（引数が増えても作用が変わらないもの）なら readonly、対象なし（echo）も readonly。それ以外は caution 以上。
- コマンドの前の環境変数の代入は `env`。代入だけの行はコマンド名もチップも持たない。コマンド位置が `$(...)` そのものなら読めないので `neutral`。
- **インライン表示（`Token.parts`）**: 置換・スクリプト文字列・ヒアドキュメント本体を含むトークンは `parts: Part[]`（`{ kind, text, risk?, reason? }`）を持つ。`Part` のコマンドは**そのコマンド自身の**リスク。
- **リスク**: `danger` / `caution` / `neutral` / `readonly`。不明は `neutral`。`Segment.risk` は max(自分, 入れ子)、`ParsedCommand.risk` は全体の最大値。
- **理由（`reason`）**: danger / caution のコマンド語（トークン・Part・チップ）に短い日本語を付ける。行の横に出るので、**そのコマンドがすることをそのまま書く**（`mkdir` は「ディレクトリを作成」。「インストール」「設定を変更」のような大まかな言葉を流用しない）。ファイルに書くリダイレクト（`/dev/null` と fd の複製以外）は `risk: "caution"` と「ファイルへ書き込み」を持つ。
- **環境変数**: `CODE_ENV_VARS`（`PATH` `NODE_OPTIONS` `GIT_SSH_COMMAND` `PAGER` など）の代入（行頭、`env`、`export` / `declare`）は、ページャを `cat` `less` `more` や空にするだけのもの（`HARMLESS_PAGERS`）を除き、そのトークンを `env` にして `risk: "caution"` と「環境変数で実行内容を変更」を付け、行を caution 以上にする。コマンド自身の色は変えない。
- **要約チップ（`ParsedCommand.commands`）**: ソース順。`{ name, risk, nested, reason? }`。`rule`（判定に使った規則名）・`src`・`via` は評価用で UI は使わない。
- 例外は投げない。想定外の入力は 1 セグメントにまとめて返す。

### 読めないもの（既知の限界）

- 表に無いラッパーの対象、`echo '...' | sh` や `cat file | sh` のようにヒアドキュメント・`<<<` 以外でシェルに渡る中身は読まない（シェルの行は `caution`）。
- `CODE_ENV_VARS` 以外の環境変数、設定ファイル、別名で挙動が変わるコマンドは考慮しない。
- `sg` は newgrp 系の `sg` として扱うので、ast-grep の `sg` も danger になる。
- `-exec` のような形で別のコマンドを起動するオプションは、上に挙げたもの以外は読まない。

### 文字を失わない不変条件

不変条件は 2 つあり、`scripts/invariants.ts` に実装し、`scripts/shell.test.ts` の最後のテストと `scripts/eval-corpus.ts` が検証する。

1. セグメントの `separator` と全トークンの `text`、`trailingSeparator` を連結すると、元の文字列の空白以外の文字がすべて残る（カードがコマンドの一部を隠してはいけない）。トークンは常に元の文字列のスライスにして守る。行の間でトークンは移してよい。ヒアドキュメント本体は元の行の後ろに付くので、順序ではなく文字の多重集合で比較する。
2. `parts` があるトークンでは、`parts.map(p => p.text).join("")` がトークンの `text` に**空白も含めて完全に一致**する。`Token.start` / `end` の位置の元の文字列とも一致する。

データモデル: `Segment { separator, pipeStage, depth, tokens, commandTokens, commandName, nested, ownRisk, risk }`、`Token { kind, text, start, end, risk?, reason?, parts?, innerCommands? }`、`ParsedCommand { segments, trailingSeparator, risk, commands, atoms }`。`atoms` と `innerCommands` は入れ子を Part 化するための内部用。

### リスク表を直すとき

`client/shell.ts` の先頭の表（`[リスク, 理由, 名前の並び]`）を直す。`COMMAND_ROWS`（サブコマンドの無いもの）、`GIT_ROWS` / `GH_ROWS` / `PASEO_ROWS` / `NPM_ROWS` / `DOCKER_ROWS` / `BREW_ROWS` / `PIP_ROWS` / `UV_ROWS` / `HS_ROWS` / `TF_ROWS` / `WP_ROWS` / `COMPOSER_ROWS` / `GO_ROWS` / `MISE_ROWS` / `LFTP_ROWS`、`DEV_TOOLS`、`WRAPPERS` / `WRAPPER_RISK`。引数で変わるものは次の関数にある。

| 関数 | 対象 |
| --- | --- |
| `toolRule` | 開発ツール（型検査・lint・整形・スキャナー・テスト・ビルド）。指摘するだけの形は readonly、書き換える形は caution |
| `extraRule` | 言語・インフラ・OS のコマンド。タスクランナー（`task` `make` `just`）は中身を読めないので caution、一覧と空実行だけ readonly |
| `pythonRule` / `phpRule` / `uvRule` / `hsRule` / `terraformRule` | それぞれのコマンド |
| `awsRule` / `gcloudRule` | 動詞で判定する。参照は readonly、削除は danger、認証情報の表示とその他は caution |
| `gitRule` / `ghRule` / `rmRule` / `sedRule` / `awkRule` / `classify` | git、gh、rm、sed、awk、その他 |

`hs api` は `hs api --help`（CLI 8.6.0）の「既定は GET、`--data` があれば POST」に合わせ、GET だけ readonly。

- 迷ったら重いほうにする。壊しうるものを `readonly` にしない。
- `rm` / `rmdir` は、すべての対象が `/tmp/` `/private/tmp/` `/var/folders/` `$TMPDIR/` の下の書かれたとおりのパスのときだけ `caution`（`xargs` 経由は対象外）。glob は最後の要素で、最初の glob 文字の前に 3 文字以上あるときだけ。
- `dd` は `of=` が無ければ readonly、普通のパスなら caution、`/dev/…` や行き先の分からない変数なら danger。
- パスで指定した実行ファイル（`./x`）は、システムのディレクトリと `node_modules/.bin/` 以外は `caution` 以上。
- `paseo` / `gh` は、末尾の `--help`（直前がオプションでない）なら `readonly`。
- 変えたら `scripts/shell.test.ts` に例を足し、下の評価を流す。

### 実コマンドでの評価

コーパス（実際に使ったコマンド）と参照パーサ（oracle）は**リポジトリの外**に置く。コーパスは個人のデータなので、コミットもコピーもしない。

```bash
# 1. コーパス: このプロジェクトのトランスクリプトから Bash コマンドを取り出す
node --experimental-strip-types scripts/extract-corpus.ts ~/.claude/projects/<このリポジトリ> /tmp/pp-eval/corpus.jsonl
# 2. oracle: mvdan/sh の JS 版（プラグインの依存には入れない）
mkdir -p /tmp/pp-eval/oracle && (cd /tmp/pp-eval/oracle && npm init -y && npm install mvdan-sh)
# 3. 評価（text は標準出力、--out に report.json）
npm run eval -- --corpus /tmp/pp-eval/corpus.jsonl --oracle /tmp/pp-eval/oracle --out /tmp/pp-eval/after
```

表を直したら、コーパスとは別に、危険なはずのコマンドを自分で書いて判定を確かめる（`curl -X DELETE`、`uv run rm -rf x`、`lftp -e 'rm a'`、`mongosh --eval` の中の削除など）。コーパスには普段使う形しか出てこないので、危険なものを readonly にする誤りは評価だけでは見つからない（`docs/experiments/2026-12-24-permission-preview-project-tools.md`）。

出るもの: コマンド名の一致、不変条件、`readonly` になった規則の一覧（壊すものが混ざっていないか目で確かめる）、理由ごとの danger / caution、`neutral` の残り。コーパスは取り出すたびに増えるので、変更の前後は同じファイルで比べる。一致率はコマンド名だけの指標で、リスクの正しさは測っていない。

## UI（`client/PermissionPreview.tsx`）

React Native の `View` / `Text` のみ。見た目は Paseo アプリなしで `scripts/render/`（`node scripts/render/shoot.mjs`）で確かめられる。

- **色はリスクにだけ使う**: danger = `statusDanger`、caution = `statusWarning`、readonly = `statusSuccess`、不明 = `foreground`。`accent` は使わない（ダークの `surface1` に対して 2.8:1 で読みにくく、緑が「読み取り」に見える）。文字列は `foreground` と `foregroundMuted` の中間色（入れ子の `Text` の `opacity` はネイティブで効かない）。環境変数・予約語・コメント・区切り・ヒアドキュメント本体・cwd・リダイレクトは `foregroundMuted`。リダイレクトは `risk` が caution / danger のときだけその色。
- **フォント**: 等幅は `MONO`。web は Paseo アプリと同じ並び（`SFMono-Regular, Menlo, …`）。generic の `monospace` だけにすると、日本語環境の Chromium は太字が等幅でない書体（Osaka）になる。行・欄は同じ `fontSize.code` と `lineHeight` でベースラインをそろえる。
- **ヘッダー**: 「推定: 」＋判定（`ParsedCommand.risk`）＋コマンド数＋チップ。カード左の 3px の帯が判定の色（不明は `foregroundMuted`）。凡例や注記は出さない。
- **チップ**: `groupChips` で（名前・リスク・`nested`・`reason`）が同じものをまとめて `×N`。12 個（`MAX_CHIPS`）を超えた分は danger / caution 以外を `+N`（隠れたコマンド数）にする。塗りのあるチップの `×N` は灰色だと 4.5:1 を割るのでチップの色。danger は塗り（alpha 0.15。0.18 はダークで 4.35:1）＋ `!`、caution は薄い塗り（0.10）、readonly は薄い枠、不明は `foregroundMuted` の枠＋ `?`。`nested` は破線。色が読めない色指定（`rgbOf` が undefined）なら塗らない。
- **行**: 区切りの欄は `&&` `||` `|` `|&` だけ。`&` は次の行の `separator`（最後は `trailingSeparator`）を見て、前の行の末尾に灰色で描き、ラベル欄に「バックグラウンド」を出す。全体の判定が neutral のときは不明なコマンド語の後ろに灰色の `?`（`selectable={false}`。web ではコピーに入らないが、ネイティブの入れ子 Text では入ることがある）。コマンド語までの列と残りの列に分けて、折り返しを引数の位置にそろえる。コマンド語までが行幅（`onLayout` で取得）の 45% を超える見込み（等幅の文字数 × 0.6em）なら 1 つのかたまりにする。字下げは `depth` ×14 と `pipeStage` 12。
- **理由ラベル**: トークンと `parts` の `reason` を行ごとに重複なく集める。広い画面は折り返す flex 行で本文のすぐ後ろ（本文は `flexShrink` のみ）、`layout.compact` は行の下に `└` 付き。ラベルは `selectable={false}`。
- **ヒアドキュメント**: 左の縦線と字下げ。12 行を超えたら先頭 10 行と最後の行を出し、間を「… N 行省略」にする。`command` / `reason` を持つ行と `$( )`・バッククォートが続く行は必ず出す。シェル（`RUNS_SHELL`。同じ行かパイプの後段）に渡す本文は省略しない（パーサが中身を分けなくても隠れない）。インタプリタ（`RUNS_SCRIPT`）の本文は 40 行を超えたら先頭 38 行と最後の行にする。省略してよいのはここだけ。
- **cwd**: 要求の `cwd` が `useAgent(agentId, a => a.cwd)` と違うときだけ。
- `reason`、リダイレクトの `risk`、ループ等の `depth` はパーサが出さなくても描けるようにしてある。

## 変更時の注意

- `@getpaseo/client` / `@getpaseo/protocol` は `import type` でも import しない（GitHub インストールで解決できない）。型は `ReturnType<typeof usePaseo>` などで導く。
- 色だけに頼らない。コマンド名は太字、判定は文で書き、チップは `!` / `?` を付ける。

## 実行時に確認したこと / 未確認のこと

確認済み（アプリで実行）:

- カードが、ターン状態行より上・標準の許可カードより上に描かれる（標準カードがその下に出る）。
- 要求の形は上記のとおり。
- 許可待ちの間、`status` は `running` のまま、`attentionReason` は `null` のまま。
- `handle.subscribe`（`agent_update`）だけでは足りず、一覧が古くなる・出ないことがあった（`docs/history/2026-12-23-permission-preview-stale-pending-permissions.md`）。

未確認:

- タイムラインの `permission_requested` / `permission_resolved` が実際にすべての許可で届くか（SDK のソースでは確認。3 秒ポーリングで補っている）。
- `detail` の形が各プロバイダーで同じか。
- 色の見え方（ライト / ダーク）。
